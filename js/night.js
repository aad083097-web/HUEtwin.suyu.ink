// 夜景：路灯（灯杆、灯泡、光晕、路面光池、离玩家最近几盏的真实光照）和亮窗。
// 数据 js/data/night.json 由 tools/convert-night.mjs 从 Unity 校园漫游的 CSV 转来，坐标是模型坐标（单位：米，+x 东，-z 北）。
// 和 trees.js / grass.js 一样，图层放在模型的缩放与平移之下（attach），所以这里的几何全部按“米”来写。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchMaterial } from './materialFx.js';

const SPOT_COUNT = 3;            // 同时点亮的真实灯光数量（固定个数，着色器不用反复重编译）
const SPOT_INTENSITY = 5;        // 单盏灯强度。Unity 和 three 的光照单位不同，这个值是看画面调的：站在灯下地面不过曝，14 米外回落
const SPOT_RANGE = 33;           // 米
const SPOT_NEAR = 70;            // 只在玩家 70 米内的路灯里挑

const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

// ---------- 地面高度查询：路灯和光池要贴着路面（道路比草地高 25 厘米）----------
/** 收集“朝上的三角面”建立网格索引，返回 (x, z) → 最高的朝上表面高度（模型坐标）。没有则 undefined */
export function createSurfaceHeight(model, accept, minUp = 0.7) {
  model.updateMatrixWorld(true);
  const toModel = model.matrixWorld.clone().invert();
  const CELL = 6, tris = [], cells = new Map();
  const key = (i, j) => (i + 4096) * 8192 + (j + 4096);
  const m = new THREE.Matrix4();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();

  model.traverse((mesh) => {
    if (!mesh.isMesh || !accept(mesh)) return;
    const { position } = mesh.geometry.attributes, index = mesh.geometry.index;
    m.multiplyMatrices(toModel, mesh.matrixWorld);
    const count = index ? index.count : position.count;
    for (let i = 0; i + 2 < count; i += 3) {
      a.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(m);
      b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1).applyMatrix4(m);
      c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2).applyMatrix4(m);
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
      const len = n.length();
      if (len < 1e-9 || n.y / len <= minUp) continue;        // 只要朝上的面（法线与竖直夹角小于约 45°）
      const id = tris.length / 9;
      tris.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      const i0 = Math.floor(Math.min(a.x, b.x, c.x) / CELL), i1 = Math.floor(Math.max(a.x, b.x, c.x) / CELL);
      const j0 = Math.floor(Math.min(a.z, b.z, c.z) / CELL), j1 = Math.floor(Math.max(a.z, b.z, c.z) / CELL);
      for (let ci = i0; ci <= i1; ci++) for (let cj = j0; cj <= j1; cj++) {
        const k = key(ci, cj);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(id);
      }
    }
  });

  const T = Float32Array.from(tris);
  return (x, z) => {
    const list = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return undefined;
    let best;
    for (const id of list) {
      const o = id * 9;
      const ax = T[o], az = T[o + 2], bx = T[o + 3], bz = T[o + 5], cx = T[o + 6], cz = T[o + 8];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      const w = 1 - u - v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      const y = u * T[o + 1] + v * T[o + 4] + w * T[o + 7];
      if (best === undefined || y > best) best = y;
    }
    return best;
  };
}

// ---------- 发光材质：亮窗和灯泡（半透明发光）、路面光池（叠加）----------
const GLOW_VERT = /* glsl */ `
attribute vec4 aTint;
varying vec2 vUv;
varying vec4 vTint;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vTint = aTint;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const GLOW_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uNight;
varying vec2 vUv;
varying vec4 vTint;
#include <fog_pars_fragment>
void main() {
  vec2 border = min(vUv, 1.0 - vUv);
  float edge = smoothstep(0.0, 0.062, min(border.x, border.y));
  float falloff = mix(0.686, 1.07, vUv.y);
  gl_FragColor = vec4(uColor * vTint.rgb * falloff, edge * vTint.a * uNight);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const POOL_VERT = /* glsl */ `
varying vec2 vUv;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const POOL_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uNight, uGain;
varying vec2 vUv;
#include <fog_pars_fragment>
void main() {
  float d = length(vUv * 2.0 - 1.0);
  float amount = (1.0 - smoothstep(0.12, 1.0, d)) * (1.0 - d * 0.4);
  gl_FragColor = vec4(uColor * (amount * uNight * uGain), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // 叠加光在雾里要变淡（朝黑色混合），不是朝雾色
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    gl_FragColor.rgb *= 1.0 - fogFactor;
  #endif
}`;

// 灯光晕：一张柔边圆形贴图
function haloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 31);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 一根路灯（局部坐标：脚在原点，灯臂伸向 +z）：底座、灯杆、灯臂、灯头
function lampGeometry() {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.123, 0.17, 0.72, 8, 1, true).translate(0, 0.36, 0),
    new THREE.CylinderGeometry(0.063, 0.109, 5.88, 8, 1, true).translate(0, 0.7 + 2.94, 0),
    new THREE.BoxGeometry(0.098, 0.084, 1.4).translate(0, 6.55 - 0.036, 0.62),
    new THREE.BoxGeometry(0.42, 0.166, 0.92).translate(0, 6.55, 1.45),
  ]);
}

/** 一批四边形 / 网格的顶点缓冲，最后转成 BufferGeometry */
class Surface {
  constructor() { this.pos = []; this.uv = []; this.tint = []; this.index = []; }
  vertex(x, y, z, u, v, tint = [1, 1, 1, 1]) {
    this.pos.push(x, y, z); this.uv.push(u, v); this.tint.push(...tint);
    return this.pos.length / 3 - 1;
  }
  tri(a, b, c) { if (a >= 0 && b >= 0 && c >= 0) this.index.push(a, b, c); }
  /** 以 center 为中心，u、v 为两条半边向量 */
  quad(center, u, v, tint) {
    const [cx, cy, cz] = center;
    const a = this.vertex(cx - u[0] - v[0], cy - u[1] - v[1], cz - u[2] - v[2], 0, 0, tint);
    this.vertex(cx + u[0] - v[0], cy + u[1] - v[1], cz + u[2] - v[2], 1, 0, tint);
    this.vertex(cx + u[0] + v[0], cy + u[1] + v[1], cz + u[2] + v[2], 1, 1, tint);
    this.vertex(cx - u[0] + v[0], cy - u[1] + v[1], cz - u[2] + v[2], 0, 1, tint);
    this.tri(a, a + 1, a + 2); this.tri(a, a + 2, a + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(this.tint, 4));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/**
 * @param {{lamps:number[][], windows:number[][]}} data night.json
 * @param {(x:number, z:number)=>number|undefined} surfaceAt 地面高度查询（模型坐标）
 */
export function createNight(data, surfaceAt, { mobile = false } = {}) {
  const group = new THREE.Group();
  group.name = 'night';
  const fixtures = new THREE.Group();     // 灯杆：白天也在
  const glow = new THREE.Group();         // 亮窗、灯泡、光晕、光池、真实灯光：只在夜里
  group.add(fixtures, glow);
  const nightU = { value: 0 };            // 所有发光材质共用同一个夜晚强度

  // ---------- 路灯落地：每盏灯找到脚下的路面高度，找不到就跳过 ----------
  const lamps = [];
  for (const [x, z, dx, dz] of data.lamps) {
    const y = surfaceAt(x, z);
    if (y !== undefined) lamps.push({ x, y, z, dx, dz, head: [x + dx * 1.45, y + 6.55, z + dz * 1.45] });
  }

  // 灯杆（实例化）
  const steel = new THREE.MeshStandardMaterial({ color: srgb(0.168, 0.199, 0.201), roughness: 0.52, metalness: 0.24 });
  patchMaterial(steel, 'base');
  const posts = new THREE.InstancedMesh(lampGeometry(), steel, lamps.length);
  const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  lamps.forEach((l, i) => {
    q.setFromAxisAngle(up, Math.atan2(l.dx, l.dz));
    posts.setMatrixAt(i, mat.compose(new THREE.Vector3(l.x, l.y, l.z), q, one));
  });
  posts.frustumCulled = false;
  posts.castShadow = false;
  fixtures.add(posts);

  // 灯泡：灯头下面一块发光的长方形
  const bulbs = new Surface();
  // 路面光池：灯前方 34×28 米，8×8 个顶点贴着路面
  const poolTiles = new Map();
  const GRID = 8;
  const POOL_WIDTH = 34, POOL_LENGTH = 28;
  for (const l of lamps) {
    const side = [-l.dz, 0, l.dx];
    bulbs.quad([l.head[0], l.head[1] - 0.089, l.head[2]], [l.dx * 0.405, 0, l.dz * 0.405], [side[0] * 0.174, 0, side[2] * 0.174]);

    const cx = l.x + l.dx * 4.7, cz = l.z + l.dz * 4.7;
    const tile = `${Math.floor(cx / 145)}:${Math.floor(cz / 145)}`;
    if (!poolTiles.has(tile)) poolTiles.set(tile, new Surface());
    const pools = poolTiles.get(tile);
    const idx = new Array(GRID * GRID).fill(-1);
    for (let gz = 0; gz < GRID; gz++) for (let gx = 0; gx < GRID; gx++) {
      const u = gx / (GRID - 1), v = gz / (GRID - 1);
      const px = cx + side[0] * (u - 0.5) * POOL_WIDTH + l.dx * (v - 0.5) * POOL_LENGTH;
      const pz = cz + side[2] * (u - 0.5) * POOL_WIDTH + l.dz * (v - 0.5) * POOL_LENGTH;
      const y = surfaceAt(px, pz);
      if (y === undefined || Math.abs(y - l.y) > 2.1) continue;     // 台阶、水面、屋顶上不铺光
      idx[gz * GRID + gx] = pools.vertex(px, y + 0.033, pz, u, v);
    }
    for (let gz = 0; gz < GRID - 1; gz++) for (let gx = 0; gx < GRID - 1; gx++) {
      const a = idx[gz * GRID + gx], b = idx[gz * GRID + gx + 1], c = idx[(gz + 1) * GRID + gx + 1], d = idx[(gz + 1) * GRID + gx];
      pools.tri(a, b, c); pools.tri(a, c, d);
    }
  }

  // 亮窗：Unity 数据里每一行是 [中心 xyz, 墙面切向 tx tz, 宽, 高, 明暗]
  const panes = new Surface();
  for (const [x, y, z, tx, tz, w, h, shade] of data.windows) {
    panes.quad([x, y, z], [tx * w * 0.485, 0, tz * w * 0.485], [0, h * 0.485, 0], [0.81 + shade * 0.17, 0.89 + shade * 0.10, 1, shade]);
  }

  const fogUniforms = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  const glowMaterial = (color, extra = {}) => new THREE.ShaderMaterial({
    uniforms: Object.assign(fogUniforms(), { uColor: { value: color }, uNight: nightU }),
    vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true, ...extra,
  });
  const paneMat = glowMaterial(srgb(0.87, 0.93, 1.02), { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const bulbMat = glowMaterial(srgb(1.7, 1.16, 0.66));
  const poolMat = new THREE.ShaderMaterial({
    uniforms: Object.assign(fogUniforms(), { uColor: { value: srgb(0.59, 0.44, 0.26) }, uNight: nightU, uGain: { value: 0.38 } }),
    vertexShader: POOL_VERT, fragmentShader: POOL_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });

  const addMesh = (surface, material, order) => {
    const mesh = new THREE.Mesh(surface.geometry(), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    glow.add(mesh);
    return mesh;
  };
  for (const surface of poolTiles.values()) {
    if (surface.index.length) addMesh(surface, poolMat, 1).frustumCulled = true;
  }
  addMesh(panes, paneMat, 2);
  addMesh(bulbs, bulbMat, 3);

  // 灯泡光晕：每盏灯一个叠加的柔光点
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap((l) => [l.head[0], l.head[1] - 0.12, l.head[2]]), 3));
  const haloMat = new THREE.PointsMaterial({
    map: haloTexture(), color: srgb(1, 0.72, 0.4), size: 1.1, sizeAttenuation: true,
    transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const halo = new THREE.Points(haloGeo, haloMat);
  halo.frustumCulled = false;
  halo.renderOrder = 4;
  glow.add(halo);

  // ---------- 离玩家最近的几盏灯真的照亮周围 ----------
  const spots = [];
  for (let i = 0; i < SPOT_COUNT; i++) {
    const s = new THREE.SpotLight(srgb(1, 0.77, 0.51), 0, 0, THREE.MathUtils.degToRad(62), 0.45, 2);
    s.castShadow = false;
    glow.add(s, s.target);
    spots.push(s);
  }
  let scale = 1;                       // 模型缩放（attach 时才知道）
  let weight = 0, lit = 0, nextUpdate = 0, spotCount = SPOT_COUNT;
  const local = new THREE.Vector3();
  const nearest = [];

  function refreshLights() {
    for (let i = 0; i < spots.length; i++) spots[i].intensity = i < lit ? weight * SPOT_INTENSITY : 0;
  }

  /** 夜晚强度 0~1（白天 0，整个发光层不画） */
  function setWeight(w) {
    if (w > 0.009 && weight <= 0.009) nextUpdate = 0;
    weight = w;
    nightU.value = w;
    haloMat.opacity = 0.6 * w;
    glow.visible = w > 0.009;
    refreshLights();
  }

  function setQuality(level) {
    spotCount = [0, 2, SPOT_COUNT][level];
    spots.forEach((spot, i) => { spot.visible = i < spotCount; });
    nextUpdate = 0;
  }

  /** 每帧调用：每 0.35 秒按相机位置重新挑最近的路灯 */
  function update(camPos, now) {
    if (weight <= 0.009 || !spotCount || now < nextUpdate) return;
    nextUpdate = now + 350;
    local.copy(camPos);
    group.worldToLocal(local);
    nearest.length = 0;
    const limit = SPOT_NEAR * SPOT_NEAR;
    for (let i = 0; i < lamps.length; i++) {
      const l = lamps[i];
      const d2 = (l.head[0] - local.x) ** 2 + (l.head[1] - local.y) ** 2 + (l.head[2] - local.z) ** 2;
      if (d2 > limit) continue;
      let k = nearest.length;
      if (k >= spotCount && d2 >= nearest[k - 1].d2) continue;
      if (k >= spotCount) { nearest.pop(); k--; }
      while (k > 0 && nearest[k - 1].d2 > d2) k--;
      nearest.splice(k, 0, { i, d2 });
    }
    lit = nearest.length;
    nearest.forEach(({ i }, k) => {
      const l = lamps[i], s = spots[k];
      s.position.set(l.head[0], l.head[1] - 0.1, l.head[2]);
      // 朝灯臂外侧偏下照，和 Unity 版一致
      s.target.position.set(l.head[0] + l.dx * 0.68 * 10, l.head[1] - 0.1 - 10, l.head[2] + l.dz * 0.68 * 10);
      s.distance = SPOT_RANGE * scale;
    });
    refreshLights();
  }

  /** 让图层跟着模型一起缩放、平移 */
  function attach(model) {
    group.position.copy(model.position);
    group.scale.copy(model.scale);
    scale = model.scale.x;
    group.updateMatrixWorld(true);
    nextUpdate = 0;
  }

  glow.visible = false;
  return {
    group, setWeight, setQuality, update, attach,
    stats: { lamps: lamps.length, skipped: data.lamps.length - lamps.length, windows: data.windows.length },
  };
}
