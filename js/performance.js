// 四档画质：流畅 / 均衡 / 高画质 / 超高清。档位名里不带分辨率与帧率。
// 分辨率目标（短边）：流畅 540p、均衡 720p、高画质 1080p、超高清 1080p
// （内部像素预算，与屏幕多大无关；超高清多出来的是光影与后期，不是像素）。
// 以前高画质是按「设备像素比」放大的：Retina 笔记本 1.65×、4K 屏直接 8.3MP，
// 屏幕越大越卡，跟画质档位完全脱钩。现在按「内部渲染不超过 1080p，再交给浏览器放大」，
// 4K / 5K 屏幕上省 4~5 倍像素，240Hz 的 1080p 屏幕也不会白画三倍。
// 档位与自适应分辨率在 quality-adaptive.mjs（纯逻辑，可单测）；这里只负责真正改画布尺寸。
import { Vector2 } from 'three';
import {
  drawScaleFor,
  fullHDScale,
  maxScaleForBuffer,
  maxLongForShortSide,
  longSideScale,
  MODE_SHORT_SIDE,
  MODE_MAX_LONG,
  DESKTOP_RATIO_CAP,
} from './render-scale.mjs?v=20261217-jlu7';
import { createPerformance, MODE_NAMES, QUALITY_MODES, DEFAULT_MODE } from './quality-adaptive.mjs?v=20261217-jlu7';

export { createPerformance, MODE_NAMES, MODE_SHORT_SIDE, MODE_MAX_LONG, QUALITY_MODES, DEFAULT_MODE };

/** 最近一次因 GPU 上限被夹住的比例，供调试/回报；未被夹则为 null。 */
export let lastScaleClamp = null;

export function resizeRenderer(
  renderer,
  level,
  resolution = 1,
  mobile = false,
  fullMobileResolution = false,
  idle = false,
  targetShortSide = 720,
  forceShortSide = false,
  ratioCap = DESKTOP_RATIO_CAP,
  allowExceedDpr = false,
) {
  const gl = renderer.getContext?.() ?? null;
  let maxBuf = Infinity;
  if (gl) {
    const rb = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
    const tex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    maxBuf = Math.min(rb || Infinity, tex || Infinity);
  }
  const maxScale = maxScaleForBuffer(maxBuf, innerWidth, innerHeight);

  // 各档长边预算（866/1040/1248/1560）：宽屏上只按短边算会把长边撑爆，这里再夹一道。
  const longCap = mobile ? Infinity : longSideScale(maxLongForShortSide(targetShortSide), innerWidth, innerHeight);
  let scale = Math.min(longCap, drawScaleFor({
    shortSide: Math.min(innerWidth, innerHeight),
    dpr: devicePixelRatio || 1,
    mobile,
    level,
    resolution,
    targetShortSide,
    forceShortSide: fullMobileResolution || forceShortSide,
    ratioCap,
    allowExceedDpr,
    maxScale,
  }));
  const wanted = drawScaleFor({
    shortSide: Math.min(innerWidth, innerHeight),
    dpr: devicePixelRatio || 1,
    mobile,
    level,
    resolution,
    targetShortSide,
    forceShortSide: fullMobileResolution || forceShortSide,
    ratioCap,
    allowExceedDpr,
    maxScale: Infinity,
  });
  lastScaleClamp = wanted > scale + 1e-9
    ? { wanted, used: scale, maxBuf, css: [innerWidth, innerHeight] }
    : null;

  // 待机高清只允许在质量上限内微微提一点，绝不能像以前那样把分辨率抬到满 dpr：
  // 那会让「站着不动」变成全场最卡的时刻，正好和待机降帧的初衷相反。
  if (idle) {
    const idleCap = allowExceedDpr ? ratioCap : Math.min(devicePixelRatio || 1, mobile ? 1.65 : ratioCap);
    scale = Math.min(scale * 1.15, idleCap, maxScale, longCap);
  }
  scale = Math.min(scale, fullHDScale(innerWidth, innerHeight));
  const current = renderer.getSize(new Vector2());
  if (renderer.getPixelRatio() === scale && current.x === innerWidth && current.y === innerHeight) return;
  renderer.setDrawingBufferSize(innerWidth, innerHeight, scale);
}
