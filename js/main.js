import {batchPlacements} from './placement-batches.js?v=20261216-mobile1';
import {animateLake,separateUnderlay} from './lake-motion.js?v=20261217-shore17';
import { getCampusContent } from './echo/campus-content-fetch.js?v=20261211-light';
import { placementLampLenses } from './echo/campus-lamp-lenses.js?v=20261217-jlu17';
import { makeContentModel } from './echo/campus-content-model.js?v=20261217-jlu17';
import { createObstacleField } from './echo/campus-obstacles.js';
import { createTextDecalBatch } from './text-decal.js?v=20261217-jlu17';
// 入口：创建渲染器/相机 → 加载模型 → 搭环境 → 接天气/季节/交互/UI → 按需渲染循环
import * as THREE from 'three';
import {createRainReflections} from './rain-reflections.js';
import {artMode, styleIndex} from './campus-art.js';
import './fog.js?v=20261216-snow9';                      // 必须最先执行：替换 three 内置的雾着色器（朝日染色），所有材质编译前生效
import { loadCampus, createLibraryFlagWind, nodePath, LIBRARY_MEADOW, LIBRARY_PLAZA_LAWN, CAMPUS_VARIANTS, CAMPUS_VARIANT, CAMPUS_VARIANT_KEY } from './model.js?v=20261217-voxel2';
import { applyRoadSurfaces } from './road-surfaces.js?v=20261216-midsummer4';
import { createEnvironmentControls, createTimeTransition, shortestHourDelta } from './environment-controls.mjs';
import { createCampusBatches, splitFenceDetails, clusterGeometry } from './campusBatches.js?v=20261217-voxel3';
import { createSceneVisibility } from './sceneVisibility.js?v=20261217-jlu17';
import { Environment } from './environment.js?v=20261217-jlu17';
import { bakeCanopyShade } from './canopy-shade.js';
import { fx, setLowCostMaterials } from './materialFx.js?v=20261217-jlu17';
import { applyMaterialTier, applyAnisotropy } from './quality-materials.js?v=20261217-jlu17';
import { QUALITY, tierOf } from './quality-tiers.mjs';
import { setExtraLights } from './quality-lights.js?v=20261217-jlu17';
import { taihang } from './noise.js?v=20261216-snow9';
import { WeatherSystem } from './weather.js?v=20261210-fog';
import { SeasonSystem } from './season.js';
import { composeClimate, morningMist } from './climate.js?v=20261216-snow9';
import { setCivicNight } from './facadeFloors.js?v=20261217-jlu17';
import { DayTime } from './daytime.js';
import { Particles } from './particles.js';
import { createSeasonInsects } from './season-insects.js';
import { Interaction } from './interaction.js';
import { Walk } from './walk.js?v=20261216-midsummer5';
import { attachLakeIce } from './lake-ice-render.js';
import { createSea } from './sea.js';
import { createSnowFootprints } from './snow-footprints.js';
import { UI } from './ui.js?v=20261216-lakefix1';
import { createCampusClock, createStoryClock } from './campus-clock.mjs';
import { openingAudio, openingError } from './opening.js?v=20261216-lakefix1';
import { installTapFallback } from './echo/tap.js';
import { installWeChatHint } from './echo/wechat.js';
import { createForestAudibility, nearbyGrass, wildlifeLevels } from './forest-audio.js';
import { spaceCampusTrees } from './tree-spacing.mjs';
import { createCampusGrass } from './campus-grass.js?v=20261217-jlu17';
import { createGrass } from './grass.js?v=20261217-jlu17';
import { createJluMeadow } from './jlu-meadow.js?v=20261217-jlu17';
import { loadSyntyGrass, bakeGrassAtlas } from './playground-grass.js?v=20261215-snow';
import { SCENERY_PRESETS } from './render-range.mjs';
import { isPlaygroundFieldName, isPlaygroundInfieldMesh } from './playground-surfaces.mjs';
import { looksLawn } from './lawn-surface.mjs?v=20261215-snow';
import { createPlantGround } from './plantGround.js?v=20261216-snow7';
import { addCampusHedges, isHedgePlaceholder } from './campusHedges.js?v=20261217-jlu17';
import { createNight, createSurfaceHeight } from './night.js?v=20261217-winter1';
import { createCity } from './city.js';
import { applyLibraryPreview } from './libraryPreview.js';
import { loadPureNature, loadGroundMaps } from './pureNatureAssets.js?v=20261211-lakeside';
import { createPureNaturePlants } from './pureNaturePlants.js?v=20261217-jlu17';
import { applyPureSurfaces, lightLakeReflection, lightBankDistance, PURE_WATER } from './pureNatureSurfaces.js?v=20261217-jlu17';
import { createPerformance, MODE_NAMES, MODE_SHORT_SIDE, resizeRenderer } from './performance.js?v=20261217-jlu17';
import { graphicsChoice, STYLE_NAMES, effectMode } from './quality-adaptive.mjs?v=20261217-jlu17';
import { PostFX } from './postfx.js?v=20261217-jlu17';
import { installJluFx } from './jlu-materials.js?v=20261217-jlu17';
import { mergeStaticGroup } from './static-merge.js?v=20261217-jlu17';
import { syncScreenLabels } from './echo/screen-labels.js';
import { track, trackVisit } from './analytics.js';

const touchMode = document.documentElement.classList.contains('touch-campus-page');
const isMobile = touchMode || Math.min(innerWidth, innerHeight) < 600;
const portrait=matchMedia('(orientation: portrait)');
const orientationBlocked=()=>touchMode&&portrait.matches;
const ui = new UI();
const q = new URLSearchParams(location.search);
const isDebug = q.get('debug') === '1';
const connection = navigator.connection || {};
const saveData = connection.saveData === true || ['slow-2g', '2g', '3g'].includes(connection.effectiveType || '');
const lowEnd = touchMode || (!isDebug && (saveData || (isMobile && (navigator.deviceMemory || 4) <= 2)));
const libraryPreview = q.get('view') === 'library-preview' && q.get('library') !== 'original';
// 画质档在模型加载前就要定下来：贴图最大边按档位（512/1024/1024/2048）在加载时一次压好
const qualityKey='campus-render-quality-v2';
const styleKey='campus-render-style-v1';
let savedQuality, savedStyle;
try {
  savedQuality=localStorage.getItem(qualityKey);
  savedStyle=localStorage.getItem(styleKey);
} catch {}
const graphics = graphicsChoice({quality:q.get('quality'),style:q.get('style'),savedQuality,savedStyle,mobile:isMobile});
const initialMode = graphics.quality;
let echoMode = false;
let gameAudio;
// ---------- 3D 加载失败及画面恢复提示 ----------
function showFatal(title, detail, temporary = false) {
  if (document.querySelector('.fatal')) return;
  if (!temporary) {
    document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    if (document.pointerLockElement) document.exitPointerLock();
    ui.hideLoading();
    document.getElementById('landing')?.remove();
  }
  document.body.insertAdjacentHTML('beforeend', `
    <div class="fatal" role="alert">
      <img src="./assets/campus-echo-cover-v2.jpg" alt="河北工程大学图书馆" />
      <div class="fatal-body">
        <h2></h2><p></p>
      </div>
    </div>`);
  const box = document.querySelector('.fatal');
  box.querySelector('h2').textContent = title;
  box.querySelector('p').textContent = detail;
  return box;
}

// 移动端把过大的贴图降采样：只在内存紧张的手机上做，桌面保持原尺寸。
function fitHillPath(model) {
  const name = mesh => mesh.userData.name || mesh.name;
  let hill, path;
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (name(mesh) === '情人坡__校园草地') hill = mesh;
    if (name(mesh) === '校园地表 · 土路贴地材质') path = mesh;
  });
  if (!hill || !path) return;
  model.updateMatrixWorld(true);
  const inverse = model.matrixWorld.clone().invert();
  const ground = new THREE.Group();
  const surface = new THREE.Mesh(hill.geometry);
  surface.matrix.copy(inverse).multiply(hill.matrixWorld);
  surface.matrixAutoUpdate = false;
  ground.add(surface);
  const height = createSurfaceHeight(ground, () => true, .02);
  const transform = inverse.multiply(path.matrixWorld);
  const back = transform.clone().invert();
  const geometry = path.geometry.clone();
  const position = geometry.attributes.position;
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(transform);
    const y = height(point.x, point.z);
    if (y === undefined) continue;
    point.y = Math.max(point.y, y + .075);
    point.applyMatrix4(back);
    position.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  path.geometry = geometry;
}

function slimTextures(root, maxSize) {
  const seen = new Set();
  root.traverse(node => {
    if (!node.material) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      for (const key of Object.keys(material)) {
        const texture = material[key];
        if (!texture || !texture.isTexture || seen.has(texture)) continue;
        seen.add(texture);
        if (texture.isCompressedTexture) continue;
        const image = texture.image;
        if (!image || Array.isArray(image) || !image.width || !image.height) continue;
        if (Math.max(image.width, image.height) <= maxSize) continue;
        const ratio = maxSize / Math.max(image.width, image.height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * ratio));
        canvas.height = Math.max(1, Math.round(image.height * ratio));
        try {
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        } catch { continue; }
        texture.image = canvas;
        texture.needsUpdate = true;
      }
    }
  });
}

// ---------- 渲染器与相机 ----------
const canvas = document.getElementById('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: libraryPreview && !isMobile && q.get('quality') === 'high', powerPreference: touchMode ? 'low-power' : 'high-performance' });
} catch (error) {
  console.error('[webgl] 初始化失败', error);
  showFatal('这台设备暂时打不开 3D 校园', '浏览器没有可用的 WebGL。可以更新浏览器或关闭省电模式后重试。');
  throw error;
}
function reportMobileRendering(status) {
  if (touchMode && window.parent !== window) window.parent.postMessage(status, location.origin);
}
let contextNotice, contextRestored = false;
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  contextNotice = showFatal('3D 画面暂时中断', '浏览器恢复画面后会继续游戏。', true);
  reportMobileRendering('campus-rendering-interrupted');
});
canvas.addEventListener('webglcontextrestored', () => {
  contextNotice?.remove();
  contextNotice = undefined;
  contextRestored = true;
  requestRender();
});
canvas.addEventListener('pointerdown', () => track('first_interact'), { once: true });
resizeRenderer(renderer, MODE_SHORT_SIDE[initialMode]);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

// 后处理：?fx=off|light|full 可强制。手机上后处理实测 +2.8ms（关 10.2 / 开 13.0），
// 占 60 帧预算 17%，所以手机默认关；桌面只要 +0.1ms，默认开。
const forcedFx = q.get('fx');
const postfx = new PostFX(renderer, { mode: forcedFx || (isMobile ? 'off' : 'full') });
postfx.downsample = isMobile ? 8 : 4;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 1, 30000);

// 动态近裁剪面：深度精度主要取决于 near，相机离地越远 near 越大，避免道路和地面交替闪烁（z-fighting）
function updateNear(target) {
  const near = THREE.MathUtils.clamp(Math.min(camera.position.distanceTo(target) * 0.05, (camera.position.y - 2) * 0.5), 0.5, 50);
  if (Math.abs(near - camera.near) > camera.near * 0.02) { camera.near = near; camera.updateProjectionMatrix(); }
}

// ---------- 按需渲染：只有画面会变化时才画 ----------
let dirtyFrames = 2;
let nextShadowRefresh = 0;
const requestRender = (frames = 2) => { dirtyFrames = Math.max(dirtyFrames, frames); };
let resizePending = false, lastDpr = devicePixelRatio;
const requestResize = () => { resizePending = true; requestRender(); };

async function synchronizeClock(clock) {
  const started = performance.now();
  try {
    const response = await fetch(new URL('echo-api/clock', location.href),
      { cache: 'no-store', signal: AbortSignal.timeout(3500) });
    if (response.ok) clock.synchronize((await response.json()).serverTime, performance.now() - started);
  } catch { /* use the fixed epoch with the device clock until the server is reachable */ }
}

let campusLoading;
let environmentLoading;
let modelProgress;
async function loadEnvironmentData(file) {
  try {
    const response = await fetch(new URL('./data/'+file+'.json?v=20261208-15', import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { data: await response.json() };
  } catch (error) {
    return { error };
  }
}
const rotateProgress = document.getElementById('landscape-progress');
const rotateStatus = document.getElementById('landscape-status');
function prepareCampus() {
  if (campusLoading) return campusLoading;
  ui.stage(1,2);
  environmentLoading ??= { trees: loadEnvironmentData('trees'), night: loadEnvironmentData('night'), content:getCampusContent() };
  rotateStatus.textContent = `正在加载校园模型…（${CAMPUS_VARIANT.label}）`;
  rotateProgress.removeAttribute('value');
  campusLoading = loadCampus((fraction, meta) => {
    modelProgress=meta;
    rotateProgress.value=Math.min(1,fraction);
    ui.modelProgress(meta);
  }, {mobile:touchMode}).then(campus=>{
    rotateProgress.value=1;
    rotateStatus.textContent='校园已就绪';
    return campus;
  }).catch(error=>{
    campusLoading=null;
    modelProgress=null;
    rotateProgress.value=0;
    rotateStatus.textContent='预加载中断，横屏后重试';
    throw error;
  });
  return campusLoading;
}

async function start() {
  const clock = createCampusClock();
  // 并行装载 JLU Campus 贴图（路面/铺装/草地/玻璃天空反射）
  const voxelCampus = CAMPUS_VARIANT.id === 'voxel';
  const jluFxLoading = voxelCampus ? null : installJluFx(fx, renderer);
  const initialTime = echoMode ? synchronizeClock(clock) : null;
  const grassAssetLoading=voxelCampus ? null : loadSyntyGrass().catch(error=>({error}));
  const skipNature = voxelCampus || touchMode || (lowEnd && !echoMode) || q.get('nature') === 'original';
  const natureLoading = skipNature ? null : loadPureNature().catch(error => {
    console.error('Pure Nature 资源加载失败，已切回原版环境', error);
    return null;
  });
  // 手机上整套纯自然植被会跳过（太重），但地表的草皮着色只有 8 张贴图，
  // 不补这份的话整片草地就是一块纯色 —— 这正是「很多地方草没显示」的原因。
  const groundMapsLoading = !voxelCampus && skipNature && q.get('nature') !== 'original'
    ? loadGroundMaps().catch(error => { console.warn('[地表草皮] 贴图加载失败', error); return null; })
    : null;
  const campusRequest = prepareCampus();
  const gameModule = echoMode ? import('./echo/game.js?v=20261217-jlu17').catch(error => ({error})) : null;
  const treesModule = (voxelCampus
    ? import('./voxel-trees.js?v=20261217-winter1')
    : import('./trees.js?v=20261217-jlu17')).catch(error => ({ error }));
  const physicsModule = echoMode
    ? import('./campusPhysics.js?v=20261216-mobile1').catch(error => ({ error }))
    : null;
  let campus;
  try {
    if(modelProgress) ui.modelProgress(modelProgress);
    campus = await campusRequest;
  } catch (err) {
    console.error(err);
    openingError('校园模型加载中断', '请检查网络连接。');
    return;
  }
  ui.stage(2);
  const { model, animations, box, pick, stats } = campus;
  console.info('[model] 修复统计', stats);
  await jluFxLoading;

  if (libraryPreview) applyLibraryPreview(model);
  if (!model.userData.paperAppearance) applyRoadSurfaces(model);
  // 湖泊形状、山坡/山路（fitHillPath）与南门假山补面均已整合进单一校园 GLB，不再运行旧版代码级几何补丁。
  // 手机上把校园贴图压到 1024 以内：校园那几张 2048 的图在 iPhone 上就吃掉几十 MB 显存，
  // 加上车、猫狗、人物的贴图，微信的 WebView 很容易被系统判定超限而整页重载。
  slimTextures(model, QUALITY[initialMode].texMax);
  scene.add(model);
  const flagWind=createLibraryFlagWind(model);
  const renderViewUpdates=[];
  const renderView=callback=>renderViewUpdates.push(callback);

  const nature = await natureLoading;
  const surfaceMaps = nature?.maps ?? (groundMapsLoading ? await groundMapsLoading : null);
  // 整套纯自然资源在的时候，水面/岸石也一起换；只有地表贴图时只铺草皮，水和岸保持原样
  const natureSurfaces = nature && surfaceMaps ? applyPureSurfaces(model, surfaceMaps) : null;
  if (!nature && surfaceMaps) applyPureSurfaces(model, surfaceMaps, { groundOnly: true });
  const bankDistance=natureSurfaces?.shoreDistance ?? lightBankDistance(model);
  const lakeReflection = natureSurfaces?.reflection ?? lightLakeReflection(model);
  const underwaterFog=new THREE.FogExp2('#406d74',.16/campus.scale);
  const waterTint=new THREE.Color('#406d74');
  const underwaterBackground=new THREE.Color();
  // 旧模型仍可能带反绕序的草面。先修正，再创建共享表面索引。
  {
    let meshes = 0, flipped = 0, tris = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    model.traverse(mesh => {
      if (!mesh.isMesh || !mesh.visible) return;
      const name = mesh.userData.name || mesh.name;
      if (!/草|绿地|lawn|土色/i.test(name)) return;
      if (/花海|花草地|草球场/.test(name)) return;
      const g = mesh.geometry;
      const pos = g?.attributes?.position, idx = g?.index;
      if (!pos || !idx || mesh.userData.fittedTurf) return;
      const arr = idx.array;
      let local = 0;
      for (let i = 0; i < arr.length; i += 3) {
        a.fromBufferAttribute(pos, arr[i]);
        b.fromBufferAttribute(pos, arr[i + 1]);
        c.fromBufferAttribute(pos, arr[i + 2]);
        const ux = b.x - a.x, uz = b.z - a.z;
        const vx = c.x - a.x, vz = c.z - a.z;
        // cross(b-a, c-a) 的 y 分量 < 0 说明这个三角朝下（草地面本该朝上）
        if (uz * vx - ux * vz < 0) { const t = arr[i + 1]; arr[i + 1] = arr[i + 2]; arr[i + 2] = t; local++; }
      }
      if (!local) return;
      idx.needsUpdate = true;
      g.computeVertexNormals();
      meshes++; flipped += local; tris += arr.length / 3;
    });
    if (meshes) console.info('[草地绕序] 修正', meshes, '个草面 /', flipped, '个反向三角（共', tris, '）');
  }

  const plantHeight = createPlantGround(model);
  const plants = [];
  const meadowAt = createSurfaceHeight(model, mesh => (mesh.userData.name || mesh.name) === LIBRARY_MEADOW);
  const modelInverse = model.matrixWorld.clone().invert();
  const plazaLawn = createSurfaceHeight(model, mesh => {
    const name = mesh.userData.name || mesh.name;
    return LIBRARY_PLAZA_LAWN.test(name) || /(?:square__|plaza|广场).*(?:草坪|草地|种植池|绿篱底)/i.test(name);
  });
  const NON_GROUND_MATERIAL = /^(?:树木及木材|屋面|玻璃|住宅玻璃|连廊玻璃护栏|金属|砖墙|住宅墙面|标线)(?:\s+\d+)?$/;
  const surfaceAt = createSurfaceHeight(model, (m) => {
    if (!m.visible || m.isInstancedMesh || isHedgePlaceholder(m) || /^(terrain|site_base)/.test(m.name)) return false;
    const name = m.userData.name || m.name;
    if (/屋面|屋盖|围墙|外墙/.test(name) || PURE_WATER.test(name)) return false;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    return !mats.some(mat => mat && (PURE_WATER.test(mat.name || '') || NON_GROUND_MATERIAL.test(mat.name || '')));
  });
  // 调试用：直接查某点的草坪高度 / 最高非地形面 / 铺装高度，排查“这块地为什么不长草”
  const plantQuery = { height: plantHeight, surface: surfaceAt, plazaLawn, meadow: meadowAt };
  const addPlants = layer => {
    layer.attach(model);
    scene.add(layer.group);
    plants.push(layer);
  };
  const waterAt = natureSurfaces?.waterAt ?? createSurfaceHeight(model, mesh =>
    PURE_WATER.test(mesh.userData.name || mesh.name) ||
    (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some(material => PURE_WATER.test(material.name)));
  const namedRoad = /^(?:道路 · |道路改版 · (?!内环1米绿化带))/;
  const hardscapeAt = createSurfaceHeight(model, mesh => {
    const name = mesh.userData.name || mesh.name;
    if (namedRoad.test(name) || /^(校园道路[ ·]|校园车行路网|校园支路|roads__|.*_(?:earth|concrete)_path__|.*boardwalk__)|步道|土径|人行道|屋盖|屋面|台阶|桥面/.test(name)) return true;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const isVegetation = materials.some(mat => mat.defines?.IS_LAWN !== undefined || mat.defines?.PN_MIXED_GROUND !== undefined);
    return !isVegetation && /铺装|地砖|硬化|盲道|栈道|停车|球场|塑胶跑道|水泥地/.test(name);
  }, .35);
  // 广场草坪是直接铺在铺装基层上的（草坪面比石材低几厘米），旧判定 ground-.12 会把整块草坪判成“铺装”，
  // 于是北广场、图书馆广场这些地方看着是草地却一根草都不长。现在只有铺装高过种植面才算被盖住：
  // 铺装只要高过草坪面（4 毫米以上）就算压住了草，铺装压在草坪下面（广场草坪的常见做法）则照常长草。
  const streetAt = createSurfaceHeight(model, mesh =>
    /^(?:道路 · |道路改版 · (?:连续沥青车行面|路侧同色沥青)|人行道 · |校园地表 · 土路贴地材质|情人坡_思政亭东侧新增小路)/.test(mesh.userData.name || mesh.name), .35);
  const plazaPavingAt=createSurfaceHeight(model,mesh=>/^(?:南门校正 · 图书馆南广场|library_square__图书馆广场(?:浅灰石砖|深灰铺装))$/.test(mesh.userData.name||mesh.name),.35);
  // 操场中间的深色草坪条带是种植面（paperLawn → IS_LAWN），硬化遮罩又不认「草坪」，所以会长出 3D 草叶。
  // 桌面端 Pure Nature 和手机端 fallback 草都走 blockedAt，这里一起排除。
  const playgroundInfieldAt = createSurfaceHeight(model, isPlaygroundInfieldMesh);
  // 路面是拼块铺的，接缝处露出下面的底草，单点判定扫不到铺装就长出草来了。
  // 先把铺装三角形的顶点落到 1 米格网上（Uint8 位图，几 MB，查一次 O(1)），
  // 草点只在附近有铺装格时才去查精确高度，缝里的草就这样掐掉，又不给每个候选点加射线查询。
  const paveMaskStart = performance.now();
  const maskBox = box.clone().applyMatrix4(modelInverse);
  const paveMask = (() => {
    const box = maskBox;
    const minX = Math.floor(box.min.x) - 2, minZ = Math.floor(box.min.z) - 2;
    const W = Math.ceil(box.max.x - minX) + 4, H = Math.ceil(box.max.z - minZ) + 4;
    const bits = new Uint8Array(W * H);
    const isPaved = name => isPlaygroundFieldName(name) || namedRoad.test(name) ||
      /^(校园道路[ ·]|校园车行路网|校园支路|roads__|.*_(?:earth|concrete)_path__|.*boardwalk__)|步道|土径|人行道|铺装|地砖|硬化|盲道|栈道|停车|球场|塑胶跑道|水泥地/.test(name) ||
      /^(?:南门校正 · 图书馆南广场|library_square__图书馆广场(?:浅灰石砖|深灰铺装))$/.test(name);
    const v = new THREE.Vector3();
    const meshBox = new THREE.Box3();
    let meshes = 0, tris = 0;
    const mark = (x, z) => {
      const cx = Math.floor(x) - minX, cz = Math.floor(z) - minZ;
      if (cx >= 0 && cx < W && cz >= 0 && cz < H) bits[cz * W + cx] = 1;
    };
    model.updateMatrixWorld(true);
    model.traverse(mesh => {
      if (!mesh.isMesh || !mesh.visible || mesh.isInstancedMesh) return;
      const name = mesh.userData.name || mesh.name;
      if (!isPaved(name)) return;
      const position = mesh.geometry?.attributes?.position;
      if (!position) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const local = new THREE.Matrix4().multiplyMatrices(modelInverse, mesh.matrixWorld);
      if (mesh.geometry.boundingBox) {
        meshBox.copy(mesh.geometry.boundingBox).applyMatrix4(local);
        if (meshBox.max.x < box.min.x - 2 || meshBox.min.x > box.max.x + 2 ||
            meshBox.max.z < box.min.z - 2 || meshBox.min.z > box.max.z + 2) return;
      }
      const index = mesh.geometry.index;
      const count = index ? index.count : position.count;
      meshes++;
      for (let i = 0; i + 2 < count; i += 3) {
        const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2;
        v.fromBufferAttribute(position, a).applyMatrix4(local);
        const ax = v.x, az = v.z; mark(ax, az);
        v.fromBufferAttribute(position, b).applyMatrix4(local);
        const bx = v.x, bz = v.z; mark(bx, bz);
        v.fromBufferAttribute(position, c).applyMatrix4(local);
        mark(v.x, v.z);
        // 长条三角形只标三个角会中间空一段，质心也落一格
        mark((ax + bx + v.x) / 3, (az + bz + v.z) / 3);
        tris++;
      }
    });
    if (new URLSearchParams(location.search).has('debug')) {
      console.info('[铺装格网]', meshes, '个面', tris, '三角', W + '×' + H, '格', (performance.now() - paveMaskStart).toFixed(1) + 'ms');
    }
    return { bits, W, H, minX, minZ, cell(x, z) {
      const cx = Math.floor(x) - minX, cz = Math.floor(z) - minZ;
      return cx >= 0 && cx < W && cz >= 0 && cz < H && bits[cz * W + cx] === 1;
    } };
  })();
  const pavedNearby = (x, z) => paveMask.cell(x, z) || paveMask.cell(x + 1, z) || paveMask.cell(x - 1, z)
    || paveMask.cell(x, z + 1) || paveMask.cell(x, z - 1);
  // 挨着比草面高的铺装就当“压在路里”：路块之间的缝、雨篦子边、井盖边都不长草
  const SEAM_PROBES = [[.32, 0], [-.32, 0], [0, .32], [0, -.32]];
  let seamBlocked = 0;   // 调试计数：被“路面接缝”这条规则挡掉的草点数
  const nearPavedAt = (x, z, ground) => {
    if (!pavedNearby(x, z)) return false;
    for (let i = 0; i < SEAM_PROBES.length; i++) {
      const px = x + SEAM_PROBES[i][0], pz = z + SEAM_PROBES[i][1];
      if ((streetAt(px, pz) ?? -Infinity) >= ground + .004 ||
          (hardscapeAt(px, pz) ?? -Infinity) >= ground + .004) { seamBlocked++; return true; }
    }
    return false;
  };
  // 铺装和草坪经常是「齐平」拼在一起的（靠 polygonOffset 防闪面），高度差不到 1 厘米，
  // 只比高度永远比不出来。所以单独建一份「非种植面」的顶面索引：
  // 只要这块地最上面那层面不是草坪/种植面（水泥、沥青、地砖、台阶、屋盖……），就不种。
  const PLANTABLE_NAME = /草坪|草地|草坡|绿地|花草地|绿化|树池|花园|灌木丛底|植被/;
  // 「绿地硬化路」这类名字害死过人：QGIS 分区里的 `图书馆西侧绿地硬化路` / `精工湖…绿地硬化路`
  // 是货真价实的沥青路，但名字带「绿地」，被 PLANTABLE_NAME 当成草坪 —— 整条路算种植面，
  // 草就长到沥青上了（而且根部落在路面之下的草坪层，只露出半截）。所以「像路」优先于「像草」。
  const ROADLIKE = /土路|土径|小路|水泥|道路|沥青|硬化路|车行|人行道|步道|铺装|地砖|硬化|跑道|路缘|侧石|盲道|栈道|停车/;
  // 注意必须含「绿化带 / 草带 / 绿带」：`道路改版 · 内环1米绿化带 · 铺装修订` 名字里有「道路」，
  // 不加这几个词它就被当成沥青路 → 整块进硬化位图 → 内圈一大片地全是「窄缝」不长草。
  const LAWNLIKE = /草坪|草地|草坡|草床|花草地|植草|嵌草|绿篱底|树冠|灌木丛底|树池|绿化带|草带|绿带|绿地(?!硬化)/;
  const isTerrainUnderlay = name => /^(?:terrain|site_base)/i.test(name) || name === '校园地表 · 连续底面';
  const isRoadLike = name => ROADLIKE.test(name) && !LAWNLIKE.test(name) && !/补草|恢复绿地/.test(name);
  const isPlantableMesh = mesh => {
    const name = mesh.userData.name || mesh.name;
    // 操场 / 球场的塑胶、跑道、场地草坪：贴图是绿的，但那是硬地面，永不当种植面。
    if (isPlaygroundFieldName(name)) return false;
    if (isRoadLike(name)) return false;
    if (/^(?:landscape__|学院湖畔连体草坡__)/.test(name) || PLANTABLE_NAME.test(name)) return true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    return mats.some(m => m && (m.defines?.IS_LAWN !== undefined || looksLawn(name, m.name)));
  };
  const pavedTopAt = createSurfaceHeight(model, mesh => {
    if (!mesh.visible || mesh.isInstancedMesh) return false;
    const name = mesh.userData.name || mesh.name;
    if (isTerrainUnderlay(name) || PURE_WATER.test(name)) return false;
    if (/屋面|屋盖|围墙|外墙/.test(name) || isHedgePlaceholder(mesh)) return false;
    return !isPlantableMesh(mesh);
  }, .35);
  // ---------- 硬地遮罩（0.5 米格网）----------
  // 只回答一件事：这一格里有没有「贴地的硬东西」（沥青、铺装、台阶、跑道、球场、建筑轮廓……）。
  // 以前那几条判据都不牢：① 名字白名单 —— 路面名字千变万化，新加一条路就漏；
  // ② 顶面索引只收法线朝上的三角 —— 有面绕序反了就整块查不到；
  // ③ 比高度 —— 铺装和草坪经常齐平（靠 polygonOffset 防闪面），差不到 1 厘米。
  // 现在换成几何投影：三角的顶点 / 边中点 / 质心全部落格，落在格里就是硬地，查询 O(1)。
  const hardMask = (() => {
    const t0 = performance.now();
    const cell = .5;
    const box = maskBox;
    const minX = Math.floor(box.min.x / cell) - 2, minZ = Math.floor(box.min.z / cell) - 2;
    const W = Math.ceil(box.max.x / cell) - minX + 4, H = Math.ceil(box.max.z / cell) - minZ + 4;
    const bits = new Uint8Array(W * H);
    const cI = x => Math.floor(x / cell) - minX;
    const cJ = z => Math.floor(z / cell) - minZ;
    const HARD = 1, PATH = 2, NO_GRASS = 4;
    const mark = (x, z, mask) => {
      const cx = cI(x), cz = cJ(z);
      if (cx >= 0 && cx < W && cz >= 0 && cz < H) bits[cz * W + cx] |= mask;
    };
    // 可以长草的软面：植被、水面、地形。名字里带这些的一律不进遮罩（否则整片草地被判成硬地）
    const SOFT = /草|lawn|植被|绿篱|灌木|树冠|树池|竹|藤|花卉|花坛|水面|湖|湿地|河|岸/i;
    const isHard = mesh => {
      const name = mesh.userData.name || mesh.name;
      if (isTerrainUnderlay(name)) return false;
      if (/栈道|栈桥|木平台|亲水平台|boardwalk/i.test(name)) return true; // 湿地木栈道：永不长草（优先于 SOFT 的「湿地」）
      if (isPlaygroundFieldName(name)) return true;                       // 操场/球场/跑道：硬地
      if (isPlantableMesh(mesh)) return false;                            // 草坪、种植面
      if (SOFT.test(name)) return false;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (mats.some(m => !m || PURE_WATER.test(m.name || '') || m.defines?.IS_LAWN !== undefined)) return false;
      return true;
    };
    const v = new THREE.Vector3();
    const meshBox = new THREE.Box3();
    let meshes = 0, tris = 0;
    model.updateMatrixWorld(true);
    model.traverse(mesh => {
      if (!mesh.isMesh || mesh.isInstancedMesh) return;
      const path = isRoadLike(mesh.userData.name || mesh.name);
      if (!path && (!mesh.visible || !isHard(mesh))) return;
      const isBoardwalk = /栈道|栈桥|木平台|亲水平台|boardwalk/i.test(mesh.userData.name || mesh.name);
      const mask = (path ? HARD | PATH : HARD) | (isBoardwalk ? NO_GRASS : 0);
      const position = mesh.geometry?.attributes?.position;
      if (!position) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const local = new THREE.Matrix4().multiplyMatrices(modelInverse, mesh.matrixWorld);
      if (mesh.geometry.boundingBox) {
        meshBox.copy(mesh.geometry.boundingBox).applyMatrix4(local);
        if (meshBox.max.x < box.min.x - 2 || meshBox.min.x > box.max.x + 2 ||
            meshBox.max.z < box.min.z - 2 || meshBox.min.z > box.max.z + 2) return;
      }
      const index = mesh.geometry.index;
      const count = index ? index.count : position.count;
      meshes++;
      for (let i = 0; i + 2 < count; i += 3) {
        const pa = v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(local);
        const ax = pa.x, az = pa.z;
        const pb = v.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1).applyMatrix4(local);
        const bx = pb.x, bz = pb.z;
        const pc = v.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2).applyMatrix4(local);
        const cx = pc.x, cz = pc.z;
        mark(ax, az, mask); mark(bx, bz, mask); mark(cx, cz, mask);
        mark((ax + bx) / 2, (az + bz) / 2, mask); mark((bx + cx) / 2, (bz + cz) / 2, mask); mark((cx + ax) / 2, (cz + az) / 2, mask);
        mark((ax + bx + cx) / 3, (az + bz + cz) / 3, mask);
        // 大三角（路面挖方、整块场地）光靠这几个点会中间空一大块：按包围盒逐格做重心测试
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(d) > 1e-9) {
          const i0 = Math.max(0, cI(Math.min(ax, bx, cx))), i1 = Math.min(W - 1, cI(Math.max(ax, bx, cx)));
          const j0 = Math.max(0, cJ(Math.min(az, bz, cz))), j1 = Math.min(H - 1, cJ(Math.max(az, bz, cz)));
          for (let ci = i0; ci <= i1; ci++) {
            const px = (ci + minX + .5) * cell;
            for (let cj = j0; cj <= j1; cj++) {
              const pz = (cj + minZ + .5) * cell;
              const u = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d;
              if (u < 0 || u > 1) continue;
              const w = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d;
              if (w < 0 || u + w > 1) continue;
              bits[cj * W + ci] |= mask;
            }
          }
        }
        tris++;
      }
    });
    // 兜底：操场 / 球场这些「场地」整块按包围盒填满。
    // 前面那套靠三角投影，已经不看名字和法线了；但 Draco 压缩的网格偶尔会有绕序反、法线朝下的面，
    // 仍然可能漏格。场地是明确不该长草的区域，包围盒是最后的保险。
    const FIELD_BOX = /第一操场|第三操场|体育中心|训练场|运动场|球场|操场|足球|篮球|排球|网球|乒乓球|first_field|third_field|sports_center|training_field|north_basketball|north_tennis/;
    let fieldBoxes = 0;
    model.traverse(mesh => {
      if (!mesh.isMesh) return;
      const name = mesh.userData.name || mesh.name;
      if (!FIELD_BOX.test(name)) return;
      if (/绿地|栅栏|围栏|围墙|围网|立柱|钢丝/.test(name)) return;
      const fieldBox = new THREE.Box3().setFromObject(mesh).applyMatrix4(modelInverse);
      if (fieldBox.max.y - fieldBox.min.y > 4) return;      // 围网、看台、建筑这类纵向构件不参与
      const fi0 = Math.max(0, cI(fieldBox.min.x)), fi1 = Math.min(W - 1, cI(fieldBox.max.x));
      const fj0 = Math.max(0, cJ(fieldBox.min.z)), fj1 = Math.min(H - 1, cJ(fieldBox.max.z));
      for (let ci = fi0; ci <= fi1; ci++) for (let cj = fj0; cj <= fj1; cj++) bits[cj * W + ci] |= HARD | NO_GRASS;
      fieldBoxes++;
    });
    if (new URLSearchParams(location.search).has('debug')) {
      console.info('[硬地遮罩]', meshes, '个面', tris, '三角', fieldBoxes, '块场地', W + '×' + H, '格', (performance.now() - t0).toFixed(1) + 'ms');
    }
    return {
      W, H,
      onPath(x, z) {
        const i = cI(x), j = cJ(z);
        if (i < 1 || j < 1 || i >= W-1 || j >= H-1) return false;
        for (let row = j-1; row <= j+1; row++) {
          const k = row*W+i;
          if ((bits[k-1] | bits[k] | bits[k+1]) & PATH) return true;
        }
        return false;
      },
      onField(x, z) {
        const cx = cI(x), cz = cJ(z);
        return cx >= 0 && cx < W && cz >= 0 && cz < H && (bits[cz * W + cx] & NO_GRASS) !== 0;
      },
      at(x, z) {
        const cx = cI(x), cz = cJ(z);
        return cx >= 0 && cx < W && cz >= 0 && cz < H && bits[cz * W + cx] !== 0;
      },
    };
  })();
  // 「缝儿窄了就不长草」：点所在格是硬地，直接不长；
  // 否则看周围 1.5 米见方（3×3 格），硬地过半数说明它是路面拼接缝、路牙边、铺装夹着的小空地 —— 也不长。
  // ?gap=3..9 现场调阈值（9 = 完全被硬地包住才挡，3 = 稍微挨着路就挡），默认 5。
  const gapRaw = Number(new URLSearchParams(location.search).get('gap'));
  const GAP_HIT_MIN = Number.isFinite(gapRaw) && gapRaw > 0 ? Math.max(3, Math.min(9, Math.round(gapRaw))) : 5;
  let gapBlocked = 0;
  const narrowGapAt = (x, z) => {
    if (hardMask.at(x, z)) { gapBlocked++; return true; }
    let hit = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) if (hardMask.at(x + dx * .5, z + dz * .5)) hit++;
    }
    if (hit >= GAP_HIT_MIN) { gapBlocked++; return true; }
    return false;
  };
  // 注：以前这里有一条「比场地顶面低 12cm 就不种草」的规则，用来抓操场边的坑。
  // 它拿的是全场最高的场地顶面（体育中心那块 0.5m），结果把一整片正常草地都判成坑，草全秃了。
  // 低洼现在交给物理兜底（campusPhysics 给场地补水平碰撞面），判定这边不再猜高度。
  const blockedBySurface = (x, z, ground) => (pavedTopAt(x, z) ?? -Infinity) >= ground - .02 || playgroundInfieldAt(x, z) !== undefined || (plazaPavingAt(x,z)!==undefined&&plazaLawn(x,z)===undefined) || (hardscapeAt(x, z) ?? -Infinity) >= ground + .004
    || (streetAt(x, z) ?? -Infinity) >= ground - .018
    || nearPavedAt(x, z, ground);
  const blockedAt = (x,z,ground) => hardMask.onPath(x,z) || narrowGapAt(x,z) || blockedBySurface(x,z,ground);
  // ---------- 标线/贴花与路面共面 → 深度偏移 ----------
  // 新模型把标线做成了独立网格，而且压在和路面完全相同的高度上（实测「路口斑马线」
  // 整校 67 万㎡ 全在 y=2.18，沥青车行面也是 2.18；「跑道浅色线」只比浅蓝铺面高 2~4cm）。
  // 两层完全共面，远处深度精度不够就轮流赢深度测试 —— 整片白点/白线闪，看着像模型在抖。
  // polygonOffset 在深度测试阶段把标线往镜头方向偏一点点：几何不动，远近都不再打架。
  {
    const LINE = /标线|斑马线|虚线|白边线|边线|浅色线|车道线|车位线|导向箭头|停止线|中心线|分隔线|路口方向标识|过街|标牌文字|标线文字|盲道/;
    const clones = new Map();     // 原材质 → 偏移后的副本，路面本身不受影响
    let decals = 0;
    model.traverse(mesh => {
      if (!mesh.isMesh || !mesh.visible) return;
      const name = mesh.userData.name || mesh.name || '';
      if (!LINE.test(name)) return;
      const g = mesh.geometry;
      if (!g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      if (!g.boundingBox || g.boundingBox.max.y - g.boundingBox.min.y > .35) return;
      const offset = material => {
        if (!material) return material;
        let copy = clones.get(material);
        if (!copy) {
          copy = material.clone();
          copy.userData.lineOffset = true;
          copy.polygonOffset = true;
          copy.polygonOffsetFactor = -2;
          copy.polygonOffsetUnits = -4;
          clones.set(material, copy);
        }
        return copy;
      };
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const mapped = list.map(offset);
      mesh.material = Array.isArray(mesh.material) ? mapped : mapped[0];
      decals++;
    });
    if (decals) console.info('[标线深度偏移]', decals, '个标线网格，', clones.size, '份材质副本');
  }

  Object.assign(plantQuery, { hardscape: hardscapeAt, blocked: blockedAt, water: waterAt,
    lawn: (x,z)=>plantHeight.lawn(x,z), pavedTop: pavedTopAt, street: streetAt, nearPaved: nearPavedAt,
    playground: playgroundInfieldAt, plazaPaving: plazaPavingAt, plazaLawn: plazaLawn,
    seamBlocked: () => seamBlocked,
    gapBlocked: () => gapBlocked, gapMin: () => GAP_HIT_MIN });
  if (new URLSearchParams(location.search).has('debug')) window.__plantQuery = plantQuery;
  const grassAsset=await grassAssetLoading;
  let campusGrassLoading;
  if (!voxelCampus) try {
    if (grassAsset.error) throw grassAsset.error;
    const grassAtlas=bakeGrassAtlas(renderer,grassAsset);
    // 草坪面高度：嵌在铺装里的草岛，草要长在草岛上，不能浮到铺装面上
    const lawnAt = (x,z) => plantHeight.lawn(x,z);
    const grassHooks = {
      heightAt:(x,z)=>plazaLawn(x,z) ?? lawnAt(x,z) ?? plantHeight(x,z),
      canSample:(x,z)=>lawnAt(x,z) !== undefined || !narrowGapAt(x,z),
      canPlant:(x,z,y)=>{
        // 先排路面和接缝，不能让地下草坪或旧布点覆盖禁种范围。
        if (hardMask.onPath(x,z) || hardMask.onField(x,z) || (waterAt(x,z) ?? -Infinity) >= y - .08 ||
            streetAt(x,z) !== undefined || playgroundInfieldAt(x,z) !== undefined) return false;
        if (plazaLawn(x,z) !== undefined) return true;
        return (pavedTopAt(x,z) ?? -Infinity) < y - .015;
      },
    };
    if (q.has('debug')) window.__grassHooks = { ...grassHooks, lawnAt, onPath:hardMask.onPath };
    // 原 Synty 草坪已由 JLU 风动草簇接管（默认不创建；?grass=synty 可临时对照）
    if (q.get('grass') === 'synty') campusGrassLoading=createCampusGrass({
      model,bounds:box,renderView,mobile:touchMode,asset:grassAsset,atlas:grassAtlas,
      plantingOverrides:q.has('gap') ? null : campus.grassLayout,
      ...grassHooks,
    });
  } catch (error) {
    // Preserve entry on older hosts that don't have the licensed meadow pack.
    console.warn('[原版草坪] 资源未能加载，使用内置草坪',error);
    addPlants(createGrass(plantHeight,surfaceAt,meadowAt,waterAt,{mobile:touchMode,blockedAt, flowersEnabled:false}));
  }
  // JLU Campus 风动草簇（独立于原版草坪，按画质档调密度；草地贴图已在 pureNatureAssets 换成 JLU 素材）
  if (!voxelCampus) try {
    // 草坪面高度优先（plazaLawn ?? lawnAt ?? plantHeight）：草种在草面上，
    // blockedAt 的铺装压顶判定才有正确比较基准，否则广场草坪会被误判成被铺装压住。
    const jluMeadowHeightAt = (x, z) => plazaLawn(x, z) ?? plantHeight.lawn?.(x, z) ?? plantHeight(x, z);
    addPlants(createJluMeadow(jluMeadowHeightAt, surfaceAt, waterAt, {
      mobile: touchMode, blockedAt, lawnAt: (x, z) => plantHeight.lawn?.(x, z),
    }));
  } catch (error) {
    console.warn('[JLU 草地] 初始化失败', error);
  }
  const vergeAt = createSurfaceHeight(model, mesh =>
    /内环1米绿化带/.test(mesh.userData.name || mesh.name) && !/路缘/.test(mesh.material.name), .35);
  // 保留广场的树池，沿新道路的树根落在绿化带或人行道外侧。
  const PAVEMENT = /^(?:校园道路[ ·]|校园车行路网|校园支路|roads__|.*_(?:earth|concrete)_path__|.*boardwalk__)|步道|土径|人行道|铺装|地砖|硬化|盲道|栈道|停车|球场|塑胶跑道|水泥地/;
  const pavementAt = createSurfaceHeight(model, mesh => {
    if (!mesh.visible || mesh.isInstancedMesh) return false;
    const name = mesh.userData.name || mesh.name;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const isVegetation = materials.some(mat => mat.defines?.IS_LAWN !== undefined || mat.defines?.PN_MIXED_GROUND !== undefined);
    return !isVegetation && (namedRoad.test(name) || PAVEMENT.test(name)) && !/屋盖|屋面/.test(name);
  }, .35);
  const asphaltAt = createSurfaceHeight(model, mesh => {
    const name = mesh.userData.name || mesh.name;
    return /连续沥青|分区沥青|沥青接驳|车行路网|水泥小路|双侧1米自行车道/.test(name);
  }, .35);
  const vergeRows = addCampusHedges(model, plantHeight, {distanceLOD:true, plantingAt(x,z,roadside) {
    if (!roadside) return undefined;
    if (waterAt(x,z) !== undefined) return undefined;
    const y = vergeAt(x,z) ?? plantHeight.lawn(x,z) ?? plantHeight(x,z);
    if (y === undefined || y > 2.5) return undefined;
    if (streetAt(x,z) !== undefined || (pavedTopAt(x,z) ?? -Infinity) >= y - .015) return undefined;
    return y;
  }});
  const treeGroundAt = (x, z) => {
    const verge = vergeAt(x, z);
    if (verge !== undefined) return verge;
    if (streetAt(x, z) !== undefined) return undefined;
    const ground = plantHeight(x, z);
    if (ground === undefined) return undefined;
    const paved = pavementAt(x, z);
    return paved === undefined ? ground : Math.max(ground, Math.min(paved, ground + .6));
  };
  Object.assign(plantQuery, { pavement: pavementAt, treeGround: treeGroundAt, street: streetAt, verge: vergeAt });
  // 路灯位置：树长在灯旁边会把灯头和灯杆一起吞掉，先留出一圈空地
  let lampClearance = [];
  function treeOnLand([x,z]) {
    for (const [lx,lz] of lampClearance) if ((x-lx)*(x-lx)+(z-lz)*(z-lz) < 6.25) return false;
    if (vergeAt(x,z) !== undefined) return waterAt(x,z) === undefined;
    if (streetAt(x,z) !== undefined) return false;
    const radius=.48;
    for (const [dx,dz] of [[0,0],[radius,0],[-radius,0],[0,radius],[0,-radius]]) {
      const tx=x+dx,tz=z+dz,ground=plantHeight(tx,tz);
      if (ground===undefined||waterAt(tx,tz)!==undefined) return false;
      // 高过地面 6 厘米的构筑物上不长树；但贴地铺装（人行道、车行道）本身就是地面，行道树照常种
      const raised=(surfaceAt(tx,tz)??ground)-ground;
      if (raised>.06&&(pavementAt(tx,tz)===undefined||raised>.6)) return false;
    }
    return true;
  }
  const content=await environmentLoading.content;
  const customTypes=new Map((content.types??[]).map(type=>[type.id,type]));
  const placementGround = (x, z) => {
    // 忽略地下 -3.57m 兜底底板，防止线上投放的路灯/摆件被拉到地底沉下去
    const gRaw = plantHeight(x, z);
    const grass = gRaw !== undefined && gRaw > -0.5 ? gRaw : undefined;
    const surface = surfaceAt(x, z, grass === undefined ? 4.5 : grass + 1.2);
    if (surface !== undefined && surface > -0.5) {
      return grass !== undefined ? Math.max(surface, grass) : surface;
    }
    return grass;
  };
  const groundForPlacement = (x, z) => {
    const direct = placementGround(x, z);
    if (direct !== undefined) return direct;
    if (waterAt(x, z) !== undefined) return;
    for (const radius of [.25, .6, 1.2, 2.4]) {
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-.7, -.7], [-.7, .7], [.7, -.7], [.7, .7]]) {
        const nearby = placementGround(x + dx * radius, z + dz * radius);
        if (nearby !== undefined) return nearby;
      }
    }
  };
  const markedTrees=content.placements.filter(point=>point.kind==='tree'&&waterAt(point.x,point.z)===undefined);
  const staticContent=new THREE.Group();
  staticContent.name='管理端投放';
  staticContent.position.copy(model.position);
  staticContent.scale.copy(model.scale);
  scene.add(staticContent);
  // 投放物的碰撞体和「能坐下的位置」都在这里攒，物理世界建好后再接上
  const obstacles = createObstacleField();
  const seats = [];
  const seatBox = new THREE.Box3(), seatSize = new THREE.Vector3(), seatCenter = new THREE.Vector3();
  const placementJobs=[];
  function attachPlacement(point,y) {
    const type=customTypes.get(point.type);
    if (!type||y===undefined) return;
    return makeContentModel(type).then(({root})=>{
      root.name=point.name;
      root.userData.placementId=point.id;
      // 不在这里逐模型合并：相同模型的多个投放物会在 batchPlacements 里按共享几何实例化
      const yOff = Number.isFinite(point.yOffset) ? point.yOffset : 0;
      const sc = Math.max(0.1, Math.min(10, Number(point.scale) || 1));
      const ax = Math.max(0.2, Math.min(5, Number(point.aspectX) || 1));
      const ay = Math.max(0.2, Math.min(5, Number(point.aspectY) || 1));
      const az = Math.max(0.2, Math.min(5, Number(point.aspectZ) || 1));
      root.position.set(point.x, y + yOff, point.z);
      root.scale.multiply(new THREE.Vector3(sc * ax, sc * ay, sc * az));
      staticContent.add(root);
      // 先量没转向时的外框，再把朝向转回去 —— 这样盒子的长宽才是模型自己的。
      // 注意要先把父链的世界矩阵刷一遍，否则量出来的是本地坐标，再除一次缩放就偏到天边了。
      root.updateWorldMatrix(true, false);
      seatBox.setFromObject(root);
      seatBox.getSize(seatSize);
      seatBox.getCenter(seatCenter);
      const s = model.scale.x || 1;
      const localX = (seatCenter.x - model.position.x) / s;
      const localY = (seatCenter.y - model.position.y) / s;
      const localZ = (seatCenter.z - model.position.z) / s;
      const halfX = seatSize.x / 2 / s, halfY = seatSize.y / 2 / s, halfZ = seatSize.z / 2 / s;
      root.rotation.y=-THREE.MathUtils.degToRad(point.bearing);
      if (halfX > .05 && halfY > .05 && halfZ > .05) {
        obstacles.box('prop:'+point.id, {
          x: localX, y: localY, z: localZ,
          hx: Math.max(.05, halfX * .92),   // 稍微收一点，免得装饰裙边卡住人
          hy: halfY, hz: Math.max(.05, halfZ * .92),
          yaw: -THREE.MathUtils.degToRad(point.bearing),
        });
        const isSeatProp = point.sit === true || (point.sit !== false && /椅|凳|座|bench|chair/i.test(`${point.name || ''} ${type?.name || ''}`));
        if (isSeatProp) {
          seats.push({
            id: point.id, name: point.name,
            x: point.x, z: point.z,
            centerX: localX, centerZ: localZ,
            halfX, halfZ,
            floorY: y, height: halfY * 2,
            // 在目标座点垂直采样，避开靠背、扶手和桌面。
            measureSeat(x,z) {
              root.updateWorldMatrix(true,true);
              const origin=new THREE.Vector3(model.position.x+x*s,model.position.y+(y+yOff+1.4*halfY)*s,model.position.z+z*s);
              const ray=new THREE.Raycaster(origin,new THREE.Vector3(0,-1,0),0,1.4*halfY*s);
              for(const hit of ray.intersectObject(root,true)) {
                const h=(hit.point.y-model.position.y)/s-y;
                if(h-yOff>.55*halfY && h-yOff<1.34*halfY) return h;
              }
              return yOff+halfY;
            },
            bearing: point.bearing,
          });
        }
      }
      requestRender();
      return root;
    }).catch(error=>console.warn('投放模型未能加载',point.name,error));
  }
  let purePlants = null, treeRows = [], forestAudibility;
  try {
    const { data, error } = await environmentLoading.trees;
    if (error) throw error;
    const { createTrees, error: treesError } = await treesModule;
    if (treesError) throw treesError;
    const lampData = await environmentLoading.night;
    lampClearance = (lampData?.data?.lamps ?? []).map(([x, z]) => [x, z]);
    const treeEdits = content?.sceneEdits?.trees || {};
    data.trees = data.trees.reduce((out, row, idx) => {
      const ed = treeEdits[String(idx)];
      if (ed?.deleted) return out;
      let next = row;
      if (ed) {
        next = [...row];
        if (Number.isFinite(ed.x)) next[0] = ed.x;
        if (Number.isFinite(ed.z)) next[1] = ed.z;
        if (typeof ed.species === 'string') {
          const si = data.species.indexOf(ed.species);
          if (si >= 0) next[5] = si;
        }
        if (Number.isFinite(ed.height)) next[4] = ed.height;
        if (Number.isFinite(ed.bearing)) next[7] = ed.bearing;
      }
      if (treeOnLand(next)) out.push(next);
      return out;
    }, []);
    // 按修订后的绿篱中心线补齐行道树，复用现有树种和实例批次。
    const avenueType = data.species.indexOf('plane');
    let addedTrees=0;
    if (avenueType>=0) for (const [x,z,tx,tz,half] of vergeRows ?? []) {
      const count=Math.floor(half*2/12);
      for (let i=0;i<count;i++) {
        const offset=((i+.5)/count*2-1)*half;
        const px=x+tx*offset, pz=z+tz*offset, y=vergeAt(px,pz);
        if (y===undefined || !treeOnLand([px,pz])) continue;
        if (data.trees.some(([a,b])=>(px-a)**2+(pz-b)**2<25)) continue;
        data.trees.push([px,pz,y,4.2,9.8,avenueType,y,undefined,true]);
        addedTrees++;
      }
    }
    model.userData.vergeTrees=addedTrees;
    treeRows = data.trees;
    if (nature) {
      purePlants = createPureNaturePlants(nature, data, plantHeight, surfaceAt, waterAt, blockedAt, plazaLawn);
      addPlants(purePlants);
      treeRows = purePlants.campusTrees.trees;
      addPlants(createTrees(purePlants.campusTrees, treeGroundAt, {renderView,mobile:isMobile}));
      console.info('[Pure Nature]', purePlants.stats, '水域', natureSurfaces.waterCount);
    } else {
      treeRows = spaceCampusTrees(treeRows, data.species.indexOf('bush'));
      addPlants(createTrees({ ...data, trees: treeRows }, treeGroundAt, {renderView,mobile:isMobile}));
    }
    if (markedTrees.length) {
      const rows=markedTrees.map(point=>{
        const ground=groundForPlacement(point.x,point.z)??0;
        return [point.x,point.z,ground,5,customTypes.get(point.type)?.size??8,data.species.indexOf(point.species),ground,point.bearing];
      });
      const builtIn=rows.filter((_,i)=>!markedTrees[i].type);
      if(builtIn.length) addPlants(createTrees({species:data.species,trees:builtIn},groundForPlacement,{renderView,mobile:isMobile}));
      for(const point of markedTrees) attachPlacement(point,groundForPlacement(point.x,point.z));
      treeRows=[...treeRows,...rows];
    }
    bakeCanopyShade(model, treeRows, isMobile);
    if (echoMode) forestAudibility = createForestAudibility(purePlants?.woodlandTrees ?? treeRows, data.species.indexOf('bush'));
  } catch (error) {
    console.error('校园树木加载失败', error);
  }
  // 夜景：路灯、亮窗、路面光池。路灯和草坪共用模型表面高度查询。
  let night = null;
  try {
    const { data, error } = await environmentLoading.night;
    if (error) throw error;
    const roofAt = createSurfaceHeight(model, mesh => {
      const name = mesh.userData.name || mesh.name;
      if (/屋面|屋盖|屋顶|结构底板|环廊楼板|雨棚|连廊|楼顶/.test(name)) return true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      return mats.some(m => /^屋面(?:\s+\d+)?$/.test(m?.name || ''));
    }, .22);
    const insideBuilding = (x,z) => [[0,0],[.28,0],[-.28,0],[0,.28],[0,-.28]]
      .some(([dx,dz])=>roofAt(x+dx,z+dz)!==undefined);
    // 灯脚取绿化带或地表，光照仍按周围实际铺装投射。
    // 灯脚不允许比可见顶面低太多：种植面在花坛/湖岸/地形空洞的边缘会返回一个
    // 比铺装低好几米的假值，照单全收就会把整根灯杆埋进地里（只剩灯头浮在灌木顶上）。
    const lampGround = (x, z) => {
      if (insideBuilding(x,z)) return undefined;
      const sRaw = surfaceAt(x, z);
      const surface = sRaw !== undefined && sRaw > -0.5 ? sRaw : undefined;
      const verge = vergeAt(x, z);
      if (verge === undefined && streetAt(x, z) !== undefined) return undefined;
      const pRaw = verge ?? plantHeight(x, z);
      const ground = pRaw !== undefined && pRaw > -0.5 ? pRaw : undefined;
      let y;
      if (ground === undefined) y = surface;
      else if (surface === undefined) y = ground;
      else y = ground < surface - .45 ? surface : ground;
      if (y === undefined) y = groundForPlacement(x, z);
      const onHill = x > -180 && x < 160 && z > -610 && z < -390;
      if (y !== undefined && y > 2.5 && !onHill) return undefined;
      return y;
    };
    const lampEdits = content?.sceneEdits?.lamps || {};
    const baseLamps = (data.lamps ?? []).reduce((out, row, idx) => {
      const ed = lampEdits[String(idx)];
      if (ed?.deleted) return out;
      if (!ed) { out.push(row); return out; }
      const next = [...row];
      if (Number.isFinite(ed.x)) next[0] = ed.x;
      if (Number.isFinite(ed.z)) next[1] = ed.z;
      if (Number.isFinite(ed.bearing)) {
        const yaw = THREE.MathUtils.degToRad(ed.bearing);
        next[2] = Math.sin(yaw);
        next[3] = -Math.cos(yaw);
      }
      if (typeof ed.type === 'string' && ed.type) next[4] = ed.type;
      out.push(next);
      return out;
    }, []);
    const lampPoints=content.placements.filter(point=>point.kind==='lamp'&&!insideBuilding(point.x,point.z));
    if (isDebug) plantQuery.roof = roofAt;
    const lampRows=await Promise.all(lampPoints.map(async point=>{
      const yaw=THREE.MathUtils.degToRad(point.bearing);
      const type=customTypes.get(point.type);
      const y=groundForPlacement(point.x,point.z);
      const root=await attachPlacement(point,y);
      const height=(type?.size??(point.variant==='path'?3.4:6.55))*(point.scale??1)*(point.aspectY??1);
      const custom=root ? { y: root.position.y, lenses: placementLampLenses(root,type,staticContent) } : undefined;
      if (custom?.lenses.length >= 4) {
        const forward = root.getWorldDirection(new THREE.Vector3());
        custom.flood = [forward.x, forward.z];
      }
      return [point.x,point.z,Math.sin(yaw),-Math.cos(yaw),point.id,height,'single',custom ?? { y, fallback: true }];
    }));
    // 路灯重复时以线上数据库投放为准：剔除在线上路灯 10m 范围内的内置 night.json 路灯
    const dedupedBaseLamps = baseLamps.filter(([lx, lz]) =>
      !lampPoints.some(p => (p.x - lx) * (p.x - lx) + (p.z - lz) * (p.z - lz) < 100));
    night = createNight({...data,lamps:[...dedupedBaseLamps,...lampRows]}, surfaceAt, {
      mobile: isMobile, lampGround, renderView,
      headAllowed: (x,z)=>roofAt(x,z)===undefined,
    });
    night.attach(model);
    scene.add(night.group);
    console.info('[night]', night.stats);
  } catch (error) {
    console.error('夜景加载失败', error);
  }

  // 摆件（管理端「其他投放」）：自定义 GLB 立在最近的地面上；贴字吸附在对应墙面/地面
  // 过滤掉此前误重叠在图书馆北路 (97, 105) 的两条异常校园文化大牌（南门原位已由模型自带高清贴图大牌恢复）
  const isStrayNorthStele = pt => {
    if (pt.id === 'placement-ec1d3a07-6349-4451-9c23-a6975404b8d0' || pt.id === 'placement-4e9b9263-48ae-4e4b-b586-f659c3224141') return true;
    const tName = customTypes.get(pt.type)?.name || pt.name || '';
    return /校友大牌_校园文化|校园文化大牌/.test(tName) && Math.hypot((pt.x ?? 0) - 97, (pt.z ?? 0) - 105) < 3;
  };
  const textPoints = [];
  for (const point of content.placements) {
    if (point.kind === 'prop') {
      if (isStrayNorthStele(point)) continue;
      // Match the editor's datum when an authored prop sits over a gap or water.
      const y = groundForPlacement(point.x, point.z) ?? 0;
      placementJobs.push(attachPlacement(point, y));
    } else if (point.kind === 'text') {
      textPoints.push(point);
    }
  }
  for (const group of createTextDecalBatch(textPoints)) staticContent.add(group);

  const env = new Environment(renderer, scene, box, { shadowMapSize: 1024, ground: model.position.y, natureMaps: nature?.maps, mobile: isMobile });
  // 湖面倒影必须包含全部校园行道树与湖岸林木，树冠遮挡住的楼体灯光在倒影中同样被真实遮挡
  const reflectionTrees = purePlants?.woodlandTrees
    ? [...purePlants.woodlandTrees, ...treeRows]
    : treeRows;
  lakeReflection.prepare(model, reflectionTrees, env.sky, env.terrain);
  const rainReflections = createRainReflections(model,reflectionTrees,env.sky,night,isMobile);
  postfx.rainReflections = rainReflections;
  // 先让建筑和路面写入深度，最后绘制覆盖范围最大的草坪与校外地形。
  env.terrain.renderOrder = 60;
  model.traverse(mesh => {
    if (!mesh.isMesh || mesh.renderOrder || mesh.material.transparent || !mesh.material.depthWrite) return;
    const flags = mesh.material.defines;
    if (flags?.PN_GROUND !== undefined) mesh.renderOrder = 30;
    else if (flags?.IS_ASPHALT !== undefined || flags?.IS_PAVING !== undefined ||
             flags?.IS_PLAZA !== undefined) mesh.renderOrder = 15;
  });
  const campusGrass=await campusGrassLoading;
  if (campusGrass) scene.add(campusGrass.group);
  const visibility = createSceneVisibility(scene, {mobile: isMobile, shadow: env.sun});
  for (const update of renderViewUpdates) visibility.addInstances(update);
  visibility.attach(model, {extractWalls: true});
  Promise.allSettled(placementJobs).then(()=>{
    batchPlacements(staticContent,visibility,isMobile,model.scale.x);
    requestRender(2);
  });
  const outskirts = createCity({ mobile: isMobile });       // 校外远景：北边留了一个小村，市区和南边村子已撤
  scene.add(outskirts);
  scene.add(createSea({ mobile: isMobile }));                // 东边的海与海湾
  console.info('[outskirts]', outskirts.userData.stats);
  const time = new DayTime();
  const weather = new WeatherSystem();
  const season = new SeasonSystem();
  const particles = new Particles(scene);
  const snowPrints = createSnowFootprints();                 // 雪地脚印（游戏内保留 1 小时）
  scene.add(snowPrints.group);
  const wetGroundAt = (x, z) => Boolean(natureSurfaces) &&
    natureSurfaces.waterAt((x - model.position.x) / model.scale.x, (z - model.position.z) / model.scale.z) !== undefined;
  const insects = createSeasonInsects(scene, model, (x,z)=>{
    const y=plantHeight(x,z);
    if (y===undefined || plazaLawn(x,z)!==undefined || natureSurfaces?.waterAt(x,z)!==undefined ||
        plantQuery.blocked?.(x,z,y) || (surfaceAt(x,z)??y)-y>.004) return;
    return y;
  }, renderer);

  const isGrass = (x,z) => {
    const y=plantHeight(x,z);
    return y!==undefined && natureSurfaces?.waterAt(x,z)===undefined &&
      !plantQuery.blocked?.(x,z,y) && (surfaceAt(x,z)??y)-y<.035;
  };

  // 动画片段：默认不自动播放
  const mixer = new THREE.AnimationMixer(model);
  const playing = animations.length > 0;
  for (const clip of animations) mixer.clipAction(clip).play();

  const interaction = new Interaction(camera, canvas, box, pick, {
    onChange: () => requestRender(),
    onSelect: (item, hit) => { ui.showInfo(item, item ? nodePath(hit, model) : ''); requestRender(); },
  });
  scene.add(interaction.highlight);
  let walk = null, updateLakeIce;
  if (echoMode) {
    try {
      const { createCampusPhysics, error } = await physicsModule;
      if (error) throw error;
      const physics = await createCampusPhysics({...campus,mobile:isMobile}, treeRows, treeGroundAt,
        broken => gameAudio?.iceCrack?.(broken));
      updateLakeIce = attachLakeIce(physics.lakeIce.mesh, campus, physics.lakeIce);
      walk = new Walk(camera, canvas, campus, interaction, physics, requestRender);
      // 路灯灯杆是程序化生成的，不在模型里，物理收不到 → 人能从杆子中间穿过去。
      if (night?.lamps?.length) {
        const posts = physics.addLampPosts(night.lamps);
        if (posts) console.info('[碰撞] 路灯灯杆', posts, '根');
      }
      // 摆件是异步加载的，物理世界晚一步建好，这里把排队中的碰撞体补进去
      const flushed = obstacles.attach(physics);
      if (flushed) console.info('[碰撞] 摆件障碍', flushed, '个');
    } catch (error) {
      console.error('校园碰撞加载失败，切换到模型浏览', error);
      echoMode = false;
    }
  }

  const views = interaction.presets();
  const overview = views[0];
  camera.position.set(...overview.pos);
  interaction.controls.target.set(...overview.target);
  interaction.controls.update();

  if (echoMode) await initialTime;

  const worldEnvironmentControls = echoMode ? createEnvironmentControls() : null;
  const storyEnvironmentControls = echoMode ? createEnvironmentControls() : null;
  let environmentControls = worldEnvironmentControls;
  const storyClock = createStoryClock({elapsedSince:clock.elapsedSince});
  let lastCampusSeason, storyEnvironment, storyTimeTransition, morningFog = false;
  const automaticEnvironment = (calendar = clock.sample()) =>
    storyEnvironment && !calendar.drill ? {...calendar,...storyClock(storyEnvironment)} : calendar;
  const updateWorld = (force = false, dt = 0) => {
    if (!echoMode) return false;
    const calendar = clock.sample();
    const automatic = automaticEnvironment(calendar);
    if(storyEnvironment&&!calendar.drill&&storyTimeTransition) {
      const frame=storyTimeTransition(dt,shortestHourDelta(storyEnvironment.hours,automatic.hours));
      if(!frame.done) automatic.hours=frame.hours;
      if(frame.done) storyTimeTransition=null;
    }
    const current = environmentControls.update(automatic, dt);
    const nextMorningFog = Boolean(current.morningFog && !environmentControls.weather);
    const changed = season.key !== current.season || weather.key !== current.weather || morningFog !== nextMorningFog;
    morningFog = nextMorningFog;
    season.set(current.season);
    weather.set(current.weather);
    const hours = current.hours;
    const advanced = time.hours !== hours;
    if (advanced || force) time.set(hours);
    if (force) { weather.blend.jump(); season.blend.jump(); }
    // HUD 的天气字样：手动选了天气就直接显示手选的那个。
    // 以前不管手选什么，只要残余雾浓度 >0.35 就强行显示「雾」——切了晴天还得顶着「雾」等好几分钟。
    const weatherLabel = environmentControls.weather
      ? weather.label
      : (morningMist(time.hours, season.values.declination, morningFog)>.35||weather.values.denseFog>.35 ? "雾" : weather.label);
    ui.worldTime(time.label, season.label, weatherLabel, Boolean(current.drill), current.day, current.date);
    if (!calendar.drill && !current.date) {
      if (lastCampusSeason && lastCampusSeason !== current.season && !force) ui.seasonNotice(season.label);
      lastCampusSeason = current.season;
    }
    return changed || advanced || force;
  };
  const look = q.get('look');
  if (echoMode && look !== 'auto') {
    worldEnvironmentControls.summer(look === 'sunset' ? 18.7 : 15.25, clock.sample().hours);
  }
  updateWorld(true);
  if (!echoMode && !touchMode && isDebug) {
    if (q.get('season')) { season.set(q.get('season')); season.blend.jump(); }
    if (q.get('weather')) { weather.set(q.get('weather')); weather.blend.jump(); }
    if (q.has('time')) {
      const [h, m = 0] = q.get('time').split(':').map(Number);
      if (Number.isFinite(h)) time.set(h + m / 60);
    }
  }

  const qualitySelect = document.getElementById('quality-mode');
  const animeInk = postfx.compositeMat.uniforms.uAnimeInk;
  const galleryInk = document.getElementById('anime-ink');
  try { animeInk.value = localStorage.getItem('campus-anime-ink') !== '0'; } catch {}
  const styleSelect = document.getElementById('art-style');
  function bindGraphics(quality,style,ink) {
    for (const [select,names,value] of [[quality,MODE_NAMES,graphics.quality],[style,STYLE_NAMES,graphics.style]]) {
      for (const [key,label] of Object.entries(names)) select.add(new Option(label,key,key===value,key===value));
    }
    function updateInk() {
      for (const node of [ink,galleryInk]) {
        node.setAttribute('aria-pressed',String(animeInk.value));
        node.textContent = '日漫描边 · ' + (animeInk.value ? '开' : '关');
      }
    }
    updateInk();
    ink.addEventListener('click',()=>{
      animeInk.value = !animeInk.value;
      updateInk();
      try { localStorage.setItem('campus-anime-ink', animeInk.value ? '1' : '0'); } catch {}
      requestRender(2);
    });
    quality.addEventListener('change',()=>changeQuality(quality.value,quality));
    style.addEventListener('change',()=>changeQuality(graphics.quality,style,style.value));
  }
  bindGraphics(qualitySelect,styleSelect,galleryInk);
  let previousStyle = -1;
  let currentQuality, currentCheap, currentMode = null;
  let shadowStride = 66;                          // 阴影刷新间隔（ms），自适应降级时放宽到 100
  // 继续使用 v2 的画质存档，已有用户保留原来的选择。
  let climateApplier = null;   // 档位切换后重跑气候（雾密度/far 变了）用，定义在下方
  let onTierChanged = null;    // 档位切换后通知粒子数量与分区流式上限
  const applyShadowType = type => {
    if (renderer.shadowMap.type === type) return;
    renderer.shadowMap.type = type;
    scene.traverse(object => {
      const material = object.material;
      if (!material) return;
      for (const m of Array.isArray(material) ? material : [material]) if (m) m.needsUpdate = true;
    });
    renderer.shadowMap.needsUpdate = true;
  };
  performanceSettings = createPerformance({
    mobile: isMobile, mode: initialMode,   // 没存过就按设备默认：手机流畅 / 电脑均衡
    apply: (level, effectBudget, mode) => {
      requestResize();
      const style = styleIndex(graphics.style);
      const styleChanged = previousStyle !== style;
      if (styleChanged) {
        if (previousStyle === 3) rainReflections.release();
        previousStyle = artMode.value = style;
        lakeReflection.setAnimeDepth(style === 2);
        for (const layer of plants) layer.setArt?.(style === 3 ? 1 : style);
        env.sun.shadow.needsUpdate = true;
        visibility.invalidate();
      }
      const tier = tierOf(mode);
      const modeChanged = currentMode !== mode;
      // 场景细节与密度：草皮分层、灯杆/光晕细节、可见性射程系数（0.5/0.7/1.0/1.2）
      const scenery = SCENERY_PRESETS[mode] || SCENERY_PRESETS.balanced;
      night?.setScenery(scenery);
      campusGrass?.setScenery(scenery, tier.grassDensity);
      visibility.setDetail(!libraryPreview && mode !== 'uhd');
      visibility.setRangeScale(tier.visibility);
      // 只有最低渲染等级（流畅/均衡）走「每像素便宜」的路子：不采样环境反射 + 关凹凸贴图。
      const cheapSurface = level === 0;
      if (modeChanged) {
        currentMode = mode;
        // 光源预算：舞台点光与黄昏补光只在超高清档挂载；其余档位用发光材质与光晕/光池贴片
        setExtraLights(mode === 'uhd' && !isMobile);
        // 阴影贴图类型：当前 three 已废弃 PCFSoft（内部回落到 PCF），统一走 PCF + 各档阴影响应半径
        applyShadowType(THREE.PCFShadowMap);
        // 视距（3000/6000/12000/30000）与雾密度系数（0.0004/0.0002/0.00012/0.00012）
        camera.far = tier.far;
        camera.updateProjectionMatrix();
        env.setViewTier(tier);
        // 贴图各向异性 1/2/4/4
        applyAnisotropy(scene, tier.anisotropy);
        // 材质分档：流畅全 Lambert；均衡树/草/远景/路面 Lambert；高清/超高清 Standard。
        // 必须放在 setLowCostMaterials 之前：从低档回高档时要先把 Standard 还原回来再恢复凹凸/环境反射。
        applyMaterialTier(scene, tier);
      }
      if (currentQuality !== level || currentCheap !== cheapSurface) {
        currentQuality = level;
        currentCheap = cheapSurface;
        env.setQuality(level);
        // 环境贴图：流畅/均衡关，高清/超高清保留（手机仍不采样，省一半帧时间）
        env.setReflectionsEnabled(!isMobile && tier.envMap && !cheapSurface);
        setLowCostMaterials(scene, cheapSurface);
        for (const layer of plants) layer.setQuality?.(level, mode);
        night?.setQuality(level);
      } else if (modeChanged) {
        env.setReflectionsEnabled(!isMobile && tier.envMap && !cheapSurface);
        for (const layer of plants) layer.setQuality?.(level, mode);
      }
      if (modeChanged) {
        onTierChanged?.(tier);
        climateApplier?.();
      }
      if (!forcedFx) postfx.setMode(effectMode(mode,graphics.style,isMobile,effectBudget));
      // 阴影：关 / 512²(±30m) / 1024²(±46m) / 2048²(±55m)，刷新间隔 200/100/100ms
      env.setShadowSize(isMobile ? Math.min(1024,tier.shadow.size) : tier.shadow.size);
      if ((modeChanged || styleChanged) && env.lastLighting) env.apply(env.lastLighting.p,env.lastLighting.playing);
      const nextRadius = isMobile ? Math.min(42,tier.shadow.radius) : tier.shadow.radius;
      if (env.shadowRadius !== nextRadius) {
        env.shadowRadius = nextRadius;
        env.shadowFit.dirty = true;
      }
      shadowStride = tier.shadow.interval;
      qualitySelect.title = `当前画质：${MODE_NAMES[mode] ?? ''}`;
    },
  });
  qualitySelect.value = performanceSettings.mode;
  let qualityPending=false, qualitySequence=0, qualitySource, slowFrames=0, recoveryUntil=0;
  function changeQuality(value,source=qualitySelect,style=graphics.style) {
    graphics.quality=value;
    graphics.style=style;
    qualitySource?.removeAttribute('aria-busy');
    qualitySource=source;
    qualitySource.setAttribute('aria-busy','true');
    recoveryUntil=0;
    const sequence=++qualitySequence;
    ui.sceneBusy('正在切换画质');
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(sequence!==qualitySequence) return;
      if (value === performanceSettings.mode) performanceSettings.refresh();
      else performanceSettings.setMode(value);
      qualitySelect.value=performanceSettings.mode;
      styleSelect.value=graphics.style;
      try {
        localStorage.setItem(qualityKey,performanceSettings.mode);
        localStorage.setItem(styleKey,graphics.style);
      } catch {}
      qualityPending=true;
      requestRender();
    }));
  }

  ui.bindGallery({
    views,
    onView: view => { interaction.goPreset(view); requestRender(); },
    onFocus: (id, fly) => {
      if (!id) return interaction.select(null);
      if (fly) interaction.focus(id);
      requestRender();
    },
  });

  // 首帧应用初始参数
  let currentClimate, sheltered=false;
  let shelterAt=0, idle=false, lastMotion=performance.now();
  // 待机节能：静止 1.2 秒起把绘制降到 30 帧；静止超过阈值（默认 60 秒）降到 3 帧，保持渲染尺寸，
  // 点屏幕/按键/滚轮任何输入立刻恢复。?idle=8 可以把阈值改成 8 秒，方便自测。
  const IDLE_SOFT_MS = 1200;
  // 调试用：?side=720 把内部短边钉死，方便在软件渲染/低配机上核对画面与后处理（只在 debug 下生效）
  const debugSide = isDebug ? Number(q.get('side')) || 0 : 0;
  const IDLE_DEEP_MS = Math.max(3, Number(q.get('idle')) || 60) * 1000;
  let deepIdle = false, lastFrameAt = 0;
  // 进入低功耗（3 帧）时给个明确提示，否则玩家会以为画面卡住了
  const lowPowerHint = document.createElement('div');
  lowPowerHint.id = 'echo-low-power';
  lowPowerHint.textContent = '低功耗模式 · 已降到 3 帧/秒 · 点一下屏幕恢复';
  lowPowerHint.style.cssText = 'position:fixed;left:50%;bottom:64px;transform:translateX(-50%);z-index:60;'
    + 'padding:6px 14px;border-radius:999px;background:#0b1620d9;color:#dceaf7;'
    + 'font:12px/1.45 -apple-system,ui-sans-serif,system-ui,sans-serif;pointer-events:none;'
    + 'opacity:0;transition:opacity .25s;white-space:nowrap';
  document.body.append(lowPowerHint);
  const setDeepIdle = on => {
    if (on === deepIdle) return;
    deepIdle = on;
    lowPowerHint.style.opacity = on ? '1' : '0';
    requestResize();
  };
  const wakeIdle = () => {
    lastMotion = performance.now();
    lastFrameAt = 0;                     // 下一个 rAF 立刻出帧，不等节流窗口
    setDeepIdle(false);
    requestRender();
  };
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    addEventListener(type, wakeIdle, { passive: true, capture: true });
  }
  // 进建筑后只裁掉头顶那片雨点：每 320 ms 在玩家周围 80 m 采一张 16×16 的屋顶覆盖图交给雨的着色器（格子数和 particles.js 的 SHELTER_GRID 一致）
  const lastViewPosition=new THREE.Vector3();
  const lastViewRotation=new THREE.Quaternion();
  const SHELTER_GRID=16, SHELTER_SPAN=80;
  const shelterGrid=new Uint8Array(SHELTER_GRID*SHELTER_GRID*4);
  let shelterNext=0;
  const sampleShelter=(x,y,z)=>{
    const step=SHELTER_SPAN/SHELTER_GRID;
    const minX=x-SHELTER_SPAN/2, minZ=z-SHELTER_SPAN/2;
    for(let j=0;j<SHELTER_GRID;j++) {
      for(let i=0;i<SHELTER_GRID;i++) {
        const covered=walk.physics.shelteredAt(minX+(i+.5)*step,y,minZ+(j+.5)*step)?255:0;
        const at=(j*SHELTER_GRID+i)*4;
        shelterGrid[at]=covered; shelterGrid[at+1]=covered; shelterGrid[at+2]=covered; shelterGrid[at+3]=255;
      }
    }
    particles.setShelter({data:shelterGrid,minX,minZ,span:SHELTER_SPAN,active:true});
  };
  const applyClimate = (dt = 0) => {
    const p = composeClimate(season.values, weather.values, time.hours, morningFog, campus.scale);
    currentClimate = p;
    if(p.night>.05) setCivicNight(clock.sample().day,time.hours);
    env.apply(p, echoMode);
    particles.setIntensity(p);
    insects.setClimate(season.values,p);
    night?.setWeight(p.night);
    for (const layer of plants) {
      if (layer.setSeason?.(season.key, season.values.dormancy, season.blend.moving, dt, season.values.bloom)) env.sun.shadow.needsUpdate = true;
    }
  };
  climateApplier = applyClimate;
  applyClimate();

  for (const layer of plants) layer.update?.(camera.position, performance.now());

  ui.stage(3,echoMode?4:undefined);
  // 游戏会在装配时添加灯光，等完整场景的首帧再编译这套材质。
  try {
    if (touchMode || echoMode) await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    else await renderer.compileAsync(scene, camera);
  } catch (error) {
    console.warn('[shader] 预编译失败，改为首帧即时编译', error);
  }

  const aliases = { library: '01_library', stadium: 'sports_center' };
  const viewKey = q.get('view') === 'library-preview' ? '01_library' :
    q.get('view') || (aliases[q.get('place')] || q.get('place'));
  const startView = views.find(v => v.key === viewKey);
  if (!echoMode && startView) interaction.goPreset(startView);
  if (!echoMode && q.get('pick')) interaction.select(q.get('pick'), pick.byId.get(q.get('pick'))?.root);
  let arrivalFrame;
  function prepareArrival() {
    return new Promise(resolve=>{
      arrivalFrame={remaining:2,resolve};
      requestRender(2);
    });
  }
  // 手机上「流畅模式」不再流式加载远景建筑：26 个区块解码后是 160 万面、上百 MB 显存，
  // iOS / 微信 WebView 一告警就整页重载。主包里本来就留了 12% 替身，远景看着仍然有楼。
  const startBuildingStream = () => campus.streamBuildings?.(() => {
    visibility.invalidate();
    requestRender(2);
  });
  // 手机端永不启动远景建筑流式解码：DRACO 多区块并发在 iOS/微信 WebView 里会把内存顶爆整页刷新；
  // 即使玩家手动选高清档也只用主包里已有的远景替身，避免再次 OOM。
  let buildingStream = touchMode ? null : startBuildingStream();
  buildingStream?.setQuality?.(performanceSettings.mode);
  onTierChanged = tier => {
    particles.setTier(tier);
    buildingStream?.setQuality?.(tier.key);
    twin?.jluCrowd?.setMode?.(tier.key);
  };
  const bottom=separateUnderlay(model);
  const motion=animateLake(model,touchMode,clusterGeometry);
  lakeReflection.attachLights(night);
  const twin = { scene, camera, renderer, weather, season, time,
    clock:echoMode ? clock : null, audio:gameAudio, interaction, env, particles, plants, insects,prepareArrival,
    // 校园模型变体（同一份几何、四套材质）：暂停菜单里选，写存档后刷新页面重载
    campusVariants: CAMPUS_VARIANTS,
    campusVariant: CAMPUS_VARIANT.id,
    changeCampusVariant(id) {
      if (!CAMPUS_VARIANTS.some(variant => variant.id === id) || id === CAMPUS_VARIANT.id) return;
      try { localStorage.setItem(CAMPUS_VARIANT_KEY, id); } catch {}
      const url = new URL(location.href);
      url.searchParams.set('campus', id);
      location.href = url.href;
    },
    night, walk, content, obstacles, seats, snowPrints, plant: plantQuery, nature: purePlants ? { plants: purePlants, surfaces: natureSurfaces } : null,
    get environmentControls() {return environmentControls;},
    get idleState() {return {deep:deepIdle,idleMs:Math.round(performance.now()-lastMotion),softMs:IDLE_SOFT_MS,deepMs:IDLE_DEEP_MS};},
    automaticEnvironment, applyClimate, updateWorld,
    get storyEnvironmentTransitioning() {return Boolean(storyTimeTransition);},
    setStoryEnvironment(value,{transition=false}={}) {
      if(!value&&!storyEnvironment) return;
      if(transition&&value) {
        storyEnvironmentControls.reset();
        storyTimeTransition=createTimeTransition(time.hours,shortestHourDelta(time.hours,value.hours));
      } else if(!value||value.hours!==storyEnvironment?.hours||value.startedAt!==storyEnvironment?.startedAt) storyTimeTransition=null;
      if(!value) storyEnvironmentControls.reset();
      storyEnvironment=value;
      environmentControls=value ? storyEnvironmentControls : worldEnvironmentControls;
      updateWorld();
      applyClimate();
      requestRender(1);
    },
    requestRender, performance: performanceSettings, changeQuality, bindGraphics, graphics, touchMode, orientationBlocked, visibility };
  if (isDebug) {
    twin.lakeReflection=lakeReflection;
    twin.campusGrass=campusGrass;
    Object.defineProperty(twin, 'buildingStream', { get: () => buildingStream });
    twin.grassAsset=grassAsset;
    window.twin=twin;
  }
  twin.postfx = postfx;

  let game = null;
  ui.stage(4);
  if (echoMode) {
    try {
      const { startEcho, error } = await gameModule;
      if (error) throw error;
      game = await startEcho(twin, { beginStory: false });
      twin.echo = game;
      // 游戏内角色/道具是此时才挂进场景的：补套当前档位的材质规则（流畅/均衡的 Lambert 降级）
      applyMaterialTier(scene, performanceSettings.tier);
      applyAnisotropy(scene, performanceSettings.tier.anisotropy);
      // 调试用：?debug=1 时把场景挂到 window，方便在控制台/自动化里查位置、碰撞体和座位
      if (new URLSearchParams(location.search).has('debug')) globalThis.__twin = twin;
      // ?selftest=1：在真浏览器里跑一遍自测（地面站不站得住、灯杆有没有碰撞、标线还共不共面、
      // 帧率），结果挂到 globalThis.__selftest 上，tools/selftest.mjs 读它。
      // 宿舍系统：左下角「宿舍」按钮 → 选楼选层 → 传送进房间（窗外是校内实时场景）
      if (!touchMode) void import('./dorm-ui.js?v=20261212-dorm17')
        .then(({ mountDormUI }) => mountDormUI(twin))
        .catch(error => console.warn('[宿舍]', error));
      if (q.has('selftest')) {
        void import('./selftest.js?v=20261211-selftest').then(({ runSelfTest }) => runSelfTest(twin))
          .catch(error => console.error('[自测]', error));
      }
      updateWorld();
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) synchronizeClock(clock);
      });
    } catch (error) {
      console.error('[校园回声]', error);
      openingError('校园剧情加载失败', '校园剧情暂时无法打开。');
      return;
    }
  } else {
    document.getElementById('gallery').hidden = false;
  }

  // 极速入校后后台流式加载远区建筑模型：不阻塞首屏，加载完自动合入渲染、拾取与物理碰撞
  if (campus.deferredCount) {
    const loadDeferred = () => void campus.streamDeferred((zone, block) => {
      slimTextures(zone, QUALITY[performanceSettings.mode]?.texMax ?? 1024);
      applyMaterialTier(zone, tierOf(performanceSettings.mode));
      applyAnisotropy(zone, tierOf(performanceSettings.mode).anisotropy);
      if (surfaceMaps) applyPureSurfaces(zone, surfaceMaps, { groundOnly: !nature });
      walk?.physics?.addStaticGroup?.(zone);
      visibility.attach(zone, {extractWalls: true});
      queueCampusBatch(zone);
      console.info('[model] 后台区块已加载', block.name);
      requestRender(3);
    });
    // 手机：等首帧、首批模型解码和合批都稳定后再补后台区块，不和开局抢内存/CPU
    if (touchMode) setTimeout(loadDeferred, 12000);
    else loadDeferred();
  }

  const hudFps = document.getElementById('echo-fps');
  const hudResolution = document.getElementById('echo-resolution');
  const hudResolutionSize = new THREE.Vector2();
  function updateResolutionHud() {
    if (!hudResolution) return;
    renderer.getDrawingBufferSize(hudResolutionSize);
    const label = `分辨率 ${Math.round(hudResolutionSize.x)}×${Math.round(hudResolutionSize.y)}`;
    if (hudResolution.textContent !== label) hudResolution.textContent = label;
  }
  updateResolutionHud();
  let monitor,loadingMonitor;
  async function toggleMonitor(){
    if(monitor) return monitor.toggle();
    if(loadingMonitor) return;
    loadingMonitor=true;
    try{
      const {createMonitor}=await import('./performance-panel.js?v=20261217-jlu17');
      monitor=createMonitor({renderer,scene,model,plants,campusGrass,bottom,night,postfx,env,motion,
        lakeReflection,performanceSettings,requestRender,walk,twin});
    }finally{loadingMonitor=false;}
  }
  window.addEventListener('keydown',e=>{
    if(e.code==='F8'&&!e.repeat){e.preventDefault();toggleMonitor();}
  });
  if(!touchMode && hudFps){
    const test=document.createElement('button');
    test.type='button';test.textContent='性能测试 · F8';
    test.title='打开后每 5 秒上传匿名性能汇总，可在面板中暂停';
    test.style.cssText='pointer-events:auto;cursor:pointer;color:white;border:1px solid #ffffff55;background:#102837db;border-radius:8px;padding:5px 10px;font-size:12px;margin:0 0 5px 3px';
    test.onclick=toggleMonitor;
    hudFps.after(test);
  }
  if(q.get('stats')==='1') void toggleMonitor();
  // ---------- 主循环 ----------
  const timer = new THREE.Timer();
  timer.connect(document);       // 页面隐藏时暂停计时，切回来不会一帧跳很远
  let frames = 0, callbacks = 0, fpsWindowStart = performance.now(), nextNatureSample = 0, nextSunCheck = 0, sunVisTarget = 1;
  const sunOrigin = new THREE.Vector3();
  // 沿太阳方向扫描太行山脉真实轮廓：太阳一旦沉到山脊背后即平滑关掉湖面太阳反光柱与太阳高光
  function computeSunVisibility(origin, sd) {
    if (!sd || sd.y <= 0.012) return 0;
    if (sd.y >= 0.34) return 1;
    let maxExcess = -1e9;
    const ox = origin.x, oy = origin.y, oz = origin.z;
    for (let t = 8000; t <= 25500; t += 280) {
      const mtnY = taihang(ox + sd.x * t, oz + sd.z * t);
      const excess = (mtnY - (oy + sd.y * t)) / t;
      if (excess > maxExcess) maxExcess = excess;
    }
    return 1 - THREE.MathUtils.smoothstep(maxExcess, -0.008, 0.004);
  }
  let firstFrame=true;
  let activeBatch, batchAt=Infinity;
  const batchQueue=[];
  const batchStats={sourceMeshes:0,batches:0,bytes:0,skipped:0};
  const batchByteLimit=(isMobile?230:270)*1024*1024;
  function queueCampusBatch(root) {
    batchQueue.push(root);
    batchAt=Math.min(batchAt,performance.now()+34);
  }
  function advanceBatches(now) {
    if (now < batchAt) return;
    if (!activeBatch) {
      const root=batchQueue.shift();
      if (!root) { batchAt=Infinity; return; }
      for (const section of splitFenceDetails(root)) visibility.attach(section);
      activeBatch=createCampusBatches(root,{
        // 方块合并后整座亭子的梁柱也可能只有几十个面。
        voxelCampus,
        mobile:isMobile,skipRoots:batchQueue,byteBudget:batchByteLimit-batchStats.bytes,
      });
      root.add(activeBatch.group);
    }
    const deadline=performance.now()+(touchMode ? 1.5 : 3);
    let more;
    do { more=activeBatch.step(); }
    while (more && performance.now()<deadline);
    requestRender(1);
    batchAt=now+(touchMode ? 60 : 34);
    if (!more) {
      visibility.attach(activeBatch.group);
      for (const key of Object.keys(batchStats)) batchStats[key]+=activeBatch.stats[key];
      activeBatch=undefined;
      if (!batchQueue.length) {
        batchAt=Infinity;
        console.info('[batch]',batchStats);
        globalThis.__batchStats=batchStats;
      }
    }
  }
  queueCampusBatch(model);
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden) requestRender();
  });
  // 真机 GPU 跑分：?perf=1 —— 同一帧按几种分辨率/几何规模画一遍，用 readPixels 等 GPU 画完再计时。
  // 只在显式带参数时加载，正常游玩和首帧都不受影响。
  if (q.get('perf') === '1') {
    const startAt = performance.now() + 6000;   // 等场景装配、贴图上传都稳定再测
    const kick = () => {
      if (performance.now() < startAt) { setTimeout(kick, 500); return; }
      import('./perf-bench.js')
        .then(({ runBench }) => runBench({ renderer, scene, camera: game?.viewCamera() ?? camera, model, quality: performanceSettings }))
        .catch(error => console.warn('[perf] 跑分失败', error));
    };
    setTimeout(kick, 500);
  }
  renderer.setAnimationLoop(frameNow => {
    if (document.hidden) {
      slowFrames=0;
      frames=callbacks=0;fpsWindowStart=performance.now();
      return;
    }
    if (contextNotice) return;
    callbacks++;                         // 绘制机会：节流掉的帧也算，用来判断「是全速跑不动还是待机限帧」
    // 待机帧率闸门：放在取 delta 之前，被跳过的帧不会吃掉计时，恢复后 dt 不会突变。
    const measuring = monitor?.measuring;
    const idleFor = measuring || game?.filming?.tour?.recording ? 0 : frameNow - lastMotion;
    const nextDeep = idleFor >= IDLE_DEEP_MS;
    if (nextDeep !== deepIdle) setDeepIdle(nextDeep);
    // 正常游玩锁 60 帧（高刷屏上不白烧电），静止降到 30，久闲降到 3
    const throttleMs = measuring ? 0 : nextDeep ? 1000 / 3 : idleFor >= IDLE_SOFT_MS ? 1000 / 30 : 1000 / (performanceSettings.fpsCap || 60);
    if (throttleMs && frameNow - lastFrameAt < throttleMs - 3) return;
    // 使用浏览器的刷新时间，避免上一帧的主线程延迟导致误跳帧。
    const late = frameNow - lastFrameAt - throttleMs;
    lastFrameAt = lastFrameAt && late < throttleMs ? lastFrameAt + throttleMs : frameNow;
    const frameStart=performance.now();
    timer.update();
    const elapsed = timer.getDelta();
    const dt = Math.min(elapsed, deepIdle ? 0.2 : 0.1);

    if (!monitor?.testing && game && !game.paused()) clock.tick(Math.min(elapsed, 0.5));
    const climateMoving = monitor?.testing ? 0 : (game && updateWorld(false, dt)) | weather.update(dt) | season.update(dt);
    if (climateMoving) applyClimate(dt);
    // 冬天也不结冰：湖面常年是水，才有水纹波动（结冰会同时把 uIce 的波光全压掉）
    walk?.physics.lakeIce.setWinter(false);
    if (!document.hidden && updateLakeIce?.(scene)) requestRender(1);
    // 视角缓动每帧都要跑（步行/骑车/飞行/暂停菜单都算），转视角才会「跟上」而不是一跳到位。
    // 注意：这里必须「先各自算完再合并」，不能写成 `lookSettling || walk.update(dt)`——
    // 逻辑或会短路，只要这一帧有视角输入，移动/前后与重力/落地判定就整帧被跳过，
    // 表现为按住方向键人不动、跳起来后卡在半空。
    const blocked = orientationBlocked();
    if (blocked && walk) { walk.lookPendingX = walk.lookPendingY = 0; }
    const lookSettling = Boolean(!blocked && walk?.active && walk.settleLook(dt));
    const moveStart=performance.now();
    const walking = blocked ? false : (walk?.active ? walk.update(dt) : interaction.update(dt));
    const moveCost=performance.now()-moveStart;
    const cameraMoving = walking || lookSettling;
    const now = performance.now();
    monitor?.moveCamera(now);
    const view=monitor?.lockedCamera??game?.viewCamera()??camera;
    if (!firstFrame) {
      const mode = performanceSettings.mode;
      // 手机从流畅升档时再启动分区加载，单独换类型不改变加载预算。
      if (!buildingStream && !touchMode && mode !== 'low' && campus.streamBuildings) {
        buildingStream = startBuildingStream();
        buildingStream?.setQuality?.(mode);
      }
      buildingStream?.update(view, now, mode);
    }
    if(measuring||cameraMoving||view.position.distanceToSquared(lastViewPosition)>1e-6||view.quaternion.angleTo(lastViewRotation)>.001) {
      lastMotion=now;
      lastViewPosition.copy(view.position);
      lastViewRotation.copy(view.quaternion);
    }
    const still=now-lastMotion>=1200;
    if(still!==idle) {idle=still;requestResize();}
    if(now>=shelterAt&&walk) {
      shelterAt=now+100;
      const position=walk.camera.position;
      const covered=Boolean(currentClimate.rain>.01&&walk.physics.shelteredAt(position.x,position.y,position.z));
      if(covered!==sheltered) {
        sheltered=covered;
        gameAudio?.setWeather(weather.key,covered);
        if(!covered) particles.setShelter({active:false});
        requestRender();
      }
      // 站在屋檐下：屋顶覆盖图跟着人走，雨声已经由 setWeather 压低
      if(sheltered&&now>=shelterNext) {
        shelterNext=now+320;
        sampleShelter(position.x,position.y,position.z);
      }
    }
    advanceBatches(now);
    const gameStart=performance.now();
    game?.tick(now, orientationBlocked()?0:dt);
    const gameCost=performance.now()-gameStart;
    if (walk && !game?.paused?.()) {
      snowPrints.update(dt, {
        // 骑车也留印子（车辙），不再把 riding 排除掉
        active: Boolean(walk.active && walk.grounded && !walk.flying && !walk.swimming),
        tire: Boolean(walk.riding),
        x: walk.camera.position.x,
        z: walk.camera.position.z,
        // walk.floor 是世界高度，而 rideFloor 是相对 baseY 的局部高度，两者不能混用：
        // 原来骑车直接拿 rideFloor 当 y，印记被放到地下，所以自己骑车永远看不到车辙。
        ground: (() => {
          if (!walk.riding) return walk.floor;
          const rideY = walk.model.position.y + (walk.rideFloor ?? 0) * walk.scale;
          return Number.isFinite(rideY) ? rideY : walk.floor;
        })(),
        snow: currentClimate?.snowCover ?? 0,
        wet: wetGroundAt,
      });
    }
    if(monitor && now>=(twin.nextBankRead??0)) {
      twin.bankMeters=bankDistance(walk?.active?walk.camera.position:view.position)/campus.scale;
      twin.nextBankRead=now+110;
    }
    if (gameAudio?.state === 'running' && !gameAudio.muted && walk && now >= nextNatureSample) {
      nextNatureSample = now + 120;
      const {x,z,height} = walk.pose();
      const ground = plantHeight(x,z) ?? 0;
      const {sunElevation,rain} = currentClimate;
      const nearGround = walk.active && !walk.flying ? 1-THREE.MathUtils.smoothstep(height-ground,2.4,5.2) : 0;
      const forest = nearGround && sunElevation>0 ? (forestAudibility?.(x,z) ?? 0)*nearGround : 0;
      const grass = nearGround && sunElevation < -1 && season.values.crickets>.002
        ? nearbyGrass(x,z,isGrass)*nearGround : 0;
      gameAudio.setNature(...wildlifeLevels(sunElevation,season.values.crickets,rain,forest,grass));
      if (bankDistance) {
        const listener = walk.active ? walk.camera.position : (game?.viewCamera() ?? camera).position;
        const meters = monitor ? twin.bankMeters : bankDistance(listener) / campus.scale;
        const unfrozen = 1 - THREE.MathUtils.smoothstep(currentClimate.ice, .45, .85);
        gameAudio.lakeWaves((1 - THREE.MathUtils.smoothstep(meters, 1, 15)) * unfrozen);
      }
    }
    if (playing) mixer.update(dt);

    const animating = climateMoving || cameraMoving || playing || particles.active || insects.active || env.flashing;
    if (animating) requestRender(1);
    if (!document.hidden && natureSurfaces?.update(performance.now() / 1000, camera.position, currentQuality)) requestRender(1);

    if (!document.hidden) {
      const activeView=monitor?.lockedCamera??game?.viewCamera()??camera;
      if (!game?.paused() && campusGrass?.tickWind(now/1000,weather.values.rain)) requestRender(1);
      if (flagWind?.(activeView,now,weather.values.rain)) requestRender(1);
    }

    if(measuring) requestRender(1);
    if (dirtyFrames > 0) {
      dirtyFrames--;
      // 改画布尺寸会清空上一帧，必须和下一次绘制放在同一帧。
      if (resizePending || lastDpr !== devicePixelRatio) {
        lastDpr = devicePixelRatio;
        resizePending = false;
        const mode = performanceSettings.mode;
        resizeRenderer(renderer, debugSide || MODE_SHORT_SIDE[mode]);
        updateResolutionHud();
      }
      if (env.tick(dt)) requestRender(1);
      if (walk?.active) {
        const near = walk.flying || walk.cameraMode
          ? THREE.MathUtils.clamp((camera.position.y - env.ground) * .035, .12, 5)
          : .12;
        if (Math.abs(camera.near - near) > .01) { camera.near = near; camera.updateProjectionMatrix(); }
      } else {
        updateNear(interaction.controls.target);
      }
      // 太阳和校园建筑都不动，阴影贴图不必每帧重画：按 50/100ms 刷新一次，
      // 角色影子最多晚两三帧，阴影 pass 的 draw call 直接被摊薄
      if (env.sun.castShadow) {
        const shadow = env.sun.shadow;
        shadow.autoUpdate = false;
        if (now >= nextShadowRefresh) {
          shadow.needsUpdate = true;
          // 60 帧下每 4 帧刷一次（66ms），阴影 pass 的成本摊在四帧里；
          // 角色影子最多晚 3 帧，肉眼看不出，但省下来的 1/4 帧时间很实在。
          nextShadowRefresh = now + (touchMode ? 100 : shadowStride);
        }
      }
      const liveCamera = monitor?.lockedCamera ?? game?.viewCamera() ?? camera;
      env.follow(liveCamera, { walking: Boolean(walk?.active && !walk.cameraMode), flying: Boolean(walk?.flying || walk?.cameraMode), target: interaction.controls.target });
      // 太阳被远山遮挡时（例如落山到山脊背后），平滑关闭湖面太阳反光柱与太阳高光，杜绝穿山反光
      if (now >= nextSunCheck) {
        nextSunCheck = now + 120;
        sunOrigin.copy(liveCamera.position);
        sunOrigin.y = Math.max(sunOrigin.y, model.position.y + 1.5 * campus.scale);
        sunVisTarget = computeSunVisibility(sunOrigin, fx.uBuildingSunDir.value);
      }
      fx.uSunVisible.value = Math.abs(fx.uSunVisible.value - sunVisTarget) > 0.45
        ? sunVisTarget
        : THREE.MathUtils.damp(fx.uSunVisible.value, sunVisTarget, 10, Math.min(dt, 0.1));
      // 太阳洒射要的是「指向太阳」的方向，光柱只在电影档真正启用（其余档 shafts=0）
      postfx.daylight = 1 - currentClimate.night;
      postfx.sunDir.copy(env.lightDir);
      for (const layer of plants) layer.update?.(liveCamera.position, performance.now());

      // 漫游时轨道观察点停在进入前的位置，粒子体积要改以相机为中心
      if (insects.active) insects.update(liveCamera, performance.now());
      if (particles.active) particles.update(dt, liveCamera, interaction.controls.target, Boolean(walk?.active));
      const eye=liveCamera.position;
      const waterLevel=walk?.physics.lakeWater(eye.x,eye.z,eye.y+3*campus.scale,3*campus.scale);
      const underwater=waterLevel!==undefined&&eye.y<waterLevel-.035*campus.scale;
      const drawStart=performance.now();
      let mirrorCost=0;
      monitor?.before(liveCamera);
      try {
      motion.update(now*.001,currentClimate.ice,!monitor?.off.has('waves'));

      if(underwater) {
        underwaterBackground.copy(waterTint).multiplyScalar(.32+.68*THREE.MathUtils.clamp(env.sun.intensity/2,0,1));
        const fog=scene.fog, background=scene.background, sky=env.sky.visible;
        underwaterFog.color.copy(underwaterBackground);
        scene.fog=underwaterFog;
        scene.background=underwaterBackground;
        env.sky.visible=false;
        try {postfx.render(scene,liveCamera);}
        finally {
          scene.fog=fog;
          scene.background=background;
          env.sky.visible=sky;
        }
      } else {
        const mirrorStart=performance.now();
        monitor?.begin?.('mirror');
        try{
          if(monitor?.off.has('mirror')) {
            lakeReflection.uniforms.pnMirrorStrength.value=0;
            lakeReflection.stats.active=false;
          } else lakeReflection.render(renderer, scene, liveCamera, env.sky, isMobile && performanceSettings.mode === 'uhd' ? 'high' : performanceSettings.mode, currentClimate.ice,monitor?.off.has('lamps')?0:currentClimate.night);
        } finally { monitor?.end?.('mirror'); }
        mirrorCost=performance.now()-mirrorStart;
        postfx.render(scene, liveCamera);
      }
      } finally { monitor?.after(frameStart,drawStart,moveCost,gameCost,mirrorCost,game?.tickStats?.()); }
      // 世界内的名字/牌子：用刚渲染这一帧的相机矩阵投影，避免文字比画面落后一帧（会看着偏）
      game?.filming?.tour?.afterRender?.();
      syncScreenLabels(liveCamera);
      if (contextRestored) {
        contextRestored = false;
        reportMobileRendering('campus-game-ready');
      }
      if(arrivalFrame&&!--arrivalFrame.remaining) {
        const {resolve}=arrivalFrame;
        arrivalFrame=undefined;
        resolve();
      }
      if(firstFrame) {
        firstFrame=false;
        openingFinished=true;
        if (!animations.length) { batchQueue.unshift(model); batchAt=now+(touchMode ? 4500 : 750); }
        syncOrientation();
        ui.finishLoading();
        gameAudio?.enterCampus();
        // 加载期的低帧率不作数：这里把自适应后处理预算拉回 1.0 重新开始找平衡，
        // 否则开局几秒的掉帧会让「高画质」永远停在 0.88 之类的中间档。
        performanceSettings.resetEffectBudget?.();
        track('model_ready');
      }
      if (qualityPending) {
        qualityPending=false;
        qualitySource?.removeAttribute('aria-busy');
        ui.sceneBusy();
      } else if(!document.hidden) {
        slowFrames=elapsed>.12?slowFrames+1:Math.max(0,slowFrames-2);
        if (slowFrames===5) {
          recoveryUntil=now+1800;
          ui.sceneBusy('画面更新较慢，正在恢复');
        }
      }
      frames++;
    }

    if(recoveryUntil&&now>recoveryUntil&&!qualityPending) {
      recoveryUntil=0;
      ui.sceneBusy();
    }
    const fpsWindowMs = frameNow - fpsWindowStart;
    if (fpsWindowMs >= 1000) {
      const fps = frames * 1000 / fpsWindowMs;
      const drawnFps = frames > 1 ? Math.round(fps) : null;
      ui.fps(drawnFps);
      const fpsLabel = drawnFps === null ? '帧率 —' : `帧率 ${drawnFps}`;
      if (hudFps && hudFps.textContent !== fpsLabel) hudFps.textContent = fpsLabel;
      updateResolutionHud();
      if(!monitor?.testing) performanceSettings.sample(fps, callbacks > 0 && frames / callbacks >= .72);
      frames = callbacks = 0;
      fpsWindowStart = frameNow;
    }
  });
}

// ---------- 响应式 ----------
let performanceSettings;
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  requestResize();
});

// ---------- 入口与横屏加载 ----------
let started=false, pendingMode, openingFinished=false;
const landscapeGate=document.getElementById('landscape-gate');
landscapeGate.addEventListener('cancel',event=>event.preventDefault());
function syncOrientation() {
  const blocked=orientationBlocked();
  document.getElementById('opening-rotate').hidden=!blocked||openingFinished;
  if (blocked&&openingFinished) {
    if (!landscapeGate.open) landscapeGate.showModal();
  } else if (landscapeGate.open) landscapeGate.close();
  if (blocked&&!openingFinished) {
    ui.showLoading();
    if (!started&&!campusLoading) void prepareCampus().catch(()=>{});
  } else if (pendingMode) {
    const mode=pendingMode;
    pendingMode=null;
    begin(mode);
  }
}

if (touchMode) {
  document.body.classList.add('touch-campus');
  installTapFallback();                     // 按住摇杆时点按钮没有 click，靠这一层兜底
  installWeChatHint();                      // 微信里上下栏去不掉，给一条换浏览器的出路
  for (const type of ['contextmenu', 'selectstart']) {
    document.addEventListener(type, event => {
      if (!event.target.closest?.('input, textarea, [contenteditable], .echo-photo-preview')) event.preventDefault();
    });
  }
  if(portrait.addEventListener) portrait.addEventListener('change',syncOrientation);
  else portrait.addListener(syncOrientation);
}
function begin(mode) {
  if (started) return;
  if(mode==='play') gameAudio=openingAudio();
  if (orientationBlocked()) {pendingMode=mode;syncOrientation();return;}
  started = true;
  echoMode = mode === 'play';
  track('enter', echoMode ? 'play' : 'browse');
  ui.showLoading(mode);
  start().catch(error => {
    console.error('[start]', error);
    openingError('校园暂时没能打开', '请检查网络连接。');
  });
}
if (touchMode) {
  document.getElementById('gallery-gesture').textContent='单指旋转 · 双指缩放 · 点按建筑';
  syncOrientation();
}
if (!hasEntryParams) trackVisit();

begin(entryMode);
