// 入口：创建渲染器/相机 → 加载模型 → 搭环境 → 接天气/季节/交互/UI → 按需渲染循环
import * as THREE from 'three';
import './fog.js';                      // 必须最先执行：替换 three 内置的雾着色器（朝日染色），所有材质编译前生效
import { loadCampus, nodePath, LIBRARY_MEADOW } from './model.js';
import { createCampusBatches } from './campusBatches.js';
import { Environment } from './environment.js';
import { WeatherSystem } from './weather.js';
import { SeasonSystem } from './season.js';
import { composeClimate } from './climate.js';
import { DayTime } from './daytime.js';
import { Particles } from './particles.js';
import { Interaction } from './interaction.js';
import { Walk } from './walk.js';
import { createCampusPhysics } from './campusPhysics.js';
import { UI } from './ui.js';
import { createCampusClock } from './campus-clock.mjs';
import { createGameAudio } from './echo/audio.js';
import { createTrees } from './trees.js';
import { createGrass } from './grass.js';
import { createPlantGround } from './plantGround.js';
import { createNight, createSurfaceHeight } from './night.js';
import { createCity } from './city.js';
import { applyLibraryPreview } from './libraryPreview.js';
import { loadPureNature } from './pureNatureAssets.js';
import { createPureNaturePlants } from './pureNaturePlants.js';
import { applyPureSurfaces, PURE_WATER } from './pureNatureSurfaces.js';
import { createPerformance, QUALITY_NAMES, resizeRenderer } from './performance.js';
import { track, trackVisit } from './analytics.js';

const mobileOnly = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ||
  matchMedia('(any-pointer: coarse) and (any-hover: none)').matches;
const isMobile = mobileOnly || Math.min(innerWidth, innerHeight) < 600;
const ui = new UI();
const q = new URLSearchParams(location.search);
const isDebug = q.get('debug') === '1';
const connection = navigator.connection || {};
const saveData = connection.saveData === true || ['slow-2g', '2g', '3g'].includes(connection.effectiveType || '');
const lowEnd = !isDebug && (saveData || (isMobile && (navigator.deviceMemory || 4) <= 2));
const libraryPreview = q.get('view') === 'library-preview' && q.get('library') !== 'original';
let echoMode = false;
let gameAudio;

// ---------- 打不开 3D 时的兜底：给一张图和一条出路，不要停在 0% ----------
function showFatal(title, detail, temporary = false) {
  if (document.querySelector('.fatal')) return;
  if (!temporary) {
    document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    if (document.pointerLockElement) document.exitPointerLock();
    const loading = document.getElementById('loading');
    if (loading) loading.hidden = true;
    document.getElementById('landing')?.remove();
  }
  document.body.insertAdjacentHTML('beforeend', `
    <div class="fatal" role="alert">
      <img src="./assets/cover.webp" alt="校园俯瞰" />
      <div class="fatal-body">
        <h2></h2><p></p>
        <p class="fatal-actions">
          <button type="button" onclick="location.reload()">重新加载</button>
          <a href="./assets/campus-map.webp">看校园平面图</a>
        </p>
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
  renderer = new THREE.WebGLRenderer({ canvas, antialias: libraryPreview && !isMobile && q.get('quality') === 'high', powerPreference: 'high-performance' });
} catch (error) {
  console.error('[webgl] 初始化失败', error);
  showFatal('这台设备暂时打不开 3D 校园', '浏览器没有可用的 WebGL。可以更新浏览器、关掉省电模式后重试，或者先看平面图和照片。');
  throw error;
}
let contextNotice;
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  contextNotice = showFatal('3D 画面暂时中断', '浏览器恢复画面后会继续游戏。若长时间停在这里，可以重新加载。', true);
});
canvas.addEventListener('webglcontextrestored', () => {
  contextNotice?.remove();
  contextNotice = undefined;
  requestRender();
});
canvas.addEventListener('pointerdown', () => track('first_interact'), { once: true });
resizeRenderer(renderer, isMobile ? 0 : 1);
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

async function start() {
  const skipNature = lowEnd || q.get('nature') === 'original';
  const slowTimer = setTimeout(() => {
    document.getElementById('loading')?.classList.add('is-slow');
    const note = document.getElementById('loading-note');
    if (note) note.textContent = '网速一般的话可以先把这一屏放着。加载完一次，下次会快很多。';
  }, 7000);
  const natureLoading = skipNature ? null : loadPureNature().catch(error => {
    console.error('Pure Nature 资源加载失败，已切回原版环境', error);
    return null;
  });
  let campus;
  try {
    campus = await loadCampus((p, meta) => ui.progress(p * 0.9,
      meta ? `校园模型 ${(meta.loaded / 1048576).toFixed(1)} / ${(meta.total / 1048576).toFixed(1)} MB` : '校园模型'));
  } catch (err) {
    console.error(err);
    clearTimeout(slowTimer);
    showFatal('校园模型没下下来', '多半是网络中断或者被浏览器拦了。检查一下网络，点「重新加载」再来一次。');
    return;
  }
  ui.stage('正在编译场景，第一次会慢几秒');
  ui.progress(0.95, '95%');
  const { model, animations, box, pick, stats } = campus;
  console.info('[model] 修复统计', stats);
  if (libraryPreview) applyLibraryPreview(model);
  scene.add(model);

  const nature = await natureLoading;
  const natureSurfaces = nature ? applyPureSurfaces(model, nature.maps) : null;
  const plantHeight = createPlantGround(model);
  const plants = [];
  const surfaceAt = createSurfaceHeight(model, (m) =>
    !m.isInstancedMesh && !/^(terrain|site_base)/.test(m.name) &&
    !/屋面|屋盖|围墙|外墙/.test(m.userData.name || m.name) && !PURE_WATER.test(m.userData.name || m.name));
  // 调试用：直接查某点的草坪高度 / 最高非地形面 / 铺装高度，排查“这块地为什么不长草”
  const plantQuery = { height: plantHeight, surface: surfaceAt };
  const addPlants = layer => {
    layer.attach(model);
    scene.add(layer.group);
    plants.push(layer);
  };
  let purePlants = null, treeRows = [];
  try {
    const response = await fetch(new URL('./data/trees.json', import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    treeRows = data.trees;
    if (nature) {
      const waterAt = natureSurfaces.waterAt;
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
      purePlants = createPureNaturePlants(nature, data, plantHeight, surfaceAt, waterAt, blockedAt);
      addPlants(purePlants);
      treeRows = purePlants.campusTrees.trees;
      addPlants(createTrees(purePlants.campusTrees, plantHeight));
      console.info('[Pure Nature]', purePlants.stats, '水域', natureSurfaces.waterCount);
    } else addPlants(createTrees(data, plantHeight));
  } catch (error) {
    console.error('校园树木加载失败', error);
  }
  if (!purePlants) {
    const meadowAt = createSurfaceHeight(model, mesh => (mesh.userData.name || mesh.name) === LIBRARY_MEADOW);
    const lakeWaterAt = createSurfaceHeight(model, mesh => (mesh.userData.name || mesh.name) === 'lake__校园湖水');
    addPlants(createGrass(plantHeight, surfaceAt, meadowAt, lakeWaterAt));
  }

  // 夜景：路灯、亮窗、路面光池。路灯和草坪共用模型表面高度查询。
  let night = null;
  try {
    const response = await fetch(new URL('./data/night.json', import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    night = createNight(await response.json(), surfaceAt, { mobile: isMobile });
    night.attach(model);
    scene.add(night.group);
    console.info('[night]', night.stats);
  } catch (error) {
    console.error('夜景加载失败', error);
  }

  const env = new Environment(renderer, scene, box, { shadowMapSize: 1024, ground: model.position.y, natureMaps: nature?.maps });
  const outskirts = createCity({ mobile: isMobile });       // 校外远景：西边市区、南边村子
  scene.add(outskirts);
  console.info('[outskirts]', outskirts.userData.stats);
  const time = new DayTime();
  const weather = new WeatherSystem();
  const season = new SeasonSystem();
  const particles = new Particles(scene);

  // 动画片段：默认不自动播放
  const mixer = new THREE.AnimationMixer(model);
  const playing = animations.length > 0;
  for (const clip of animations) mixer.clipAction(clip).play();

  const interaction = new Interaction(camera, canvas, box, pick, {
    onChange: () => requestRender(),
    onSelect: (item, hit) => { ui.showInfo(item, item ? nodePath(hit, model) : ''); requestRender(); },
  });
  scene.add(interaction.highlight);
  let walk = null;
  if (echoMode) {
    try {
      const physics = await createCampusPhysics(campus, treeRows, plantHeight);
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

  let storage;
  try { storage = window.localStorage; } catch { /* maintain the clock in memory */ }
  const clock = echoMode ? createCampusClock({ storage }) : null;
  const updateWorld = (force = false) => {
    if (!clock) return false;
    const current = clock.sample();
    const changed = season.key !== current.season || weather.key !== current.weather;
    season.set(current.season);
    weather.set(current.weather);
    const hours = Math.floor(current.hours * 240 + 1e-6) / 240;
    const advanced = time.hours !== hours;
    if (advanced || force) time.set(hours);
    if (force) { weather.blend.jump(); season.blend.jump(); }
    ui.worldTime(current, time.label, weather.label);
    return changed || advanced || force;
  };
  updateWorld(true);
  if (!echoMode && !mobileOnly && isDebug) {
    if (q.get('season')) { season.set(q.get('season')); season.blend.jump(); }
    if (q.get('weather')) { weather.set(q.get('weather')); weather.blend.jump(); }
    if (q.has('time')) {
      const [h, m = 0] = q.get('time').split(':').map(Number);
      if (Number.isFinite(h)) time.set(h + m / 60);
    }
  }

  const batches = animations.length ? null : createCampusBatches(model);
  if (batches) {
    model.add(batches.group);
    console.info('[batch]', batches.stats);
  }
  const qualitySelect = document.getElementById('quality-mode');
  let currentQuality;
  performanceSettings = createPerformance({
    mobile: isMobile, mode: q.get('quality') || (lowEnd ? 'low' : undefined),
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
  qualitySelect.addEventListener('change', () => performanceSettings.setMode(qualitySelect.value));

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
  const applyClimate = () => {
    const p = composeClimate(season.values, weather.values, time.hours);
    env.apply(p, echoMode);
    particles.setIntensity(p);
    night?.setWeight(p.night);
    for (const layer of plants) {
      if (layer.setSeason?.(season.key)) env.sun.shadow.needsUpdate = true;
    }
  };
  applyClimate();

  for (const layer of plants) layer.update?.(camera.position, performance.now());

  // 只预编译初始场景，避免白天页面先编译一套夜间灯光材质。
  // 显存不够时 compileAsync 会抛错，这时不该卡在「编译着色器」上，直接让首帧自己慢慢编译。
  try {
    await renderer.compileAsync(scene, camera);
  } catch (error) {
    console.warn('[shader] 预编译失败，改为首帧即时编译', error);
  }
  clearTimeout(slowTimer);
  ui.hideLoading();
  track('model_ready');
  const aliases = { library: '01_library', stadium: 'sports_center' };
  const viewKey = q.get('view') === 'library-preview' ? '01_library' :
    q.get('view') || (aliases[q.get('place')] || q.get('place'));
  const startView = views.find(v => v.key === viewKey);
  if (!echoMode && startView) interaction.goPreset(startView);
  if (!echoMode && q.get('pick')) interaction.select(q.get('pick'), pick.byId.get(q.get('pick'))?.root);
  const twin = { scene, camera, renderer, weather, season, time, clock, audio:gameAudio, interaction, env, particles, plants,
    night, walk, plant: plantQuery, nature: purePlants ? { plants: purePlants, surfaces: natureSurfaces } : null,
    applyClimate, updateWorld, requestRender, performance: performanceSettings };
  if (isDebug) window.twin = twin;

  let game = null;
  if (echoMode) {
    try {
      const { startEcho } = await import('./echo/game.js');
      game = startEcho(twin);
      twin.echo = game;
      updateWorld();
      window.addEventListener('pagehide', clock.save);
      document.addEventListener('visibilitychange', () => { if (document.hidden) clock.save(); });
    } catch (error) {
      console.error('[校园回声]', error);
      showFatal('校园剧情加载失败', '刷新后再试，或从开场进入校园模型。');
    }
  } else {
    document.getElementById('gallery').hidden = false;
  }

  // ---------- 主循环 ----------
  const timer = new THREE.Timer();
  timer.connect(document);       // 页面隐藏时暂停计时，切回来不会一帧跳很远
  let frames = 0, callbacks = 0, fpsTime = 0;
  renderer.setAnimationLoop(() => {
    timer.update();
    if (contextNotice) return;
    const elapsed = timer.getDelta();
    const dt = Math.min(elapsed, 0.1);

    if (game && !game.paused()) clock.tick(Math.min(elapsed, 0.5));
    const climateMoving = (game && updateWorld()) | weather.update(dt) | season.update(dt);
    if (climateMoving) applyClimate();
    const cameraMoving = walk?.active ? walk.update(dt) : interaction.update(dt);
    game?.tick(performance.now(), dt);
    if (playing) mixer.update(dt);

    const animating = climateMoving || cameraMoving || playing || particles.active || env.flashing;
    if (animating) requestRender(1);
    if (!document.hidden && natureSurfaces?.update(performance.now() / 1000, camera.position, currentQuality)) requestRender(1);

    if(!document.hidden&&purePlants?.tickWind(performance.now()/1000,weather.values.rain)) requestRender(1);

    if (dirtyFrames > 0) {
      dirtyFrames--;
      // 改画布尺寸会清空上一帧，必须和下一次绘制放在同一帧。
      if (resizePending) {
        resizePending = false;
        resizeRenderer(renderer, performanceSettings.level, performanceSettings.resolution);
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
      if (particles.active) particles.update(dt, liveCamera, interaction.controls.target, Boolean(walk?.active));
      renderer.render(scene, liveCamera);
      frames++;
    }

    if (document.hidden) { frames = callbacks = fpsTime = 0; return; }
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
let started = false;
function begin(mode, gesture = false) {
  if (started) return;
  started = true;
  echoMode = !mobileOnly && mode === 'play';
  if(echoMode) {
    gameAudio = createGameAudio();
    if(gesture) gameAudio.unlock();
  }
  track('enter', echoMode ? 'play' : 'browse');
  landing.hidden = true;
  document.getElementById('loading').hidden = false;
  if (lowEnd) document.getElementById('loading-note').textContent = '正在以流畅画质载入校园。';
  start().catch(error => {
    console.error('[start]', error);
    showFatal('校园没能加载起来', '网络中断或浏览器限制。刷新重试，或先看校园平面图。');
  });
}
if (mobileOnly) {
  play.hidden = true;
  document.getElementById('gallery-play').hidden = true;
  document.getElementById('mobile-entry-note').hidden = false;
  document.getElementById('gallery-mobile-note').hidden = false;
  document.getElementById('gallery-gesture').textContent = '单指旋转 · 双指缩放 · 点按建筑';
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
    if (JSON.parse(localStorage.getItem('campus-echo-story-v1') || '{}')?.started) {
      play.firstChild.textContent = '继续游戏 ';
    }
  } catch { /* unreadable storage is treated as a new visit */ }
} else {
  begin(q.get('echo') === '1' || (!q.has('echo') && (q.has('board') || q.has('trail'))) ? 'play' : 'browse');
}
