// 绘制比例（drawingBuffer 相对 CSS 尺寸的倍数）的唯一算法。单独放一个文件是为了能脱开
// three 单独测：这台机器上「高画质为什么卡」就是它算错了。
//
// 规则：
//   · 桌面三档都按「内部像素预算」出图：流畅短边 540、均衡 720、高画质 1080，
//     再交给浏览器放大。以前高画质按 devicePixelRatio 放大（1.65×），
//     1440×900@2x = 3.5MP，4K 屏直接 8MP，屏幕越大越卡；
//   · 桌面永远不超过设备像素比（不无意义超采样），也不超过 1.25×；
//   · 手机高画质顶到设备原生（长边 1440 封顶），流畅/均衡严格按短边目标；
//   · 自适应分辨率（resolution 0.65~1）作为最后的乘数，让弱机保住 60 帧。
export const MODE_SHORT_SIDE = { low: 540, balanced: 720, high: 1080, cinematic: 1440 };
export const DESKTOP_RATIO_CAP = 1.25;
// 电影画质允许把内部短边抬到 1440，但仍不超过设备像素比，4K 屏也不会按原生像素出图。
export const CINEMATIC_RATIO_CAP = 2;

// three 会向下取整绘制缓冲尺寸，短边目标要向上取整，否则 1080 会变成 1079
const ceil3 = value => Math.ceil(value * 1000) / 1000;

export function drawScaleFor({ shortSide, dpr = 1, mobile = false, level = 2, resolution = 1, targetShortSide = 720, forceShortSide = false, ratioCap = DESKTOP_RATIO_CAP }) {
  if (!(shortSide > 0)) return 1;
  const res = resolution > 0 ? resolution : 1;
  const base = ceil3(targetShortSide / shortSide);
  if (mobile) {
    // 手机：高画质顶到原生分辨率（长边 1440 封顶），其余严格按目标短边
    const scale = forceShortSide ? base : Math.max(base, Math.min(dpr, 1440 / shortSide));
    return scale * res;
  }
  return Math.min(base, ratioCap, dpr) * res;
}

/** 内部实际渲染的像素量（百万像素），用来在调试面板里看真实成本 */
export function drawMegapixels(scale, width, height) {
  return Math.max(0, Math.round(scale * width * scale * height / 1e4) / 100);
}
