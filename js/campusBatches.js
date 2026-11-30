import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 只合批静态、不透明、材质相同且位置接近的网格。原几何继续供拾取和碰撞查询使用。
export function createCampusBatches(model) {
  const batches = new THREE.Group();
  batches.name = 'campus-batches';
  const buckets = new Map();
  const inverse = model.matrixWorld.clone().invert();
  const relative = new THREE.Matrix4();
  const center = new THREE.Vector3(), extent = new THREE.Vector3();
  const CELL = 180;
  model.traverse(mesh => {
    if (!mesh.isMesh || !mesh.visible || mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.morphTargetInfluences) return;
    const { material, geometry } = mesh;
    if (Array.isArray(material) || material.transparent || material.transmission > 0 ||
        !geometry.index || geometry.attributes.position.count > 18000 || Object.keys(geometry.morphAttributes).length) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    geometry.boundingBox.getSize(extent);
    if (Math.max(extent.x, extent.y, extent.z) > CELL) return;
    relative.multiplyMatrices(inverse, mesh.matrixWorld);
    geometry.boundingBox.getCenter(center).applyMatrix4(relative);
    const layout = Object.keys(geometry.attributes).sort().map(key => {
      const a = geometry.attributes[key];
      return `${key}:${a.array.constructor.name}:${a.itemSize}:${a.normalized}`;
    }).join(',');
    const key = `${material.id}|${mesh.castShadow}|${mesh.receiveShadow}|${mesh.renderOrder}|${mesh.layers.mask}|${Math.floor(center.x / CELL)},${Math.floor(center.z / CELL)}|${layout}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(mesh);
  });
  let sourceMeshes = 0;
  for (const meshes of buckets.values()) {
    if (meshes.length < 2) continue;
    const transformed = meshes.map(mesh => mesh.geometry.clone().applyMatrix4(
      relative.multiplyMatrices(inverse, mesh.matrixWorld)));
    const geometry = mergeGeometries(transformed);
    for (const copy of transformed) copy.dispose();
    if (!geometry) continue;
    geometry.computeBoundingSphere();
    const sample = meshes[0];
    const batch = new THREE.Mesh(geometry, sample.material);
    batch.castShadow = sample.castShadow;
    batch.receiveShadow = sample.receiveShadow;
    batch.renderOrder = sample.renderOrder;
    batch.layers.mask = sample.layers.mask;
    batches.add(batch);
    for (const mesh of meshes) mesh.visible = false;
    sourceMeshes += meshes.length;
  }
  return { group: batches, stats: { sourceMeshes, batches: batches.children.length } };
}
