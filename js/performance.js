// 默认按实际绘制速度选择档位，静止时保留按需渲染。
import { Vector2 } from 'three';

export const QUALITY_NAMES = ['流畅', '均衡', '高画质'];
export const QUALITY_MODES = ['low', 'balanced', 'high'];

export function createPerformance({ mobile, mode, apply }) {
  let level = mobile ? 0 : 1;
  let manual = 'auto', resolution = 1;
  let slow = 0, fast = 0, promoteAfter = 12;

  function change(next) {
    level = next;
    resolution = 1;
    slow = fast = 0;
    apply(level, resolution);
  }

  function setMode(value) {
    const forced = QUALITY_MODES.indexOf(value);
    promoteAfter = 12;
    manual = forced === -1 ? 'auto' : value;
    change(forced === -1 ? (mobile ? 0 : 1) : forced);
  }

  function sample(fps, active) {
    if (manual !== 'auto' || !active) { slow = fast = 0; return; }
    slow = fps < (level > 0 ? 57 : 47) ? slow + 1 : 0;
    fast = fps >= 59 ? fast + 1 : 0;
    if (slow >= 2 && level > 0) {
      promoteAfter = Math.min(120, promoteAfter * 2);
      change(level - 1);
    }
    else if (slow >= 3 && level === 0 && resolution > .90) {
      resolution = Math.max(.90, resolution - .05);
      promoteAfter = Math.min(120, promoteAfter * 2);
      slow = fast = 0;
      apply(level, resolution);
    } else if (fast >= promoteAfter && resolution < 1) {
      resolution = Math.min(1, resolution + .05);
      slow = fast = 0;
      apply(level, resolution);
    // 长时间保持流畅再尝试升档，失败后延长观察时间，避免反复跳档。
    } else if (!mobile && fast >= promoteAfter && level < 2) change(level + 1);
  }

  setMode(mode);
  return { sample, setMode, get level() { return level; }, get mode() { return manual; }, get resolution() { return resolution; } };
}

export function resizeRenderer(renderer, level, resolution = 1, mobile = false) {
  // 保留至少 90% 的 CSS 像素分辨率。高分屏只限制超采样倍率。
  const maxRatio = (mobile ? [1.14, 1.35, 1.65] : [1, 1.12, 1.65])[level];
  const scale = Math.min(devicePixelRatio, maxRatio) * resolution;
  const current = renderer.getSize(new Vector2());
  if (renderer.getPixelRatio() === scale && current.x === innerWidth && current.y === innerHeight) return;
  renderer.setDrawingBufferSize(innerWidth, innerHeight, scale);
}
