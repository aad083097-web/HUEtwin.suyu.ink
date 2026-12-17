const w = ms => new Promise(r => setTimeout(r, ms));
const twin = globalThis.__twin;
const gl = twin.renderer.getContext();
const cam = twin.echo?.viewCamera ? twin.echo.viewCamera() : twin.camera;
const pixel = new Uint8Array(4);
const info = twin.renderer.info;
info.autoReset = false;

function frame() {
  info.reset();
  const t0 = performance.now();
  twin.postfx.render(twin.scene, cam);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);   // 等 GPU 画完
  const t1 = performance.now();
  return { ms: t1 - t0, tris: info.render.triangles, calls: info.render.calls };
}
const median = list => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];

async function bench(label, setup, restore) {
  setup?.();
  await w(700);
  for (let i = 0; i < 3; i++) frame();          // 预热
  const runs = [];
  for (let i = 0; i < 9; i++) { runs.push(frame()); await w(60); }
  const r = {
    label,
    ms: +median(runs.map(x => x.ms)).toFixed(2),
    tris: median(runs.map(x => x.tris)),
    calls: median(runs.map(x => x.calls)),
  };
  restore?.();
  return r;
}

const out = { gpu: (() => { try { const e = gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(e.UNMASKED_RENDERER_WEBGL); } catch { return '?'; } })(), modes: {} };
for (const mode of ['low', 'balanced', 'high', 'cinematic']) {
  twin.changeQuality(mode);
  await w(5000);
  twin.requestRender(1);
  await w(500);
  const ctx = twin.renderer.getContext();
  const size = { x: ctx.drawingBufferWidth, y: ctx.drawingBufferHeight };
  const full = await bench(mode);
  const noGrass = await bench(mode + ' -草', () => { twin.campusGrass.group.visible = false; }, () => { twin.campusGrass.group.visible = true; });
  const noModel = await bench(mode + ' -校园', () => { twin.walk.model.visible = false; }, () => { twin.walk.model.visible = true; });
  out.modes[mode] = { buffer: [size.x, size.y], resolution: +twin.performance.resolution.toFixed(2), full, noGrass, noModel };
}
return out;
