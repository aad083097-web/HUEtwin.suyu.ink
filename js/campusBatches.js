import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';

// Keep original geometry available to picking and collision queries.
const NON_BUILDING = /地形|terrain|航拍|道路|路面|沥青|标线|斑马|停车|球场|广场|铺装|草地|草皮|草坪|植被|树|绿篱|湖|水|河|岸边|围墙|栅栏|天空|sky|接缝|井盖|路缘|台阶|看台|跑道|盲道/i;
const BUILDING = /砖墙|屋面|幕墙|墙面|窗|玻璃|石材|金属|校园材质|学院|宿舍|教学楼|餐厅|图书馆|体育|礼堂|楼|栋|校区_|压顶|通风网|百叶|线脚|格栅|铝板|栏板|雨棚|立面|后衬/i;
/** 判断静态网格是否属于建筑（用于性能面板按类隐藏，合并后仍保留类别）。 */
export function isBuildingMesh(mesh) {
  const name = `${mesh.userData?.name || mesh.name || ''} ${Array.isArray(mesh.material) ? '' : mesh.material?.name || ''}`;
  if (NON_BUILDING.test(name)) return false;
  return BUILDING.test(name);
}

// 同名同参数的材质在模型里常被拆成多个实例（逐窗克隆），合批按签名归并去重，
// 否则同一面玻璃 20 多份材质各自一遍绘制。
function materialSignature(m) {
  const c = v => v == null ? '' : (typeof v === 'object' && v.getHexString ? v.getHexString() : String(v));
  const tex = t => t?.uuid || '';
  const defines = m.defines ? Object.keys(m.defines).sort().map(k => k + '=' + m.defines[k]).join(',') : '';
  return [
    m.type, c(m.color), m.roughness ?? '', m.metalness ?? '', c(m.emissive), m.emissiveIntensity ?? '',
    m.opacity ?? 1, m.transparent ? 1 : 0, m.depthWrite === false ? 0 : 1, m.depthTest === false ? 0 : 1, m.side ?? 0,
    m.alphaTest ?? 0, m.wireframe ? 1 : 0, m.vertexColors ? 1 : 0, m.toneMapped === false ? 0 : 1,
    m.polygonOffset ? 1 : 0, m.polygonOffsetFactor ?? 0, m.polygonOffsetUnits ?? 0, m.blending ?? 1,
    tex(m.map), tex(m.alphaMap), tex(m.normalMap), tex(m.roughnessMap), tex(m.metalnessMap), tex(m.emissiveMap), tex(m.aoMap),
    m.normalScale ? `${m.normalScale.x},${m.normalScale.y}` : '', m.envMapIntensity ?? '', defines,
  ].join('|');
}

const bakedBatchMaterials = new Map();
function bakedBatchMaterial(side) {
  let material = bakedBatchMaterials.get(side);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62, metalness: .04, side, name: '烘焙建筑合并材质' });
    patchMaterial(material, 'base');
    bakedBatchMaterials.set(side, material);
  }
  return material;
}

// 无贴图、无特殊定义、非透明的标准材质可以烘焙成顶点色，与其它同类材质共用一个材质一起合批。
function canBakeColor(material) {
  if (material.type !== 'MeshStandardMaterial' || material.vertexColors || material.transparent ||
      material.alphaTest || material.opacity !== 1 || material.map || material.alphaMap || material.normalMap ||
      material.roughnessMap || material.metalnessMap || material.emissiveMap || material.aoMap) return false;
  if (material.defines) {
    for (const key of Object.keys(material.defines)) {
      if (key !== 'STANDARD' && key !== 'FX_LAMBERT' && key !== '') return false;
    }
  }
  return true;
}

// 静态批次几何压缩：按空间体素聚类顶点（共享网格尺寸 v 的表面顶点合并），
// 大幅削掉窗框/线脚/栏杆等亚米级细节的三角面，同时保留全部属性（uv/顶点色/窗参数等）。
// cell 单位为模型局部坐标（约等于米）。
export function clusterGeometry(geometry, cell) {
  const position = geometry.attributes.position;
  const index = geometry.index;
  if (!position || !index || !(cell > 0)) return geometry;
  const count = position.count;
  const inv = 1 / cell;
  const cells = new Map();
  const remap = new Uint32Array(count);
  const reps = [];
  let next = 0;
  for (let i = 0; i < count; i++) {
    const ix = Math.floor(position.getX(i) * inv) + 8192;
    const iy = Math.floor(position.getY(i) * inv) + 8192;
    const iz = Math.floor(position.getZ(i) * inv) + 8192;
    // 16384³ = 4.4e12，安全落在 Number 整数精度内
    const key = (ix * 16384 + iy) * 16384 + iz;
    let id = cells.get(key);
    if (id === undefined) { id = next++; cells.set(key, id); reps.push(i); }
    remap[i] = id;
  }
  if (next === count) return geometry;
  const simplified = new THREE.BufferGeometry();
  for (const key of Object.keys(geometry.attributes)) {
    const attr = geometry.attributes[key];
    const itemSize = attr.itemSize;
    const source = attr.array;
    let ArrayType = Float32Array;
    if (source instanceof Float32Array) ArrayType = Float32Array;
    else if (source instanceof Uint32Array) ArrayType = Uint32Array;
    else if (source instanceof Uint16Array) ArrayType = Uint16Array;
    else if (source instanceof Int32Array) ArrayType = Int32Array;
    else if (source instanceof Int16Array) ArrayType = Int16Array;
    else if (source instanceof Uint8Array) ArrayType = Uint8Array;
    const out = new ArrayType(next * itemSize);
    for (let i = 0; i < next; i++) {
      const from = reps[i] * itemSize;
      const to = i * itemSize;
      for (let k = 0; k < itemSize; k++) out[to + k] = source[from + k];
    }
    simplified.setAttribute(key, new THREE.BufferAttribute(out, itemSize, attr.normalized));
  }
  const indices = [];
  const seen = next <= 190000 ? new Set() : null;
  for (let i = 0; i < index.count; i += 3) {
    let a = remap[index.getX(i)], b = remap[index.getX(i + 1)], c = remap[index.getX(i + 2)];
    if (a === b || b === c || a === c) continue;
    let x = a, y = b, z = c;
    if (x > y) { const t = x; x = y; y = t; }
    if (y > z) { const t = y; y = z; z = t; }
    if (x > y) { const t = x; x = y; y = t; }
    if (seen) {
      const key = (x * next + y) * next + z;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    indices.push(a, b, c);
  }
  simplified.setIndex(new (next > 65535 ? THREE.Uint32BufferAttribute : THREE.Uint16BufferAttribute)(indices, 1));
  simplified.computeBoundingBox();
  simplified.computeBoundingSphere();
  geometry.dispose();
  return simplified;
}

// 注意：体素压缩（clusterGeometry）只按位置合并顶点，合批后的几何是许多独立物件拼起来的，
// 相邻物件落在同一格就会连出跨物体的长条三角形（地上立起的黑色尖刺），并且同格三角形会被丢掉
// （铺装/道路成片消失）。它对"单一连续曲面"才安全，所以合批这里不做压缩，只保留合并。

export function createCampusBatches(model, {mobile = false, voxelCampus = false, skipRoots = [], byteBudget = (mobile ? 230 : 270) * 1024 * 1024} = {}) {
  const group = new THREE.Group();
  group.name = 'campus-batches';
  const stats = {sourceMeshes: 0, batches: 0, bytes: 0, skipped: 0};
  const buckets = new Map();
  // 合并掉源网格后要隐藏它：如果它自己还挂着子网格（窗框/收边之类），先把子节点挂到上一层并保持世界变换，
  // 否则整块隐藏会把子节点一起藏掉。合批只吃掉父网格本身的三角面，子节点照旧单独绘制。
  function retire(mesh) {
    if (mesh.children.length && mesh.parent) {
      for (const child of mesh.children.slice()) mesh.parent.attach(child);
    }
    mesh.visible = false;
  }
  model.updateWorldMatrix(true, true);
  const inverse = model.matrixWorld.clone().invert();
  const relative = new THREE.Matrix4(), bounds = new THREE.Box3();
  const center = new THREE.Vector3(), extent = new THREE.Vector3();
  // 方块面已离线合并，按街区继续合批以便视锥剔除远处的整片建筑。
  const cellSize = voxelCampus ? 420 : 7000;
  const vertexBudget = mobile ? 300000 : 600000;
  if (byteBudget > 0) model.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.morphTargetInfluences) return;
    if (mesh.userData.skipBatch || mesh.userData.dynamicGeometry || Number.isFinite(mesh.userData.viewRange) || mesh.userData.minViewRange) return;
    for (let parent=mesh; parent!==model; parent=parent.parent) if (skipRoots.includes(parent)) return;
    const {material, geometry} = mesh;
    // Large static sections are already merged offline. Cloning them into
    // another buffer adds a startup spike and makes frustum culling coarser.
    if (voxelCampus && geometry.attributes.position.count >= 8192) return;
    if (Array.isArray(material) || !material.depthTest || material.transmission > 0 ||
        mesh.customDepthMaterial || mesh.customDistanceMaterial || mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
        Object.keys(geometry.morphAttributes).length || geometry.drawRange.start ||
        (geometry.index && geometry.drawRange.count < geometry.index.count) ||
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
    }).join(',') + `|idx:${geometry.index ? geometry.index.array.constructor.name : 'none'}`;
    const building = isBuildingMesh(mesh);
    const baked = canBakeColor(material);
    const cell = Math.floor(center.x/cellSize+.5) + ',' + Math.floor(center.z/cellSize+.5);
    let key, bucket;
    if (baked) {
      key = `bake|${voxelCampus ? cell : ""}|${material.side}|${building ? 1 : 0}|${mesh.renderOrder}|${mesh.layers.mask}|${geometry.index ? 'i' : 'n'}`;
      bucket = buckets.get(key);
      if (!bucket) buckets.set(key, bucket = { baked: true, side: material.side, material, building, castShadow: false, receiveShadow: false, meshes: [], colors: [] });
      bucket.castShadow ||= mesh.castShadow;
      bucket.receiveShadow ||= mesh.receiveShadow;
      // 将材质底色与其少量自发光揉进顶点色，尽量贴近原外观
      const c = material.color, e = material.emissive;
      const ei = e && (e.r + e.g + e.b) > 0.002 ? Math.min(1, material.emissiveIntensity ?? 1) * .65 : 0;
      bucket.meshes.push(mesh);
      bucket.colors.push([c.r + (e ? e.r * ei : 0), c.g + (e ? e.g * ei : 0), c.b + (e ? e.b * ei : 0)]);
      return;
    }
    const signature = materialSignature(material);
    key = `${signature}|${mesh.renderOrder}|${mesh.layers.mask}|${cell}|${layout}|${building ? 1 : 0}`;
    bucket = buckets.get(key);
    if (!bucket) buckets.set(key, bucket = {material, building, castShadow: false, receiveShadow: false, meshes: []});
    bucket.castShadow ||= mesh.castShadow;
    bucket.receiveShadow ||= mesh.receiveShadow;
    bucket.meshes.push(mesh);
  });
  // 同签名材质用同一份代表材质，避免每个 bucket 各自一份完全相同的材质/着色器
  const materialBySignature = new Map();
  for (const bucket of buckets.values()) {
    if (bucket.baked) continue;
    const sig = materialSignature(bucket.material);
    if (!materialBySignature.has(sig)) materialBySignature.set(sig, bucket.material);
    else bucket.material = materialBySignature.get(sig);
  }

  const jobs = [];
  for (const bucket of buckets.values()) {
    const {meshes, building, castShadow, receiveShadow, material, baked, side, colors} = bucket;
    let chunk = [], chunkColors = [], vertices = 0;
    const queue = () => {
      if (chunk.length > 1 || (chunk.length === 1 && baked)) {
        jobs.push({meshes: chunk, colors: chunkColors, material, building, castShadow, receiveShadow, baked, side });
      }
    };
    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i];
      const count = mesh.geometry.attributes.position.count;
      if (chunk.length && vertices + count > vertexBudget) {
        queue();
        chunk = [];
        chunkColors = [];
        vertices = 0;
      }
      chunk.push(mesh);
      if (baked) chunkColors.push(colors[i]);
      vertices += count;
    }
    queue();
  }

  function step() {
    const job = jobs.pop();
    if (!job) return false;
    const {meshes, colors, material, building, castShadow, receiveShadow, baked, side} = job;
    const transformed = meshes.map((mesh, index) => {
      const copy = mesh.geometry.clone().applyMatrix4(
        relative.multiplyMatrices(inverse, mesh.matrixWorld));
      if (!baked) return copy;
      for (const key of Object.keys(copy.attributes)) {
        if (key !== 'position' && key !== 'normal') copy.deleteAttribute(key);
      }
      if (!copy.attributes.normal) copy.computeVertexNormals();
      const count = copy.attributes.position.count;
      const color = new Float32Array(count * 3);
      const [r, g, b] = colors[index];
      for (let i = 0; i < count; i++) {
        color[i * 3] = r;
        color[i * 3 + 1] = g;
        color[i * 3 + 2] = b;
      }
      copy.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
      return copy;
    });
    let geometry = mergeGeometries(transformed);
    for (const copy of transformed) copy.dispose();
    if (geometry) {
      const bytes = (geometry.index?.array.byteLength || 0) + Object.values(geometry.attributes)
        .reduce((total, attribute) => total + attribute.array.byteLength, 0);
      if (stats.bytes + bytes > byteBudget) {
        stats.skipped += meshes.length;
        geometry.dispose();
        return jobs.length > 0;
      }
      geometry.computeBoundingSphere();
      const sample = meshes[0];
      const batch = new THREE.Mesh(geometry, baked ? bakedBatchMaterial(side) : material);
      batch.castShadow = castShadow;
      batch.receiveShadow = receiveShadow;
      batch.renderOrder = sample.renderOrder;
      batch.layers.mask = sample.layers.mask;
      batch.userData.building = building;
      if (baked) batch.name = '烘焙建筑合并';
      group.add(batch);
      for (const mesh of meshes) retire(mesh);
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
