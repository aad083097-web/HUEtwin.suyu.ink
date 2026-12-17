// 安装：性能时钟偏移（绕过待机降帧）、固定机位相机、帧耗时测量辅助
if (!W.__realNow) {
  W.__realNow = W.performance.now.bind(W.performance);
  W.performance.now = () => W.__realNow() + 1e9;
}
if (!W.__lap) W.__lap = await import(W.location.origin + '/model-v2/js/perf-lap.mjs?v=audit1');
const lap = W.__lap, model = T.walk.model, V = T.camera.position.constructor;
if (!W.__cam) {
  W.__cam = T.echo.viewCamera().clone();
  T.echo.viewCamera = () => W.__cam;
}
W.__setMeters = (meter) => {
  const [x, z, dx, dz] = lap.pose(meter);
  const p = new V(), t = new V();
  W.__cam.position.copy(model.localToWorld(p.set(x, 1.85, z)));
  W.__cam.lookAt(model.localToWorld(t.set(x + dx * 16, 1.15, z + dz * 16)));
  W.__cam.updateMatrixWorld();
  W.__cam.updateProjectionMatrix();
};
W.__gpuFrame = async (opts = {}) => {
  const info = T.renderer.info, gl = T.renderer.getContext();
  info.autoReset = false; info.reset();
  const cam = T.echo.viewCamera();
  if (opts.shadow) T.env.sun.shadow.needsUpdate = true;
  const ext = W.__tq || (W.__tq = gl.getExtension('EXT_disjoint_timer_query_webgl2'));
  if (!ext) return { error: 'no timer ext' };
  const q = gl.createQuery();
  gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
  const t0 = W.__realNow();
  if (!opts.noMirror) T.lakeReflection.render(T.renderer, T.scene, cam, T.env.sky, T.performance.mode, 0, 0);
  T.postfx.render(T.scene, cam);
  const t1 = W.__realNow();
  gl.endQuery(ext.TIME_ELAPSED_EXT);
  const calls = info.render.calls, tris = info.render.triangles;
  let guard = 0;
  while (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && guard++ < 800) await new Promise(r => setTimeout(r, 1));
  const gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
  gl.deleteQuery(q);
  return { cpu: +(t1 - t0).toFixed(2), gpu: +gpu.toFixed(2), calls, tris };
};
W.__bench = async (opts = {}, n = 11, setup = null, restore = null) => {
  setup?.();
  for (let i = 0; i < 3; i++) await W.__gpuFrame(opts);
  const rows = [];
  for (let i = 0; i < n; i++) { rows.push(await W.__gpuFrame(opts)); await new Promise(r => setTimeout(r, 20)); }
  restore?.();
  if (rows[0]?.error) return rows[0];
  const med = k => { const a = rows.map(r => r[k]).sort((x, y) => x - y); return +a[Math.floor(n / 2)].toFixed(2); };
  const g = rows.map(r => r.gpu).sort((x, y) => x - y);
  return { cpu: med('cpu'), gpu: med('gpu'), gpuMin: +g[0].toFixed(2), gpuMax: +g[n - 1].toFixed(2), calls: med('calls'), tris: med('tris') };
};
// 让游戏循环把 lastMotion 更新到偏移后的时钟域，并退出深度待机
W.__cam.rotateY(0.02); T.requestRender(2); await new Promise(r => setTimeout(r, 150));
W.__cam.rotateY(-0.02); T.requestRender(2); await new Promise(r => setTimeout(r, 300));
T.performance.resetResolution(); T.requestRender(3); await new Promise(r => setTimeout(r, 900));
const sz = T.renderer.getDrawingBufferSize(new (T.camera.position.constructor)());
return { patched: !!W.__realNow, idle: T.idleState, resolution: T.performance.resolution, mode: T.performance.mode, buffer: [Math.round(sz.x), Math.round(sz.y)], pixelRatio: +T.renderer.getPixelRatio().toFixed(3) };
