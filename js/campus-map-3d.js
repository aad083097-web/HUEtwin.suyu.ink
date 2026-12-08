// 管理端三维投放视图 · 双模式
//   real —— 自由飞行（WASD + 指针锁定），准星投放
//   plan —— 正射图：正交相机垂直俯视，只能平移/缩放，可连续放大
// 坐标约定：模型不做任何缩放/平移，场景坐标与库里的 x/z 完全一致（米制，x 东西、z 南北、y 高度）。
// 投放物是「真的」：树木走游戏同款 ez-tree，路灯走游戏同款灯杆，自定义模型走 GLB，
// 落一次点场景里就多一棵树/一盏灯，所见即所得。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { createTrees } from './trees.js';
import { addCampusHedges } from './campusHedges.js';
import { createNight, createSurfaceHeight } from './night.js';
import { createGrass } from './grass.js';
import { makeContentModel } from './echo/campus-content-model.js';
// 和游戏前端同一套「内部像素预算」：编辑器不再按 devicePixelRatio×2 出图，
// 否则 Retina 上一帧就是 5MP＋，改一个投放点都要重画整张地图。
import { drawScaleFor } from './render-scale.mjs';
import { bikeModel } from './echo/bicycle-model.js';
import { makeElectricScooter } from './echo/electric-scooter.js';

const DEFAULT_MANIFEST = './models/campus-blocks/manifest-093c5490f996e16b-brick-sidewalks.json';
const DEFAULT_TREES = './js/data/trees.json';
const DEFAULT_NIGHT = './js/data/night.json';

export const KINDS = { tree: '树木', lamp: '路灯', prop: '摆件', cat: '流浪猫', dog: '流浪狗', bicycle: '自行车', scooter: '电单车', npc: 'NPC' };
const COLORS = { tree: '#237456', lamp: '#b96e09', prop: '#7a5c3e', cat: '#a33e66', dog: '#8b532f', bicycle: '#276ec5', scooter: '#624ec4', npc: '#2f7d8a' };

// 水面：判定树、灯不能落在水里（和游戏里的 PURE_WATER 一致）
const WATER = /湖水$|湿地水$|景观池塘灰绿水$|池塘\s*·\s*清蓝水面$/;
// 模型里自带的树/灌木：管理端用游戏同款植被重画，这些旧网格先藏起来
const BAKED_VEG = /树冠|乔灌|夏季树冠|shrubs|低矮绿植|湖心岛植被/;

// 正射图的视野高度（zoom = 1 时画面竖向覆盖的米数）
const ORTHO_HEIGHT = 1300;
const MIN_ZOOM = 0.32;
const MAX_ZOOM = 320;
const PLAN_EYE = 1400;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const resolve = path => new URL(path, location.href).href;
const signature = rows => rows.map(row => row.join(',')).join('|');

async function fetchWithProgress(url, onProgress) {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error('模型加载失败 ' + response.status);
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body || !total) {
    const buffer = await response.arrayBuffer();
    onProgress?.(buffer.byteLength, buffer.byteLength);
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onProgress?.(received, total);
  }
  const buffer = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.byteLength; }
  return buffer.buffer;
}

// unlit 的砖墙在三维预览里像贴图，换成受光材质后高差才看得出来
function relight(root) {
  root.traverse(node => {
    if (!node.isMesh) return;
    const list = Array.isArray(node.material) ? node.material : [node.material];
    const next = list.map(material => {
      if (!material || !material.isMeshBasicMaterial || !material.map) return material;
      return new THREE.MeshLambertMaterial({
        name: material.name, color: material.color?.clone() ?? new THREE.Color(0xffffff),
        map: material.map, side: material.side, transparent: material.transparent,
        opacity: material.opacity, alphaTest: material.alphaTest, vertexColors: material.vertexColors,
      });
    });
    node.material = Array.isArray(node.material) ? next : next[0];
  });
}

function disposeGroup(group) {
  group.traverse(node => {
    if (!node.isMesh) return;
    node.geometry?.dispose?.();
    const material = node.material;
    if (Array.isArray(material)) material.forEach(item => item?.dispose?.());
    else material?.dispose?.();
  });
}

/**
 * 挂载三维投放视图
 * @param {HTMLElement} host 容器（宽高由外部决定）
 * @param {object} options { onPick(x,z), onSelect(id), onStatus(text), onReady(stats), mode }
 */
export function createCampusMap3d(host, options = {}) {
  const manifestUrl = resolve(options.manifestUrl ?? DEFAULT_MANIFEST);
  const treesUrl = resolve(options.treesUrl ?? DEFAULT_TREES);
  const nightUrl = resolve(options.nightUrl ?? DEFAULT_NIGHT);

  host.classList.add('map3d');
  const canvas = document.createElement('canvas');
  canvas.className = 'map3d-canvas';
  canvas.setAttribute('aria-label', '三维校园投放视图');
  const overlay = document.createElement('div');
  overlay.className = 'map3d-overlay';
  const progress = document.createElement('div');
  progress.className = 'map3d-progress';
  progress.textContent = '正在载入校园模型…';
  const hint = document.createElement('div');
  hint.className = 'map3d-hint';
  const crosshair = document.createElement('div');
  crosshair.className = 'map3d-crosshair';
  crosshair.hidden = true;
  overlay.append(progress, hint, crosshair);
  host.append(canvas, overlay);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  // 内部渲染短边最多 1080，再交给浏览器放大；自适应时再乘 0.6~1。
  // 交互式编辑器要的是「点得准、改得跟手」，不是满 Retina 的超采样。
  let renderScale = 1, slowFrames = 0, fastFrames = 0, lastCost = 0, calmUntil = 0;
  const drawScale = () => drawScaleFor({
    shortSide: Math.min(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight)),
    dpr: globalThis.devicePixelRatio || 1,
    mobile: false, level: 2, resolution: renderScale, targetShortSide: 1080,
  });
  renderer.setPixelRatio(drawScale());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor('#ece6da', 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ece6da');
  const FOG = new THREE.Fog('#ece6da', 1800, 3600);
  scene.fog = FOG;

  // ---- 两台相机：透视（自由飞行） / 正交（正射图） ----
  const camera = new THREE.PerspectiveCamera(48, 1, 1.2, 8000);
  const HOME = { pos: new THREE.Vector3(0, 620, 880), target: new THREE.Vector3(0, 0, -40) };
  camera.position.copy(HOME.pos);

  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
  const plan = { cx: 0, cz: 0, zoom: 0.92 };

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.minDistance = 12;
  controls.maxDistance = 3200;
  controls.maxPolarAngle = Math.PI * 0.492;
  controls.target.copy(HOME.target);
  controls.addEventListener('change', () => { dirty = true; });

  // 和游戏一致的朝向：太阳在南偏西、天光偏冷
  scene.add(new THREE.HemisphereLight(0xfffdf6, 0x9e937f, 2.0));
  const sun = new THREE.DirectionalLight(0xfff3dc, 2.3);
  sun.position.set(-620, 980, 520);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xdfe8f0, 0.7);
  fill.position.set(700, 420, -560);
  scene.add(fill);

  const modelGroup = new THREE.Group();     // 校园模型本体（无变换，坐标即米制）
  const hedgeLayer = new THREE.Group();     // 游戏同款绿篱
  const treeLayer = new THREE.Group();      // 游戏同款树木（ez-tree，带 LOD）
  const lampLayer = new THREE.Group();      // 路灯灯杆
  const grassLayer = new THREE.Group();     // 草坪
  const animalLayer = new THREE.Group();    // 已有猫狗
  const markerLayer = new THREE.Group();    // 投放点小圆圈
  const contentLayer = new THREE.Group();   // 自定义 GLB 本体
  const vehicleLayer = new THREE.Group();   // 投放的单车 / 电车（游戏同款车模）
  const routeLayer = new THREE.Group();     // NPC 巡逻路线与行进预览
  const placedTreeLayer = new THREE.Group();// 投放出来的树
  const placedLampLayer = new THREE.Group();// 投放出来的路灯
  treeLayer.add(placedTreeLayer);
  lampLayer.add(placedLampLayer);
  scene.add(modelGroup, hedgeLayer, treeLayer, lampLayer, grassLayer, animalLayer, contentLayer,
    vehicleLayer, routeLayer, markerLayer);

  const surfaces = [];                      // 可落点的模型 mesh
  const land = [];                          // 落地高度查询用的非水面 mesh
  const waterMeshes = [];                   // 水面：树和灯不能长在水里
  const markers = new Map();                // id → group
  const contentModels = new Map();          // type.model → Promise<{root}>
  const state = {
    placements: [], selection: new Set(), hovered: null, draft: null, animals: [], types: [],
    mode: options.mode === 'plan' ? 'plan' : 'real',
    placing: null,
    route: null,
    layers: { trees: true, hedges: true, lamps: true, grass: true, animals: true, placements: true },
  };

  let dirty = true, disposed = false, tween = null, treeCount = 0, animalCount = 0, lampCount = 0, trees = null, grass = null;
  let mainScene = null;

  // 两种模式都不用轨道相机：自由飞行走 fly 那套 WASD，正射图自己平移缩放
  controls.enabled = false;
  if (state.mode === 'plan') scene.fog = null;

  // ---- 高度查询：和游戏一样，把朝上的三角面建成网格索引，查询是 O(1)（逐点射线在上万网格上太慢）----
  let surfaceQuery = null, waterQuery = null, lawnQuery = null;
  function buildGroundIndex() {
    const roof = /屋面|屋盖|围墙|外墙/;
    const isWaterMesh = mesh => {
      const name = mesh.userData.name || mesh.name;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      return WATER.test(name) || materials.some(material => WATER.test(material?.name ?? ''));
    };
    surfaceQuery = createSurfaceHeight(modelGroup, mesh => mesh.visible && !isWaterMesh(mesh) && !roof.test(mesh.userData.name || mesh.name));
    waterQuery = createSurfaceHeight(modelGroup, mesh => isWaterMesh(mesh), 0.2);
    lawnQuery = createSurfaceHeight(modelGroup, mesh => mesh.visible && /草坪|草地|绿地|草坡|花草地|种植/.test(mesh.userData.name || mesh.name));
  }
  const surfaceAt = (x, z) => (surfaceQuery ? surfaceQuery(x, z) : undefined);
  const groundAt = (x, z) => surfaceAt(x, z) ?? 0;
  function inWater(x, z) {
    const surface = waterQuery?.(x, z);
    if (surface === undefined) return false;
    const ground = surfaceAt(x, z);
    return ground === undefined || surface >= ground - .06;
  }

  // ---- 投放点小圆圈：不画图钉，只有一圈 + 圆心，按屏幕像素保持恒定大小 ----
  // 选中/悬停时额外点亮一圈金色光圈，这样框选一批时一眼看得出哪些被圈进去了。
  const HALO = '#b9853a';
  function markerGroup(kind, selected) {
    const group = new THREE.Group();
    const color = COLORS[kind] ?? '#6b6459';
    // depthTest 关掉：树丛、建筑都不该把落点遮没，编辑时要一眼看到点在哪
    const material = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: selected ? .95 : .78, depthWrite: false,
      depthTest: false, toneMapped: false, side: THREE.DoubleSide,
    });
    const outer = selected ? 2.6 : 2.0;
    const inner = selected ? 1.9 : 1.42;
    const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 32), material);
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 8;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(selected ? .52 : .32, 16), material);
    dot.rotation.x = -Math.PI / 2;
    dot.renderOrder = 8;
    const haloMaterial = new THREE.MeshBasicMaterial({
      color: HALO, transparent: true, opacity: .9, depthWrite: false,
      depthTest: false, toneMapped: false, side: THREE.DoubleSide,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(2.9, 3.75, 40), haloMaterial);
    halo.rotation.x = -Math.PI / 2;
    halo.renderOrder = 9;
    halo.visible = false;
    group.add(ring, dot, halo);
    group.userData.marker = { ring, dot, halo, material, haloMaterial };
    return group;
  }

  /** 只改样式不重建：框选拖动时每秒要变十几次选中集，重建整层会闪 */
  function applyMarkerStyle(group, { selected, hovered }) {
    const parts = group.userData.marker;
    if (!parts) return;
    const lit = selected || hovered;
    parts.halo.visible = lit;
    parts.haloMaterial.color.set(hovered ? '#e6b466' : HALO);
    parts.haloMaterial.opacity = hovered ? 1 : .82;
    parts.material.opacity = lit ? .98 : .78;
    parts.ring.scale.setScalar(selected ? 1.18 : 1);
    parts.dot.scale.setScalar(lit ? 1.4 : 1);
  }

  function applySelection() {
    for (const [id, group] of markers) {
      applyMarkerStyle(group, { selected: state.selection.has(id), hovered: state.hovered === id });
    }
    dirty = true;
  }

  function clearGroup(group) {
    for (const child of [...group.children]) {
      group.remove(child);
      disposeGroup(child);
    }
  }

  // ---- 自定义 GLB 本体 ----
  function contentFor(typeId) {
    const type = state.types.find(item => item.id === typeId);
    if (!type?.model) return null;
    if (!contentModels.has(type.id)) {
      contentModels.set(type.id, makeContentModel(type).catch(error => {
        contentModels.delete(type.id);
        throw error;
      }));
    }
    return contentModels.get(type.id);
  }

  function attachContent(placement, y) {
    const point = contentFor(placement.type);
    if (!point) return;
    void point.then(({ root }) => {
      if (disposed) return;
      // 同一投放点只保留一份（重建时旧的异步结果可能晚到）
      for (const child of [...contentLayer.children]) {
        if (child.userData.content === placement.id) { contentLayer.remove(child); disposeGroup(child); }
      }
      // 同一个类型可能被投放多次，每次都要单独克隆，不能共用同一个对象
      const model = root.clone(true);
      model.position.set(placement.x, y, placement.z);
      model.rotation.y = -THREE.MathUtils.degToRad(Number(placement.bearing) || 0);
      model.userData.content = placement.id;
      contentLayer.add(model);
      dirty = true;
    }).catch(error => console.warn('[三维投放] 自定义模型未加载', placement.name, error));
  }

  // ---- 投放标记 ----
  /** 让自定义模型图层和当前投放列表对齐：缺的补上、多的删掉、已有的不动 */
  function syncContent() {
    const wanted = new Map();
    for (const point of state.placements) if (point.type) wanted.set(point.id, point);
    for (const child of [...contentLayer.children]) {
      if (!wanted.has(child.userData.content)) { contentLayer.remove(child); disposeGroup(child); }
    }
    for (const [id, point] of wanted) {
      if (contentLayer.children.some(child => child.userData.content === id)) continue;
      const y = Number.isFinite(point.ground) ? point.ground : groundAt(point.x, point.z);
      attachContent(point, y);
    }
  }

  // 每次投放/移动都全量重建的话，几十个投放点就要重建几百个网格，点一下卡两百毫秒。
  // 改成按 id 复用：只补新的、删没了的、更新已有的位置与朝向。
  function rebuildMarkers() {
    const seen = new Set();
    for (const point of state.placements) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) continue;
      seen.add(point.id);
      const y = Number.isFinite(point.ground) ? point.ground : groundAt(point.x, point.z);
      let group = markers.get(point.id);
      if (group && group.userData.kind !== point.kind) {
        markerLayer.remove(group);
        disposeGroup(group);
        markers.delete(point.id);
        group = null;
      }
      if (!group) {
        group = markerGroup(point.kind, false);
        group.userData.kind = point.kind;
        group.userData.id = point.id;
        markers.set(point.id, group);
        markerLayer.add(group);
      }
      group.position.set(point.x, y + 0.06, point.z);
      group.rotation.y = -THREE.MathUtils.degToRad(Number(point.bearing) || 0);
      group.userData.label = (KINDS[point.kind] ?? point.kind) + ' · ' + (point.name ?? '');
    }
    for (const [id, group] of [...markers]) {
      if (seen.has(id)) continue;
      markerLayer.remove(group);
      disposeGroup(group);
      markers.delete(id);
    }
    markerLayer.visible = state.layers.placements;
    applySelection();
    dirty = true;
  }

  let draftGroup = null;
  function rebuildDraft() {
    if (draftGroup) {
      markerLayer.remove(draftGroup);
      disposeGroup(draftGroup);
      draftGroup = null;
    }
    const draft = state.draft;
    if (!draft || !Number.isFinite(draft.x) || !Number.isFinite(draft.z)) { dirty = true; return; }
    draftGroup = markerGroup(draft.kind, true);
    draftGroup.position.set(draft.x, groundAt(draft.x, draft.z) + 0.06, draft.z);
    draftGroup.rotation.y = -THREE.MathUtils.degToRad(Number(draft.bearing) || 0);
    draftGroup.userData.draft = true;
    markerLayer.add(draftGroup);
    dirty = true;
  }

  // ---- 实时生成的投放物：树木（按树种缓存，只重建变动的那一种）----
  const placedSpecies = new Map();          // species → {key, obj}
  const placedTreeObjects = new Set();

  function treeRowsFor(points, species) {
    const rows = [];
    for (const point of points) {
      if (point.kind !== 'tree' || point.type) continue;
      if (String(point.species ?? 'broad') !== species) continue;
      const ground = groundAt(point.x, point.z);
      const height = 8;
      rows.push([point.x, point.z, ground, 5, height, 0, ground, Number.isFinite(point.bearing) ? point.bearing : undefined]);
    }
    return rows;
  }

  function rebuildPlacedTrees() {
    // 地面高度还没建好之前不生成：这时 surfaceAt 是空的，树会长不出来（且会被缓存成空壳）
    if (!surfaceQuery) return;
    const groups = new Map();
    for (const point of state.placements) {
      if (point.kind !== 'tree' || point.type) continue;
      const species = String(point.species ?? 'broad');
      if (!groups.has(species)) groups.set(species, []);
      groups.get(species).push(point);
    }
    for (const [species, item] of [...placedSpecies]) {
      const points = groups.get(species);
      const rows = points ? treeRowsFor(points, species) : [];
      if (rows.length && signature(rows) === item.key) continue;
      placedTreeLayer.remove(item.obj.group);
      disposeGroup(item.obj.group);
      placedTreeObjects.delete(item.obj);
      placedSpecies.delete(species);
    }
    for (const [species, points] of groups) {
      if (placedSpecies.has(species)) continue;
      const rows = treeRowsFor(points, species);
      if (!rows.length) continue;
      try {
        const obj = createTrees({ species: [species], trees: rows }, (x, z) => surfaceAt(x, z));
        obj.attach(mainScene ?? new THREE.Object3D());
        obj.setSeason('summer', 0, false, 0);
        obj.setQuality(1);
        obj.group.name = '投放树木 · ' + species;
        placedTreeLayer.add(obj.group);
        placedSpecies.set(species, { key: signature(rows), obj });
        placedTreeObjects.add(obj);
        dirty = true;
      } catch (error) {
        console.warn('[三维投放] 投放的树没能生成', species, error);
      }
    }
  }

  // ---- 实时生成的投放物：路灯（游戏同款灯杆 + 灯头光晕）----
  let placedLamp = null, placedLampKey = '';
  function rebuildPlacedLamps() {
    if (!surfaceQuery) return;
    const rows = [];
    for (const point of state.placements) {
      if (point.kind !== 'lamp') continue;
      const type = point.type ? state.types.find(item => item.id === point.type) : null;
      const height = type ? Number(type.size) || 6.55 : (point.variant === 'path' ? 3.4 : 6.55);
      const yaw = THREE.MathUtils.degToRad(Number(point.bearing) || 0);
      rows.push([point.x, point.z, Math.sin(yaw), -Math.cos(yaw), point.id, height]);
    }
    const key = signature(rows);
    if (key === placedLampKey) return;
    placedLampKey = key;
    if (placedLamp) {
      placedLampLayer.remove(placedLamp.group);
      disposeGroup(placedLamp.group);
      placedLamp = null;
    }
    if (!rows.length) { dirty = true; return; }
    try {
      const point = { position: new THREE.Vector3(), scale: new THREE.Vector3(1, 1, 1) };
      const night = createNight({ lamps: rows }, (x, z) => surfaceAt(x, z) ?? 0, { lampGround: (x, z) => surfaceAt(x, z) ?? 0 });
      night.attach(point);
      night.setQuality(0);      // 管理端不要六盏聚光灯抢性能
      night.setWeight(1);       // 但灯泡、光晕、光池要看得见
      night.group.name = '投放路灯';
      placedLampLayer.add(night.group);
      placedLamp = night;
    } catch (error) {
      console.warn('[三维投放] 投放的路灯没能生成', error);
    }
    dirty = true;
  }

  // ---- 投放车辆：游戏同款车模，落地就停成一排 ----
  // 车模的几何/材质是共享的（clone 不复制资源），所以这里只摘掉节点、不 dispose，
  // 否则第二次重建时源模型已经被掏空了。
  let vehicleSources = null;
  function vehicleSource(kind) {
    vehicleSources ??= { bicycle: bikeModel(), scooter: makeElectricScooter() };
    return vehicleSources[kind] ?? vehicleSources.bicycle;
  }
  const vehicleModels = new Map();         // id → {model, key}
  function rebuildPlacedVehicles() {
    if (!surfaceQuery) return 0;
    const seen = new Set();
    let count = 0;
    for (const point of state.placements) {
      if (point.kind !== 'bicycle' && point.kind !== 'scooter') continue;
      if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) continue;
      seen.add(point.id);
      // 车模是合并几何 + 共享材质的克隆，一次 clone 不便宜：位置朝向没变就原地不动
      const key = `${point.kind}|${point.x}|${point.z}|${Number(point.bearing) || 0}`;
      const existing = vehicleModels.get(point.id);
      count++;
      if (existing?.key === key) continue;
      if (existing) { vehicleLayer.remove(existing.model); vehicleModels.delete(point.id); }
      const model = vehicleSource(point.kind).clone(true);
      model.position.set(point.x, groundAt(point.x, point.z), point.z);
      // 和游戏里 parkBike(..., -bearing) 一致：正面朝 -Z，转 -bearing 度
      model.rotation.y = -THREE.MathUtils.degToRad(Number(point.bearing) || 0);
      model.userData.vehicle = point.id;
      vehicleLayer.add(model);
      vehicleModels.set(point.id, { model, key });
    }
    for (const [id, item] of [...vehicleModels]) {
      if (seen.has(id)) continue;
      vehicleLayer.remove(item.model);
      vehicleModels.delete(id);
    }
    vehicleLayer.visible = state.layers.placements;
    dirty = true;
    return count;
  }

  // ---- NPC 巡逻路线：地上一条细线 + 几个路点 + 一个跟着跑的预览点 ----
  const npcGhosts = [];                // {point, ghost, key}
  let npcGhostGeometry = null, npcDotGeometry = null;
  let ghostClock = 0;                  // 预览点按 100ms 走一步：60fps 全场景重绘会把编辑器拖卡
  let npcRouteKey = '__init__';
  function rebuildNpcRoutes() {
    // 路线只有在点了新点、改了走法时才需要重画；选中/改名触发的刷新直接跳过
    const key = state.placements
      .filter(point => point.kind === 'npc')
      .map(point => `${point.id}:${point.x},${point.z}:${(point.path ?? []).map(node => `${node.x},${node.z}`).join(';')}:${point.loop ?? 'loop'}:${point.speed ?? 1.1}`)
      .join('|');
    if (key === npcRouteKey) {
      routeLayer.visible = state.layers.placements;
      return;
    }
    npcRouteKey = key;
    for (const child of [...routeLayer.children]) routeLayer.remove(child);
    npcGhosts.length = 0;
    npcGhostGeometry ??= new THREE.SphereGeometry(0.62, 14, 10);
    npcDotGeometry ??= new THREE.CircleGeometry(0.55, 14);
    for (const point of state.placements) {
      if (point.kind !== 'npc' || !Number.isFinite(point.x) || !Number.isFinite(point.z)) continue;
      const color = COLORS.npc;
      const nodes = [{ x: point.x, z: point.z }, ...(point.path ?? [])
        .filter(node => Number.isFinite(node?.x) && Number.isFinite(node?.z))
        .map(node => ({ x: node.x, z: node.z }))];
      const loop = point.loop ?? 'loop';
      const route = loop === 'loop' && nodes.length > 2 ? [...nodes, nodes[0]] : nodes;

      if (route.length > 1) {
        const positions = [];
        for (const node of route) positions.push(node.x, groundAt(node.x, node.z) + 0.3, node.z);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({
          color, transparent: true, opacity: .85, depthTest: false, depthWrite: false, toneMapped: false,
        }));
        line.renderOrder = 6;
        routeLayer.add(line);
      }

      for (const node of nodes.slice(1)) {
        const dot = new THREE.Mesh(npcDotGeometry, new THREE.MeshBasicMaterial({
          color, transparent: true, opacity: .8, depthTest: false, depthWrite: false,
          toneMapped: false, side: THREE.DoubleSide,
        }));
        dot.position.set(node.x, groundAt(node.x, node.z) + 0.28, node.z);
        dot.rotation.x = -Math.PI / 2;
        dot.scale.setScalar(0.9);
        dot.renderOrder = 7;
        routeLayer.add(dot);
      }

      // 预览点：按 speed 沿路线走，编辑时就能看出人会怎么动
      const ghost = new THREE.Mesh(npcGhostGeometry, new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: .9, depthTest: false, depthWrite: false, toneMapped: false,
      }));
      ghost.renderOrder = 9;
      const first = route[0];
      ghost.position.set(first.x, groundAt(first.x, first.z) + 0.62, first.z);
      routeLayer.add(ghost);

      let total = 0;
      const lengths = [];
      for (let i = 1; i < route.length; i++) {
        const length = Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
        lengths.push(length);
        total += length;
      }
      npcGhosts.push({ id: point.id, ghost, route, lengths, total, traveled: 0, direction: 1, speed: Number(point.speed) || 1.1, mode: loop });
    }
    routeLayer.visible = state.layers.placements;
    dirty = true;
  }

  function npcPosition(record, distance) {
    let rest = distance;
    for (let i = 0; i < record.lengths.length; i++) {
      const length = record.lengths[i];
      if (rest <= length || i === record.lengths.length - 1) {
        const from = record.route[i], to = record.route[i + 1];
        const k = length > 0 ? Math.min(1, rest / length) : 0;
        return { x: from.x + (to.x - from.x) * k, z: from.z + (to.z - from.z) * k };
      }
      rest -= length;
    }
    return record.route[0];
  }

  function stepNpcGhosts(dt) {
    if (!npcGhosts.length) return false;
    let moved = false;
    for (const record of npcGhosts) {
      if (record.total <= 0.01) continue;
      record.traveled += record.speed * dt * record.direction;
      if (record.mode === 'loop' || record.mode === 'pingpong') {
        if (record.mode === 'loop') {
          if (record.traveled > record.total) record.traveled -= record.total;
        } else if (record.traveled > record.total) {
          record.traveled = record.total;
          record.direction = -1;
        } else if (record.traveled < 0) {
          record.traveled = 0;
          record.direction = 1;
        }
      } else if (record.traveled > record.total) record.traveled = record.total;
      const at = npcPosition(record, record.traveled);
      record.ghost.position.set(at.x, groundAt(at.x, at.z) + 0.62, at.z);
      moved = true;
    }
    return moved;
  }

  function rebuildAnimals() {
    clearGroup(animalLayer);
    const list = state.animals.filter(animal => Number.isFinite(animal?.x) && Number.isFinite(animal?.z));
    if (!list.length) { dirty = true; return; }
    const geometry = new THREE.SphereGeometry(1.6, 12, 9);
    const catMaterial = new THREE.MeshBasicMaterial({ color: COLORS.cat, toneMapped: false });
    const dogMaterial = new THREE.MeshBasicMaterial({ color: COLORS.dog, toneMapped: false });
    for (const animal of list) {
      const dot = new THREE.Mesh(geometry, animal.kind === 'dog' ? dogMaterial : catMaterial);
      dot.position.set(animal.x, groundAt(animal.x, animal.z) + 2.4, animal.z);
      dot.userData.animal = animal;
      animalLayer.add(dot);
    }
    animalLayer.visible = state.layers.animals;
    animalCount = list.length;
    dirty = true;
  }

  // ---- 点击拾取 ----
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const screenVector = new THREE.Vector3();
  const activeCamera = () => (state.mode === 'plan' ? ortho : camera);

  /** 世界坐标 → 屏幕坐标（client 坐标系）：框选、套索、屏幕容差都靠它 */
  function projectToScreen(x, y, z) {
    screenVector.set(x, y, z).project(activeCamera());
    if (screenVector.z > 1) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + (screenVector.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-screenVector.y * 0.5 + 0.5) * rect.height,
    };
  }

  /** 离鼠标最近的投放点（按屏幕像素算）：点偏一点点也该算选中，而不是在旁边再新建一个 */
  function nearestMarker(clientX, clientY, radius = 15) {
    let best = null, bestDistance = radius;
    for (const [id, group] of markers) {
      const screen = projectToScreen(group.position.x, group.position.y, group.position.z);
      if (!screen) continue;
      const distance = Math.hypot(screen.x - clientX, screen.y - clientY);
      if (distance < bestDistance) { bestDistance = distance; best = id; }
    }
    return best;
  }

  function pick(clientX, clientY) {
    if (state.layers.placements) {
      // 容差贴着标记的实际大小（11px 直径）：太大时缩到全校园视图下，点哪儿都会先选中旁边的点
      const near = nearestMarker(clientX, clientY, state.route ? 6 : 10);
      if (near) return { id: near };
    }
    const rect = canvas.getBoundingClientRect();
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, activeCamera());
    const onMarker = raycaster.intersectObjects([markerLayer], true);
    if (onMarker.length) {
      let node = onMarker[0].object;
      while (node && !node.userData.id && node.parent) node = node.parent;
      if (node?.userData?.id) return { id: node.userData.id };
    }
    const hits = raycaster.intersectObjects(surfaces, true);
    if (!hits.length) return null;
    let chosen = null;
    for (const hit of hits) {
      const normal = hit.face?.normal;
      if (!normal || Math.abs(normal.y) > 0.42) { chosen = hit; break; }
    }
    const point = chosen ?? hits[0];
    const x = clamp(point.point.x, -900, 900);
    const z = clamp(point.point.z, -700, 700);
    // 点到的可能是楼顶、雨棚、台阶顶面：实体按地面高度落地会钻进去，所以先把高差报出去
    const ground = surfaceAt(x, z);
    const raised = ground === undefined ? 0 : Math.max(0, point.point.y - ground);
    return { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, water: inWater(x, z), raised };
  }

  /** 矩形框选：落在框里的投放点全部返回（用屏幕坐标判断，跟视觉一致） */
  function pickInRect(rect) {
    if (!state.layers.placements) return [];
    const left = Math.min(rect.x1, rect.x2), right = Math.max(rect.x1, rect.x2);
    const top = Math.min(rect.y1, rect.y2), bottom = Math.max(rect.y1, rect.y2);
    const ids = [];
    for (const [id, group] of markers) {
      const screen = projectToScreen(group.position.x, group.position.y, group.position.z);
      if (!screen) continue;
      if (screen.x < left || screen.x > right || screen.y < top || screen.y > bottom) continue;
      ids.push(id);
    }
    return ids;
  }

  /** 套索：射线法判断投放点的屏幕坐标是否落在闭合多边形里 */
  function pickInPolygon(points) {
    if (!state.layers.placements || points.length < 3) return [];
    const ids = [];
    for (const [id, group] of markers) {
      const screen = projectToScreen(group.position.x, group.position.y, group.position.z);
      if (!screen) continue;
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i], b = points[j];
        if ((a.y > screen.y) === (b.y > screen.y)) continue;
        if (screen.x >= (b.x - a.x) * (screen.y - a.y) / (b.y - a.y) + a.x) continue;
        inside = !inside;
      }
      if (inside) ids.push(id);
    }
    return ids;
  }

  function placeAt(clientX, clientY, extra = {}) {
    const hit = pick(clientX, clientY);
    if (!hit) return;
    if (hit.id) { options.onSelect?.(hit.id, extra); return; }
    if (Number.isFinite(hit.x)) options.onPick?.(hit.x, hit.z, { water: hit.water, raised: hit.raised });
  }

  // ---- 正射图的平移 / 缩放 ----
  function planExtent() {
    const width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight);
    const halfH = ORTHO_HEIGHT / (2 * plan.zoom);
    return { width, height, aspect: width / height, halfH, halfW: halfH * (width / height) };
  }
  function clampPlan() {
    plan.cx = clamp(plan.cx, -1400, 1400);
    plan.cz = clamp(plan.cz, -1100, 1100);
  }
  function panPlan(dxPixels, dyPixels) {
    const { width, height, halfW, halfH } = planExtent();
    plan.cx -= (dxPixels / width) * 2 * halfW;
    plan.cz -= (dyPixels / height) * 2 * halfH;
    clampPlan();
    dirty = true;
  }
  function zoomPlan(event) {
    const rect = canvas.getBoundingClientRect();
    const u = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const v = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    const before = planExtent();
    const worldX = plan.cx + u * before.halfW;
    const worldZ = plan.cz + v * before.halfH;
    plan.zoom = clamp(plan.zoom * Math.exp(-event.deltaY * 0.0012), MIN_ZOOM, MAX_ZOOM);
    const after = planExtent();
    plan.cx = worldX - u * after.halfW;
    plan.cz = worldZ - v * after.halfH;
    clampPlan();
    dirty = true;
  }

  let drag = null;
  // 右键在飞行里是「放出鼠标」，在真实模式里留给 OrbitControls 平移，所以菜单一律不弹
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('pointerdown', event => {
    if (event.button === 2) {
      event.preventDefault();
      if (!fly.on) return;
      const locked = document.pointerLockElement === canvas;
      const rect = canvas.getBoundingClientRect();
      // 锁着鼠标时准星在屏幕中心；已经放出来了，就用鼠标实际位置
      const x = locked ? rect.left + rect.width / 2 : event.clientX;
      const y = locked ? rect.top + rect.height / 2 : event.clientY;
      const hit = pick(x, y);
      if (hit?.id) options.onSelect?.(hit.id, { additive: event.shiftKey });
      // 右键就是「绑定/松开鼠标」的开关
      if (locked) {
        document.exitPointerLock?.();
        options.onStatus?.('鼠标已松开 · 左键点选或投放 · 再按右键重新锁上');
      } else {
        try {
          const request = canvas.requestPointerLock?.();
          if (request?.catch) request.catch(() => options.onStatus?.('浏览器没允许锁定鼠标，仍可用左键点选'));
        } catch { /* 忽略 */ }
        options.onStatus?.('鼠标已锁定 · 移动转视角 · 空格上升 · C 下降');
      }
      hint.textContent = hintText();
      return;
    }
    if (event.button !== 0) return;
    drag = { x: event.clientX, y: event.clientY, time: performance.now(), moved: 0, pan: state.mode === 'plan' && !fly.on };
    if (drag.pan) {
      try { canvas.setPointerCapture(event.pointerId); } catch { /* 忽略 */ }
      event.preventDefault();
    }
  });
  let hoverPickAt = 0;
  canvas.addEventListener('pointermove', event => {
    if (drag?.pan && event.buttons) {
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      drag.x = event.clientX; drag.y = event.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      panPlan(dx, dy);
      return;
    }
    if (fly.on || event.buttons) return;
    // 全模型射线检测很贵：悬停光标 100ms 更新一次就够了，别每个 mousemove 都做
    const now = performance.now();
    if (now - hoverPickAt < 100) return;
    hoverPickAt = now;
    const hit = pick(event.clientX, event.clientY);
    canvas.style.cursor = hit?.id ? 'pointer' : (state.placing || hit) ? 'crosshair' : 'default';
  });
  const endDrag = event => {
    if (!drag) return;
    const moved = drag.moved;
    const elapsed = performance.now() - drag.time;
    drag = null;
    if (moved > 6 || elapsed > 700) return;
    const additive = { additive: event.shiftKey === true };
    if (fly.on) {
      const locked = document.pointerLockElement === canvas;
      const rect = canvas.getBoundingClientRect();
      // 锁着就按准星取，放出鼠标后就按鼠标实际位置取
      placeAt(locked ? rect.left + rect.width / 2 : event.clientX,
        locked ? rect.top + rect.height / 2 : event.clientY, additive);
      return;
    }
    placeAt(event.clientX, event.clientY, additive);
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', () => { drag = null; });

  canvas.addEventListener('wheel', event => {
    if (state.mode !== 'plan') return;
    event.preventDefault();
    zoomPlan(event);
  }, { passive: false });

  // ---- 自由飞行（指针锁定 + WASD，只在真实模式）----
  const fly = { on: false, everLocked: false, yaw: 0, pitch: 0, speed: 42, keys: new Set() };
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');

  function setFly(next) {
    if (next && state.mode === 'plan') return;
    if (next === fly.on) return;
    fly.on = next;
    crosshair.hidden = true;
    controls.enabled = !next;
    hint.textContent = hintText();
    if (next) {
      euler.setFromQuaternion(camera.quaternion, 'YXZ');
      fly.yaw = euler.y;
      fly.pitch = euler.x;
      try {
        const lock = canvas.requestPointerLock?.();
        if (lock?.catch) lock.catch(() => {});
      } catch { /* 某些环境不允许锁定，退回拖拽视角 */ }
    } else if (document.pointerLockElement === canvas) {
      document.exitPointerLock?.();
    }
    dirty = true;
  }

  function onPointerLockChange() {
    // 解锁不等于退出飞行：右键把鼠标放出来之后，WASD 照样能飞，只是不再用鼠标转视角
    crosshair.hidden = document.pointerLockElement !== canvas;
    hint.textContent = hintText();
    dirty = true;
  }
  document.addEventListener('pointerlockchange', onPointerLockChange);

  let lookDrag = false;
  function onMouseMove(event) {
    if (!fly.on) return;
    const locked = document.pointerLockElement === canvas;
    if (!locked) {
      if (!event.buttons) { lookDrag = false; return; }
      lookDrag = true;
    }
    const dx = locked ? event.movementX : (lookDrag ? event.movementX : 0);
    const dy = locked ? event.movementY : (lookDrag ? event.movementY : 0);
    fly.yaw -= dx * 0.0022;
    fly.pitch = clamp(fly.pitch - dy * 0.0021, -1.45, 1.45);
    camera.quaternion.setFromEuler(euler.set(fly.pitch, fly.yaw, 0, 'YXZ'));
    dirty = true;
  }
  document.addEventListener('mousemove', onMouseMove);

  function onKeyDown(event) {
    // Esc 退出锁定但留在飞行模式，再按一次才回到普通浏览
    if (event.code === 'Escape') { if (document.pointerLockElement === canvas) document.exitPointerLock?.(); return; }
    if (!fly.on) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'Space', 'ShiftLeft', 'ShiftRight'].includes(event.code)) {
      fly.keys.add(event.code);
      event.preventDefault();
    }
  }
  function onKeyUp(event) { fly.keys.delete(event.code); }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  function flyStep(dt) {
    if (!fly.keys.size) return;
    const k = fly.keys;
    const speed = fly.speed * (k.has('ShiftLeft') || k.has('ShiftRight') ? 4 : 1);
    const step = speed * dt;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const move = new THREE.Vector3();
    if (k.has('KeyW')) move.add(forward);
    if (k.has('KeyS')) move.sub(forward);
    if (k.has('KeyD')) move.add(right);
    if (k.has('KeyA')) move.sub(right);
    if (k.has('Space')) move.y += 1;   // 空格上升
    if (k.has('KeyC')) move.y -= 1;   // C 下降
    if (move.lengthSq()) {
      move.normalize().multiplyScalar(step);
      camera.position.add(move);
      camera.position.y = Math.max(camera.position.y, groundAt(camera.position.x, camera.position.z) + 1.6);
      dirty = true;
    }
  }

  // ---- 相机动画（只服务真实模式）----
  function flyTo(target, distance) {
    if (state.mode === 'plan') {
      plan.cx = target.x; plan.cz = target.z;
      plan.zoom = clamp(ORTHO_HEIGHT / (Math.max(distance, 8) * 2.4), MIN_ZOOM, MAX_ZOOM);
      clampPlan();
      dirty = true;
      return;
    }
    if (fly.on) {
      // 自由飞行里点清单项：直接把人送到目标上方并看过去，不退出飞行
      const span = Math.max(distance, 16);
      camera.position.set(target.x, Math.max(groundAt(target.x, target.z) + span * 0.55, target.y + span * 0.55), target.z + span * 0.85);
      camera.lookAt(target);
      euler.setFromQuaternion(camera.quaternion, 'YXZ');
      fly.yaw = euler.y;
      fly.pitch = euler.x;
      dirty = true;
      return;
    }
    const aim = target.clone();
    const offset = camera.position.clone().sub(controls.target);
    const length = Math.max(distance, 1);
    offset.setLength(length);
    if (offset.y < length * 0.45) offset.y = length * 0.45;
    tween = { from: controls.target.clone(), to: aim, fromCam: camera.position.clone(), toCam: aim.clone().add(offset), start: performance.now(), dur: 520 };
    dirty = true;
  }

  function focus(x, z, distance = 90) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    flyTo(new THREE.Vector3(x, groundAt(x, z), z), distance);
  }

  function resetView() {
    if (state.mode === 'plan') {
      plan.cx = 0; plan.cz = 0; plan.zoom = 0.92;
      dirty = true;
      return;
    }
    camera.position.copy(HOME.pos);
    camera.lookAt(HOME.target);
    euler.setFromQuaternion(camera.quaternion, 'YXZ');
    fly.yaw = euler.y;
    fly.pitch = euler.x;
    controls.target.copy(HOME.target);
    dirty = true;
  }

  function dolly(factor) {
    if (state.mode === 'plan') {
      plan.zoom = clamp(plan.zoom / factor, MIN_ZOOM, MAX_ZOOM);
      dirty = true;
      return;
    }
    const offset = camera.position.clone().sub(controls.target).multiplyScalar(factor);
    offset.setLength(clamp(offset.length(), controls.minDistance, controls.maxDistance));
    camera.position.copy(controls.target).add(offset);
    dirty = true;
  }

  function hintText() {
    if (state.mode === 'plan') return '正射图 · 拖动平移 · 滚轮缩放 · 左键选中或投放 · M 框选';
    if (!fly.on) return '点击画面开始自由飞行';
    if (document.pointerLockElement === canvas) {
      return '自由飞行 · WASD 移动 · 空格上升 · C 下降 · Shift 加速 · 左键投放 · 右键松开鼠标';
    }
    return '自由飞行 · WASD 移动 · 空格升 C 降 · 左键投放 · 右键锁定鼠标';
  }

  function setMode(next) {
    const mode = next === 'plan' ? 'plan' : 'real';
    if (mode === state.mode) return;
    state.mode = mode;
    if (mode === 'plan') {
      if (fly.on) setFly(false);
      // 正射图从「当前视线打到地面的那个点」正下方接着看：
      // 相机水平位置在俯视时常常落在校园外面，直接拿它会看到一片空地。
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      if (forward.y < -0.08) {
        const travel = (camera.position.y - groundAt(camera.position.x, camera.position.z)) / -forward.y;
        plan.cx = camera.position.x + forward.x * travel;
        plan.cz = camera.position.z + forward.z * travel;
      } else {
        plan.cx = camera.position.x;
        plan.cz = camera.position.z;
      }
      clampPlan();
      controls.enabled = false;
      scene.fog = null;
    } else {
      scene.fog = FOG;
      // 切回自由飞行：悬在刚才正射图看的那个位置上方，接着飞
      camera.position.set(plan.cx, Math.max(groundAt(plan.cx, plan.cz) + 180, 180), plan.cz + 260);
      controls.target.set(plan.cx, 0, plan.cz);
      if (!fly.on) setFly(true);
    }
    hint.textContent = hintText();
    crosshair.hidden = document.pointerLockElement !== canvas;
    resize();
    options.onMode?.(mode);
    dirty = true;
  }

  // ---- 渲染循环 ----
  let frame = 0, lastTime = performance.now();
  const planGround = new THREE.Vector3();
  function applyPlanCamera() {
    const { aspect, halfH, halfW } = planExtent();
    ortho.left = -halfW; ortho.right = halfW;
    ortho.top = halfH; ortho.bottom = -halfH;
    ortho.near = 1; ortho.far = 4000;
    ortho.position.set(plan.cx, PLAN_EYE, plan.cz);
    ortho.up.set(0, 0, -1);
    ortho.lookAt(plan.cx, 0, plan.cz);
    ortho.updateProjectionMatrix();
    ortho.updateMatrixWorld();
    void aspect;
  }

  // 小圆圈按像素恒定：远近看都是差不多大的一圈
  function updateMarkerScale() {
    const height = Math.max(1, canvas.clientHeight);
    for (const group of markerLayer.children) {
      let pixelsPerMeter;
      if (state.mode === 'plan') {
        pixelsPerMeter = height / (2 * planExtent().halfH);
      } else {
        const distance = camera.position.distanceTo(group.position);
        pixelsPerMeter = height / (2 * Math.max(1, distance) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      }
      const scale = clamp(11 / (4 * Math.max(pixelsPerMeter, 1e-6)), 0.4, 80);
      group.scale.setScalar(scale);
    }
  }

  /** 路线预览点只在「正在画线 / 选中了 NPC」时走：不然静止画面里永远有东西在动，一帧都省不下来 */
  function ghostRunning() {
    if (!state.layers.placements || !npcGhosts.length) return false;
    if (state.route) return true;
    for (const id of state.selection) if (npcGhosts.some(record => record.id === id)) return true;
    return false;
  }

  // 自适应：一帧超过 22ms（45 帧）就降内部渲染比例，稳在 10ms 内再慢慢抬回来。
  // 和游戏一样有下限（0.6），再低就糊得没法看清投放点在哪。
  function sampleFrame(cost) {
    lastCost = cost;
    if (performance.now() < calmUntil) return;
    if (cost > 22) { slowFrames++; fastFrames = 0; }
    else if (cost < 10) { fastFrames++; if (slowFrames > 0) slowFrames = 0; }
    if (slowFrames >= 5 && renderScale > 0.6) {
      renderScale = Math.max(0.6, renderScale - 0.1);
      slowFrames = 0;
      applyRenderScale();
    } else if (fastFrames >= 120 && renderScale < 1) {
      renderScale = Math.min(1, renderScale + 0.05);
      fastFrames = 0;
      applyRenderScale();
    }
  }

  function applyRenderScale() {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setDrawingBufferSize(width, height, drawScale());
    dirty = true;
  }

  function tick() {
    if (disposed) return;
    frame = requestAnimationFrame(tick);
    if (document.hidden) return;                 // 切到后台就别烧 GPU 了
    const now = performance.now();
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    if (tween) {
      const k = Math.min(1, (now - tween.start) / tween.dur);
      const ease = 1 - Math.pow(1 - k, 3);
      controls.target.lerpVectors(tween.from, tween.to, ease);
      camera.position.lerpVectors(tween.fromCam, tween.toCam, ease);
      if (k >= 1) tween = null;
      dirty = true;
    }
    if (fly.on) flyStep(dt);
    if (ghostRunning()) {
      ghostClock += dt;
      if (ghostClock >= 0.1) {
        if (stepNpcGhosts(ghostClock)) dirty = true;
        ghostClock = 0;
      }
    }
    const damping = state.mode === 'real' && !fly.on && controls.enableDamping && controls.update();
    // 画面不动就只留一个空转的 rAF：LOD、草、位置缩放这些每帧都要算的东西全部跳过
    if (!dirty && !damping) return;
    // 正射图是正交俯视：相机吊在 1400 米高空，按真实距离算 LOD 会让全校园都退成远景片。
    // 这里把 LOD 基准放到画面中心的地面上，近处该细的还是细的。
    const lodPoint = state.mode === 'plan' ? planGround.set(plan.cx, 0, plan.cz) : camera.position;
    if (trees) trees.update(lodPoint);
    for (const item of placedTreeObjects) item.update(lodPoint);
    grass?.update(camera.position, now / 1000);
    if (state.mode === 'plan') applyPlanCamera();
    updateMarkerScale();
    const started = performance.now();
    renderer.render(scene, activeCamera());
    sampleFrame(performance.now() - started);
    dirty = false;
  }

  function resize() {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setDrawingBufferSize(width, height, drawScale());
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (state.mode === 'plan') applyPlanCamera();
    dirty = true;
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  hint.textContent = hintText();

  // ---- 载入模型 ----
  function setProgress(text) {
    if (text) { progress.textContent = text; progress.classList.remove('done'); }
    else progress.classList.add('done');
  }

  // 绿篱：游戏里用真实几何替换占位网格，这里同一套
  function buildHedges() {
    if (!mainScene) return;
    try {
      addCampusHedges(mainScene, (x, z, base) => surfaceAt(x, z) ?? base);
      hedgeLayer.add(...mainScene.children.filter(child => child.name === '校园绿篱'));
      hedgeLayer.visible = state.layers.hedges;
      dirty = true;
    } catch (error) {
      console.warn('[三维投放] 绿篱未能生成', error);
    }
  }

  async function buildTrees() {
    const data = await (await fetch(treesUrl, { cache: 'no-cache' })).json();
    const rows = (data?.trees ?? []).filter(([x, z]) => Number.isFinite(x) && Number.isFinite(z)
      && surfaceAt(x, z) !== undefined && !inWater(x, z));
    if (!rows.length) return 0;
    setProgress('正在生成校园树木…');
    trees = createTrees({ species: data.species ?? [], trees: rows }, (x, z) => surfaceAt(x, z));
    trees.attach(mainScene ?? new THREE.Object3D());
    trees.setSeason('summer', 0, false, 0);
    trees.setQuality(1);
    treeLayer.add(trees.group);
    treeLayer.visible = state.layers.trees;
    treeCount = trees.count;
    setProgress('');
    dirty = true;
    return treeCount;
  }

  // 路灯：游戏里的灯杆（白天也立着，光晕晚上才亮）
  async function buildLamps() {
    const data = await (await fetch(nightUrl, { cache: 'no-cache' })).json();
    if (!data?.lamps?.length) return 0;
    const night = createNight(data, (x, z) => surfaceAt(x, z) ?? 0);
    night.setWeight(0);
    lampLayer.add(night.group);
    lampLayer.visible = state.layers.lamps;
    lampCount = night.stats?.lamps ?? data.lamps.length;
    dirty = true;
    return lampCount;
  }

  function buildGrass() {
    grass = createGrass((x, z) => lawnQuery?.(x, z), (x, z) => surfaceAt(x, z), () => undefined,
      (x, z) => (inWater(x, z) ? { bank: 1, height: 0 } : undefined), { mobile: false });
    grass.attach?.(mainScene ?? new THREE.Object3D());
    grassLayer.add(grass.group);
    grassLayer.visible = state.layers.grass;
    dirty = true;
  }

  const ready = (async () => {
    const manifest = await (await fetch(manifestUrl, { cache: 'no-cache' })).json();
    const main = manifest.model;
    const blocks = [main, ...(manifest.terrain ?? [])].filter(item => item && item.file);
    const total = blocks.reduce((sum, block) => sum + (block.bytes || 0), 0) || 1;
    let loaded = 0;
    const draco = new DRACOLoader();
    draco.setDecoderPath(resolve('./libs/draco/'));
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
    const basePath = resolve('./models/campus-blocks/');
    setProgress('正在载入校园模型…');
    for (const block of blocks) {
      const url = new URL(block.file, basePath).href;
      try {
        const buffer = await fetchWithProgress(url, (got, sum) => {
          setProgress(`正在载入 ${block.name ?? '校园'} · ${Math.min(99, Math.round((loaded + got * (block.bytes ? Math.min(1, sum ? got / sum : 1) : 1)) / total * 100))}%`);
        });
        const gltf = await loader.parseAsync(buffer, basePath);
        relight(gltf.scene);
        modelGroup.add(gltf.scene);
        if (block === main) mainScene = gltf.scene;
        gltf.scene.traverse(node => {
          if (!node.isMesh) return;
          const name = node.userData.name || node.name;
          if (BAKED_VEG.test(name) || name === 'central_square__草坪深色' || name === 'library_square__图书馆广场低草坪') { node.visible = false; return; }
          if (block !== main && name === 'landscape__校园草地') {
            const pos = node.geometry?.getAttribute('position');
            if (pos) {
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
                node.geometry.computeVertexNormals();
                node.geometry.computeBoundingBox();
                node.geometry.computeBoundingSphere();
              }
            }
          }
          surfaces.push(node);
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          const isWater = WATER.test(name) || materials.some(material => WATER.test(material?.name ?? ''));
          if (isWater) waterMeshes.push(node);
          else land.push(node);
        });
      } catch (error) {
        console.warn('[三维投放] 分块未能加载', block.file, error);
      }
      loaded += block.bytes || 0;
      setProgress(`正在载入校园模型 · ${Math.min(99, Math.round(loaded / total * 100))}%`);
    }
    draco.dispose();
    if (!surfaces.length) throw new Error('校园模型没有载入成功');
    setProgress('正在整理地面高度…');
    buildGroundIndex();
    // 地形索引就绪后，把模型载入前建的投放物清掉重建（那时拿不到地面高度）
    for (const item of [...placedSpecies.values()]) {
      placedTreeLayer.remove(item.obj.group);
      disposeGroup(item.obj.group);
      placedTreeObjects.delete(item.obj);
    }
    placedSpecies.clear();
    placedLampKey = '__rebuild__';
    buildHedges();
    rebuildMarkers();
    rebuildPlacedTrees();
    rebuildPlacedLamps();
    rebuildPlacedVehicles();
    rebuildNpcRoutes();
    rebuildDraft();
    rebuildAnimals();
    setProgress('');
    const stats = () => ({ trees: treeCount, lamps: lampCount, animals: animalCount });
    options.onStatus?.('三维视图就绪');
    await Promise.all([
      buildTrees().then(() => {
        options.onStatus?.(`三维视图就绪 · ${treeCount} 棵树 · ${lampCount} 盏路灯 · ${animalCount} 只猫狗`);
      }).catch(error => console.warn('[三维投放] 树木图层加载失败', error)),
      buildLamps().then(() => {
        buildGrass();
        options.onStatus?.(`三维视图就绪 · ${treeCount} 棵树 · ${lampCount} 盏路灯 · ${animalCount} 只猫狗`);
      }).catch(error => console.warn('[三维投放] 路灯图层加载失败', error)),
    ]);
    calmUntil = performance.now() + 3000;
    options.onReady?.(stats());
    return true;
  })().catch(error => {
    setProgress('校园模型载入失败：' + error.message);
    options.onStatus?.('三维视图加载失败');
    throw error;
  });

  // 先跑起来：模型到位前也能看到透明底色
  tick();

  return {
    host,
    canvas,
    ready,
    focus,
    resetView,
    dolly,
    setMode,
    getMode: () => state.mode,
    setFly,
    isFly: () => fly.on,
    /** 正在画 NPC 路线：点地图优先当路径点，不再抢着选中已有投放 */
    setRoute(id) {
      state.route = id || null;
      dirty = true;
    },
    setPlacing(kind) {
      state.placing = kind || null;
      hint.textContent = hintText();
      canvas.style.cursor = state.placing ? 'crosshair' : 'default';
      dirty = true;
    },
    /** 多选：只重刷标记样式，不重建几何 */
    setSelection(ids = []) {
      state.selection = new Set(ids ?? []);
      applySelection();
    },
    /** 右侧清单/属性卡片悬停：三维里对应那个点亮一圈 */
    setHovered(id) {
      state.hovered = id ?? null;
      applySelection();
    },
    pickInRect,
    pickInPolygon,
    projectOf(id) {
      const group = markers.get(id);
      return group ? projectToScreen(group.position.x, group.position.y, group.position.z) : null;
    },
    startFly() { setFly(true); },
    setPlacements(placements = [], selection = []) {
      state.placements = placements;
      state.selection = new Set(selection ?? []);
      rebuildMarkers();
      rebuildPlacedTrees();
      rebuildPlacedLamps();
      rebuildPlacedVehicles();
      rebuildNpcRoutes();
      syncContent();
      dirty = true;
    },
    setDraft(draft) {
      state.draft = draft;
      rebuildDraft();
    },
    setAnimals(animals = []) {
      state.animals = animals;
      rebuildAnimals();
    },
    /** 类型尺寸等参数变了：丢掉模型缓存，按新参数重摆一遍 */
    invalidateModels() {
      contentModels.clear();
      clearGroup(contentLayer);
      syncContent();
      dirty = true;
    },
    setTypes(types = []) {
      state.types = types;
      rebuildMarkers();
      rebuildPlacedTrees();
      rebuildPlacedLamps();
      rebuildPlacedVehicles();
      rebuildNpcRoutes();
      syncContent();
      dirty = true;
    },
    setLayers(layers = {}) {
      Object.assign(state.layers, layers);
      treeLayer.visible = state.layers.trees;
      hedgeLayer.visible = state.layers.hedges;
      lampLayer.visible = state.layers.lamps;
      grassLayer.visible = state.layers.grass;
      animalLayer.visible = state.layers.animals;
      markerLayer.visible = state.layers.placements;
      contentLayer.visible = state.layers.placements;
      placedTreeLayer.visible = state.layers.placements;
      placedLampLayer.visible = state.layers.placements;
      vehicleLayer.visible = state.layers.placements;
      routeLayer.visible = state.layers.placements;
      dirty = true;
    },
    /** 屏幕坐标 → 世界坐标（正射图用来做参考，也是调试用）*/
    screenToWorld(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      if (state.mode === 'plan') {
        const { halfW, halfH } = planExtent();
        return {
          x: plan.cx + ((clientX - rect.left) / rect.width * 2 - 1) * halfW,
          z: plan.cz + ((clientY - rect.top) / rect.height * 2 - 1) * halfH,
        };
      }
      return null;
    },
    groundAt,
    inWater,
    getPlan: () => ({ ...plan }),
    /** 调试口：相机位置与锁定状态（验证键位/右键用） */
    getCamera: () => ({
      x: camera.position.x, y: camera.position.y, z: camera.position.z,
      flying: fly.on, locked: document.pointerLockElement === canvas, everLocked: fly.everLocked,
      keys: [...fly.keys],
    }),
    stats: () => ({ trees: treeCount, lamps: lampCount, animals: animalCount }),
    getMarkers() { return markers; },
    debug() {
      return {
        mode: state.mode,
        markers: markerLayer.children.length,
        contents: contentLayer.children.length,
        vehicles: vehicleLayer.children.length,
        npcRoutes: npcGhosts.length,
        routeNodes: routeLayer.children.length,
        placedTreeGroups: placedTreeLayer.children.length,
        placedSpecies: [...placedSpecies.keys()],
        placedTreeCounts: [...placedTreeObjects].map(item => item.count),
        placedLampGroups: placedLampLayer.children.length,
        contentsDetail: contentLayer.children.map(child => {
          const box = new THREE.Box3().setFromObject(child);
          const size = box.getSize(new THREE.Vector3());
          let meshes = 0;
          child.traverse(node => { if (node.isMesh) meshes++; });
          return {
            id: String(child.userData.content).slice(0, 14),
            pos: child.position.toArray().map(n => Number(n.toFixed(2))),
            scale: Number(child.scale.x.toFixed(3)),
            visible: child.visible,
            meshes,
            worldSize: size.toArray().map(n => Number(n.toFixed(2))),
            inScene: !!child.parent,
          };
        }),
        plan: { ...plan },
        perf: { renderScale: Number(renderScale.toFixed(2)), drawScale: Number(drawScale().toFixed(2)), lastRenderMs: Number(lastCost.toFixed(1)) },
        sceneChildren: scene.children.map(child => `${child.name || child.type}:${child.children.length}`),
      };
    },
    destroy() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      document.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      controls.dispose();
      scene.traverse(node => {
        if (node.isMesh) { node.geometry?.dispose?.(); const m = node.material; if (Array.isArray(m)) m.forEach(x => x.dispose?.()); else m?.dispose?.(); }
      });
      renderer.dispose();
      host.replaceChildren();
      host.classList.remove('map3d');
    },
  };
}
