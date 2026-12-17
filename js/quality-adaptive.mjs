// 档位 + 自适应后处理预算的纯逻辑（不依赖 three，方便单测）。
// 这里只回答两个问题：现在该用哪个渲染等级？后处理要不要降级？
// 具体参数都集中在 quality-tiers.mjs（四档唯一参数表）。
import { QUALITY, tierOf } from './quality-tiers.mjs';

export const QUALITY_MODES = Object.keys(QUALITY);
export const MODE_NAMES = Object.fromEntries(QUALITY_MODES.map(k=>[k,QUALITY[k].name]));
export const STYLE_NAMES = {normal:'普通', anime:'日漫', rainnight:'雨夜映光', cinematic:'电影画质'};
export { MODE_SHORT_SIDE } from './render-scale.mjs';
export const MODE_LEVEL = { low: 0, balanced: 0, high: 2, uhd: 2 };
export const DEFAULT_MODE = mobile => (mobile ? 'low' : 'high');
export const DEFAULT_STYLE = 'anime';
export const EFFECT_FLOOR = QUALITY.balanced.minEffectBudget;
export const MODE_EFFECT_FLOOR = Object.fromEntries(QUALITY_MODES.map(k=>[k,QUALITY[k].minEffectBudget]));

const keyOf = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const oldStyle = key => key !== 'normal' && Object.hasOwn(STYLE_NAMES,key);

export function normalizeMode(value, mobile) {
  const key = keyOf(value);
  if (QUALITY_MODES.includes(key)) return key;
  if (oldStyle(key)) return 'uhd';
  if (key === 'smooth') return 'balanced';
  if (key === 'high720') return 'high';
  if (key === 'native' || key === '4k') return mobile ? 'high' : 'uhd';
  return DEFAULT_MODE(mobile);
}

// A legacy art preset included a top-tier budget. Explicit query components
// override just their own setting unless the link names a combined preset.
export function graphicsChoice({quality,style,savedQuality,savedStyle,mobile}) {
  const link = keyOf(quality), saved = keyOf(savedQuality);
  const type = [keyOf(style),oldStyle(link) ? link : '',keyOf(savedStyle),saved]
    .find(k=>Object.hasOwn(STYLE_NAMES,k));
  return {quality:normalizeMode(link || saved,mobile),style:type ?? DEFAULT_STYLE};
}

export function effectMode(mode, style, mobile, effectBudget) {
  if (style !== 'normal') {
    const lite = mobile || MODE_LEVEL[mode] === 0 || effectBudget <= .82;
    return style + (lite ? '-lite' : '');
  }
  if (mode === 'uhd') return mobile ? 'light' : 'full';
  return mode === 'high' && effectBudget <= .8 ? 'light' : 'off';
}

export function createPerformance({ mobile, mode, apply }) {
  let manual = normalizeMode(mode, mobile);
  let level = MODE_LEVEL[manual];
  let effectBudget = 1;
  let slow = 0, fast = 0, promoteAfter = 8;
  // 刚进场景/刚换档的头几秒一律不降后处理预算：那段时间在解贴图、合批、编译着色器，
  // 帧率天然很低，一降就再抬不回来（以前开局永远停在 0.88 就是这么来的）。
  let calm = 3;
  // 流畅档兜底：后处理预算已到下限仍连续 N 秒低于 40 帧 → 锁 30 帧上限
  let weakSeconds = 0;
  let fpsFallback = false;

  function change(next, nextMode = manual) {
    level = next;
    manual = nextMode;
    // 四档内部一律从满额起步（上限由各档短边/长边预算决定）。
    effectBudget = 1;
    slow = fast = 0;
    calm = 3;
    weakSeconds = 0;
    fpsFallback = false;
    apply(level, effectBudget, manual);
  }

  /** 首帧画完（贴图、合批都稳定）后调用：清掉加载期的降档记录，从满后处理预算重新找平衡。 */
  function resetEffectBudget() {
    effectBudget = 1;
    slow = fast = 0;
    calm = 2;
    apply(level, effectBudget, manual);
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
    const floor = MODE_EFFECT_FLOOR[manual] ?? EFFECT_FLOOR;
    // 高刷档（帧率上限 60）：连续两次掉到 57 以下退 6%；
    // 掉到 44 帧以下（已经明显卡）一次就退 12%，两三秒内落到能跑的档位；
    // 稳定 59 帧以上再慢慢抬回来。
    // 超高清档帧率上限 30：阈值按 30 帧下移 —— 连续两次 <27 退 6%，单次 <22 退 12%，稳定 29.5 以上回升。
    const capped = tier.fpsCap <= 30;
    const slowBelow = capped ? 27 : 57;
    const verySlow = capped ? 22 : 44;
    const fastAt = capped ? 29.5 : 59;
    slow = fps < slowBelow ? slow + 1 : 0;
    fast = fps >= fastAt ? fast + 1 : 0;
    // 流畅档兜底：退到后处理预算下限还连续 10 秒低于 40 帧 → 锁 30 帧上限，别再让机器半死不活地抖
    const fallback = tier.lowFpsFallback;
    if (fallback && effectBudget <= floor + 1e-9 && fps < fallback.below) {
      weakSeconds += 1;
      if (!fpsFallback && weakSeconds >= fallback.seconds) {
        fpsFallback = true;
        apply(level, effectBudget, manual);
      }
    } else if (!fpsFallback) {
      weakSeconds = 0;
    }
    if (fps < verySlow && effectBudget > floor) {
      effectBudget = Math.max(floor, effectBudget - .12);
      promoteAfter = 24; slow = fast = 0;
      apply(level, effectBudget, manual);
    } else if (slow >= 2 && effectBudget > floor) {
      effectBudget = Math.max(floor, effectBudget - .06);
      promoteAfter = Math.min(60, Math.max(24, promoteAfter));
      slow = fast = 0;
      apply(level, effectBudget, manual);
    } else if (fast >= promoteAfter && effectBudget < 1) {
      effectBudget = Math.min(1, effectBudget + .04);
      slow = fast = 0;
      apply(level, effectBudget, manual);
    }
  }

  setMode(manual);
  return {
    sample, setMode, resetEffectBudget,
    refresh() { apply(level, effectBudget, manual); },
    get level() { return level; },
    get mode() { return manual; },
    get effectBudget() { return effectBudget; },
    get resolution() { return 0.75; }, // 性能面板和采样记录使用相对于目标的绘制比例
    get tier() { return tierOf(manual); },
    // 实际帧率上限：超高清档 30，其余 60；流畅档兜底触发后也锁 30
    get fpsCap() { const cap = tierOf(manual).fpsCap; return fpsFallback ? Math.min(cap, 30) : cap; },
    get fpsFallback() { return fpsFallback; },
  };
}
