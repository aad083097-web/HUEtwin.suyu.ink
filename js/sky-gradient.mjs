// 天空底色：与 js/sky.js 片元着色器同一套三点单调三次 Hermite。
// 参数是 dir.y（屏幕纵向近似）。结点：天边 up=0、半空 up=0.32、天顶 up=1。
// 两端斜率 0，半空结点斜率取 Fritsch–Carlson 加权调和平均（两段同号时），
// 因此结点处不会像两段 smoothstep 那样导数同时归零、颜色停在半空色上。

export const SKY_MID_UP = 0.32;

function hermiteBasis(t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    h00: 2 * t3 - 3 * t2 + 1,
    h10: t3 - 2 * t2 + t,
    h01: -2 * t3 + 3 * t2,
    h11: t3 - t2,
  };
}

/** 半空结点的斜率（每个通道）。两段割线异号时为 0，避免越过极值。 */
export function midTangent(horizon, mid, zenith, um = SKY_MID_UP) {
  const w1 = 2 * (1 - um) + um;
  const w2 = (1 - um) + 2 * um;
  return horizon.map((_, c) => {
    const d0 = (mid[c] - horizon[c]) / um;
    const d1 = (zenith[c] - mid[c]) / (1 - um);
    if (!(d0 * d1 > 0)) return 0;
    const denom = w1 * d1 + w2 * d0;
    return ((w1 + w2) * d0 * d1) / denom;
  });
}

export function skyBaseColor(up, horizon, mid, zenith, um = SKY_MID_UP) {
  const u = Math.min(1, Math.max(0, up));
  const m = midTangent(horizon, mid, zenith, um);
  const out = [0, 0, 0];
  if (u <= um) {
    const t = um > 0 ? u / um : 1;
    const b = hermiteBasis(t);
    for (let c = 0; c < 3; c++) {
      out[c] = b.h00 * horizon[c] + b.h01 * mid[c] + b.h11 * um * m[c];
    }
  } else {
    const span = 1 - um;
    const t = (u - um) / span;
    const b = hermiteBasis(t);
    for (let c = 0; c < 3; c++) {
      out[c] = b.h00 * mid[c] + b.h10 * span * m[c] + b.h01 * zenith[c];
    }
  }
  return out;
}

/** 线上电影画质之前的重叠 smoothstep（dir.y），对比用。 */
export function legacySkyBaseColor(up, horizon, mid, zenith) {
  const u = Math.min(1, Math.max(0, up));
  const ss = (e0, e1, x) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  const hm = horizon.map((v, i) => v + (mid[i] - v) * ss(0, 0.34, u));
  return hm.map((v, i) => v + (zenith[i] - v) * ss(0.16, 0.95, u));
}

/** 上一版：仰角上两段 smoothstep 在 18° 相接，中空平台。对比用。 */
export function splitSmoothstepSkyBaseColor(up, horizon, mid, zenith) {
  const elev = Math.asin(Math.min(1, Math.max(0, up)));
  const ss = (e0, e1, x) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  const hm = horizon.map((v, i) => v + (mid[i] - v) * ss(0, 0.31415927, elev));
  return hm.map((v, i) => v + (zenith[i] - v) * ss(0.31415927, 1.3089969, elev));
}
