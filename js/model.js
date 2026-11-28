// 模型加载：GLTFLoader + Draco 解码 → 修复常见问题 → 居中/缩放/接地 → 建立拾取映射表
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { patchMaterial } from './materialFx.js';
import { BUILDINGS } from './data/buildings.js';

export const MODEL_URL = './models/hebeu-campus.glb';
const TARGET_SIZE = 1000;                     // 归一化后模型最大边长
// 模型自带的 10km 浅色展示地面，会撑大包围盒，也和深色场景冲突，加载后移除，由 environment.js 提供地面
const HIDDEN_NODES = ['仅渲染用地面'];
// 这些根节点不参与点击拾取（大面积地表 / 绿化，拾取它们没有意义且拖慢射线检测）
const NOT_PICKABLE = /^(site_base|landscape|trees_|garden_hedges|garden_shrubs)/;
const NOT_PICKABLE_CATEGORY = new Set(['道路广场', '绿化景观', '正射修订']);

// 水面 mesh（精工湖、湿地湖、荷花池）
const WATER = /湖水$|湿地水$/;

/** 按 mesh / 材质名决定材质效果类型（见 materialFx.js）*/
function materialKind(mesh, m) {
  if (WATER.test(mesh.name) || WATER.test(m.name)) return 'water';
  if (m.name === '裸地 · 土色') return 'grass';
  if (/· veg$/.test(m.name)) return /grass|campus/.test(m.name) ? 'grass' : 'veg';   // 植被材质在压缩阶段已单独拆出
  if (/橙砖/.test(m.name)) return 'facade';
  return 'base';
}

/** 根节点原始名形如 "01_library | 图书馆"，取左侧作为 id */
const rootId = (obj) => (obj.userData.name || obj.name).split(' | ')[0].trim();

export async function loadCampus(onProgress) {
  const draco = new DRACOLoader().setDecoderPath('./libs/draco/'); // 解码器放本地，避免外网 CDN 不可达
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const gltf = await loader.loadAsync(MODEL_URL, (e) => {
    if (e.lengthComputable) onProgress?.(e.loaded / e.total);
  });
  draco.dispose();

  const model = gltf.scene;
  const stats = fixModel(model);
  const { box, scale } = normalize(model);
  const pick = buildPickMap(model);

  return { model, animations: gltf.animations, box, scale, pick, stats };
}

/** 修复：隐藏展示地面、清理空节点、补法线、开启阴影、修正缩放异常，并打上材质效果补丁 */
function fixModel(model) {
  const stats = { meshes: 0, removedEmpty: 0, fixedNormals: 0, fixedScale: 0 };

  const hidden = [];
  model.traverse((o) => { if (HIDDEN_NODES.some((n) => (o.userData.name || o.name).includes(n))) hidden.push(o); });
  hidden.forEach((o) => o.removeFromParent());

  model.traverse((o) => {
    // 缩放异常：0 / NaN / 负缩放归一（负缩放会导致面反）
    const s = o.scale;
    if (![s.x, s.y, s.z].every((v) => Number.isFinite(v) && v > 0)) {
      o.scale.set(Math.abs(s.x) || 1, Math.abs(s.y) || 1, Math.abs(s.z) || 1);
      stats.fixedScale++;
    }
    if (!o.isMesh) return;
    stats.meshes++;
    const g = o.geometry;
    if (!g.attributes.normal) { g.computeVertexNormals(); stats.fixedNormals++; }
    o.castShadow = true;
    o.receiveShadow = true;

    // 水面单独克隆一份材质（它们和铺装共用调色板材质），这样才能做到“不积雪、冬天结冰”
    if (WATER.test(o.name) || WATER.test(o.material.name)) o.material = o.material.clone();
    // 底座同理：单独一份材质，好给它设置深度偏移
    if (/^site_base/.test(o.name)) o.material = o.material.clone();

    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      // 全金属但没有环境反射的材质会发黑；本模型里橙砖是纯自发光材质（底色黑），金属度清零即可
      if (m.metalness === 1 && !m.metalnessMap) m.metalness = 0;
      if (m.map) m.map.anisotropy = 4;
      // 几层几乎重合的地面（底座 1.80 / 校园草地 1.84 / 草坪 1.85 / 铺装 1.85）：越靠下的层往后推得越多，避免远看闪烁
      if (m.name === '裸地 · 土色') m.color.setRGB(0.3992933, 0.6940805, 0.1904629);
      const offset = /^site_base/.test(o.name) ? 4 : /^landscape__/.test(o.userData.name || o.name) ? 2 : /· campus · veg$/.test(m.name) ? 2 : /· grass · veg$/.test(m.name) ? 1 : 0;
      if (offset) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset * 2 });
      patchMaterial(m, materialKind(o, m));
    }
  });

  // 清理没有任何 mesh 后代的空节点
  const empties = [];
  model.traverse((o) => {
    if (o === model || o.isMesh) return;
    let hasMesh = false;
    o.traverse((c) => { if (c.isMesh) hasMesh = true; });
    if (!hasMesh) empties.push(o);
  });
  empties.forEach((o) => o.removeFromParent());
  stats.removedEmpty = empties.length;
  return stats;
}

/** 计算包围盒 → 居中到原点 → 统一缩放 → 最低点接地 */
function normalize(model) {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3();
  model.traverse((o) => { if (o.isMesh && o.visible) box.expandByObject(o); });
  const size = box.getSize(new THREE.Vector3());
  const scale = TARGET_SIZE / Math.max(size.x, size.y, size.z);
  const center = box.getCenter(new THREE.Vector3());

  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  model.updateMatrixWorld(true);

  const out = new THREE.Box3();
  model.traverse((o) => { if (o.isMesh && o.visible) out.expandByObject(o); });
  return { box: out, scale };
}

/** 拾取映射：mesh → 所属根节点 → 映射表里的名称与介绍 */
function buildPickMap(model) {
  const meshes = [];
  const byId = new Map();
  function visit(node, owner) {
    const id = node.userData.id || rootId(node);
    const meta = Object.hasOwn(BUILDINGS, id) ? BUILDINGS[id] : null;
    if (meta) {
      owner = null;
      if (!NOT_PICKABLE.test(id) && !NOT_PICKABLE_CATEGORY.has(meta.category)) {
        if (!byId.has(id)) byId.set(id, { id, root: node, ...meta });
        owner = id;
      }
    }
    if (owner && node.isMesh) {
      node.userData.pickId = owner;
      meshes.push(node);
    }
    for (const child of node.children) visit(child, owner);
  }
  visit(model, null);
  return { meshes, byId };
}

/** 节点路径（给信息面板展示）*/
export function nodePath(obj, stopAt) {
  const parts = [];
  for (let o = obj; o && o !== stopAt; o = o.parent) parts.unshift((o.userData.name || o.name || '').split(' | ')[0]);
  return parts.filter(Boolean).join(' / ');
}
