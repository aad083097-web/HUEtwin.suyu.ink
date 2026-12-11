// 档位 + 自适应分辨率的纯逻辑（不依赖 three，方便单测）。
// 这里只回答两个问题：现在该用哪个渲染等级？内部渲染比例要不要退？
export const QUALITY_MODES = ['low', 'balanced', 'high', 'cinematic'];
export const MODE_NAMES = {
  low: '流畅',
  balanced: '均衡',
  high: '高画质',
  cinematic: '电影画质',
};
// 四档短边（内部渲染像素预算）：540 / 720 / 1080 / 1080。
// 电影画质的上限同样是 1080p —— 它和「高画质」的差别只在光影与后期（辉光、太阳洒射、
// 阴影 2048、远景细节全部保留），不再靠超采样堆像素，4K 屏也不会按原生像素出图。
export const MODE_SHORT_SIDE = { low: 540, balanced: 720, high: 1080, cinematic: 1080 };
export const MODE_LEVEL = { low: 0, balanced: 0, high: 2, cinematic: 2 };
export const DEFAULT_MODE = mobile => (mobile ? 'low' : 'balanced');
export const RESOLUTION_FLOOR = 0.65;
// 电影档后期跟阴影更贵，60 帧要靠更低的内部分辨率兜底：退到底还有 864p，再低就真的糊了。
export const MODE_RESOLUTION_FLOOR = { cinematic: 0.8 };

// 兼容旧存档与旧链接里的档位名（smooth/high720/auto/uhd），统一收进新的四档。
// uhd（原 4K 画质）已下线，老存档直接落到电影画质，玩家不会突然掉到低画质。
const LEGACY_MODES = { smooth: 'balanced', high720: 'high', auto: null, uhd: 'cinematic', '4k': 'cinematic' };

/** 电影档只给电脑端；手机落到高画质。 */
const DESKTOP_ONLY = new Set(['cinematic']);

export function normalizeMode(value, mobile) {
  let mode = DEFAULT_MODE(mobile);
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase();
    // 旧名映射出来的档位同样要过手机端检查（老存档 uhd → 电影画质，手机上必须落到高画质）
    if (Object.prototype.hasOwnProperty.call(LEGACY_MODES, key)) mode = LEGACY_MODES[key] ?? mode;
    else if (QUALITY_MODES.includes(key)) mode = key;
  }
  if (mobile && DESKTOP_ONLY.has(mode)) return 'high';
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

  function change(next, nextMode = manual) {
    level = next;
    manual = nextMode;
    // 四档内部一律从满额起步（上限就是 1080p，不需要提前降）。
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
    // 电影档（1080p 满额 + 辉光/shafts/2048 阴影）同样参与自适应，只是下限更高（0.8 ≈ 864p），
    // 并且先降分辨率再降特效。
    const floor = MODE_RESOLUTION_FLOOR[manual] ?? RESOLUTION_FLOOR;
    // 档位由玩家选，分辨率自己找 60 帧：连续两次掉到 57 以下退 6%；
    // 掉到 44 帧以下（已经明显卡）一次就退 12%，两三秒内落到能跑的档位；
    // 稳定 59 帧以上再慢慢抬回来。下限 65% —— 再低就真的糊了。
    slow = fps < (level > 0 ? 57 : 58) ? slow + 1 : 0;
    fast = fps >= 59 ? fast + 1 : 0;
    if (fps < 44 && resolution > floor) {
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
  };
}
