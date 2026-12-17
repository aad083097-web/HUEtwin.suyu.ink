const gl = T.renderer.getContext();
const size = T.renderer.getDrawingBufferSize(new (T.camera.position.constructor)());
const attrs = gl.getContextAttributes();
const dbg = (() => { try { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? { renderer: gl.getParameter(e.UNMASKED_RENDERER_WEBGL), vendor: gl.getParameter(e.UNMASKED_VENDOR_WEBGL) } : null; } catch { return null; } })();
const timerExt = !!gl.getExtension('EXT_disjoint_timer_query_webgl2');
const info = T.renderer.info;
const cam = (T.echo?.viewCamera?.() ?? T.camera);
const memory = { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? null };
const quality = {
  mode: T.performance.mode, level: T.performance.level, resolution: T.performance.resolution,
  pixelRatio: T.renderer.getPixelRatio(), dpr: W.devicePixelRatio,
  inner: [W.innerWidth, W.innerHeight], buffer: [Math.round(size.x), Math.round(size.y)],
  cssClass: W.document.documentElement.className, touchMode: T.touchMode,
};
const fx = { mode: T.postfx.mode, enabled: T.postfx.enabled, downsample: T.postfx.downsample };
const shadow = T.env.sun.castShadow;
const sun = T.env.sun;
const reflection = JSON.parse(JSON.stringify(T.lakeReflection.stats));
// 采样 60 帧：帧间隔 + renderer.info（每帧 reset 前读）
const frames = [];
let last = performance.now();
await new Promise(resolve => {
  const tick = now => {
    T.requestRender(1);
    if (frames.length) frames.push(+(now - last).toFixed(2));
    last = now;
    if (frames.length >= 60) resolve(); else W.requestAnimationFrame(tick);
  };
  W.requestAnimationFrame(tick);
});
frames.shift();
const sorted = [...frames].sort((a, b) => a - b);
const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
return {
  quality, fx, attrs: { antialias: attrs.antialias, alpha: attrs.alpha, powerPreference: attrs.powerPreference, preserveDrawingBuffer: attrs.preserveDrawingBuffer },
  gl: dbg, timerExt, memory,
  render: { calls: info.render.calls, triangles: info.render.triangles, points: info.render.points, lines: info.render.lines, frame: info.render.frame },
  shadow: { enabled: T.renderer.shadowMap.enabled, type: T.renderer.shadowMap.type, castShadow: shadow, mapSize: sun.shadow.mapSize.toArray(), autoUpdate: sun.shadow.autoUpdate, camera: [sun.shadow.camera.left, sun.shadow.camera.right, sun.shadow.camera.top, sun.shadow.camera.bottom, sun.shadow.camera.near, sun.shadow.camera.far] },
  reflection,
  camera: { pos: cam.position.toArray().map(v => +v.toFixed(1)), near: cam.near, far: cam.far },
  scene: { fog: T.scene.fog ? { near: T.scene.fog.near, far: T.scene.fog.far } : null, background: !!T.scene.background },
  raf: { frames: frames.length, avgMs: +avg.toFixed(2), fps: +(1000 / avg).toFixed(1), p50: sorted[30], p95: sorted[Math.floor(sorted.length * 0.95)], low1: +(1000 / sorted[sorted.length - 1]).toFixed(1) },
};
