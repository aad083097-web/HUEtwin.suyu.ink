// 把交付的原始 glb 压成游戏用的 campus-<hash>.glb + .glb.gz，并写出对应的流式清单。
// 压缩形式与现有校园模型完全一致：glTF-Transform 4.4.2 / Draco 几何 / WebP 贴图 / gzip。
//
//   node tools/build-campus-variant.mjs <输入.glb> <变体id> <显示名> [--out models/campus-blocks]
//
// 产出：campus-<rev>.glb、campus-<rev>.glb.gz、manifest-campus-stream-<id>.json
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, basename } from 'node:path';

const CLI = '/Users/suyu/.npm-global/lib/node_modules/@gltf-transform/cli/node_modules';
const { NodeIO } = await import(`${CLI}/@gltf-transform/core/dist/index.js`);
const { ALL_EXTENSIONS } = await import(`${CLI}/@gltf-transform/extensions/dist/index.js`);
const { dedup, prune, draco, textureCompress } = await import(`${CLI}/@gltf-transform/functions/dist/index.js`);
const { MeshoptSimplifier } = await import(`${CLI}/meshoptimizer/index.js`);
await MeshoptSimplifier.ready;
const draco3d = (await import(`${CLI}/draco3dgltf/draco3dgltf.js`)).default;
const sharp = (await import(`${CLI}/sharp/lib/index.js`)).default;

const args = process.argv.slice(2);
const positional = args.filter(arg => !arg.startsWith('--'));
const outFlag = args.indexOf('--out');
const outDir = outFlag >= 0 ? args[outFlag + 1] : 'models/campus-blocks';
const stripFlag = args.indexOf('--strip-lamps');
const stripLampsPath = stripFlag >= 0 ? args[stripFlag + 1] : '';
const refFlag = args.indexOf('--ref-bounds');
const refBounds = refFlag >= 0 ? args[refFlag + 1].split(',').map(Number) : null;
const dropUnderlay = args.includes('--drop-underlay');
const stripSea = args.includes('--strip-sea');
const stripCoreTrees = args.includes('--strip-core-trees');
const optimizePerf = args.includes('--optimize-perf');
const uncompressed = args.includes('--uncompressed');
const splitOuter = args.includes('--split-outer-buildings');
const restoreFlag = args.indexOf('--restore-paths');
const restorePathsGlb = restoreFlag >= 0 ? args[restoreFlag + 1] : '';
const flagValues = new Set([outFlag, stripFlag, refFlag, restoreFlag].filter(i => i >= 0).map(i => i + 1));
const positionalArgs = args.filter((arg, i) => !arg.startsWith('--') && !flagValues.has(i));
const [input, id, label] = positionalArgs;
if (!input || !id) {
  console.error('用法：node tools/build-campus-variant.mjs <输入.glb> <变体id> <显示名> [--out 目录]');
  process.exit(2);
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'draco3d.decoder': await draco3d.createDecoderModule(),
});

const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
const maxFlag = args.indexOf('--max-mb');
const maxMb = maxFlag >= 0 ? Number(args[maxFlag + 1]) : 0;
console.log(`[${id}] 读取 ${basename(input)} …`);
const doc = await io.read(input);
const prims = doc.getRoot().listMeshes().reduce((n, mesh) => n + mesh.listPrimitives().length, 0);
console.log(`[${id}] ${stamp()} ${doc.getRoot().listMeshes().length} mesh / ${prims} primitive / ${doc.getRoot().listMaterials().length} material`);

function stripBakedLamps(doc, lampsPath) {
  const lamps = JSON.parse(readFileSync(lampsPath, 'utf8')).lamps || [];
  // 线上数据库手工投放的路灯/投光灯坐标：剔除雪境模型里与其重合的旧灯杆（以线上路灯为主）
  const onlineLamps = [
    [63.09, 289.67], [-48.04, 289.57],
    [-41.82, 330.61], [-41.84, 361.99], [-9.82, 363.52], [-10.82, 330.25],
    [22.1, 331.49], [23.63, 364.54], [59.88, 363.56], [57.95, 331.03],
    [-36.18, 7.37], [-35.99, 40.62], [-36.31, 69.9], [50, 70], [50, 36], [50, 6],
    [-37.04, -26.92], [-61.13, -26.92], [-85.67, -26.92], [-18.17, -26.52],
    [1.13, -26.66], [27.83, -27.38], [51.83, -27.38], [73.83, -27.38], [111.01, -27.62],
    [-679, -361.5], [-677, -361.5],
    [764.95, -280.41], [681.27, -428.62], [688.49, -273.75], [763.97, -428.45], [765.97, -428.45],
  ];
  if (!lamps.length && !onlineLamps.length) return;
  const grid = new Map();
  for (const [lx, lz] of lamps) {
    const cx = Math.floor(lx / 6), cz = Math.floor(lz / 6);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const k = `${cx + dx},${cz + dz}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push([lx, lz]);
    }
  }
  const nearLamp = (x, z, r) => {
    const list = grid.get(`${Math.floor(x / 6)},${Math.floor(z / 6)}`);
    if (!list) return false;
    const r2 = r * r;
    for (const [lx, lz] of list) if ((x - lx) * (x - lx) + (z - lz) * (z - lz) <= r2) return true;
    return false;
  };
  const nearOnlineLamp = (x, z, r) => {
    const r2 = r * r;
    for (const [lx, lz] of onlineLamps) if ((x - lx) * (x - lx) + (z - lz) * (z - lz) <= r2) return true;
    return false;
  };
  let removedTris = 0, removedComps = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of [...mesh.listPrimitives()]) {
      const mat = prim.getMaterial()?.getName() || '';
      if (mat !== '金属 1' && mat !== '校园材质 34' && mat !== '积雪 11' && mat !== '校园材质 10') continue;
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const idx = idxAcc?.getArray();
      const vCount = pos.length / 3;
      const tCount = (idx ? idx.length : vCount) / 3;
      const parent = Int32Array.from({ length: vCount }, (_, i) => i);
      const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
      const unite = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
      const posMap = new Map();
      for (let i = 0; i < vCount; i++) {
        const key = `${Math.round(pos[i * 3] * 100)},${Math.round(pos[i * 3 + 1] * 100)},${Math.round(pos[i * 3 + 2] * 100)}`;
        const prev = posMap.get(key);
        if (prev !== undefined) unite(i, prev);
        else posMap.set(key, i);
      }
      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        unite(i0, i1); unite(i0, i2);
      }
      const comps = new Map();
      for (let t = 0; t < tCount; t++) {
        const r = find(idx ? idx[t * 3] : t * 3);
        let c = comps.get(r);
        if (!c) { c = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity }; comps.set(r, c); }
        for (let k = 0; k < 3; k++) {
          const vi = idx ? idx[t * 3 + k] : t * 3 + k;
          const x = pos[vi * 3], y = pos[vi * 3 + 1], z = pos[vi * 3 + 2];
          if (x < c.minX) c.minX = x; if (x > c.maxX) c.maxX = x;
          if (y < c.minY) c.minY = y; if (y > c.maxY) c.maxY = y;
          if (z < c.minZ) c.minZ = z; if (z > c.maxZ) c.maxZ = z;
        }
      }
      const drop = new Set();
      for (const [r, c] of comps) {
        const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2;
        const sx = c.maxX - c.minX, sy = c.maxY - c.minY, sz = c.maxZ - c.minZ;
        const isFlagpole = Math.hypot(cx - 9.8, cz - 374.0) < 3.5;
        const inCore = cx > -820 && cx < 830 && cz > -635 && cz < 640;
        let isLamp = false;
        if (!isFlagpole) {
          if (mat === '校园材质 34') {
            isLamp = sx <= 4.5 && sz <= 4.5 && c.maxY >= 1.5 && c.maxY <= 16.5 && (nearLamp(cx, cz, 3.0) || nearOnlineLamp(cx, cz, 10.0));
          } else if (mat === '校园材质 10') {
            // 雪境模型广场与道路残留的黑色独杆路灯（校园材质 10），全部剔除以线上路灯为准
            isLamp = inCore && sx <= 2.4 && sz <= 2.4 && sy >= 2.2 && c.minY <= 1.5 && c.maxY <= 16.5;
          } else if (mat === '金属 1') {
            isLamp = (sx <= 4.5 && sz <= 4.5 && c.maxY >= 2.0 && c.maxY <= 16.5 && (nearLamp(cx, cz, 2.8) || nearOnlineLamp(cx, cz, 10.0)))
              || (sx <= 1.5 && sz <= 1.5 && c.maxY <= 2.5 && (nearLamp(cx, cz, 1.0) || nearOnlineLamp(cx, cz, 5.0)));
          } else if (mat === '积雪 11') {
            isLamp = sx <= 2.0 && sz <= 2.0 && c.minY >= 2.0 && c.maxY <= 16.5 && (nearLamp(cx, cz, 2.8) || nearOnlineLamp(cx, cz, 10.0));
          }
        }
        if (isLamp) { drop.add(r); removedComps++; }
      }
      if (!drop.size) continue;
      const kept = [];
      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        if (drop.has(find(i0))) { removedTris++; continue; }
        kept.push(i0, i1, i2);
      }
      if (!kept.length) {
        mesh.removePrimitive(prim);
        prim.dispose();
      } else if (idxAcc) {
        idxAcc.setArray(idx instanceof Uint16Array ? new Uint16Array(kept) : new Uint32Array(kept));
      } else {
        const newIdx = doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept)).setBuffer(posAcc.getBuffer());
        prim.setIndices(newIdx);
      }
    }
  }
  console.log(`[${id}] ${stamp()} 剔除模型自带路灯：${removedComps} 个构件 / ${removedTris.toLocaleString()} 三角`);
}

function dropSnowUnderlay(doc) {
  // Raise recessed lake water surfaces so lakes look full and close to shore:
  // 精工湖 (-3.50 -> -1.10), 西湿地 (-1.15 -> -0.55), 东池塘 (-0.85 -> -0.50)
  let raisedWaterVerts = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial()?.getName() !== '湖水 22') continue;
      const posAcc = prim.getAttribute('POSITION');
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      let changed = false;
      for (let i = 1; i < pos.length; i += 3) {
        const y = pos[i];
        if (y < -2.0) { pos[i] = -1.10; changed = true; raisedWaterVerts++; }
        else if (y < -0.95) { pos[i] = -0.55; changed = true; raisedWaterVerts++; }
        else if (y < -0.62) { pos[i] = -0.50; changed = true; raisedWaterVerts++; }
      }
      if (changed) posAcc.setArray(pos);
    }
  }
  console.log(`[${id}] ${stamp()} 抬高湖泊水位（精工湖 -1.10m / 西湿地 -0.55m / 东池塘 -0.50m）：${raisedWaterVerts.toLocaleString()} 个顶点`);

  // Rasterize recessed lakes (湖水 22 with y < -0.5) onto a 2m grid so the lake bank
  // slopes smoothly from y = -0.45 down to waterY - 0.15 instead of a sheer vertical drop.
  const cell = 2;
  const minX = -600, maxX = 600, minZ = -500, maxZ = 400;
  const W = Math.ceil((maxX - minX) / cell), H = Math.ceil((maxZ - minZ) / cell);
  const waterYGrid = new Float32Array(W * H).fill(NaN);
  const toI = x => Math.floor((x - minX) / cell);
  const toJ = z => Math.floor((z - minZ) / cell);
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial()?.getName() !== '湖水 22') continue;
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const idx = idxAcc?.getArray();
      const tCount = (idx ? idx.length : pos.length / 3) / 3;
      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        const wy = (pos[i0 * 3 + 1] + pos[i1 * 3 + 1] + pos[i2 * 3 + 1]) / 3;
        if (wy > -0.46) continue;
        const ax = pos[i0 * 3], az = pos[i0 * 3 + 2];
        const bx = pos[i1 * 3], bz = pos[i1 * 3 + 2];
        const cx = pos[i2 * 3], cz = pos[i2 * 3 + 2];
        const x0 = Math.max(0, toI(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, toI(Math.max(ax, bx, cx)));
        const z0 = Math.max(0, toJ(Math.min(az, bz, cz))), z1 = Math.min(H - 1, toJ(Math.max(az, bz, cz)));
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(d) < 1e-9) continue;
        for (let cj = z0; cj <= z1; cj++) {
          const pz = minZ + (cj + 0.5) * cell;
          for (let ci = x0; ci <= x1; ci++) {
            const px = minX + (ci + 0.5) * cell;
            const u = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d;
            const v = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d;
            if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001) {
              const k = cj * W + ci;
              if (Number.isNaN(waterYGrid[k]) || wy < waterYGrid[k]) waterYGrid[k] = wy;
            }
          }
        }
      }
    }
  }
  // 2-pass Chamfer distance (in meters) from non-water shore into water cells
  const dist = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) dist[i] = Number.isNaN(waterYGrid[i]) ? 0 : 1e6;
  const diag = cell * Math.SQRT2;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    if (dist[k] === 0) continue;
    let d = dist[k];
    if (i > 0) d = Math.min(d, dist[k - 1] + cell);
    if (j > 0) d = Math.min(d, dist[k - W] + cell);
    if (i > 0 && j > 0) d = Math.min(d, dist[k - W - 1] + diag);
    if (i < W - 1 && j > 0) d = Math.min(d, dist[k - W + 1] + diag);
    dist[k] = d;
  }
  for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
    const k = j * W + i;
    if (dist[k] === 0) continue;
    let d = dist[k];
    if (i < W - 1) d = Math.min(d, dist[k + 1] + cell);
    if (j < H - 1) d = Math.min(d, dist[k + W] + cell);
    if (i < W - 1 && j < H - 1) d = Math.min(d, dist[k + W + 1] + diag);
    if (i > 0 && j < H - 1) d = Math.min(d, dist[k + W - 1] + diag);
    dist[k] = d;
  }

  let sloped = 0, droppedCoarse = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial()?.getName() !== '积雪 11') continue;
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const idx = idxAcc?.getArray();
      const vCount = pos.length / 3;
      const tCount = (idx ? idx.length : vCount) / 3;
      const coarseVert = new Uint8Array(vCount);
      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        if (pos[i0 * 3 + 1] > -0.43 || pos[i0 * 3 + 1] < -0.47 ||
            pos[i1 * 3 + 1] > -0.43 || pos[i1 * 3 + 1] < -0.47 ||
            pos[i2 * 3 + 1] > -0.43 || pos[i2 * 3 + 1] < -0.47) continue;
        const dx = Math.max(pos[i0 * 3], pos[i1 * 3], pos[i2 * 3]) - Math.min(pos[i0 * 3], pos[i1 * 3], pos[i2 * 3]);
        const dz = Math.max(pos[i0 * 3 + 2], pos[i1 * 3 + 2], pos[i2 * 3 + 2]) - Math.min(pos[i0 * 3 + 2], pos[i1 * 3 + 2], pos[i2 * 3 + 2]);
        if (dx > 20 || dz > 20) { coarseVert[i0] = 1; coarseVert[i1] = 1; coarseVert[i2] = 1; }
      }
      let changed = false;
      for (let v = 0; v < vCount; v++) {
        const y = pos[v * 3 + 1];
        if (y > -0.43 || y < -0.47) continue;
        if (coarseVert[v]) {
          pos[v * 3 + 1] = -3.57;
          droppedCoarse++;
          changed = true;
          continue;
        }
        const ci = toI(pos[v * 3]), cj = toJ(pos[v * 3 + 2]);
        if (ci < 0 || ci >= W || cj < 0 || cj >= H) continue;
        const k = cj * W + ci;
        const wy = waterYGrid[k];
        if (Number.isNaN(wy)) continue;
        const ramp = Math.max(3.5, Math.abs(wy - (-0.45)) * 4.5);
        const u = Math.min(1, dist[k] / ramp);
        const smooth = u * u * (3 - 2 * u);
        pos[v * 3 + 1] = -0.45 + (-3.57 - (-0.45)) * smooth;
        sloped++;
        changed = true;
      }
      if (changed) posAcc.setArray(pos);
    }
  }
  // Merge 精工湖 湖水 22 across the 4 tiles into one seamless mesh named 'QGIS 水面 · 精工湖'
  // first, then extract its exact smooth shoreline polygon loops to build a curved (non-square!) shore bank!
  const snowMat = doc.getRoot().listMaterials().find(m => m.getName() === '积雪 11');
  const waterMat = doc.getRoot().listMaterials().find(m => m.getName() === '湖水 22');
  const lakePos = [], lakeIdx = [];
  if (waterMat) {
    let vOff = 0;
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of [...mesh.listPrimitives()]) {
        if (prim.getMaterial() !== waterMat) continue;
        const posAcc = prim.getAttribute('POSITION');
        const idxAcc = prim.getIndices();
        if (!posAcc) continue;
        const pos = posAcc.getArray();
        const idx = idxAcc?.getArray();
        const tCount = (idx ? idx.length : pos.length / 3) / 3;
        const kept = [];
        let moved = 0;
        for (let t = 0; t < tCount; t++) {
          const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
          const cx = (pos[i0 * 3] + pos[i1 * 3] + pos[i2 * 3]) / 3;
          const cz = (pos[i0 * 3 + 2] + pos[i1 * 3 + 2] + pos[i2 * 3 + 2]) / 3;
          if (cx > -180 && cx < 200 && cz > -430 && cz < -40) {
            lakePos.push(
              pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2],
              pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2],
              pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2],
            );
            lakeIdx.push(vOff, vOff + 1, vOff + 2);
            vOff += 3;
            moved++;
          } else {
            kept.push(i0, i1, i2);
          }
        }
        if (!moved) continue;
        if (!kept.length) { mesh.removePrimitive(prim); prim.dispose(); }
        else if (idxAcc) idxAcc.setArray(idx instanceof Uint16Array ? new Uint16Array(kept) : new Uint32Array(kept));
        else prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept)).setBuffer(posAcc.getBuffer()));
      }
    }
    if (lakeIdx.length) {
      const buf = doc.getRoot().listBuffers()[0];
      const norm = new Float32Array(lakePos.length);
      for (let i = 1; i < norm.length; i += 3) norm[i] = 1;
      const prim = doc.createPrimitive()
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(lakePos)).setBuffer(buf))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(norm).setBuffer(buf))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(lakeIdx)).setBuffer(buf))
        .setMaterial(waterMat);
      const lakeMesh = doc.createMesh('QGIS 水面 · 精工湖').addPrimitive(prim);
      doc.getRoot().listScenes()[0].addChild(doc.createNode('QGIS 水面 · 精工湖').setMesh(lakeMesh));
      console.log(`[${id}] ${stamp()} 合并精工湖完整水面（消除接缝条纹 + 启用冬冰）：${(lakeIdx.length / 3).toLocaleString()} 三角`);
    }
  }
  // Build a TRUE SMOOTH CURVED SHORE RIBBON directly from the merged 精工湖 boundary polygon loops
  // (zero square grid voxel blocks along the shoreline!)
  if (snowMat && lakeIdx.length) {
    const qMap = new Map();
    const qPts = [];
    const getQ = (x, z) => {
      const k = `${Math.round(x * 20)},${Math.round(z * 20)}`;
      let id = qMap.get(k);
      if (id === undefined) { id = qPts.length; qMap.set(k, id); qPts.push([x, z]); }
      return id;
    };
    const undirCount = new Map();
    const directedEdges = [];
    for (let t = 0; t < lakeIdx.length; t += 3) {
      const tri = [
        getQ(lakePos[lakeIdx[t] * 3], lakePos[lakeIdx[t] * 3 + 2]),
        getQ(lakePos[lakeIdx[t + 1] * 3], lakePos[lakeIdx[t + 1] * 3 + 2]),
        getQ(lakePos[lakeIdx[t + 2] * 3], lakePos[lakeIdx[t + 2] * 3 + 2]),
      ];
      if (tri[0] === tri[1] || tri[1] === tri[2] || tri[2] === tri[0]) continue;
      for (let e = 0; e < 3; e++) {
        const a = tri[e], b = tri[(e + 1) % 3];
        const uKey = a < b ? `${a}|${b}` : `${b}|${a}`;
        undirCount.set(uKey, (undirCount.get(uKey) || 0) + 1);
        directedEdges.push([a, b, uKey]);
      }
    }
    const nextMap = new Map();
    for (const [a, b, uKey] of directedEdges) {
      if (undirCount.get(uKey) !== 1) continue;
      if (!nextMap.has(a)) nextMap.set(a, []);
      nextMap.get(a).push(b);
    }
    const visited = new Set();
    const loops = [];
    for (const start of nextMap.keys()) {
      if (visited.has(start)) continue;
      const loop = [];
      let cur = start;
      let guard = 0;
      while (cur !== undefined && !visited.has(cur) && guard++ < 5000) {
        visited.add(cur);
        loop.push(qPts[cur]);
        const cands = nextMap.get(cur) || [];
        cur = cands.find(n => !visited.has(n));
      }
      if (loop.length >= 6) loops.push(loop);
    }
    // Resample & Chaikin-smooth each shoreline loop, then emit 7 concentric curved rings
    const positions = [];
    const normals = [];
    const indices = [];
    // Build landYGrid from existing dry lawn vertices around 精工湖 so the bank outer lip
    // ALWAYS tucks smoothly beneath the real lawn (no raised ridge along the south shore!)
    const landYGrid = new Float32Array(W * H).fill(NaN);
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const mn = prim.getMaterial()?.getName() || '';
        if (mn !== '积雪 11' && mn !== '校园材质 45') continue;
        const pos = prim.getAttribute('POSITION')?.getArray();
        if (!pos) continue;
        for (let v = 0; v < pos.length / 3; v++) {
          const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
          if (x < minX || x > maxX || z < minZ || z > maxZ || y < -0.65 || y > 0.20) continue;
          const gi = Math.floor((x - minX) / cell), gj = Math.floor((z - minZ) / cell);
          if (gi < 0 || gi >= W || gj < 0 || gj >= H) continue;
          const k = gj * W + gi;
          if (Number.isNaN(landYGrid[k]) || y > landYGrid[k]) landYGrid[k] = y;
        }
      }
    }
    const sampleLandY = (x, z) => {
      const gi0 = Math.floor((x - minX) / cell), gj0 = Math.floor((z - minZ) / cell);
      let sum = 0, cnt = 0;
      for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
        const gi = gi0 + di, gj = gj0 + dj;
        if (gi < 0 || gi >= W || gj < 0 || gj >= H) continue;
        const v = landYGrid[gj * W + gi];
        if (!Number.isNaN(v)) { sum += v; cnt++; }
      }
      if (!cnt) return -0.05;
      return Math.max(-0.35, Math.min(-0.02, sum / cnt));
    };
    const RINGS = [
      [+5.5, 0.00],
      [+3.8, 0.04],
      [+2.2, 0.32],
      [+1.0, 0.68],
      [0.0,  1.00],
      [-1.6, -1.72],
      [-3.6, -2.65],
      [-6.0, -3.50],
    ];
    // Push down jagged square-grid 积雪 11 / 校园材质 45 vertices within 4.0m of lake shoreline
    // so only the smooth curved Chaikin shoreline ribbon forms the final bank into the water!
    const outDist = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) outDist[i] = Number.isNaN(waterYGrid[i]) ? 1e6 : 0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i;
      if (outDist[k] === 0) continue;
      let d = outDist[k];
      if (i > 0) d = Math.min(d, outDist[k - 1] + cell);
      if (j > 0) d = Math.min(d, outDist[k - W] + cell);
      if (i > 0 && j > 0) d = Math.min(d, outDist[k - W - 1] + diag);
      if (i < W - 1 && j > 0) d = Math.min(d, outDist[k - W + 1] + diag);
      outDist[k] = d;
    }
    for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
      const k = j * W + i;
      if (outDist[k] === 0) continue;
      let d = outDist[k];
      if (i < W - 1) d = Math.min(d, outDist[k + 1] + cell);
      if (j < H - 1) d = Math.min(d, outDist[k + W] + cell);
      if (i < W - 1 && j < H - 1) d = Math.min(d, outDist[k + W + 1] + diag);
      if (i > 0 && j < H - 1) d = Math.min(d, outDist[k + W - 1] + diag);
      outDist[k] = d;
    }
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const mn = prim.getMaterial()?.getName() || '';
        if (mn !== '积雪 11' && mn !== '校园材质 45') continue;
        const posAcc = prim.getAttribute('POSITION');
        if (!posAcc) continue;
        const pos = posAcc.getArray();
        let touched = false;
        for (let v = 0; v < pos.length / 3; v++) {
          const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
          if (x < -180 || x > 200 || z < -430 || z > -20 || y > 0.25 || y < -3.4) continue;
          const gi = Math.floor((x - minX) / cell), gj = Math.floor((z - minZ) / cell);
          if (gi < 0 || gi >= W || gj < 0 || gj >= H) continue;
          const od = outDist[gj * W + gi];
          if (od <= 4.0) {
            const t = Math.max(0, Math.min(1, od / 4.0));
            const target = -1.25 + (y - (-1.25)) * (t * t);
            if (target < y) { pos[v * 3 + 1] = target; touched = true; }
          }
        }
        if (touched) posAcc.setArray(pos);
      }
    }
    for (const rawLoop of loops) {
      // Subdivide long segments (> 3.0m) first
      let pts = [];
      for (let i = 0; i < rawLoop.length; i++) {
        const a = rawLoop[i], b = rawLoop[(i + 1) % rawLoop.length];
        const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const steps = Math.max(1, Math.ceil(seg / 3.0));
        for (let s = 0; s < steps; s++) {
          const f = s / steps;
          pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
        }
      }
      // 2 passes of Chaikin corner smoothing for organic curved banks
      for (let pass = 0; pass < 2; pass++) {
        const sm = [];
        for (let i = 0; i < pts.length; i++) {
          const p0 = pts[(i - 1 + pts.length) % pts.length];
          const p1 = pts[i];
          const p2 = pts[(i + 1) % pts.length];
          sm.push([p0[0] * 0.2 + p1[0] * 0.6 + p2[0] * 0.2, p0[1] * 0.2 + p1[1] * 0.6 + p2[1] * 0.2]);
        }
        pts = sm;
      }
      // Determine loop perimeter & signed area so we orient outward normal pointing Water -> Land
      let area2 = 0, perim = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        area2 += a[0] * b[1] - b[0] * a[1];
        perim += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      const isIsland = perim < 220;
      // Pick outward normal by sampling midpoint against waterYGrid
      const testNormal = (sign) => {
        let landHits = 0;
        const step = Math.max(1, Math.floor(pts.length / 24));
        for (let i = 0; i < pts.length; i += step) {
          const prev = pts[(i - 1 + pts.length) % pts.length];
          const next = pts[(i + 1) % pts.length];
          const tx = next[0] - prev[0], tz = next[1] - prev[1];
          const tl = Math.hypot(tx, tz) || 1;
          const nx = sign * (-tz / tl), nz = sign * (tx / tl);
          const sx = pts[i][0] + nx * 2.5, sz = pts[i][1] + nz * 2.5;
          const gi = Math.floor((sx - minX) / cell), gj = Math.floor((sz - minZ) / cell);
          if (gi < 0 || gi >= W || gj < 0 || gj >= H || Number.isNaN(waterYGrid[gj * W + gi])) landHits++;
        }
        return landHits;
      };
      const outSign = testNormal(1) >= testNormal(-1) ? 1 : -1;
      const landScale = isIsland ? 0.55 : 1.0;
      const baseV = positions.length / 3;
      const N = pts.length;
      const topYs = pts.map((p, i) => {
        const prev = pts[(i - 1 + N) % N], next = pts[(i + 1) % N];
        const tx = next[0] - prev[0], tz = next[1] - prev[1];
        const tl = Math.hypot(tx, tz) || 1;
        const nx = outSign * (-tz / tl), nz = outSign * (tx / tl);
        return sampleLandY(p[0] + nx * 5.5 * landScale, p[1] + nz * 5.5 * landScale);
      });
      const ringPts = RINGS.map(([off, param], rIdx) => {
        const d = off > 0 ? off * landScale : off;
        return pts.map((p, i) => {
          const prev = pts[(i - 1 + N) % N], next = pts[(i + 1) % N];
          const tx = next[0] - prev[0], tz = next[1] - prev[1];
          const tl = Math.hypot(tx, tz) || 1;
          const nx = outSign * (-tz / tl), nz = outSign * (tx / tl);
          const topY = topYs[i];
          // rIdx 0 (+5.5m): 外缘压低 6cm 顺滑插进周边草坪下，杜绝岸边翘起
          const y = rIdx === 0 ? (topY - 0.06)
            : rIdx <= 4 ? (topY + (-1.10 - topY) * param)
            : param;
          return [p[0] + nx * d, y, p[1] + nz * d, nx, nz];
        });
      });
      for (let r = 0; r < RINGS.length; r++) {
        for (let i = 0; i < N; i++) {
          const [x, y, z, nx, nz] = ringPts[r][i];
          const yPrev = ringPts[Math.max(0, r - 1)][i][1], yNext = ringPts[Math.min(RINGS.length - 1, r + 1)][i][1];
          const dPrev = RINGS[Math.max(0, r - 1)][0], dNext = RINGS[Math.min(RINGS.length - 1, r + 1)][0];
          const slope = (yPrev - yNext) / Math.max(0.1, dPrev - dNext);
          positions.push(x, y, z);
          const nnx = -nx * slope, nny = 1.0, nnz = -nz * slope;
          const nl = Math.hypot(nnx, nny, nnz) || 1;
          normals.push(nnx / nl, nny / nl, nnz / nl);
        }
      }
      for (let r = 0; r < RINGS.length - 1; r++) {
        for (let i = 0; i < N; i++) {
          const iNext = (i + 1) % N;
          const a = baseV + r * N + i;
          const b = baseV + r * N + iNext;
          const c = baseV + (r + 1) * N + i;
          const d = baseV + (r + 1) * N + iNext;
          // Emit upward-facing triangles
          if (outSign > 0) indices.push(a, c, b, b, c, d);
          else indices.push(a, b, c, b, d, c);
        }
      }
    }
    if (indices.length) {
      const buf = doc.getRoot().listBuffers()[0];
      const posAcc = doc.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buf);
      const normAcc = doc.createAccessor().setType('VEC3').setArray(new Float32Array(normals)).setBuffer(buf);
      const idxAcc = doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(indices)).setBuffer(buf);
      const prim = doc.createPrimitive().setAttribute('POSITION', posAcc).setAttribute('NORMAL', normAcc).setIndices(idxAcc).setMaterial(snowMat);
      const bankMesh = doc.createMesh('精工湖自然缓坡').addPrimitive(prim);
      doc.getRoot().listScenes()[0].addChild(doc.createNode('精工湖自然缓坡').setMesh(bankMesh));
      console.log(`[${id}] ${stamp()} 生成平滑曲线湖岸缓坡（${loops.length} 条自然岸线，无方形锯齿）：${(indices.length / 3).toLocaleString()} 三角`);
    }
  }
  console.log(`[${id}] ${stamp()} 湖岸自然缓坡：${sloped.toLocaleString()} 个岸坡顶点平滑入水，${droppedCoarse.toLocaleString()} 个粗底面顶点沉降至 -3.57`);
}

function stripSeaGeometry(doc) {
  const rb = refBounds && refBounds.length === 6 ? refBounds : [-829.0, -3.6, -641.2, 840.0, 46.1, 645.5];
  const scale = 1000 / Math.max(rb[3] - rb[0], rb[4] - rb[1], rb[5] - rb[2]);
  const cx = (rb[0] + rb[3]) / 2, cz = (rb[2] + rb[5]) / 2;
  const coastX = z => 1300 - 470 * Math.exp(-(((z - 250) / 780) ** 2)) + 130 * Math.sin(z / 1500 + 1.1);
  let removed = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of [...mesh.listPrimitives()]) {
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const idx = idxAcc?.getArray();
      const tCount = (idx ? idx.length : pos.length / 3) / 3;
      const kept = [];
      let droppedHere = 0;
      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        const mx = (pos[i0 * 3] + pos[i1 * 3] + pos[i2 * 3]) / 3;
        const mz = (pos[i0 * 3 + 2] + pos[i1 * 3 + 2] + pos[i2 * 3 + 2]) / 3;
        const wx = (mx - cx) * scale, wz = (mz - cz) * scale;
        if (wx > coastX(wz) - 35) { droppedHere++; continue; }
        kept.push(i0, i1, i2);
      }
      if (!droppedHere) continue;
      removed += droppedHere;
      if (!kept.length) {
        mesh.removePrimitive(prim);
        prim.dispose();
      } else if (idxAcc) {
        idxAcc.setArray(idx instanceof Uint16Array ? new Uint16Array(kept) : new Uint32Array(kept));
      } else {
        const newIdx = doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept)).setBuffer(posAcc.getBuffer());
        prim.setIndices(newIdx);
      }
    }
  }
  console.log(`[${id}] ${stamp()} 剔除海上外围几何：${removed.toLocaleString()} 三角`);
}

function splitOuterBuildings(doc) {
  const palette = {
    '校园材质 53': [0.72, 0.68, 0.61, 1],
    '校园材质 54': [0.60, 0.58, 0.55, 1],
    '校园材质 55': [0.56, 0.50, 0.45, 1],
  };
  let recolored = 0;
  for (const mat of doc.getRoot().listMaterials()) {
    const color = palette[mat.getName()];
    if (!color) continue;
    mat.setBaseColorFactor(color).setRoughnessFactor(0.85).setMetallicFactor(0.0);
    recolored++;
  }
  console.log(`[${id}] ${stamp()} 校外建筑材质去雪/去绿改自然建筑色：${recolored} 组材质`);
}

const ZHIXIN_Y_DROP = 0.55;

function fixQingerpoHillAndMound(doc) {
  const snowMat = doc.getRoot().listMaterials().find(m => m.getName() === '积雪 11');
  const buffer = doc.getRoot().listBuffers()[0];
  let hillMat27Moved = 0, pavStripped = 0;

  // 1. 剥离雪境版思政亭与知心亭(有琴亭)残缺/带绿雪构件 + 把情人坡上混入的 校园材质 27 转回草坪(积雪 11)
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of [...mesh.listPrimitives()]) {
      const mn = prim.getMaterial()?.getName() || '';
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const idx = idxAcc?.getArray();
      const tCount = (idx ? idx.length : pos.length / 3) / 3;
      // 0. 南门东西岗亭玻璃微调至 z=563.84（墙面 563.75 之前、窗框 563.88 之后，彻底消除红砖穿窗）
      if ((mesh.getName() || '') === '南门' && mn === '玻璃 2') {
        let nudged = false;
        for (let i = 0; i < pos.length; i += 3) {
          if (pos[i + 2] >= 563.5 && pos[i + 2] <= 564.1 && pos[i + 1] >= 0.2 && pos[i + 1] <= 3.2) {
            pos[i + 2] = 563.84;
            nudged = true;
          }
        }
        if (nudged) posAcc.setArray(pos);
      }
      const keepIdx = [];
      const toSnowIdx = [];
      let changed = false;

      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3;
        const i1 = idx ? idx[t * 3 + 1] : t * 3 + 1;
        const i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        const cx = (pos[i0 * 3] + pos[i1 * 3] + pos[i2 * 3]) / 3;
        const cy = (pos[i0 * 3 + 1] + pos[i1 * 3 + 1] + pos[i2 * 3 + 1]) / 3;
        const cz = (pos[i0 * 3 + 2] + pos[i1 * 3 + 2] + pos[i2 * 3 + 2]) / 3;

        const inSizheng = cx >= 16 && cx <= 34 && cz >= -546 && cz <= -528 && cy > 30.8;
        const inZhixin = cx >= 101 && cx <= 129 && cz >= -425 && cz <= -399 && cy > 2.42 && mn !== '积雪 11';
        if (inSizheng || inZhixin) {
          pavStripped++;
          changed = true;
          continue;
        }
        if (snowMat && mn === '校园材质 27' && cx >= -130 && cx <= 265 && cz >= -600 && cz <= -450 && cy > 0.5) {
          toSnowIdx.push(i0, i1, i2);
          hillMat27Moved++;
          changed = true;
          continue;
        }
        keepIdx.push(i0, i1, i2);
      }

      if (!changed) continue;
      if (toSnowIdx.length) {
        const snowPrim = doc.createPrimitive()
          .setAttribute('POSITION', posAcc)
          .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(toSnowIdx)).setBuffer(buffer))
          .setMaterial(snowMat);
        mesh.addPrimitive(snowPrim);
      }
      if (!keepIdx.length) {
        mesh.removePrimitive(prim);
        prim.dispose();
      } else if (idxAcc) {
        idxAcc.setArray(idx instanceof Uint16Array ? new Uint16Array(keepIdx) : new Uint32Array(keepIdx));
      } else {
        prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keepIdx)).setBuffer(buffer));
      }
    }
  }

  // 2. 柔化知心亭(有琴亭)下方 >60° 陡坡：采集周边地面铺装/道路边线，将土坡最大坡度压到 <= 16° 并拉普拉斯平滑
  const walkPts = [];
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mn = prim.getMaterial()?.getName() || '';
      if (mn !== '铺装 5' && mn !== '道路 7' && mn !== '校园材质 32') continue;
      const pos = prim.getAttribute('POSITION')?.getArray();
      if (!pos) continue;
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i], y = pos[i + 1], z = pos[i + 2];
        if (x >= 75 && x <= 155 && z >= -435 && z <= -355 && y > -0.5 && y < 1.0) {
          walkPts.push(x, y, z);
        }
      }
    }
  }
  const nearestWalk = (x, z) => {
    let bestD2 = Infinity, bestY = 0.08;
    for (let i = 0; i < walkPts.length; i += 3) {
      const dx = x - walkPts[i], dz = z - walkPts[i + 2];
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; bestY = walkPts[i + 1]; }
    }
    return { dist: Math.sqrt(bestD2), y: bestY };
  };
  const pavDist = (x, z) => {
    const dx = Math.max(113.5 - x, 0, x - 127.8);
    const dz = Math.max(-414.8 - z, 0, z - (-400.2));
    return Math.hypot(dx, dz);
  };
  const targetTopY = 2.40 - ZHIXIN_Y_DROP; // 1.85m
  let moundVerts = 0;

  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial()?.getName() !== '积雪 11') continue;
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const idx = idxAcc?.getArray();
      const vCount = pos.length / 3;
      let touched = false;
      const inZone = new Uint8Array(vCount);
      const locked = new Uint8Array(vCount);
      for (let i = 0; i < vCount; i++) {
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        if (x < 86 || x > 142 || z < -424 || z > -365 || y <= -0.35) continue;
        inZone[i] = 1;
        touched = true;
        moundVerts++;
        const dPav = pavDist(x, z);
        const w = nearestWalk(x, z);
        if (dPav <= 0.6) {
          pos[i * 3 + 1] = Math.min(y, targetTopY);
          locked[i] = 1;
        } else {
          const slopeCap = w.y + Math.max(0, w.dist - 0.35) * 0.28; // <= 15.6 deg
          const capped = Math.min(y, targetTopY, slopeCap);
          pos[i * 3 + 1] = capped;
          if (w.dist <= 0.9 || x <= 88 || x >= 140 || z <= -422 || z >= -367) locked[i] = 1;
        }
      }
      if (!touched) continue;
      // Weld coincident vertices inside mound box for smooth Laplacian height relaxation
      const keyToGroup = new Map();
      const groupVerts = [];
      const vToGroup = new Int32Array(vCount).fill(-1);
      for (let i = 0; i < vCount; i++) {
        if (!inZone[i]) continue;
        const k = `${Math.round(pos[i * 3] * 500)},${Math.round(pos[i * 3 + 2] * 500)}`;
        let g = keyToGroup.get(k);
        if (g === undefined) {
          g = groupVerts.length;
          keyToGroup.set(k, g);
          groupVerts.push({ verts: [], adj: new Set(), y: pos[i * 3 + 1], locked: false });
        }
        vToGroup[i] = g;
        groupVerts[g].verts.push(i);
        if (locked[i]) groupVerts[g].locked = true;
      }
      const tCount = (idx ? idx.length : vCount) / 3;
      for (let t = 0; t < tCount; t++) {
        const a = vToGroup[idx ? idx[t * 3] : t * 3];
        const b = vToGroup[idx ? idx[t * 3 + 1] : t * 3 + 1];
        const c = vToGroup[idx ? idx[t * 3 + 2] : t * 3 + 2];
        if (a >= 0 && b >= 0 && a !== b) { groupVerts[a].adj.add(b); groupVerts[b].adj.add(a); }
        if (b >= 0 && c >= 0 && b !== c) { groupVerts[b].adj.add(c); groupVerts[c].adj.add(b); }
        if (c >= 0 && a >= 0 && c !== a) { groupVerts[c].adj.add(a); groupVerts[a].adj.add(c); }
      }
      for (let pass = 0; pass < 16; pass++) {
        const nextY = new Float32Array(groupVerts.length);
        for (let g = 0; g < groupVerts.length; g++) {
          const item = groupVerts[g];
          if (item.locked || item.adj.size === 0) { nextY[g] = item.y; continue; }
          let sum = 0;
          for (const nb of item.adj) sum += groupVerts[nb].y;
          nextY[g] = item.y * 0.45 + (sum / item.adj.size) * 0.55;
        }
        for (let g = 0; g < groupVerts.length; g++) groupVerts[g].y = nextY[g];
      }
      for (const item of groupVerts) {
        for (const vi of item.verts) pos[vi * 3 + 1] = item.y;
      }
      posAcc.setArray(pos);
    }
  }
  console.log(`[${id}] ${stamp()} 情人坡/亭区修复：剥离雪版亭子 ${pavStripped.toLocaleString()} 三角，情人坡灰块转草 ${hillMat27Moved.toLocaleString()} 三角，有琴亭缓坡柔化 ${moundVerts.toLocaleString()} 顶点`);
}

async function restoreOldDirtPaths(doc, oldGlbPath) {
  const oldDoc = await io.read(oldGlbPath);
  const PATH_NODE = /^(?:hill_garden_paths|lake_east_earth_path|lake_west_earth_path|pavilion_northeast_path|pavilion_west_path|情人坡_思政亭东侧新增小路|校园地表 · 土路贴地材质|中轴广场南侧 · 两条棕色步道接通|基础一西侧 · 三角土路顺接人行道|精工湖西岸 · 棕色步道接地边)/;
  const BOARDWALK_NODE = /^湿地栈道 · 贴地接路与跨水桩$/;
  const FIELD_NODE = /^(?:第一操场__(?:第一操场蓝色跑道|第一操场跑道浅色线|球场绿色|草坪深色)|第一操场与体育馆铺装__第一操场浅蓝铺面|第三操场__(?:红色跑道|球场绿色|草坪深色)|体育中心__(?:球场绿色|草坪深色|蓝色跑道)|南门片区__(?:草球场 \d+|草球场纹理 \d+|球场标线 \d+|蓝色硬地球场)|一二社区之间的篮球场和排球场__(?:排球场深青绿铺装|球场砖红塑胶|篮球场灰绿塑胶|球场绿色|草坪深色)|QGIS 场地 · 第二社区西侧(?:足球场|乒乓球场)|north_basketball__(?:球场绿色|红色跑道)|north_tennis__网球及乒乓球蓝面|third_field_courts__(?:球场绿色|红色跑道))$/;
  const PAVILION_NODE = /^(?:思政亭__|知心亭__|知心亭 · 台基接地石座|水岸亲水亭与台阶平台|haitang_taiji__海棠园方亭淡金顶|南门校正 · 校园文化大牌_)/;
  const pathMat = doc.createMaterial('精工湖土质步道')
    .setBaseColorFactor([0.44, 0.35, 0.25, 1])
    .setRoughnessFactor(0.92)
    .setMetallicFactor(0.0);
  const boardwalkMat = doc.createMaterial('湿地栈道深红褐木')
    .setBaseColorFactor([0.27, 0.14, 0.08, 1])
    .setRoughnessFactor(0.86)
    .setMetallicFactor(0.0);
  const fieldBoxes = [];
  const boardwalkCells = new Set();
  const fieldMatCache = new Map();
  const getFieldMat = srcMat => {
    const rawName = srcMat?.getName() || '球场绿色';
    const name = rawName === '草坪深色' ? '操场草坪' : rawName;
    if (fieldMatCache.has(name)) return fieldMatCache.get(name);
    const c = srcMat?.getBaseColorFactor() || [0.18, 0.42, 0.24, 1];
    const m = doc.createMaterial(name).setBaseColorFactor(c).setRoughnessFactor(0.88).setMetallicFactor(0.0);
    fieldMatCache.set(name, m);
    return m;
  };
  const pavMatCache = new Map();
  const getPavMat = srcMat => {
    const name = srcMat?.getName() || '亭 · 构件';
    if (pavMatCache.has(name)) return pavMatCache.get(name);
    const m = doc.createMaterial(name)
      .setBaseColorFactor(srcMat?.getBaseColorFactor() || [0.8, 0.8, 0.8, 1])
      .setRoughnessFactor(srcMat?.getRoughnessFactor() ?? 0.78)
      .setMetallicFactor(srcMat?.getMetallicFactor() ?? 0.0)
      .setDoubleSided(srcMat?.getDoubleSided() ?? false);
    const srcTex = srcMat?.getBaseColorTexture();
    if (srcTex) {
      const tex = doc.createTexture(srcTex.getName() || name)
        .setMimeType(srcTex.getMimeType())
        .setImage(srcTex.getImage());
      m.setBaseColorTexture(tex);
    }
    pavMatCache.set(name, m);
    return m;
  };

  // 构建全园区草坪/坡地精确三角高度查询表（覆盖情人坡、知心亭与精工湖全环湖步道），
  // 让所有土路严丝合缝贴合当前雪景模型地表，既不悬浮留缝、也绝不被草坪淹没断裂
  const slopeCells = new Map();
  const CELL = 4;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pMat = prim.getMaterial()?.getName() || '';
      if (pMat !== '积雪 11' && pMat !== '校园材质 45') continue;
      const pos = prim.getAttribute('POSITION')?.getArray();
      const idx = prim.getIndices()?.getArray();
      if (!pos) continue;
      const tCount = (idx ? idx.length : pos.length / 3) / 3;
      for (let t = 0; t < tCount; t++) {
        const i0 = (idx ? idx[t * 3] : t * 3) * 3;
        const i1 = (idx ? idx[t * 3 + 1] : t * 3 + 1) * 3;
        const i2 = (idx ? idx[t * 3 + 2] : t * 3 + 2) * 3;
        const x0 = pos[i0], y0 = pos[i0 + 1], z0 = pos[i0 + 2];
        const x1 = pos[i1], y1 = pos[i1 + 1], z1 = pos[i1 + 2];
        const x2 = pos[i2], y2 = pos[i2 + 1], z2 = pos[i2 + 2];
        const cx = (x0 + x1 + x2) / 3, cz = (z0 + z1 + z2) / 3;
        const inPark = cx >= -300 && cx <= 320 && cz >= -620 && cz <= 120;
        if (!inPark) continue;
        const tri = [x0, y0, z0, x1, y1, z1, x2, y2, z2];
        const minX = Math.floor(Math.min(x0, x1, x2) / CELL), maxX = Math.floor(Math.max(x0, x1, x2) / CELL);
        const minZ = Math.floor(Math.min(z0, z1, z2) / CELL), maxZ = Math.floor(Math.max(z0, z1, z2) / CELL);
        for (let gx = minX; gx <= maxX; gx++) for (let gz = minZ; gz <= maxZ; gz++) {
          const k = `${gx},${gz}`;
          let arr = slopeCells.get(k);
          if (!arr) { arr = []; slopeCells.set(k, arr); }
          arr.push(tri);
        }
      }
    }
  }
  const sampleSlopeY = (x, z, refY) => {
    const arr = slopeCells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!arr) return undefined;
    // 取 refY 容差内最高可见草地表面（避免贴到下层残留地基，保证土路完整浮在草皮之上）
    let highestY = -Infinity;
    for (const [x0, y0, z0, x1, y1, z1, x2, y2, z2] of arr) {
      const d = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
      if (Math.abs(d) < 1e-8) continue;
      const a = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / d;
      const b = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / d;
      const c = 1 - a - b;
      if (a >= -0.02 && b >= -0.02 && c >= -0.02) {
        const y = a * y0 + b * y1 + c * y2;
        if (Math.abs(y - refY) <= 2.4 && y > highestY) highestY = y;
      }
    }
    return highestY > -Infinity ? highestY : undefined;
  };

  // 给土路开放边界挤出 0.45m 向下裙边，确保任何坡度下都绝不露底缝
  function addPathSkirt(posArr, idxArr, depth = 0.45) {
    const vCount = posArr.length / 3;
    const tCount = idxArr.length / 3;
    const qKey = vi => `${Math.round(posArr[vi * 3] * 200)},${Math.round(posArr[vi * 3 + 1] * 200)},${Math.round(posArr[vi * 3 + 2] * 200)}`;
    const edgeCount = new Map();
    const directed = [];
    for (let t = 0; t < tCount; t++) {
      const tri = [idxArr[t * 3], idxArr[t * 3 + 1], idxArr[t * 3 + 2]];
      for (let e = 0; e < 3; e++) {
        const a = tri[e], b = tri[(e + 1) % 3];
        const ka = qKey(a), kb = qKey(b);
        if (ka === kb) continue;
        const undir = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
        edgeCount.set(undir, (edgeCount.get(undir) || 0) + 1);
        directed.push([a, b, undir]);
      }
    }
    const border = directed.filter(([, , u]) => edgeCount.get(u) === 1);
    if (!border.length) return { pos: posArr, idx: idxArr };
    const extraPos = [];
    const extraIdx = [];
    let nextV = vCount;
    for (const [a, b] of border) {
      const ax = posArr[a * 3], ay = posArr[a * 3 + 1], az = posArr[a * 3 + 2];
      const bx = posArr[b * 3], by = posArr[b * 3 + 1], bz = posArr[b * 3 + 2];
      const a0 = nextV++, b0 = nextV++, a1 = nextV++, b1 = nextV++;
      extraPos.push(ax, ay, az, bx, by, bz, ax, ay - depth, az, bx, by - depth, bz);
      extraIdx.push(a0, a1, b0, b0, a1, b1, a0, b0, a1, b0, b1, a1);
    }
    const outPos = new Float32Array(posArr.length + extraPos.length);
    outPos.set(posArr, 0);
    outPos.set(extraPos, posArr.length);
    const outIdx = new Uint32Array(idxArr.length + extraIdx.length);
    outIdx.set(idxArr, 0);
    outIdx.set(extraIdx, idxArr.length);
    return { pos: outPos, idx: outIdx };
  }

  const scene = doc.getRoot().listScenes()[0];
  const buffer = doc.getRoot().listBuffers()[0];
  let copiedMeshes = 0, copiedTris = 0, copiedPavs = 0;

  function collectWorld(node, parentMat) {
    const m = node.getMatrix();
    return parentMat ? mulMat4(parentMat, m) : m;
  }
  function mulMat4(a, b) {
    const out = new Float64Array(16);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      out[c * 4 + r] = a[0 * 4 + r] * b[c * 4 + 0] + a[1 * 4 + r] * b[c * 4 + 1] + a[2 * 4 + r] * b[c * 4 + 2] + a[3 * 4 + r] * b[c * 4 + 3];
    }
    return out;
  }
  function fieldLayerLift(name, rawMatName) {
    // 严格按自下而上分层，杜绝第三操场与篮球场在远距下红/绿/草坪互相穿插闪烁
    const m = rawMatName || '';
    const isStadium = name.startsWith('体育中心__');
    if (/跑道浅色线|球场标线|草球场纹理/.test(name) || /标线|浅色线/.test(m)) return isStadium ? 0.22 : 0.20;
    if (/草坪深色/.test(name) || m === '草坪深色') return isStadium ? 0.19 : 0.17;
    if (/球场绿色|篮球场灰绿塑胶|网球及乒乓球蓝面|草球场|蓝色硬地球场/.test(name) || /球场绿色|篮球场灰绿塑胶|网球及乒乓球蓝面/.test(m)) return isStadium ? 0.16 : 0.15;
    if (/球场砖红塑胶|排球场深青绿铺装/.test(name)) return 0.11;
    if (/红色跑道|蓝色跑道|浅蓝铺面/.test(name)) return isStadium ? 0.11 : 0.07;
    return 0.10;
  }
  function visit(node, parentWorld, matchedKind) {
    const world = collectWorld(node, parentWorld);
    const name = node.getName() || '';
    const kind = matchedKind || (PAVILION_NODE.test(name) ? 'pavilion' : BOARDWALK_NODE.test(name) ? 'boardwalk' : FIELD_NODE.test(name) ? 'field' : PATH_NODE.test(name) ? 'path' : '');
    if (kind && node.getMesh()) {
      const srcMesh = node.getMesh();
      const newMesh = doc.createMesh(name || '校园土路');
      const isZhixinPav = kind === 'pavilion' && name.startsWith('知心亭');
      for (const p of srcMesh.listPrimitives()) {
        const srcPos = p.getAttribute('POSITION');
        if (!srcPos) continue;
        const arr = srcPos.getArray();
        const rawMatName = p.getMaterial()?.getName() || '';
        const lift = kind === 'field' ? fieldLayerLift(name, rawMatName)
          : kind === 'boardwalk' ? 0.14
          : kind === 'path' ? 0.04
          : isZhixinPav ? -ZHIXIN_Y_DROP : 0;
        let outPos = new Float32Array(arr.length);
        let fMinX = Infinity, fMaxX = -Infinity, fMinY = Infinity, fMinZ = Infinity, fMaxZ = -Infinity;
        const isCultureWest = kind === 'pavilion' && name.startsWith('南门校正 · 校园文化大牌_西');
        const isCultureEast = kind === 'pavilion' && name.startsWith('南门校正 · 校园文化大牌_东');
        const shiftX = isCultureWest ? 5.01 : isCultureEast ? -5.29 : 0;
        const shiftZ = (isCultureWest || isCultureEast) ? 2.99 : 0;
        for (let i = 0; i < arr.length; i += 3) {
          const x = arr[i], y = arr[i + 1], z = arr[i + 2];
          const wx = world[0] * x + world[4] * y + world[8] * z + world[12] + shiftX;
          let wy = world[1] * x + world[5] * y + world[9] * z + world[13] + lift;
          const wz = world[2] * x + world[6] * y + world[10] * z + world[14] + shiftZ;
          if (kind === 'path') {
            const sy = sampleSlopeY(wx, wz, wy);
            if (sy !== undefined) wy = Math.max(wy, sy + 0.065);
          }
          if (kind === 'field') {
            if (wx < fMinX) fMinX = wx; if (wx > fMaxX) fMaxX = wx;
            if (wy < fMinY) fMinY = wy;
            if (wz < fMinZ) fMinZ = wz; if (wz > fMaxZ) fMaxZ = wz;
          }
          if (kind === 'boardwalk' && wy > -0.25) {
            boardwalkCells.add(`${Math.floor(wx)},${Math.floor(wz)}`);
          }
          outPos[i] = wx;
          outPos[i + 1] = wy;
          outPos[i + 2] = wz;
        }
        if (kind === 'field' && fMaxX > fMinX) {
          fieldBoxes.push({ minX: fMinX - 0.6, maxX: fMaxX + 0.6, minZ: fMinZ - 0.6, maxZ: fMaxZ + 0.6, floorY: fMinY });
        }
        const srcIdx = p.getIndices();
        let outIdx = srcIdx ? new Uint32Array(srcIdx.getArray()) : Uint32Array.from({ length: outPos.length / 3 }, (_, i) => i);
        if (kind === 'path') {
          const skirted = addPathSkirt(outPos, outIdx, 0.35);
          outPos = skirted.pos;
          outIdx = skirted.idx;
        }
        const posAcc = doc.createAccessor().setType('VEC3').setArray(outPos).setBuffer(buffer);
        const mat = kind === 'pavilion' ? getPavMat(p.getMaterial())
          : kind === 'boardwalk' ? boardwalkMat
          : kind === 'field' ? getFieldMat(p.getMaterial())
          : pathMat;
        const newPrim = doc.createPrimitive().setAttribute('POSITION', posAcc).setMaterial(mat);
        if (kind === 'pavilion') {
          const srcUv = p.getAttribute('TEXCOORD_0');
          if (srcUv) {
            newPrim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(srcUv.getArray())).setBuffer(buffer));
          }
        }
        const idxAcc = doc.createAccessor().setType('SCALAR').setArray(outIdx).setBuffer(buffer);
        newPrim.setIndices(idxAcc);
        copiedTris += outIdx.length / 3;
        newMesh.addPrimitive(newPrim);
      }
      if (newMesh.listPrimitives().length) {
        scene.addChild(doc.createNode(name || '校园土路').setMesh(newMesh));
        if (kind === 'pavilion') copiedPavs++;
        else copiedMeshes++;
      }
    }
    for (const child of node.listChildren()) visit(child, world, kind);
  }
  for (const root of oldDoc.getRoot().listScenes()[0]?.listChildren() || []) visit(root, null, '');
  // 压低球场下方与湿地木栈道下方的雪版旧地皮（积雪 11 / 校园材质 45 / 校园材质 21），彻底消除远距穿面与栈道长草
  let sunkFieldVerts = 0, sunkBoardwalkVerts = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    const mName = mesh.getName() || '';
    if (FIELD_NODE.test(mName) || BOARDWALK_NODE.test(mName)) continue;
    for (const prim of mesh.listPrimitives()) {
      const mn = prim.getMaterial()?.getName() || '';
      if (mn !== '积雪 11' && mn !== '校园材质 45' && mn !== '校园材质 21') continue;
      const posAcc = prim.getAttribute('POSITION');
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      let touched = false;
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i], y = pos[i + 1], z = pos[i + 2];
        if (y > 2.2 || y < -1.2) continue;
        if (boardwalkCells.size && x >= 450 && x <= 512 && z >= -435 && z <= -215 && y > -0.15 && boardwalkCells.has(`${Math.floor(x)},${Math.floor(z)}`)) {
          pos[i + 1] = -0.20;
          sunkBoardwalkVerts++;
          touched = true;
          continue;
        }
        for (let b = 0; b < fieldBoxes.length; b++) {
          const fb = fieldBoxes[b];
          if (x >= fb.minX && x <= fb.maxX && z >= fb.minZ && z <= fb.maxZ && y > fb.floorY - 0.14) {
            pos[i + 1] = Math.min(y - 0.25, fb.floorY - 0.18);
            sunkFieldVerts++;
            touched = true;
            break;
          }
        }
      }
      if (touched) posAcc.setArray(pos);
    }
  }
  console.log(`[${id}] ${stamp()} 恢复原版小路/双操场/湿地木栈道(${copiedMeshes} 网格)与思政亭/有琴亭(${copiedPavs} 网格)：共 ${Math.round(copiedTris).toLocaleString()} 三角；压低球场底土 ${sunkFieldVerts} 点、栈道底雪 ${sunkBoardwalkVerts} 点`);
}

function stripCoreWinterTrees(doc) {
  let removedTris = 0, removedComps = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of [...mesh.listPrimitives()]) {
      if (prim.getMaterial()?.getName() !== '树木及木材 14') continue;
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const idx = idxAcc?.getArray();
      const vCount = pos.length / 3;
      const tCount = (idx ? idx.length : vCount) / 3;
      const parent = Int32Array.from({ length: vCount }, (_, i) => i);
      const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
      const unite = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
      const posMap = new Map();
      for (let i = 0; i < vCount; i++) {
        const key = `${Math.round(pos[i * 3] * 100)},${Math.round(pos[i * 3 + 1] * 100)},${Math.round(pos[i * 3 + 2] * 100)}`;
        const prev = posMap.get(key);
        if (prev !== undefined) unite(i, prev);
        else posMap.set(key, i);
      }
      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        unite(i0, i1); unite(i0, i2);
      }
      const comps = new Map();
      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3;
        const r = find(i0);
        let c = comps.get(r);
        if (!c) { c = { tris: 0, minX: Infinity, maxX: -Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity }; comps.set(r, c); }
        c.tris++;
        for (let k = 0; k < 3; k++) {
          const vi = idx ? idx[t * 3 + k] : t * 3 + k;
          const x = pos[vi * 3], y = pos[vi * 3 + 1], z = pos[vi * 3 + 2];
          if (x < c.minX) c.minX = x; if (x > c.maxX) c.maxX = x;
          if (y > c.maxY) c.maxY = y;
          if (z < c.minZ) c.minZ = z; if (z > c.maxZ) c.maxZ = z;
        }
      }
      const drop = new Set();
      for (const [r, c] of comps) {
        // 彻底清除雪境模型残留的所有枯树与枯灌木（四座亭子已从原版模型完整还原）
        if (c.maxY > 0.35) {
          drop.add(r);
          removedComps++;
        }
      }
      if (!drop.size) continue;
      const kept = [];
      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        if (drop.has(find(i0))) { removedTris++; continue; }
        kept.push(i0, i1, i2);
      }
      if (!kept.length) {
        mesh.removePrimitive(prim);
        prim.dispose();
      } else if (idxAcc) {
        idxAcc.setArray(idx instanceof Uint16Array ? new Uint16Array(kept) : new Uint32Array(kept));
      } else {
        const newIdx = doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept)).setBuffer(posAcc.getBuffer());
        prim.setIndices(newIdx);
      }
    }
  }
  console.log(`[${id}] ${stamp()} 剔除校内模型自带秃树（保留程序化四季树木）：${removedComps} 棵 / ${removedTris.toLocaleString()} 三角`);
}

function splitRoofSnow(doc) {
  const roofMat = doc.getRoot().listMaterials().find(m => m.getName() === '屋面 6')
    || doc.createMaterial('屋面 6').setBaseColorFactor([0.54, 0.55, 0.57, 1]).setRoughnessFactor(0.85).setMetallicFactor(0);
  let moved = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    const isNamedBldg = !(mesh.getName() || '').startsWith('校区 ');
    for (const prim of [...mesh.listPrimitives()]) {
      if (prim.getMaterial()?.getName() !== '积雪 11') continue;
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const idx = idxAcc?.getArray();
      const tCount = (idx ? idx.length : pos.length / 3) / 3;
      const groundIdx = [], roofIdx = [];
      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        const cx = (pos[i0 * 3] + pos[i1 * 3] + pos[i2 * 3]) / 3;
        const cz = (pos[i0 * 3 + 2] + pos[i1 * 3 + 2] + pos[i2 * 3 + 2]) / 3;
        const minY = Math.min(pos[i0 * 3 + 1], pos[i1 * 3 + 1], pos[i2 * 3 + 1]);
        const maxY = Math.max(pos[i0 * 3 + 1], pos[i1 * 3 + 1], pos[i2 * 3 + 1]);
        const onHill = cx > -240 && cx < 240 && cz > -650 && cz < -320;
        if ((isNamedBldg && maxY > 2.5) || (!onHill && maxY > 3.5)) {
          roofIdx.push(i0, i1, i2);
        } else {
          groundIdx.push(i0, i1, i2);
        }
      }
      if (!roofIdx.length) continue;
      moved += roofIdx.length / 3;
      if (!groundIdx.length) {
        prim.setMaterial(roofMat);
        continue;
      }
      const buf = posAcc.getBuffer();
      const makeAcc = arr => doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(arr)).setBuffer(buf);
      prim.setIndices(makeAcc(groundIdx));
      mesh.addPrimitive(prim.clone().setMaterial(roofMat).setIndices(makeAcc(roofIdx)));
    }
  }
  console.log(`[${id}] ${stamp()} 屋顶雪面转屋面材质（禁止屋顶长草/种树）：${moved.toLocaleString()} 三角`);
}

function stripStrayCoreGlass(doc) {
  let convertedGlass = 0, removedFloating = 0, droppedGradDup = 0;
  // 排除 金属 1，仅以真实砖墙/石材/屋面体素（1m 精度，±1 格 = 1m 容差）判定窗户是否贴墙，杜绝悬空窗格逃逸
  const WALL_MATS = new Set(['砖墙 3', '石材 4', '屋面 6', '校园材质 0', '校园材质 48', '住宅墙面 57', '校园材质 64', '校园材质 61', '校园材质 60', '校园材质 17', '校园材质 19']);
  const glass2Mat = doc.getRoot().listMaterials().find(m => m.getName() === '玻璃 2');
  const globalWallCells = new Set();
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      if (!WALL_MATS.has(p.getMaterial()?.getName())) continue;
      const pos = p.getAttribute('POSITION')?.getArray();
      const idx = p.getIndices()?.getArray();
      if (!pos) continue;
      const tCount = (idx ? idx.length : pos.length / 3) / 3;
      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        const x0 = Math.floor(Math.min(pos[i0 * 3], pos[i1 * 3], pos[i2 * 3])), x1 = Math.floor(Math.max(pos[i0 * 3], pos[i1 * 3], pos[i2 * 3]));
        const y0 = Math.floor(Math.min(pos[i0 * 3 + 1], pos[i1 * 3 + 1], pos[i2 * 3 + 1])), y1 = Math.floor(Math.max(pos[i0 * 3 + 1], pos[i1 * 3 + 1], pos[i2 * 3 + 1]));
        const z0 = Math.floor(Math.min(pos[i0 * 3 + 2], pos[i1 * 3 + 2], pos[i2 * 3 + 2])), z1 = Math.floor(Math.max(pos[i0 * 3 + 2], pos[i1 * 3 + 2], pos[i2 * 3 + 2]));
        if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > 2500) {
          for (const vi of [i0, i1, i2]) globalWallCells.add(`${Math.floor(pos[vi * 3])},${Math.floor(pos[vi * 3 + 1])},${Math.floor(pos[vi * 3 + 2])}`);
          globalWallCells.add(`${Math.floor((pos[i0 * 3] + pos[i1 * 3] + pos[i2 * 3]) / 3)},${Math.floor((pos[i0 * 3 + 1] + pos[i1 * 3 + 1] + pos[i2 * 3 + 1]) / 3)},${Math.floor((pos[i0 * 3 + 2] + pos[i1 * 3 + 2] + pos[i2 * 3 + 2]) / 3)}`);
          continue;
        }
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
          globalWallCells.add(`${x},${y},${z}`);
        }
      }
    }
  }
  const nearRealWall = (x, y, z) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      if (globalWallCells.has(`${ix + dx},${iy + dy},${iz + dz}`)) return true;
    }
    return false;
  };
  for (const mesh of doc.getRoot().listMeshes()) {
    const name = mesh.getName() || '';
    // 研究生部原模自带一份错位/悬空的旧 玻璃 2（含连廊屋顶上方悬空尖三角与柱间漂浮窗片），
    // 而同节点的 住宅玻璃 59（11988 三角）与 金属 1 窗框 99.8% 精确贴合且 0 悬空：先删错位旧 玻璃 2，再将 住宅玻璃 59 转为 玻璃 2！
    if (name.includes('研究生部')) {
      for (const prim of [...mesh.listPrimitives()]) {
        if (prim.getMaterial()?.getName() !== '玻璃 2') continue;
        const posAcc = prim.getAttribute('POSITION');
        const idxAcc = prim.getIndices();
        droppedGradDup += (idxAcc ? idxAcc.getCount() : posAcc ? posAcc.getCount() : 0) / 3;
        mesh.removePrimitive(prim);
        prim.dispose();
      }
    }
    for (const prim of [...mesh.listPrimitives()]) {
      if (prim.getMaterial()?.getName() !== '住宅玻璃 59') continue;
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc) continue;
      const tCount = (idxAcc ? idxAcc.getCount() : posAcc.getCount()) / 3;
      const min = posAcc.getMin([]), max = posAcc.getMax([]);
      const inCore = max[0] > -830 && min[0] < 840 && max[2] > -645 && min[2] < 650;
      if (inCore && glass2Mat) {
        prim.setMaterial(glass2Mat);
        convertedGlass += tCount;
      }
    }
    // 清理远离真实砖墙/屋面超过 1m 的悬空窗格
    if (!name.startsWith('校区 ') && !/图书馆|会议服务中心/.test(name)) {
      const glassPrims = mesh.listPrimitives().filter(p => p.getMaterial()?.getName() === '玻璃 2');
      if (!glassPrims.length || !globalWallCells.size) continue;
      for (const prim of glassPrims) {
        const posAcc = prim.getAttribute('POSITION');
        const idxAcc = prim.getIndices();
        const pos = posAcc.getArray();
        const idx = idxAcc?.getArray();
        const tCount = (idx ? idx.length : pos.length / 3) / 3;
        const kept = [];
        let droppedHere = 0;
        for (let t = 0; t < tCount; t++) {
          const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
          const cx = (pos[i0 * 3] + pos[i1 * 3] + pos[i2 * 3]) / 3;
          const cy = (pos[i0 * 3 + 1] + pos[i1 * 3 + 1] + pos[i2 * 3 + 1]) / 3;
          const cz = (pos[i0 * 3 + 2] + pos[i1 * 3 + 2] + pos[i2 * 3 + 2]) / 3;
          if (nearRealWall(cx, cy, cz)) kept.push(i0, i1, i2);
          else droppedHere++;
        }
        if (!droppedHere) continue;
        removedFloating += droppedHere;
        if (!kept.length) { mesh.removePrimitive(prim); prim.dispose(); }
        else if (idxAcc) idxAcc.setArray(idx instanceof Uint16Array ? new Uint16Array(kept) : new Uint32Array(kept));
        else prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept)).setBuffer(posAcc.getBuffer()));
      }
    }
  }
  console.log(`[${id}] ${stamp()} 校内窗格整理：删除研究生部错位旧玻璃 ${Math.round(droppedGradDup)} 三角 + 校内住宅玻璃转玻璃2 ${Math.round(convertedGlass)} 三角 + 清理悬空 ${removedFloating} 三角`);
}

function simplifyDensePrimitives(doc) {
  // 只化简大片平整地表（校园材质 45 / 积雪 11），建筑立面与线条保持 100% 原始完整几何，交给分区流式加载处理
  const FLAT_GROUND = new Set(['校园材质 45', '积雪 11']);
  let beforeTris = 0, afterTris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    if (mesh.getName() === '精工湖自然缓坡' || mesh.getName() === '思政亭 · 山顶补草承托面') continue;
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial()?.getName() || '';
      if (!FLAT_GROUND.has(mat)) continue;
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const idx = idxAcc?.getArray();
      const vCount = pos.length / 3;
      const tCount = (idx ? idx.length : vCount) / 3;
      if (tCount < 150) continue;
      beforeTris += tCount;
      const map = new Map();
      const remap = new Uint32Array(vCount);
      const weldedPos = [];
      let nextV = 0;
      for (let i = 0; i < vCount; i++) {
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
        let id = map.get(key);
        if (id === undefined) {
          id = nextV++;
          map.set(key, id);
          weldedPos.push(x, y, z);
        }
        remap[i] = id;
      }
      const rawIdx = new Uint32Array(tCount * 3);
      for (let t = 0; t < tCount; t++) {
        rawIdx[t * 3] = remap[idx ? idx[t * 3] : t * 3];
        rawIdx[t * 3 + 1] = remap[idx ? idx[t * 3 + 1] : t * 3 + 1];
        rawIdx[t * 3 + 2] = remap[idx ? idx[t * 3 + 2] : t * 3 + 2];
      }
      const targetIndices = Math.max(12, Math.floor((tCount * 0.05)) * 3);
      const posF32 = new Float32Array(weldedPos);
      const [simIdx] = MeshoptSimplifier.simplify(rawIdx, posF32, 3, targetIndices, 0.002, ['LockBorder']);
      const newTris = simIdx.length / 3;
      afterTris += newTris;
      if (newTris >= tCount * 0.92) continue;
      const used = new Int32Array(nextV).fill(-1);
      const finalPos = [];
      const finalIdx = new Uint32Array(simIdx.length);
      let outV = 0;
      for (let i = 0; i < simIdx.length; i++) {
        const v = simIdx[i];
        let nv = used[v];
        if (nv < 0) {
          nv = outV++;
          used[v] = nv;
          finalPos.push(posF32[v * 3], posF32[v * 3 + 1], posF32[v * 3 + 2]);
        }
        finalIdx[i] = nv;
      }
      const buf = posAcc.getBuffer();
      prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(finalPos)).setBuffer(buf));
      prim.setAttribute('NORMAL', null);
      prim.setAttribute('TEXCOORD_0', null);
      prim.setAttribute('TEXCOORD_1', null);
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(finalIdx).setBuffer(buf));
    }
  }
  console.log(`[${id}] ${stamp()} 平整地表共面合并：${Math.round(beforeTris).toLocaleString()} → ${Math.round(afterTris).toLocaleString()} 三角（建筑保持 100% 原始精度）`);
}

function mergeCampusSuperTiles(doc) {
  // Group 169 校区 xx-yy tiles into 3x3 super-tiles and merge primitives by material to slash draw calls ~4x
  const scene = doc.getRoot().listScenes()[0];
  const buffer = doc.getRoot().listBuffers()[0];
  const groups = new Map();
  const toRemove = [];
  for (const node of [...scene.listChildren()]) {
    const m = (node.getName() || '').match(/^校区 (\d+)-(\d+)$/);
    if (!m || !node.getMesh()) continue;
    const gx = Math.floor(Number(m[1]) / 3), gz = Math.floor(Number(m[2]) / 3);
    const key = `校区组 ${gx}-${gz}`;
    if (!groups.has(key)) groups.set(key, new Map());
    const byMat = groups.get(key);
    for (const prim of node.getMesh().listPrimitives()) {
      const mat = prim.getMaterial();
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat).push(prim);
    }
    toRemove.push(node);
  }
  let mergedPrims = 0, originalPrims = 0;
  for (const [key, byMat] of groups) {
    const newMesh = doc.createMesh(key);
    for (const [mat, prims] of byMat) {
      originalPrims += prims.length;
      if (prims.length === 1) {
        newMesh.addPrimitive(prims[0].clone());
        mergedPrims++;
        continue;
      }
      let totalVerts = 0, totalIdx = 0;
      for (const p of prims) {
        const pos = p.getAttribute('POSITION');
        if (!pos) continue;
        totalVerts += pos.getCount();
        totalIdx += p.getIndices() ? p.getIndices().getCount() : pos.getCount();
      }
      const outPos = new Float32Array(totalVerts * 3);
      const outIdx = new Uint32Array(totalIdx);
      let vOff = 0, iOff = 0;
      for (const p of prims) {
        const posAcc = p.getAttribute('POSITION');
        if (!posAcc) continue;
        const pos = posAcc.getArray();
        outPos.set(pos, vOff * 3);
        const idxAcc = p.getIndices();
        if (idxAcc) {
          const idx = idxAcc.getArray();
          for (let i = 0; i < idx.length; i++) outIdx[iOff++] = idx[i] + vOff;
        } else {
          for (let i = 0; i < posAcc.getCount(); i++) outIdx[iOff++] = i + vOff;
        }
        vOff += posAcc.getCount();
      }
      const merged = doc.createPrimitive()
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(outPos).setBuffer(buffer))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(outIdx).setBuffer(buffer))
        .setMaterial(mat);
      newMesh.addPrimitive(merged);
      mergedPrims++;
    }
    if (newMesh.listPrimitives().length) scene.addChild(doc.createNode(key).setMesh(newMesh));
  }
  for (const node of toRemove) {
    const m = node.getMesh();
    scene.removeChild(node);
    node.dispose();
    if (m) m.dispose();
  }
  console.log(`[${id}] ${stamp()} 合批校区区块（降 Draw Call）：${originalPrims} → ${mergedPrims} 个图元`);
}

function splitOversizedNodesForStreaming(doc) {
  // build-campus-stream uses a 16-bit streamParts bitmask per node; nodes with > 16 primitives
  // stay unstreamed in the main package. Split any > 15-primitive mesh into sibling nodes <= 15 prims.
  const scene = doc.getRoot().listScenes()[0];
  let splits = 0;
  for (const node of [...scene.listChildren()]) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const prims = mesh.listPrimitives();
    if (prims.length <= 15) continue;
    const baseName = node.getName() || mesh.getName() || 'tile';
    for (let start = 15, part = 1; start < prims.length; start += 15, part++) {
      const chunk = prims.slice(start, start + 15);
      const subMesh = doc.createMesh(`${baseName}_p${part}`);
      for (const p of chunk) {
        mesh.removePrimitive(p);
        subMesh.addPrimitive(p);
      }
      scene.addChild(doc.createNode(`${baseName}_p${part}`).setMesh(subMesh));
      splits++;
    }
  }
  if (splits) console.log(`[${id}] ${stamp()} 拆分超 15 图元节点以启用全量分区流式：新增 ${splits} 个子节点`);
}

function applyCampusDetailFixes(doc) {
  const buffer = doc.getRoot().listBuffers()[0];
  const roadMat = doc.getRoot().listMaterials().find(m => m.getName() === '道路 7');
  const pavingMat = doc.getRoot().listMaterials().find(m => m.getName() === '铺装 5');
  const stoneMat = doc.getRoot().listMaterials().find(m => m.getName() === '石材 4');
  const panelMat = doc.getRoot().listMaterials().find(m => m.getName() === '校园材质 61') || stoneMat;
  // 修复南门左右两侧立式展示牌（校园材质 29/30/31 被 dedup 合并进 校园材质 45 后误当草坪发绿长草）
  let strippedSouthSigns = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of [...mesh.listPrimitives()]) {
      const mn = prim.getMaterial()?.getName() || '';
      if (mn !== '校园材质 29' && mn !== '校园材质 30' && mn !== '校园材质 31' && mn !== '校园材质 45') continue;
      const posAcc = prim.getAttribute('POSITION');
      if (!posAcc) continue;
      const min = posAcc.getMin([]), max = posAcc.getMax([]);
      const sx = max[0] - min[0], sy = max[1] - min[1], sz = max[2] - min[2];
      if (sy >= 1.5 && Math.min(sx, sz) <= 2.5 && max[1] < 8) {
        // 移除雪版无贴图空白南门大牌（由 restoreOldDirtPaths 从原版恢复高清实拍贴图校园文化大牌）
        if ((mn === '校园材质 29' || mn === '校园材质 30' || mn === '校园材质 31') && min[2] >= 510 && max[2] <= 518) {
          mesh.removePrimitive(prim);
          strippedSouthSigns++;
        } else {
          prim.setMaterial(sy > 3.0 ? (stoneMat || panelMat) : panelMat);
        }
      }
    }
  }
  if (strippedSouthSigns) console.log(`[${id}] ${stamp()} 移除雪版无贴图南门空白石碑（改由原版高清贴图校园文化大牌替代）：${strippedSouthSigns} 个图元`);
  const silverGateMat = doc.createMaterial('南门银色栅栏门')
    .setBaseColorFactor([0.76, 0.79, 0.83, 1])
    .setRoughnessFactor(0.30)
    .setMetallicFactor(0.45);
  let gateTris = 0, sgAsphaltTris = 0, sgZebraTris = 0, lotTris = 0, flagTris = 0, fenceCutTris = 0, stadiumFixTris = 0;

  // Sutherland-Hodgman 1-plane clip against x <= X_CUT
  function clipTriMaxX(v0, v1, v2, xCut) {
    const poly = [v0, v1, v2];
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const aIn = a[0] <= xCut, bIn = b[0] <= xCut;
      if (aIn && bIn) {
        out.push(b);
      } else if (aIn && !bIn) {
        const t = (xCut - a[0]) / (b[0] - a[0]);
        out.push([xCut, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      } else if (!aIn && bIn) {
        const t = (xCut - a[0]) / (b[0] - a[0]);
        out.push([xCut, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
        out.push(b);
      }
    }
    const tris = [];
    for (let i = 1; i + 1 < out.length; i++) tris.push([out[0], out[i], out[i + 1]]);
    return tris;
  }

  for (const mesh of doc.getRoot().listMeshes()) {
    const meshName = mesh.getName() || '';
    const isTile = meshName.startsWith('校区 ');
    for (const prim of [...mesh.listPrimitives()]) {
      const mn = prim.getMaterial()?.getName() || '';
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const idx = idxAcc?.getArray();
      const tCount = (idx ? idx.length : pos.length / 3) / 3;

      // 0. 南门东西岗亭玻璃微调至 z=563.84（墙面 563.75 之前、窗框 563.88 之后，彻底消除红砖穿窗）
      if ((mesh.getName() || '') === '南门' && mn === '玻璃 2') {
        let nudged = false;
        for (let i = 0; i < pos.length; i += 3) {
          if (pos[i + 2] >= 563.5 && pos[i + 2] <= 564.1 && pos[i + 1] >= 0.2 && pos[i + 1] <= 3.2) {
            pos[i + 2] = 563.84;
            nudged = true;
          }
        }
        if (nudged) posAcc.setArray(pos);
      }
      const keepIdx = [];
      const extraKeepPos = [];
      const toSilverIdx = [];
      const toRoadPos = [];
      const toPavingIdx = [];
      let changed = false;

      for (let t = 0; t < tCount; t++) {
        const i0 = idx ? idx[t * 3] : t * 3;
        const i1 = idx ? idx[t * 3 + 1] : t * 3 + 1;
        const i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        const x0 = pos[i0 * 3], y0 = pos[i0 * 3 + 1], z0 = pos[i0 * 3 + 2];
        const x1 = pos[i1 * 3], y1 = pos[i1 * 3 + 1], z1 = pos[i1 * 3 + 2];
        const x2 = pos[i2 * 3], y2 = pos[i2 * 3 + 1], z2 = pos[i2 * 3 + 2];
        const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3, cz = (z0 + z1 + z2) / 3;
        const minX = Math.min(x0, x1, x2), maxX = Math.max(x0, x1, x2);
        const minY = Math.min(y0, y1, y2), maxY = Math.max(y0, y1, y2);
        const minZ = Math.min(z0, z1, z2), maxZ = Math.max(z0, z1, z2);

        // 1. 南门银色栅栏门
        if (mn === '金属 1' && cx >= -3.5 && cx <= 21.2 && cz >= 559.5 && cz <= 564.5 && cy >= 0.2 && cy <= 3.1) {
          toSilverIdx.push(i0, i1, i2);
          gateTris++; changed = true; continue;
        }
        // 2. 南门斑马线移除
        if (mn === '标线 13' && ((cx >= -65 && cx <= 70 && cz >= 595 && cz <= 655) || (cx >= -45 && cx <= 55 && cz >= 550 && cz <= 565))) {
          sgZebraTris++; changed = true; continue;
        }
        // 3. 南门圈选灰色广场并入沥青路（保留两块圆角绿岛 [-21.5..-9.5, 590..605] & [27..39.5, 590..605]）
        const onSgIsland = (cx >= -21.5 && cx <= -9.5 && cz >= 590 && cz <= 605) || (cx >= 27 && cx <= 39.5 && cz >= 590 && cz <= 605);
        if (roadMat && !onSgIsland && (mn === '校园材质 56' || mn === '校园材质 47' || (mn === '石材 4' && cz >= 600) || (mn === '积雪 11' && cz >= 605)) &&
            cx >= -65 && cx <= 65 && cz >= 600 && cz <= 655 && maxY <= 0.35 && minY >= -0.15) {
          toRoadPos.push(x0, 0.055, z0, x1, 0.055, z1, x2, 0.055, z2);
          sgAsphaltTris++; changed = true; continue;
        }
        // 4. 图二 会议中心前黑色停车场板块改水泥质感
        if (pavingMat && mn === '道路 7' && cx >= 100 && cx <= 136 && cz >= 325 && cz <= 399 && cy >= -0.05 && cy <= 0.20) {
          toPavingIdx.push(i0, i1, i2);
          lotTris++; changed = true; continue;
        }
        // 5. 图二 国旗台下台阶改水泥质感
        if (pavingMat && mn === '金属 1' && cx >= 4.0 && cx <= 15.6 && cz >= 369.5 && cz <= 378.5 && cy >= 0.15 && cy <= 1.10) {
          toPavingIdx.push(i0, i1, i2);
          flagTris++; changed = true; continue;
        }
        // 6. 图五 拆除北侧双围墙内段旧围墙（精确沿 x = 44.5 裁切长梁，保留西侧旧围墙与北侧新围墙完整闭合，不碰 y<=0.20 路缘石）
        if (isTile && (mn === '金属 1' || mn === '砖墙 3' || mn === '校园材质 0' || mn === '石材 4') &&
            minZ >= -645 && maxZ <= -618 && maxY >= 0.25 && maxY <= 3.1 && maxX > 44.5 && minX < 790) {
          if (minX >= 44.5) {
            fenceCutTris++; changed = true; continue;
          }
          const clipped = clipTriMaxX([x0, y0, z0], [x1, y1, z1], [x2, y2, z2], 44.5);
          for (const tri of clipped) {
            extraKeepPos.push(...tri[0], ...tri[1], ...tri[2]);
          }
          fenceCutTris++; changed = true; continue;
        }
        // 7. 体育中心内场移除浅蓝覆盖片，让还原的田径场草坪与蓝色跑道始终清晰显示
        if ((mn === '湖水 22' || mn === '校园材质 66') && cx >= -675 && cx <= -575 && cz >= 315 && cz <= 475 && cy >= -0.1 && cy <= 0.5) {
          stadiumFixTris++; changed = true; continue;
        }
        keepIdx.push(i0, i1, i2);
      }

      if (!changed) continue;
      if (toSilverIdx.length) {
        mesh.addPrimitive(doc.createPrimitive()
          .setAttribute('POSITION', posAcc)
          .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(toSilverIdx)).setBuffer(buffer))
          .setMaterial(silverGateMat));
      }
      if (toRoadPos.length) {
        const rIdx = Uint32Array.from({ length: toRoadPos.length / 3 }, (_, i) => i);
        mesh.addPrimitive(doc.createPrimitive()
          .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(toRoadPos)).setBuffer(buffer))
          .setIndices(doc.createAccessor().setType('SCALAR').setArray(rIdx).setBuffer(buffer))
          .setMaterial(roadMat));
      }
      if (toPavingIdx.length) {
        mesh.addPrimitive(doc.createPrimitive()
          .setAttribute('POSITION', posAcc)
          .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(toPavingIdx)).setBuffer(buffer))
          .setMaterial(pavingMat));
      }
      if (extraKeepPos.length) {
        const baseV = pos.length / 3;
        const mergedPos = new Float32Array(pos.length + extraKeepPos.length);
        mergedPos.set(pos, 0);
        mergedPos.set(extraKeepPos, pos.length);
        for (let k = 0; k < extraKeepPos.length / 3; k++) keepIdx.push(baseV + k);
        prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(mergedPos).setBuffer(buffer));
        prim.setAttribute('NORMAL', null);
        prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keepIdx)).setBuffer(buffer));
      } else if (!keepIdx.length) {
        mesh.removePrimitive(prim);
        prim.dispose();
      } else if (idxAcc) {
        idxAcc.setArray(idx instanceof Uint16Array ? new Uint16Array(keepIdx) : new Uint32Array(keepIdx));
      } else {
        prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keepIdx)).setBuffer(buffer));
      }
    }
  }
  console.log(`[${id}] ${stamp()} 场景细节精修：南门银门 ${gateTris} / 广场并沥青 ${sgAsphaltTris} / 去斑马线 ${sgZebraTris} / 停车场改水泥 ${lotTris} / 国旗台改水泥 ${flagTris} / 拆旧北墙 ${fenceCutTris} / 体育中心内场清理 ${stadiumFixTris} 三角`);
}

function sealSizhengPavilionHilltop(doc) {
  // 封补思政亭四周因拆除雪版大亭留下的约 2 米宽环形断层空洞，防止人物从亭子边缘掉落坡底
  const buffer = doc.getRoot().listBuffers()[0];
  const snowMat = doc.getRoot().listMaterials().find(m => m.getName() === '积雪 11');
  if (!snowMat || !buffer) return;
  const rimPts = [];
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial()?.getName() !== '积雪 11') continue;
      const pos = prim.getAttribute('POSITION')?.getArray();
      if (!pos) continue;
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i], y = pos[i + 1], z = pos[i + 2];
        if (x >= 11 && x <= 39 && z >= -551 && z <= -524 && y >= 27.5 && y <= 32.0) {
          rimPts.push([x, y, z]);
        }
      }
    }
  }
  if (rimPts.length < 10) return;
  const X0 = 15.0, X1 = 34.5, Z0 = -546.5, Z1 = -528.0;
  const NX = 20, NZ = 20;
  const capPos = new Float32Array((NX + 1) * (NZ + 1) * 3);
  for (let j = 0; j <= NZ; j++) {
    const gz = Z0 + (Z1 - Z0) * (j / NZ);
    for (let i = 0; i <= NX; i++) {
      const gx = X0 + (X1 - X0) * (i / NX);
      const dxPav = Math.max(0, 18.6 - gx, gx - 30.7);
      const dzPav = Math.max(0, -543.2 - gz, gz - (-531.0));
      const distPav = Math.hypot(dxPav, dzPav);
      let wSum = 0, ySum = 0;
      for (let k = 0; k < rimPts.length; k++) {
        const dx = gx - rimPts[k][0], dz = gz - rimPts[k][2];
        const d2 = dx * dx + dz * dz;
        if (d2 > 64) continue;
        const w = 1 / (d2 + 0.35);
        wSum += w;
        ySum += rimPts[k][1] * w;
      }
      const rimY = wSum > 0 ? ySum / wSum : 30.82;
      const tRim = Math.min(1, distPav / 2.6);
      const smoothT = tRim * tRim * (3 - 2 * tRim);
      let gy = 30.89 * (1 - smoothT) + rimY * smoothT;
      if (i === 0 || i === NX || j === 0 || j === NZ) gy -= 0.025;
      const vi = (j * (NX + 1) + i) * 3;
      capPos[vi] = gx;
      capPos[vi + 1] = gy;
      capPos[vi + 2] = gz;
    }
  }
  const capIdx = new Uint32Array(NX * NZ * 6);
  let ptr = 0;
  for (let j = 0; j < NZ; j++) {
    for (let i = 0; i < NX; i++) {
      const v00 = j * (NX + 1) + i;
      const v10 = v00 + 1;
      const v01 = v00 + (NX + 1);
      const v11 = v01 + 1;
      capIdx[ptr++] = v00; capIdx[ptr++] = v01; capIdx[ptr++] = v11;
      capIdx[ptr++] = v00; capIdx[ptr++] = v11; capIdx[ptr++] = v10;
    }
  }
  const capMesh = doc.createMesh('思政亭 · 山顶补草承托面');
  const capPrim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(capPos).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(capIdx).setBuffer(buffer))
    .setMaterial(snowMat);
  capMesh.addPrimitive(capPrim);
  doc.getRoot().listScenes()[0].addChild(doc.createNode('思政亭 · 山顶补草承托面').setMesh(capMesh));
  console.log(`[${id}] ${stamp()} 封补思政亭山顶环形空洞：${NX * NZ * 2} 三角（参考坡点 ${rimPts.length} 个）`);
}

function unifyAllWaterBodies(doc) {
  // 1) 把图书馆西侧、一社区东南、三食堂对面湿地等跨网格切分的校内「湖水 22」按水域合并成完整单网，消除网格接缝线；
  // 2) 把全部校外河流（校园材质 51 且 maxY < 0.8m，严格避开第一社区 5~13m 建筑蓝牌）统一赋予「湖水 22」材质，
  //    并按原网格分块保留紧凑包围盒（避免 L 形大包围盒吞掉校内主湖），让校内外所有河流与水面共用同一套反光与倒影管线。
  const buffer = doc.getRoot().listBuffers()[0];
  const scene = doc.getRoot().listScenes()[0];
  const lakeMat = doc.getRoot().listMaterials().find(m => m.getName() === '湖水 22');
  if (!lakeMat) return;

  const campusBuckets = {
    '校园水面 · 图书馆西侧': [],
    '校园水面 · 一社区东南': [],
    '校园水面 · 三食堂对面湿地': [],
  };
  let riverCells = 0, riverTris = 0, campusMergedTris = 0;

  for (const node of [...doc.getRoot().listNodes()]) {
    const nName = node.getName() || '';
    if (nName === 'QGIS 水面 · 精工湖') continue;
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const prim of [...mesh.listPrimitives()]) {
      const mn = prim.getMaterial()?.getName() || '';
      if (mn !== '湖水 22' && mn !== '校园材质 51') continue;
      const posAcc = prim.getAttribute('POSITION');
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const idx = prim.getIndices()?.getArray();
      const tc = (idx ? idx.length : pos.length / 3) / 3;

      if (mn === '校园材质 51') {
        // 仅提取低洼水面（y < 0.8m），绝不触碰第一社区等楼体高处蓝牌
        let maxY = -Infinity;
        for (let i = 1; i < pos.length; i += 3) if (pos[i] > maxY) maxY = pos[i];
        if (maxY >= 0.8) continue;
        const rVerts = [];
        for (let t = 0; t < tc; t++) {
          const a = idx ? idx[t * 3] : t * 3;
          const b = idx ? idx[t * 3 + 1] : t * 3 + 1;
          const c = idx ? idx[t * 3 + 2] : t * 3 + 2;
          rVerts.push(
            pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2],
            pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2],
            pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2],
          );
        }
        mesh.removePrimitive(prim);
        const rName = `校外河水 · ${nName.replace(/^校区\s*/, '')}`;
        const rNorm = new Float32Array(rVerts.length);
        for (let i = 1; i < rNorm.length; i += 3) rNorm[i] = 1;
        const rPrim = doc.createPrimitive()
          .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(rVerts)).setBuffer(buffer))
          .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(rNorm).setBuffer(buffer))
          .setMaterial(lakeMat);
        const rMesh = doc.createMesh(rName).addPrimitive(rPrim);
        scene.addChild(doc.createNode(rName).setMesh(rMesh));
        riverCells++;
        riverTris += tc;
        continue;
      }

      // 其余校内 湖水 22（非精工湖）：按所在片区合并成无缝整块水面
      let sumX = 0, sumZ = 0, cnt = 0;
      for (let i = 0; i < pos.length; i += 3) { sumX += pos[i]; sumZ += pos[i + 2]; cnt++; }
      const cx = sumX / Math.max(1, cnt), cz = sumZ / Math.max(1, cnt);
      let targetKey = null;
      if (cx >= -420 && cx <= -100 && cz >= 115 && cz <= 350) targetKey = '校园水面 · 图书馆西侧';
      else if (cx >= -580 && cx <= -320 && cz >= -300 && cz <= 225) targetKey = '校园水面 · 一社区东南';
      else if (cx >= 440 && cx <= 560 && cz >= -410 && cz <= -230) targetKey = '校园水面 · 三食堂对面湿地';
      if (!targetKey) continue;
      const bucket = campusBuckets[targetKey];
      for (let t = 0; t < tc; t++) {
        const a = idx ? idx[t * 3] : t * 3;
        const b = idx ? idx[t * 3 + 1] : t * 3 + 1;
        const c = idx ? idx[t * 3 + 2] : t * 3 + 2;
        bucket.push(
          pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2],
          pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2],
          pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2],
        );
      }
      campusMergedTris += tc;
      mesh.removePrimitive(prim);
    }
  }

  for (const [bName, verts] of Object.entries(campusBuckets)) {
    if (!verts.length) continue;
    const norm = new Float32Array(verts.length);
    for (let i = 1; i < norm.length; i += 3) norm[i] = 1;
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(verts)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(norm).setBuffer(buffer))
      .setMaterial(lakeMat);
    const m = doc.createMesh(bName).addPrimitive(prim);
    scene.addChild(doc.createNode(bName).setMesh(m));
  }
  console.log(`[${id}] ${stamp()} 统一校内外水体反光归属：校内合并 3 处水域 ${campusMergedTris} 三角，校外河水 ${riverCells} 段 ${riverTris} 三角`);
}

function sealUpperCampusGaps(doc) {
  // 在整个校内平地上层地表下方（y = -0.22m）铺设承托封缝底板，
  // 严格避开所有水体、精工湖盆地及任何地表高程低于 -0.06m 的低洼坡岸（杜绝在湖北岸/岸坡冒出灰块并掩埋桌椅）。
  const buffer = doc.getRoot().listBuffers()[0];
  const X0 = -815, X1 = 825, Z0 = -630, Z1 = 635, STEP = 6;
  const NX = Math.ceil((X1 - X0) / STEP), NZ = Math.ceil((Z1 - Z0) / STEP);
  const waterMask = new Uint8Array(NX * NZ);
  const markWaterCell = (cx, cz, pad = 2) => {
    const i0 = Math.max(0, Math.floor((cx - X0) / STEP) - pad);
    const i1 = Math.min(NX - 1, Math.floor((cx - X0) / STEP) + pad);
    const j0 = Math.max(0, Math.floor((cz - Z0) / STEP) - pad);
    const j1 = Math.min(NZ - 1, Math.floor((cz - Z0) / STEP) + pad);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) waterMask[j * NX + i] = 1;
  };
  // 显式排除精工湖整个湖盆与南北岸缓坡缓冲带
  for (let j = 0; j < NZ; j++) {
    const cz = Z0 + (j + 0.5) * STEP;
    if (cz < -465 || cz > -30) continue;
    for (let i = 0; i < NX; i++) {
      const cx = X0 + (i + 0.5) * STEP;
      if (cx >= -215 && cx <= 225) waterMask[j * NX + i] = 1;
    }
  }
  for (const mesh of doc.getRoot().listMeshes()) {
    const nm = mesh.getName() || '';
    for (const prim of mesh.listPrimitives()) {
      const mn = prim.getMaterial()?.getName() || '';
      const isWater = mn === '湖水 22' || /水面|湖水/.test(nm + ' ' + mn);
      const isLowTerrain = mn === '积雪 11' || mn === '校园材质 45' || /自然缓坡/.test(nm);
      if (!isWater && !isLowTerrain) continue;
      const pos = prim.getAttribute('POSITION')?.getArray();
      const idx = prim.getIndices()?.getArray();
      if (!pos) continue;
      if (isWater) {
        const tc = (idx ? idx.length : pos.length / 3) / 3;
        for (let t = 0; t < tc; t++) {
          const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
          const x0 = Math.min(pos[i0 * 3], pos[i1 * 3], pos[i2 * 3]), x1 = Math.max(pos[i0 * 3], pos[i1 * 3], pos[i2 * 3]);
          const z0 = Math.min(pos[i0 * 3 + 2], pos[i1 * 3 + 2], pos[i2 * 3 + 2]), z1 = Math.max(pos[i0 * 3 + 2], pos[i1 * 3 + 2], pos[i2 * 3 + 2]);
          for (let x = x0; x <= x1 + STEP; x += STEP) for (let z = z0; z <= z1 + STEP; z += STEP) markWaterCell(x, z, 3);
        }
      } else {
        // 任何低洼草地/缓坡顶点（y < -0.06m）周边均不铺封缝底板，防止穿出草坪
        for (let vi = 0; vi < pos.length; vi += 3) {
          const y = pos[vi + 1];
          if (y < -0.06 && y > -3.5) markWaterCell(pos[vi], pos[vi + 2], 2);
        }
      }
    }
  }
  const positions = [];
  const indices = [];
  for (let j = 0; j < NZ; j++) {
    const z0 = Z0 + j * STEP, z1 = z0 + STEP;
    let i = 0;
    while (i < NX) {
      while (i < NX && waterMask[j * NX + i]) i++;
      if (i >= NX) break;
      const start = i;
      while (i < NX && !waterMask[j * NX + i]) i++;
      const x0 = X0 + start * STEP, x1 = X0 + i * STEP;
      const b = positions.length / 3;
      positions.push(x0, -0.22, z0, x1, -0.22, z0, x0, -0.22, z1, x1, -0.22, z1);
      indices.push(b, b + 2, b + 3, b, b + 3, b + 1);
    }
  }
  if (!indices.length) return;
  const deckMat = doc.createMaterial('校园地表 · 上层封缝底板')
    .setBaseColorFactor([0.24, 0.27, 0.23, 1])
    .setRoughnessFactor(0.96)
    .setMetallicFactor(0);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(indices)).setBuffer(buffer))
    .setMaterial(deckMat);
  const deckMesh = doc.createMesh('校园地表 · 上层封缝底板').addPrimitive(prim);
  doc.getRoot().listScenes()[0].addChild(doc.createNode('校园地表 · 上层封缝底板').setMesh(deckMesh));
  console.log(`[${id}] ${stamp()} 生成全校上层封缝承托底板（避开水体，封堵所有路/草缝隙）：${(indices.length / 3).toLocaleString()} 三角`);
}

// keepAttributes：prune 默认会把「用不到的」顶点属性删掉，其中包含 TEXCOORD_1；
// 而 CG/MG 有十几个材质是拿 uv1 采样铺装的（texCoord: 1），删了就会按 uv0 平铺 ——
// 表现是地面/铺装整片发黑或拉伸。这里必须保留。
function styleLibraryNorthCobbleRoad(doc) {
  // 图书馆北侧那条弧形白色主路：主路面改为「石子路铺装」，两侧人行道由砖红改为「灰色人行道」
  const LIB_NORTH_ROAD_PTS = [
    [-254, 192],
    [-148, 115],
    [-125, 112],
    [152, 113],
    [172, 119],
    [248, 177],
    [292, 180.5],
  ];
  const distToRoad = (x, z) => {
    let best = Infinity;
    for (let i = 0; i < LIB_NORTH_ROAD_PTS.length - 1; i++) {
      const [x0, z0] = LIB_NORTH_ROAD_PTS[i];
      const [x1, z1] = LIB_NORTH_ROAD_PTS[i + 1];
      const dx = x1 - x0, dz = z1 - z0;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / len2)) : 0;
      const px = x0 + t * dx, pz = z0 + t * dz;
      const d = Math.hypot(x - px, z - pz);
      if (d < best) best = d;
    }
    return best;
  };

  const buffer = doc.getRoot().listBuffers()[0];
  const scene = doc.getRoot().listScenes()[0];
  const cobbleVerts = [], graySideVerts = [];
  let cobbleTris = 0, graySideTris = 0;

  for (const node of [...doc.getRoot().listNodes()]) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const prim of [...mesh.listPrimitives()]) {
      const mn = prim.getMaterial()?.getName() || '';
      if (mn !== '铺装 5' && mn !== '校园材质 32') continue;
      const posAcc = prim.getAttribute('POSITION');
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const normAcc = prim.getAttribute('NORMAL');
      const norm = normAcc?.getArray();
      const uvAcc = prim.getAttribute('TEXCOORD_0');
      const uv = uvAcc?.getArray();
      const idxAcc = prim.getIndices();
      const idx = idxAcc?.getArray();
      const tc = (idx ? idx.length : pos.length / 3) / 3;
      const keepIdx = [];
      let movedAny = false;

      for (let t = 0; t < tc; t++) {
        const a = idx ? idx[t * 3] : t * 3;
        const b = idx ? idx[t * 3 + 1] : t * 3 + 1;
        const c = idx ? idx[t * 3 + 2] : t * 3 + 2;
        const cx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
        const cz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
        const maxY = Math.max(pos[a * 3 + 1], pos[b * 3 + 1], pos[c * 3 + 1]);
        const minY = Math.min(pos[a * 3 + 1], pos[b * 3 + 1], pos[c * 3 + 1]);

        let match = false;
        if (mn === '铺装 5') {
          // 仅匹配 y ≈ 0.04m 的主路（避开 y = 0.06m 的图书馆北广场与内庭院）
          if (minY >= 0.02 && maxY <= 0.052 && cx >= -256 && cx <= 293 && distToRoad(cx, cz) <= 8.5) {
            match = true;
            cobbleVerts.push(
              pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2],
              pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2],
              pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2],
            );
            cobbleTris++;
          }
        } else if (mn === '校园材质 32') {
          // 两侧紧贴这条白色弧形路的人行道（避开东西两端南北向柏油主干道自身人行道）
          if (minY >= 0.14 && maxY <= 0.25 && cx >= -252 && cx <= 291.2 && cz >= 100 && cz <= 205 && distToRoad(cx, cz) <= 13.0) {
            match = true;
            graySideVerts.push(
              pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2],
              pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2],
              pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2],
            );
            graySideTris++;
          }
        }
        if (match) movedAny = true;
        else keepIdx.push(a, b, c);
      }
      if (!movedAny) continue;
      if (!keepIdx.length) {
        mesh.removePrimitive(prim);
      } else if (idxAcc) {
        prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keepIdx)).setBuffer(buffer));
      } else {
        const kPos = new Float32Array(keepIdx.length * 3);
        const kNorm = norm ? new Float32Array(keepIdx.length * 3) : null;
        const kUv = uv ? new Float32Array(keepIdx.length * 2) : null;
        for (let i = 0; i < keepIdx.length; i++) {
          const vi = keepIdx[i];
          kPos[i * 3] = pos[vi * 3]; kPos[i * 3 + 1] = pos[vi * 3 + 1]; kPos[i * 3 + 2] = pos[vi * 3 + 2];
          if (kNorm) { kNorm[i * 3] = norm[vi * 3]; kNorm[i * 3 + 1] = norm[vi * 3 + 1]; kNorm[i * 3 + 2] = norm[vi * 3 + 2]; }
          if (kUv) { kUv[i * 2] = uv[vi * 2]; kUv[i * 2 + 1] = uv[vi * 2 + 1]; }
        }
        prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(kPos).setBuffer(buffer));
        if (kNorm) prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(kNorm).setBuffer(buffer));
        if (kUv) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(kUv).setBuffer(buffer));
      }
    }
  }

  const emitFlat = (verts, meshName, matName, color, rough) => {
    if (!verts.length) return;
    const norms = new Float32Array(verts.length);
    for (let i = 1; i < norms.length; i += 3) norms[i] = 1;
    const mat = doc.createMaterial(matName)
      .setBaseColorFactor(color)
      .setRoughnessFactor(rough)
      .setMetallicFactor(0);
    const p = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(verts)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(norms).setBuffer(buffer))
      .setMaterial(mat);
    const m = doc.createMesh(meshName).addPrimitive(p);
    scene.addChild(doc.createNode(meshName).setMesh(m));
  };
  emitFlat(cobbleVerts, '图书馆北路 · 石子铺装主路面', '石子路铺装', [0.54, 0.52, 0.49, 1], 0.92);
  emitFlat(graySideVerts, '图书馆北路 · 灰色人行道', '灰色人行道', [0.44, 0.46, 0.48, 1], 0.90);
  console.log(`[${id}] ${stamp()} 图书馆北路改造：石子主路面 ${cobbleTris} 三角 / 灰色人行道 ${graySideTris} 三角`);
}

function extractLibraryFacadeFromGrid(doc) {
  // 雪版模型中图书馆北立面巨幅玻璃幕墙与竖向窗框被分到了「校区 05-06 / 06-06」网格节点下，
  // 导致运行时无法命中 libraryGlass（变成普通大块随机马赛克灯）。将其剥离到独立的「图书馆 · 北立面*」节点，
  // 让图书馆整面北幕墙恢复经典清冷横向阅览室分层灯光，且窗框永不被玻璃穿插遮挡。
  const buffer = doc.getRoot().listBuffers()[0];
  const scene = doc.getRoot().listScenes()[0];
  const glassBuckets = new Map();
  const frameBuckets = new Map();
  let movedGlass = 0, movedFrame = 0;

  for (const node of doc.getRoot().listNodes()) {
    const nName = node.getName() || '';
    if (!/^校区 0[56]-06/.test(nName)) continue;
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const prim of [...mesh.listPrimitives()]) {
      const mat = prim.getMaterial();
      const mn = mat?.getName() || '';
      if (mn !== '玻璃 2' && mn !== '金属 1') continue;
      const posAcc = prim.getAttribute('POSITION');
      if (!posAcc) continue;
      const pos = posAcc.getArray();
      const normAcc = prim.getAttribute('NORMAL');
      const norm = normAcc?.getArray();
      const idxAcc = prim.getIndices();
      const idx = idxAcc?.getArray();
      const tc = (idx ? idx.length : pos.length / 3) / 3;
      const keepIdx = [];
      const moveVerts = [];
      const moveNorms = [];
      for (let t = 0; t < tc; t++) {
        const a = idx ? idx[t * 3] : t * 3;
        const b = idx ? idx[t * 3 + 1] : t * 3 + 1;
        const c = idx ? idx[t * 3 + 2] : t * 3 + 2;
        const cx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
        const cz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
        const inLib = cx >= -95 && cx <= 95 && cz >= 124 && cz <= 240;
        if (inLib) {
          for (const vi of [a, b, c]) {
            moveVerts.push(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]);
            if (norm) moveNorms.push(norm[vi * 3], norm[vi * 3 + 1], norm[vi * 3 + 2]);
          }
          if (mn === '玻璃 2') movedGlass++; else movedFrame++;
        } else {
          keepIdx.push(a, b, c);
        }
      }
      if (!moveVerts.length) continue;
      const buckets = mn === '玻璃 2' ? glassBuckets : frameBuckets;
      let entry = buckets.get(mat);
      if (!entry) { entry = { verts: [], norms: [] }; buckets.set(mat, entry); }
      for (let i = 0; i < moveVerts.length; i++) entry.verts.push(moveVerts[i]);
      for (let i = 0; i < moveNorms.length; i++) entry.norms.push(moveNorms[i]);

      if (!keepIdx.length) {
        mesh.removePrimitive(prim);
      } else if (idxAcc) {
        prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keepIdx)).setBuffer(buffer));
      } else {
        const kPos = new Float32Array(keepIdx.length * 3);
        const kNorm = norm ? new Float32Array(keepIdx.length * 3) : null;
        for (let i = 0; i < keepIdx.length; i++) {
          const vi = keepIdx[i];
          kPos[i * 3] = pos[vi * 3]; kPos[i * 3 + 1] = pos[vi * 3 + 1]; kPos[i * 3 + 2] = pos[vi * 3 + 2];
          if (kNorm) { kNorm[i * 3] = norm[vi * 3]; kNorm[i * 3 + 1] = norm[vi * 3 + 1]; kNorm[i * 3 + 2] = norm[vi * 3 + 2]; }
        }
        prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(kPos).setBuffer(buffer));
        if (kNorm) prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(kNorm).setBuffer(buffer));
      }
    }
  }

  const emitBucket = (buckets, nodeName) => {
    if (!buckets.size) return;
    const m = doc.createMesh(nodeName);
    for (const [mat, { verts, norms }] of buckets) {
      const p = doc.createPrimitive()
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(verts)).setBuffer(buffer))
        .setMaterial(mat);
      if (norms.length === verts.length) {
        p.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(norms)).setBuffer(buffer));
      }
      m.addPrimitive(p);
    }
    scene.addChild(doc.createNode(nodeName).setMesh(m));
  };
  emitBucket(glassBuckets, '图书馆 · 北立面幕墙玻璃');
  emitBucket(frameBuckets, '图书馆 · 北立面窗框');
  if (movedGlass || movedFrame) {
    console.log(`[${id}] ${stamp()} 剥离图书馆北立面（从校区 05/06-06 归属至图书馆）：玻璃 ${movedGlass} 三角 / 窗框 ${movedFrame} 三角`);
  }
}

async function compressWith(size, quality) {
  // 每档从源文件重读：glTF-Transform 4 的 doc.clone() 已停用，重读比深拷贝更稳
  const doc = await io.read(input);
  if (stripLampsPath) stripBakedLamps(doc, stripLampsPath);
  if (stripCoreTrees) stripCoreWinterTrees(doc);
  splitRoofSnow(doc);
  stripStrayCoreGlass(doc);
  if (dropUnderlay) dropSnowUnderlay(doc);
  if (stripSea) stripSeaGeometry(doc);
  if (splitOuter) splitOuterBuildings(doc);
  applyCampusDetailFixes(doc);
  styleLibraryNorthCobbleRoad(doc);
  extractLibraryFacadeFromGrid(doc);
  if (restorePathsGlb) fixQingerpoHillAndMound(doc);
  if (restorePathsGlb) sealSizhengPavilionHilltop(doc);
  unifyAllWaterBodies(doc);
  sealUpperCampusGaps(doc);
  if (optimizePerf) simplifyDensePrimitives(doc);
  if (restorePathsGlb) await restoreOldDirtPaths(doc, restorePathsGlb);
  if (optimizePerf) splitOversizedNodesForStreaming(doc);
  await doc.transform(dedup(), prune({ keepAttributes: true }));
  if (!uncompressed) {
    await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size], quality }));
    await doc.transform(draco({ quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 12 }));
  }
  return Buffer.from(await io.writeBinary(doc));
}

// 有 --max-mb 时按「线上真正传输的 .glb.gz」判定（十进制 MB），不够就逐档降贴图。
// 实测这套复修模型 99% 的体积是几何（Draco 后 ~10MB），贴图只占几百 KB，
// 所以降贴图基本只影响画质、换不来体积；真压不下去就得动几何，脚本不擅自做。
const LADDER = [[1024, 80], [896, 78], [768, 75], [640, 72], [512, 68]];
let glb, usedSize = 1024, usedQuality = 80, gzMb = 0;
if (maxMb > 0) {
  for (const [size, quality] of LADDER) {
    glb = await compressWith(size, quality);
    usedSize = size; usedQuality = quality;
    gzMb = gzipSync(glb, { level: 9 }).length / 1e6;
    console.log(`[${id}] ${stamp()} 贴图 ${size}/${quality} → glb ${(glb.length/1048576).toFixed(2)}MB / gzip ${gzMb.toFixed(2)}MB${gzMb <= maxMb ? ' ✔' : ''}`);
    if (gzMb <= maxMb) break;
  }
} else {
  glb = await compressWith(usedSize, usedQuality);
  gzMb = gzipSync(glb, { level: 9 }).length / 1e6;
}
console.log(`[${id}] ${stamp()} 压缩完成（贴图 ${usedSize}px / q${usedQuality}）`);

const revision = createHash('sha256').update(glb).digest('hex').slice(0, 16);
const gz = gzipSync(glb, { level: 9 });
const gzRevision = createHash('sha256').update(gz).digest('hex').slice(0, 16);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `campus-${revision}.glb`), glb);
writeFileSync(join(outDir, `campus-${gzRevision}.glb.gz`), gz);

// 资源自检：包围盒必须与现有模型一致（同一个世界坐标系，不能有位移/缩放偏差）
const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
let triangles = 0;
for (const mesh of json.meshes || []) for (const prim of mesh.primitives || []) {
  const accessor = json.accessors[prim.attributes.POSITION];
  if (accessor?.min) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(lo[i], accessor.min[i]);
    hi[i] = Math.max(hi[i], accessor.max[i]);
  }
  const count = json.accessors[prim.indices ?? prim.attributes.POSITION].count;
  triangles += (prim.mode === undefined || prim.mode === 4) ? Math.floor(count / 3) : 0;
}

const manifest = {
  version: 2,
  style: 'authored-materials',
  label: label || id,
  model: {
    file: `campus-${revision}.glb`,
    name: label || id,
    bytes: glb.length,
    revision,
    gzip: { file: `campus-${gzRevision}.glb.gz`, bytes: gz.length, revision: gzRevision },
  },
  terrain: [],
  buildingZones: [],
  deferred: [],
  ...(refBounds && refBounds.length === 6 && refBounds.every(Number.isFinite) ? { referenceBounds: refBounds } : {}),
};
writeFileSync(join(outDir, `manifest-campus-stream-${id}.json`), JSON.stringify(manifest) + '\n');

console.log(`[${id}] ${stamp()} campus-${revision}.glb ${(glb.length / 1048576).toFixed(2)}MB → gzip ${(gz.length / 1048576).toFixed(2)}MB`);
console.log(`[${id}] 三角形 ${triangles.toLocaleString()}  包围盒 min [${lo.map(v => v.toFixed(1))}] max [${hi.map(v => v.toFixed(1))}]`);
console.log(`[${id}] 清单 manifest-campus-stream-${id}.json`);
