// 地面：一张同心圆盘网格（极坐标），从校园一直铺到天边（半径 26000 单位 ≈ 45 公里，远处完全融进雾里）。
// 高度只有几米的缓起伏（noise.js 的 plainHeight），没有山；颜色靠顶点色画出农田拼块、林带，远看是一望无际的平原。
import * as THREE from 'three';
import { fbm, noise2, smooth, plainHeight, MOUNTAIN_START } from './noise.js';
import { cityK, anyVillageK, wheatK } from './landuse.js';

const { clamp } = THREE.MathUtils;

/** 到校园矩形的有符号距离（里面为负），地形高度和贴图淡出都要用它 */
export function campusDistance(box) {
  const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
  const hx = (box.max.x - box.min.x) / 2, hz = (box.max.z - box.min.z) / 2;
  return (x, z) => {
    const qx = Math.abs(x - cx) - hx, qz = Math.abs(z - cz) - hz;
    return qx > 0 || qz > 0 ? Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) : Math.max(qx, qz);
  };
}

// ---------- 东边的海：海岸线朝西凹出一个海湾 ----------
export const SEA_LEVEL = 2.4;              // 海平面（场景单位）
export const COAST_BASE = 1300;            // 海岸基准位置（校园东缘约 +500）
/** 每个 z 上的海岸线 x：中间内凹成海湾，外加一点缓弯，避免一条死直线 */
export function coastX(z) {
  return COAST_BASE - 470 * Math.exp(-(((z - 250) / 780) ** 2)) + 130 * Math.sin(z / 1500 + 1.1);
}
/** 0 = 陆地，1 = 已经是海床 */
export function seaMix(x, z) {
  return smooth(x, coastX(z) - 20, coastX(z) + 300);
}

/** 地面高度（场景单位）：校园里面藏在底座下面，外面是缓坡平原；东边越靠近海越沉到海平面以下 */
function terrainHeight(x, z, d) {
  if (d < 0) return THREE.MathUtils.lerp(-0.65, -0.07, smooth(d, -10, 0));
  const plain = plainHeight(x, z, d);
  const sea = seaMix(x, z);
  return sea > 0.0005 ? THREE.MathUtils.lerp(plain, -16, sea) : plain;
}

export const PLAIN_RADIUS = 26000;

// 半径方向的分段：[终点半径, 格数]，从圆心累积。越靠近校园越密（农田拼块的边缘要看得清），远处很粗（反正在雾里）。
const PLAN = [
  [300, 8],
  [2500, 90],
  [8000, 50],
  [MOUNTAIN_START, 18],
  [22000, 170],               // 太行山带：格子约 80 单位，山脊棱线才画得清
  [PLAIN_RADIUS, 30],
];

// 顶点色：近处草地 → 远处农田拼块（黄、绿、褐几种）+ 林带（成片深绿）+ 偏干的草色
const G1 = new THREE.Color('#5f8f35'), G2 = new THREE.Color('#86a846'), G3 = new THREE.Color('#4f7d34');
const DRY = new THREE.Color('#9c9a55');
const FOREST = new THREE.Color('#2f5528'), FOREST2 = new THREE.Color('#436b30');
const FIELD = ['#c8bb64', '#8fae4a', '#a58a52', '#6f9a3c', '#b7a85a', '#7ea443'].map((c) => new THREE.Color(c));
const WHEAT = ['#7aa843', '#8bb64a', '#9bc055', '#6e9a3a', '#a5bb58', '#b9b45c'].map((c) => new THREE.Color(c));
const VILLAGE_GROUND = new THREE.Color('#8a8272'), CITY_GROUND = new THREE.Color('#7b7b78');
const SAND = new THREE.Color('#d9c9a4'), SEABED = new THREE.Color('#4a6b63');
const ROCK = new THREE.Color('#5a5249'), ROCK2 = new THREE.Color('#7d7565'), ROCK3 = new THREE.Color('#3a332c');
const PINE = new THREE.Color('#25402a'), SNOW = new THREE.Color('#eef3f8');
const tmp = new THREE.Color(), forestTmp = new THREE.Color(), rockTmp = new THREE.Color();

function hash(a, b) { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }

function vertexColor(out, i, x, z, d, h, ny) {
  tmp.copy(G1).lerp(G2, fbm(x / 90, z / 90, 3)).lerp(G3, smooth(fbm(x / 500 + 9, z / 500, 3), 0.45, 0.7));
  tmp.lerp(DRY, clamp(smooth(d, 1200, 6000) * 0.5 + (fbm(x / 800, z / 800, 3) - 0.5) * 0.35, 0, 0.7));

  const plain = smooth(d, 150, 700);
  if (plain > 0.001) {
    // 农田：每块约 400×300 米（230×170 单位）的矩形，颜色随机
    const fx = Math.floor(x / 230), fz = Math.floor(z / 170);
    const hv = hash(fx, fz);
    const city = cityK(x, z), village = anyVillageK(x, z), wheat = wheatK(x, z);
    // 麦田：绿色拼块（冬小麦），偶有翻耕的褐色地块；其它地方是杂色农田
    const crop = wheat > 0.3 ? WHEAT[Math.floor(hv * WHEAT.length)] : FIELD[Math.floor(hv * FIELD.length)];
    const patch = smooth(fbm(x / 1500 + 40, z / 1500, 3), 0.3, 0.45) * smooth(d, 350, 1100);
    tmp.lerp(crop, plain * Math.max(patch, wheat * 0.9) * (0.6 + 0.35 * hash(fz + 3, fx)));
    // 麦田里的垄：东西向细条纹（近处才看得出，远处平均掉）
    tmp.multiplyScalar(1 + wheat * 0.07 * Math.sin(z / 2.2) * (1 - smooth(d, 600, 2500)));
    // 林带：成片的深绿，边缘不规则
    const wood = smooth(fbm(x / 340 - 15, z / 340 + 6, 4), 0.56, 0.65) * (1 - city);
    forestTmp.copy(FOREST).lerp(FOREST2, fbm(x / 28, z / 28, 2));
    tmp.lerp(forestTmp, plain * wood * 0.9);
    // 村庄和市区：地面换成灰褐色（房子由 city.js 另外摆上去）
    tmp.lerp(VILLAGE_GROUND, plain * village * 0.85);
    tmp.lerp(CITY_GROUND, plain * city * 0.9);
    tmp.multiplyScalar(0.94 + 0.12 * noise2(x / 14, z / 14));
  }
  // 东边海岸：沙滩在海平面以上的那一条岸边，再往外是海床（被海面盖住，只留浅滩透色）
  const shore = coastX(z);
  if (x > shore - 220) {
    const beach = smooth(x, shore - 190, shore - 20) * (1 - smooth(x, shore + 30, shore + 260));
    if (beach > .002) tmp.lerp(SAND, beach * .92);
    if (x > shore + 40) tmp.lerp(SEABED, smooth(x, shore + 40, shore + 420));
  }
  // 太行山：山脚针叶林 → 岩石（带岩层条纹）→ 高处积雪
  const hm = h;
  if (hm > 25) {
    const rockK = smooth(hm, 120, 420) * 0.95 + smooth(1 - ny, 0.2, 0.42);
    const fine = noise2(x / 70, z / 70), coarse = noise2(x / 380 + 50, z / 380 - 20);
    rockTmp.copy(ROCK).lerp(ROCK2, fine).lerp(ROCK3, smooth(coarse, 0.4, 0.75) * 0.7);
    rockTmp.multiplyScalar(0.8 + 0.4 * (Math.sin(hm / 34 + noise2(x / 300, z / 300) * 6) * 0.5 + 0.5));
    forestTmp.copy(FOREST).lerp(PINE, fbm(x / 90, z / 90, 3));
    tmp.lerp(forestTmp, smooth(hm, 25, 120) * (1 - smooth(hm, 380, 650)));
    tmp.lerp(rockTmp, clamp(rockK, 0, 1));
    tmp.lerp(SNOW, clamp(smooth(hm, 1050, 1250) * smooth(ny, 0.3, 0.6), 0, 0.9));
  }
  out[i * 3] = tmp.r; out[i * 3 + 1] = tmp.g; out[i * 3 + 2] = tmp.b;
}

export function createTerrain(box, { mobile = false } = {}) {
  const distance = campusDistance(box);
  // This backdrop never carries collision. Reserve the dense sampling for the
  // campus GLB and keep the distant fields and mountain silhouette coarse.
  const k = mobile ? .26 : .34;
  const A = mobile ? 96 : 144;

  const radii = [0];
  let prev = 0;
  for (const [end, steps] of PLAN) {
    const n = Math.max(1, Math.round(steps * k));
    for (let s = 1; s <= n; s++) radii.push(prev + (end - prev) * (s / n));
    prev = end;
  }
  const N = radii.length - 1;                          // 不含圆心的环数
  const vertexCount = 1 + N * A;

  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(vertexCount * 3);
  const dists = new Float32Array(vertexCount);

  const put = (i, x, z) => {
    const d = distance(x, z);
    positions[i * 3] = x; positions[i * 3 + 1] = terrainHeight(x, z, d); positions[i * 3 + 2] = z;
    // 细节贴图只用在近处；远处固定取同一点，避免远处贴图缩成噪点
    const kk = 1 - smooth(d, 900, 1400);
    uvs[i * 2] = (x / 22) * kk; uvs[i * 2 + 1] = (z / 22) * kk;
    dists[i] = d;
  };
  put(0, 0, 0);
  for (let ri = 0; ri < N; ri++) {
    const r = radii[ri + 1];
    for (let a = 0; a < A; a++) {
      const th = (a / A) * Math.PI * 2;
      put(1 + ri * A + a, r * Math.cos(th), r * Math.sin(th));
    }
  }

  const index = [];
  // x = r·cosθ, z = r·sinθ：θ 增大时从上往下看是顺时针，三角形按“角度减小”的顺序排，法线才朝上
  for (let a = 0; a < A; a++) index.push(0, 1 + ((a + 1) % A), 1 + a);
  for (let ri = 0; ri < N - 1; ri++) {
    const base = 1 + ri * A, next = base + A;
    for (let a = 0; a < A; a++) {
      const a1 = (a + 1) % A;
      index.push(base + a, next + a1, next + a, base + a, base + a1, next + a1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(vertexCount > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1));
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  for (let i = 0; i < vertexCount; i++) {
    vertexColor(colors, i, positions[i * 3], positions[i * 3 + 2], dists[i], positions[i * 3 + 1], nrm.getY(i));
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  return geo;
}

/** 草地细节贴图：接近白色的细碎明暗，乘在顶点色上，近看不是一片死色 */
export function grassDetail() {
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
