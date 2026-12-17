const w = ms => new Promise(r => setTimeout(r, ms));
const twin = globalThis.__twin;

// 真实玩法负载：按住 W 一直走（每帧相机都在动 → view.version 每帧 +1 → 所有 renderView 回调重算）
function press(code, target = document) {
  target.dispatchEvent(new KeyboardEvent('keydown', { code, key: code.replace('Key', '').toLowerCase(), bubbles: true }));
}
function release(code, target = document) {
  target.dispatchEvent(new KeyboardEvent('keyup', { code, key: code.replace('Key', '').toLowerCase(), bubbles: true }));
}

const sample = ms => new Promise(resolve => {
  const gaps = [];
  let last = performance.now(), cpu = 0;
  const tick = now => {
    gaps.push(now - last);
    last = now;
    if (now - gaps.t0 > ms) {
      gaps.sort((a, b) => a - b);
      const n = gaps.length;
      const avg = gaps.reduce((s, v) => s + v, 0) / n;
      resolve({ fps: Math.round(1000 / avg), p50: +gaps[n >> 1].toFixed(1), p95: +gaps[Math.floor(n * .95)].toFixed(1), n });
      return;
    }
    requestAnimationFrame(tick);
  };
  gaps.t0 = performance.now();
  requestAnimationFrame(tick);
});

const out = {};
for (const mode of ['low', 'balanced', 'high', 'cinematic']) {
  twin.changeQuality(mode);
  await w(4500);
  // 静止
  const still = await sample(2500);
  // 走动：按住 W 3.2 秒
  press('KeyW', window);
  press('KeyW', document);
  const walking = await sample(3200);
  release('KeyW', window);
  release('KeyW', document);
  await w(600);
  out[mode] = {
    still, walking,
    resolution: +twin.performance.resolution.toFixed(2),
    paused: twin.echo.paused(),
    walkingActive: Boolean(twin.walk?.active),
  };
}
return out;
