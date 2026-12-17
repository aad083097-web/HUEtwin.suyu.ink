// 地形用的确定性噪声（纯 JS，不依赖 three，启动时算一次）。

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function noise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm(x, z, oct = 5) {
  let v = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { v += a * noise2(x, z); n += a; x = x * 2.03 + 17.1; z = z * 2.03 - 9.4; a *= 0.5; }
  return v / n;
}

// ---------- 地形高度（场景单位，1 单位 ≈ 1.74 米）----------
/** 校园周围的平原：只有几米的缓起伏，一直铺到天边。d：到校园矩形的有符号距离 */
export function plainHeight(x, z, d) {
  let h = -0.07;
  h += smooth(d, 20, 700) * 9 * (fbm(x / 420, z / 420) - 0.35);                // 近处的缓坡
  h += smooth(d, 500, 4500) * 14 * (fbm(x / 1800 + 3, z / 1800 - 7, 3) - 0.35); // 远处极缓的起伏
  return h + taihang(x, z);
}

/** 脊状噪声：山脊尖、山谷圆，像真的山脉。oct 越大，山脊上的小棱线越多 */
export function ridge(x, z, oct = 6) {
  let v = 0, a = 0.5, n = 0, w = 1;
  for (let i = 0; i < oct; i++) {
    let r = 1 - Math.abs(noise2(x, z) * 2 - 1);
    r *= r * w; w = clamp(r * 1.6, 0, 1);
    v += a * r; n += a; x = x * 2.1 + 5.3; z = z * 2.1 - 3.7; a *= 0.5;
  }
  return v / n;
}

/** 太行山：西边一条走向北偏东 11° 的多层山脉（近麓丘陵 + 主脊峰峦 + 远峰剪影）。u = 往西的距离，v = 沿山脉的位置 */
export const MOUNTAIN_START = 8500;
export function taihang(x, z) {
  const A = 0.2, u = -x * Math.cos(A) - z * Math.sin(A), v = x * Math.sin(A) - z * Math.cos(A);
  const rise = smooth(u, MOUNTAIN_START, 13200);
  if (rise <= 0) return 0;
  const lat = 1 - smooth(Math.abs(v + 1500), 11000, 24000);                      // 山带两端渐渐矮下去
  if (lat <= 0) return 0;
  // 前山浅丘（层峦感）+ 中后景主峰脊线 + 细部冲沟起伏
  const foothill = smooth(u, MOUNTAIN_START, 11800) * (1 - smooth(u, 13600, 17000))
    * (110 + 360 * Math.pow(ridge(u / 1700 + 8.2, v / 1500 + 2.1, 6), 1.3));
  const R = ridge(u / 2200 + 3, v / 2200 - 5, 8);                                // 主山脊：8 层细棱线
  const subRidge = ridge(u / 950 - 4.5, v / 950 + 6.7, 5);                       // 次级支脉与岩脊
  const gap = smooth(fbm(u / 5800 + 7, v / 5800, 2), 0.22, 0.52);                // 山口错落
  const mainRange = rise * (140 + 1850 * Math.pow(R, 1.32) * (0.45 + 0.55 * gap) + 240 * Math.pow(subRidge, 1.6));
  const micro = rise * 75 * (fbm(x / 680, z / 680, 4) - 0.35);
  return lat * Math.max(0, foothill + mainRange + micro);
}
