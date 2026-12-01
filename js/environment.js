// 场景配套环境：自写天空（渐变 + 两层云 + 星空月亮 + 彩虹/闪电）、同心圆雪山地形、日月光（阴影框跟随视角）、
// 雾（朝日一侧染色）、随天色变化的环境反射。
// 坐标约定：+x = 东，-z = 北，+z = 南（见 daytime.js）
import * as THREE from 'three';
import { fx, vegFx, patchMaterial } from './materialFx.js';
import { createSky } from './sky.js';
import { createTerrain, grassDetail } from './terrain.js';
import { skyPalette } from './skyPalette.js';
import { applyPureGround } from './pureNatureSurfaces.js';

const { smoothstep, clamp } = THREE.MathUtils;
const DAY_GROUND_BOUNCE = new THREE.Color('#a39b8e');
const NIGHT_PLAY_SKY = new THREE.Color('#adbed9');
const NIGHT_PLAY_GROUND = new THREE.Color('#5c5a57');

export class Environment {
  constructor(renderer, scene, box, { shadowMapSize = 4096, ground = box.min.y, natureMaps } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.box = box;
    this.radius = box.getSize(new THREE.Vector3()).length() / 2;
    this.time = 0;
    this.ground = ground;       // 校园地面的世界高度

    scene.fog = new THREE.FogExp2('#b4c8dc', 0.00012);

    this.#createSky();
    this.#createTerrain(natureMaps);
    this.#createLights(shadowMapSize);
  }

  #createSky() {
    const sky = createSky();
    sky.scale.setScalar(18000);          // 相机 far 是 30000，盒子角点约 15600，不会被裁掉
    sky.renderOrder = 100;              // 先画不透明几何，天空只为剩余像素着色
    sky.frustumCulled = false;
    this.sky = sky;
    this.skyU = sky.material.uniforms;
    this.scene.add(sky);

    // 环境反射直接用当前天空生成：晴天偏蓝、黄昏偏橙、夜里几乎没有，比固定的室内环境图真实
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(sky.geometry, sky.material);
    envSky.scale.setScalar(50);
    envSky.frustumCulled = false;
    this.envScene.add(envSky);
    this.envRT = null;
    this.envDirty = true;
    this.envWait = 0;
    this.envKey = null;
    this.flashBase = 0; this.flashT = 3; this.flashLevel = 0;   // 雷雨闪电
  }

  #createTerrain(natureMaps) {
    const geo = createTerrain(this.box, { mobile: true });  // 仅用于校园外的低起伏远景
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: natureMaps ? null : grassDetail(), roughness: 0.95, metalness: 0 });
    mat.name = 'terrain';
    patchMaterial(mat, 'grass');
    if (natureMaps) applyPureGround(mat, natureMaps, true, true);      // 草跟着季节变色、冬天积雪
    const ground = new THREE.Mesh(geo, mat);
    ground.name = 'terrain';
    ground.receiveShadow = true;
    ground.frustumCulled = false;
    this.terrain = ground;
    this.scene.add(ground);
  }

  #createLights(mapSize) {
    this.hemi = new THREE.HemisphereLight('#cfe1ff', '#4a5a32', 1.1);
    this.scene.add(this.hemi);

    const sun = new THREE.DirectionalLight('#ffffff', 3);   // 白天是太阳，夜里换成月光
    sun.castShadow = true;
    sun.shadow.mapSize.set(mapSize, mapSize);
    sun.shadow.autoUpdate = false;            // 阴影只在光的方向或视野范围变化时重算
    sun.target.position.set(0, 0, 0);
    this.scene.add(sun, sun.target);
    this.sun = sun;
    this.lightDir = new THREE.Vector3();
    this.shadowMapSize = mapSize;
    this.reflectionSize = 32;
    // 阴影贴图只盖住“眼前这一块”（漫游时约 230 米见方），而不是整个校园：同样一张图，近处的阴影清晰十倍
    this.shadowFit = { x: 0, z: 0, r: 0, dirty: true };
  }

  /** 按相机所在位置重新框定阴影范围。漫游/飞行盖住身边一圈，轨道浏览盖住观察点附近 */
  #fitShadow(camera, view) {
    const sh = this.shadowFit, p = camera.position;
    let cx, cz, r;
    if (view.walking) {
      const h = Math.max(0, p.y - this.ground - 2);
      r = view.flying ? clamp(h * 2.2 + 90, 130, 420) : 120;
      // 往视线前方偏一点：背后的阴影没人看
      const f = view.flying ? 0.25 : 0.35;
      camera.getWorldDirection(this.#dir);
      const len = Math.hypot(this.#dir.x, this.#dir.z) || 1;
      cx = p.x + (this.#dir.x / len) * r * f;
      cz = p.z + (this.#dir.z / len) * r * f;
    } else {
      const t = view.target, d = camera.position.distanceTo(t);
      r = clamp(d * 0.7, 140, this.radius);
      cx = t.x; cz = t.z;
    }
    const moved = Math.hypot(cx - sh.x, cz - sh.z) > sh.r * 0.22;
    const resized = r > sh.r * 1.08 || r < sh.r * 0.7;
    if (!sh.dirty && !moved && !resized) return;
    sh.dirty = false;
    // 范围变了才取新的 r（避免来回抖），位置对齐到贴图像素，平移时阴影边缘不会闪
    if (resized || sh.r === 0) sh.r = r;
    const texel = (sh.r * 2) / this.shadowMapSize;
    const snap = (v) => Math.round(v / (texel * 4)) * texel * 4;
    sh.x = snap(cx); sh.z = snap(cz);

    const R = sh.r;
    const dist = R * 1.2 + 260;                  // 光源离中心的距离，要在最高的楼和山坡之外
    const cam = this.sun.shadow.camera;
    Object.assign(cam, { left: -R, right: R, top: R, bottom: -R, near: 1, far: dist + R * 1.2 + 80 });
    cam.updateProjectionMatrix();
    this.sun.target.position.set(sh.x, this.ground, sh.z);
    this.sun.position.set(sh.x, this.ground, sh.z).addScaledVector(this.lightDir, dist);
    this.sun.target.updateMatrixWorld();
    this.sun.shadow.bias = -0.00025;
    this.sun.shadow.normalBias = texel * 2.5;
    this.sun.shadow.radius = 1.6;
    this.sun.shadow.needsUpdate = true;
  }

  setQuality(level) {
    const size = [0, 1024, 2048][level];
    this.skyU.uDetail.value = level;
    if (this.sun.castShadow !== Boolean(size) || (size && this.shadowMapSize !== size)) {
      this.sun.castShadow = Boolean(size);
      if (size) {
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
        this.sun.shadow.mapSize.set(size, size);
        this.shadowMapSize = size;
      }
      this.shadowFit.dirty = true;
    }
    const reflectionSize = level === 2 ? 64 : 32;
    if (this.reflectionSize !== reflectionSize) {
      this.scene.environment = null;
      this.envRT?.dispose();
      this.envRT = null;
      this.reflectionSize = reflectionSize;
    }
    this.envInterval = [2.4, 1.7, 1.0][level];
    fx.uDetail.value = level;
    this.envDirty = true;
  }

  /** 把一组已插值好的参数应用到场景（天气/季节/时间变化时调用）*/
  apply(p, playing = false) {
    // 光的方向变化超过约 0.3° 才重算阴影，时间播放时不会每帧都重画一遍阴影
    if (p.lightDir.angleTo(this.lightDir) > 0.005 || this.lightDir.lengthSq() === 0) {
      this.lightDir.copy(p.lightDir);
      this.shadowFit.dirty = true;
    }
    this.sun.color.copy(p.lightColor);
    this.sun.intensity = p.lightIntensity;
    this.sun.shadow.intensity = p.shadow;
    this.hemi.intensity = p.hemi * (1 + p.day * 1.10);
    this.hemi.color.copy(p.hemiColor);
    this.hemi.groundColor.set('#4a5a32').lerp(DAY_GROUND_BOUNCE, p.day).lerp(p.fogColor, 0.35).multiplyScalar(THREE.MathUtils.lerp(0.25, 1, p.day));
    if (playing) {
      // 路灯照射范围之外仍应能分辨路面、建筑和角色。
      this.hemi.intensity += .32 * p.night;
      this.hemi.color.lerp(NIGHT_PLAY_SKY, .70 * p.night);
      this.hemi.groundColor.lerp(NIGHT_PLAY_GROUND, .65 * p.night);
    }
    this.scene.environmentIntensity = p.env;
    this.renderer.toneMappingExposure = p.exposure;

    this.scene.fog.color.copy(p.fogColor);
    this.scene.fog.density = p.fogDensity;
    fx.uFogSunDir.value.copy(p.sunDir);
    fx.uFogSunColor.value.copy(p.sunTint.color).multiplyScalar(Math.min(p.sunTint.scale, 1.3));
    fx.uFogSunK.value = p.fogSunK;

    // ---------- 天空配色：由太阳高度 + 天气（阴/火烧云/大晴天）算出一整套协调的颜色 ----------
    const sky = skyPalette(p.sunElevation, { overcast: p.overcast, burn: p.burn, deep: p.deep });
    const u = this.skyU;
    u.uSunDir.value.copy(p.sunDir);
    u.uMoonDir.value.copy(p.sunDir).negate();          // 近似满月：在太阳正对面
    u.uSunColor.value.copy(sky.tint.color).multiplyScalar(sky.tint.scale);
    u.uZenith.value.copy(sky.zenith);
    u.uMid.value.copy(sky.mid);
    u.uHorizon.value.copy(sky.horizon);
    u.uGlow.value.copy(sky.glow);
    u.uGlowK.value = sky.k;
    u.uCloudLit.value.copy(sky.cloudLit);
    u.uCloudLitHigh.value.copy(sky.cloudLitHigh);
    u.uCloudShade.value.copy(sky.cloudShade);
    u.uCover.value = p.cloud;
    u.uHigh.value = p.cloudHigh;
    u.uDensity.value = p.cloudDensity;
    u.uOvercast.value = p.overcast;
    u.uBurn.value = sky.burn;
    u.uRainbow.value = p.rainbow;
    this.flashBase = p.flash;                          // 实际闪烁强度在 tick() 里按时间算，这里只存“这个天气下有多少闪电”
    u.uFogColor.value.copy(p.fogColor);
    u.uFog.value = clamp((p.fogDensity - 0.0003) / 0.0012, 0, 1);
    u.uNight.value = smoothstep(-p.sunElevation, -2, 10) * (1 - p.overcast * 0.85);
    u.uGain.value = 1;
    this.skyTint = sky.tint;

    fx.uSnow.value = p.snowCover;
    fx.uWinterCover.value = p.winterCover;
    fx.uWet.value = p.wet;
    fx.uDesat.value = p.desat;
    fx.uEmissive.value = p.emissive;
    fx.uTint.value.copy(p.tint);
    fx.uLightTint.value.copy(p.lightTint);
    fx.uDay.value = p.day;
    fx.uBuildingSunDir.value.copy(p.sunDir);
    fx.uNight.value = p.night;
    fx.uIce.value = p.ice;
    fx.uGround.value = this.ground;
    vegFx.uVegColor.value.copy(p.vegColor);
    vegFx.uVegMix.value = p.vegMix;
    vegFx.uGrassColor.value.copy(p.grassColor);
    vegFx.uGrassMix.value = p.grassMix;

    // 天色变化到一定程度才重新生成环境反射
    const key = [p.sunDir.x, p.sunDir.y, p.sunDir.z, p.cloud, p.overcast, p.day, p.burn];
    if (!this.envKey || key.some((v, i) => Math.abs(v - this.envKey[i]) > 0.01)) {
      this.envKey = key;
      this.envDirty = true;
    }
  }

  #dir = new THREE.Vector3();

  /** 天空跟着相机走，永远在最远处；阴影范围跟着视野走。view：{ walking, flying, target } */
  follow(camera, view) {
    this.sky.position.copy(camera.position);
    if (this.sun.castShadow) {
      if (view) this.#fitShadow(camera, view);
    } else {
      // 流畅档关闭阴影贴图，日月方向仍须随时间更新。
      this.sun.position.copy(this.sun.target.position).addScaledVector(this.lightDir, 100);
    }
  }

  /** 每帧渲染前调用；返回 true 表示环境反射还没更新完，需要再画一帧 */
  tick(dt) {
    this.time += dt;
    this.skyU.time.value = this.time;
    this.envWait -= dt;
    if (this.envDirty && this.envWait <= 0) {
      this.envDirty = false;
      this.envWait = this.envInterval;
      const u = this.skyU;
      const disc = u.showSunDisc.value, detail = u.uDetail.value;
      u.showSunDisc.value = 0;                   // 太阳圆盘亮度极高，放进反射会出现亮斑
      u.uDetail.value = -1;                    // 低频天空亮度已足够用于反射
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 100, { size: this.reflectionSize });
      u.uDetail.value = detail;
      u.showSunDisc.value = disc;
      if (this.envRT !== rt) this.envRT?.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
    }
    this.#tickFlash(dt);
    return this.envDirty;
  }

  /** 雷雨闪电：随机间隔亮一下，一次闪电有两三个快速的小闪 */
  #tickFlash(dt) {
    if (this.flashBase <= 0.001) {
      if (this.flashLevel > 0) { this.flashLevel = 0; this.skyU.uFlash.value = 0; }
      return;
    }
    this.flashT -= dt;
    if (this.flashT <= 0 && this.flashLevel <= 0) {
      if (Math.random() < this.flashBase * 0.3) {
        this.flashLevel = 1; this.flashBurst = 2 + Math.floor(Math.random() * 2);
      }
      this.flashT = 2.5 + Math.random() * 7;
    }
    if (this.flashLevel > 0) {
      this.flashLevel -= dt * 5;
      if (this.flashLevel <= 0) {
        this.flashBurst--;
        this.flashLevel = this.flashBurst > 0 ? 1 : 0;
        if (this.flashBurst <= 0) this.flashT = Math.max(this.flashT, 0.15);
      }
    }
    this.skyU.uFlash.value = Math.max(0, this.flashLevel) * this.flashBase;
  }

  /** 是否需要持续渐染（闪电在闷烧/等待时都要，哪怕场景其它都静止）*/
  get flashing() { return this.flashBase > 0.001; }
}
