// 绘制比例（drawingBuffer 相对 CSS 尺寸的倍数）的唯一算法。单独放一个文件是为了能脱开
// three 单独测：这台机器上「高画质为什么卡」就是它算错了。
//
// 规则：
//   · 桌面四档都按「内部像素预算」出图：流畅短边 400 / 长边 866，均衡 480 / 1040，
//     高画质 576 / 1248，电影 720 / 1560（参数见 quality-tiers.mjs）。再交给浏览器放大。
//   · 桌面永远不超过设备像素比（不无意义超采样），也不超过 1.25×；
//   · 手机高画质顶到设备原生（长边 1440 封顶），其余严格按短边目标；
//   · 自适应分辨率（resolution 下限到上限）作为最后的乘数，让弱机保住帧率。
import { QUALITY, tierOf } from './quality-tiers.mjs';

export const MODE_SHORT_SIDE = {
  low: QUALITY.low.shortSide,
  balanced: QUALITY.balanced.shortSide,
  high: QUALITY.high.shortSide,
  cinematic: QUALITY.cinematic.shortSide,
  anime: QUALITY.anime.shortSide,
  rainnight: QUALITY.rainnight.shortSide,
};
export const MODE_MAX_LONG = {
  low: QUALITY.low.maxLong,
  balanced: QUALITY.balanced.maxLong,
  high: QUALITY.high.maxLong,
  cinematic: QUALITY.cinematic.maxLong,
  anime: QUALITY.anime.maxLong,
  rainnight: QUALITY.rainnight.maxLong,
};

/** 按目标短边查到该档的长边预算上限（米/像素）；未知目标返回 Infinity。 */
export function maxLongForShortSide(shortSide) {
  for (const tier of Object.values(QUALITY)) {
    if (tier.shortSide === shortSide) return tier.maxLong;
  }
  return Infinity;
}

/** 长边像素上限换算成绘制比例上限（背景像素 / CSS 长边）。 */
export function longSideScale(maxLong, width, height) {
  const longSide = Math.max(width, height);
  if (!(maxLong > 0) || !(longSide > 0)) return Infinity;
  return maxLong / longSide;
}

// 横竖屏均保持宽高比，超宽屏也不超过全高清像素预算。
export function fullHDScale(width, height) {
  return Math.min(1080 / Math.min(width, height), 1920 / Math.max(width, height));
}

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

/** 该档长边预算上限（按档位名）。 */
export function maxLongForMode(mode) {
  return tierOf(mode).maxLong;
}
