import { createBuildingStream, registerBuildingTargets } from './campus-building-stream.js?v=20261217-jlu17';
// 模型加载：GLTFLoader + Draco 解码 → 修复常见问题 → 居中/缩放/接地 → 建立拾取映射表
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';
import { isWindowGlass, addWindowCharts } from './windowGlass.js?v=20261217-jlu17';
import { BUILDINGS } from './data/buildings.js';

// 校园模型通过 URL 或本地偏好选取。原版默认加载，方块版使用同一米制坐标。
export const CAMPUS_VARIANTS = [
  { id: 'original', label: '盛夏版 · 土木院平台与北区院落（立面与湖岸修订）', manifest: 'manifest-campus-stream-original.json' },
  { id: 'voxel', label: '像素版 · 方块校园', manifest: 'manifest-campus-stream-voxel.json' },
];
export const CAMPUS_VARIANT_KEY = 'campus-model-variant';
const findVariant = id => CAMPUS_VARIANTS.find(variant => variant.id === id);

/** 当前该用哪套模型：?campus= 优先于本地存档，认不出的值回落到盛夏版。 */
export function resolveCampusVariant() {
  let requested = null;
  try { requested = new URLSearchParams(location.search).get('campus'); } catch {}
  if (!requested) {
    try { requested = localStorage.getItem(CAMPUS_VARIANT_KEY); } catch {}
  }
  return findVariant(requested) ?? CAMPUS_VARIANTS[0];
}

export const CAMPUS_VARIANT = resolveCampusVariant();
export const MODEL_URL = `./models/campus-blocks/${CAMPUS_VARIANT.manifest}`;
const TARGET_SIZE = 1000;                     // 归一化后模型最大边长
// 模型自带的 10km 浅色展示地面，会撑大包围盒，也和深色场景冲突，加载后移除，由 environment.js 提供地面
const HIDDEN_NODES = new Set([
  'central_square__草坪深色',
  'library_flower_meadow__草坪深色',
  'library_square__图书馆广场石砖细缝',
  'garden_shrubs__夏季树冠 · hedge',
  '南门校正 · 入口绿岛四处灌木',
]);
export const LIBRARY_PLAZA_LAWN = /^(?:南门校正 · 图书馆南广场绿地|library_square__图书馆馆脚绿篱底)$/;
const LIBRARY_HEDGE_BED = 'library_square__图书馆馆脚绿篱底';
// 这些根节点不参与点击拾取（大面积地表 / 绿化，拾取它们没有意义且拖慢射线检测）
const NOT_PICKABLE = /^(site_base|landscape|trees_|garden_hedges|garden_shrubs)/;
const NOT_PICKABLE_CATEGORY = new Set(['道路广场', '绿化景观', '正射修订']);

// 水面 mesh（精工湖、湿地湖、荷花池）
// 2026-12 整校模型把湖面改名为「QGIS 水面 · 精工湖 / 水面 01…」，旧的 /湖水$/ 匹配不到，
// 结果湖面不结冰、不挂水面材质，还会被当成普通铺装。
const WATER = /湖水$|湿地水$|^QGIS 水面 · |^校园水面 · |^校外河水 · |^湖水(?:\s+\d+)?$/;
const LAWN_MATERIALS = new Set([
  '精工湖自然岸坡', '湖心岛自然土岸', 'J01景观 · 混合草地', 'J01景观 · 庭院草坪',
  '内环 · 绿化带草面', '内环 · 绿化带草面.001', '积雪 11', '校园材质 45', '航拍表面 · grass',
]);
const NO_CAST_SHADOW_MATERIAL = /^(?:积雪|校园材质 45|校园材质 32|校园材质 65|校园材质 53|校园材质 54|校园材质 55|住宅玻璃|道路|铺装|标线|湖水|精工湖土质步道|湿地栈道深红褐木|校园地表 · 上层封缝底板|石子路铺装|灰色人行道|航拍表面 · grass|图书馆北路 · 中性灰水泥石子|内环 · (?:浅砖红铺砖|黄色条形盲道|浅灰路缘)|图书馆广场浅灰石砖|停车区 · 混凝土|第一操场|红色跑道|蓝色跑道|球场绿色|操场草坪|球场砖红塑胶|篮球场灰绿塑胶|网球及乒乓球蓝面|排球场深青绿铺装|草球场|蓝色硬地球场)(?:\s+\d+)?/;
const FLOOR_GLASS_OWNERS = [
  [/图书馆/, 'libraryGlass'],
  [/会议服务中心/, 'conferenceGlass'],
  [/综合服务中心|行政楼/, 'administrationGlass'],
  [/第一公共教学楼|第二公共教学楼|数理学院|能源与环境|土木工程|水利水电|工程实训|研究生部|学术交流中心/, 'teachingGlass'],
];
function ownerGlassKind(mesh) {
  let cur = mesh;
  for (let d = 0; cur && d < 3; d++, cur = cur.parent) {
    const label = cur.userData?.name || cur.name || '';
    for (const [re, kind] of FLOOR_GLASS_OWNERS) if (re.test(label)) return kind;
  }
  return '';
}
const DESNOW_COLORS = {
  '校园材质 27': [0.26, 0.28, 0.30],
  '屋面 6': [0.46, 0.47, 0.48],
  '砖墙 3': [0.39, 0.106, 0.067],
  '校园材质 0': [0.66, 0.67, 0.69],
  // 建筑玻璃参考原版深蓝灰底色，避免雪版浅天蓝像不透明贴纸，并让室内透视层清晰可见
  '玻璃 2': [0.042, 0.072, 0.095],
  '住宅玻璃 59': [0.036, 0.062, 0.085],
  // 参考原版模型「三社区淡黄地砖」与「浅色铺装」暖石砖色调
  '铺装 5': [0.57, 0.55, 0.50],
  // 参考原版模型「内环 · 浅砖红铺砖」(#cf9e9d) 与「内环 · 黄色条形盲道」(#ebcc83)
  '校园材质 32': [0.56, 0.31, 0.29],
  '校园材质 65': [0.76, 0.56, 0.20],
};
export const LIBRARY_MEADOW = 'library_flower_meadow__图书馆西南花草地';
// 纸艺版调色抬高了亭子的暗色通道，保留纸纹并恢复原版瓦、木、石的底色。
const PAVILION_BASE_COLORS = {
  '亭 · 深色脊瓦': [0.055, 0.071, 0.09],
  '亭 · 深青灰瓦面': [0.078, 0.102, 0.127],
  '亭 · 青灰筒瓦': [0.102, 0.128, 0.156],
  '思政亭 · 暖白立柱': [0.88, 0.81, 0.65],
  '思政亭 · 木色边饰': [0.48, 0.17, 0.072],
  '思政亭 · 朱红木构': [0.4, 0.065, 0.029],
  '思政亭 · 浅白石台': [0.74, 0.76, 0.71],
  '思政亭 · 金色宝顶': [0.87, 0.51, 0.083],
  '知心亭 · 暖木檐板': [0.48, 0.149, 0.049],
  '知心亭 · 深色梁枋': [0.22, 0.048, 0.02],
  '知心亭 · 灰石基座': [0.49, 0.53, 0.52],
  '知心亭 · 红棕木柱': [0.37, 0.101, 0.037],
  '水岸木亭 · 蜜棕木柱': [0.34, 0.15, 0.066],
  '水岸木亭 · 深棕檐梁': [0.24, 0.088, 0.034],
  '水岸木亭 · 棕灰叠瓦': [0.18, 0.12, 0.074],
  '水岸木亭 · 棕灰叠瓦背坡': [0.145, 0.093, 0.054],
  '水岸木亭 · 瓦口': [0.23, 0.157, 0.088],
  '水岸木亭 · 浅暖石台': [0.5, 0.44, 0.35],
  '水岸木亭 · 深灰栏杆': [0.052, 0.054, 0.046],
};
const LIBRARY_PLAZA_STONE = /^(?:南门校正 · 图书馆南广场|library_square__图书馆广场(?:浅灰石砖|深灰铺装))$/;
const CURRENT_LIBRARY_PLAZA = /^南门校正 · 图书馆南广场(?:绿地)?$/;
const LIBRARY_PLAZA_INLAY = 'library_square__图书馆广场深灰铺装';
const LIBRARY_GLAZING = '图书馆__图书馆蓝灰幕墙';
const LIBRARY_MULLIONS = '图书馆__图书馆窗框';
const FLOOR_GLASS = new Map([
  [LIBRARY_GLAZING, 'libraryGlass'],
  ['综合服务中心（行政楼）__蓝灰玻璃', 'administrationGlass'],
  ['会议服务中心__蓝灰玻璃', 'conferenceGlass'],
]);
const CIVIC_NIGHT_GLASS = /^创新创业中心.*__(?:蓝灰玻璃|航拍玻璃|航拍窗扇)/;

/** 按 mesh / 材质名决定材质效果类型（见 materialFx.js）*/
function materialKind(mesh, m) {
  const name = mesh.userData.name || mesh.name;
  if (/精工湖土质步道|土质步道/.test(name) || /精工湖土质步道|土质步道/.test(m.name || '')) return 'dirt';
  if (FLOOR_GLASS.has(name)) return FLOOR_GLASS.get(name);
  if (LIBRARY_PLAZA_STONE.test(name)) return 'plaza';
  if (CIVIC_NIGHT_GLASS.test(name)) return 'civicGlass';
  if (isWindowGlass(m)) {
    if (m.name === '住宅玻璃 59' || m.name === '校园材质 63') return 'residentialGlass';
    // 精修内嵌窗使用同一套日内视差 + 夜间亮灯
    if (/^内嵌窗(?:\s*·\s*\d+)?$/.test(m.name)) return 'glass';
    return ownerGlassKind(mesh) || 'glass';
  }
  if (WATER.test(mesh.name) || WATER.test(m.name)) return 'water';
  if (m.name === '石子路铺装') return 'cobblestone';
  if (m.name === '灰色人行道') return 'graySidewalk';
  if (name === '道路改版 · 内环1米绿化带') return m.userData.paperLawn ? 'verge' : 'matteCurb';
  if (m.userData.paperLawn) return 'lawn';
  if (LAWN_MATERIALS.has(m.name)) return 'lawn';
  if (m.name === '裸地 · 土色') return 'lawn';
  if (/· veg$/.test(m.name)) return /grass|campus/.test(m.name) ? 'grass' : 'veg';   // 植被材质在压缩阶段已单独拆出
  return 'base';
}

/** 根节点原始名形如 "01_library | 图书馆"，取左侧作为 id */
const rootId = (obj) => (obj.userData.name || obj.name).split(' | ')[0].trim();

// 模型里的砖墙带 KHR_materials_unlit，加载后是 MeshBasicMaterial：不管光从哪来、白天黑夜都是固定亮度，看起来像贴图而不是墙。
// 换成真正受光的标准材质：砖纹贴图当底色，同一张图当凹凸（bump），斜射的阳光下砖缝有明暗，背阴面和夜里自然变暗。
const unlitSwaps = new Map();
function litFromUnlit(m) {
  const emissiveOnly = m.isMeshStandardMaterial && !m.map && m.emissiveMap
    && m.color.r < 0.01 && m.color.g < 0.01 && m.color.b < 0.01;
  if ((!m.isMeshBasicMaterial || !m.map) && !emissiveOnly) return m;
  if (!unlitSwaps.has(m)) {
    const tex = emissiveOnly ? m.emissiveMap : m.map;
    const swapped = new THREE.MeshStandardMaterial({
      name: m.name, color: 0xffffff, map: tex, bumpMap: tex, bumpScale: 1.2,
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

function flattenLegacyHill(node) {
  node.traverse(mesh => {
    if (!mesh.isMesh) return;
    const pos = mesh.geometry?.getAttribute('position');
    if (!pos) return;
    let changed = false;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y > 0.02 && x >= -130 && x <= 265 && z >= -600 && z <= -450) {
        pos.setY(i, 0);
        changed = true;
      }
    }
    if (changed) {
      pos.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    }
  });
}

function reuseTerrain(scene, fragments, blocks, applyPalette) {
  const terrain = new Map();
  for (let i = 1; i < fragments.length; i++) {
    const names = new Set(blocks[i].nodes);
    const source = fragments[i].scene;
    source.updateMatrixWorld(true);
    source.traverse(node => {
      const name = node.userData.name || node.name;
      if (names.has(name)) terrain.set(name, node);
    });
    if ([...names].some(name => !terrain.has(name))) throw new Error(`原版地形缺少节点：${blocks[i].name}`);
  }
  const replaced = [];
  let hasCustomHill = false;
  scene.traverse(node => {
    const name = node.userData.name || node.name;
    if (name === '情人坡__校园草地') hasCustomHill = true;
    if (terrain.has(name) || /^植被 · (?:树冠 [ABC]|树干)$/.test(name) ||
        (applyPalette && /^veg_(?:tree|hedge|shrub|tuft|flower|reed)$/.test(name))) replaced.push(node);
  });
  for (const node of replaced) node.removeFromParent();
  for (const [name, node] of terrain.entries()) {
    if (hasCustomHill && name === 'landscape__校园草地') flattenLegacyHill(node);
    if (applyPalette) node.traverse(applyPalette);
    scene.attach(node);
  }
}

function prepareBrickSidewalks(model) {
  model.traverse(node => {
    const name = node.userData.name;
    if (!name) return;
    // The named road overlay was exported 20 cm below the campus floor.
    // Bring it just above the existing asphalt without raising the curbs.
    if (name.startsWith('道路改版 · ') && node.position.y < -.18) node.position.y += .237;
    if (name.startsWith('道路 · ')) node.position.y += .012;
    if (name.startsWith('人行道 · ')) node.position.y += .025;
    if (/^(?:道路(?:改版)?|人行道) · /.test(name)) {
      // The loader splits multi-material surfaces into several unnamed meshes.
      for (const child of node.children) if (child.isMesh && !child.userData.name) child.userData.name = name;
    }
  });
}

// 已合批的窗台、窗框和玻璃横跨全校，Draco 量化使薄层相互穿插。
function reuseFacadeDetails(scene, details, materials, applyPalette) {
  const names = new Set(materials);
  const outdated = [];
  const owners = new Map();
  const buildingByName = new Map(Object.entries(BUILDINGS).map(([id, building]) => [building.name, id]));
  scene.traverse(node => {
    if (node.isMesh && names.has(node.material.name)) outdated.push(node);
    const id = node.userData.id || rootId(node);
    if (Object.hasOwn(BUILDINGS, id) && !owners.has(id)) owners.set(id, node);
  });
  for (const mesh of outdated) mesh.removeFromParent();
  details.updateMatrixWorld(true);
  for (const part of [...details.children]) {
    if (applyPalette) part.traverse(applyPalette);
    const originalOwner = part.userData.facadeOwner?.split(' | ')[0];
    const building = (part.userData.name || part.name).split(' · 实拍式窗台与百叶')[0];
    const id = Object.hasOwn(BUILDINGS, originalOwner) ? originalOwner : buildingByName.get(building);
    if (id && !owners.has(id)) {
      const node = new THREE.Group();
      node.name = BUILDINGS[id].name;
      node.userData.id = id;
      owners.set(id, node);
      scene.add(node);
    }
    (owners.get(id) || scene).attach(part);
  }
}

const MODEL_CACHE = 'echo-campus-glb-v1';

async function openModelCache() {
  try { return await globalThis.caches?.open(MODEL_CACHE); }
  catch { return undefined; }
}

async function loadCampusBlock(loader, cache, url, size, onProgress, gzipSize) {
  const parse = async data => {
    if (gzipSize) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
      data = await new Response(stream).arrayBuffer();
      if (data.byteLength !== gzipSize) throw new Error('解压后模型大小不符');
    }
    return loader.parseAsync(data, resourcePath);
  };
  const key = url.href;
  const resourcePath = new URL('.', url).href;
  try {
    const cached = await cache?.match(key);
    if (cached) {
      const data = await cached.arrayBuffer();
      if (data.byteLength !== size) throw new Error('缓存模型大小不符');
      const gltf = await parse(data);
      onProgress(size, true);
      return gltf;
    }
  } catch {
    await cache?.delete(key).catch(() => {});
  }

  const response = await fetch(url);
  if (!response.ok) throw new Error(`模型 HTTP ${response.status}`);
  let data;
  if (response.body && typeof TransformStream === 'function') {
    let received = 0;
    const stream = response.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        received += chunk.byteLength;
        onProgress(Math.min(received, size), false);
        controller.enqueue(chunk);
      },
    }));
    data = await new Response(stream).arrayBuffer();
  } else {
    data = await response.arrayBuffer();
  }
  if (data.byteLength !== size) throw new Error('模型大小不符');
  onProgress(size, false);
  const gltf = await parse(data);
  await cache?.put(key, new Response(data)).catch(() => {});
  return gltf;
}

export async function loadCampus(onProgress, { mobile = false } = {}) {
  const manifestUrl = new URL(MODEL_URL, location.href);
  const response = await fetch(manifestUrl, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`模型清单 HTTP ${response.status}`);
  const { version, style, model: single, terrain = [], facades, turf, roads, buildingZones, grassLayout, referenceBounds, deferred = [], blocks: primary } = await response.json();
  const validAsset = asset => asset && Number.isSafeInteger(asset.bytes) && asset.bytes > 0 && /^[a-f0-9]{16}$/.test(asset.revision);
  if (buildingZones !== undefined && (!Array.isArray(buildingZones) || !buildingZones.every(zone =>
    validAsset(zone) && zone.file === `building-${zone.revision}.bin` &&
    Array.isArray(zone.bounds) && zone.bounds.length === 6 && zone.bounds.every(Number.isFinite) &&
    zone.bounds.slice(0,3).every((low,index) => low <= zone.bounds[index+3])))) {
    throw new Error('建筑区块清单无效');
  }
  const blockFilename = id => `block-${String(id).padStart(2, '0')}.glb`;
  const validFacades = !facades || (validAsset(facades) && facades.file === `facades-${facades.revision}.glb` &&
    Array.isArray(facades.materials) && facades.materials.length > 0 &&
    facades.materials.every(name => typeof name === 'string'));
  let blocks;
  if (version === 2 && validFacades && single && validAsset(single) && single.file === `campus-${single.revision}.glb` &&
      Array.isArray(terrain) && terrain.every(block => validAsset(block) && Number.isInteger(block.id) &&
        block.id >= 1 && block.id <= 34 && block.file === blockFilename(block.id) &&
        Array.isArray(block.nodes) && block.nodes.length > 0 && block.nodes.every(name => typeof name === 'string'))) {
    const gzip = single.gzip;
    const canUnpack = typeof DecompressionStream === 'function' && validAsset(gzip) &&
      gzip.file === `campus-${gzip.revision}.glb.gz`;
    blocks = [{ ...single, ...(canUnpack ? {...gzip, unpackedBytes:single.bytes} : {}), id: 1 }, ...terrain];
    if (facades) blocks.push({ ...facades, id: '窗户' });
  } else if (version === 1 && Array.isArray(primary) && primary.length === 34 && primary.every((block, index) => {
    const filename = blockFilename(index + 1);
    return validAsset(block) && block.id === index + 1 && block.file === filename &&
      (!block.mobile || (validAsset(block.mobile) && block.mobile.file === filename.replace('.glb', '-mobile.glb')));
  })) {
    blocks = primary.map(block => mobile && block.mobile ? { ...block, ...block.mobile } : block);
  } else {
    throw new Error('校园模型清单无效');
  }

  const matchesModel = (asset, kind) => validAsset(asset) && asset.modelRevision === single?.revision &&
    asset.file === `${kind}-${asset.revision}.glb`;
  const fittedTurf = matchesModel(turf, 'turf') ? turf : null;
  const exactRoads = matchesModel(roads, 'roads') ? roads : null;
  const supplements = [fittedTurf, exactRoads].filter(Boolean);
  const assets = [...blocks, ...supplements];
  const total = assets.reduce((sum, block) => sum + block.bytes, 0);
  const loaded = new Array(assets.length).fill(0);
  const cached = new Array(assets.length).fill(0);
  const cache = await openModelCache();
  if (cache) void globalThis.navigator.storage?.persist?.().catch(() => {});
  const report = () => onProgress?.(loaded.reduce((sum, bytes) => sum + bytes, 0) / total, {
    loaded: loaded.reduce((sum, bytes) => sum + bytes, 0),
    total,
    cached: cached.reduce((sum, bytes) => sum + bytes, 0),
    blocks: [loaded.filter(Boolean).length, assets.length],
  });
  const draco = new DRACOLoader().setDecoderPath('./libs/draco/');
  const manager = new THREE.LoadingManager();
  if (mobile) draco.setWorkerLimit(1);
  if (mobile && version === 1) {
    const brickTexture = new URL('textures/003f542483893aa373e2.jpg', manifestUrl).href;
    const compactBrick = new URL('textures/003f542483893aa373e2-mobile.jpg', manifestUrl).href;
    manager.setURLModifier(url => url === brickTexture ? compactBrick : url);
  }
  const loader = new GLTFLoader(manager).setDRACOLoader(draco);
  const fragments = new Array(assets.length);
  // 先处理小分块，加载反馈更快。
  const order = assets.map((block, index) => ({ block, index })).sort((a, b) => a.block.bytes - b.block.bytes);
  let next = 0;
  async function download() {
    while (next < order.length) {
      const { block, index } = order[next++];
      try {
        const url = new URL(block.file, manifestUrl);
        url.searchParams.set('v', block.revision);
        fragments[index] = await loadCampusBlock(loader, cache, url, block.bytes, (bytes, fromCache) => {
          loaded[index] = bytes;
          if (fromCache) cached[index] = bytes;
          report();
        }, block.unpackedBytes);
      } catch (error) {
        throw new Error(`模型资源「${block.name ?? block.file}」加载失败`, { cause: error });
      }
      loaded[index] = block.bytes;
      report();
    }
  }
  const results = await Promise.allSettled(Array.from({ length: mobile ? 2 : 6 }, download));
  const failure = results.find(result => result.status === 'rejected');
  draco.dispose();
  if (failure) throw failure.reason;
  const supplementScene = asset => fragments[blocks.length + supplements.indexOf(asset)].scene;


  const model = version === 2 ? fragments[0].scene : assembleCampus(fragments);
  const brickSidewalks = version === 2 && style === 'brick-sidewalks';
  const paper = version === 2 && (style === 'paper' || brickSidewalks);
  if (exactRoads) restoreRoadGeometry(model, supplementScene(exactRoads));
  if (brickSidewalks) prepareBrickSidewalks(model);
  const applyPalette = paper ? modelPalette(model) : null;
  if (version === 2 && terrain.length) reuseTerrain(model, fragments.slice(0, terrain.length + 1), blocks, applyPalette);
  if (version === 2 && facades) reuseFacadeDetails(model, fragments[blocks.length - 1].scene, facades.materials, applyPalette);
  model.userData.paperAppearance = paper;
  separateLibraryWindows(model);
  const stats = { ...fixModel(model, brickSidewalks), blocks: blocks.length };
  if (style !== 'voxel') restoreNorthRoad(model);
  if (fittedTurf) applyFittedTurf(model, supplementScene(fittedTurf));
  const buildingTargets = buildingZones?.length ? registerBuildingTargets(model) : null;
  const { box, scale } = normalize(model, referenceBounds);
  if (buildingTargets) {
    for (const {mesh,empty} of buildingTargets.values()) if (empty) mesh.visible = false;
  }
  const pick = buildPickMap(model);
  addStoneInscription(model);
  const deferredList = Array.isArray(deferred) ? deferred.filter(block => validAsset(block) && typeof block.file === 'string') : [];
  let deferredPromise = null;
  function streamDeferred(onZone) {
    if (deferredPromise || !deferredList.length) return deferredPromise ?? Promise.resolve([]);
    deferredPromise = (async () => {
      const zDraco = new DRACOLoader().setDecoderPath('./libs/draco/');
      if (mobile) zDraco.setWorkerLimit(1);
      const zLoader = new GLTFLoader().setDRACOLoader(zDraco);
      const loadedZones = [];
      for (const block of deferredList) {
        try {
          const url = new URL(block.file, manifestUrl);
          url.searchParams.set('v', block.revision);
          const gltf = await loadCampusBlock(zLoader, cache, url, block.bytes, () => {});
          const zone = gltf.scene;
          zone.name = block.name || block.file;
          if (brickSidewalks) prepareBrickSidewalks(zone);
          zone.userData.paperAppearance = paper;
          fixModel(zone, brickSidewalks);
          model.add(zone);
          model.updateMatrixWorld(true);
          appendPickMap(zone, pick);
          loadedZones.push(zone);
          onZone?.(zone, block);
        } catch (err) {
          console.warn('[model] 远区模型后台加载失败', block.name || block.file, err);
        }
      }
      zDraco.dispose();
      return loadedZones;
    })();
    return deferredPromise;
  }
  const streamBuildings = buildingTargets
    ? changed => createBuildingStream(buildingZones,{cache,manifestUrl,model,targets:buildingTargets,mobile,changed})
    : null;
  return { model, streamBuildings, grassLayout:buildingTargets ? grassLayout : null, animations: [], box, scale, pick, stats, deferredCount: deferredList.length, streamDeferred };
}

// Restore the exact seam vertices from the source export while keeping the game materials.
function restoreRoadGeometry(model, source) {
  const roads = new Map(source.children.map(node => [node.userData.name || node.name, node]));
  model.traverse(node => {
    const name = node.userData.name || node.name;
    const original = roads.get(name);
    if (!original) return;
    const targetMeshes = node.isMesh ? [node] : node.children.filter(child => child.isMesh);
    const sourceMeshes = original.isMesh ? [original] : original.children.filter(child => child.isMesh);
    if (targetMeshes.length !== sourceMeshes.length) throw new Error('道路补面与模型不匹配：' + node.name);
    for (let i = 0; i < targetMeshes.length; i++) {
      targetMeshes[i].geometry = sourceMeshes[i].geometry;
    }
    roads.delete(name);
  });
  if (roads.size) throw new Error('校园模型缺少待替换的道路网格');
}

// The fitted mesh is in model coordinates, and is used by both rendering and physics.
function applyFittedTurf(model, source) {
  let ground;
  model.traverse(mesh => {
    if (mesh.isMesh && (mesh.userData.name || mesh.name) === '校园草地 · 剩余地表') ground = mesh;
  });
  if (!ground) throw new Error('校园模型缺少待替换的草地网格');
  const mesh = source.children[0];
  if (!mesh?.isMesh) throw new Error('校园草地补面无效');
  model.updateMatrixWorld(true);
  const toGround = ground.matrixWorld.clone().invert().multiply(model.matrixWorld);
  mesh.geometry.applyMatrix4(toGround);
  if (!ground.geometry.boundingBox) ground.geometry.computeBoundingBox();
  mesh.geometry.computeBoundingBox();
  const originalBounds = ground.geometry.boundingBox;
  const fittedBounds = mesh.geometry.boundingBox;
  if (fittedBounds.min.y < originalBounds.min.y - .01 || fittedBounds.max.y > originalBounds.max.y + .01) {
    throw new Error('校园草地补面的标高超出原模型范围');
  }
  mesh.geometry.computeVertexNormals();
  ground.geometry = mesh.geometry;
  ground.castShadow = false;
  ground.userData.fittedTurf = true;
  model.userData.fittedTurf = true;
  // This support mesh preserves the old elevation outside the lake cutout.
  const drySupport = source.children[1];
  if (drySupport?.isMesh && (drySupport.userData.name || drySupport.name) === '校园地表 · 陆地支撑') {
    drySupport.visible = false;
    drySupport.userData.dryTurfSupport = true;
    model.add(drySupport);
  }
}

// 精确地形和窗框沿用现有几何，颜色优先采用新模型的同名材质。
function modelPalette(model) {
  const byName = new Map();
  const solid = new Map();
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!byName.has(material.name)) byName.set(material.name, material);
    }
  });
  return mesh => {
    if (!mesh.isMesh) return;
    const pick = material => {
      const next = byName.get(material.name);
      if (!next) return material;
      if (!next.map || mesh.geometry.hasAttribute('uv')) return next;
      if (!solid.has(next)) {
        const flat = next.clone();
        flat.map = null;
        solid.set(next, flat);
      }
      return solid.get(next);
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(pick) : pick(mesh.material);
  };
}

/** 修复：隐藏展示地面、清理空节点、补法线、开启阴影、修正缩放异常，并打上材质效果补丁 */
function fixModel(model, brickSidewalks) {
  const stats = { meshes: 0, removedEmpty: 0, fixedNormals: 0, fixedScale: 0 };
  const paperLawn = new Map();
  const louverMaterial = new THREE.MeshStandardMaterial({
    name: '社区百叶 · 深灰哑光铝', color: 0x3b424a, roughness: 0.58, metalness: 0.16, side: THREE.DoubleSide,
  });

  const hidden = [];
  model.traverse(o => {
    const name = o.userData.name || o.name;
    const oldPlazaLawn = brickSidewalks && name === 'library_square__图书馆广场低草坪';
    if (name.includes('仅渲染用地面') || HIDDEN_NODES.has(name) || oldPlazaLawn) hidden.push(o);
  });
  hidden.forEach((o) => o.removeFromParent());

  model.traverse((o) => {
    // 负缩放是 GLB 的镜像变换。取绝对值会把图书馆停车棚翻进精工湖。
    for (const axis of ['x','y','z']) {
      if (!Number.isFinite(o.scale[axis]) || o.scale[axis] === 0) {
        o.scale[axis] = 1;
        stats.fixedScale++;
      }
    }
    if (!o.isMesh) return;
    stats.meshes++;
    const g = o.geometry;
    if ((o.userData.name || o.name) === LIBRARY_MEADOW) {
      // Retain the boundary as a planting guide and render the continuous campus turf underneath.
      o.visible = false;
      return;
    }
    if ((o.userData.name || o.name) === LIBRARY_HEDGE_BED) {
      // The grass inserts sit inside the paving footprint. Raise their finished surface
      // above the adjacent stone's tessellation so it cannot win the depth test.
      o.position.y += .035;
    }
    if ((o.userData.name || o.name) === 'library_square__夏季树冠 · hedge') {
      // 图书馆南侧灌木网格原模型底面偏高导致悬空，按包围盒贴实压入草坪基床
      g.computeBoundingBox();
      const minY = g.boundingBox ? g.boundingBox.min.y : 0.6;
      o.position.y -= Math.max(0.45, minY - 0.08);
    }
    if (!g.attributes.normal) { g.computeVertexNormals(); stats.fixedNormals++; }
    const initMats = Array.isArray(o.material) ? o.material : [o.material];
    o.castShadow = !initMats.every(m => m && NO_CAST_SHADOW_MATERIAL.test(m.name || ''));
    o.receiveShadow = true;

    // 水面单独克隆一份材质（它们和铺装共用调色板材质），这样才能做到“不积雪、冬天结冰”
    if (WATER.test(o.name) || WATER.test(o.material.name)) o.material = o.material.clone();
    // 底座同理：单独一份材质，好给它设置深度偏移
    if (/^site_base/.test(o.name)) o.material = o.material.clone();
    // 幕墙共用调色板，独立材质使每栋楼保留自己的楼层和夜灯配置。
    const name = o.userData.name || o.name;
    const matsForCheck = Array.isArray(o.material) ? o.material : [o.material];
    const hasOwnerFloorGlass = matsForCheck.some(m => m && isWindowGlass(m)) && Boolean(ownerGlassKind(o));
    const dirtPath = CAMPUS_VARIANT.id !== 'voxel' && /精工湖土质步道|土质步道/.test(name);
    if (dirtPath || hasOwnerFloorGlass || CIVIC_NIGHT_GLASS.test(name) || FLOOR_GLASS.has(name) || name === LIBRARY_MULLIONS || name === '图书馆 · 北立面窗框' || name === LIBRARY_HEDGE_BED || CURRENT_LIBRARY_PLAZA.test(name) || LIBRARY_PLAZA_STONE.test(name)) {
      const isolate = material => {
        const copy = material.clone();
        // Three 克隆 userData，但不克隆 onBeforeCompile。
        delete copy.userData.fxPatched;
        if (dirtPath) {
          // 泥土步道：只保留干净泥色，不继承广场/铺装的分缝、纹理线条和表面噪声定义
          copy.defines = { ...(copy.defines || {}) };
          for (const flag of ['IS_PLAZA','IS_PAVING','IS_ASPHALT','IS_COBBLESTONE','IS_DRY_FINISH','IS_LAWN','IS_GRASS','IS_VEG','IS_NIGHT_GROUND']) delete copy.defines[flag];
          copy.map = null;
          copy.bumpMap = null;
          copy.normalMap = null;
          copy.roughnessMap = null;
          copy.metalnessMap = null;
          copy.color.setHex(0x7b5b3c);
          copy.roughness = 1.0;
          copy.metalness = 0;
          copy.envMapIntensity = 0;
        }
        return copy;
      };
      o.material = Array.isArray(o.material) ? o.material.map(isolate) : isolate(o.material);
    }
    o.material = Array.isArray(o.material) ? o.material.map(litFromUnlit) : litFromUnlit(o.material);
    if (model.userData.paperAppearance) {
      const lawnNode=/草地|草坪|草坡|土坡|草面|绿篱底|地被种植带|绿化带|院落绿地|^南门校正 · (?:入口方格绿格|入口绿岛$|图书馆南广场绿地)/.test(name);
      const verge = name === '道路改版 · 内环1米绿化带';
      const restoreGrass=material=>{
        if (verge && /路缘|侧石/.test(material.name)) {
          const curb=material.clone();
          curb.roughness=.98;
          curb.metalness=0;
          curb.envMapIntensity=0;
          delete curb.userData.fxPatched;
          return curb;
        }
        if (!lawnNode&&!LAWN_MATERIALS.has(material.name)&&material.name!=='裸地 · 土色') return material;
        const key = verge ? 'verge:' + material.id : material;
        if (!paperLawn.has(key)) {
          const lawn=material.clone();
          lawn.map=null;
          lawn.color.setRGB(.17,.32,.085);
          Object.assign(lawn.userData,{fxPatched:false,paperLawn:true});
          if (verge) { lawn.roughness = .98; lawn.metalness = 0; lawn.envMapIntensity = 0; }
          paperLawn.set(key,lawn);
        }
        return paperLawn.get(key);
      };
      o.material=Array.isArray(o.material)?o.material.map(restoreGrass):restoreGrass(o.material);
    }

    // 一~四社区百叶横片导出时复用了「玻璃 2」，还原为深灰哑光铝百叶，不按玻璃幕墙反光/亮灯
    if (/百叶横片/.test(name)) {
      const swapLouver = m => (m && m.name === '玻璃 2' ? louverMaterial : m);
      o.material = Array.isArray(o.material) ? o.material.map(swapLouver) : swapLouver(o.material);
    }

    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.some(isWindowGlass)) addWindowCharts(g);
    for (const m of mats) {
      if (isWindowGlass(m)) {
        m.roughness = Math.min(m.roughness, m.name.includes('窗扇') ? .27 : .20);
        m.metalness = 0;
        m.envMapIntensity = 1.25;
        m.side = THREE.DoubleSide;
        const isLib = ownerGlassKind(o) === 'libraryGlass';
        const isAuthoredInset = /^内嵌窗|学院楼 · .*玻璃|低反射中空玻璃|餐厅 · 天光玻璃|二餐 · 夹层玻璃|暗色楼梯玻璃|^天窗$|弧面采光板/.test(m.name);
        // 图书馆/内嵌窗轻推 (-1/-2)，避免穿透前方 3D 窗框；普通玻璃保持更深的偏移压过共面背板。
        m.polygonOffset = true;
        m.polygonOffsetFactor = (isLib || isAuthoredInset) ? -1 : -3;
        m.polygonOffsetUnits = (isLib || isAuthoredInset) ? -2 : -9;
        if (isAuthoredInset) m.defines = { ...m.defines, IS_AUTHORED_GLASS: '' };
      }
      if (m.name === '深灰氧化铝' || m.name === '学院楼 · 炭灰窗框') {
        m.polygonOffset = true;
        m.polygonOffsetFactor = -2;
        m.polygonOffsetUnits = -5;
      }
      if (m.name === '金属 1' && name === '图书馆 · 北立面窗框') {
        m.polygonOffset = true;
        m.polygonOffsetFactor = -1;
        m.polygonOffsetUnits = -5;
      } else if (m.name === '金属 1' && name !== LIBRARY_MULLIONS && ownerGlassKind(o) !== 'libraryGlass') {
        m.polygonOffset = true;
        m.polygonOffsetFactor = 1;
        m.polygonOffsetUnits = 2;
      }
      if (m.name === '校园材质 12' || m.name === '校园材质 21') {
        m.polygonOffset = true;
        m.polygonOffsetFactor = -3;
        m.polygonOffsetUnits = -9;
      }
      if (m.name === '校园材质 47') {
        // 校外公路（校园材质 47）与下方旧沥青（道路 7）同处平地，必须给同等或更强的 polygonOffset，
        // 否则道路 7 的 -1/-3 在大角度远距会把地下 14cm 的旧锯齿三角顶穿到主路表面。
        m.polygonOffset = true;
        m.polygonOffsetFactor = -1;
        m.polygonOffsetUnits = -5;
      }
      if (m.name === '校园地表 · 上层封缝底板') {
        m.polygonOffset = true;
        m.polygonOffsetFactor = 3;
        m.polygonOffsetUnits = 6;
      }
      // 全金属但没有环境反射的材质会发黑；本模型里橙砖是纯自发光材质（底色黑），金属度清零即可
      if (m.metalness === 1 && !m.metalnessMap) m.metalness = 0;
      if (m.map) m.map.anisotropy = 4;
      const pavilionColor = model.userData.paperAppearance && PAVILION_BASE_COLORS[m.name];
      if (pavilionColor) m.color.setRGB(...pavilionColor);
      // 仅对无贴图纯色雪版材质套用去雪底色；已烘焙实拍贴图（如 terracotta7 / grass-daylight）保持原色
      if (!model.userData.paperAppearance && !m.map && (m.name === '裸地 · 土色' || LAWN_MATERIALS.has(m.name))) m.color.setRGB(0.185, 0.285, 0.044);
      if (!model.userData.paperAppearance && !m.map && DESNOW_COLORS[m.name]) m.color.setRGB(...DESNOW_COLORS[m.name]);
      // 土路改成纯泥土地色：哑光、无铺装分缝/颗粒线条，不再走铺砖/广场程序的贴图与勾缝
      if (dirtPath) {
        m.color.setHex(0x7b5b3c);
        m.roughness = 1.0;
        m.metalness = 0;
      }
      const offset = /^site_base/.test(o.name) ? 4 : /^landscape__/.test(o.userData.name || o.name) ? 2 : /· campus · veg$/.test(m.name) ? 2 : /· grass · veg$/.test(m.name) ? 1 : 0;
      if (offset) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset * 2 });
      // Keep the glazing and its frames ahead of the backing surface when
      // the campus-scale depth buffer can't resolve their separation.
      if (m.name === '精工湖土质步道' || m.name === '湿地栈道深红褐木' || /^(?:第一操场|红色跑道|蓝色跑道|球场绿色|操场草坪|球场砖红塑胶|篮球场灰绿塑胶|网球及乒乓球蓝面|排球场深青绿铺装|草球场|蓝色硬地球场)/.test(m.name)) Object.assign(m, {
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8,
      });
      if (name === LIBRARY_GLAZING || name === LIBRARY_MULLIONS) Object.assign(m, {
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: name === LIBRARY_GLAZING ? -10 : -12,
      });
      if (CURRENT_LIBRARY_PLAZA.test(name) || LIBRARY_PLAZA_STONE.test(name) || name === LIBRARY_HEDGE_BED) Object.assign(m, {
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: LIBRARY_PLAZA_STONE.test(name) ? -12 : -14,
      });
      if (name === LIBRARY_PLAZA_INLAY) Object.assign(m, {
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -13,
      });
      // 方块已删除相邻内面，保留外侧绕序。水岸和原始薄片仍用原材质。
      if (o.userData.voxel && !isWindowGlass(m)) m.side = THREE.FrontSide;
      const kind=materialKind(o,m);
      patchMaterial(m,kind);
      if (kind==='libraryGlass') {
        o.userData.skipBatch=true;
        const compile=m.onBeforeCompile;
        m.onBeforeCompile=shader=>{
          compile(shader);
          shader.fragmentShader=shader.fragmentShader.replace('lampColor * level * lighting * upright;', `lampColor * level * lighting * upright * .93;
            float bay=(abs(face.x)>abs(face.z)?p.z:p.x)/1.55;
            float bar=1.-smoothstep(.025,.045+min(.13,fwidth(bay)*.55),abs(fract(bay)-.5));
            float room=fract(sin(floor(bay/3.)*41.23+floor(p.y/4.)*13.17)*43758.5);
            outgoingLight*=1.-lighting*upright*(.72*bar+.15*(1.-room));`);
        };
        m.customProgramCacheKey=()=> 'library-lakefix';
      }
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
    mesh.userData.dynamicGeometry = true;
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
function normalize(model, referenceBounds) {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3();
  if (Array.isArray(referenceBounds) && referenceBounds.length === 6 && referenceBounds.every(Number.isFinite)) {
    box.min.set(referenceBounds[0], referenceBounds[1], referenceBounds[2]);
    box.max.set(referenceBounds[3], referenceBounds[4], referenceBounds[5]);
  } else {
    model.traverse((o) => { if (o.isMesh && o.visible) box.expandByObject(o); });
  }
  const size = box.getSize(new THREE.Vector3());
  const scale = TARGET_SIZE / Math.max(size.x, size.y, size.z);
  const center = box.getCenter(new THREE.Vector3());

  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  model.updateMatrixWorld(true);

  const out = box.clone();
  out.min.multiplyScalar(scale).add(model.position);
  out.max.multiplyScalar(scale).add(model.position);
  return { box: out, scale };
}

/** 拾取映射：mesh → 所属根节点 → 映射表里的名称与介绍 */
function appendPickMap(root, pick) {
  const { meshes, byId } = pick;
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
  visit(root, null);
}

function buildPickMap(model) {
  const pick = { meshes: [], byId: new Map() };
  appendPickMap(model, pick);
  return pick;
}

/** 节点路径（给信息面板展示）*/
export function nodePath(obj, stopAt) {
  const parts = [];
  for (let o = obj; o && o !== stopAt; o = o.parent) parts.unshift((o.userData.name || o.name || '').split(' | ')[0]);
  return parts.filter(Boolean).join(' / ');
}


// 本版 GLB 将北路与广场合并。沿骑行颠簸中心线分离车行道，保持原顶点与标高。
function restoreNorthRoad(model) {
  const path=[[-254,192],[-148,115],[-125,112],[152,113],[172,119],[248,177],[292,180.5]];
  const onRoad=(x,z)=>path.slice(1).some(([b,d],i)=>{
    const [a,c]=path[i], dx=b-a,dz=d-c;
    const t=THREE.MathUtils.clamp(((x-a)*dx+(z-c)*dz)/(dx*dx+dz*dz),0,1);
    return Math.hypot(x-a-t*dx,z-c-t*dz)<6.4;
  });
  const stone=new THREE.MeshStandardMaterial({name:'石子路铺装',roughness:.94});
  patchMaterial(stone,'cobblestone');
  const parts=[];
  model.traverse(o=>{
    if(!o.isMesh||o.material.name!=='图书馆广场浅灰石砖'||!o.geometry.index) return;
    const g=o.geometry,p=g.attributes.position,road=[],rest=[],idx=g.index.array;
    for(let i=0;i<idx.length;i+=3) {
      const a=idx[i],b=idx[i+1],c=idx[i+2];
      const z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3;
      const x=(p.getX(a)+p.getX(b)+p.getX(c))/3;
      (z>104&&z<200&&p.getY(a)<.12&&onRoad(x,z)?road:rest).push(a,b,c);
    }
    if(!road.length) return;
    const geo=g.clone(); geo.setIndex(road);
    const part=new THREE.Mesh(geo,stone);
    part.name='图书馆北路鹅卵石';
    part.receiveShadow=true;
    part.userData.skipBatch=true;
    parts.push([o,part]);
    g.setIndex(rest);
  });
  for(const [o,part] of parts) o.add(part);
}

// 只在原石背面加透明题字，原网格、正面碑文及底座保持不变。
function addStoneInscription(model) {
  if (!model.getObjectByName('校区_06-05_5') || !model.getObjectByName('校区_06-05_13')) return;
  const canvas=document.createElement('canvas');
  canvas.width=256; canvas.height=2048;
  const ctx=canvas.getContext('2d');
  ctx.font='bold 202px "Kaiti SC","STKaiti","KaiTi","Songti SC",serif';
  ctx.textAlign='center'; ctx.textBaseline='middle';
  for(const [i,ch] of [...'崇德尚善精工铸新'].entries()) {
    const y=116+i*252+(i>=4?32:0);
    for(const [d,color] of [[5,'#cdad8e'],[-5,'#3a1613'],[0,'#ac3024']]) {
      ctx.fillStyle=color;
      ctx.fillText(ch,128+d*.6,y+d);
    }
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace; map.anisotropy=4;
  const material=new THREE.MeshStandardMaterial({map,transparent:true,depthWrite:false,
    roughness:1,emissiveMap:map,emissive:0xab9797,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
  const inscription=new THREE.Mesh(new THREE.PlaneGeometry(.72,5.65),material);
  inscription.name='精工湖题字石背面刻字';
  inscription.position.set(21,4.05,-43.548);
  inscription.userData.skipBatch=true;
  inscription.raycast=()=>{};
  model.add(inscription);
}

// 北立面外层玻璃合并在两个校区分块中，需在材质分类前划归图书馆。
function separateLibraryWindows(model) {
  for(const name of ['校区_05-06_3','校区_06-06_3']) {
    const mesh=model.getObjectByName(name);
    if(!mesh?.geometry.index || !isWindowGlass(mesh.material)) continue;
    const g=mesh.geometry, p=g.attributes.position, idx=g.index.array;
    const front=[],rest=[];
    for(let i=0;i<idx.length;i+=3) {
      const a=idx[i],b=idx[i+1],c=idx[i+2];
      const x=(p.getX(a)+p.getX(b)+p.getX(c))/3;
      const z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3;
      (x>=-72&&x<=95&&z>125&&z<199?front:rest).push(a,b,c);
    }
    if(!front.length) continue;
    const geo=g.clone();geo.setIndex(front);
    const windows=new THREE.Mesh(geo,mesh.material);
    windows.name='图书馆北立面窗带_'+name;
    mesh.add(windows);
    g.setIndex(rest);
  }
}
