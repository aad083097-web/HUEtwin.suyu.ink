import { QUALITY } from './quality-tiers.mjs';

// 全局渲染缩放：在目标短边预算基础上再按 75% 绘制（等效像素量 56%），
export const RENDER_RESOLUTION = 0.75;

export const MODE_SHORT_SIDE = Object.fromEntries(Object.entries(QUALITY).map(([k,v])=>[k,v.shortSide]));

// 游戏按可见视口的物理像素绘制。长边随比例变化，只有 GPU 尺寸限制可再缩小。
export function viewportScale(width, height, dpr, target, maxBuffer = Infinity) {
  const short = Math.min(width,height);
  if (!(short > 0)) return 1;
  const pixels = Math.min(target, Math.floor(short * (dpr > 0 ? dpr : 1)));
  // Three.js 对画布尺寸向下取整，避免 1440 因浮点误差变成 1439。
  const scale = (Math.max(1,pixels) + 1e-8) / short;
  return Math.min(scale,maxScaleForBuffer(maxBuffer,width,height));
}

// 独立三维小地图保留自己的绘制预算。
export const DESKTOP_RATIO_CAP = 1.25;

// three 会向下取整绘制缓冲尺寸，短边目标要向上取整，否则 1080 会变成 1079
const ceil3 = value => Math.ceil(value * 1000) / 1000;

export function drawScaleFor({
  shortSide,
  dpr = 1,
  mobile = false,
  level = 2,
  resolution = 1,
  targetShortSide = 720,
  forceShortSide = false,
  ratioCap = DESKTOP_RATIO_CAP,
  allowExceedDpr = false,
  maxScale = Infinity,
} = {}) {
  if (!(shortSide > 0)) return 1;
  const res = resolution > 0 ? resolution : 1;
  const base = ceil3(targetShortSide / shortSide);
  if (mobile) {
    // 手机：高画质顶到原生分辨率（长边 1440 封顶），其余严格按目标短边
    const scale = forceShortSide ? base : Math.max(base, Math.min(dpr, 1440 / shortSide));
    return Math.min(scale, maxScale) * res;
  }
  const capped = allowExceedDpr
    ? Math.min(base, ratioCap, maxScale)
    : Math.min(base, ratioCap, dpr, maxScale);
  return capped * res;
}

/** 内部实际渲染的像素量（百万像素），用来在调试面板里看真实成本 */
export function drawMegapixels(scale, width, height) {
  return Math.max(0, Math.round(scale * width * scale * height / 1e4) / 100);
}

/** 按 GPU 渲染缓冲上限算出 drawingBuffer 比例上限（长边不能超过 maxBuf）。 */
export function maxScaleForBuffer(maxBuf, cssWidth, cssHeight) {
  const longSide = Math.max(cssWidth, cssHeight);
  if (!(longSide > 0) || !(maxBuf > 0)) return Infinity;
  return maxBuf / longSide;
}
