// 网页端树木：用 ez-tree 生成树形，再把每棵树按原模型位置复制摆放（InstancedMesh），远树自动降级
import * as THREE from 'three';
import { Tree, TreePreset, Billboard } from '../libs/ez-tree/ez-tree.es.js';
import { patchMaterial } from './materialFx.js';

// 树种配置：preset 决定叶片贴图和叶型，height 是期望树高（米），color 是树冠色
const SPECIES = {
  broad:      { preset: 'Oak Medium',  height: [5.5, 9.0],  color: '#7cbe4e', leaf: 4.6, kids: 4, bark: '#8a6a4a' },
  plane:      { preset: 'Ash Medium',  height: [6.0, 9.5],  color: '#8ec95c', leaf: 4.4, kids: 4, bark: '#cfc6ae' },
  ginkgo:     { preset: 'Aspen Medium', height: [5.5, 8.0], color: '#dfd84f', leaf: 4.0, kids: 4, bark: '#9a7f5c' },
  golden:     { preset: 'Ash Medium',  height: [4.5, 7.0], color: '#cfda50', leaf: 4.0, kids: 3, bark: '#c8a34a' },
  cherry:     { preset: 'Oak Small',   height: [3.2, 4.8], color: '#f6a9c4', leaf: 3.4, kids: 3, bark: '#7d5d45' },
  crabapple:  { preset: 'Oak Small',   height: [3.2, 4.8], color: '#f7bccb', leaf: 3.4, kids: 3, bark: '#7d5d45' },
  maple:      { preset: 'Oak Small',   height: [3.5, 5.2], color: '#ea8a52', leaf: 3.4, kids: 3, bark: '#6f5540' },
  bush:       { preset: 'Bush 2',      height: [1.2, 2.0], color: '#8ccb58', leaf: 2.2, kids: 4, bark: '#6a523c' },
  willow:     { preset: 'Oak Medium',  height: [5.5, 8.5], color: '#a9d966', leaf: 4.2, kids: 4, bark: '#7a6650', droop: true },
};

// 用 ez-tree 生成一棵树：detail = true 时枝干三级，远处只要两级
function generate(sp, seed, detail) {
  const t = new Tree(structuredClone(TreePreset[sp.preset]));
  const b = t.options.branch;
  t.options.seed = seed;
  b.levels = detail ? 2 : 1;
  b.children = { 0: sp.kids, 1: detail ? sp.kids - 1 : 2, 2: 3 };
  b.sections = { 0: detail ? 6 : 5, 1: detail ? 5 : 3, 2: 3, 3: 3 };
  b.segments = { 0: detail ? 5 : 4, 1: detail ? 4 : 3, 2: 3, 3: 3 };
  b.length = { 0: 3.0, 1: 2.2, 2: 1.5, 3: 1.0 };
  b.radius = { 0: 0.30, 1: 0.12, 2: 0.05, 3: 0.02 };
  b.angle = { 1: sp.droop ? 62 : 52, 2: 46, 3: 50 };
  b.taper = { 0: 0.72, 1: 0.7, 2: 0.7, 3: 0.7 };
  // 柳树：枝条向外下垂
  b.force = sp.droop
    ? { direction: { x: 0, y: -1, z: 0 }, strength: 0.022 }
    : { direction: { x: 0, y: 1, z: 0 }, strength: 0.01 };
  b.gnarliness = sp.droop ? { 0: 0.1, 1: 0.3, 2: 0.4, 3: 0.2 } : { 0: 0.12, 1: 0.18, 2: 0.22, 3: 0.1 };
  const L = t.options.leaves;
  L.count = 1;
  L.size = sp.leaf;
  L.sizeVariance = 0.5;
  L.angle = sp.droop ? 70 : 35;
  L.start = sp.droop ? 0.3 : 0.15;
  L.billboard = Billboard.Double;
  L.tint = new THREE.Color(sp.color).getHex();
  t.generate();
  return t;
}

// 把 ez-tree 生成的树拆成「枝干几何 + 叶片几何 + 叶片贴图」
function geometryOf(t) {
  const branches = t.branchesMesh.geometry;
  const leaves = t.leavesMesh.geometry;
  branches.computeBoundingBox();
  const base = branches.boundingBox.min.y;
  branches.translate(0, -base, 0);
  leaves.translate(0, -base, 0);
  branches.computeBoundingBox();
  leaves.computeBoundingBox();
  const bb = branches.boundingBox;
  return {
    branches, leaves,
    leafMap: t.leavesMesh.material.map,
    height: bb.max.y, width: Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z),
  };
}

/**
 * 载入树木数据并铺满校园
 * @param {{species:string[], trees:number[][]}} data trees.json
 */
export function createTrees(data, heightAt) {
  const group = new THREE.Group();

  // 每种树生成一份远近两级的几何（几何共享，靠 InstancedMesh 复制）
  const kinds = new Map();
  for (const name of data.species) {
    const sp = SPECIES[name];
    const detail = geometryOf(generate(sp, 7, true));
    const low = geometryOf(generate(sp, 11, false));
    kinds.set(name, { sp, detail, low });
  }

  const barkMat = (sp) => new THREE.MeshStandardMaterial({ color: sp.bark, roughness: .92 });
  // 叶片贴图先转成灰度，再用材质颜色乘上去，这样每个树种都能有自己的冠色
  const leafMat = (sp, map) => {
    const color = new THREE.Color(sp.color);
    const material = new THREE.MeshStandardMaterial({
      color, map: gray(map), alphaTest: 0.5, side: THREE.DoubleSide, roughness: .9,
      emissive: color.clone().multiplyScalar(0.10),
    });
    patchMaterial(material, 'veg');
    return material;
  };

  // 每棵树的数据：位置、朝向、缩放
  const items = new Map();               // species → { near:[], far:[] }
  const rand = mulberry(20261126);
  for (const [x, z, y, w, h, si, referenceGround = 1.8] of data.trees) {
    const name = data.species[si], sp = SPECIES[name], k = kinds.get(name);
    // 树高：按原模型树冠尺寸估，但一定落在该树种的范围内（最高约三层楼）
    const [hMin, hMax] = sp.height;
    const wantH = THREE.MathUtils.clamp((y + h - referenceGround) * 1.1, hMin, hMax);
    const hScale = wantH / k.detail.height;
    // 树冠宽度尽量还原原模型，不设下限，避免树冠过大盖住建筑
    const wScale = hScale * THREE.MathUtils.clamp((w || k.detail.width) / k.detail.width, 0.35, 1.3);
    const s = new THREE.Vector3(wScale, hScale, wScale);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
    const color = 0.86 + rand() * 0.22;
    const ground = heightAt(x, z);
    if (ground === undefined) continue;
    const pos = new THREE.Vector3(x, ground - .08, z);
    if (!items.has(name)) items.set(name, []);
    items.get(name).push({ pos, q, s, mat: new THREE.Matrix4().compose(pos, q, s), color });
  }

  // 每棵树对应两个 InstancedMesh：近处精细、远处简化
  const entries = [];
  for (const [name, list] of items) {
    const k = kinds.get(name);
    const mk = (g, cast) => {
      const nb = new THREE.InstancedMesh(g.branches, barkMat(k.sp), list.length);
      const nl = new THREE.InstancedMesh(g.leaves, leafMat(k.sp, g.leafMap), list.length);
      for (const m of [nb, nl]) {
        m.frustumCulled = false; m.receiveShadow = true; m.castShadow = cast; m.count = 0;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        group.add(m);
      }
      return { branch: nb, leaves: nl };
    };
    const entry = { list, near: mk(k.detail, true), far: mk(k.low, false) };
    // 每棵树的颜色微差
    for (const set of [entry.near, entry.far]) {
      const c = new THREE.Color();
      list.forEach((t, i) => { c.setRGB(t.color, t.color, t.color); set.leaves.setColorAt(i, c); });
      set.leaves.instanceColor.needsUpdate = true;
    }
    entries.push(entry);
  }

  const tmp = new THREE.Matrix4();
  let last = new THREE.Vector3(1e9, 0, 0), lastT = -1;
  /** 按相机距离分配远近两级（相机移动超过 15 米或每 0.3 秒重算）*/
  function update(camPos, now) {
    if (camPos.distanceToSquared(last) < 225 && now - lastT < 300) return;
    last.copy(camPos); lastT = now;
    // 相机位置从世界坐标换回模型坐标
    const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const p = camPos.clone().applyMatrix4(inv);
    for (const e of entries) {
      let kn = 0, kf = 0;
      for (const t of e.list) {
        const d2 = (t.pos.x - p.x) ** 2 + (t.pos.z - p.z) ** 2;
        if (d2 < 330 * 330) { e.near.branch.setMatrixAt(kn, t.mat); e.near.leaves.setMatrixAt(kn, t.mat); kn++; }
        else { e.far.branch.setMatrixAt(kf, t.mat); e.far.leaves.setMatrixAt(kf, t.mat); kf++; }
      }
      e.near.branch.count = e.near.leaves.count = kn;
      e.far.branch.count = e.far.leaves.count = kf;
      e.near.branch.instanceMatrix.needsUpdate = e.near.leaves.instanceMatrix.needsUpdate = true;
      e.far.branch.instanceMatrix.needsUpdate = e.far.leaves.instanceMatrix.needsUpdate = true;
    }
    group.userData.dirty = true;
  }

  /** 让树的根节点跟着模型一起缩放、平移 */
  function attach(model) {
    group.position.copy(model.position);
    group.scale.copy(model.scale);
    group.updateMatrixWorld(true);
    last.set(1e9, 0, 0);
  }

  return { group, update, attach, count: entries.reduce((count, entry) => count + entry.list.length, 0), kinds };
}

// 把彩色叶片贴图转成灰度（保留透明度），给树种上色用
const grayCache = new Map();
function gray(map) {
  if (!map || grayCache.has(map)) return grayCache.get(map);
  const img = map.image;
  if (!img || !img.width) return null;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), a = d.data;
  for (let i = 0; i < a.length; i += 4) {
    const l = (a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114) * 1.35 + 40;   // 提亮，乘上冠色后不发闷
    a[i] = a[i + 1] = a[i + 2] = Math.min(255, l);
  }
  g.putImageData(d, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  grayCache.set(map, tex);
  return tex;
}

// 可复现的伪随机
function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
