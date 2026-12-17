// 停放/投放的校园电单车共用一套几何：按材质把整车合并成少量模板部件，
// 所有停放点改用 InstancedMesh 一次性绘制，不再每辆车各画 15~20 次。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeElectricScooter } from './electric-scooter.js';
import { SCOOTER_RIG } from '../ride-tuning.mjs';
import { addContactShadow } from './contact-shadow.js';

let template;

function geometryLayout(geometry) {
  return Object.keys(geometry.attributes).sort().map(key => {
    const a = geometry.attributes[key];
    return `${key}:${a.array.constructor.name}:${a.itemSize}:${a.normalized}`;
  }).join(',') + `|idx:${geometry.index ? geometry.index.array.constructor.name : 'none'}`;
}

function buildTemplate() {
  if (template) return template;
  const sample = makeElectricScooter();
  sample.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(sample.matrixWorld).invert();
  const relative = new THREE.Matrix4();
  const wheelPositions = sample.userData.wheels.map(wheel => {
    const p = new THREE.Vector3();
    wheel.getWorldPosition(p);
    return sample.worldToLocal(p).clone();
  });
  const buckets = new Map();
  sample.traverse(o => {
    if (!o.isMesh) return;
    const material = o.material;
    if (!material || Array.isArray(material)) return;
    relative.multiplyMatrices(inverse, o.matrixWorld);
    const key = [material.uuid, o.renderOrder, o.layers.mask, geometryLayout(o.geometry)].join('|');
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, bucket = {
      material, renderOrder: o.renderOrder, layers: o.layers.mask,
      castShadow: false, receiveShadow: false, geometries: [],
    });
    bucket.castShadow ||= o.castShadow;
    bucket.receiveShadow ||= o.receiveShadow;
    bucket.geometries.push(o.geometry.clone().applyMatrix4(relative));
  });
  const parts = [];
  for (const bucket of buckets.values()) {
    const geometry = bucket.geometries.length > 1
      ? mergeGeometries(bucket.geometries, false)
      : bucket.geometries[0];
    if (!geometry) {
      for (const g of bucket.geometries) g.dispose();
      continue;
    }
    for (const g of bucket.geometries) if (g !== geometry) g.dispose();
    geometry.computeBoundingSphere();
    parts.push({
      geometry, material: bucket.material, renderOrder: bucket.renderOrder,
      layers: bucket.layers, castShadow: bucket.castShadow, receiveShadow: bucket.receiveShadow,
    });
  }
  const bounds = new THREE.Box3().setFromObject(sample);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  // 接地阴影单独作为一个实例部件，避免每辆车各一次透明绘制
  const sampleShadow = addContactShadow(sample, 1, 1);
  const shadow = { geometry: sampleShadow.geometry, material: sampleShadow.material };
  template = {
    parts, shadow,
    proxyGeometry: new THREE.BoxGeometry(Math.max(.1, size.x), Math.max(.1, size.y), Math.max(.1, size.z)),
    proxyMaterial: new THREE.MeshBasicMaterial({ visible: false }),
    proxyCenter: center,
    wheelPositions,
  };
  return template;
}

export function createScooterPool(scootersGroup, { capacity = 192 } = {}) {
  const tpl = buildTemplate();
  const container = new THREE.Group();
  container.name = '电单车实例';
  container.frustumCulled = false;
  scootersGroup.add(container);
  const parts = tpl.parts.map(part => {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, capacity);
    mesh.name = '电单车实例部件';
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = part.renderOrder;
    mesh.layers.mask = part.layers;
    mesh.castShadow = part.castShadow;
    mesh.receiveShadow = part.receiveShadow;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    container.add(mesh);
    return mesh;
  });
  const shadows = new THREE.InstancedMesh(tpl.shadow.geometry, tpl.shadow.material, capacity);
  shadows.name = '电单车接地阴影';
  shadows.count = 0;
  shadows.frustumCulled = false;
  shadows.renderOrder = 2;
  shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  container.add(shadows);
  const anchors = [];
  const shadowLocal = new THREE.Matrix4();
  const shadowMatrix = new THREE.Matrix4();
  const shadowQuat = new THREE.Quaternion();
  const shadowPos = new THREE.Vector3();
  const shadowScale = new THREE.Vector3();
  const scratchMatrix = new THREE.Matrix4();

  function register(anchor, shadowScaleValue = [.74, 1.92]) {
    anchor.userData.shadowScale = shadowScaleValue;
    anchor.userData.scooterPooled = true;
    anchors.push(anchor);
    return anchor;
  }

  function update(view) {
    if (!scootersGroup.visible) {
      for (const mesh of parts) mesh.count = 0;
      shadows.count = 0;
      container.visible = false;
      return;
    }
    let count = 0;
    for (const anchor of anchors) {
      if (!anchor.visible || count >= capacity) continue;
      // 可见性管理器已按视锥/遮挡/射程把不可见的停放车辆隐藏，这里只收集仍可见的
      anchor.updateMatrix();
      const matrix = anchor.matrix;
      for (const mesh of parts) mesh.setMatrixAt(count, matrix);
      const [w, d] = anchor.userData.shadowScale;
      shadowPos.set(0, .048, 0);
      shadowScale.set(w, 1, d);
      shadowLocal.compose(shadowPos, shadowQuat, shadowScale);
      shadowMatrix.multiplyMatrices(matrix, shadowLocal);
      shadows.setMatrixAt(count, shadowMatrix);
      count++;
    }
    for (const mesh of parts) {
      mesh.count = count;
      mesh.visible = count > 0;
      if (count) mesh.instanceMatrix.needsUpdate = true;
    }
    shadows.count = count;
    shadows.visible = count > 0;
    if (count) shadows.instanceMatrix.needsUpdate = true;
    container.visible = count > 0;
  }

  return { container, register, update, capacity, template: tpl };
}

export function makeParkedScooterAnchor(pool, { name = '', shadowScale = [.74, 1.92] } = {}) {
  const tpl = pool.template;
  const anchor = new THREE.Group();
  anchor.name = name;
  anchor.userData.rig = SCOOTER_RIG;
  anchor.userData.wheels = tpl.wheelPositions.map(position => {
    const wheel = new THREE.Object3D();
    wheel.position.copy(position);
    anchor.add(wheel);
    return wheel;
  });
  const proxy = new THREE.Mesh(tpl.proxyGeometry, tpl.proxyMaterial);
  proxy.name = '电单车包围盒';
  proxy.position.copy(tpl.proxyCenter);
  proxy.visible = false;
  anchor.add(proxy);
  pool.register(anchor, shadowScale);
  return anchor;
}
