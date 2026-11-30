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
import { bindExplore } from './explore.js';
import { UI, bindMobileControls } from './ui.js';
import { createTrees } from './trees.js';
import { createGrass } from './grass.js';
import { createPlantGround } from './plantGround.js';
import { createNight, createSurfaceHeight } from './night.js';
import { createCity } from './city.js';
import { WEATHERS } from './data/presets.js';
import { applyLibraryPreview, LIBRARY_PREVIEW_POSE } from './libraryPreview.js';
import { loadPureNature } from './pureNatureAssets.js';
import { createPureNaturePlants } from './pureNaturePlants.js';
import { applyPureSurfaces, PURE_WATER } from './pureNatureSurfaces.js';
import { createPerformance, QUALITY_NAMES, resizeRenderer } from './performance.js';

const isMobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const ui = new UI();
const q = new URLSearchParams(location.search);
const libraryView = q.get('view') === 'library-preview' ||
  (!q.has('view') && !q.has('board') && !q.has('trail') && !q.has('pose'));
const libraryPreview = libraryView && q.get('library') !== 'original';

// ---------- 渲染器与相机 ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: libraryPreview && !isMobile && q.get('quality') === 'high', powerPreference: 'high-performance' });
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

async function start() {
  const natureLoading = q.get('nature') === 'original' ? null : loadPureNature().catch(error => {
    console.error('Pure Nature 资源加载失败，已切回原版环境', error);
    return null;
  });
  let campus;
  try {
    campus = await loadCampus((p) => ui.progress(p * 0.9, `下载模型 ${Math.round(p * 100)}%`));
  } catch (err) {
    console.error(err);
    ui.error('模型加载失败：请用本地静态服务打开（见 README），不要直接双击 index.html');
    return;
  }
  ui.progress(0.95, '编译着色器…');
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
      const blockedAt = (x, z, ground) => (hardscapeAt(x, z) ?? -Infinity) >= ground - .12;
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
  const actions = animations.map((clip) => mixer.clipAction(clip));
  let playing = false;

  const interaction = new Interaction(camera, canvas, box, pick, {
    onChange: () => requestRender(),
    onSelect: (item, hit) => { ui.showInfo(item, item ? nodePath(hit, model) : ''); requestRender(); },
  });
  scene.add(interaction.highlight);
  let physics;
  try {
    physics = await createCampusPhysics(campus, treeRows, plantHeight);
    console.info('[physics]', physics.stats);
  } catch (error) {
    console.error('校园碰撞加载失败', error);
    ui.error('校园碰撞加载失败，请刷新后再试');
    return;
  }
  const walk = new Walk(camera, canvas, campus, interaction, physics, requestRender);
  const explore = await bindExplore({ walk, requestRender });
  bindMobileControls(walk, explore);

  const views = interaction.presets();
  const overview = views[0];
  camera.position.set(...overview.pos);
  interaction.controls.target.set(...overview.target);
  interaction.controls.update();

  // URL 参数：?weather=rainy&season=autumn&view=01_library，可直接打开指定场景（也方便分享与测试）
  if (libraryView) {
    season.set('autumn'); season.blend.jump();
    weather.set('clouds'); weather.blend.jump();
    time.set(8.25);
  }
  if (q.get('season')) { season.set(q.get('season')); season.blend.jump(); }
  if (q.get('weather')) { weather.set(q.get('weather')); weather.blend.jump(); }
  if (q.get('time') != null) {      // ?time=18.5 或 ?time=18:30
    const [h, m = 0] = q.get('time').split(':').map(Number);
    if (Number.isFinite(h)) time.set(h + m / 60);
  }

  const batches = animations.length ? null : createCampusBatches(model);
  if (batches) {
    model.add(batches.group);
    console.info('[batch]', batches.stats);
  }
  const qualitySelect = document.getElementById('quality-mode');
  let currentQuality;
  performanceSettings = createPerformance({
    mobile: isMobile, mode: q.get('quality'),
    apply: (level, resolution) => {
      resizeRenderer(renderer, level, resolution);
      if (currentQuality !== level) {
        currentQuality = level;
        env.setQuality(level);
        for (const layer of plants) layer.setQuality?.(level);
        night?.setQuality(level);
        qualitySelect.title = `当前画质：${QUALITY_NAMES[level]}`;
      }
      requestRender();
    },
  });
  qualitySelect.value = performanceSettings.mode;
  qualitySelect.addEventListener('change', () => performanceSettings.setMode(qualitySelect.value));

  ui.bind({
    weather, season, time, views,
    animation: { clips: animations },
    onWeather: (k) => {
      weather.set(k);
      const hour = WEATHERS[k]?.forceHour;          // 火烧云 / 蓝调只在日落前后好看，选中直接跳过去
      if (hour != null) { time.set(hour, true); ui.clock(); }
      requestRender();
    },
    onSeason: (k) => { season.set(k); requestRender(); },
    onTime: () => { applyClimate(); requestRender(); },
    onView: (v) => { interaction.goPreset(v); requestRender(); },
    onAnim: () => {
      playing = !playing;
      actions.forEach((a) => { a.paused = !playing; if (playing && !a.isRunning()) a.play(); });
      return playing;
    },
    onFocus: (id, fly) => {
      if (!id) return interaction.select(null);
      if (fly) interaction.focus(id);
      requestRender();
    },
  });

  ui.status();
  // 首帧应用初始参数
  const applyClimate = () => {
    const p = composeClimate(season.values, weather.values, time.hours);
    env.apply(p);
    particles.setIntensity(p);
    night?.setWeight(p.night);
    for (const layer of plants) {
      if (layer.setSeason?.(season.key)) env.sun.shadow.needsUpdate = true;
    }
  };
  applyClimate();

  for (const layer of plants) layer.update?.(camera.position, performance.now());

  // 只预编译初始场景，避免白天页面先编译一套夜间灯光材质。
  await renderer.compileAsync(scene, camera);
  ui.hideLoading();
  const startView = views.find((v) => v.key === q.get('view'));
  if (startView) interaction.goPreset(startView);
  if (q.get('pick')) interaction.select(q.get('pick'), pick.byId.get(q.get('pick'))?.root);
  // ?pose=x,z,高度,朝向,俯仰：直接站到校园里的指定位置（米，朝向正北 0 顺时针）。高度大于 3 米就是飞行状态
  if (q.get('pose')) {
    const [x, z, height, bearing, pitch] = q.get('pose').split(',').map(Number);
    if ([x, z].every(Number.isFinite)) { walk.start(); walk.setPose({ x, z, height, bearing, pitch }); }
  }

  // 开发调试用：控制台里可以直接访问
  window.twin = { scene, camera, renderer, weather, season, time, interaction, env, particles, plants, night, walk, explore, nature: purePlants ? { plants: purePlants, surfaces: natureSurfaces } : null, applyClimate, requestRender, performance: performanceSettings };

  let game = null;
  {
    try {
      const { startEcho } = await import('./echo/game.js');
      game = startEcho(window.twin, ui, libraryView ? LIBRARY_PREVIEW_POSE : null);
      window.twin.echo = game;
    } catch (error) {
      console.error('[校园回声]', error);
      document.body.classList.remove('echo-play');
    }
  }

  if (libraryView && !game) {
    walk.start({ lock: false });
    walk.setPose(LIBRARY_PREVIEW_POSE);
  }

  // ---------- 主循环 ----------
  const timer = new THREE.Timer();
  timer.connect(document);       // 页面隐藏时暂停计时，切回来不会一帧跳很远
  let frames = 0, callbacks = 0, fpsTime = 0;
  renderer.setAnimationLoop(() => {
    timer.update();
    const elapsed = timer.getDelta();
    const dt = Math.min(elapsed, 0.1);

    const timeMoving = time.update(dt);
    if (timeMoving) ui.clock();
    const climateMoving = weather.update(dt) | season.update(dt) | timeMoving;
    if (climateMoving) applyClimate();
    const cameraMoving = walk.active ? walk.update(dt) : interaction.update(dt);
    explore.tick(performance.now());
    game?.tick(performance.now(), dt);
    if (playing) mixer.update(dt);

    const animating = climateMoving || cameraMoving || playing || particles.active || env.flashing;
    if (animating) requestRender(1);
    if (!document.hidden && natureSurfaces?.update(performance.now() / 1000, camera.position, currentQuality)) requestRender(1);

    if (dirtyFrames > 0) {
      dirtyFrames--;
      if (env.tick(dt)) requestRender(1);
      if (walk.active) {
        const near = libraryPreview && walk.flying
          ? THREE.MathUtils.clamp((camera.position.y - env.ground) * .035, .12, 5)
          : .12;
        if (Math.abs(camera.near - near) > .01) { camera.near = near; camera.updateProjectionMatrix(); }
      } else {
        updateNear(interaction.controls.target);
      }
      const liveCamera = game?.viewCamera() ?? camera;
      env.follow(liveCamera, { walking: walk.active, flying: walk.flying, target: interaction.controls.target });
      for (const layer of plants) layer.update?.(liveCamera.position, performance.now());
      night?.update(liveCamera.position, performance.now());
      // 漫游时轨道观察点停在进入前的位置，粒子体积要改以相机为中心
      if (particles.active) particles.update(dt, liveCamera, interaction.controls.target, walk.active);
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
  resizeRenderer(renderer, performanceSettings?.level ?? (isMobile ? 0 : 1), performanceSettings?.resolution);
  requestRender();
});

start();
