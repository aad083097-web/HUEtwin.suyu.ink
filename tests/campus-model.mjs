// 整校模型的测试装载器：把 draco 压缩的单文件 glb 解成 THREE 网格。
//
// 为什么要有这个：模型换成整校单文件（9MB / 1390 个网格 / 200 万三角）以后，
// 「人能不能站住、会不会掉洞」只能拿真几何 + 真物理来测 —— 光看名字的正则测不出
// 隐形悬空地板。这里解码 + 建物理大约 2 秒，单测完全跑得起。
//
// 用法：
//   const {model, pick, THREE} = await loadCampusModel();
//   const physics = await createCampusPhysics({model, scale: 1, pick: {meshes: pick}}, []);
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';

const ROOT = new URL('../', import.meta.url);
export const THREE_URL = new URL('libs/three/build/three.module.js', ROOT).href;
export const MANIFEST = 'models/campus-blocks/manifest-campus-stream-original.json';

const read = path => readFileSync(new URL(path, ROOT));

// 物理模块 import 'three'，Node 里没有 importmap，这里用 resolve hook 指到本地那份。
export function hookThree() {
  return registerHooks({
    resolve(specifier, context, nextResolve) {
      return nextResolve(specifier === 'three' ? THREE_URL : specifier, context);
    },
  });
}

export async function loadDraco() {
  const require = createRequire(import.meta.url);
  const factory = require('../libs/draco/draco_wasm_wrapper.js');
  return factory({ wasmBinary: read('libs/draco/draco_decoder.wasm') });
}

export function readGlb(manifestPath = MANIFEST) {
  const manifest = JSON.parse(read(manifestPath).toString('utf8'));
  const file = read('models/campus-blocks/' + manifest.model.file);
  const jsonSize = file.readUInt32LE(12);
  const gltf = JSON.parse(file.subarray(20, 20 + jsonSize).toString('utf8'));
  return { manifest, file, jsonSize, gltf };
}

// 解一个节点的所有三角（扁平成 xyz 序列），失败返回 null。
export function decodeNode(draco, file, jsonSize, gltf, name) {
  const node = typeof name === 'object' ? name : gltf.nodes.find(item => item.name === name);
  if (!node || node.mesh === undefined) return null;
  const positions = [];
  for (const primitive of gltf.meshes[node.mesh].primitives) {
    const compressed = primitive.extensions?.KHR_draco_mesh_compression;
    if (!compressed) continue;
    const { byteOffset = 0, byteLength } = gltf.bufferViews[compressed.bufferView];
    const start = file.byteOffset + 28 + jsonSize + byteOffset;
    const buffer = new draco.DecoderBuffer(), decoder = new draco.Decoder(), mesh = new draco.Mesh();
    const xyz = new draco.DracoFloat32Array(), index = new draco.DracoInt32Array();
    try {
      buffer.Init(new Int8Array(file.buffer, start, byteLength), byteLength);
      if (!decoder.DecodeBufferToMesh(buffer, mesh).ok()) continue;
      const attribute = decoder.GetAttributeByUniqueId(mesh, compressed.attributes.POSITION);
      decoder.GetAttributeFloatForAllPoints(mesh, attribute, xyz);
      for (let face = 0; face < mesh.num_faces(); face++) {
        decoder.GetFaceFromMesh(mesh, face, index);
        for (let corner = 0; corner < 3; corner++) {
          const offset = index.GetValue(corner) * 3;
          positions.push(xyz.GetValue(offset), xyz.GetValue(offset + 1), xyz.GetValue(offset + 2));
        }
      }
    } finally {
      for (const object of [index, xyz, mesh, decoder, buffer]) draco.destroy(object);
    }
  }
  return positions.length ? positions : null;
}

export async function loadCampusModel(manifestPath = MANIFEST) {
  const hooks = hookThree();
  const THREE = await import(THREE_URL);
  const draco = await loadDraco();
  const { file, jsonSize, gltf } = readGlb(manifestPath);
  const model = new THREE.Group();
  const pick = [];
  let built = 0;
  for (const node of gltf.nodes) {
    if (node.mesh === undefined) continue;
    const name = node.name || gltf.meshes[node.mesh].name || `mesh-${node.mesh}`;
    // 区块允许同名。用节点本身解码，避免重复第一块并漏掉后面的几何。
    const positions = decodeNode(draco, file, jsonSize, gltf, node);
    if (!positions) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const materials = gltf.meshes[node.mesh].primitives.map(p =>
      new THREE.MeshStandardMaterial({name:gltf.materials[p.material]?.name || name}));
    const mesh = new THREE.Mesh(geometry, materials.length === 1 ? materials[0] : materials);
    mesh.name = name;
    mesh.userData.name = name;
    if (node.translation) mesh.position.fromArray(node.translation);
    if (node.rotation) mesh.quaternion.fromArray(node.rotation);
    if (node.scale) mesh.scale.fromArray(node.scale);
    model.add(mesh);
    pick.push(mesh);
    built++;
  }
  model.updateMatrixWorld(true);
  if (!built) throw new Error('整校模型一个网格都没解出来');
  return {THREE, model, pick, built, gltf, deregister: () => hooks.deregister()};
}
