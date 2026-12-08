import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';

const require = createRequire(import.meta.url);
const get = path => readFileSync(new URL(path, import.meta.url));
const asset = name => get('../models/campus-blocks/' + name);
const CAP = 'lake_crescent_island__湖心岛植被';
const BANK = 'lake_crescent_island__湖心岛自然土岸';
const WATER = 'lake__校园湖水';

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

test('brick-sidewalk campus reuses the original island cap in the lake opening', async () => {
  const manifest = JSON.parse(asset('manifest-093c5490f996e16b-brick-sidewalks.json'));
  const lake = manifest.terrain.find(block => block.id === 16);
  assert.ok(lake.nodes.includes(CAP), 'the selected terrain nodes must fill the island top');
  assert.ok(lake.nodes.includes(BANK));
  const factory = require('../libs/draco/draco_wasm_wrapper.js');
  const draco = await factory({ wasmBinary: get('../libs/draco/draco_decoder.wasm') });
  const original = asset(lake.file);
  const cap = nodeTriangles(draco, original, CAP);
  const bank = nodeTriangles(draco, original, BANK);
  const water = nodeTriangles(draco, original, WATER);
  assert.ok(covers(cap, 92, -155));
  assert.ok(!covers(water, 92, -155), 'water and ice must leave the island open');
  assert.ok(!covers(cap, 84, -155));
  assert.ok(covers(water, 84, -155), 'the adjacent lake remains intact');
  const top = cap.flat();
  assert.ok(top.every(([, y]) => y >= water[0][0][1] - .001));
  const rim = bank.flat().filter(([, y]) => Math.abs(y - top[0][1]) < .001);
  assert.ok(rim.length > 0 && rim.every(([x, y, z]) => top.some(([a, b, c]) =>
    Math.hypot(x - a, y - b, z - c) < .002)), 'the restored cap joins the original bank rim');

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
    for (const [name, triangles] of [[CAP, cap], [BANK, bank], [WATER, water]]) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(triangles.flat(2), 3));
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
      mesh.name = name;
      model.add(mesh);
    }
    model.updateMatrixWorld(true);
    const physics = await createCampusPhysics({ model, scale: 1, pick: { meshes: [] } });
    assert.ok(Math.abs(physics.support(92, -155, 2) - top[0][1]) < .002, 'players can stand on the cap');
    assert.equal(physics.lakeWater(92, -155, 2, 10), undefined);
    assert.ok(Number.isFinite(physics.lakeWater(84, -155, 2, 10)));
  } finally {
    hooks.deregister();
  }
});
