// 管理端三维投放视图
// 用途：在真实校园模型上点选投放位置，而不是在平面底图上估坐标。
// 坐标约定：模型不做任何缩放/平移，场景坐标与库里的 x/z 完全一致（米制，x 东西、z 南北、y 高度）。
// 植被/路灯直接复用游戏里的模块（ez-tree 树木、校园绿篱、夜间路灯灯杆），所以和管理端看到的是同一套场景。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { createTrees } from './trees.js';
import { addCampusHedges } from './campusHedges.js';
import { createNight, createSurfaceHeight } from './night.js';
import { createGrass } from './grass.js';
import { makeContentModel } from './echo/campus-content-model.js';

const DEFAULT_MANIFEST = './models/campus-blocks/manifest-16f4d6c216294e85-brick-sidewalks.json';
const DEFAULT_TREES = './js/data/trees.json';
const DEFAULT_NIGHT = './js/data/night.json';
const KINDS = { tree: '树木', lamp: '路灯', cat: '流浪猫', dog: '流浪狗', bicycle: '自行车', scooter: '电单车' };
const COLORS = { tree: '#237456', lamp: '#b96e09', cat: '#a33e66', dog: '#8b532f', bicycle: '#276ec5', scooter: '#624ec4' };

// 水面：判定树、灯不能落在水里（和游戏里的 PURE_WATER 一致）
const WATER = /湖水$|湿地水$|景观池塘灰绿水$|池塘\s*·\s*清蓝水面$/;
// 模型里自带的树/灌木：管理端用游戏同款植被重画，这些旧网格先藏起来
const BAKED_VEG = /树冠|乔灌|夏季树冠|shrubs|低矮绿植|湖心岛植被/;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const resolve = path => new URL(path, location.href).href;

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

/**
 * 挂载三维投放视图
 * @param {HTMLElement} host 容器（宽高由外部决定）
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
  hint.textContent = '拖动旋转 · 滚轮缩放 · 右键平移 · 点地面落点';
  const crosshair = document.createElement('div');
  crosshair.className = 'map3d-crosshair';
  crosshair.hidden = true;
  overlay.append(progress, hint, crosshair);
  host.append(canvas, overlay);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor('#ece6da', 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ece6da');
  scene.fog = new THREE.Fog('#ece6da', 1800, 3600);

  const camera = new THREE.PerspectiveCamera(48, 1, 1.2, 8000);
  const HOME = { pos: new THREE.Vector3(0, 660, 860), target: new THREE.Vector3(0, 0, -40) };
  camera.position.copy(HOME.pos);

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
  const markerLayer = new THREE.Group();    // 已投放内容
  const contentLayer = new THREE.Group();   // 自定义 GLB 本体
  scene.add(modelGroup, hedgeLayer, treeLayer, lampLayer, grassLayer, animalLayer, contentLayer, markerLayer);

  const surfaces = [];                      // 可落点的模型 mesh
  const land = [];                          // 落地高度查询用的非水面 mesh
  const waterMeshes = [];                   // 水面：树和灯不能长在水里
  const markers = new Map();                // id → group
  const contentModels = new Map();          // type.model → Promise<{root}>
  const state = {
    placements: [], selected: null, draft: null, animals: [], types: [],
    layers: { trees: true, hedges: true, lamps: true, grass: true, animals: true, placements: true },
  };

  let dirty = true, disposed = false, tween = null, treeCount = 0, animalCount = 0, lampCount = 0, trees = null, grass = null;

  // ---- 高度查询：和游戏一样，把朝上的三角面建成网格索引，查询是 O(1)（逐点射线在上万网格上太慢）----
  let surfaceQuery = null, waterQuery = null, lawnQuery = null;
  const groundRay = new THREE.Raycaster();
  const DOWN = new THREE.Vector3(0, -1, 0);

  function buildGroundIndex() {
    const roof = /屋面|屋盖|围墙|外墙/;
    const isWaterMesh = mesh => {
      const name = mesh.userData.name || mesh.name;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      return WATER.test(name) || materials.some(material => WATER.test(material?.name ?? ''));
    };
    surfaceQuery = createSurfaceHeight(modelGroup, mesh => mesh.visible && !isWaterMesh(mesh) && !roof.test(mesh.userData.name || mesh.name));
    waterQuery = createSurfaceHeight(modelGroup, mesh => isWaterMesh(mesh), 0.2);
    // 长草的地面：和游戏一样只看草坪/草坡这类种植面，铺装上不长草
    lawnQuery = createSurfaceHeight(modelGroup, mesh => mesh.visible && /草坪|草地|绿地|草坡|花草地|种植/.test(mesh.userData.name || mesh.name));
  }

  function surfaceAt(x, z) {
    return surfaceQuery ? surfaceQuery(x, z) : undefined;
  }
  const groundAt = (x, z) => surfaceAt(x, z) ?? 0;
  function inWater(x, z) {
    const surface = waterQuery?.(x, z);
    if (surface === undefined) return false;
    const ground = surfaceAt(x, z);
    return ground === undefined || surface >= ground - .06;
  }

  // 缩小后的图钉：屏幕尺寸恒定，近看也不遮场景
  const pinCache = new Map();
  function pinTexture(color) {
    if (pinCache.has(color)) return pinCache.get(color);
    const size = 96;
    const surface = document.createElement('canvas');
    surface.width = surface.height = size;
    const context = surface.getContext('2d');
    context.lineJoin = 'round';
    context.lineWidth = 7;
    context.strokeStyle = '#fffdf8';
    context.fillStyle = color;
    context.beginPath();
    context.moveTo(48, 90);
    context.lineTo(31, 48);
    context.lineTo(65, 48);
    context.closePath();
    context.stroke();
    context.fill();
    context.beginPath();
    context.arc(48, 34, 26, 0, Math.PI * 2);
    context.stroke();
    context.fill();
    const texture = new THREE.CanvasTexture(surface);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    pinCache.set(color, texture);
    return texture;
  }

  function markerGroup(kind, selected) {
    const group = new THREE.Group();
    const color = selected ? '#d8a13d' : (COLORS[kind] ?? '#6b6459');
    const soft = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.45, toneMapped: false, depthTest: false, depthWrite: false,
    });

    const disc = new THREE.Mesh(new THREE.RingGeometry(1.9, 2.9, 24), soft);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.35;
    disc.renderOrder = 9;

    // 恒定屏幕尺寸：远看不会消失，近看也不会糊满屏（scale 以视口高度为单位）
    const size = selected ? .062 : .046;
    const pin = new THREE.Sprite(new THREE.SpriteMaterial({
      map: pinTexture(color), transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      sizeAttenuation: false,
    }));
    pin.scale.set(size, size, 1);
    pin.position.y = selected ? 7.5 : 5.5;
    pin.renderOrder = 10;

    group.add(disc, pin);
    if (selected) {
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 34, 8), soft);
      column.position.y = 17;
      column.renderOrder = 8;
      group.add(column);
    }
    return group;
  }

  function clearGroup(group) {
    for (const child of [...group.children]) {
      group.remove(child);
      child.traverse?.(node => {
        if (node.isMesh) { node.geometry?.dispose?.(); node.material?.dispose?.(); }
      });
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
      root.position.set(placement.x, y, placement.z);
      root.rotation.y = -THREE.MathUtils.degToRad(Number(placement.bearing) || 0);
      root.userData.content = placement.id;
      contentLayer.add(root);
      dirty = true;
    }).catch(error => console.warn('[三维投放] 自定义模型未加载', placement.name, error));
  }

  // ---- 投放标记 ----
  function rebuildMarkers() {
    clearGroup(markerLayer);
    clearGroup(contentLayer);
    markers.clear();
    for (const point of state.placements) {
      const y = Number.isFinite(point.ground) ? point.ground : groundAt(point.x, point.z);
      const group = markerGroup(point.kind, point.id === state.selected);
      group.position.set(point.x, y, point.z);
      group.rotation.y = -THREE.MathUtils.degToRad(Number(point.bearing) || 0);
      group.userData.id = point.id;
      group.userData.label = (KINDS[point.kind] ?? point.kind) + ' · ' + point.name;
      markers.set(point.id, group);
      markerLayer.add(group);
      if (point.type) attachContent(point, y);
    }
    markerLayer.visible = state.layers.placements;
    dirty = true;
  }

  let draftGroup = null;
  function rebuildDraft() {
    if (draftGroup) {
      markerLayer.remove(draftGroup);
      draftGroup.traverse?.(node => {
        if (node.isMesh) { node.geometry?.dispose?.(); node.material?.dispose?.(); }
      });
      draftGroup = null;
    }
    const draft = state.draft;
    if (!draft || !Number.isFinite(draft.x) || !Number.isFinite(draft.z)) { dirty = true; return; }
    draftGroup = markerGroup(draft.kind, true);
    draftGroup.position.set(draft.x, groundAt(draft.x, draft.z), draft.z);
    draftGroup.rotation.y = -THREE.MathUtils.degToRad(Number(draft.bearing) || 0);
    draftGroup.userData.draft = true;
    markerLayer.add(draftGroup);
    dirty = true;
  }

  // ---- 猫狗 ----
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
  let pointerDown = null;

  function pick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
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
    return { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
  }

  function placeAt(x, y) {
    const hit = pick(x, y);
    if (!hit) return;
    if (hit.id) {
      options.onSelect?.(hit.id);
      const marker = markers.get(hit.id);
      if (marker) focus(marker.position.x, marker.position.z, 120);
    } else if (Number.isFinite(hit.x)) options.onPick?.(hit.x, hit.z);
  }

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    pointerDown = { x: event.clientX, y: event.clientY, time: performance.now() };
  });
  canvas.addEventListener('pointerup', event => {
    if (!pointerDown) return;
    const moved = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
    const elapsed = performance.now() - pointerDown.time;
    pointerDown = null;
    if (moved > 6 || elapsed > 700) return;
    placeAt(event.clientX, event.clientY);
  });
  canvas.addEventListener('pointermove', event => {
    if (fly.on || event.buttons) return;
    const hit = pick(event.clientX, event.clientY);
    canvas.style.cursor = hit?.id ? 'pointer' : hit ? 'crosshair' : 'default';
  });

  // ---- 自由飞行（指针锁定 + WASD） ----
  const fly = { on: false, yaw: 0, pitch: 0, speed: 42, keys: new Set() };
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');

  function setFly(next) {
    if (next === fly.on) return;
    fly.on = next;
    crosshair.hidden = !next;
    controls.enabled = !next;
    hint.textContent = next
      ? 'WASD 飞行 · Q/E 升降 · Shift 加速 · 鼠标看方向 · 单击落点 · Esc 退出'
      : '拖动旋转 · 滚轮缩放 · 右键平移 · 点地面落点';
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
    if (document.pointerLockElement !== canvas && fly.on) setFly(false);
  }
  document.addEventListener('pointerlockchange', onPointerLockChange);

  let lookDrag = false;
  function onMouseMove(event) {
    if (!fly.on) return;
    const locked = document.pointerLockElement === canvas;
    if (!locked) {
      // 没拿到指针锁定时：按住鼠标拖动也能转视角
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
    if (event.code === 'Escape') { if (fly.on) setFly(false); return; }
    if (!fly.on) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight', 'Space'].includes(event.code)) {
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
    const speed = fly.speed * (k.has('ShiftLeft') || k.has('ShiftRight') ? 4 : 1) * (k.has('Space') ? 0.25 : 1);
    const step = speed * dt;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const move = new THREE.Vector3();
    if (k.has('KeyW')) move.add(forward);
    if (k.has('KeyS')) move.sub(forward);
    if (k.has('KeyD')) move.add(right);
    if (k.has('KeyA')) move.sub(right);
    if (k.has('KeyE')) move.y += 1;
    if (k.has('KeyQ')) move.y -= 1;
    if (move.lengthSq()) {
      move.normalize().multiplyScalar(step);
      camera.position.add(move);
      camera.position.y = Math.max(camera.position.y, groundAt(camera.position.x, camera.position.z) + 1.6);
      dirty = true;
    }
  }

  // 锁定状态下单击 = 准星处落点
  canvas.addEventListener('click', () => {
    if (!fly.on) return;
    placeAt(canvas.clientWidth / 2 + canvas.getBoundingClientRect().left, canvas.clientHeight / 2 + canvas.getBoundingClientRect().top);
  });

  // ---- 相机动画 ----
  function flyTo(target, distance) {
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
    if (fly.on) setFly(false);
    flyTo(new THREE.Vector3(x, groundAt(x, z), z), distance);
  }

  function resetView() {
    if (fly.on) setFly(false);
    tween = { from: controls.target.clone(), to: HOME.target.clone(), fromCam: camera.position.clone(), toCam: HOME.pos.clone(), start: performance.now(), dur: 560 };
    dirty = true;
  }

  function dolly(factor) {
    const offset = camera.position.clone().sub(controls.target).multiplyScalar(factor);
    offset.setLength(clamp(offset.length(), controls.minDistance, controls.maxDistance));
    camera.position.copy(controls.target).add(offset);
    dirty = true;
  }

  // ---- 渲染循环 ----
  let frame = 0, lastTime = performance.now();
  function tick() {
    if (disposed) return;
    frame = requestAnimationFrame(tick);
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
    const damping = !fly.on && controls.enableDamping && controls.update();
    if (trees) trees.update(camera.position);
    grass?.update(camera.position, now / 1000);
    if (dirty || damping) {
      renderer.render(scene, camera);
      dirty = false;
    }
  }

  function resize() {
    const width = host.clientWidth || 1;
    const height = host.clientHeight || 1;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  tick();

  // ---- 载入模型 ----
  function setProgress(text) {
    if (text) { progress.textContent = text; progress.classList.remove('done'); }
    else progress.classList.add('done');
  }

  let mainScene = null;

  // 绿篱：游戏里用真实几何替换占位网格，这里同一套
  function buildHedges() {
    if (!mainScene) return;
    try {
      addCampusHedges(mainScene, (x, z, base) => surfaceAt(x, z) ?? base);
      hedgeLayer.add(...mainScene.children.filter(child => child.name === '校园绿篱'));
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

  // 路灯：游戏里的灯杆（灯具恒显示，光晕只在夜里）
  async function buildLamps() {
    const data = await (await fetch(nightUrl, { cache: 'no-cache' })).json();
    if (!data?.lamps?.length) return 0;
    const night = createNight(data, (x, z) => surfaceAt(x, z) ?? 0);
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
          if (BAKED_VEG.test(name)) { node.visible = false; return; }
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
    buildHedges();
    rebuildMarkers();
    rebuildDraft();
    rebuildAnimals();
    setProgress('');
    options.onStatus?.(`三维视图就绪 · ${animalCount} 只猫狗`);
    await Promise.all([
      buildTrees().then(count => {
        options.onStatus?.(`三维视图就绪 · ${count} 棵树 · ${lampCount} 盏路灯 · ${animalCount} 只猫狗`);
      }).catch(error => console.warn('[三维投放] 树木图层加载失败', error)),
      buildLamps().then(count => {
        buildGrass();
        options.onStatus?.(`三维视图就绪 · ${treeCount} 棵树 · ${count} 盏路灯 · ${animalCount} 只猫狗`);
      }).catch(error => console.warn('[三维投放] 路灯图层加载失败', error)),
    ]);
    return true;
  })().catch(error => {
    setProgress('校园模型载入失败：' + error.message);
    options.onStatus?.('三维视图加载失败，可切回平面图投放');
    throw error;
  });

  return {
    host,
    ready,
    focus,
    resetView,
    dolly,
    setFly,
    isFly: () => fly.on,
    setPlacements(placements = [], selected = null) {
      state.placements = placements;
      state.selected = selected;
      rebuildMarkers();
    },
    setDraft(draft) {
      state.draft = draft;
      rebuildDraft();
    },
    setAnimals(animals = []) {
      state.animals = animals;
      rebuildAnimals();
    },
    setTypes(types = []) {
      state.types = types;
      rebuildMarkers();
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
      dirty = true;
    },
    getMarkers() { return markers; },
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
