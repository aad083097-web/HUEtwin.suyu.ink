// 把整模校园 glb 拆成「主包（建筑简化替身）+ N 个建筑区块 bin」，
// 让首屏只下载主包，走近哪片楼再下哪片明细。
//
//   node tools/build-campus-stream.mjs <输入.glb> <变体id> <显示名> [--cell 300] [--ratio .12] [--min-tris 800]
//
// 产出（写进 models/campus-blocks）：
//   campus-<rev>.glb、campus-<rev>.glb.gz   主包：建筑是简化替身，地面/栈道/水/植被原样
//   building-<rev>.bin × N                 每块建筑明细（Draco，格式与建筑流完全一致）
//   manifest-campus-stream-<id>.json       清单，带 buildingZones
//
// 两条硬约束（改动前先读 docs/campus-model-pipeline.md）：
//   1. 切走的必须是「简化后不穿帮」的几何。地面 / 栈道 / 桥 / 台阶 / 水面 / 草坪 / 标线
//      一律留在主包 —— 碰撞体是从主包几何建的（Rapier trimesh），一简化人就走形。
//   2. 主包节点要带 extras.streamNode / streamParts，前端 registerBuildingTargets 才认。
//      part 索引 = 该 mesh 内的 primitive 序号，位掩码最多 16 位。
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, basename } from 'node:path';

import { isStreamableBuilding, softenRatio } from '../js/campus-stream-split.mjs';

const CLI = '/Users/suyu/.npm-global/lib/node_modules/@gltf-transform/cli/node_modules';
const { NodeIO, Accessor } = await import(`${CLI}/@gltf-transform/core/dist/index.js`);
const { ALL_EXTENSIONS } = await import(`${CLI}/@gltf-transform/extensions/dist/index.js`);
const { draco, textureCompress } = await import(`${CLI}/@gltf-transform/functions/dist/index.js`);
const { MeshoptSimplifier } = await import(`${CLI}/meshoptimizer/index.js`);
const draco3d = (await import(`${CLI}/draco3dgltf/draco3dgltf.js`)).default;
const sharp = (await import(`${CLI}/sharp/lib/index.js`)).default;

// 与 js/campus-building-stream.js 的 ATTRIBUTES 严格同序：位序就是 unique attribute id。
const ATTRIBUTES = ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_0'];
const MAGIC = Buffer.from('CZD1', 'ascii');

const args = process.argv.slice(2);
const positional = args.filter((arg, index) => !arg.startsWith('--') && args[index - 1]?.startsWith('--') !== true);
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) ? value : fallback;
};
const outFlag = args.indexOf('--out');
const outDir = outFlag >= 0 ? args[outFlag + 1] : 'models/campus-blocks';
const refFlag = args.indexOf('--ref-bounds');
const refBounds = refFlag >= 0 ? args[refFlag + 1].split(',').map(Number) : null;
const [input, id, label = ''] = positional;
if (!input || !id) {
  console.error('用法：node tools/build-campus-stream.mjs <输入.glb> <变体id> <显示名> [--cell 300] [--ratio .12] [--min-tris 800]');
  process.exit(2);
}
const CELL = flag('cell') ?? 300;
const RATIO = flag('ratio') ?? .12;
const MIN_TRIS = flag('min-tris') ?? 800;
const SOFTEN = flag('soften') ?? .45;
const EMPTY_PROXY = args.includes('--empty-proxy');

const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
const log = (...rest) => console.log(`[${id}] ${stamp()}`, ...rest);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'draco3d.decoder': await draco3d.createDecoderModule(),
});
const encoderModule = await draco3d.createEncoderModule();
await MeshoptSimplifier.ready;

log(`读取 ${basename(input)} …`);
const doc = await io.read(input);
const root = doc.getRoot();
log('结构：', root.listNodes().length, 'node /', root.listMeshes().length, 'mesh /',
  root.listMeshes().reduce((n, mesh) => n + mesh.listPrimitives().length, 0), 'primitive /',
  root.listMaterials().length, 'material');

// ——— 1. 拆掉共享 mesh ————————————————————————————————
// 两个节点指着同一份几何时，简化会互相牵动，流式化也会出现「一个节点被替换、另一个没换」。
// 先把共享的那份克隆成独立副本，后面按节点独立处理。
const users = new Map();
for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (mesh) users.set(mesh, [...(users.get(mesh) || []), node]);
}
let cloned = 0;
for (const [mesh, nodes] of users) {
  for (const node of nodes.slice(1)) {
    node.setMesh(mesh.clone());
    cloned++;
  }
}
if (cloned) log(`拆开共享 mesh ${cloned} 处`);

// ——— 2. 逐图元分类 ————————————————————————————————
const boundsOf = accessor => {
  const array = accessor.getArray();
  const size = accessor.getElementSize();
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < array.length; i += size) {
    for (let k = 0; k < 3; k++) {
      const v = array[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
};

let streamNodes = 0, streamParts = 0, keptParts = 0, skippedAttr = 0;
const soften = [];
const zones = new Map();
const pieces = [];

for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const name = node.getName() || mesh.getName() || '';
  const primitives = mesh.listPrimitives();
  if (primitives.length > 16) continue;   // 位掩码上限 16，这种超碎节点整体留在主包

  let mask = 0;
  const selected = [];
  primitives.forEach((primitive, index) => {
    const position = primitive.getAttribute('POSITION');
    const indices = primitive.getIndices();
    if (!position || !indices) return;
    const triangles = Math.floor(indices.getCount() / 3);
    const materialNames = [primitive.getMaterial()?.getName() || ''];
    // 顶点色 / 额外 UV：《建筑流解码器只认 position·normal·uv·uv1·color 且一律按
    // Float32 解，超出这套语义的图元留在主包，别冒险。
    const semantics = primitive.listSemantics();
    const exotic = semantics.some(semantic => !ATTRIBUTES.includes(semantic))
      || (primitive.getAttribute('COLOR_0')?.getComponentType() !== undefined
        && primitive.getAttribute('COLOR_0').getComponentType() !== Accessor.ComponentType.FLOAT);
    if (exotic) { skippedAttr++; return; }
    if (!isStreamableBuilding(name, materialNames, triangles, { minTriangles: MIN_TRIS })) {
      keptParts++;
      const ratio = softenRatio(name, materialNames, triangles, SOFTEN);
      if (ratio < 1) soften.push({ primitive, ratio, triangles });
      return;
    }
    mask |= 1 << index;
    selected.push({ primitive, index, triangles, bounds: boundsOf(position) });
  });
  if (!mask) continue;

  const streamNode = streamNodes++;
  node.setExtras({
    ...(node.getExtras() || {}),
    streamNode,
    streamParts: mask,
    ...(EMPTY_PROXY ? { streamEmpty: mask } : {}),
  });
  for (const item of selected) {
    const key = `${Math.floor((item.bounds.min[0] + item.bounds.max[0]) / 2 / CELL)},${Math.floor((item.bounds.min[2] + item.bounds.max[2]) / 2 / CELL)}`;
    if (!zones.has(key)) zones.set(key, { cell: key, items: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
    const zone = zones.get(key);
    zone.items.push({ id: streamNode * 16 + item.index, item });
    for (let k = 0; k < 3; k++) {
      zone.min[k] = Math.min(zone.min[k], item.bounds.min[k]);
      zone.max[k] = Math.max(zone.max[k], item.bounds.max[k]);
    }
    streamParts++;
  }
}

log(`可流式化 ${streamNodes} 个节点 / ${streamParts} 个图元 → ${zones.size} 个区块；`
  + `留在主包 ${keptParts} 个图元（另有 ${skippedAttr} 个因属性不支持跳过）`);

// ——— 3. 抓完整几何，再把主包里的同一批图元换成简化替身 ——————————
const snapshot = (primitive) => {
  const data = {};
  for (const semantic of ATTRIBUTES) {
    const accessor = primitive.getAttribute(semantic);
    if (!accessor) continue;
    data[semantic] = {
      array: new Float32Array(accessor.getArray()),
      elementSize: accessor.getElementSize(),
    };
  }
  const indices = primitive.getIndices();
  data.indices = Uint32Array.from(indices.getArray());
  return data;
};

// 这套模型的几何是「三角形汤」：每个三角形三个顶点各存一份，位置完全相同的顶点
// 也不共享。meshoptimizer 靠 collapse 共享边来简化，碰到这种网格一步都走不动
// （实测 13.9 万三角的围墙只少 14 个三角）。所以先按位置把顶点焊起来再简化。
// 焊接会丢掉硬边的法线/UV 差异 —— 没关系，这一份只是远景替身，走近就换成明细了。
function weldPrimitive(primitive, quantum = 1e-3) {
  const position = primitive.getAttribute('POSITION');
  const array = position.getArray();
  const count = position.getCount();
  const lookup = new Map();
  const map = new Int32Array(count);
  let next = 0;
  for (let v = 0; v < count; v++) {
    const i = v * 3;
    const key = `${Math.round(array[i] / quantum)},${Math.round(array[i + 1] / quantum)},${Math.round(array[i + 2] / quantum)}`;
    let target = lookup.get(key);
    if (target === undefined) {
      target = next++;
      lookup.set(key, target);
    }
    map[v] = target;
  }
  if (next >= count) return false;
  for (const semantic of primitive.listSemantics()) {
    const accessor = primitive.getAttribute(semantic);
    const source = accessor.getArray();
    const size = accessor.getElementSize();
    const out = new source.constructor(next * size);
    const seen = new Uint8Array(next);
    for (let v = 0; v < count; v++) {
      const to = map[v];
      if (seen[to]) continue;
      seen[to] = 1;
      for (let k = 0; k < size; k++) out[to * size + k] = source[v * size + k];
    }
    accessor.setArray(out);
  }
  const source = primitive.getIndices().getArray();
  const rebuilt = new Uint32Array(source.length);
  let writable = 0;
  for (let i = 0; i < source.length; i += 3) {
    const a = map[source[i]], b = map[source[i + 1]], c = map[source[i + 2]];
    if (a === b || b === c || a === c) continue;   // 焊完塌成一条线的三角形直接丢
    rebuilt[writable++] = a;
    rebuilt[writable++] = b;
    rebuilt[writable++] = c;
  }
  if (writable < 3) return false;
  primitive.getIndices().setArray(rebuilt.slice(0, writable));
  return true;
}

function simplifyPrimitive(primitive, ratio = RATIO, weld = false) {
  if (weld) weldPrimitive(primitive);
  const indices = primitive.getIndices();
  const position = primitive.getAttribute('POSITION');
  const source = indices.getArray();
  const indexArray = source instanceof Uint32Array ? source : Uint32Array.from(source);
  if (indexArray.length < 12) return null;
  const targetIndexCount = Math.max(3, Math.floor((indexArray.length * ratio) / 3) * 3);
  if (targetIndexCount >= indexArray.length) return null;
  let simplified;
  try {
    // 第三个参数是「顶点位置的分量数」（3），不是字节 stride ——
    // glTF-Transform 内部也是这么传的，传 12 会在 wasm 堆上越界。
    // 严格限制几何误差 0.0025 + LockBorder，防止窗户立面/金属窗框在远景替身里跨窗塌陷成错乱大三角（远近跳变）
    [simplified] = MeshoptSimplifier.simplify(
      indexArray, new Float32Array(position.getArray()), 3, targetIndexCount, .0025, ['LockBorder'],
    );
  } catch {
    return null;
  }
  if (!simplified?.length || simplified.length >= indexArray.length) return null;

  const vertexCount = position.getCount();
  const map = new Int32Array(vertexCount).fill(-1);
  let next = 0;
  for (let i = 0; i < simplified.length; i++) if (map[simplified[i]] < 0) map[simplified[i]] = next++;
  if (next >= vertexCount) return null;

  const remapped = new Uint32Array(simplified.length);
  for (let i = 0; i < simplified.length; i++) remapped[i] = map[simplified[i]];
  for (const semantic of primitive.listSemantics()) {
    const accessor = primitive.getAttribute(semantic);
    const array = accessor.getArray();
    const size = accessor.getElementSize();
    const out = new array.constructor(next * size);
    for (let v = 0; v < vertexCount; v++) {
      const to = map[v];
      if (to < 0) continue;
      for (let k = 0; k < size; k++) out[to * size + k] = array[v * size + k];
    }
    accessor.setArray(out);
  }
  indices.setArray(remapped);
  return remapped.length / 3;
}

// 两遍走：先给所有要切的图元拍完整几何快照，再统一简化主包里的那份。
// 放在一个循环里做过一次，结果简化把相邻图元共享的 accessor 改了，
// 后拍的快照就拿到了已经缩水的索引（明细比替身还少，自然编不出来）。
for (const zone of zones.values()) {
  for (const entry of zone.items) {
    entry.detail = snapshot(entry.item.primitive);
    entry.trianglesBefore = entry.item.triangles;
    if (entry.detail.indices.length !== entry.trianglesBefore * 3) {
      throw new Error(`图元 ${entry.id} 快照不完整：索引 ${entry.detail.indices.length} / 预期 ${entry.trianglesBefore * 3}`);
    }
  }
}
// dedup can share a sequential index accessor between unrelated meshes.
// Detach before *any* simplification, including a zero-area proxy.
function detachShared(primitive) {
  const shared = accessor => accessor.listParents().some(p=>p!==root && p!==primitive);
  const index=primitive.getIndices();
  if (index && shared(index)) primitive.setIndices(index.clone());
  for (const semantic of primitive.listSemantics()) {
    const attr=primitive.getAttribute(semantic);
    if (shared(attr)) primitive.setAttribute(semantic,attr.clone());
  }
}
const retained = new Map();
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives())
  if (p.getIndices()) retained.set(p,p.getIndices().getCount());
function emptyPrimitive(primitive, bounds) {
  const cx = (bounds.min[0] + bounds.max[0]) * .5;
  const cy = (bounds.min[1] + bounds.max[1]) * .5;
  const cz = (bounds.min[2] + bounds.max[2]) * .5;
  for (const semantic of primitive.listSemantics()) {
    const accessor = primitive.getAttribute(semantic);
    const size = accessor.getElementSize();
    const out = new Float32Array(3 * size);
    if (semantic === 'POSITION') {
      for (let v = 0; v < 3; v++) { out[v * 3] = cx; out[v * 3 + 1] = cy; out[v * 3 + 2] = cz; }
    } else if (semantic === 'NORMAL') {
      for (let v = 0; v < 3; v++) { out[v * 3 + 1] = 1; }
    }
    accessor.setArray(out);
  }
  primitive.getIndices().setArray(new Uint16Array([0, 1, 2]));
  return 0;
}

for (const zone of zones.values()) {
  for (const entry of zone.items) {
    retained.delete(entry.item.primitive);
    detachShared(entry.item.primitive);
    entry.trianglesAfter = EMPTY_PROXY
      ? emptyPrimitive(entry.item.primitive, entry.item.bounds)
      : (simplifyPrimitive(entry.item.primitive, RATIO, true) ?? entry.trianglesBefore);
    pieces.push(entry);
  }
}
let softenBefore = 0, softenAfter = 0;
for (const entry of soften) {
  retained.delete(entry.primitive);
  detachShared(entry.primitive);
  softenBefore += entry.triangles;
  softenAfter += simplifyPrimitive(entry.primitive, entry.ratio) ?? entry.triangles;
}

const before = pieces.reduce((n, p) => n + p.trianglesBefore, 0);
const after = pieces.reduce((n, p) => n + p.trianglesAfter, 0);
log(`替身简化：${(before / 1e6).toFixed(2)}M → ${(after / 1e6).toFixed(2)}M 三角（${(after / before * 100).toFixed(0)}%）`);
log(`地形轻简化：${(softenBefore / 1e6).toFixed(2)}M → ${(softenAfter / 1e6).toFixed(2)}M 三角（${soften.length} 个图元）`);

// ——— 4. 编码建筑区块 bin ————————————————————————————
function encodePiece(entry) {
  const { detail } = entry;
  const builder = new encoderModule.MeshBuilder();
  const mesh = new encoderModule.Mesh();
  const encoder = new encoderModule.ExpertEncoder(mesh);
  const ids = [255, 255, 255, 255, 255];
  const count = detail.POSITION.array.length / detail.POSITION.elementSize;
  const push = (slot, enumId, attribute) => {
    if (!attribute) return;
    const {array, elementSize} = attribute;
    if (array.length !== count * elementSize) throw new Error(`${ATTRIBUTES[slot]} 顶点数与 POSITION 不一致`);
    const id = builder.AddFloatAttribute(mesh, enumId, count, elementSize, array);
    if (id < 0) throw new Error(`编码属性失败：${ATTRIBUTES[slot]}`);
    ids[slot] = id;
    const bits = slot === 0 ? 14 : slot === 1 ? 10 : 12;
    encoder.SetAttributeQuantization(id, bits);
  };
  push(0, encoderModule.POSITION, detail.POSITION);
  push(1, encoderModule.NORMAL, detail.NORMAL);
  push(2, encoderModule.TEX_COORD, detail.TEXCOORD_0);
  push(3, encoderModule.TEX_COORD, detail.TEXCOORD_1);
  push(4, encoderModule.COLOR, detail.COLOR_0);
  if (ids[0] === 255) throw new Error('缺少 POSITION');
  builder.AddFacesToMesh(mesh, detail.indices.length / 3, detail.indices);
  encoder.SetSpeedOptions(5, 5);
  encoder.SetTrackEncodedProperties(true);
  encoder.SetEncodingMethod(encoderModule.MESH_EDGEBREAKER_ENCODING);
  const buffer = new encoderModule.DracoInt8Array();
  let length = 0, data;
  try {
    length = encoder.EncodeToDracoBuffer(true, buffer);
    if (length <= 0) {
      const info = {
        id: entry.id,
        count,
        indices: detail.indices.length,
        faces: detail.indices.length / 3,
        attrs: Object.entries(detail).filter(([k]) => k !== 'indices').map(([k, v]) => `${k}:${v.array.length}/${v.elementSize}`),
        ids,
      };
      throw new Error(`Draco 编码失败：${JSON.stringify(info)}`);
    }
    data = Buffer.alloc(length);
    for (let i = 0; i < length; i++) data[i] = buffer.GetValue(i);
  } finally {
    // wasm 对象不会自己回收：不销毁的话编码到第 60 多段就把堆吃光，
    // 之后每次都静默返回 0（表现为「Draco 编码失败」）。
    encoderModule.destroy(buffer);
    encoderModule.destroy(mesh);
    encoderModule.destroy(builder);
    encoderModule.destroy(encoder);
  }
  const head = Buffer.alloc(16);
  head.writeUInt32LE(entry.id, 0);
  head.writeUInt32LE(length, 4);
  for (let i = 0; i < 5; i++) head[8 + i] = ids[i];
  return Buffer.concat([head, data]);
}

mkdirSync(outDir, { recursive: true });
const zoneAssets = [];
let binBytes = 0, pieceCount = 0;
for (const zone of zones.values()) {
  const chunks = [MAGIC];
  for (const entry of zone.items) {
    chunks.push(encodePiece(entry));
    pieceCount++;
  }
  const bin = Buffer.concat(chunks);
  const revision = createHash('sha256').update(bin).digest('hex').slice(0, 16);
  const file = `building-${revision}.bin`;
  writeFileSync(join(outDir, file), bin);
  binBytes += bin.length;
  zoneAssets.push({
    file,
    revision,
    bytes: bin.length,
    cell: zone.cell,
    bounds: [...zone.min.map(v => +v.toFixed(3)), ...zone.max.map(v => +v.toFixed(3))],
  });
}
log(`写出 ${zoneAssets.length} 个区块（${pieceCount} 段，${(binBytes / 1e6).toFixed(2)}MB）`);

// 区块由近到远不一定均匀，体积告警一下更省事。
const biggest = [...zoneAssets].sort((a, b) => b.bytes - a.bytes)[0];
log(`最大区块 ${biggest.file} ${(biggest.bytes / 1024).toFixed(0)}KB`);

// ——— 5. 主包：贴图 WebP + 几何 Draco ————————————————
await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024] }));
for (const [p,count] of retained) {
  if (p.getIndices().getCount() !== count) throw Error('主包几何被流式拆分意外修改：'+p.getMaterial()?.getName());
}
await doc.transform(draco({ quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 12 }));
const glb = Buffer.from(await io.writeBinary(doc));
const revision = createHash('sha256').update(glb).digest('hex').slice(0, 16);
const modelFile = `campus-${revision}.glb`;
writeFileSync(join(outDir, modelFile), glb);
const gzip = gzipSync(glb, { level: 9 });
const gzipRevision = createHash('sha256').update(gzip).digest('hex').slice(0, 16);
const gzipFile = `campus-${gzipRevision}.glb.gz`;
writeFileSync(join(outDir, gzipFile), gzip);
log(`主包 ${modelFile} ${(glb.length / 1e6).toFixed(2)}MB / gzip ${(gzip.length / 1e6).toFixed(2)}MB`);

const manifest = {
  version: 2,
  style: 'authored-materials',
  model: {
    file: modelFile,
    bytes: glb.length,
    revision,
    gzip: { file: gzipFile, bytes: gzip.length, revision: gzipRevision },
  },
  terrain: [],
  deferred: [],
  turf: null,
  road: null,
  buildingZones: zoneAssets,
  ...(refBounds && refBounds.length === 6 && refBounds.every(Number.isFinite) ? { referenceBounds: refBounds } : {}),
};
const manifestFile = `manifest-campus-stream-${id}.json`;
writeFileSync(join(outDir, manifestFile), `${JSON.stringify(manifest, null, 2)}\n`);

// ——— 6. 自检：清单里的每条约束先在本地过一遍 ————————————
const problems = [];
if (!/^[a-f0-9]{16}$/.test(revision) || manifest.model.file !== `campus-${revision}.glb`) problems.push('主包 revision 格式');
if (!/^[a-f0-9]{16}$/.test(gzipRevision) || manifest.model.gzip.file !== `campus-${gzipRevision}.glb.gz`) problems.push('gzip revision 格式');
for (const zone of zoneAssets) {
  if (zone.file !== `building-${zone.revision}.bin`) problems.push(`${zone.file} 命名`);
  if (!(zone.bounds.length === 6 && zone.bounds.slice(0, 3).every((low, index) => low <= zone.bounds[index + 3]))) problems.push(`${zone.file} bounds`);
  const saved = readFileSync(join(outDir, zone.file));
  if (saved.length !== zone.bytes) problems.push(`${zone.file} 字节数`);
  if (saved.subarray(0, 4).toString('ascii') !== 'CZD1') problems.push(`${zone.file} 头`);
}

console.log(JSON.stringify({
  id,
  label,
  manifest: manifestFile,
  model: { file: modelFile, bytes: glb.length, gzipBytes: gzip.length },
  zones: zoneAssets.length,
  binBytes,
  pieces: pieceCount,
  proxyTriangles: after,
  softenTriangles: { before: softenBefore, after: softenAfter },
  detailTriangles: before,
  problems,
}, null, 2));
if (problems.length) process.exitCode = 1;
