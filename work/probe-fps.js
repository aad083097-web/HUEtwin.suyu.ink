const w = ms => new Promise(r => setTimeout(r, ms));
const twin = globalThis.__twin;
const fps = (ms = 3500) => new Promise(resolve => {
  const marks = [];
  let last = performance.now(), peak = { tris: 0, calls: 0 };
  const tick = now => {
    globalThis.__twin.requestRender(1);        // 每帧强制重绘：只统计"真的在跑"的帧
    const info = globalThis.__twin.renderer.info.render;
    if (info.triangles > peak.tris) peak = { tris: info.triangles, calls: info.calls };
    if (last) marks.push(now - last);
    last = now;
    if (now - marks.startedAt > ms) {
      marks.sort((a, b) => a - b);
      const n = marks.length;
      const avg = marks.reduce((s, v) => s + v, 0) / n;
      resolve({
        peak,
        fps: Math.round(1000 / avg),
        p50: +marks[Math.floor(n * .5)].toFixed(1),
        p95: +marks[Math.floor(n * .95)].toFixed(1),
        frames: n,
      });
      return;
    }
    requestAnimationFrame(tick);
  };
  marks.startedAt = performance.now();
  requestAnimationFrame(tick);
});

const report = {};
for (const mode of ['low', 'balanced', 'high', 'cinematic']) {
  twin.changeQuality(mode);
  await w(4500);                       // 等切档 + 自适应分辨率稳定
  const r = await fps(4000);
  const size = twin.renderer.getDrawingBufferSize(new (twin.camera.position.constructor)());
  report[mode] = {
    ...r,
    mode: twin.performance.mode,
    resolution: +twin.performance.resolution.toFixed(2),
    buffer: [Math.round(size.x), Math.round(size.y)],
    tris: twin.renderer.info.render.triangles,
    calls: twin.renderer.info.render.calls,
    grassPoints: twin.campusGrass?.group?.userData?.plantingPoints,
    grassTiles: twin.campusGrass?.group?.userData?.visibleTiles + '/' + twin.campusGrass?.group?.userData?.residentTiles,
    batches: globalThis.__batchStats?.batches,
  };
}
report.gpu = (() => { try { const gl = twin.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; } catch { return 'x'; } })();
report.dpr = devicePixelRatio;
return report;
