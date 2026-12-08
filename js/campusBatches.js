import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Keep original geometry available to picking and collision queries.
export function createCampusBatches(model, {mobile = false} = {}) {
  const group = new THREE.Group();
  group.name = 'campus-batches';
  const stats = {sourceMeshes: 0, batches: 0, bytes: 0};
  const buckets = new Map();
  const inverse = model.matrixWorld.clone().invert();
  const relative = new THREE.Matrix4();
  const center = new THREE.Vector3(), extent = new THREE.Vector3();
  const cellSize = mobile ? 120 : 180;
  const vertexBudget = mobile ? 24000 : 48000;
  const byteBudget = (mobile ? 6 : 24) * 1024 * 1024;
  model.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.morphTargetInfluences || mesh.children.length) return;
    const {material, geometry} = mesh;
    const vertices = geometry.attributes.position.count;
    if (Array.isArray(material) || material.transparent || !material.depthWrite || !material.depthTest || material.transmission > 0 ||
        mesh.customDepthMaterial || mesh.customDistanceMaterial || mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
        !geometry.index || vertices > 18000 || Object.keys(geometry.morphAttributes).length ||
        geometry.drawRange.start || geometry.drawRange.count < geometry.index.count ||
        Object.values(geometry.attributes).some(attribute => attribute.isInterleavedBufferAttribute)) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    geometry.boundingBox.getSize(extent);
    if (Math.max(extent.x, extent.y, extent.z) > cellSize) return;
    relative.multiplyMatrices(inverse, mesh.matrixWorld);
    if (relative.determinant() <= 0) return;
    geometry.boundingBox.getCenter(center).applyMatrix4(relative);
    const layout = Object.keys(geometry.attributes).sort().map(key => {
      const a = geometry.attributes[key];
      return `${key}:${a.array.constructor.name}:${a.itemSize}:${a.normalized}`;
    }).join(',');
    const key = `${material.id}|${mesh.castShadow}|${mesh.receiveShadow}|${mesh.renderOrder}|${mesh.layers.mask}|${Math.floor(center.x/cellSize)},${Math.floor(center.z/cellSize)}|${layout}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(mesh);
  });

  const jobs = [];
  for (const meshes of buckets.values()) {
    let chunk = [], vertices = 0;
    for (const mesh of meshes) {
      const count = mesh.geometry.attributes.position.count;
      if (vertices + count > vertexBudget) {
        if (chunk.length > 1) jobs.push(chunk);
        chunk = [];
        vertices = 0;
      }
      chunk.push(mesh);
      vertices += count;
    }
    if (chunk.length > 1) jobs.push(chunk);
  }

  function step() {
    const meshes = jobs.pop();
    if (!meshes) return false;
    const transformed = meshes.map(mesh => mesh.geometry.clone().applyMatrix4(
      relative.multiplyMatrices(inverse, mesh.matrixWorld)));
    const geometry = mergeGeometries(transformed);
    for (const copy of transformed) copy.dispose();
    if (geometry) {
      const bytes = geometry.index.array.byteLength + Object.values(geometry.attributes)
        .reduce((total, attribute) => total + attribute.array.byteLength, 0);
      if (stats.bytes + bytes > byteBudget) {
        geometry.dispose();
        return jobs.length > 0;
      }
      geometry.computeBoundingSphere();
      const sample = meshes[0];
      const batch = new THREE.Mesh(geometry, sample.material);
      batch.castShadow = sample.castShadow;
      batch.receiveShadow = sample.receiveShadow;
      batch.renderOrder = sample.renderOrder;
      batch.layers.mask = sample.layers.mask;
      group.add(batch);
      for (const mesh of meshes) mesh.visible = false;
      stats.sourceMeshes += meshes.length;
      stats.batches++;
      stats.bytes += bytes;
    }
    return jobs.length > 0;
  }
  return {group, stats, step};
}
