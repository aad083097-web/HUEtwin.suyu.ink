// 夜景：路灯（灯杆、灯泡、光晕、路面光池、离玩家最近几盏的真实光照）。
// 数据 js/data/night.json 由 tools/convert-night.mjs 从 Unity 校园漫游的 CSV 转来，坐标是模型坐标（单位：米，+x 东，-z 北）。
// 和 trees.js / grass.js 一样，图层放在模型的缩放与平移之下（attach），所以这里的几何全部按“米”来写。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { patchMaterial } from './materialFx.js';

const DUAL_LAMP_URL = './assets/lamps/inner-ring-dual-arm.glb?v=20261208-3';
const GLOBE_LAMP_URL = './assets/lamps/south-gate-globe-lamp.glb?v=20261208-3';
const AVENUE_LAMP_URL = './assets/lamps/avenue-single-arm.glb?v=20261208-3';
const DECO_LAMP_URL = './assets/lamps/decorative-dual-arm.glb?v=20261208-3';

const SPOT_COUNT = 5;            // 同时点亮的真实灯光数量（固定个数，着色器不用反复重编译）
const SPOT_INTENSITY = 11.5;       // 单盏灯强度（适配 13m 高低双臂路灯，夜晚清晰照亮路面与人物）
const SPOT_RANGE = 48;           // 米
const SPOT_NEAR = 85;            // 只在玩家 85 米内的路灯里挑

const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

// ---------- 地面高度查询：路灯和光池要贴着路面（道路比草地高 25 厘米）----------
// 校园里同一份模型会被十几种查询用到（长草、种树、路灯、铺装判定……）。以前每个查询都自己
// 遍历一遍模型、把三角面复制成一份 Float32Array —— 十几份加起来是几百 MB，手机上直接崩。
// 现在整份模型只建一份索引，各查询只按自己的 accept 过滤，查询时再比各自的高度门槛。
const MIN_UP = .18;          // 索引里保留的最“平”的面；各查询自己的门槛在查询时再筛
const SURFACE_CELL = 8;
// 扩展模型包含 8km 外围背景地形；地面高度查询只覆盖校内及周边，避免远景大三角撑爆手机内存。
const INDEX_MIN_X = -1150, INDEX_MAX_X = 1150;
const INDEX_MIN_Z = -1050, INDEX_MAX_Z = 1050;
const CELL_MIN_I = Math.floor(INDEX_MIN_X / SURFACE_CELL);
const CELL_MAX_I = Math.floor(INDEX_MAX_X / SURFACE_CELL);
const CELL_MIN_J = Math.floor(INDEX_MIN_Z / SURFACE_CELL);
const CELL_MAX_J = Math.floor(INDEX_MAX_Z / SURFACE_CELL);
const surfaceIndexes = new WeakMap();
const surfaceKey = (i, j) => (i + 4096) * 8192 + (j + 4096);

function buildSurfaceIndex(model) {
  const toModel = model.matrixWorld.clone().invert();
  const m = new THREE.Matrix4();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
  const meshes = [], meshIds = new Map(), counts = new Map();
  // 直接写进可增长的定长数组，不再往 JS 数组里 push 几百万个数字（那才是内存大头）
  let capacity = 1 << 15, count = 0;
  let tris = new Float32Array(capacity * 9), ups = new Float32Array(capacity), mids = new Uint32Array(capacity);
  const grow = () => {
    const next = Math.ceil(capacity * 1.6);
    const nextTris = new Float32Array(next * 9); nextTris.set(tris); tris = nextTris;
    const nextUps = new Float32Array(next); nextUps.set(ups); ups = nextUps;
    const nextMids = new Uint32Array(next); nextMids.set(mids); mids = nextMids;
    capacity = next;
  };

  model.traverse(mesh => {
    if (!mesh.isMesh || !mesh.geometry) return;
    const position = mesh.geometry.attributes.position;
    if (!position) return;
    const index = mesh.geometry.index;
    let id = meshIds.get(mesh);
    if (id === undefined) { id = meshes.length; meshes.push(mesh); meshIds.set(mesh, id); }
    m.multiplyMatrices(toModel, mesh.matrixWorld);
    const total = index ? index.count : position.count;
    for (let i = 0; i + 2 < total; i += 3) {
      a.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(m);
      b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1).applyMatrix4(m);
      c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2).applyMatrix4(m);
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
      const len = n.length();
      if (len < 1e-9) continue;
      const up = n.y / len;
      if (up <= MIN_UP) continue;                            // 只留朝上的面（竖直的墙、立面都不进来）
      const triMinX = Math.min(a.x, b.x, c.x), triMaxX = Math.max(a.x, b.x, c.x);
      if (triMaxX < INDEX_MIN_X || triMinX > INDEX_MAX_X) continue;
      const triMinZ = Math.min(a.z, b.z, c.z), triMaxZ = Math.max(a.z, b.z, c.z);
      if (triMaxZ < INDEX_MIN_Z || triMinZ > INDEX_MAX_Z) continue;
      if (count === capacity) grow();
      const o = count * 9;
      tris[o] = a.x; tris[o + 1] = a.y; tris[o + 2] = a.z;
      tris[o + 3] = b.x; tris[o + 4] = b.y; tris[o + 5] = b.z;
      tris[o + 6] = c.x; tris[o + 7] = c.y; tris[o + 8] = c.z;
      ups[count] = up;
      mids[count] = id;
      const i0 = Math.max(CELL_MIN_I, Math.floor(triMinX / SURFACE_CELL));
      const i1 = Math.min(CELL_MAX_I, Math.floor(triMaxX / SURFACE_CELL));
      const j0 = Math.max(CELL_MIN_J, Math.floor(triMinZ / SURFACE_CELL));
      const j1 = Math.min(CELL_MAX_J, Math.floor(triMaxZ / SURFACE_CELL));
      for (let ci = i0; ci <= i1; ci++) for (let cj = j0; cj <= j1; cj++) {
        const k = surfaceKey(ci, cj);
        counts.set(k, (counts.get(k) || 0) + 1);
      }
      count++;
    }
  });

  // 精确大小：多余的容量能还给 GC
  const T = tris.slice(0, count * 9), U = ups.slice(0, count), M = mids.slice(0, count);
  const cells = new Map();
  for (const [k, size] of counts) cells.set(k, { ids: new Int32Array(size), n: 0 });
  for (let id = 0; id < count; id++) {
    const o = id * 9;
    const ax = T[o], az = T[o + 2], bx = T[o + 3], bz = T[o + 5], cx = T[o + 6], cz = T[o + 8];
    const i0 = Math.max(CELL_MIN_I, Math.floor(Math.min(ax, bx, cx) / SURFACE_CELL));
    const i1 = Math.min(CELL_MAX_I, Math.floor(Math.max(ax, bx, cx) / SURFACE_CELL));
    const j0 = Math.max(CELL_MIN_J, Math.floor(Math.min(az, bz, cz) / SURFACE_CELL));
    const j1 = Math.min(CELL_MAX_J, Math.floor(Math.max(az, bz, cz) / SURFACE_CELL));
    for (let ci = i0; ci <= i1; ci++) for (let cj = j0; cj <= j1; cj++) {
      const cell = cells.get(surfaceKey(ci, cj));
      if (cell && cell.n < cell.ids.length) cell.ids[cell.n++] = id;
    }
  }
  return { meshes, tris: T, ups: U, mids: M, cells };
}

function surfaceIndexFor(model) {
  model.updateMatrixWorld(true);
  const e = model.matrixWorld.elements;
  const signature = e[0] + ',' + e[5] + ',' + e[12] + ',' + e[13] + ',' + e[14];
  const cached = surfaceIndexes.get(model);
  if (cached && cached.signature === signature) return cached;
  const index = buildSurfaceIndex(model);
  index.signature = signature;
  surfaceIndexes.set(model, index);
  return index;
}

/** 收集“朝上的三角面”建立网格索引，返回 (x, z) → 最高的朝上表面高度（模型坐标）。没有则 undefined */
export function createSurfaceHeight(model, accept, minUp = 0.7) {
  const { meshes, tris: T, ups: U, mids: M, cells } = surfaceIndexFor(model);
  const accepted = new Uint8Array(meshes.length);
  let acceptedCount = 0;
  for (let id = 0; id < meshes.length; id++) if (accept(meshes[id])) { accepted[id] = 1; acceptedCount++; }
  if (!acceptedCount) return () => undefined;
  return (x, z, maxHeight = Infinity) => {
    const cell = cells.get(surfaceKey(Math.floor(x / SURFACE_CELL), Math.floor(z / SURFACE_CELL)));
    if (!cell) return undefined;
    let best;
    const ids = cell.ids;
    for (let k = 0; k < cell.n; k++) {
      const id = ids[k];
      if (!accepted[M[id]] || U[id] <= minUp) continue;
      const o = id * 9;
      const ax = T[o], az = T[o + 2], bx = T[o + 3], bz = T[o + 5], cx = T[o + 6], cz = T[o + 8];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      const w = 1 - u - v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      const y = u * T[o + 1] + v * T[o + 4] + w * T[o + 7];
      if (y <= maxHeight && (best === undefined || y > best)) best = y;
    }
    return best;
  };
}

// ---------- 发光材质：灯泡（半透明发光）和路面光池（叠加）----------
const GLOW_VERT = /* glsl */ `
varying vec2 vUv;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const GLOW_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uNight;
varying vec2 vUv;
#include <fog_pars_fragment>
void main() {
  vec2 border = min(vUv, 1.0 - vUv);
  float edge = smoothstep(0.0, 0.062, min(border.x, border.y));
  float falloff = mix(0.686, 1.07, vUv.y);
  gl_FragColor = vec4(uColor * falloff, edge * uNight);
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
  // 柔边、中心不糊成一片：指数衰减比线性 + smoothstep 更接近真实灯具配光
  float amount = pow(1.0 - smoothstep(0.04, 1.0, d), 1.35) * (1.0 - d * 0.25);
  if (amount <= 0.001) discard;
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

function simpleLampGeometry(style) {
  const parts=[];
  const amber=0xb99a55, steel=0x7d8588, glass=0xd6cfa9;
  function add(geometry, hex) {
    const color=new THREE.Color(hex);
    const count=geometry.attributes.position.count;
    const colors=new Float32Array(count*3);
    for (let i=0;i<count;i++) color.toArray(colors,i*3);
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
    parts.push(geometry);
  }
  const heights={single:6.55,dual:8.2,globe:8.85,avenue:5.4,deco:7.47};
  const height=heights[style];
  const finial=style==='globe'||style==='deco';
  const top=height-(style==='globe'?1.3:.22);
  add(new THREE.CylinderGeometry(.065,.108,top,5,1,true).translate(0,top*.5,0),steel);
  add(new THREE.CylinderGeometry(.11,.19,.35,5,1).translate(0,.175,0),steel);
  const up=new THREE.Vector3(0,1,0);
  const a=new THREE.Vector3(), b=new THREE.Vector3(), axis=new THREE.Vector3();
  const q=new THREE.Quaternion();
  function arm(x,y,z,rootY) {
    a.set(0,rootY,0);
    b.set(x,y,z);
    axis.subVectors(b,a);
    const length=axis.length();
    q.setFromUnitVectors(up,axis.normalize());
    add(new THREE.CylinderGeometry(.041,.071,length,4,1,true)
      .applyQuaternion(q).translate(...a.lerp(b,.5).toArray()),finial?amber:steel);
  }
  function head(x,y,z,rootY) {
    arm(x,y,z,rootY);
    if (finial) {
      // Use the indexed form to match the post and arm geometries.
      const bulb=new THREE.SphereGeometry(style==='globe'?.17:.20,5,3).translate(x,y+.08,z);
      add(bulb,glass);
    } else {
      add(new THREE.BoxGeometry(.26,.12,.42).translate(x,y,z),glass);
    }
  }
  if (style==='globe') {
    add(new THREE.CylinderGeometry(.19,.12,.48,5,1).translate(0,top+.18,0),amber);
    head(0,height-.20,0,top);
    for (let i=0;i<5;i++) {
      const angle=i*Math.PI*2/5;
      head(Math.cos(angle)*.62,height-.60,Math.sin(angle)*.62,top);
    }
  } else if (style==='dual') {
    head(0,8.17,.9,7.68);
    head(0,6.19,-.9,5.68);
  } else if (style==='deco') {
    head(-1.03,7.38,0,6.69);
    head(1.03,7.38,0,6.69);
  } else {
    head(0,style==='avenue'?5.29:6.55,style==='avenue'?.72:1.45,top-.10);
  }
  const mesh=mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return mesh;
}

/** 一批四边形 / 网格的顶点缓冲，最后转成 BufferGeometry */
class Surface {
  constructor() { this.pos = []; this.uv = []; this.index = []; }
  vertex(x, y, z, u, v) {
    this.pos.push(x, y, z); this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }
  tri(a, b, c) { if (a >= 0 && b >= 0 && c >= 0) this.index.push(a, b, c); }
  /** 以 center 为中心，u、v 为两条半边向量 */
  quad(center, u, v) {
    const [cx, cy, cz] = center;
    const a = this.vertex(cx - u[0] - v[0], cy - u[1] - v[1], cz - u[2] - v[2], 0, 0);
    this.vertex(cx + u[0] - v[0], cy + u[1] - v[1], cz + u[2] - v[2], 1, 0);
    this.vertex(cx + u[0] + v[0], cy + u[1] + v[1], cz + u[2] + v[2], 1, 1);
    this.vertex(cx - u[0] + v[0], cy - u[1] + v[1], cz - u[2] + v[2], 0, 1);
    this.tri(a, a + 1, a + 2); this.tri(a, a + 2, a + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/**
 * @param {{lamps:number[][]}} data night.json
 * @param {(x:number, z:number)=>number|undefined} surfaceAt 地面高度查询（模型坐标）
 */
export function createNight(data, surfaceAt, { mobile = false, lampGround = surfaceAt, renderView, headAllowed } = {}) {
  const group = new THREE.Group();
  group.name = 'night';
  const fixtures = new THREE.Group();     // 灯杆：白天也在
  const glow = new THREE.Group();         // 灯泡、光晕、光池、真实灯光：只在夜里
  group.add(fixtures, glow);
  const nightU = { value: 0 };            // 所有发光材质共用同一个夜晚强度

  // ---------- 路灯落地：每盏灯找到脚下的路面高度，找不到就跳过 ----------
  const lamps = [];
  for (const [x, z, dx, dz, id, height=6.55, style='single', custom] of data.lamps) {
    // 去掉南门广场及入口区域路灯
    if (Math.abs(x) < 95 && z > 460) continue;
    const y = custom?.y ?? lampGround(x, z);
    if (y === undefined) continue;
    const isDual = style === 'dual';
    const isGlobe = style === 'globe';
    const isAvenue = style === 'avenue';
    const isDeco = style === 'deco';
    const dualScale = isDual ? height / 8.2 : isGlobe ? height / 8.85 : isAvenue ? height / 5.4 : isDeco ? height / 7.47 : 1;
    const head = isDual
      ? [x + dx * 0.9 * dualScale, y + 8.17 * dualScale, z + dz * 0.9 * dualScale]
      : isGlobe
        ? [x, y + 8.45 * dualScale, z]
        : isAvenue
          ? [x + dx * 0.72 * dualScale, y + 5.29 * dualScale, z + dz * 0.72 * dualScale]
          : isDeco
            ? [x - dz * 1.03 * dualScale, y + 7.38 * dualScale, z + dx * 1.03 * dualScale]
            : [x + dx * 1.45, y + height, z + dz * 1.45];
    const lowHead = isDual
      ? [x - dx * 0.9 * dualScale, y + 6.19 * dualScale, z - dz * 0.9 * dualScale]
      : isDeco
        ? [x + dz * 1.03 * dualScale, y + 7.38 * dualScale, z - dx * 1.03 * dualScale]
        : null;
    if (!custom?.lenses && headAllowed && (!headAllowed(head[0],head[2]) || (lowHead && !headAllowed(lowHead[0],lowHead[2])))) continue;
    lamps.push({ x, y, z, dx, dz, id, height, style: isDual||isGlobe||isAvenue||isDeco?style:'single', dualScale, head: custom?.lenses?.[0]?.position ?? head, lowHead, lenses: custom?.lenses, flood: custom?.flood, hidden: Boolean(custom && !custom.fallback) });
  }

  // 灯杆（实例化）
  // 灯杆本身要有一点自发光，否则夜里只剩一团黑，看着像灯头浮在树丛上
  const steel = new THREE.MeshStandardMaterial({ color: srgb(0.168, 0.199, 0.201), roughness: 0.52, metalness: 0.24, emissive: new THREE.Color(0.052, 0.058, 0.062) });
  patchMaterial(steel, 'base');
  const fixturesByStyle = new Map();
  for (const lamp of lamps) {
    if (lamp.hidden) continue;
    if (!fixturesByStyle.has(lamp.style)) fixturesByStyle.set(lamp.style, []);
    fixturesByStyle.get(lamp.style).push(lamp);
  }
  const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const center = new THREE.Vector3(), bounds = new THREE.Box3();
  const radius = new THREE.Vector3();
  const models = new Map();
  const lowModels = new Map();
  let revision = 0, oldRevision = -1, oldView = -1;
  let detailDistance = 38;
  const lowMaterial = renderView ? new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:.81,emissive:new THREE.Color(.025,.027,.03),
  }) : null;
  if (lowMaterial) {
    patchMaterial(lowMaterial,'base');
    for (const [style,list] of fixturesByStyle) {
      const mesh=new THREE.InstancedMesh(simpleLampGeometry(style),lowMaterial,list.length);
      mesh.name='路灯简模 · '+style;
      mesh.count=0;
      mesh.frustumCulled=false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const transforms=fixtureTransforms(style,list);
      lowModels.set(style,{mesh,transforms});
      fixtures.add(mesh);
    }
  }
  function fixtureTransforms(style,list) {
    return list.map(l=>{
      pos.set(l.x,l.y,l.z);
      q.setFromAxisAngle(up,Math.atan2(l.dx,l.dz));
      if (style==='single') one.set(1,l.height/6.55,1);
      else one.setScalar(l.dualScale);
      return new THREE.Matrix4().compose(pos,q,one);
    });
  }

  function configure(style, geometry, material) {
    const list = fixturesByStyle.get(style);
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    mesh.name='路灯细模 · '+style;
    mesh.frustumCulled = !renderView;
    const transforms=lowModels.get(style)?.transforms ?? fixtureTransforms(style,list);
    if (renderView) {
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    } else {
      for (let i=0;i<list.length;i++) mesh.setMatrixAt(i,list[i].hidden ? mat.makeScale(0,0,0) : transforms[i]);
      mesh.instanceMatrix.needsUpdate = true;
    }
    fixtures.add(mesh);
    models.set(style,{mesh,transforms});
    revision++;
  }

  if (fixturesByStyle.has('single')) configure('single',lampGeometry(),steel);
  for (const [style,url,side,roughness,metalness,description] of [
    ['dual',DUAL_LAMP_URL,THREE.FrontSide,.45,.28,'双臂路灯'],
    ['globe',GLOBE_LAMP_URL,THREE.FrontSide,.38,.32,'多球景观灯'],
    ['avenue',AVENUE_LAMP_URL,THREE.DoubleSide,.44,.28,'单臂道路灯'],
    ['deco',DECO_LAMP_URL,THREE.DoubleSide,.42,.30,'装饰双臂灯'],
  ]) {
    if (!fixturesByStyle.has(style)) continue;
    const material = new THREE.MeshStandardMaterial({vertexColors:true,roughness,metalness,side,
      emissive:new THREE.Color(.052,.058,.062)});
    patchMaterial(material,'base');
    new GLTFLoader().load(url,gltf=>{
      let geometry;
      gltf.scene.traverse(o=>{if (o.isMesh&&!geometry) geometry=o.geometry;});
      if (geometry) configure(style,geometry,material);
    },undefined,error=>console.warn(`[night] ${description}模型加载失败`,error));
  }

  function hidePost(id) {
    const lamp = lamps.find(item=>item.id===id);
    if (!lamp) return;
    lamp.hidden = true;
    revision++;
    const batch = models.get(lamp.style);
    if (!renderView && batch) {
      batch.mesh.setMatrixAt(fixturesByStyle.get(lamp.style).indexOf(lamp),mat.makeScale(0,0,0));
      batch.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  renderView?.(view=>{
    if (oldView===view.version && oldRevision===revision) return;
    oldView=view.version;
    oldRevision=revision;
    const worldScale=group.scale.x;
    const detailRange2=(detailDistance*worldScale)**2;
    for (const [style,list] of fixturesByStyle) {
      const batch=models.get(style), coarse=lowModels.get(style);
      coarse.mesh.count=0;
      if (batch) batch.mesh.count=0;
      for (let i=0;i<list.length;i++) {
        const l=list[i];
        if (l.hidden) continue;
        center.set(l.x,l.y+l.height*.5,l.z).applyMatrix4(group.matrixWorld);
        const d2=center.distanceToSquared(view.eye);
        radius.set(2.7,l.height*.61,2.7).multiplyScalar(worldScale);
        bounds.min.copy(center).sub(radius); bounds.max.copy(center).add(radius);
        if (!view.frustum.intersectsBox(bounds) || view.occluded(bounds)) continue;
        const target=batch && d2<detailRange2 ? batch : coarse;
        target.mesh.setMatrixAt(target.mesh.count++,target.transforms[i]);
      }
      if (batch?.mesh.count) uploadFixture(batch.mesh);
      if (coarse.mesh.count) uploadFixture(coarse.mesh);
    }
  });
  function uploadFixture(mesh) {
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0,mesh.count*16);
    mesh.instanceMatrix.needsUpdate=true;
  }

  // 灯泡：灯头下面一块发光的长方形
  const bulbs = new Surface();
  // 路面光池：灯前方 24×20 米，8×8 个顶点贴着铺装面
  // 原来是 34×28 米，比灯间距还大，十几盏灯的光斑叠成一片、草地和树冠全被照亮，
  // 路缘处又因为顶点被跳过而切出直边 —— 看着就是"地面上一块块硬边亮斑"。
  const poolTiles = new Map();
  const GRID = renderView ? 5 : 8;
  const POOL_WIDTH = 28, POOL_LENGTH = 24;
  for (const l of lamps) {
    const [beamX, beamZ] = l.flood ?? [l.dx,l.dz];
    const side = [-l.dz, 0, l.dx];
    if (l.lenses && !l.lenses.length) continue;
    if (!l.lenses && l.lowHead) {
      const ds = l.dualScale || 1;
      bulbs.quad([l.head[0], l.head[1] - 0.04 * ds, l.head[2]], [l.dx * 0.22 * ds, 0, l.dz * 0.22 * ds], [side[0] * 0.09 * ds, 0, side[2] * 0.09 * ds]);
      bulbs.quad([l.lowHead[0], l.lowHead[1] - 0.04 * ds, l.lowHead[2]], [l.dx * 0.18 * ds, 0, l.dz * 0.18 * ds], [side[0] * 0.07 * ds, 0, side[2] * 0.07 * ds]);
    } else if (!l.lenses && l.style === 'globe') {
      const ds = l.dualScale || 1;
      bulbs.quad([l.head[0], l.head[1] - 0.12 * ds, l.head[2]], [0.55 * ds, 0, 0], [0, 0, 0.55 * ds]);
    } else if (!l.lenses && l.style === 'avenue') {
      const ds = l.dualScale || 1;
      bulbs.quad([l.head[0], l.head[1] - 0.03 * ds, l.head[2]], [l.dx * 0.20 * ds, 0, l.dz * 0.20 * ds], [side[0] * 0.09 * ds, 0, side[2] * 0.09 * ds]);
    } else if (!l.lenses) {
      const offset = .089 * l.height / 6.55;
      bulbs.quad([l.head[0], l.head[1] - offset, l.head[2]], [l.dx * 0.405, 0, l.dz * 0.405], [side[0] * 0.174, 0, side[2] * 0.174]);
    }

    const poolOff = l.flood ? 26 : (l.lenses || l.style === 'deco' || l.style === 'globe') ? 0 : 4.7;
    const cx = l.x + beamX * poolOff, cz = l.z + beamZ * poolOff;
    const width = l.flood ? 54 : POOL_WIDTH, length = l.flood ? 64 : POOL_LENGTH;
    const grid = l.flood ? 13 : GRID;
    const tile = `${Math.floor(cx / 145)}:${Math.floor(cz / 145)}`;
    if (!poolTiles.has(tile)) poolTiles.set(tile, new Surface());
    const pools = poolTiles.get(tile);
    const idx = new Array(grid * grid).fill(-1);
    for (let gz = 0; gz < grid; gz++) for (let gx = 0; gx < grid; gx++) {
      const u = gx / (grid - 1), v = gz / (grid - 1);
      const px = cx + -beamZ * (u - 0.5) * width + beamX * (v - 0.5) * length;
      const pz = cz + beamX * (u - 0.5) * width + beamZ * (v - 0.5) * length;
      // 光斑只按半径衰减。草坪与地砖齐平，不用高度差切掉整片光。
      const y = surfaceAt(px, pz);
      const ground = y !== undefined && Math.abs(y - l.y) <= .9 ? y : l.y;
      idx[gz * grid + gx] = pools.vertex(px, ground + .055, pz, u, v);
    }
    for (let gz = 0; gz < grid - 1; gz++) for (let gx = 0; gx < grid - 1; gx++) {
      const a = idx[gz * grid + gx], b = idx[gz * grid + gx + 1], c = idx[(gz + 1) * grid + gx + 1], d = idx[(gz + 1) * grid + gx];
      pools.tri(a, b, c); pools.tri(a, c, d);
    }
  }

  const fogUniforms = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  const bulbMat = new THREE.ShaderMaterial({
    uniforms: Object.assign(fogUniforms(), { uColor: { value: srgb(2.4, 1.75, 1.05) }, uNight: nightU }),
    vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
  });
  const poolMat = new THREE.ShaderMaterial({
    uniforms: Object.assign(fogUniforms(), { uColor: { value: srgb(0.74, 0.55, 0.31) }, uNight: nightU, uGain: { value: 0.80 } }),
    vertexShader: POOL_VERT, fragmentShader: POOL_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12,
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
  addMesh(bulbs, bulbMat, 3);

  // 灯泡光晕：每盏灯一个叠加的柔光点（高低双臂两颗灯头、多球景观灯冠部环绕发光）
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap((l) => {
    if (l.lenses) return l.lenses.flatMap(lens => lens.position);
    if (l.lowHead) return [l.head[0], l.head[1] - 0.08, l.head[2], l.lowHead[0], l.lowHead[1] - 0.08, l.lowHead[2]];
    if (l.style === 'globe') {
      const ds = l.dualScale || 1, r = 0.65 * ds, hy = l.y + 8.2 * ds;
      const pts = [l.x, l.y + 8.65 * ds, l.z];
      for (let k = 0; k < 6; k++) {
        const a = k * Math.PI / 3;
        pts.push(l.x + Math.cos(a) * r, hy, l.z + Math.sin(a) * r);
      }
      return pts;
    }
    return [l.head[0], l.head[1] - 0.12, l.head[2]];
  }), 3));
  const haloMat = new THREE.PointsMaterial({
    map: haloTexture(), color: srgb(1, 0.78, 0.46), size: 2.2, sizeAttenuation: true,
    transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const halo = new THREE.Points(haloGeo, haloMat);
  halo.frustumCulled = false;
  halo.renderOrder = 4;
  glow.add(halo);

  // ---------- 离玩家最近的几盏灯真的照亮周围 ----------
  const spots = [];
  for (let i = 0; i < SPOT_COUNT; i++) {
    const s = new THREE.SpotLight(srgb(1, 0.80, 0.54), 0, 0, THREE.MathUtils.degToRad(68), 0.45, 1.55);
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
  const warmLens = srgb(1.25, 1.03, .72);
  function setWeight(w) {
    if (w > 0.009 && weight <= 0.009) nextUpdate = 0;
    weight = w;
    nightU.value = w;
    haloMat.opacity = 0.85 * w;
    for (const lamp of lamps) for (const lens of lamp.lenses ?? []) {
      lens.material.emissive.copy(lens.base).lerp(warmLens, w);
    }
    glow.visible = w > 0.009;
    refreshLights();
  }

  function setScenery(profile) {
    const distance=profile.lampDetail*(mobile?.82:1);
    if (distance===detailDistance) return;
    detailDistance=distance;
    revision++;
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
      if (l.lenses && !l.lenses.length) continue;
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
      const [dx,dz] = l.flood ?? [l.dx,l.dz];
      const reach = l.flood ? 30 : 6.8;
      s.target.position.set(l.head[0] + dx * reach, l.y, l.head[2] + dz * reach);
      s.angle = THREE.MathUtils.degToRad(l.flood ? 48 : 68);
      s.distance = (l.flood ? 78 : SPOT_RANGE) * scale;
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
    group, hidePost, setWeight, setQuality, setScenery, update, attach,
    // 灯杆位置（模型本地米）：校园物理要给每根杆子补一个圆柱碰撞体，
    // 否则人直接穿过灯杆（截图里杆子从头到脚穿过角色）。
    lamps,
    stats: { lamps: lamps.length, skipped: data.lamps.length - lamps.length },
  };
}
