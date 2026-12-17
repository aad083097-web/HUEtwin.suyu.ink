import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';

const require = createRequire(import.meta.url);
const get = path => readFileSync(new URL(path, import.meta.url));
const asset = name => get('../models/campus-blocks/' + name);
const CAP = 'lake_crescent_island__湖心岛植被';
const BASE = '校园地表 · 连续底面';
const WATER = 'QGIS 水面 · 精工湖';   // 整校模型里的湖面名（旧分块里叫 lake__校园湖水）

function nodeTriangles(draco, file, name) {
  const jsonSize = file.readUInt32LE(12);
  const gltf = JSON.parse(file.subarray(20, 20 + jsonSize));
  const node = gltf.nodes.find(n => n.name === name);
  assert.ok(node, name);
  return gltf.meshes[node.mesh].primitives.flatMap(primitive => {
    const compressed = primitive.extensions.KHR_draco_mesh_compression;
    const { byteOffset = 0, byteLength } = gltf.bufferViews[compressed.bufferView];
    const start = file.byteOffset + 28 + jsonSize + byteOffset;
    const buffer = new draco.DecoderBuffer(), decoder = new draco.Decoder(), mesh = new draco.Mesh();
    const xyz = new draco.DracoFloat32Array(), vertices = new draco.DracoInt32Array();
    try {
      buffer.Init(new Int8Array(file.buffer, start, byteLength), byteLength);
      assert.ok(decoder.DecodeBufferToMesh(buffer, mesh).ok(), name);
      const attribute = decoder.GetAttributeByUniqueId(mesh, compressed.attributes.POSITION);
      decoder.GetAttributeFloatForAllPoints(mesh, attribute, xyz);
      return Array.from({ length: mesh.num_faces() }, (_, i) => {
        decoder.GetFaceFromMesh(mesh, i, vertices);
        return [0, 1, 2].map(j => {
          const offset = vertices.GetValue(j) * 3;
          return [xyz.GetValue(offset), xyz.GetValue(offset + 1), xyz.GetValue(offset + 2)];
        });
      });
    } finally {
      for (const object of [vertices, xyz, mesh, decoder, buffer]) draco.destroy(object);
    }
  });
}

const covers = (triangles, x, z) => triangles.some(points => {
  const signs = points.map(([ax, , az], i) => {
    const [bx, , bz] = points[(i + 1) % 3];
    return (bx - ax) * (z - az) - (bz - az) * (x - ax);
  });
  return signs.every(s => s >= 0) || signs.every(s => s <= 0);
});

// 2026-12-10 起模型换成 Codex 导出的整校单文件（manifest 里 terrain 为空），
// 湖心岛盖板不再由 block-16 补，改为校验主模型自带的那一份。
test('campus model keeps the island cap above the lake water', async () => {
  const manifest = JSON.parse(asset('manifest-campus-stream-original.json'));
  const factory = require('../libs/draco/draco_wasm_wrapper.js');
  const draco = await factory({ wasmBinary: get('../libs/draco/draco_decoder.wasm') });
  const original = asset(manifest.model.file);
  const cap = nodeTriangles(draco, original, CAP);
  const base = nodeTriangles(draco, original, BASE);
  const water = nodeTriangles(draco, original, WATER);
  assert.ok(covers(cap, 110, -175), 'the island top must be covered by the cap');
  assert.ok(!covers(water, 110, -175), 'water and ice must leave the island open');
  assert.ok(!covers(cap, 84, -155));
  assert.ok(covers(water, 84, -155), 'the adjacent lake remains intact');
  const top = cap.flat();
  assert.ok(top.every(([, y]) => y >= water[0][0][1] - .001), 'the island top must stay above the lake surface');
  // 旧的 block-16 补丁是"补在旧主模型上的盖板"，它和土岸共用同高的边缘顶点，所以能校验亚毫米级缝合。
  // 整校模型的岛顶与土岸是同一份原始建模，两者本来就不共用顶点，不做缝合断言 —— 只保证岛顶高于水面、且不缺失。

  const three = new URL('../libs/three/build/three.module.js', import.meta.url).href;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      return nextResolve(specifier === 'three' ? three : specifier, context);
    },
  });
  try {
    const THREE = await import(three);
    const { createCampusPhysics } = await import('../js/campusPhysics.js');
    const model = new THREE.Group();
    for (const [name, triangles] of [[CAP, cap], [BASE, base], [WATER, water]]) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(triangles.flat(2), 3));
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
      mesh.name = name;
      model.add(mesh);
    }
    const { shapeCampusLake } = await import('../js/pureNatureSurfaces.js');
    shapeCampusLake(model);
    model.updateMatrixWorld(true);
    const physics = await createCampusPhysics({ model, scale: 1, pick: { meshes: [] } });
    const islandTop = new THREE.Box3().setFromObject(model.getObjectByName(CAP)).max.y;
    assert.ok(Math.abs(physics.support(110, -175, 2) - islandTop) < .002, 'players can stand on the cap');
    assert.equal(physics.lakeWater(110, -175, 2, 10), undefined);
    const surface = physics.lakeWater(84, -155, 2, 10);
    assert.ok(Number.isFinite(surface));
    assert.ok(islandTop > surface);
    const { SWIM_START_DEPTH } = await import('../js/swim-tuning.mjs');
    const bottom = physics.support(84, -155, 2, 10, surface);
    assert.ok(bottom === undefined || surface - bottom >= SWIM_START_DEPTH);
  } finally {
    hooks.deregister();
  }
});
