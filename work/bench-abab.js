const sleep = ms => new Promise(r => setTimeout(r, ms));
// 退出深度待机（保持 lastMotion 处于偏移后的时钟域），并复位自适应分辨率到 100%
W.__cam.rotateY(0.01); T.requestRender(2); await sleep(120); W.__cam.rotateY(-0.01); T.requestRender(2); await sleep(400);
T.performance.resetResolution(); T.requestRender(2); await sleep(900);
const V2 = T.camera.position.constructor;
const size = T.renderer.getDrawingBufferSize(new V2());
const info0 = { buffer: [Math.round(size.x), Math.round(size.y)], resolution: T.performance.resolution, ratio: +T.renderer.getPixelRatio().toFixed(3) };

const stats = rows => {
  const med = k => { const a = rows.map(r => r[k]).sort((x, y) => x - y); return +a[Math.floor(a.length / 2)].toFixed(2); };
  const avg = k => +(rows.reduce((s, r) => s + r[k], 0) / rows.length).toFixed(2);
  return { n: rows.length, gpuMed: med('gpu'), gpuAvg: avg('gpu'), cpuMed: med('cpu'), cpuAvg: avg('cpu'), calls: med('calls'), tris: med('tris') };
};

// ABAB 两块：A/B 各 8 帧，丢弃头 2 帧，两轮合并。setA/setB 在同一块内保持状态。
async function abab(label, setA, setB) {
  const rowsA = [], rowsB = [];
  for (let round = 0; round < 2; round++) {
    for (const [tag, set] of [['A', setA], ['B', setB]]) {
      await set();
      const rows = [];
      for (let i = 0; i < 8; i++) { rows.push(await W.__gpuFrame()); await sleep(15); }
      for (let i = 2; i < 8; i++) (tag === 'A' ? rowsA : rowsB).push(rows[i]);
    }
  }
  return { label, A: stats(rowsA), B: stats(rowsB) };
}

const result = { info0, results: [] };

// 1) 411m：零强度点光/聚光隐藏
W.__setMeters(411); await sleep(500);
{
  const saved = [];
  result.zeroLights = await abab('campus 411m：A=现状(9灯) B=隐藏零强度点/聚光(3灯)',
    async () => { while (saved.length) { const [o, v] = saved.pop(); o.visible = v; } },
    async () => { T.scene.traverse(o => { if ((o.isPointLight || o.isSpotLight) && o.intensity <= 0 && o.visible) { saved.push([o, o.visible]); o.visible = false; } }); });
}

// 2) 786m：镜像 pass 开/关
W.__setMeters(786); await sleep(600);
result.lake = {};
{
  const realRender = T.lakeReflection.render;
  result.results.push(await abab('lake 786m：A=正常 B=跳过镜像pass',
    async () => { T.lakeReflection.render = realRender; },
    async () => { T.lakeReflection.render = () => {}; }));
  T.lakeReflection.render = realRender;
}

// 3) 65% 像素比
const baseRatio = T.renderer.getPixelRatio();
{
  const rowsA = [], rowsB = [];
  for (let round = 0; round < 2; round++) {
    T.renderer.setPixelRatio(baseRatio); await sleep(80);
    const ra = []; for (let i = 0; i < 8; i++) { ra.push(await W.__gpuFrame()); await sleep(15); }
    for (let i = 2; i < 8; i++) rowsA.push(ra[i]);
    T.renderer.setPixelRatio(baseRatio * 0.65); await sleep(80);
    const s = T.renderer.getDrawingBufferSize(new V2()); const size65 = [Math.round(s.x), Math.round(s.y)];
    const rb = []; for (let i = 0; i < 8; i++) { rb.push(await W.__gpuFrame()); await sleep(15); }
    for (let i = 2; i < 8; i++) rowsB.push(rb[i]);
    if (round === 0) result.size65 = size65;
  }
  T.renderer.setPixelRatio(baseRatio); await sleep(120);
  result.res65 = { label: 'lake 786m：A=100% B=65% 像素比', A: stats(rowsA), B: stats(rowsB), size65: result.size65 };
}

// 4) 阴影重算单帧成本：A=普通帧 B=needsUpdate（用替换包装）
{
  const realGpuFrame = W.__gpuFrame;
  const rowsA = [], rowsB = [];
  for (let round = 0; round < 2; round++) {
    const ra = []; for (let i = 0; i < 8; i++) { ra.push(await realGpuFrame()); await sleep(15); }
    for (let i = 2; i < 8; i++) rowsA.push(ra[i]);
    const rb = []; for (let i = 0; i < 8; i++) { rb.push(await realGpuFrame({ shadow: true })); await sleep(15); }
    for (let i = 2; i < 8; i++) rowsB.push(rb[i]);
  }
  result.shadowUpdate = { label: 'lake 786m：A=普通帧 B=含阴影重算', A: stats(rowsA), B: stats(rowsB) };
}
W.__setMeters(411);
const sEnd = T.renderer.getDrawingBufferSize(new V2());
result.end = { resolution: T.performance.resolution, buffer: [Math.round(sEnd.x), Math.round(sEnd.y)] };
return result;
