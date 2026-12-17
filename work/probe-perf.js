const w = ms => new Promise(r => setTimeout(r, ms));
const twin = globalThis.__twin;
const t0 = Date.now();
while (!globalThis.__perfBench && Date.now() - t0 < 180000) await w(1500);
return {
  bench: globalThis.__perfBench || 'no bench',
  quality: twin.performance?.mode,
  resolution: twin.performance?.resolution,
  info: { tris: twin.renderer.info.render.triangles, calls: twin.renderer.info.render.calls, programs: twin.renderer.info.programs?.length },
  memory: twin.renderer.info.memory,
  gpu: (() => { try { const gl = twin.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; } catch { return 'x'; } })(),
  hud: document.getElementById('echo-fps')?.textContent + ' / ' + document.getElementById('echo-resolution')?.textContent,
};
