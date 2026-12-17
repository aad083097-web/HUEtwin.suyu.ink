// 扫码开锁 + 上下车 / 落座过渡（参考 JLU Campus 的扫码与 mount/sit 相位玩法）
// 扫码不再弹全屏界面：按下交互后角色掏出手机、抬手对准车身做扫码动作（约 1.25 秒），
// 手机上会亮起扫描光并闪成开锁绿，完成后自动上车。
// 角色姿态由 actors.js / packCharacter.js 读取 rideScanState() 逐帧驱动。

const SCAN_MS = 1250;
const scanState = { active: false, progress: 0 };

/** 当前扫码动作状态：{ active, progress(0..1) }，actors.js 的玩家骨架每帧读取 */
export function rideScanState() {
  return scanState;
}

export function createJluRideUI({ onNotice } = {}) {
  const fx = document.createElement('div');
  fx.className = 'jlu-ride-fx';
  fx.innerHTML = '<span></span>';
  document.body.append(fx);

  let raf = 0, startAt = 0, callback = null, fxTimer = 0;

  function animate(now) {
    if (!scanState.active) return;
    const p = Math.min(1, (now - startAt) / SCAN_MS);
    scanState.progress = p;
    if (p >= 1) {
      scanState.active = false;
      scanState.progress = 1;
      const cb = callback;
      callback = null;
      // 开锁成功 → 直接接上车动作（mount 里会 flash('board')）
      cb?.();
      return;
    }
    raf = requestAnimationFrame(animate);
  }

  function scan({ onDone, hint } = {}) {
    if (scanState.active) return false;
    scanState.active = true;
    scanState.progress = 0;
    callback = onDone || null;
    startAt = performance.now();
    onNotice?.(typeof hint === 'string' && hint ? hint : '拿出手机扫码开锁…');
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(animate);
    return true;
  }

  function cancel(quiet = false) {
    if (!scanState.active) return;
    scanState.active = false;
    scanState.progress = 0;
    callback = null;
    cancelAnimationFrame(raf);
    if (!quiet) onNotice?.('已取消扫码');
  }

  window.addEventListener('keydown', event => {
    if (!scanState.active || event.code !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    cancel();
  }, true);

  function flash(kind, label) {
    if (!fx) return;
    fx.classList.remove('is-board', 'is-alight', 'is-sit', 'is-stand');
    // 强制重排以重启动画
    void fx.offsetWidth;
    fx.classList.add('is-' + kind);
    fx.querySelector('span').textContent = label || '';
    clearTimeout(fxTimer);
    fxTimer = setTimeout(() => fx.classList.remove('is-' + kind), 620);
  }

  return {
    scan, cancel,
    scanning: () => scanState.active,
    board() { flash('board', '上车'); },
    alight() { flash('alight', '下车'); },
    sit() { flash('sit', '落座'); },
    stand() { flash('stand', '起身'); },
  };
}
