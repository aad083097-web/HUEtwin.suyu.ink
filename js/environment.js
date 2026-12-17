import { CAMPUS_DETAIL_RANGE } from './render-range.mjs';
// 场景配套环境：自写天空（渐变 + 两层云 + 星空月亮 + 闪电）、同心圆雪山地形、日月光（阴影框跟随视角）、
// 雾（朝日一侧染色）、随天色变化的环境反射。
// 坐标约定：+x = 东，-z = 北，+z = 南（见 daytime.js）
import * as THREE from 'three';
import { fx, vegFx, patchMaterial } from './materialFx.js?v=20261217-jlu17';
import { createSky } from './sky.js';
import { createTerrain, grassDetail } from './terrain.js?v=20261216-snow9';
import { skyPalette } from './skyPalette.js';
import { applyPureGround } from './pureNatureSurfaces.js?v=20261216-midsummer1';

const { smoothstep, clamp } = THREE.MathUtils;
const DAY_GROUND_BOUNCE = new THREE.Color('#a39b8e');
const NIGHT_PLAY_SKY = new THREE.Color('#adbed9');
const NIGHT_PLAY_GROUND = new THREE.Color('#5c5a57');

export class Environment {
  constructor(renderer, scene, box, { shadowMapSize = 4096, ground = box.min.y, natureMaps, mobile = false } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.box = box;
    this.radius = box.getSize(new THREE.Vector3()).length() / 2;
    this.time = 0;
    this.envEnabled = true;     // 流畅/均衡档置 false：不采样环境反射，也不重建 PMREM
    this.ground = ground;       // 校园地面的世界高度
    this.fogMul = 1;            // 画质档的雾密度系数（流畅/均衡雾更浓、看得更近）
    this.viewFar = null;        // 当前档位视距（天空球按视距缩放，避免远端被 far 裁掉）

    scene.fog = new THREE.FogExp2('#b4c8dc', 0.00012);

    this.#createSky();
    this.#createTerrain(natureMaps, mobile);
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
    this.envFrom = null;
    this.envBlendTarget = null;
    this.envBlendTime = 0;
    this.envBlendUniforms = { fromAtlas: { value: null }, toAtlas: { value: null }, blendWeight: { value: 0 } };
    this.envBlendScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.envBlendUniforms, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D fromAtlas, toAtlas;
        uniform float blendWeight;
        varying vec2 vUv;
        void main() { gl_FragColor = mix(texture2D(fromAtlas, vUv), texture2D(toAtlas, vUv), blendWeight); }
      `,
    }));
    quad.frustumCulled = false;
    this.envBlendScene.add(quad);
    this.envBlendCamera = new THREE.Camera();
    this.envDirty = true;
    this.envWait = 0;
    this.envKey = null;
    this.flashBase = 0; this.flashT = 3; this.flashLevel = 0;   // 雷雨闪电
  }

  #createTerrain(natureMaps, mobile) {
    const geo = createTerrain(this.box, { mobile });  // 仅用于校园外的低起伏远景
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
    // 阴影贴图只盖住“眼前这一块”（漫游时约 480 米见方），而不是整个校园：同样一张图，近处的阴影清晰十倍
    this.shadowFit = { x: 0, z: 0, r: 0, dirty: true };
    // 阴影框半径（米）：null = 按相机自动。手机档收窄到眼前一圈，
    // 阴影 pass 的 draw call 直接按面积比例下降，阴影也更清晰。
    this.shadowRadius = null;
    this.shadowForward = new THREE.Vector3();
    // 画质档：>=2（高画质/电影/4K）用更软的半影，让阴影边缘像真实阳光那样过渡
    this.qualityLevel = 2;
    this.shadowRadiusPx = 1.6;
  }

  /** 按相机所在位置重新框定阴影范围。漫游/飞行盖住身边一圈，轨道浏览盖住观察点附近 */
  #fitShadow(camera, view) {
    const sh = this.shadowFit, p = camera.position;
    let cx, cz, r;
    if (view.walking || view.flying) {
      const h = Math.max(0, p.y - this.ground - 2);
      r = (view.flying ? clamp(h * 2.2 + 90, 130, 420) : 120) * CAMPUS_DETAIL_RANGE;
      // Keep one surrounding footprint when the user pans in place.
      cx=p.x;cz=p.z;
    } else {
      const t = view.target, d = camera.position.distanceTo(t);
      r = Math.min(this.radius * 1.5,clamp(d * 0.7,140,this.radius) * CAMPUS_DETAIL_RANGE);
      cx = t.x; cz = t.z;
    }
    if (this.shadowRadius) {
      const h = Math.max(0, p.y - this.ground - 2);
      const aerial = view.flying || h > 12;
      r = aerial ? clamp(h * 2.15 + 75, this.shadowRadius, 500) : this.shadowRadius;
      if (aerial && (view.walking || view.flying)) {
        // 俯拍让阴影覆盖镜头前方的建筑，步行原地转身仍用稳定的整圈阴影。
        const forward = camera.getWorldDirection(this.shadowForward);
        const reach = Math.min(.66 * r, h / Math.max(.24, -forward.y));
        cx += forward.x * reach;
        cz += forward.z * reach;
      }
    }
    const moved = Math.hypot(cx - sh.x, cz - sh.z) > sh.r * 0.10;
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
    // near 以前写死 1，far 到 2.4R+340 —— 深度范围四百多米打一张 2048 深度图，
    // 精度不够，平地上会自己遮挡自己（shadow acne），整个阴影框变成一块发暗的长方形。
    // 把 near/far 收到物体实际所在的那一段（±1.7R），深度精度翻一倍以上。
    Object.assign(cam, {
      left: -R, right: R, top: R, bottom: -R,
      near: Math.max(1, dist - R * 1.7),
      far: dist + R * 1.7 + 40,
    });
    cam.updateProjectionMatrix();
    this.sun.target.position.set(sh.x, this.ground, sh.z);
    this.sun.position.set(sh.x, this.ground, sh.z).addScaledVector(this.lightDir, dist);
    this.sun.target.updateMatrixWorld();
    this.sun.shadow.bias = -0.00025;
    this.sun.shadow.normalBias = Math.min(.44,texel * 2.2);
    // 半影宽度由 apply() 按太阳高度算好（这里只负责跟着新的阴影半径重算一次）
    this.sun.shadow.radius = this.shadowRadiusPx ?? 2.2;
    fx.uShadowFade.value.set(sh.x, sh.z, R * 0.56, R * 0.94);
    this.sun.shadow.needsUpdate = true;
  }

  /** 流畅档关掉环境反射：每像素 IBL 采样是手机上最贵的一项（1080p 实测占一半帧时间）*/
  setReflectionsEnabled(on) {
    if (this.envEnabled === on) {
      if (!on) this.scene.environment = null;
      return;
    }
    this.envEnabled = on;
    if (!on) {
      this.scene.environment = null;
      this.envFrom?.dispose();
      this.envFrom = null;
      this.envDirty = false;
      return;
    }
    this.envDirty = true;
    this.envWait = 0;
  }

  /** 开关/改阴影贴图尺寸：0 表示这一档不出阴影（只有「流畅」会这样）。 */
  setShadowSize(size) {
    const on = Boolean(size);
    if (this.sun.castShadow === on && (!on || this.shadowMapSize === size)) return;
    this.sun.castShadow = on;
    if (on) {
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.sun.shadow.mapSize.set(size, size);
      this.shadowMapSize = size;
    }
    this.shadowFit.dirty = true;
  }

  /** 单独调阴影贴图尺寸：自适应降级时先降阴影精度，而不是一味把画面分辨率压糊。 */
  setShadowDetail(size) {
    if (!size || !this.sun.castShadow || this.shadowMapSize === size) return;
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.sun.shadow.mapSize.set(size, size);
    this.shadowMapSize = size;
    this.shadowFit.dirty = true;
  }

  /** 画质档的视距与雾：低档看得近、雾更浓；far 变了天空球也要同步缩放 */
  setViewTier(tier) {
    this.fogMul = tier.fogMul ?? 1;
    this.viewFar = tier.far;
    this.sky.scale.setScalar(Math.max(1800, tier.far * 0.6));
    if (this.baseFogDensity !== undefined) {
      this.fogDensity = this.baseFogDensity * this.fogMul;
      this.scene.fog.density = this.fogDensity;
    }
  }

  setQuality(level) {
    this.qualityLevel = level;
    // 高画质阴影贴图 3072² 太贵：覆盖半径只有 67m，一张 2048² 已经够一个texel≈6.5cm，
    // 配合 PCF 和 normalBias 看不出差别，但深度 pass 的填充量直接少一半。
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
      this.envFrom?.dispose();
      this.envBlendTarget?.dispose();
      this.envRT = this.envFrom = this.envBlendTarget = null;
      this.envWait = 0;
      this.reflectionSize = reflectionSize;
    }
    this.envInterval = [2.4, 1.7, 1.0][level];
    fx.uDetail.value = level;
    this.envDirty = true;
  }

  /** 把一组已插值好的参数应用到场景（天气/季节/时间变化时调用）*/
  apply(p, playing = false) {
    this.lastLighting = {p, playing};
    // 光的方向变化超过约 0.3° 才重算阴影，时间播放时不会每帧都重画一遍阴影
    // 阴影贴图不逐帧重算（autoUpdate=false），所以「太阳动了多少才重算」这个阈值直接决定观感：
    // 一天 12 分钟 → 太阳每秒走 0.5°，阈值 0.005 rad(0.29°) 等于每 0.6 秒才跳一次，
    // 每跳一次阴影整体平移小半度，看着就是一卡一卡的「闪」。
    // 收到 0.0008 rad(0.046°)：每秒重算十几次，单次位移不到一个像素，阴影连续地走，不再抖。
    if (p.lightDir.angleTo(this.lightDir) > 0.0008 || this.lightDir.lengthSq() === 0) {
      this.lightDir.copy(p.lightDir);
      this.shadowFit.dirty = true;
    }
    this.sun.color.copy(p.lightColor);
    this.sun.intensity = p.lightIntensity;
    // 真实阳光：太阳越低，半影越宽（阴影边越糊），正午最锐利；
    // 高级档再略放松遮挡量，让阴影里仍能看见天空散射光（纯黑阴影是很假的一件事）
    const high = Boolean(this.sun.castShadow);
    const penumbra = high ? THREE.MathUtils.lerp(0.95, 0.22, smoothstep(p.sunElevation, 3, 52)) : 0.12;
    const texel = (this.shadowFit.r * 2) / Math.max(1, this.shadowMapSize);
    this.shadowRadiusPx = clamp(penumbra / Math.max(texel, 1e-4), 1.6, 8);
    this.sun.shadow.radius = this.shadowRadiusPx;
    // 阴影必须 100% 拦住太阳/月光的直射与湿面高光，避免被建筑挡住后仍穿墙反光；阴影内亮度由 hemi + env 补足
    this.sun.shadow.intensity = high ? 1 : 0;
    this.hemi.intensity = p.hemi * (1 + p.day * 1.18);
    this.hemi.color.copy(p.hemiColor);
    this.hemi.groundColor.set('#4a5a32').lerp(DAY_GROUND_BOUNCE, p.day).lerp(p.fogColor, 0.35).multiplyScalar(THREE.MathUtils.lerp(0.25, 1, p.day));
    if (playing) {
      // 路灯照射范围之外仍应能分辨路面、建筑和角色。
      this.hemi.intensity += .32 * p.night;
      this.hemi.color.lerp(NIGHT_PLAY_SKY, .70 * p.night);
      this.hemi.groundColor.lerp(NIGHT_PLAY_GROUND, .65 * p.night);
    }
    const style = this.skyU.uCampusArt.value;
    const bounce = style === 2 ? .53 : style === 3 ? .73 - .38*p.night : 1;
    this.hemi.intensity *= bounce;
    this.scene.environmentIntensity = p.env * bounce;
    this.renderer.toneMappingExposure = p.exposure;

    this.scene.fog.color.copy(p.fogColor);
    this.baseFogDensity = p.fogDensity;
    const fogDensity = p.fogDensity * this.fogMul;
    this.fogDensity = this.scene.fog.density = fogDensity;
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
    fx.uWindowSky.value.copy(sky.mid);
    fx.uWindowHorizon.value.copy(sky.horizon);
    u.uGlow.value.copy(sky.glow);
    u.uGlowK.value = sky.k;
    u.uCloudLit.value.copy(sky.cloudLit);
    u.uCloudLitHigh.value.copy(sky.cloudLitHigh);
    u.uCloudShade.value.copy(sky.cloudShade);
    u.uWinterSky.value = p.winterCover;
    u.uSnowfall.value = p.snow;
    u.uCover.value = p.cloud;
    u.uHigh.value = p.cloudHigh;
    u.uDensity.value = p.cloudDensity;
    u.uTowers.value = p.towerClouds;
    u.uOvercast.value = p.overcast;
    u.uBurn.value = sky.burn;
    this.flashBase = p.flash;                          // 实际闪烁强度在 tick() 里按时间算，这里只存“这个天气下有多少闪电”
    u.uFogColor.value.copy(p.fogColor);
    u.uFog.value = clamp((fogDensity - 0.00075) / 0.0012, 0, 1);
    u.uDenseFog.value = p.denseFog;
    u.uNight.value = smoothstep(-p.sunElevation, -2, 10) * (1 - p.overcast * 0.85);
    u.uGain.value = 1;
    this.skyTint = sky.tint;

    fx.uSnow.value = p.snowCover;
    fx.uWinterCover.value = p.winterCover;
    fx.uGrassCure.value = p.grassCure;
    fx.uBloom.value = p.bloom;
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
    const key = [p.sunDir.x, p.sunDir.y, p.sunDir.z, p.cloud, p.cloudHigh, p.cloudDensity, p.overcast, p.day, p.burn];
    if (!this.envKey || key.some((v, i) => Math.abs(v - this.envKey[i]) > 0.01)) {
      this.envKey = key;
      this.envDirty = true;
    }
  }

  /** 天空跟着相机走，永远在最远处；阴影范围跟着视野走。view：{ walking, flying, target } */
  follow(camera, view) {
    this.sky.position.copy(camera.position);
    // 高空俯视时保留地表层次，不削弱雾天和晨雾。
    if (this.fogDensity < .001) {
      this.scene.fog.density = this.fogDensity / (1 + Math.max(0, camera.position.y - this.ground - 65) * .0016);
    }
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
    fx.uWaterSeconds.value = this.time;
    this.envWait -= dt;
    if (this.envDirty && this.envWait <= 0 && this.envEnabled !== false) {
      this.envDirty = false;
      this.envWait = this.envInterval;
      const u = this.skyU;
      const disc = u.showSunDisc.value, detail = u.uDetail.value;
      u.showSunDisc.value = 0;                   // 太阳圆盘亮度极高，放进反射会出现亮斑
      u.uDetail.value = -1;                    // 低频天空亮度已足够用于反射
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 100, { size: this.reflectionSize });
      u.uDetail.value = detail;
      u.showSunDisc.value = disc;
      this.envFrom = this.envRT;
      this.envRT = rt;
      this.envBlendTime = 0;
      if (!this.envFrom && this.envEnabled !== false) this.scene.environment = rt.texture;
    }
    if (this.envFrom) this.#blendReflections(dt);
    this.#tickFlash(dt);
    return this.envDirty || Boolean(this.envFrom);
  }

  #blendReflections(dt) {
    const current = this.envRT.texture;
    const previous = this.envFrom.texture;
    if (!this.envBlendTarget) {
      this.envBlendTarget = new THREE.WebGLRenderTarget(this.envRT.width, this.envRT.height, {
        type: current.type, format: current.format, colorSpace: current.colorSpace,
        minFilter: current.minFilter, magFilter: current.magFilter, depthBuffer: false, generateMipmaps: false,
      });
      this.envBlendTarget.texture.mapping = THREE.CubeUVReflectionMapping;
      this.envBlendTarget.texture.name = 'Campus sky reflections';
    }
    const blend = smoothstep(this.envBlendTime, 0, this.envInterval * .8);
    this.envBlendTime += dt;
    if (blend >= 1) {
      if (this.envEnabled !== false) this.scene.environment = current;
      this.envFrom.dispose();
      this.envFrom = null;
      this.envBlendUniforms.fromAtlas.value = this.envBlendUniforms.toAtlas.value = null;
      return;
    }
    const uniforms = this.envBlendUniforms;
    uniforms.fromAtlas.value = previous;
    uniforms.toAtlas.value = current;
    uniforms.blendWeight.value = blend;
    const target = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.envBlendTarget);
    this.renderer.render(this.envBlendScene, this.envBlendCamera);
    this.renderer.setRenderTarget(target);
    if (this.envEnabled !== false) this.scene.environment = this.envBlendTarget.texture;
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
