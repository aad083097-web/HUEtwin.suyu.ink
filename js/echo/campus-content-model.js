import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LENSES } from './campus-lamp-lenses.js?v=20261217-jlu16';

const assets = new Map();

function layoutKey(geometry) {
  return Object.keys(geometry.attributes).sort().map(key => {
    const a = geometry.attributes[key];
    return `${key}:${a.array.constructor.name}:${a.itemSize}:${a.normalized}`;
  }).join(',') + `|idx:${geometry.index ? geometry.index.array.constructor.name : 'none'}`;
}

// 每个模型只加载、合并一次：非灯罩网格按材质合并成共享几何（同模型多次投放可整体实例化），
// 灯罩（night lens）保留原名与独立材质克隆，夜间逐盏点亮。
function buildTemplate(source, modelKey) {
  source.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(source);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  if (!Number.isFinite(size.length()) || size.length() === 0) throw Error('模型没有可显示的几何');
  source.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
  const root = new THREE.Group();
  root.add(source);
  root.updateMatrixWorld(true);
  const template = new THREE.Group();
  const lensNames = new Set(LENSES[modelKey] || []);
  const buckets = new Map();
  const keepMeshes = [];
  const meshes = [];
  source.traverse(o => { if (o.isMesh) meshes.push(o); });
  for (const mesh of meshes) {
    const name = mesh.userData?.name || mesh.name || '';
    const matrix = mesh.matrixWorld.clone();
    const material = mesh.material;
    const simple = !mesh.isSkinnedMesh && !Array.isArray(material) && material &&
      !material.transparent && !Object.keys(mesh.geometry.morphAttributes || {}).length &&
      mesh.geometry.attributes?.position;
    if (!simple || lensNames.has(name)) {
      const copy = mesh.clone(false);
      matrix.decompose(copy.position, copy.quaternion, copy.scale);
      copy.matrixAutoUpdate = true;
      template.add(copy);
      continue;
    }
    const geometry = mesh.geometry.clone().applyMatrix4(matrix);
    const key = [material.uuid, layoutKey(geometry), mesh.castShadow ? 1 : 0, mesh.receiveShadow ? 1 : 0,
      mesh.renderOrder, mesh.layers.mask].join('|');
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, bucket = {
      material, castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow,
      renderOrder: mesh.renderOrder, layers: mesh.layers.mask, geometries: [], meshes: [],
    });
    bucket.geometries.push(geometry);
    bucket.meshes.push(mesh);
  }
  for (const bucket of buckets.values()) {
    const geometry = bucket.geometries.length > 1
      ? mergeGeometries(bucket.geometries, false)
      : bucket.geometries[0];
    if (!geometry) {
      // 合并失败则保留原分层，至少共享几何与材质
      for (const mesh of bucket.meshes) {
        const copy = mesh.clone(false);
        mesh.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
        copy.matrixAutoUpdate = true;
        template.add(copy);
      }
      for (const g of bucket.geometries) g.dispose();
      continue;
    }
    for (const g of bucket.geometries) if (g !== geometry) g.dispose();
    geometry.computeBoundingSphere();
    const merged = new THREE.Mesh(geometry, bucket.material);
    merged.castShadow = bucket.castShadow;
    merged.receiveShadow = bucket.receiveShadow;
    merged.renderOrder = bucket.renderOrder;
    merged.layers.mask = bucket.layers;
    template.add(merged);
  }
  template.updateMatrixWorld(true);
  return { template, size };
}

export async function makeContentModel(type) {
  const key = type.model;
  if (!assets.has(key)) {
    assets.set(key, (async () => {
      const url = new URL('echo-api/content/models/' + key, location.href);
      const gltf = await new GLTFLoader().loadAsync(url.href);
      const built = buildTemplate(gltf.scene, key);
      return { ...built, animations: gltf.animations };
    })().catch(error => {
      assets.delete(key);
      throw error;
    }));
  }
  const built = await assets.get(key);
  const root = built.template.clone(true);
  root.scale.setScalar(type.size / (type.kind === 'tree' || type.kind === 'lamp' ? built.size.y || built.size.length() : Math.max(built.size.x, built.size.y, built.size.z)));
  return { root, animations: built.animations };
}
