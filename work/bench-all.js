const sleep = ms => new Promise(r => setTimeout(r, ms));
// 复位自适应分辨率，保证都是 100%
T.performance.resetResolution();
await sleep(1200);
const gl = T.renderer.getContext();
const info = T.renderer.info;
const size = T.renderer.getDrawingBufferSize(new (T.camera.position.constructor)());
const baseRatio = T.renderer.getPixelRatio();
const out = {
  env: (() => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; })(),
  viewport: { inner: [W.innerWidth, W.innerHeight], dpr: +W.devicePixelRatio.toFixed(3), buffer: [Math.round(size.x), Math.round(size.y)], megapixels: +(size.x * size.y / 1e6).toFixed(3), pixelRatio: +baseRatio.toFixed(3) },
  quality: { mode: T.performance.mode, resolution: T.performance.resolution, level: T.performance.level, touchMode: T.touchMode },
  glAttrs: gl.getContextAttributes(),
  postfx: { mode: T.postfx.mode, enabled: T.postfx.enabled },
  shadow: { castShadow: T.env.sun.castShadow, mapSize: T.env.sun.shadow.mapSize.toArray(), autoUpdate: T.env.sun.shadow.autoUpdate, cam: [T.env.sun.shadow.camera.left, T.env.sun.shadow.camera.right, T.env.sun.shadow.camera.near, T.env.sun.shadow.camera.far] },
  memory: { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length },
  spots: {},
};
const spots = { grass: 185, campus: 411, lake: 786 };
for (const [name, m] of Object.entries(spots)) {
  W.__setMeters(m);
  await sleep(600); // 让 env/sun/streaming 跟上机位
  const spot = {};
  spot.steady = await W.__bench({}, 9);
  spot.shadowUpdate = await W.__bench({ shadow: true }, 9);
  spot.infoAfter = { calls: info.render.calls, tris: info.render.triangles };
  spot.mirror = { active: T.lakeReflection.stats.active, frames: T.lakeReflection.stats.frames };
  if (name === 'lake') {
    // 1) 关闭湖面倒影（只跳过镜像 pass，材质 patch 仍在）
    spot.noMirror = await W.__bench({ noMirror: true }, 9);
    // 2) 关闭阴影
    spot.noShadow = await W.__bench({}, 9, () => { T.env.sun.castShadow = false; }, () => { T.env.sun.castShadow = true; });
    // 3) 开启后处理（手机默认关）：full 档
    spot.postFull = await W.__bench({}, 9, () => { T.postfx.setMode('full'); }, () => { T.postfx.setMode('off'); });
    spot.postLight = await W.__bench({}, 9, () => { T.postfx.setMode('light'); }, () => { T.postfx.setMode('off'); });
    // 4) 分辨率 65%
    spot.res65 = await W.__bench({}, 9, () => { T.renderer.setPixelRatio(baseRatio * 0.65); }, () => { T.renderer.setPixelRatio(baseRatio); });
    const s2 = T.renderer.getDrawingBufferSize(new (T.camera.position.constructor)());
    spot.res65.size = [Math.round(s2.x), Math.round(s2.y)];
    // 5) 分辨率 80%（介于 65 与 100）
    spot.res80 = await W.__bench({}, 9, () => { T.renderer.setPixelRatio(baseRatio * 0.8); }, () => { T.renderer.setPixelRatio(baseRatio); });
    spot.postfxEnabledAtEnd = T.postfx.enabled;
  }
  out.spots[name] = spot;
}
W.__setMeters(411);
out.qualityEnd = { resolution: T.performance.resolution, buffer: (() => { const s = T.renderer.getDrawingBufferSize(new (T.camera.position.constructor)()); return [Math.round(s.x), Math.round(s.y)]; })() };
return out;
