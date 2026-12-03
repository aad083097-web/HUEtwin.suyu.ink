import { localStore } from './preview-storage.js';
// 入口：创建渲染器/相机 → 加载模型 → 搭环境 → 接天气/季节/交互/UI → 按需渲染循环
import * as THREE from 'three';
import './fog.js';                      // 必须最先执行：替换 three 内置的雾着色器（朝日染色），所有材质编译前生效
import { loadCampus, createLibraryFlagWind, nodePath, LIBRARY_MEADOW, LIBRARY_PLAZA_LAWN } from './model.js';
import { applyRoadSurfaces } from './road-surfaces.js';
import { createEnvironmentControls } from './environment-controls.mjs';
import { createCampusBatches } from './campusBatches.js';
import { Environment } from './environment.js';
import { WeatherSystem } from './weather.js';
import { SeasonSystem } from './season.js';
import { composeClimate } from './climate.js';
import { DayTime } from './daytime.js';
import { Particles } from './particles.js';
import { createSeasonInsects } from './season-insects.js';
import { createLibraryPlanting, loadMeadowPlants } from './library-meadow.js';
import { Interaction } from './interaction.js';
import { Walk } from './walk.js';
import { createCampusPhysics } from './campusPhysics.js';
import { attachLakeIce } from './lake-ice-render.js';
import { UI } from './ui.js';
import { createCampusClock } from './campus-clock.mjs';
import { openingAudio, openingError } from './opening.js';
import { installTapFallback } from './echo/tap.js';
import { installWeChatHint } from './echo/wechat.js';
import { createForestAudibility, nearbyGrass, wildlifeLevels } from './forest-audio.js';
import { createTrees } from './trees.js';
import { createGrass } from './grass.js';
import { createPlantGround } from './plantGround.js';
import { createNight, createSurfaceHeight } from './night.js';
import { createCity } from './city.js';
import { applyLibraryPreview } from './libraryPreview.js';
import { loadPureNature, loadMobileGrass } from './pureNatureAssets.js';
import { createPureNaturePlants } from './pureNaturePlants.js';
import { applyPureSurfaces, PURE_WATER, shapeCampusLake } from './pureNatureSurfaces.js';
import { createPerformance, QUALITY_NAMES, resizeRenderer } from './performance.js';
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
let contextNotice;
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  contextNotice = showFatal('3D 画面暂时中断', '浏览器恢复画面后会继续游戏。', true);
});
canvas.addEventListener('webglcontextrestored', () => {
  contextNotice?.remove();
  contextNotice = undefined;
  requestRender();
});
canvas.addEventListener('pointerdown', () => track('first_interact'), { once: true });
resizeRenderer(renderer, isMobile ? 0 : 1, 1, isMobile);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 1, 30000);

// 动态近裁剪面：深度精度主要取决于 near，相机离地越远 near 越大，避免道路和地面交替闪烁（z-fighting）
function updateNear(target) {
  const near = THREE.MathUtils.clamp(Math.min(camera.position.distanceTo(target) * 0.05, (camera.position.y - 2) * 0.5), 0.5, 50);
  if (Math.abs(near - camera.near) > camera.near * 0.02) { camera.near = near; camera.updateProjectionMatrix(); }
}

// ---------- 按需渲染：只有画面会变化时才画 ----------
let dirtyFrames = 2;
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
    const response = await fetch(new URL('./data/'+file+'.json', import.meta.url));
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
  environmentLoading ??= { trees: loadEnvironmentData('trees'), night: loadEnvironmentData('night') };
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
  let campus;
  try {
    if(modelProgress) ui.modelProgress(modelProgress);
    campus = await prepareCampus();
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
  scene.add(model);
  const flagWind=createLibraryFlagWind(model);

  const nature = await natureLoading;
  const natureSurfaces = nature ? applyPureSurfaces(model, nature.maps) : null;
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
  const plazaLawn = createSurfaceHeight(model,mesh =>
    /(?:square__|plaza|广场).*(?:草坪|草地|种植池|绿篱底)/i.test(mesh.userData.name || mesh.name));
  const surfaceAt = createSurfaceHeight(model, (m) =>
    m.visible && !m.isInstancedMesh && !/^(terrain|site_base)/.test(m.name) &&
    !/屋面|屋盖|围墙|外墙/.test(m.userData.name || m.name) && !PURE_WATER.test(m.userData.name || m.name));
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
  const hardscapeAt = createSurfaceHeight(model, mesh => {
    const name = mesh.userData.name || mesh.name;
    if (/^(校园道路[ ·]|校园车行路网|校园支路|roads__|.*_(?:earth|concrete)_path__|.*boardwalk__)|步道|土径|人行道|屋盖|屋面|台阶|桥面/.test(name)) return true;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const isVegetation = materials.some(mat => mat.defines?.IS_LAWN !== undefined || mat.defines?.PN_MIXED_GROUND !== undefined);
    return !isVegetation && /铺装|地砖|硬化|盲道|栈道|停车|球场|塑胶跑道|水泥地/.test(name);
  }, .35);
  // 广场草坪是直接铺在铺装基层上的（草坪面比石材低几厘米），旧判定 ground-.12 会把整块草坪判成“铺装”，
  // 于是北广场、图书馆广场这些地方看着是草地却一根草都不长。现在只有铺装高过种植面才算被盖住：
  // 铺装只要高过草坪面（4 毫米以上）就算压住了草，铺装压在草坪下面（广场草坪的常见做法）则照常长草。
  const blockedAt = (x, z, ground) => (hardscapeAt(x, z) ?? -Infinity) >= ground + .004;
  Object.assign(plantQuery, { hardscape: hardscapeAt, blocked: blockedAt, water: waterAt });
  // 行道树是长在铺装上的：车行道、人行道、步道本身就是地面，不能算“地被铺装盖住”。
  // 旧逻辑用 blockedAt 判树，凡是站在 25 厘米高人行道上的树全被剔掉，悬铃木（沿路树种）几乎整排消失。
  const PAVEMENT = /^(?:校园道路[ ·]|校园车行路网|校园支路|roads__|.*_(?:earth|concrete)_path__|.*boardwalk__)|步道|土径|人行道|铺装|地砖|硬化|盲道|栈道|停车|球场|塑胶跑道|水泥地/;
  const pavementAt = createSurfaceHeight(model, mesh => {
    if (!mesh.visible || mesh.isInstancedMesh) return false;
    const name = mesh.userData.name || mesh.name;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const isVegetation = materials.some(mat => mat.defines?.IS_LAWN !== undefined || mat.defines?.PN_MIXED_GROUND !== undefined);
    return !isVegetation && PAVEMENT.test(name) && !/屋盖|屋面/.test(name);
  }, .35);
  // 树的落点：站在人行道上就抬到铺装面（最多抬 60 厘米），否则贴着草地
  const treeGroundAt = (x, z) => {
    const ground = plantHeight(x, z);
    if (ground === undefined) return undefined;
    const paved = pavementAt(x, z);
    return paved === undefined ? ground : Math.max(ground, Math.min(paved, ground + .6));
  };
  Object.assign(plantQuery, { pavement: pavementAt, treeGround: treeGroundAt });
  function treeOnLand([x,z]) {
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
  let purePlants = null, treeRows = [], forestAudibility, meadowLayer;
  try {
    const { data, error } = await environmentLoading.trees;
    if (error) throw error;
    data.trees = data.trees.filter(treeOnLand);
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
    } else addPlants(createTrees(data, treeGroundAt));
    if (echoMode) forestAudibility = createForestAudibility(purePlants?.woodlandTrees ?? treeRows, data.species.indexOf('bush'));
  } catch (error) {
    console.error('校园树木加载失败', error);
  }
  let fallbackGrass;
  if (!purePlants) {
    fallbackGrass=createGrass(plantHeight,surfaceAt,meadowAt,waterAt,{mobile:touchMode,blockedAt});
    addPlants(fallbackGrass);
  }

  // 夜景：路灯、亮窗、路面光池。路灯和草坪共用模型表面高度查询。
  let night = null;
  try {
    const { data, error } = await environmentLoading.night;
    if (error) throw error;
    night = createNight(data, surfaceAt, { mobile: isMobile });
    night.attach(model);
    scene.add(night.group);
    console.info('[night]', night.stats);
  } catch (error) {
    console.error('夜景加载失败', error);
  }

  const env = new Environment(renderer, scene, box, { shadowMapSize: 1024, ground: model.position.y, natureMaps: nature?.maps, mobile: isMobile });
  const outskirts = createCity({ mobile: isMobile });       // 校外远景：西边市区、南边村子
  scene.add(outskirts);
  console.info('[outskirts]', outskirts.userData.stats);
  const time = new DayTime();
  const weather = new WeatherSystem();
  const season = new SeasonSystem();
  const particles = new Particles(scene);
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
      const physics = await createCampusPhysics(campus, treeRows, plantHeight,
        broken => gameAudio?.iceCrack?.(broken));
      updateLakeIce = attachLakeIce(physics.lakeIce.mesh, campus, physics.lakeIce);
      walk = new Walk(camera, canvas, campus, interaction, physics, requestRender);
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

  const environmentControls = echoMode ? createEnvironmentControls() : null;
  let lastCampusSeason, snowBase = 1;
  const updateWorld = (force = false, dt = 0) => {
    if (!echoMode) return false;
    const calendar = clock.sample();
    const current = environmentControls?.update(calendar, dt) ?? calendar;
    const targetSnowBase = !calendar.drill && environmentControls?.weather ? 0 : 1;
    const nextSnowBase = force || Math.abs(snowBase - targetSnowBase) < .001
      ? targetSnowBase : THREE.MathUtils.damp(snowBase, targetSnowBase, 1.05, dt);
    const snowMoving = nextSnowBase !== snowBase;
    snowBase = nextSnowBase;
    const changed = season.key !== current.season || weather.key !== current.weather;
    season.set(current.season);
    weather.set(current.weather);
    const hours = current.hours;
    const advanced = time.hours !== hours;
    if (advanced || force) time.set(hours);
    if (force) { weather.blend.jump(); season.blend.jump(); }
    ui.worldTime(time.label, season.label, weather.label, Boolean(current.drill), current.day);
    if (!calendar.drill) {
      if (lastCampusSeason && lastCampusSeason !== current.season && !force) ui.seasonNotice(season.label);
      lastCampusSeason = current.season;
    }
    return changed || advanced || force || snowMoving;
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

  const batches = touchMode || animations.length ? null : createCampusBatches(model);
  if (batches) {
    model.add(batches.group);
    console.info('[batch]', batches.stats);
  }
  const qualitySelect = document.getElementById('quality-mode');
  let currentQuality;
  const qualityKey='campus-render-quality-v1';
  let savedQuality;
  try { savedQuality=localStorage.getItem(qualityKey); } catch {}
  performanceSettings = createPerformance({
    mobile: isMobile, mode: q.get('quality') || savedQuality || (lowEnd ? 'low' : undefined),
    apply: (level, resolution) => {
      requestResize();
      if (currentQuality !== level) {
        currentQuality = level;
        env.setQuality(level);
        for (const layer of plants) layer.setQuality?.(level);
        night?.setQuality(level);
        qualitySelect.title = `当前画质：${QUALITY_NAMES[level]}`;
      }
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
  let currentClimate;
  const applyClimate = (dt = 0) => {
    const seasonal = snowBase === 1 ? season.values : {
      ...season.values, groundSnow: season.values.groundSnow * snowBase,
      snowFall: season.values.snowFall * snowBase,
    };
    const p = composeClimate(seasonal, weather.values, time.hours);
    currentClimate = p;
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
  const gameModule = echoMode ? import('./echo/game.js').catch(error=>({error})) : null;
  // 只预编译初始场景，避免白天页面先编译一套夜间灯光材质。
  // 显存不够时 compileAsync 会抛错，这时不该卡在「编译着色器」上，直接让首帧自己慢慢编译。
  try {
    if (touchMode) await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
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
  const twin = { scene, camera, renderer, weather, season, time, clock:echoMode ? clock : null, audio:gameAudio, interaction, env, particles, plants, insects,prepareArrival,
    night, walk, plant: plantQuery, nature: purePlants ? { plants: purePlants, surfaces: natureSurfaces } : null,
    environmentControls, applyClimate, updateWorld, requestRender, performance: performanceSettings, changeQuality, touchMode, orientationBlocked };
  if (isDebug) window.twin = twin;

  let game = null;
  ui.stage(4);
  if (echoMode) {
    try {
      const { startEcho, error } = await gameModule;
      if (error) throw error;
      game = await startEcho(twin);
      twin.echo = game;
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

  // ---------- 主循环 ----------
  const timer = new THREE.Timer();
  timer.connect(document);       // 页面隐藏时暂停计时，切回来不会一帧跳很远
  let frames = 0, callbacks = 0, fpsTime = 0, nextNatureSample = 0;
  let firstFrame=true;
  renderer.setAnimationLoop(() => {
    timer.update();
    if (contextNotice) return;
    const elapsed = timer.getDelta();
    const dt = Math.min(elapsed, 0.1);

    if (game && !game.paused()) clock.tick(Math.min(elapsed, 0.5));
    const climateMoving = (game && updateWorld(false, dt)) | weather.update(dt) | season.update(dt);
    if (climateMoving) applyClimate(dt);
    walk?.physics.lakeIce.setWinter(season.key === 'winter');
    if (!document.hidden && updateLakeIce?.(scene)) requestRender(1);
    const cameraMoving = !orientationBlocked() && (walk?.active ? walk.update(dt) : interaction.update(dt));
    const now = performance.now();
    game?.tick(now, orientationBlocked()?0:dt);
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
        resizeRenderer(renderer, performanceSettings.level, performanceSettings.resolution, isMobile);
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
      const liveCamera = game?.viewCamera() ?? camera;
      env.follow(liveCamera, { walking: Boolean(walk?.active && !walk.cameraMode), flying: Boolean(walk?.flying || walk?.cameraMode), target: interaction.controls.target });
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
        try {renderer.render(scene,liveCamera);}
        finally {
          scene.fog=fog;
          scene.background=background;
          env.sky.visible=sky;
        }
      } else renderer.render(scene, liveCamera);
      if(arrivalFrame&&!--arrivalFrame.remaining) {
        const {resolve}=arrivalFrame;
        arrivalFrame=undefined;
        resolve();
      }
      if(firstFrame) {
        firstFrame=false;
        openingFinished=true;
        syncOrientation();
        ui.finishLoading();
        gameAudio?.enterCampus();
        if (touchMode) {
          if (fallbackGrass) loadMobileGrass().then(parts=>{
            fallbackGrass.setDetail(parts);
            requestRender();
          }).catch(error=>console.warn('保留简化草坪',error));
        }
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
    if (document.hidden) { slowFrames=0;frames = callbacks = fpsTime = 0; return; }
    callbacks++;
    fpsTime += elapsed;
    if (fpsTime >= 1) {
      const fps = frames / fpsTime;
      ui.fps(frames > 1 ? Math.round(fps) : null);
      performanceSettings.sample(fps, callbacks > 0 && frames / callbacks >= .72);
      frames = callbacks = fpsTime = 0;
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

// ---------- 入口：先落地，再加载 ----------
const deepLink = ['board', 'trail', 'place', 'pose', 'pick', 'view', 'echo'].some(key => q.has(key));
const landing = document.getElementById('landing');
const play = document.getElementById('landing-play');
const browse = document.getElementById('landing-browse');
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
  } else if(!started&&!deepLink) ui.hideLoading();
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
function begin(mode, gesture = false) {
  if (started) return;
  if(mode==='play') {
    gameAudio=openingAudio();
    if(gesture&&!gameAudio.muted) gameAudio.unlock();
  }
  if (orientationBlocked()) {pendingMode=mode;syncOrientation();return;}
  started = true;
  echoMode = mode === 'play';
  track('enter', echoMode ? 'play' : 'browse');
  landing.hidden = true;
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
if (!deepLink) {
  landing.hidden = false;
  track('landing_view');
  trackVisit();
  play.addEventListener('click', () => {
    const url = new URL(location.href);
    url.searchParams.set('echo', '1');
    history.replaceState(null, '', url);
    begin('play', true);
  });
  browse.addEventListener('click', () => {
    history.replaceState(null, '', '?view=overview');
    begin('browse');
  });
  try {
    if (JSON.parse(localStore.getItem('campus-echo-story-v1') || '{}')?.started) {
      play.firstChild.textContent = '继续游戏 ';
    }
  } catch { /* unreadable storage is treated as a new visit */ }
} else {
  begin(q.get('echo') === '1' || (!q.has('echo') && (q.has('board') || q.has('trail'))) ? 'play' : 'browse');
}
