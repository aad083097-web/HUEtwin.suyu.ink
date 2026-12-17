const gl = T.renderer.getContext();
const size = T.renderer.getDrawingBufferSize(new (T.camera.position.constructor)());
const attrs = gl.getContextAttributes();
const dbg = (() => { try { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? { renderer: gl.getParameter(e.UNMASKED_RENDERER_WEBGL), vendor: gl.getParameter(e.UNMASKED_VENDOR_WEBGL) } : null; } catch { return null; } })();
const timerExt = !!gl.getExtension('EXT_disjoint_timer_query_webgl2');
const info = T.renderer.info;
const cam = (T.echo?.viewCamera?.() ?? T.camera);
const monitor = W.document.getElementById('campus-monitor');
const shadow = T.env.sun;
const idle = T.idleState;
return {
  gpu: dbg, timerExt,
  glAttrs: { antialias: attrs.antialias, alpha: attrs.alpha, powerPreference: attrs.powerPreference, depth: attrs.depth, stencil: attrs.stencil },
  viewport: { inner: [W.innerWidth, W.innerHeight], dpr: +W.devicePixelRatio.toFixed(3), buffer: [Math.round(size.x), Math.round(size.y)], megapixels: +(size.x * size.y / 1e6).toFixed(3) },
  quality: { mode: T.performance.mode, level: T.performance.level, resolution: +T.performance.resolution.toFixed(3), pixelRatio: +T.renderer.getPixelRatio().toFixed(3), touchMode: T.touchMode, idle },
  postfx: { mode: T.postfx.mode, enabled: T.postfx.enabled, downsample: T.postfx.downsample },
  shadow: { enabled: T.renderer.shadowMap.enabled, type: T.renderer.shadowMap.type, castShadow: shadow.castShadow, mapSize: shadow.shadow.mapSize.toArray(), autoUpdate: shadow.shadow.autoUpdate, radius: shadow.shadow.radius, bias: shadow.shadow.bias, normalBias: shadow.shadow.normalBias, cam: { left: shadow.shadow.camera.left, right: shadow.shadow.camera.right, top: shadow.shadow.camera.top, bottom: shadow.shadow.camera.bottom, near: shadow.shadow.camera.near, far: shadow.shadow.camera.far } },
  camera: { pos: cam.position.toArray().map(v => +v.toFixed(1)), near: +cam.near.toFixed(3), far: cam.far, fov: cam.fov },
  fog: T.scene.fog ? { near: T.scene.fog.near, far: T.scene.fog.far } : null,
  lights: (() => { const n = {}; T.scene.traverse(o => { if (o.isLight) n[o.type] = (n[o.type] || 0) + 1; }); return n; })(),
  memory: { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? null },
  render: { calls: info.render.calls, triangles: info.render.triangles, points: info.render.points, lines: info.render.lines },
  reflection: JSON.parse(JSON.stringify(T.lakeReflection.stats)),
  panel: !!monitor, gamePaused: T.echo?.paused?.(), echoKeys: T.echo ? Object.keys(T.echo).slice(0, 40) : null,
  longTasks: globalThis.__longTasks?.slice(-5) ?? null,
};
