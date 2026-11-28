// 入口：创建渲染器/相机 → 加载模型 → 搭环境 → 接天气/季节/交互/UI → 按需渲染循环
import * as THREE from 'three';
import { loadCampus, nodePath } from './model.js';
import { Environment } from './environment.js';
import { WeatherSystem } from './weather.js';
import { SeasonSystem } from './season.js';
import { composeClimate } from './climate.js';
import { DayTime } from './daytime.js';
import { Particles } from './particles.js';
import { Interaction } from './interaction.js';
import { Walk } from './walk.js';
import { UI } from './ui.js';
import { createTrees } from './trees.js';
import { createGrass } from './grass.js';
import { createPlantGround } from './plantGround.js';

const isMobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const ui = new UI();

// ---------- 渲染器与相机 ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.25 : 1.5)); // 像素比上限
renderer.setSize(innerWidth, innerHeight);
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
  scene.add(model);

  const plantHeight = createPlantGround(model);
  const plants = [];
  const layers = [['trees', createTrees], ['grass', createGrass]];
  await Promise.all(layers.map(async ([name, create]) => {
    try {
      const response = await fetch(new URL(`./data/${name}.json`, import.meta.url));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const layer = create(await response.json(), plantHeight);
      layer.attach(model);
      scene.add(layer.group);
      plants.push(layer);
    } catch (error) {
      console.error(`校园植被加载失败（${name}）`, error);
    }
  }));

  const env = new Environment(renderer, scene, box, { shadowMapSize: isMobile ? 2048 : 4096, mobile: isMobile });
  const time = new DayTime();
  const weather = new WeatherSystem();
  const season = new SeasonSystem();
  const particles = new Particles(scene, { mobile: isMobile });

  // 动画片段：默认不自动播放
  const mixer = new THREE.AnimationMixer(model);
  const actions = animations.map((clip) => mixer.clipAction(clip));
  let playing = false;

  const interaction = new Interaction(camera, canvas, box, pick, {
    onChange: () => requestRender(),
    onSelect: (item, hit) => { ui.showInfo(item, item ? nodePath(hit, model) : ''); requestRender(); },
  });
  scene.add(interaction.highlight);
  const walk = new Walk(camera, canvas, campus, interaction, requestRender);

  const views = interaction.presets();
  const overview = views[0];
  camera.position.set(...overview.pos);
  interaction.controls.target.set(...overview.target);
  interaction.controls.update();

  // URL 参数：?weather=rainy&season=autumn&view=01_library，可直接打开指定场景（也方便分享与测试）
  const q = new URLSearchParams(location.search);
  if (q.get('season')) { season.set(q.get('season')); season.blend.jump(); }
  if (q.get('weather')) { weather.set(q.get('weather')); weather.blend.jump(); }
  if (q.get('time') != null) {      // ?time=18.5 或 ?time=18:30
    const [h, m = 0] = q.get('time').split(':').map(Number);
    if (Number.isFinite(h)) time.set(h + m / 60);
  }

  ui.bind({
    weather, season, time, views,
    animation: { clips: animations },
    onWeather: (k) => { weather.set(k); requestRender(); },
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
  };
  applyClimate();

  for (const layer of plants) layer.update(camera.position, performance.now());

  // 预编译着色器，避免首帧卡顿
  await renderer.compileAsync(scene, camera);
  ui.hideLoading();
  const startView = views.find((v) => v.key === q.get('view'));
  if (startView) interaction.goPreset(startView);
  if (q.get('pick')) interaction.select(q.get('pick'), pick.byId.get(q.get('pick'))?.root);

  // 开发调试用：控制台里可以直接访问
  window.twin = { scene, camera, renderer, weather, season, time, interaction, env, particles, plants, walk, applyClimate, requestRender };

  // ---------- 主循环 ----------
  const timer = new THREE.Timer();
  timer.connect(document);       // 页面隐藏时暂停计时，切回来不会一帧跳很远
  let frames = 0, fpsTime = 0;
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);

    const timeMoving = time.update(dt);
    if (timeMoving) ui.clock();
    const climateMoving = weather.update(dt) | season.update(dt) | timeMoving;
    if (climateMoving) applyClimate();
    const cameraMoving = walk.active ? walk.update(dt) : interaction.update(dt);
    if (playing) mixer.update(dt);

    const animating = climateMoving || cameraMoving || playing || particles.active;
    if (animating) requestRender(1);

    if (dirtyFrames > 0) {
      dirtyFrames--;
      if (env.tick(dt)) requestRender(1);
      if (walk.active) {
        if (camera.near !== .12) { camera.near = .12; camera.updateProjectionMatrix(); }
      } else {
        updateNear(interaction.controls.target);
      }
      env.follow(camera);
      for (const layer of plants) layer.update(camera.position, performance.now());
      // 漫游时轨道观察点停在进入前的位置，粒子体积要改以相机为中心
      if (particles.active) particles.update(dt, camera, interaction.controls.target, walk.active);
      renderer.render(scene, camera);
      frames++;
    }

    fpsTime += dt;
    if (fpsTime >= 1) {
      ui.fps(frames > 1 ? Math.round(frames / fpsTime) : null);
      frames = 0; fpsTime = 0;
    }
  });
}

// ---------- 响应式 ----------
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  requestRender();
});

start();
