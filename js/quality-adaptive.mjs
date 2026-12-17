// 档位 + 自适应分辨率的纯逻辑（不依赖 three，方便单测）。
// 这里只回答两个问题：现在该用哪个渲染等级？内部渲染比例要不要退？
// 具体参数都集中在 quality-tiers.mjs（五档唯一参数表）。
import { QUALITY, tierOf } from './quality-tiers.mjs';

export const QUALITY_MODES = ['low', 'balanced', 'high', 'cinematic', 'anime', 'rainnight'];
export const MODE_NAMES = {
  low: '流畅',
  balanced: '均衡',
  high: '高画质',
  cinematic: '电影画质 · 写实',
  anime: '动漫画质 · 日漫',
  rainnight: '雨夜映光',
};
// 五档短边（内部渲染像素预算）：400 / 480 / 576 / 720（长边 866 / 1040 / 1248 / 1560）。
// 电影档靠光影与后期拉质感，不再靠超采样堆像素。
export { MODE_SHORT_SIDE, MODE_MAX_LONG } from './render-scale.mjs';
export const MODE_LEVEL = { low: 0, balanced: 0, high: 2, cinematic: 2, anime: 2, rainnight: 2 };
export const DEFAULT_MODE = mobile => (mobile ? 'low' : 'balanced');
export const RESOLUTION_FLOOR = QUALITY.balanced.minScale;
// 低档位允许退得更狠一点：流畅 0.55、均衡/高画质 0.65、电影 0.80（≈576p）。
export const MODE_RESOLUTION_FLOOR = {
  low: QUALITY.low.minScale,
  balanced: QUALITY.balanced.minScale,
  high: QUALITY.high.minScale,
  cinematic: QUALITY.cinematic.minScale,
  anime: QUALITY.anime.minScale,
  rainnight: QUALITY.rainnight.minScale,
};

// 兼容旧存档与旧链接里的档位名（smooth/high720/auto/uhd），统一收进新的五档。
// uhd（原 4K 画质）已下线，老存档直接落到电影画质，玩家不会突然掉到低画质。
const LEGACY_MODES = { smooth: 'balanced', high720: 'high', auto: null, native: 'cinematic', uhd: 'cinematic', '4k': 'cinematic' };

export function normalizeMode(value, mobile) {
  let mode = DEFAULT_MODE(mobile);
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase();
    // 保留旧手机存档原有的高画质，显式选择的电影与动漫可在任意设备恢复。
    if (mobile && LEGACY_MODES[key] === 'cinematic') return 'high';
    if (Object.prototype.hasOwnProperty.call(LEGACY_MODES, key)) mode = LEGACY_MODES[key] ?? mode;
    else if (QUALITY_MODES.includes(key)) mode = key;
  }
  return mode;
}

export function createPerformance({ mobile, mode, apply }) {
  let manual = normalizeMode(mode, mobile);
  let level = MODE_LEVEL[manual];
  let resolution = 1;
  let slow = 0, fast = 0, promoteAfter = 8;
  // 刚进场景/刚换档的头几秒一律不降分辨率：那段时间在解贴图、合批、编译着色器，
  // 帧率天然很低，一降就再抬不回来（以前开局永远停在 0.88 就是这么来的）。
  let calm = 3;
  // 流畅档兜底：分辨率已到下限仍连续 N 秒低于 40 帧 → 锁 30 帧上限
  let weakSeconds = 0;
  let fpsFallback = false;

  function change(next, nextMode = manual) {
    level = next;
    manual = nextMode;
    // 五档内部一律从满额起步（上限由各档短边/长边预算决定）。
    resolution = 1;
    slow = fast = 0;
    calm = 3;
    weakSeconds = 0;
    fpsFallback = false;
    apply(level, resolution, manual);
  }

  /** 首帧画完（贴图、合批都稳定）后调用：清掉加载期的降档记录，从满分辨率重新找平衡。 */
  function resetResolution() {
    resolution = 1;
    slow = fast = 0;
    calm = 2;
    apply(level, resolution, manual);
  }

  function setMode(value) {
    const next = normalizeMode(value, mobile);
    promoteAfter = 8;
    change(MODE_LEVEL[next], next);
  }

  function sample(fps, active) {
    if (!active) { slow = fast = 0; return; }
    if (calm > 0) { calm--; return; }
    const tier = tierOf(manual);
    const floor = MODE_RESOLUTION_FLOOR[manual] ?? RESOLUTION_FLOOR;
    // 高刷档（帧率上限 60）：连续两次掉到 57 以下退 6%；
    // 掉到 44 帧以下（已经明显卡）一次就退 12%，两三秒内落到能跑的档位；
    // 稳定 59 帧以上再慢慢抬回来。
    // 电影档帧率上限 30：阈值按 30 帧下移 —— 连续两次 <27 退 6%，单次 <22 退 12%，稳定 29.5 以上回升。
    const capped = tier.fpsCap <= 30;
    const slowBelow = capped ? 27 : 57;
    const verySlow = capped ? 22 : 44;
    const fastAt = capped ? 29.5 : 59;
    slow = fps < slowBelow ? slow + 1 : 0;
    fast = fps >= fastAt ? fast + 1 : 0;
    // 流畅档兜底：退到分辨率下限还连续 10 秒低于 40 帧 → 锁 30 帧上限，别再让机器半死不活地抖
    const fallback = tier.lowFpsFallback;
    if (fallback && resolution <= floor + 1e-9 && fps < fallback.below) {
      weakSeconds += 1;
      if (!fpsFallback && weakSeconds >= fallback.seconds) {
        fpsFallback = true;
        apply(level, resolution, manual);
      }
    } else if (!fpsFallback) {
      weakSeconds = 0;
    }
    if (fps < verySlow && resolution > floor) {
      resolution = Math.max(floor, resolution - .12);
      promoteAfter = 24; slow = fast = 0;
      apply(level, resolution, manual);
    } else if (slow >= 2 && resolution > floor) {
      resolution = Math.max(floor, resolution - .06);
      promoteAfter = Math.min(60, Math.max(24, promoteAfter));
      slow = fast = 0;
      apply(level, resolution, manual);
    } else if (fast >= promoteAfter && resolution < 1) {
      resolution = Math.min(1, resolution + .04);
      slow = fast = 0;
      apply(level, resolution, manual);
    }
  }

  setMode(manual);
  return {
    sample, setMode, resetResolution,
    get level() { return level; },
    get mode() { return manual; },
    get resolution() { return resolution; },
    get tier() { return tierOf(manual); },
    // 实际帧率上限：电影档 30，其余 60；流畅档兜底触发后也锁 30
    get fpsCap() { const cap = tierOf(manual).fpsCap; return fpsFallback ? Math.min(cap, 30) : cap; },
    get fpsFallback() { return fpsFallback; },
  };
}
