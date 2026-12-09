// 档位 + 自适应分辨率的纯逻辑（不依赖 three，方便单测）。
// 这里只回答两个问题：现在该用哪个渲染等级？内部渲染比例要不要退？
export const QUALITY_MODES = ['low', 'balanced', 'high', 'cinematic', 'uhd'];
export const MODE_NAMES = {
  low: '流畅',
  balanced: '均衡',
  high: '高画质',
  cinematic: '电影画质',
  uhd: '4K画质',
};
export const MODE_SHORT_SIDE = { low: 540, balanced: 720, high: 1080, cinematic: 1440, uhd: 2160 };
export const MODE_LEVEL = { low: 0, balanced: 0, high: 2, cinematic: 2, uhd: 2 };
export const DEFAULT_MODE = mobile => (mobile ? 'balanced' : 'high');
export const RESOLUTION_FLOOR = 0.65;

// 兼容旧存档与旧链接里的档位名（smooth/high720/auto），统一收进新的三档。
const LEGACY_MODES = { smooth: 'balanced', high720: 'high', auto: null };

/** 电影 / 4K 只给电脑端；手机落到高画质。 */
const DESKTOP_ONLY = new Set(['cinematic', 'uhd']);

export function normalizeMode(value, mobile) {
  if (typeof value === 'string') {
    if (Object.prototype.hasOwnProperty.call(LEGACY_MODES, value)) {
      return LEGACY_MODES[value] ?? DEFAULT_MODE(mobile);
    }
    if (QUALITY_MODES.includes(value)) {
      if (mobile && DESKTOP_ONLY.has(value)) return 'high';
      return value;
    }
  }
  return DEFAULT_MODE(mobile);
}

export function createPerformance({ mobile, mode, apply }) {
  let manual = normalizeMode(mode, mobile);
  let level = MODE_LEVEL[manual];
  let resolution = 1;
  let slow = 0, fast = 0, promoteAfter = 8;
  // 刚进场景/刚换档的头几秒一律不降分辨率：那段时间在解贴图、合批、编译着色器，
  // 帧率天然很低，一降就再抬不回来（以前开局永远停在 0.88 就是这么来的）。
  let calm = 3;

  function change(next, nextMode = manual) {
    level = next;
    manual = nextMode;
    resolution = 1;
    slow = fast = 0;
    calm = 3;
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
    // 4K 画质：分辨率锁定满档，帧率无所谓，绝不自适应下调。
    if (manual === 'uhd') { slow = fast = 0; return; }
    // 档位由玩家选，分辨率自己找 60 帧：连续两次掉到 57 以下退 6%；
    // 掉到 44 帧以下（已经明显卡）一次就退 12%，两三秒内落到能跑的档位；
    // 稳定 59 帧以上再慢慢抬回来。下限 65% —— 再低就真的糊了。
    slow = fps < (level > 0 ? 57 : 58) ? slow + 1 : 0;
    fast = fps >= 59 ? fast + 1 : 0;
    if (fps < 44 && resolution > RESOLUTION_FLOOR) {
      resolution = Math.max(RESOLUTION_FLOOR, resolution - .12);
      promoteAfter = 24; slow = fast = 0;
      apply(level, resolution, manual);
    } else if (slow >= 2 && resolution > RESOLUTION_FLOOR) {
      resolution = Math.max(RESOLUTION_FLOOR, resolution - .06);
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
  };
}
