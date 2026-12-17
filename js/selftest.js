// 自测系统 ④：真浏览器里跑的自测（带 ?selftest=1 才会加载，平时零开销）。
//
// 单测（tests/*.test.mjs）能验规则和几何，验不了「真 GPU 上到底能不能站、会不会穿模」。
// 这里就在真场景里量：
//   1. 地面：绕全场随机撒点，问 physics.support —— 掉洞、陷进地面各几个
//   2. 灯杆：程序化灯杆的碰撞体数量要和场景里的灯对上
//   3. 标线：斑马线/球场线这类共面贴花必须开了 polygonOffset，否则就是一路闪
//   4. 相机与场景：位置不能是 NaN，三角面数量不能掉到 0
//   5. 帧率：连采 90 帧算平均
//
// 用法：http://127.0.0.1:8765/model-v2/index-game.html?echo=1&selftest=1&debug=1
// 结果同时打印到控制台、写进 globalThis.__selftest。

const MARKING = /斑马线|过街标线|球场线|停车位标线|车道黄|道路黄色虚线|白色分隔线|黄色中心虚线|盲道/;

let Box3, Vector3;

function boxes(twin) {
  const box = twin.walk?.box;
  Box3 = box?.constructor || Box3;
  Vector3 = box?.min?.constructor || Vector3;
  return Box3 && Vector3;
}

function sampleGround(twin, count) {
  const physics = twin.walk?.physics;
  const model = twin.walk?.model;
  if (!physics || !model || !boxes(twin)) return null;
  const bounds = new Box3().setFromObject(model);
  const width = bounds.max.x - bounds.min.x, depth = bounds.max.z - bounds.min.z;
  let tested = 0, holes = 0, buried = 0;
  const examples = [];
  // 固定步长的伪随机：每次跑点在同一个位置，出问题能复现
  let seed = 20261211;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < count; i++) {
    const x = bounds.min.x + random() * width;
    const z = bounds.min.z + random() * depth;
    const terrain = physics.terrain(x, z, 120);
    if (terrain === undefined) continue;
    tested++;
    const support = physics.support(x, z, 120);
    if (!Number.isFinite(support)) {
      holes++;
      if (examples.length < 5) examples.push(`掉洞 (${x.toFixed(0)}, ${z.toFixed(0)})`);
      continue;
    }
    const above = physics.terrain(x, z, support + 1);
    if (above !== undefined && above - support > .8) {
      buried++;
      if (examples.length < 5) examples.push(`陷落 (${x.toFixed(0)}, ${z.toFixed(0)}) 脚下 ${(above - support).toFixed(1)}m`);
    }
  }
  return { tested, holes, buried, examples };
}

function sampleFps(twin, frames = 90) {
  return new Promise(resolve => {
    let last = performance.now(), sum = 0, count = 0;
    const tick = now => {
      if (!count && now - last > 500) { last = now; return requestAnimationFrame(tick); }
      sum += now - last;
      last = now;
      if (++count < frames) return requestAnimationFrame(tick);
      resolve(Math.round(1000 / (sum / count)));
    };
    requestAnimationFrame(tick);
  });
}

function checkMarking(twin) {
  let found = 0, offset = 0, offsetMeshes = 0;
  const missed = [];
  twin.scene?.traverse(object => {
    if (!object.isMesh || !object.visible) return;
    const name = object.userData?.name || object.name || '';
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (materials.some(material => material?.polygonOffset === true)) offsetMeshes++;
    if (!MARKING.test(name)) return;
    for (const material of materials) {
      if (!material) continue;
      found++;
      if (material.polygonOffset === true) offset++;
      else if (missed.length < 4) missed.push(`${name}/${material.name || '未命名'}`);
    }
  });
  return { found, offset, offsetMeshes, missed };
}

export async function runSelfTest(twin) {
  const started = performance.now();
  const results = [];
  const add = (name, ok, detail) => results.push({ name, ok, detail });

  const physics = twin?.walk?.physics;
  add('物理世界', Boolean(physics), physics ? `碰撞体 ${physics.stats.colliders} · 三角 ${physics.stats.triangles}` : '没建起来');

  const camera = twin?.camera;
  const position = camera?.position;
  const finite = position && [position.x, position.y, position.z].every(Number.isFinite);
  const triangles = twin?.renderer?.info?.render?.triangles ?? 0;
  add('相机与渲染', Boolean(finite) && triangles > 0, finite ? `三角 ${triangles} / 帧` : '相机位置是 NaN');

  const ground = sampleGround(twin, 2000);
  if (ground) {
    const bad = ground.holes + ground.buried;
    add('地面站得住', bad === 0,
      `${ground.tested} 点：掉洞 ${ground.holes} / 陷落 ${ground.buried}${bad ? ' · ' + ground.examples.join('，') : ''}`);
  } else {
    add('地面站得住', false, '拿不到物理或模型');
  }

  const lamps = twin?.night?.lamps?.filter(lamp => !lamp.hidden)?.length ?? 0;
  const posts = physics?.lampPosts ?? 0;
  add('灯杆碰撞', lamps === 0 || posts >= lamps * .98, `灯 ${lamps} 根，碰撞体 ${posts} 个`);

  const marking = checkMarking(twin);
  // 共面贴花（斑马线、球场线、窗框）不带 polygonOffset 就会一路闪；数量太少说明材质没挂上
  const markingOk = marking.offsetMeshes >= 100
    && (marking.found === 0 || marking.offset / marking.found > .95);
  add('标线不闪', markingOk,
    `共面网格 ${marking.offsetMeshes} 个开了 polygonOffset，标线 ${marking.offset}/${marking.found}${marking.missed.length ? ' · 漏了 ' + marking.missed.join('，') : ''}`);

  const fps = await sampleFps(twin);
  add('帧率', fps >= 24, `${fps} fps（${Math.round(performance.now() - started)}ms 内测完）`);

  const failed = results.filter(result => !result.ok);
  const report = { pass: failed.length === 0, checks: results, fps, at: new Date().toISOString() };
  globalThis.__selftest = report;

  for (const result of results) {
    console[result.ok ? 'info' : 'error'](`[自测] ${result.ok ? '✓' : '✗'} ${result.name} · ${result.detail}`);
  }
  console.info(`[自测] ${results.length - failed.length} 项通过，${failed.length} 项失败`);
  return report;
}
