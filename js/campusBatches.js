import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { isFacadeDetail } from './sceneVisibility.js?v=20261216-midsummer6';

// Keep original geometry available to picking and collision queries.
export function createCampusBatches(model, {mobile = false, skipRoots = [], byteBudget = (mobile ? 8 : 17) * 1024 * 1024} = {}) {
  const group = new THREE.Group();
  group.name = 'campus-batches';
  const stats = {sourceMeshes: 0, batches: 0, bytes: 0};
  const buckets = new Map();
  model.updateWorldMatrix(true, true);
  const inverse = model.matrixWorld.clone().invert();
  const relative = new THREE.Matrix4(), bounds = new THREE.Box3();
  const center = new THREE.Vector3(), extent = new THREE.Vector3();
  const cellSize = mobile ? 320 : 480;
  const vertexBudget = mobile ? 45000 : 80000;
  if (byteBudget > 0) model.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.morphTargetInfluences || mesh.children.length) return;
    if (mesh.userData.skipBatch || mesh.userData.dynamicGeometry || Number.isFinite(mesh.userData.viewRange) || mesh.userData.minViewRange || isFacadeDetail(mesh)) return;
    for (let parent=mesh; parent!==model; parent=parent.parent) if (skipRoots.includes(parent)) return;
    const {material, geometry} = mesh;
    const vertices = geometry.attributes.position.count;
    if (Array.isArray(material) || material.transparent || !material.depthWrite || !material.depthTest || material.transmission > 0 ||
        mesh.customDepthMaterial || mesh.customDistanceMaterial || mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
        !geometry.index || vertices > 18000 || Object.keys(geometry.morphAttributes).length ||
        geometry.drawRange.start || geometry.drawRange.count < geometry.index.count ||
        Object.values(geometry.attributes).some(attribute => attribute.isInterleavedBufferAttribute)) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    relative.multiplyMatrices(inverse, mesh.matrixWorld);
    bounds.copy(geometry.boundingBox).applyMatrix4(relative).getSize(extent);
    if (Math.max(extent.x, extent.y, extent.z) > cellSize) return;
    if (relative.determinant() <= 0) return;
    geometry.boundingBox.getCenter(center).applyMatrix4(relative);
    const layout = Object.keys(geometry.attributes).sort().map(key => {
      const a = geometry.attributes[key];
      return `${key}:${a.array.constructor.name}:${a.itemSize}:${a.normalized}`;
    }).join(',');
    const key = `${material.id}|${mesh.castShadow}|${mesh.receiveShadow}|${mesh.renderOrder}|${mesh.layers.mask}|${Math.floor(center.x/cellSize)},${Math.floor(center.z/cellSize)}|${layout}|${Math.max(extent.x,extent.y,extent.z)<6}`;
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


// Keep the original continuous fence for collision and picking. Render just
// the visible stretches with a shared vertex buffer and per-cell index lists.
const FENCE_DETAIL = /围墙深色铁栅栏|体育中心外围[_ ·]*黑色铁艺栅栏/;

// 流式几何在解码阶段分段建索引，全部就绪后再切换显示。
export function* fenceSections(fence, source) {
  const name = fence.userData.name || fence.name;
  if (!FENCE_DETAIL.test(name) || !source.index || Array.isArray(fence.material)) return null;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const center = new THREE.Vector3(), world = new THREE.Vector3();
  const {index,attributes,drawRange}=source;
  if (drawRange.start || drawRange.count<index.count) return null;
  const cells=new Map(), positions=attributes.position;
  for (let i=0;i+2<index.count;i+=3) {
    if (i && i % 24576 === 0) yield;
    const ia=index.getX(i), ib=index.getX(i+1), ic=index.getX(i+2);
    a.fromBufferAttribute(positions,ia); b.fromBufferAttribute(positions,ib);
    c.fromBufferAttribute(positions,ic);
    center.copy(a).add(b).add(c).multiplyScalar(1/3);
    world.copy(center).applyMatrix4(fence.matrixWorld);
    const key=`${Math.floor(world.x/64)}:${Math.floor(world.z/64)}`;
    if (!cells.has(key)) cells.set(key,{indices:[],box:new THREE.Box3()});
    const {indices,box}=cells.get(key);
    indices.push(ia,ib,ic);
    box.expandByPoint(a).expandByPoint(b).expandByPoint(c);
  }
  if (!cells.size) return null;
  const group=new THREE.Group();
  group.name='铁栅栏分块';
  group.matrix.copy(fence.matrix);
  group.matrixAutoUpdate=false;
  for (const {indices,box} of cells.values()) {
    const geometry=new THREE.BufferGeometry();
    for (const [key,attribute] of Object.entries(attributes)) geometry.setAttribute(key,attribute);
    geometry.setIndex(new THREE.BufferAttribute(new index.array.constructor(indices),1));
    geometry.boundingBox=box;
    geometry.boundingSphere=box.getBoundingSphere(new THREE.Sphere());
    const mesh=new THREE.Mesh(geometry,fence.material);
    mesh.userData.skipBatch=true;
    mesh.castShadow=fence.castShadow;
    mesh.layers.mask=fence.layers.mask;
    mesh.renderOrder=fence.renderOrder;
    mesh.receiveShadow=fence.receiveShadow;
    group.add(mesh);
  }
  return group;
}

export function splitFenceDetails(model) {
  model.updateWorldMatrix(true, true);
  const fences = [];
  model.traverseVisible(mesh => {
    if (mesh.isMesh && !mesh.userData.streamBuildingPart && !mesh.children.length &&
        FENCE_DETAIL.test(mesh.userData.name || mesh.name)) fences.push(mesh);
  });
  const groups = [];
  for (const fence of fences) {
    const sections = fenceSections(fence, fence.geometry);
    let result = sections.next();
    while (!result.done) result = sections.next();
    if (!result.value) continue;
    fence.parent.add(result.value);
    fence.visible = false;
    groups.push(result.value);
  }
  return groups;
}
