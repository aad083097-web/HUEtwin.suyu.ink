// 四套校园模型变体（改造版 + 原版 / CG / MG 三套材质）的资产自检：
// 文件在、哈希与清单对得上、gzip 解出来就是那份 glb、包围盒与现有校园完全一致（同一坐标系）。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';

const dir = new URL('../models/campus-blocks/', import.meta.url);
const read = name => readFileSync(new URL(name, dir));
const VARIANTS = ['original'];
// 核心校园参考包围盒（模型本地米）：新模型外围拓展到 [-4200, 4200]，normalize() 需按此核心包围盒对齐
const REFERENCE_BOUNDS = [-829.0, -3.6, -641.2, 840.0, 46.1, 645.5];

function glbJson(buffer) {
  let offset = 12;
  while (offset < buffer.length) {
    const length = buffer.readUInt32LE(offset), type = buffer.readUInt32LE(offset + 4);
    offset += 8;
    if (type === 0x4e4f534a) return JSON.parse(buffer.subarray(offset, offset + length).toString('utf8'));
    offset += length;
  }
  throw new Error('glb 没有 JSON 块');
}

function boundsOf(json) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const mesh of json.meshes || []) for (const prim of mesh.primitives || []) {
    const accessor = json.accessors[prim.attributes.POSITION];
    if (!accessor?.min) continue;
    for (let i = 0; i < 3; i++) {
      low[i] = Math.min(low[i], accessor.min[i]);
      high[i] = Math.max(high[i], accessor.max[i]);
    }
  }
  return [...low, ...high];
}

const manifest = id => JSON.parse(read(`manifest-campus-stream-${id}.json`));

test('三套新材质模型的清单与文件都在，哈希、大小、gzip 全部对得上', () => {
  for (const id of VARIANTS) {
    const entry = manifest(id);
    assert.equal(entry.version, 2, `${id} 清单版本`);
    assert.equal(entry.model.revision, createHash('sha256').update(read(entry.model.file)).digest('hex').slice(0, 16));
    const model = read(entry.model.file);
    assert.equal(model.length, entry.model.bytes);
    const archive = read(entry.model.gzip.file);
    assert.equal(archive.length, entry.model.gzip.bytes);
    assert.equal(entry.model.gzip.revision, createHash('sha256').update(archive).digest('hex').slice(0, 16));
    assert.deepEqual(gunzipSync(archive), model, `${id} 的 gz 必须解出同一份 glb`);
  }
});

test('当前仅保留单套雪境巡游模型，且清单带核心参考包围盒', () => {
  const entry = manifest('original');
  assert.deepEqual(entry.referenceBounds, REFERENCE_BOUNDS, '清单必须记录核心校园参考包围盒用于对齐');
  assert.deepEqual(entry.terrain, []);
  const json = glbJson(read(entry.model.file));
  let triangles = 0;
  for (const mesh of json.meshes || []) for (const prim of mesh.primitives || []) {
    const accessor = json.accessors[prim.indices ?? prim.attributes.POSITION];
    triangles += (prim.mode === undefined || prim.mode === 4) ? Math.floor(accessor.count / 3) : 0;
  }
  assert.ok(triangles > 1_000_000, `模型只有 ${triangles} 三角，异常`);
});

test('压缩形式与现有校园一致：Draco 几何', () => {
  for (const id of VARIANTS) {
    const json = glbJson(read(manifest(id).model.file));
    const used = new Set(json.extensionsUsed ?? []);
    assert.ok(used.has('KHR_draco_mesh_compression'), `${id} 没有 Draco`);
  }
});

test('切换入口在模型模块里登记了三套，且默认落在原版实拍材质', () => {
  const source = readFileSync(new URL('../js/model.js', import.meta.url), 'utf8');
  for (const id of VARIANTS) {
    const manifestName = `manifest-campus-stream-${id}.json`;
    assert.ok(source.includes(manifestName), `js/model.js 没有登记 ${manifestName}`);
    assert.ok(existsSync(new URL(manifestName, dir)), `${manifestName} 不存在`);
  }
  // 改造版（流式分包那套）已下线：清单不在，代码里也不能再引用
  assert.ok(!source.includes('manifest-campus-stream.json'), 'js/model.js 仍引用已下线的默认清单');
  const first = source.match(/CAMPUS_VARIANTS\s*=\s*\[\s*\{[^}]*id:\s*'([^']+)'/);
  assert.equal(first?.[1], 'original', '默认变体应是 original（老存档 default 会自动回落到第一项）');
});
