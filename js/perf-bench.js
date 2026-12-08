// 真机 GPU 跑分页：?perf=1
//
// 目标是把「每帧成本」拆成两个可用的系数：
//   t(MP) = 固定成本 a（顶点/调用/JS） + 每 MP 填充成本 b
// 做法要点（都是在真机上踩过的坑）：
//   1. 等合批跑完再测：手机合批是逐帧 3ms 推进的，早测会拿到 1000+ draw call 的假数据；
//   2. readPixels 强制等 GPU 画完，但 iOS 上一次 readback 本身要十几毫秒——
//      所以连读两次，用第二次（已同步，几乎立即返回）扣掉同步开销；
//   3. 多分辨率采样后线性拟合，避免单点噪声/降频误导结论；
//   4. 一档「只剩天空」测出几何为零时的地板，验证拟合是否可信。
const WARMUP = 8;
const SAMPLES = 16;
const SETTLE_MS = 15000;   // 给合批留时间

// 副本：跑分要走和游戏一样的渲染路径（含后处理），否则会低估真实开销
function measureOnce(renderer, scene, camera, gl, pixel, draw) {
  const t0 = performance.now();
  draw(scene, camera);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const t1 = performance.now();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);  // 已同步，耗时≈纯回读开销
  const t2 = performance.now();
  return { total: t1 - t0, sync: t2 - t1 };
}

function collectMeshes(scene) {
  const list = [];
  scene.traverse(o => { if (o.isMesh && o.visible) list.push(o); });
  return list;
}

// 把场景材质降到「无环境反射 / 无凹凸法线 / 全粗糙不反光」的水平，
// 只用于跑分对照：用来量出每像素里到底有多少是 PBR 与环境反射的开销。
function applyCheapMaterials(scene) {
  const saved = { env: scene.environment, materials: [] };
  scene.environment = null;
  const seen = new Set();
  scene.traverse(o => {
    if (!o.isMesh) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
      if (!m?.isMeshStandardMaterial || seen.has(m)) continue;
      seen.add(m);
      saved.materials.push([m, {
        bumpMap: m.bumpMap, normalMap: m.normalMap, envMap: m.envMap, envMapIntensity: m.envMapIntensity,
        roughness: m.roughness, metalness: m.metalness,
      }]);
      m.bumpMap = null; m.normalMap = null; m.envMap = null;
      m.envMapIntensity = 0; m.roughness = 0.92; m.metalness = 0;
      m.needsUpdate = true;
    }
  });
  return () => {
    scene.environment = saved.env;
    for (const [m, prev] of saved.materials) {
      Object.assign(m, prev);
      m.needsUpdate = true;
    }
  };
}

export function runBench({ renderer, scene, camera, model, quality }) {
  const draw = (scene, camera) => window.twin?.postfx?.enabled
    ? window.twin.postfx.render(scene, camera)
    : renderer.render(scene, camera);
  const gl = renderer.getContext();
  const info = renderer.info;
  const width = innerWidth, height = innerHeight;
  const shortSide = Math.min(width, height);
  const dpr = globalThis.devicePixelRatio || 1;
  const gpu = (() => {
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } catch { return 'unknown'; }
  })();
  const pixel = new Uint8Array(4);

  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0c1116f5;color:#dce8f4;font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;padding:16px 18px;overflow:auto;-webkit-user-select:text;user-select:text';
  const title = document.createElement('div');
  title.textContent = 'GPU 跑分中…（约 20 秒，先别切屏）';
  title.style.cssText = 'font-size:15px;font-weight:600;color:#fff;margin-bottom:10px';
  const log = document.createElement('pre');
  log.style.cssText = 'margin:0;white-space:pre-wrap;font:inherit';
  const copy = document.createElement('button');
  copy.textContent = '复制结果';
  copy.style.cssText = 'margin-top:14px;padding:9px 16px;border-radius:8px;border:1px solid #2d4054;background:#152131;color:#cfe3f7;font:inherit';
  overlay.append(title, log, copy);
  document.body.append(overlay);

  const lines = [];
  const say = text => { lines.push(text); log.textContent = lines.join('\n'); };
  const originalRatio = renderer.getPixelRatio();

  function sample(scale, { hideGeometry = false, hideHalfTriangles = false, cheapMaterials = false } = {}) {
    renderer.setDrawingBufferSize(width, height, scale);
    let hidden = null;
    if (hideGeometry) {
      hidden = collectMeshes(scene);
      for (const mesh of hidden) mesh.visible = false;
    } else if (hideHalfTriangles) {
      // 按面数从大到小藏到「剩一半」，用来判断耗时是否跟三角面线性相关
      const all = collectMeshes(scene).map(mesh => {
        const g = mesh.geometry;
        const tris = ((g.index ? g.index.count : g.attributes.position.count) / 3) * (mesh.isInstancedMesh ? mesh.count : 1);
        return { mesh, tris };
      }).filter(entry => entry.tris > 0).sort((a, b) => b.tris - a.tris);
      const total = all.reduce((sum, entry) => sum + entry.tris, 0);
      hidden = [];
      let removed = 0;
      for (const entry of all) {
        if (removed >= total / 2) break;
        entry.mesh.visible = false;
        hidden.push(entry.mesh);
        removed += entry.tris;
      }
    }
    const restoreCheap = cheapMaterials ? applyCheapMaterials(scene) : null;
    renderer.compile(scene, camera);
    for (let i = 0; i < WARMUP; i++) draw(scene, camera);
    const net = [];
    let syncSum = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const { total, sync } = measureOnce(renderer, scene, camera, gl, pixel, draw);
      syncSum += sync;
      net.push(Math.max(0.1, total - sync));
    }
    net.sort((a, b) => a - b);
    const median = net[Math.floor(net.length / 2)];
    const result = {
      ms: median,
      sync: syncSum / SAMPLES,
      buffer: [renderer.domElement.width, renderer.domElement.height],
      tris: info.render.triangles,
      calls: info.render.calls,
    };
    if (hidden) for (const mesh of hidden) mesh.visible = true;
    restoreCheap?.();
    return result;
  }

  (async () => {
    try {
      // 等合批完成：draw call 连续 3 次采样不变才算稳定
      say('等待合批完成…');
      const settleStart = performance.now();
      let lastCalls = -1, stable = 0;
      while (performance.now() - settleStart < SETTLE_MS) {
        draw(scene, camera);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const calls = info.render.calls;
        stable = calls === lastCalls ? stable + 1 : 0;
        lastCalls = calls;
        if (stable >= 3) break;
        await new Promise(resolve => setTimeout(resolve, 400));
      }
      const settleMs = Math.round(performance.now() - settleStart);
      const batch = globalThis.__batchStats;
      let visibleMeshes = 0;
      scene.traverse(o => { if (o.isMesh && o.visible) visibleMeshes++; });
      say(`合批 ${batch ? `${batch.sourceMeshes} 个合并成 ${batch.batches} 批` : '未完成（还在逐帧推进）'}`
        + ` · 稳定 ${settleMs} ms · 可见网格 ${visibleMeshes} · draw call ${lastCalls}`);
      say('');

      const lowScale = Math.min(dpr, 1.14) * (quality?.resolution ?? 1);
      const scale720 = 720 / shortSide;
      const scale1080 = 1080 / shortSide;

      const low = sample(lowScale);
      const p720 = sample(scale720);
      const p1080 = sample(scale1080);
      const half = sample(scale1080, { hideHalfTriangles: true });
      const cheap = sample(scale1080, { cheapMaterials: true });
      const sky = sample(scale1080, { hideGeometry: true });

      const mp = r => (r.buffer[0] * r.buffer[1]) / 1e6;
      const fmt = (label, r) => `${label}  ${r.buffer[0]}×${r.buffer[1]}（${mp(r).toFixed(2)} MP）`
        + `  ${r.ms.toFixed(1)} ms → ${(1000 / r.ms).toFixed(0)} fps 上限`
        + `  · 三角面 ${(r.tris / 1e6).toFixed(2)}M · call ${r.calls} · 回读开销 ${r.sync.toFixed(1)}ms`;
      say(fmt('① 当前流畅分辨率', low));
      say(fmt('② 720p', p720));
      say(fmt('③ 1080p', p1080));
      say(fmt('④ 1080p · 砍掉大半三角面', half));
      say(fmt('⑤ 1080p · 材质降级（关反射/凹凸）', cheap));
      say(fmt('⑥ 1080p · 只剩天空', sky));
      say('');

      // 用 ①②③ 拟合 t = 固定 + 每MP × MP
      const pts = [[mp(low), low.ms], [mp(p720), p720.ms], [mp(p1080), p1080.ms]];
      const n = pts.length;
      const sx = pts.reduce((s, p) => s + p[0], 0), sy = pts.reduce((s, p) => s + p[1], 0);
      const sxx = pts.reduce((s, p) => s + p[0] * p[0], 0), sxy = pts.reduce((s, p) => s + p[0] * p[1], 0);
      const perMp = (n * sxy - sx * sy) / (n * sxx - sx * sx);
      const fixed = (sy - perMp * sx) / n;

      say(`拟合：固定成本 ${fixed.toFixed(1)} ms + 每 MP ${perMp.toFixed(2)} ms`);
      say(`1080p 预测 ${(fixed + perMp * mp(p1080)).toFixed(1)} ms（实测 ${p1080.ms.toFixed(1)}）`);
      const geom = p1080.ms - sky.ms;
      const halfGeom = half.ms - sky.ms;
      say(`几何成本 ${geom.toFixed(1)} ms · 砍半后 ${halfGeom.toFixed(1)} ms（比例 ${(halfGeom / geom).toFixed(2)}）`);
      say(`每百万三角面 ≈ ${(geom / (p1080.tris / 1e6)).toFixed(1)} ms`);
      say(`材质降级省 ${(p1080.ms - cheap.ms).toFixed(1)} ms（${p1080.ms.toFixed(1)} → ${cheap.ms.toFixed(1)}）`);
      say('');
      const verdict = (() => {
        if (p1080.ms <= 16.7) return '1080p 已经能跑满 60 帧。';
        const cheapGain = p1080.ms - cheap.ms;
        const ratio = halfGeom / geom;
        const fillShare = perMp * mp(p1080) / p1080.ms;
        if (cheapGain >= p1080.ms * 0.3) return `材质降级省 ${cheapGain.toFixed(0)}ms（约 ${(cheapGain / p1080.ms * 100).toFixed(0)}%），先做「流畅档材质降级」，再配合压面数。`;
        if (ratio < 0.7 && fillShare < 0.5) return `几何随面数线性（砍半 → ${(ratio * 100).toFixed(0)}%），要 60 帧得把三角面压到 ${(p1080.tris * 16.7 / p1080.ms / 1e6 * 0.8).toFixed(1)}M 以下。`;
        if (fillShare >= 0.5) return `填充占 ${(fillShare * 100).toFixed(0)}%，但降材质只省 ${cheapGain.toFixed(0)}ms，得靠降分辨率或更低成本着色器。`;
        return '几何与填充各占一半，两条都要压。';
      })();
      say(verdict);
      title.textContent = 'GPU 跑分完成';
      copy.onclick = () => {
        const text = [gpu, `${width}×${height} css dpr ${dpr} 画质 ${quality?.mode ?? '?'}`, ...lines].join('\n');
        navigator.clipboard?.writeText(text).then(() => { copy.textContent = '已复制'; }, () => { copy.textContent = '复制失败，请截图'; });
      };
      globalThis.__perfBench = {
        gpu, screen: [width, height], dpr, quality: quality?.mode, settleMs,
        results: { low, p720, p1080, half, cheap, sky },
        fit: { fixedMs: +fixed.toFixed(1), perMpMs: +perMp.toFixed(2) },
        geometry: { fullMs: +geom.toFixed(1), halfMs: +halfGeom.toFixed(1), ratio: +(halfGeom / geom).toFixed(2) },
        verdict,
      };
    } catch (error) {
      say('跑分出错：' + error.message);
    } finally {
      renderer.setDrawingBufferSize(width, height, originalRatio);
    }
  })();
}
