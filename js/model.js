// 模型加载：GLTFLoader + Draco 解码 → 修复常见问题 → 居中/缩放/接地 → 建立拾取映射表
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { patchMaterial } from './materialFx.js';
import { BUILDINGS } from './data/buildings.js';

export const MODEL_URL = './models/campus-blocks/manifest.json';
const TARGET_SIZE = 1000;                     // 归一化后模型最大边长
// 模型自带的 10km 浅色展示地面，会撑大包围盒，也和深色场景冲突，加载后移除，由 environment.js 提供地面
const HIDDEN_NODES = new Set([
  'library_flower_meadow__草坪深色',
  'library_square__图书馆广场石砖细缝',
  // 北广场的整块浅色底层与草坪、纹路共面，会遮住两者；草坪层和石材细节已完整覆盖通行区域。
  'central_square__浅色铺装',
]);
export const LIBRARY_PLAZA_LAWN = /^library_square__.*(?:低草坪|绿篱底)$/;
// 这些根节点不参与点击拾取（大面积地表 / 绿化，拾取它们没有意义且拖慢射线检测）
const NOT_PICKABLE = /^(site_base|landscape|trees_|garden_hedges|garden_shrubs)/;
const NOT_PICKABLE_CATEGORY = new Set(['道路广场', '绿化景观', '正射修订']);

// 水面 mesh（精工湖、湿地湖、荷花池）
const WATER = /湖水$|湿地水$/;
const LAWN_MATERIALS = new Set([
  '精工湖自然岸坡', '湖心岛自然土岸', 'J01景观 · 混合草地', 'J01景观 · 庭院草坪',
  '内环 · 绿化带草面', '内环 · 绿化带草面.001',
]);
export const LIBRARY_MEADOW = 'library_flower_meadow__图书馆西南花草地';
const LIBRARY_GLAZING = '图书馆__图书馆蓝灰幕墙';
const LIBRARY_MULLIONS = '图书馆__图书馆窗框';
const CIVIC_NIGHT_GLASS = /^(?:(?:会议服务中心|综合服务中心).*__蓝灰玻璃|创新创业中心.*__(?:蓝灰玻璃|航拍玻璃|航拍窗扇))/;

/** 按 mesh / 材质名决定材质效果类型（见 materialFx.js）*/
function materialKind(mesh, m) {
  const name = mesh.userData.name || mesh.name;
  if (name === LIBRARY_GLAZING) return 'libraryGlass';
  if (CIVIC_NIGHT_GLASS.test(name)) return 'civicGlass';
  if (WATER.test(mesh.name) || WATER.test(m.name)) return 'water';
  if (LAWN_MATERIALS.has(m.name)) return 'lawn';
  if (m.name === '裸地 · 土色') return 'lawn';
  if (/· veg$/.test(m.name)) return /grass|campus/.test(m.name) ? 'grass' : 'veg';   // 植被材质在压缩阶段已单独拆出
  if (/橙砖/.test(m.name)) return 'facade';
  return 'base';
}

/** 根节点原始名形如 "01_library | 图书馆"，取左侧作为 id */
const rootId = (obj) => (obj.userData.name || obj.name).split(' | ')[0].trim();

// 模型里的砖墙带 KHR_materials_unlit，加载后是 MeshBasicMaterial：不管光从哪来、白天黑夜都是固定亮度，看起来像贴图而不是墙。
// 换成真正受光的标准材质：砖纹贴图当底色，同一张图当凹凸（bump），斜射的阳光下砖缝有明暗，背阴面和夜里自然变暗。
const unlitSwaps = new Map();
function litFromUnlit(m) {
  if (!m.isMeshBasicMaterial || !m.map) return m;
  if (!unlitSwaps.has(m)) {
    const swapped = new THREE.MeshStandardMaterial({
      name: m.name, color: 0xffffff, map: m.map, bumpMap: m.map, bumpScale: 1.2,
      roughness: 0.92, metalness: 0, side: m.side, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest,
    });
    swapped.userData.fromUnlit = true;
    unlitSwaps.set(m, swapped);
  }
  return unlitSwaps.get(m);
}

function assembleCampus(fragments) {
  const model = new THREE.Group();
  model.name = '校园分块总览';
  for (const { scene } of fragments) model.add(...[...scene.children]);
  model.updateMatrixWorld(true);

  const containers = new Map();
  const duplicates = [];
  const materials = new Map();
  function shared(material) {
    const id = material.userData.campusMaterialKey;
    if (id == null) return material;
    const key = `${id}:${material.type}:${material.vertexColors}:${material.flatShading}:${material.side}`;
    if (!materials.has(key)) materials.set(key, material);
    return materials.get(key);
  }
  model.traverse(node => {
    if (node.isMesh) {
      node.material = Array.isArray(node.material) ? node.material.map(shared) : shared(node.material);
    } else {
      const key = node.userData.campusAssemblyName;
      if (!key) return;
      if (containers.has(key)) duplicates.push([containers.get(key), node]);
      else containers.set(key, node);
    }
  });
  for (const [first, duplicate] of duplicates) {
    for (const child of [...duplicate.children]) first.attach(child);
    duplicate.removeFromParent();
  }
  return model;
}

export async function loadCampus(onProgress, { mobile = false } = {}) {
  const manifestUrl = new URL(MODEL_URL, location.href);
  const response = await fetch(manifestUrl, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`分块清单 HTTP ${response.status}`);
  const { version, blocks: primary } = await response.json();
  const validAsset = asset => Number.isSafeInteger(asset.bytes) && asset.bytes > 0 && /^[a-f0-9]{16}$/.test(asset.revision);
  if (version !== 1 || !Array.isArray(primary) || primary.length !== 34 ||
      primary.some((b, i) => {
        const filename = `block-${String(i + 1).padStart(2, '0')}`;
        return b.id !== i + 1 || b.file !== `${filename}.glb` || !validAsset(b) ||
          (b.mobile && (b.mobile.file !== `${filename}-mobile.glb` || !validAsset(b.mobile)));
      })) {
    throw new Error('校园分块清单无效');
  }
  const blocks = primary.map(block => mobile && block.mobile ? { ...block, ...block.mobile } : block);

  const total = blocks.reduce((sum, block) => sum + block.bytes, 0);
  const loaded = new Array(blocks.length).fill(0);
  const report = () => onProgress?.(loaded.reduce((sum, bytes) => sum + bytes, 0) / total, {
    loaded: loaded.reduce((sum, bytes) => sum + bytes, 0),
    total,
    blocks: [loaded.filter(Boolean).length, blocks.length],
  });
  const draco = new DRACOLoader().setDecoderPath('./libs/draco/');
  const manager = new THREE.LoadingManager();
  if (mobile) {
    draco.setWorkerLimit(1);
    const brickTexture = new URL('textures/003f542483893aa373e2.jpg', manifestUrl).href;
    const compactBrick = new URL('textures/003f542483893aa373e2-mobile.jpg', manifestUrl).href;
    manager.setURLModifier(url => url === brickTexture ? compactBrick : url);
  }
  const loader = new GLTFLoader(manager).setDRACOLoader(draco);
  const fragments = new Array(blocks.length);
  // 先处理小分块，加载反馈更快。
  const order = blocks.map((block, index) => ({ block, index })).sort((a, b) => a.block.bytes - b.block.bytes);
  let next = 0;
  async function download() {
    while (next < order.length) {
      const { block, index } = order[next++];
      try {
        const url = new URL(block.file, manifestUrl);
        url.searchParams.set('v', block.revision);
        fragments[index] = await loader.loadAsync(url.href, event => {
          loaded[index] = Math.min(event.loaded, block.bytes);
          report();
        });
      } catch (error) {
        throw new Error(`第 ${block.id} 块「${block.name}」加载失败`, { cause: error });
      }
      loaded[index] = block.bytes;
      report();
    }
  }
  const results = await Promise.allSettled(Array.from({ length: mobile ? 2 : 6 }, download));
  draco.dispose();
  const failure = results.find(result => result.status === 'rejected');
  if (failure) throw failure.reason;

  const model = assembleCampus(fragments);
  const stats = { ...fixModel(model), blocks: blocks.length };
  const { box, scale } = normalize(model);
  const pick = buildPickMap(model);
  return { model, animations: [], box, scale, pick, stats };
}

/** 修复：隐藏展示地面、清理空节点、补法线、开启阴影、修正缩放异常，并打上材质效果补丁 */
function fixModel(model) {
  const stats = { meshes: 0, removedEmpty: 0, fixedNormals: 0, fixedScale: 0 };

  const hidden = [];
  model.traverse(o => {
    const name = o.userData.name || o.name;
    if (name.includes('仅渲染用地面') || HIDDEN_NODES.has(name)) hidden.push(o);
  });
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
    if ((o.userData.name || o.name) === LIBRARY_MEADOW) {
      // Retain the boundary as a planting guide and render the continuous campus turf underneath.
      o.visible = false;
      return;
    }
    if (LIBRARY_PLAZA_LAWN.test(o.userData.name || o.name)) {
      // The grass inserts sit inside the paving footprint. Raise their finished surface
      // above the adjacent stone's tessellation so it cannot win the depth test.
      o.position.y += .035;
    }
    if (!g.attributes.normal) { g.computeVertexNormals(); stats.fixedNormals++; }
    o.castShadow = true;
    o.receiveShadow = true;

    // 水面单独克隆一份材质（它们和铺装共用调色板材质），这样才能做到“不积雪、冬天结冰”
    if (WATER.test(o.name) || WATER.test(o.material.name)) o.material = o.material.clone();
    // 底座同理：单独一份材质，好给它设置深度偏移
    if (/^site_base/.test(o.name)) o.material = o.material.clone();
    // 这四栋楼的玻璃与其他建筑共用调色板，独立材质可把夜间亮窗限在这些幕墙。
    const name = o.userData.name || o.name;
    if (CIVIC_NIGHT_GLASS.test(name) || name === LIBRARY_GLAZING || name === LIBRARY_MULLIONS) {
      const isolate = material => {
        const copy = material.clone();
        // Three 克隆 userData，但不克隆 onBeforeCompile。
        delete copy.userData.fxPatched;
        return copy;
      };
      o.material = Array.isArray(o.material) ? o.material.map(isolate) : isolate(o.material);
    }
    o.material = Array.isArray(o.material) ? o.material.map(litFromUnlit) : litFromUnlit(o.material);

    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      // 全金属但没有环境反射的材质会发黑；本模型里橙砖是纯自发光材质（底色黑），金属度清零即可
      if (m.metalness === 1 && !m.metalnessMap) m.metalness = 0;
      if (m.map) m.map.anisotropy = 4;
      // 几层几乎重合的地面（底座 1.80 / 校园草地 1.84 / 草坪 1.85 / 铺装 1.85）：越靠下的层往后推得越多，避免远看闪烁
      if (m.name === '裸地 · 土色' || LAWN_MATERIALS.has(m.name)) m.color.setRGB(0.15, 0.27, 0.06);   // 草坪反照率：原值 (0.40, 0.69, 0.19) 比真实草地亮 3 倍，晴天会被晒成一片淡绿
      const offset = /^site_base/.test(o.name) ? 4 : /^landscape__/.test(o.userData.name || o.name) ? 2 : /· campus · veg$/.test(m.name) ? 2 : /· grass · veg$/.test(m.name) ? 1 : 0;
      if (offset) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset * 2 });
      // Keep the glazing and its frames ahead of the backing surface when
      // the campus-scale depth buffer can't resolve their separation.
      if (name === LIBRARY_GLAZING || name === LIBRARY_MULLIONS) Object.assign(m, {
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: name === LIBRARY_GLAZING ? -10 : -12,
      });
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

/** Animate the original cloth and its stars together while the flag is in view. */
export function createLibraryFlagWind(model) {
  const fabric='图书馆南广场国旗__国旗红';
  const stars='图书馆南广场国旗__国旗五星金黄';
  const parts=[];
  let anchor, length;
  model.traverse(mesh=>{
    const name=mesh.userData.name||mesh.name;
    if (!mesh.isMesh||(name!==fabric&&name!==stars)) return;
    const source=mesh.geometry;
    if (name===fabric) {
      source.computeBoundingBox();
      anchor=source.boundingBox.min.x;
      length=source.boundingBox.max.x-anchor;
    }
    const {position}=source.attributes;
    const index=source.index;
    const vertices=[];
    const midpoint=(a,b)=>a.clone().lerp(b,.5);
    function split(a,b,c,depth) {
      if (!depth) {
        vertices.push(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z);
        return;
      }
      const ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a);
      split(a,ab,ca,depth-1);
      split(ab,b,bc,depth-1);
      split(ca,bc,c,depth-1);
      split(ab,bc,ca,depth-1);
    }
    const vertex=i=>new THREE.Vector3().fromBufferAttribute(position,index?index.getX(i):i);
    for (let i=0;i<(index?.count??position.count);i+=3) {
      split(vertex(i),vertex(i+1),vertex(i+2),name===fabric?3:2);
    }
    const geometry=new THREE.BufferGeometry();
    const attribute=new THREE.Float32BufferAttribute(vertices,3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position',attribute);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    geometry.boundingSphere.radius+=.6;
    mesh.geometry=geometry;
    parts.push({mesh,attribute,original:attribute.array.slice()});
  });
  if (!parts.length||!length) return null;
  const bounds=new THREE.Box3();
  for (const {mesh} of parts) bounds.expandByObject(mesh);
  const center=bounds.getCenter(new THREE.Vector3());
  const radius=bounds.getSize(new THREE.Vector3()).length()*.65;
  const sphere=new THREE.Sphere(center,radius);
  const clip=new THREE.Matrix4(),frustum=new THREE.Frustum();
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let last=-Infinity, still=true;
  return (camera,now,rain)=>{
    const reduced=reducedMotion.matches;
    if (reduced&&still) return false;
    const distance=camera.position.distanceTo(center)/model.scale.x;
    if (distance>520||now-last<(distance<125?1000/28:1000/14)) return false;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    if (!frustum.intersectsSphere(sphere)) return false;
    last=now;
    still=reduced;
    const seconds=now/1000;
    const gust=reduced?0:.78+.21*Math.sin(seconds*1.6)+.30*rain;
    for (const {mesh,attribute,original} of parts) {
      const positions=attribute.array;
      for (let i=0;i<positions.length;i+=3) {
        const span=THREE.MathUtils.clamp((original[i]-anchor)/length,0,1);
        const amplitude=span*span*gust;
        const phase=span*8.5-seconds*5.7+original[i+1]*.56;
        positions[i+1]=original[i+1]+amplitude*.115*Math.sin(phase-.6);
        positions[i+2]=original[i+2]+amplitude*(.39*Math.sin(phase)+.086*Math.sin(phase*2.1+1));
      }
      attribute.needsUpdate=true;
      mesh.geometry.computeVertexNormals();
    }
    return true;
  };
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
