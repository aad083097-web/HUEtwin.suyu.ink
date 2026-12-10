import { getCampusContent } from './echo/campus-content-fetch.js';
import { makeContentModel } from './echo/campus-content-model.js';
import { createObstacleField } from './echo/campus-obstacles.js';
import { createTextDecalMesh } from './text-decal.js';
// 入口：创建渲染器/相机 → 加载模型 → 搭环境 → 接天气/季节/交互/UI → 按需渲染循环
import * as THREE from 'three';
import './fog.js';                      // 必须最先执行：替换 three 内置的雾着色器（朝日染色），所有材质编译前生效
import { loadCampus, createLibraryFlagWind, nodePath, LIBRARY_MEADOW, LIBRARY_PLAZA_LAWN } from './model.js';
import { applyRoadSurfaces } from './road-surfaces.js';
import { createEnvironmentControls, createTimeTransition, shortestHourDelta } from './environment-controls.mjs';
import { createCampusBatches } from './campusBatches.js';
import { Environment } from './environment.js';
import { setLowCostMaterials } from './materialFx.js';
import { WeatherSystem } from './weather.js';
import { SeasonSystem } from './season.js';
import { composeClimate, morningMist } from './climate.js';
import { setCivicNight } from './facadeFloors.js';
import { DayTime } from './daytime.js';
import { Particles } from './particles.js';
import { createSeasonInsects } from './season-insects.js';
import { createLibraryPlanting, loadMeadowPlants } from './library-meadow.js';
import { loadSyntyGrass } from './playground-grass.js?v=20261210-seam-flowers';
import { Interaction } from './interaction.js';
import { Walk } from './walk.js';
import { attachLakeIce } from './lake-ice-render.js';
import { createSea } from './sea.js';
import { createSnowFootprints } from './snow-footprints.js';
import { UI } from './ui.js';
import { createCampusClock, createStoryClock } from './campus-clock.mjs';
import { openingAudio, openingError } from './opening.js';
import { installTapFallback } from './echo/tap.js';
import { installWeChatHint } from './echo/wechat.js';
import { createForestAudibility, nearbyGrass, wildlifeLevels } from './forest-audio.js';
import { spaceCampusTrees } from './tree-spacing.mjs';
import { createGrass } from './grass.js';
import { isPlaygroundInfieldMesh } from './playground-surfaces.mjs';
import { createPlantGround } from './plantGround.js';
import { addCampusHedges, isHedgePlaceholder } from './campusHedges.js';
import { createNight, createSurfaceHeight } from './night.js';
import { createCity } from './city.js';
import { applyLibraryPreview } from './libraryPreview.js';
import { loadPureNature, loadMobileGrass, loadGroundMaps } from './pureNatureAssets.js';
import { createPureNaturePlants } from './pureNaturePlants.js';
import { applyPureSurfaces, PURE_WATER, shapeCampusLake } from './pureNatureSurfaces.js';
import { createPerformance, MODE_NAMES, MODE_SHORT_SIDE, resizeRenderer } from './performance.js';
import { DESKTOP_RATIO_CAP, CINEMATIC_RATIO_CAP, UHD_RATIO_CAP } from './render-scale.mjs';
import { PostFX } from './postfx.js';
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
resizeRenderer(renderer, isMobile ? 0 : 1, 1, isMobile);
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
let resizePending = false;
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
  rotateStatus.textContent = '正在加载校园模型…';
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
  const initialTime = echoMode ? synchronizeClock(clock) : null;
  const skipNature = touchMode || (lowEnd && !echoMode) || q.get('nature') === 'original';
  const natureLoading = skipNature ? null : loadPureNature().catch(error => {
    console.error('Pure Nature 资源加载失败，已切回原版环境', error);
    return null;
  });
  // 手机上整套纯自然植被会跳过（太重），但地表的草皮着色只有 8 张贴图，
  // 不补这份的话整片草地就是一块纯色 —— 这正是「很多地方草没显示」的原因。
  const groundMapsLoading = skipNature && q.get('nature') !== 'original'
    ? loadGroundMaps().catch(error => { console.warn('[地表草皮] 贴图加载失败', error); return null; })
    : null;
  const campusRequest = prepareCampus();
  const gameModule = echoMode ? import('./echo/game.js').catch(error => ({error})) : null;
  const treesModule = import('./trees.js').catch(error => ({ error }));
  const physicsModule = echoMode
    ? import('./campusPhysics.js').catch(error => ({ error }))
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
  if (libraryPreview) applyLibraryPreview(model);
  if (!model.userData.paperAppearance) applyRoadSurfaces(model);
  shapeCampusLake(model);
  // 手机上把校园贴图压到 1024 以内：校园那几张 2048 的图在 iPhone 上就吃掉几十 MB 显存，
  // 加上车、猫狗、人物的贴图，微信的 WebView 很容易被系统判定超限而整页重载。
  if (isMobile) slimTextures(model, 1024);
  scene.add(model);
  const flagWind=createLibraryFlagWind(model);

  const nature = await natureLoading;
  const surfaceMaps = nature?.maps ?? (groundMapsLoading ? await groundMapsLoading : null);
  // 整套纯自然资源在的时候，水面/岸石也一起换；只有地表贴图时只铺草皮，水和岸保持原样
  const natureSurfaces = nature && surfaceMaps ? applyPureSurfaces(model, surfaceMaps) : null;
  if (!nature && surfaceMaps) applyPureSurfaces(model, surfaceMaps, { groundOnly: true });
  const underwaterFog=new THREE.FogExp2('#406d74',.16/campus.scale);
  const waterTint=new THREE.Color('#406d74');
  const underwaterBackground=new THREE.Color();
  const plantHeight = createPlantGround(model);
  const plants = [];
  const meadowAt = createSurfaceHeight(model, mesh => (mesh.userData.name || mesh.name) === LIBRARY_MEADOW);
  const libraryLawnAt = createSurfaceHeight(model, mesh => LIBRARY_PLAZA_LAWN.test(mesh.userData.name || mesh.name));
  const meadowBounds = new THREE.Box3(), lawnBounds = new THREE.Box3(), patchBounds = new THREE.Box3();
  const modelInverse = model.matrixWorld.clone().invert();
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.userData.name || mesh.name;
    const bounds = name === LIBRARY_MEADOW ? meadowBounds : LIBRARY_PLAZA_LAWN.test(name) ? lawnBounds : null;
    if (bounds) bounds.union(patchBounds.setFromObject(mesh).applyMatrix4(modelInverse));
  });
  const meadowPlants = nature ? loadMeadowPlants().catch(error => {
    console.warn('[图书馆花草素材]', error);
    return null;
  }) : null;
  const plazaLawn = createSurfaceHeight(model, mesh => {
    const name = mesh.userData.name || mesh.name;
    return LIBRARY_PLAZA_LAWN.test(name) || /(?:square__|plaza|广场).*(?:草坪|草地|种植池|绿篱底)/i.test(name);
  });
  const surfaceAt = createSurfaceHeight(model, (m) =>
    m.visible && !m.isInstancedMesh && !isHedgePlaceholder(m) && !/^(terrain|site_base)/.test(m.name) &&
    !/屋面|屋盖|围墙|外墙/.test(m.userData.name || m.name) && !PURE_WATER.test(m.userData.name || m.name));
  addCampusHedges(model, (x, z, base) => {
    const soil = plantHeight(x, z);
    const surface = surfaceAt(x, z);
    if (surface !== undefined && surface <= (soil ?? base) + .45) return Math.max(soil ?? -Infinity, surface);
    return soil;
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
    /^(?:道路 · |道路改版 · (?:连续沥青车行面|路侧同色沥青)|人行道 · )/.test(mesh.userData.name || mesh.name), .35);
  const plazaPavingAt=createSurfaceHeight(model,mesh=>/^(?:南门校正 · 图书馆南广场|library_square__图书馆广场(?:浅灰石砖|深灰铺装))$/.test(mesh.userData.name||mesh.name),.35);
  // 操场中间的深色草坪条带是种植面（paperLawn → IS_LAWN），硬化遮罩又不认「草坪」，所以会长出 3D 草叶。
  // 桌面端 Pure Nature 和手机端 fallback 草都走 blockedAt，这里一起排除。
  const playgroundInfieldAt = createSurfaceHeight(model, isPlaygroundInfieldMesh);
  // 路面是拼块铺的，接缝处露出下面的底草，单点判定扫不到铺装就长出草来了。
  // 先把铺装三角形的顶点落到 1 米格网上（Uint8 位图，几 MB，查一次 O(1)），
  // 草点只在附近有铺装格时才去查精确高度，缝里的草就这样掐掉，又不给每个候选点加射线查询。
  const paveMaskStart = performance.now();
  const paveMask = (() => {
    const box = new THREE.Box3().setFromObject(model).applyMatrix4(modelInverse);
    const minX = Math.floor(box.min.x) - 2, minZ = Math.floor(box.min.z) - 2;
    const W = Math.ceil(box.max.x - minX) + 4, H = Math.ceil(box.max.z - minZ) + 4;
    const bits = new Uint8Array(W * H);
    const isPaved = name => namedRoad.test(name) ||
      /^(校园道路[ ·]|校园车行路网|校园支路|roads__|.*_(?:earth|concrete)_path__|.*boardwalk__)|步道|土径|人行道|铺装|地砖|硬化|盲道|栈道|停车|球场|塑胶跑道|水泥地/.test(name) ||
      /^(?:南门校正 · 图书馆南广场|library_square__图书馆广场(?:浅灰石砖|深灰铺装))$/.test(name);
    const v = new THREE.Vector3();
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
      const index = mesh.geometry.index;
      const local = new THREE.Matrix4().multiplyMatrices(modelInverse, mesh.matrixWorld);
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
  const isPlantableMesh = mesh => {
    const name = mesh.userData.name || mesh.name;
    if (/^(?:landscape__|学院湖畔连体草坡__)/.test(name) || PLANTABLE_NAME.test(name)) return true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    return mats.some(m => m && (m.defines?.IS_LAWN !== undefined || /草|lawn/i.test(m.name || '')));
  };
  const pavedTopAt = createSurfaceHeight(model, mesh => {
    if (!mesh.visible || mesh.isInstancedMesh) return false;
    const name = mesh.userData.name || mesh.name;
    if (/^(?:terrain|site_base)/.test(name) || PURE_WATER.test(name)) return false;
    if (/屋面|屋盖|围墙|外墙/.test(name) || isHedgePlaceholder(mesh)) return false;
    return !isPlantableMesh(mesh);
  }, .35);
  // 最可靠的一条：草坪面之上只要有东西（沥青、铺装、台阶、屋盖、路缘……），就不许长草。
  // 之前只按名字匹配铺装网格，名字没匹配上的路（改版路面、拼接块）就漏了，缝里照长。
  let coveredBlocked = 0, nearPavedCalls = 0;
  const coveredAt = (x, z, ground) => {
    if ((surfaceAt(x, z) ?? -Infinity) > ground + .03) { coveredBlocked++; return true; }
    return false;
  };
  const blockedAt = (x, z, ground) => (pavedTopAt(x, z) ?? -Infinity) >= ground - .02 || coveredAt(x, z, ground) || playgroundInfieldAt(x, z) !== undefined || (plazaPavingAt(x,z)!==undefined&&plazaLawn(x,z)===undefined) || (hardscapeAt(x, z) ?? -Infinity) >= ground + .004
    || (streetAt(x, z) ?? -Infinity) >= ground - .018
    || nearPavedAt(x, z, ground);
  Object.assign(plantQuery, { hardscape: hardscapeAt, blocked: blockedAt, water: waterAt,
    seamBlocked: () => seamBlocked, coveredBlocked: () => coveredBlocked, nearPavedCalls: () => nearPavedCalls });
  if (new URLSearchParams(location.search).has('debug')) window.__plantQuery = plantQuery;
  const vergeAt = createSurfaceHeight(model, mesh =>
    (mesh.userData.name || mesh.name) === '道路改版 · 内环1米绿化带', .35);
  // 保留广场的树池，沿新道路的树根落在绿化带或人行道外侧。
  const PAVEMENT = /^(?:校园道路[ ·]|校园车行路网|校园支路|roads__|.*_(?:earth|concrete)_path__|.*boardwalk__)|步道|土径|人行道|铺装|地砖|硬化|盲道|栈道|停车|球场|塑胶跑道|水泥地/;
  const pavementAt = createSurfaceHeight(model, mesh => {
    if (!mesh.visible || mesh.isInstancedMesh) return false;
    const name = mesh.userData.name || mesh.name;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const isVegetation = materials.some(mat => mat.defines?.IS_LAWN !== undefined || mat.defines?.PN_MIXED_GROUND !== undefined);
    return !isVegetation && (namedRoad.test(name) || PAVEMENT.test(name)) && !/屋盖|屋面/.test(name);
  }, .35);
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
  const markedTrees=content.placements.filter(point=>point.kind==='tree'&&treeOnLand([point.x,point.z]));
  const staticContent=new THREE.Group();
  staticContent.name='管理端投放';
  staticContent.position.copy(model.position);
  staticContent.scale.copy(model.scale);
  scene.add(staticContent);
  // 投放物的碰撞体和「能坐下的位置」都在这里攒，物理世界建好后再接上
  const obstacles = createObstacleField();
  const seats = [];
  const seatBox = new THREE.Box3(), seatSize = new THREE.Vector3(), seatCenter = new THREE.Vector3();
  function attachPlacement(point,y,onReady) {
    const type=customTypes.get(point.type);
    if (!type||y===undefined) return;
    void makeContentModel(type).then(({root})=>{
      root.name=point.name;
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
        if (point.sit) {
          seats.push({
            id: point.id, name: point.name,
            x: point.x, z: point.z,
            centerX: localX, centerZ: localZ,
            halfX, halfZ,
            floorY: y, height: halfY * 2,
            bearing: point.bearing,
          });
        }
      }
      onReady?.();
      requestRender();
    }).catch(error=>console.warn('投放模型未能加载',point.name,error));
  }
  let purePlants = null, treeRows = [], forestAudibility, meadowLayer;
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
    treeRows = data.trees;
    if (nature) {
      const localPlants = await meadowPlants;
      purePlants = createPureNaturePlants(nature, data, plantHeight, surfaceAt, waterAt, blockedAt, plazaLawn, localPlants ? meadowAt : () => undefined, localPlants);
      if (localPlants) {
        const plantingGround = (surface, x, z) => {
          const y = surface(x,z);
          if (y === undefined || blockedAt(x,z,y) || waterAt(x,z) !== undefined) return;
          return y;
        };
        meadowLayer=createLibraryPlanting(localPlants,meadowBounds,lawnBounds,
          plantingGround.bind(null,(x,z)=>meadowAt(x,z)===undefined?undefined:plantHeight(x,z)),
          plantingGround.bind(null,libraryLawnAt),purePlants.wind);
        addPlants(meadowLayer);
      }
      addPlants(purePlants);
      treeRows = purePlants.campusTrees.trees;
      addPlants(createTrees(purePlants.campusTrees, treeGroundAt));
      console.info('[Pure Nature]', purePlants.stats, '水域', natureSurfaces.waterCount);
    } else {
      treeRows = spaceCampusTrees(treeRows, data.species.indexOf('bush'));
      addPlants(createTrees({ ...data, trees: treeRows }, treeGroundAt));
    }
    if (markedTrees.length) {
      const rows=markedTrees.map(point=>{
        const ground=treeGroundAt(point.x,point.z)??0;
        return [point.x,point.z,ground,5,customTypes.get(point.type)?.size??8,data.species.indexOf(point.species),ground,point.bearing];
      });
      const builtIn=rows.filter((_,i)=>!markedTrees[i].type);
      if(builtIn.length) addPlants(createTrees({species:data.species,trees:builtIn},treeGroundAt));
      for(const point of markedTrees) attachPlacement(point,treeGroundAt(point.x,point.z));
      treeRows=[...treeRows,...rows];
    }
    if (echoMode) forestAudibility = createForestAudibility(purePlants?.woodlandTrees ?? treeRows, data.species.indexOf('bush'));
  } catch (error) {
    console.error('校园树木加载失败', error);
  }
  let fallbackGrass;
  let mobileGrassRequested = false;
  function loadDetailedMobileGrass() {
    // 现在全校草都是 Synty 的同一型，再叠一套纯自然风动草就是两茬草长在同一个点：
    // 手机上那是几万个双面 alpha 卡片，帧率直接从 40 掉到 17，所以有 Synty 草就不再加载。
    if (syntyGrass) return;
    if (!touchMode || !fallbackGrass || currentQuality === 0 || mobileGrassRequested) return;
    mobileGrassRequested = true;
    loadMobileGrass().then(parts => {
      fallbackGrass.setDetail(parts);
      requestRender();
    }).catch(error => console.warn('保留简化草坪', error));
  }
  // 全校园草地统一换成 Synty 的 SM_Env_Grass_01；操场那块由 blockedAt 挡掉，不种
  const syntyGrass = await loadSyntyGrass().catch(error => {
    console.warn('[校园草地] 换成 SM_Env_Grass_01 失败，退回程序草', error);
    return null;
  });
  fallbackGrass=createGrass(plantHeight,surfaceAt,meadowAt,waterAt,{mobile:touchMode,blockedAt,grass:syntyGrass});
  addPlants(fallbackGrass);
  if (syntyGrass) console.info('[校园草地]', syntyGrass.label, '缩放', syntyGrass.scale);

  // 夜景：路灯、亮窗、路面光池。路灯和草坪共用模型表面高度查询。
  let night = null;
  try {
    const { data, error } = await environmentLoading.night;
    if (error) throw error;
    // 灯脚取绿化带或地表，光照仍按周围实际铺装投射。
    const lampGround = (x, z) => {
      const verge = vergeAt(x, z);
      if (verge !== undefined) return verge;
      if (streetAt(x, z) !== undefined) return undefined;
      const ground = plantHeight(x, z);
      const surface = surfaceAt(x, z);
      return ground !== undefined && (surface === undefined || surface - ground > .6) ? ground : surface;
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
    const lampPoints=content.placements.filter(point=>point.kind==='lamp');
    const lampRows=lampPoints.map(point=>{
      const yaw=THREE.MathUtils.degToRad(point.bearing), height=customTypes.get(point.type)?.size??(point.variant==='path'?3.4:6.55);
      return [point.x,point.z,Math.sin(yaw),-Math.cos(yaw),point.id,height];
    });
    night = createNight({...data,lamps:[...baseLamps,...lampRows]}, surfaceAt, { mobile: isMobile, lampGround });
    night.attach(model);
    for(const point of lampPoints) attachPlacement(point,lampGround(point.x,point.z),()=>night.hidePost(point.id));
    scene.add(night.group);
    console.info('[night]', night.stats);
  } catch (error) {
    console.error('夜景加载失败', error);
  }

  // 摆件（管理端「其他投放」）：自定义 GLB 立在最近的地面上；贴字吸附在对应墙面/地面
  for (const point of content.placements) {
    if (point.kind === 'prop') {
      const y = surfaceAt(point.x, point.z) ?? plantHeight(point.x, point.z);
      attachPlacement(point, y);
    } else if (point.kind === 'text') {
      staticContent.add(createTextDecalMesh(point));
    }
  }

  const env = new Environment(renderer, scene, box, { shadowMapSize: 1024, ground: model.position.y, natureMaps: nature?.maps, mobile: isMobile });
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
      const physics = await createCampusPhysics(campus, treeRows, treeGroundAt,
        broken => gameAudio?.iceCrack?.(broken));
      updateLakeIce = attachLakeIce(physics.lakeIce.mesh, campus, physics.lakeIce);
      walk = new Walk(camera, canvas, campus, interaction, physics, requestRender);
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
    ui.worldTime(time.label, season.label, morningMist(time.hours, season.values.declination, morningFog)>.35||weather.values.denseFog>.35 ? "雾" : weather.label, Boolean(current.drill), current.day, current.date);
    if (!calendar.drill && !current.date) {
      if (lastCampusSeason && lastCampusSeason !== current.season && !force) ui.seasonNotice(season.label);
      lastCampusSeason = current.season;
    }
    return changed || advanced || force;
  };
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
  if (isMobile) {
    qualitySelect?.querySelector('option[value="cinematic"]')?.remove();
    qualitySelect?.querySelector('option[value="uhd"]')?.remove();
  }
  let currentQuality;
  let shadowStride = 66;                          // 阴影刷新间隔（ms），自适应降级时放宽到 100
  // v2：档位改成「流畅/均衡/高画质」三档，旧的 v1 值（自动/1080p/720p 等）不再沿用，
  // 否则老玩家会被旧存档锁在旧档位上，看不到新的默认档。
  const qualityKey='campus-render-quality-v2';
  let savedQuality;
  try { savedQuality=localStorage.getItem(qualityKey); } catch {}
  performanceSettings = createPerformance({
    mobile: isMobile, mode: q.get('quality') || savedQuality || undefined,   // 没存过就按设备默认：手机均衡 / 电脑高画质
    apply: (level, resolution, mode) => {
      requestResize();
      // 流畅与均衡同为最低渲染等级，切换时只换分辨率，材质不用动
      if (currentQuality !== level) {
        currentQuality = level;
        env.setQuality(level);
        // 阴影只盖眼前一圈：手机 40/52m、桌面 44/52m。
        // 原来自动值是 120×CAMPUS_DETAIL_RANGE=240m，一张 1024 贴图铺 480m 又糊又贵。
        // 桌面再收到 52m：2048 贴图铺 104m 是 5cm/texel（比以前更清楚），
        // 阴影 pass 的三角形也少一大截；52m 外的影子本来就被雾压没了。

        // 流畅/均衡：不采样环境反射 + 关凹凸贴图，这是手机上每像素最贵的两项
        env.setReflectionsEnabled(level > 0);
        setLowCostMaterials(scene, level === 0);
        for (const layer of plants) layer.setQuality?.(level);
        night?.setQuality(level);
      }
      // 辉光是「锦上添花」，锐化和抗锯齿才是 1080p 内部渲染放大后不糊的关键。
      // 自适应分辨率退到 0.8 以下说明这台机器已经吃紧：先关辉光把帧率抢回来，
      // 而不是继续降分辨率把画面弄糊。
      if (!forcedFx) {
        if (isMobile) postfx.setMode('off');
        else if (mode === 'uhd') postfx.setMode('uhd');
        else if (mode === 'cinematic') postfx.setMode('cinematic');
        else if (resolution <= .8) postfx.setMode('light');
        else postfx.setMode('full');
      }
      // 阴影是「光影真实」的地基：除了「流畅」，其余档位一律有影子。
      // 均衡给 1024（够看清楼影/树影），高画质以上 2048；电影/4K 再把阴影框拉到 72m，
      // 免得下午的长影子在 52m 处被切断。自适应降级时仍然先降阴影精度，再动分辨率。
      const wide = mode === 'cinematic' || mode === 'uhd';
      const cap = isMobile ? 1024 : 2048;               // 手机上阴影贴图不超过 1024，别把帧率吃掉
      const wanted = mode === 'low' ? 0 : Math.min(cap, wide || resolution > .7 ? 2048 : 1024);
      env.setShadowSize(wanted);
      const nextRadius = mode === 'low' ? 0 : (isMobile ? 40 : 44) + (wide ? 28 : 6);
      if (env.shadowRadius !== nextRadius) {
        env.shadowRadius = nextRadius;
        env.shadowFit.dirty = true;
      }
      shadowStride = resolution <= .7 ? 100 : 66;
      qualitySelect.title = `当前画质：${MODE_NAMES[mode] ?? ''}`;
    },
  });
  qualitySelect.value = performanceSettings.mode;
  let qualityPending=false, qualitySequence=0, qualitySource, slowFrames=0, recoveryUntil=0;
  function changeQuality(value,source=qualitySelect) {
    qualitySource?.removeAttribute('aria-busy');
    qualitySource=source;
    qualitySource.setAttribute('aria-busy','true');
    recoveryUntil=0;
    const sequence=++qualitySequence;
    ui.sceneBusy('正在切换画质');
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(sequence!==qualitySequence) return;
      performanceSettings.setMode(value);
      qualitySelect.value=performanceSettings.mode;
      try { localStorage.setItem(qualityKey,performanceSettings.mode); } catch {}
      qualityPending=true;
      loadDetailedMobileGrass();
      requestRender();
    }));
  }
  qualitySelect.addEventListener('change', () => changeQuality(qualitySelect.value));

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
  // 待机节能：静止 1.2 秒起把绘制降到 30 帧；静止超过阈值（默认 60 秒）降到 3 帧并把分辨率压低，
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
  const twin = { scene, camera, renderer, weather, season, time,
    clock:echoMode ? clock : null, audio:gameAudio, interaction, env, particles, plants, insects,prepareArrival,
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
    requestRender, performance: performanceSettings, changeQuality, touchMode, orientationBlocked };
  if (isDebug) window.twin = twin;
  twin.postfx = postfx;

  let game = null;
  ui.stage(4);
  if (echoMode) {
    try {
      const { startEcho, error } = await gameModule;
      if (error) throw error;
      game = await startEcho(twin, { beginStory: false });
      twin.echo = game;
      // 调试用：?debug=1 时把场景挂到 window，方便在控制台/自动化里查位置、碰撞体和座位
      if (new URLSearchParams(location.search).has('debug')) globalThis.__twin = twin;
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
    void campus.streamDeferred((zone, block) => {
      if (isMobile) slimTextures(zone, 1024);
      if (surfaceMaps) applyPureSurfaces(zone, surfaceMaps, { groundOnly: !nature });
      walk?.physics?.addStaticGroup?.(zone);
      console.info('[model] 后台区块已加载', block.name);
      requestRender(3);
    });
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
  // ?stats=1：把实机状态（画布分辨率 / 三角面 / draw call / 材质是否降级 / 自适应比例）
  // 并进右下角那行渲染状态，排查「看着不像 60 帧」时不用另开面板。
  const statsPanel = q.get('stats') === '1' ? (() => {
    const host = document.querySelector('.echo-performance');
    if (!host) return null;
    const node = document.createElement('span');
    node.id = 'echo-stats-extra';
    node.style.cssText = 'opacity:.85;font-size:.92em';
    host.append(node);
    return node;
  })() : null;

  // ---------- 主循环 ----------
  const timer = new THREE.Timer();
  timer.connect(document);       // 页面隐藏时暂停计时，切回来不会一帧跳很远
  let frames = 0, callbacks = 0, fpsWindowStart = performance.now(), nextNatureSample = 0;
  const naturePoint = new THREE.Vector3();   // 复用：算离湖远近用，避免每帧新建
  let firstFrame=true;
  let campusBatches, batchAt=Infinity;
  function advanceBatches(now) {
    if (now < batchAt) return;
    if (!campusBatches) {
      campusBatches = createCampusBatches(model,{mobile:touchMode});
      model.add(campusBatches.group);
    }
    const deadline=performance.now()+3;
    let more;
    do { more=campusBatches.step(); }
    while (more && performance.now()<deadline);
    requestRender(1);
    batchAt=more ? now+34 : Infinity;
    if (!more) { console.info('[batch]',campusBatches.stats); globalThis.__batchStats = campusBatches.stats; }
  }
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
  renderer.setAnimationLoop(() => {
    timer.update();
    if (document.hidden) {
      slowFrames=0;
      frames=callbacks=0;fpsWindowStart=performance.now();
      return;
    }
    if (contextNotice) return;
    callbacks++;                         // 绘制机会：节流掉的帧也算，用来判断「是全速跑不动还是待机限帧」
    // 待机帧率闸门：放在取 delta 之前，被跳过的帧不会吃掉计时，恢复后 dt 不会突变。
    const frameNow = performance.now();
    const idleFor = frameNow - lastMotion;
    const nextDeep = idleFor >= IDLE_DEEP_MS;
    if (nextDeep !== deepIdle) setDeepIdle(nextDeep);
    // 正常游玩锁 60 帧（高刷屏上不白烧电），静止降到 30，久闲降到 3
    const throttleMs = nextDeep ? 1000 / 3 : idleFor >= IDLE_SOFT_MS ? 1000 / 30 : 1000 / 60;
    if (throttleMs && frameNow - lastFrameAt < throttleMs - 3) return;
    lastFrameAt = frameNow;
    const elapsed = timer.getDelta();
    const dt = Math.min(elapsed, deepIdle ? 0.2 : 0.1);

    if (game && !game.paused()) clock.tick(Math.min(elapsed, 0.5));
    const climateMoving = (game && updateWorld(false, dt)) | weather.update(dt) | season.update(dt);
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
    const walking = blocked ? false : (walk?.active ? walk.update(dt) : interaction.update(dt));
    const cameraMoving = walking || lookSettling;
    const now = performance.now();
    const view=game?.viewCamera()??camera;
    if(cameraMoving||view.position.distanceToSquared(lastViewPosition)>1e-6||view.quaternion.angleTo(lastViewRotation)>.001) {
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
    game?.tick(now, orientationBlocked()?0:dt);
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
      // 湖浪声：离岸 6 米内最响，105 米外听不到；飞在空中听感压低
      if (natureSurfaces) {
        naturePoint.set(x, height, z);
        const shore = natureSurfaces.shoreDistance(naturePoint);
        const near = 1 - THREE.MathUtils.smoothstep(shore, 6, 105);
        const aloft = 1 - THREE.MathUtils.smoothstep(height - ground, 8, 46);
        gameAudio.lakeWaves(near * (.35 + .65 * aloft));
      }
    }
    if (playing) mixer.update(dt);

    const animating = climateMoving || cameraMoving || playing || particles.active || insects.active || env.flashing;
    if (animating) requestRender(1);
    if (!document.hidden && natureSurfaces?.update(performance.now() / 1000, camera.position, currentQuality)) requestRender(1);

    if (!document.hidden) {
      const activeView=game?.viewCamera()??camera;
      if (purePlants?.tickWind(now/1000,weather.values.rain,meadowLayer?.near(activeView.position))) requestRender(1);
      if (touchMode&&!game?.paused()&&fallbackGrass?.tickWind(now)) requestRender(1);
      if (flagWind?.(activeView,now,weather.values.rain)) requestRender(1);
    }

    if (dirtyFrames > 0) {
      dirtyFrames--;
      // 改画布尺寸会清空上一帧，必须和下一次绘制放在同一帧。
      if (resizePending) {
        resizePending = false;
        const mode = performanceSettings.mode;
        const fullMobileResolution = touchMode;   // 手机端按档位给分辨率目标：流畅 540 / 均衡 720 / 高画质原生
        // 深度待机（>60 秒没动静）只画极低负载的画面，触屏或按键后立刻回到正常分辨率
        // 4K 画质分辨率必须保持：深度待机也不乘 0.55。其它档仍为省电降待机分辨率。
        const idleScale = deepIdle && mode !== 'uhd' ? .55 : 1;
        // 三档在桌面都按「短边目标」出内部像素（540/720/1080），再交给浏览器放大：
        // 高画质原先跟 dpr 走，1440×900@2x 是 3.5MP、4K 屏能到 8MP，屏幕越大越卡。
        // 待机高清（idle）不再抬高分辨率：站着不动反而变成最卡的时刻。
        resizeRenderer(renderer, performanceSettings.level, performanceSettings.resolution * idleScale, isMobile, fullMobileResolution,
          false, debugSide || MODE_SHORT_SIDE[mode] || 720, isMobile ? mode !== 'high' : true,
          mode === 'uhd' ? UHD_RATIO_CAP : mode === 'cinematic' ? CINEMATIC_RATIO_CAP : DESKTOP_RATIO_CAP,
          mode === 'uhd');
        updateResolutionHud();
      }
      if (env.tick(dt)) requestRender(1);
      if (walk?.active) {
        const near = libraryPreview && walk.flying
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
      const liveCamera = game?.viewCamera() ?? camera;
      env.follow(liveCamera, { walking: Boolean(walk?.active && !walk.cameraMode), flying: Boolean(walk?.flying || walk?.cameraMode), target: interaction.controls.target });
      // 太阳洒射要的是「指向太阳」的方向，光柱只在电影/4K 档真正启用（其余档 shafts=0）
      postfx.sunDir.copy(env.lightDir);
      for (const layer of plants) layer.update?.(liveCamera.position, performance.now());
      night?.update(liveCamera.position, performance.now());
      // 漫游时轨道观察点停在进入前的位置，粒子体积要改以相机为中心
      if (insects.active) insects.update(liveCamera, performance.now());
      if (particles.active) particles.update(dt, liveCamera, interaction.controls.target, Boolean(walk?.active));
      const eye=liveCamera.position;
      const waterLevel=walk?.physics.lakeWater(eye.x,eye.z,eye.y+3*campus.scale,3*campus.scale);
      const underwater=waterLevel!==undefined&&eye.y<waterLevel-.035*campus.scale;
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
      } else postfx.render(scene, liveCamera);
      // 世界内的名字/牌子：用刚渲染这一帧的相机矩阵投影，避免文字比画面落后一帧（会看着偏）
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
        if (!animations.length) batchAt=now+750;
        syncOrientation();
        ui.finishLoading();
        gameAudio?.enterCampus();
        loadDetailedMobileGrass();
        // 加载期的低帧率不作数：这里把自适应分辨率拉回 1.0 重新开始找平衡，
        // 否则开局几秒的掉帧会让「高画质」永远停在 0.88 之类的中间档。
        performanceSettings.resetResolution?.();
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
      if (statsPanel) {
        const c = renderer.domElement;
        const info = renderer.info.render;
        statsPanel.textContent = `${c.width}×${c.height} · ${(info.triangles / 1e6).toFixed(2)}M 面 · call ${info.calls}`
          + ` · 材质${scene.environment ? 'PBR' : '降级'} · res ${performanceSettings.resolution.toFixed(2)}`;
      }
      performanceSettings.sample(fps, callbacks > 0 && frames / callbacks >= .72);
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
