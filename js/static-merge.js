import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';

function layoutKey(geometry, untextured = false) {
  const attrs = Object.keys(geometry.attributes)
    .filter(key => !(untextured && /^uv\d*$/.test(key)))
    .sort().map(key => {
    const a = geometry.attributes[key];
    return `${key}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`;
  }).join(',');
  return `${attrs}|${geometry.index ? geometry.index.array.constructor.name : 'none'}`;
}

/** 收集道具 userData 里引用的动画对象（连同子树），这些网格必须保留独立节点。 */
export function animatedObjects(root, extra = []) {
  const set = new Set();
  let budget = 0;
  const add = value => {
    if (!value) return false;
    if (value.isObject3D) {
      set.add(value);
      value.traverse?.(child => set.add(child));
      return true;
    }
    return false;
  };
  for (const item of extra) add(item);
  const visit = (value, depth) => {
    if (!value || depth > 3 || budget++ > 3000) return;
    if (add(value)) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (typeof value === 'object') {
      for (const key in value) {
        if (key === 'stamp' || key === 'cfg' || key === 'campusX' || key === 'campusZ') continue;
        visit(value[key], depth + 1);
      }
    }
  };
  for (const key in root.userData) visit(root.userData[key], 0);
  return set;
}

/**
 * 把一个静态道具子树里的网格按材质合并，减少小物件各自的 draw call。
 * 动画引用的节点（animatedObjects / extra）和透明材质保持原样。
 */
export function mergeStaticGroup(root, { skip = null, extraSkip = [] } = {}) {
  if (!root) return 0;
  root.updateWorldMatrix(true, true);
  const animated = skip || animatedObjects(root, extraSkip);
  for (const item of extraSkip) {
    if (item?.isObject3D) {
      animated.add(item);
      item.traverse?.(child => animated.add(child));
    }
  }
  const inverseRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const sources = [];
  root.traverse(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh || Array.isArray(mesh.material) || mesh.children.length) return;
    let ancestor = mesh;
    while (ancestor && ancestor !== root) {
      if (animated.has(ancestor)) return;
      ancestor = ancestor.parent;
    }
    const material = mesh.material;
    if (!material || material.transparent || material.alphaTest || material.map || material.alphaMap) return;
    const geometry = mesh.geometry;
    if (!geometry?.index || Object.keys(geometry.morphAttributes).length) return;
    const untextured = !material.map && !material.alphaMap && !material.normalMap && !material.roughnessMap &&
      !material.metalnessMap && !material.emissiveMap && !material.aoMap && !material.bumpMap;
    const key = `${material.uuid}|${layoutKey(geometry, untextured)}|${mesh.renderOrder}|${mesh.layers.mask}`;
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, bucket = { material, castShadow: false, receiveShadow: false, renderOrder: mesh.renderOrder, layers: mesh.layers.mask, meshes: [] });
    bucket.castShadow ||= mesh.castShadow;
    bucket.receiveShadow ||= mesh.receiveShadow;
    bucket.meshes.push(mesh);
  });
  let mergedCount = 0;
  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;
    const relative = new THREE.Matrix4();
    const geometries = [];
    const material = bucket.material;
    const untextured = !material.map && !material.alphaMap && !material.normalMap && !material.roughnessMap &&
      !material.metalnessMap && !material.emissiveMap && !material.aoMap && !material.bumpMap;
    for (const mesh of bucket.meshes) {
      relative.multiplyMatrices(inverseRoot, mesh.matrixWorld);
      const copy = mesh.geometry.clone().applyMatrix4(relative);
      // 无贴图材质用不到 UV，去掉后不同建模方式的小件也能合并进同一个网格
      if (untextured) {
        for (const key of Object.keys(copy.attributes)) {
          if (/^uv\d*$/.test(key)) copy.deleteAttribute(key);
        }
      }
      geometries.push(copy);
    }
    const geometry = mergeGeometries(geometries, false);
    for (const copy of geometries) copy.dispose();
    if (!geometry) continue;
    sources.push(...bucket.meshes);
    geometry.computeBoundingSphere();
    const merged = new THREE.Mesh(geometry, bucket.material);
    merged.name = `${root.name || '道具'} · 合并`;
    merged.castShadow = bucket.castShadow;
    merged.receiveShadow = bucket.receiveShadow;
    merged.renderOrder = bucket.renderOrder;
    merged.layers.mask = bucket.layers;
    merged.userData.staticMerged = true;
    merged.userData.building = root.userData?.building;
    root.add(merged);
    mergedCount++;
  }
  for (const mesh of sources) mesh.removeFromParent();
  return mergedCount;
}

let bakedMatteMaterial, bakedGlowMaterial;
function bakedMaterial(glow) {
  if (glow) {
    // MeshBasicMaterial 不走标准材质的法线/光照补丁，保持简单发光色
    return bakedGlowMaterial ??= new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide });
  }
  if (!bakedMatteMaterial) {
    bakedMatteMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62, metalness: .05, side: THREE.DoubleSide, name: '烘焙合并材质' });
    patchMaterial(bakedMatteMaterial, 'base');
  }
  return bakedMatteMaterial;
}

/**
 * 把道具里「不透明、无贴图、无动画引用」的静态网格烘焙成按材质类别合并的顶点色网格：
 * 普通漫反射合成 1 个 Standard，霓虹/自发光合成 1 个 Basic，各占一次绘制。
 * 透明、贴图、线框、动画引用的节点保持原样，随后可再交给 mergeStaticGroup 合并。
 */
export function mergeBakedStatic(root, { extraSkip = [], ignoreKeys = [] } = {}) {
  if (!root) return 0;
  root.updateWorldMatrix(true, true);
  const animated = animatedObjects(root, extraSkip);
  const unmark = value => {
    if (!value) return;
    if (value.isObject3D) value.traverse(child => animated.delete(child));
    else if (Array.isArray(value)) value.forEach(unmark);
    else if (typeof value === 'object') for (const key in value) unmark(value[key]);
  };
  for (const key of ignoreKeys) unmark(root.userData?.[key]);
  const inverseRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relative = new THREE.Matrix4();
  const buckets = { matte: { meshes: [], geometries: [] }, glow: { meshes: [], geometries: [] } };
  root.traverse(mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh || Array.isArray(mesh.material) || mesh.children.length) return;
    for (let node = mesh; node && node !== root; node = node.parent) if (animated.has(node)) return;
    const material = mesh.material;
    if (!material || material.transparent || material.alphaTest || material.map || material.alphaMap || material.normalMap ||
        material.wireframe || material.depthWrite === false ||
        typeof material.color?.r !== 'number') return;
    const geometry = mesh.geometry;
    if (!geometry?.attributes?.position) return;
    const glow = material.type === 'MeshBasicMaterial' ||
      ((material.emissive && (material.emissive.r + material.emissive.g + material.emissive.b) > .02) &&
       (material.emissiveIntensity ?? 1) >= .45);
    const source = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    relative.multiplyMatrices(inverseRoot, mesh.matrixWorld);
    source.applyMatrix4(relative);
    for (const key of Object.keys(source.attributes)) {
      if (key !== 'position' && key !== 'normal') source.deleteAttribute(key);
    }
    if (!source.attributes.normal) source.computeVertexNormals();
    const count = source.attributes.position.count;
    const src = glow && material.emissive && (material.emissive.r + material.emissive.g + material.emissive.b) > .02
      ? material.emissive : material.color;
    const k = glow ? Math.min(1.35, Math.max(.75, material.emissiveIntensity ?? 1)) : 1;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = src.r * k;
      colors[i * 3 + 1] = src.g * k;
      colors[i * 3 + 2] = src.b * k;
    }
    source.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const bucket = glow ? buckets.glow : buckets.matte;
    bucket.meshes.push(mesh);
    bucket.geometries.push(source);
  });
  let mergedCount = 0;
  for (const glow of [false, true]) {
    const bucket = glow ? buckets.glow : buckets.matte;
    if (!bucket.meshes.length) continue;
    const geometry = bucket.geometries.length > 1
      ? mergeGeometries(bucket.geometries, false)
      : bucket.geometries[0];
    if (!geometry) {
      for (const g of bucket.geometries) g.dispose();
      continue;
    }
    for (const g of bucket.geometries) if (g !== geometry) g.dispose();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, bakedMaterial(glow));
    mesh.name = '道具 · 合并';
    mesh.userData.staticMerged = true;
    mesh.userData.vertexBaked = true;
    root.add(mesh);
    for (const source of bucket.meshes) source.removeFromParent();
    mergedCount++;
  }
  return mergedCount;
}
