// 场景配套环境：物理天空（含云、星空、月亮）、高原草原地形与远处雪山、日月光、雾、随天色变化的环境反射
// 坐标约定：+x = 东，-z = 北，+z = 南（见 daytime.js）
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { fx, vegFx, patchMaterial } from './materialFx.js';

const { smoothstep, clamp } = THREE.MathUtils;

// ---------- 天空 shader 补丁：在 three 自带的 Preetham 天空上加夜空、阴天和地平线雾带 ----------
const SKY_UNIFORMS = /* glsl */ `
uniform float uOvercast, uFog, uNight, uGain;
uniform vec3 uFogColor, uMoonDir;
float starHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
`;

// 插在云层合成之前：星星和月亮会被云挡住
const SKY_NIGHT = /* glsl */ `
if (uNight > 0.001) {
  float up = max(direction.y, 0.0);
  texColor += uNight * mix(vec3(0.010, 0.016, 0.034), vec3(0.002, 0.004, 0.012), sqrt(up));
  // 星星：把方向切成小格子，少数格子里放一颗点，亮度随机
  vec3 sp = direction * 260.0;
  vec3 cell = floor(sp);
  float h = starHash(cell);
  if (h > 0.985) {
    vec3 c = cell + 0.5 + (vec3(starHash(cell + 7.1), starHash(cell + 3.3), starHash(cell + 1.7)) - 0.5) * 0.6;
    float d = length(sp - c);
    float twinkle = 0.7 + 0.3 * sin(time * (1.5 + h * 3.0) + h * 40.0);
    texColor += uNight * smoothstep(0.0, 0.06, up) * vec3(0.85, 0.9, 1.0) * (1.0 - smoothstep(0.0, 0.32, d)) * (h - 0.985) * 90.0 * twinkle;
  }
  // 月亮：一个柔边圆盘 + 淡淡的光晕
  float mc = dot(direction, uMoonDir);
  float moonUp = smoothstep(-0.02, 0.06, uMoonDir.y);
  texColor += uNight * moonUp * (vec3(1.0, 0.97, 0.9) * smoothstep(0.99985, 0.99992, mc) * 3.0
                                + vec3(0.25, 0.32, 0.5) * pow(max(mc, 0.0), 300.0) * 0.12);
}
`;

// 插在最终输出之前：整体增益、阴天把天空压成灰白、地平线和雾色融合（与地面雾化后的远山接得上）
const SKY_FINAL = /* glsl */ `
texColor *= uGain;
texColor = mix(texColor, uFogColor, uOvercast * 0.8);
float band = 1.0 - smoothstep(-0.02, 0.12 + uFog * 0.5, direction.y);
texColor = mix(texColor, uFogColor, clamp(band * 0.9 + uFog * 0.6, 0.0, 1.0));
`;

function patchSky(sky) {
  const m = sky.material;
  Object.assign(m.uniforms, {
    uOvercast: { value: 0 }, uFog: { value: 0 }, uNight: { value: 0 }, uGain: { value: 1 },
    uFogColor: { value: new THREE.Color() }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  });
  const A = 'vec3 texColor = ( Lin + L0 ) * 0.04 + sundiscColor + vec3( 0.0, 0.0003, 0.00075 );';
  const B = 'gl_FragColor = vec4( texColor, 1.0 );';
  let fs = m.fragmentShader;
  if (!fs.includes(A) || !fs.includes(B)) throw new Error('Sky.js 结构变了，天空补丁需要更新');
  fs = fs.replace('void main() {', SKY_UNIFORMS + '\nvoid main() {').replace(A, A + SKY_NIGHT).replace(B, SKY_FINAL + B);
  m.fragmentShader = fs;
  m.needsUpdate = true;
  return m;
}

// ---------- 地形用的确定性噪声（JS 版，只在启动时算一次）----------
function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx_ = x - ix, fz = z - iz;
  const ux = fx_ * fx_ * (3 - 2 * fx_), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function fbm(x, z, oct = 5) {
  let v = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { v += a * noise2(x, z); n += a; x = x * 2.03 + 17.1; z = z * 2.03 - 9.4; a *= 0.5; }
  return v / n;
}
// 脊状噪声：山脊尖、山谷圆，像真的山脉
function ridge(x, z, oct = 6) {
  let v = 0, a = 0.5, n = 0, w = 1;
  for (let i = 0; i < oct; i++) {
    let r = 1 - Math.abs(noise2(x, z) * 2 - 1);
    r *= r * w; w = clamp(r * 1.6, 0, 1);
    v += a * r; n += a; x = x * 2.1 + 5.3; z = z * 2.1 - 3.7; a *= 0.5;
  }
  return v / n;
}

export class Environment {
  constructor(renderer, scene, box, { shadowMapSize = 4096, mobile = false } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.box = box;
    this.radius = box.getSize(new THREE.Vector3()).length() / 2;
    this.time = 0;
    this.mobile = mobile;

    scene.fog = new THREE.FogExp2('#b4c8dc', 0.00012);

    this.#createSky();
    this.#createTerrain();
    this.#createLights(shadowMapSize);
  }

  #createSky() {
    const sky = new Sky();
    patchSky(sky);
    const u = sky.material.uniforms;
    u.mieDirectionalG.value = 0.8;
    u.cloudElevation.value = 0.55;
    u.cloudSpeed.value = 0.00003;
    sky.scale.setScalar(18000);          // 相机 far 是 30000，盒子角点约 15600，不会被裁掉
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    this.sky = sky;
    this.skyU = u;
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
  }

  #createTerrain() {
    const SEG = this.mobile ? 360 : 560;
    const HALF = 14000;
    // 网格不均匀：校园附近每格约 3 米，越往外越稀，远山每格一百米左右
    const warp = (t) => Math.sign(t) * (900 * Math.abs(t) + (HALF - 900) * Math.abs(t) ** 3);
    const geo = new THREE.PlaneGeometry(2, 2, SEG, SEG).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    const b = this.box;
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    const hx = (b.max.x - b.min.x) / 2, hz = (b.max.z - b.min.z) / 2;

    const heights = new Float32Array(pos.count);
    const dists = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = warp(pos.getX(i)), z = warp(pos.getZ(i));
      // 到校园矩形的有符号距离（里面为负）
      const qx = Math.abs(x - cx) - hx, qz = Math.abs(z - cz) - hz;
      const d = qx > 0 || qz > 0 ? Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) : Math.max(qx, qz);
      let h;
      if (d < 0) {
        h = THREE.MathUtils.lerp(0.9, 1.6, smoothstep(d, -10, 0));    // 藏在校园底座下面
      } else {
        h = 1.6;
        h += smoothstep(d, 20, 700) * 38 * (fbm(x / 420, z / 420) - 0.35);          // 近处缓坡
        h += smoothstep(d, 500, 4500) * 260 * fbm(x / 1600 + 3, z / 1600 - 7, 4);  // 中景丘陵
        const r = Math.hypot(x, z);
        const ring = smoothstep(r, 8000, 12000);       // 雪山在 8~12 公里外环绕，远看高约 15°
        if (ring > 0) {
          const ang = Math.atan2(z, x);
          const tall = 0.65 + 0.7 * fbm(Math.cos(ang) * 2.2 + 11, Math.sin(ang) * 2.2 + 5, 3); // 不同方向山势高低不一
          h += ring * tall * (600 + 2800 * ridge(x / 3200, z / 3200, 4));
        }
      }
      pos.setXYZ(i, x, h, z);
      // 细节贴图只用在近处；远处固定取同一点，避免陡坡上贴图被拉成竖条
      const k = 1 - smoothstep(d, 900, 1400);
      uv.setXY(i, (x / 22) * k, (z / 22) * k);
      heights[i] = h; dists[i] = d;
    }
    geo.computeVertexNormals();

    // 顶点色：草地（近处嫩、远处偏干）→ 陡坡岩石 → 高处积雪（雪山常年有雪，不随季节变）
    const nrm = geo.attributes.normal;
    const col = new Float32Array(pos.count * 3);
    const G1 = new THREE.Color('#5f8f35'), G2 = new THREE.Color('#86a846'), G3 = new THREE.Color('#4f7d34');
    const DRY = new THREE.Color('#9c9a55'), ROCK = new THREE.Color('#6f6a60'), ROCK2 = new THREE.Color('#8b8478');
    const SNOW = new THREE.Color('#eef3f8');
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), h = heights[i], d = dists[i], ny = nrm.getY(i);
      c.copy(G1).lerp(G2, fbm(x / 90, z / 90, 3)).lerp(G3, smoothstep(fbm(x / 500 + 9, z / 500, 3), 0.45, 0.7));
      c.lerp(DRY, clamp(smoothstep(d, 1200, 5000) * 0.55 + (fbm(x / 800, z / 800, 3) - 0.5) * 0.4, 0, 0.7));
      const rock = Math.max(smoothstep(1 - ny, 0.25, 0.45), smoothstep(h, 700, 1300) * 0.9);
      c.lerp(ROCK.clone().lerp(ROCK2, noise2(x / 60, z / 60)), rock);
      const line = 1500 + 500 * (fbm(x / 900, z / 900, 3) - 0.5);
      const snow = smoothstep(h, line, line + 260) * smoothstep(ny, 0.3, 0.6) + smoothstep(h, 2500, 2900);
      c.lerp(SNOW, clamp(snow, 0, 1));
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: grassDetail(), roughness: 0.95, metalness: 0 });
    mat.name = 'terrain';
    patchMaterial(mat, 'grass');      // 草跟着季节变色、冬天积雪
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
    const r = this.radius * 1.02;
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 4 });
    sun.shadow.mapSize.set(mapSize, mapSize);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    sun.shadow.autoUpdate = false;            // 阴影只在光的方向变化时重算
    sun.target.position.set(0, 0, 0);
    this.scene.add(sun, sun.target);
    this.sun = sun;
    this.lightDir = new THREE.Vector3();
  }

  /** 把一组已插值好的参数应用到场景（天气/季节/时间变化时调用）*/
  apply(p) {
    // 光的方向变化超过约 0.3° 才重算阴影，时间播放时不会每帧都重画一遍阴影
    if (p.lightDir.angleTo(this.lightDir) > 0.005 || this.lightDir.lengthSq() === 0) {
      this.lightDir.copy(p.lightDir);
      this.sun.position.copy(p.lightDir).multiplyScalar(this.radius * 2);
      this.sun.shadow.needsUpdate = true;
    }
    this.sun.color.copy(p.lightColor);
    this.sun.intensity = p.lightIntensity;
    this.sun.shadow.intensity = p.shadow;
    this.hemi.intensity = p.hemi;
    this.hemi.color.copy(p.hemiColor);
    this.hemi.groundColor.set('#4a5a32').lerp(p.fogColor, 0.35).multiplyScalar(THREE.MathUtils.lerp(0.25, 1, p.day));
    this.scene.environmentIntensity = p.env;
    this.renderer.toneMappingExposure = p.exposure;

    this.scene.fog.color.copy(p.fogColor);
    this.scene.fog.density = p.fogDensity;

    const u = this.skyU;
    u.sunPosition.value.copy(p.sunDir);
    u.uMoonDir.value.copy(p.sunDir).negate();          // 近似满月：在太阳正对面
    u.turbidity.value = p.turbidity;
    u.rayleigh.value = p.rayleigh;
    u.mieCoefficient.value = p.mie;
    u.cloudCoverage.value = p.cloud;
    u.cloudDensity.value = p.cloudDensity;
    u.uOvercast.value = p.overcast * p.day;           // 夜里不再往雾色上拉，保住星空
    u.uFogColor.value.copy(p.fogColor);
    u.uFog.value = clamp((p.fogDensity - 0.0003) / 0.0012, 0, 1);
    u.uNight.value = smoothstep(-p.sunElevation, -2, 10) * (1 - p.overcast * 0.85);
    u.uGain.value = 0.55;

    fx.uSnow.value = p.snowCover;
    fx.uWet.value = p.wet;
    fx.uDesat.value = p.desat;
    fx.uEmissive.value = p.emissive;
    fx.uTint.value.copy(p.tint);
    fx.uLightTint.value.copy(p.lightTint);
    fx.uNight.value = p.night;
    fx.uIce.value = p.ice;
    vegFx.uVegColor.value.copy(p.vegColor);
    vegFx.uVegMix.value = p.vegMix;
    vegFx.uGrassColor.value.copy(p.grassColor);
    vegFx.uGrassMix.value = p.grassMix;

    // 天色变化到一定程度才重新生成环境反射
    const key = [p.sunDir.x, p.sunDir.y, p.sunDir.z, p.turbidity / 10, p.cloud, p.overcast, p.day];
    if (!this.envKey || key.some((v, i) => Math.abs(v - this.envKey[i]) > 0.01)) {
      this.envKey = key;
      this.envDirty = true;
    }
  }

  /** 天空跟着相机走，永远在最远处 */
  follow(camera) {
    this.sky.position.copy(camera.position);
  }

  /** 每帧渲染前调用；返回 true 表示环境反射还没更新完，需要再画一帧 */
  tick(dt) {
    this.time += dt;
    this.skyU.time.value = this.time;
    this.envWait -= dt;
    if (this.envDirty && this.envWait <= 0) {
      this.envDirty = false;
      this.envWait = 0.25;                       // 最多每秒 4 次
      const u = this.skyU;
      const disc = u.showSunDisc.value;
      u.showSunDisc.value = 0;                   // 太阳圆盘亮度极高，放进反射会出现亮斑
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 100, { size: 128 });
      u.showSunDisc.value = disc;
      this.envRT?.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
    }
    return this.envDirty;
  }
}

// 草地细节贴图：接近白色的细碎明暗，乘在顶点色上，近看不是一片死色
function grassDetail() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#e4e4e4';
  g.fillRect(0, 0, S, S);
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9000; i++) {
    const v = 180 + Math.floor(rand() * 75);
    g.fillStyle = `rgb(${v},${v},${v})`;
    const x = rand() * S, y = rand() * S;
    g.fillRect(x, y, 1 + rand() * 1.5, 2 + rand() * 4);   // 竖向小短线，像草叶
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}
