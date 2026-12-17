// 网页端树木：用 ez-tree 生成树形，再把每棵树按原模型位置复制摆放（InstancedMesh），远树自动降级
import * as THREE from 'three';
import { crownMap } from './campus-art.js';
import { tierOf } from './quality-tiers.mjs';
import { Tree, TreePreset, Billboard } from '../libs/ez-tree/ez-tree.es.js';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';
import { liftTreeCanopy, TREE_CROWN_LIFT } from './tree-clearance.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 树形保留校园树种差异。春夏用自然绿，秋季按树种转为金黄或铜橙。
const SPECIES = {
  broad:     { preset: 'Ash Medium', height: [6.0, 9.8], green: '#547834', autumn: '#bb9748', bark: '#725643' },
  plane:     { preset: 'Ash Medium', height: [6.5, 22.0], green: '#517434', autumn: '#b47c3d', bark: '#a4957c', lobed: true },
  ginkgo:    { preset: 'Aspen Medium', height: [5.5, 8.5], green: '#658641', autumn: '#c5a653', bark: '#7c6752' },
  golden:    { preset: 'Ash Medium', height: [4.8, 8.2], green: '#c8cc38', autumn: '#c7aa50', bark: '#796044' },
  cherry:    { preset: 'Oak Small', height: [3.2, 4.8], green: '#648441', spring: '#ead1d8', autumn: '#af8245', bark: '#705546' },
  crabapple: { preset: 'Oak Small', height: [3.2, 4.8], green: '#56793b', spring: '#d9869f', autumn: '#b68548', bark: '#705546' },
  maple:     { preset: 'Oak Small', height: [3.8, 5.8], green: '#58793c', autumn: '#a9713e', bark: '#695446', lobed: true },
  bush:      { preset: 'Bush 2', height: [1.2, 2.0], green: '#4f7637', autumn: '#8e863f', bark: '#6a523c', shrub: true },
  willow:    { preset: 'Ash Medium', height: [5.5, 8.5], green: '#6b873c', autumn: '#a19148', bark: '#746555', droop: true },
  bamboo:    { preset: 'Aspen Small', height: [3.2, 7.5], green: '#46722d', autumn: '#9ba136', bark: '#5a8638', bamboo: true },
};

function generate(sp, seed, detail) {
  const t = new Tree(structuredClone(TreePreset[sp.preset]));
  const b = t.options.branch;
  t.options.seed = seed;
  if (sp.bamboo) {
    b.levels = detail ? 2 : 1;
    b.start = { 1: 0.24, 2: 0.22, 3: 0.2 };
    b.children = { 0: detail ? 10 : 6, 1: 2, 2: 1 };
    b.sections = { 0: detail ? 8 : 3, 1: detail ? 4 : 2, 2: 2, 3: 1 };
    b.segments = { 0: detail ? 6 : 4, 1: 4, 2: 3, 3: 3 };
    b.length = { 0: 5.4, 1: 1.35, 2: 0.85, 3: 0.5 };
    b.radius = { 0: 0.085, 1: 0.46, 2: 0.42, 3: 0.36 };
    b.angle = { 1: 30, 2: 26, 3: 28 };
    b.taper = { 0: 0.65, 1: 0.72, 2: 0.8, 3: 0.85 };
    b.force = { direction: { x: 0, y: 1, z: 0 }, strength: 0.014 };
    b.gnarliness = { 0: 0.012, 1: 0.04, 2: 0.06, 3: 0.08 };
    const leaves = t.options.leaves;
    leaves.count = detail ? 5 : 3;
    leaves.size = detail ? 1.15 : 1.85;
    leaves.sizeVariance = 0.35;
    leaves.angle = 36;
    leaves.start = 0.05;
    leaves.billboard = Billboard.Double;
    t.options.bark.textured = false;
    t.generate();
    return t;
  }
  b.levels = detail ? 2 : 1;
  b.start = { 1: sp.shrub ? 0.12 : 0.46, 2: 0.28, 3: 0.24 };
  b.children = { 0: detail ? 6 : 4, 1: detail ? 3 : 2, 2: 2 };
  b.sections = { 0: detail ? 6 : 3, 1: detail ? 4 : 2, 2: detail ? 2 : 1, 3: 2 };
  b.segments = { 0: detail ? 6 : 4, 1: detail ? 4 : 3, 2: 3, 3: 3 };
  b.length = { 0: sp.shrub ? 1.5 : 4.3, 1: sp.lobed ? 2.3 : 2.7, 2: 1.5, 3: 0.85 };
  b.radius = { 0: 0.28, 1: 0.73, 2: 0.60, 3: 0.49 };
  b.angle = { 1: sp.droop ? 67 : 48, 2: 40, 3: 42 };
  b.taper = { 0: 0.85, 1: 0.79, 2: 0.83, 3: 0.9 };
  b.force = sp.droop
    ? { direction: { x: 0, y: -1, z: 0 }, strength: 0.008 }
    : { direction: { x: 0, y: 1, z: 0 }, strength: 0.005 };
  b.gnarliness = { 0: 0.035, 1: 0.075, 2: 0.12, 3: 0.17 };
  const leaves = t.options.leaves;
  leaves.count = detail ? 3 : 2;
  leaves.size = detail ? 1.85 : 2.75;
  leaves.sizeVariance = 0.38;
  leaves.angle = sp.droop ? 68 : 48;
  leaves.start = 0.06;
  leaves.billboard = Billboard.Double;
  t.options.bark.textured = false;
  t.generate();
  return t;
}

// 把 ez-tree 生成的树拆成「枝干几何 + 叶片几何 + 叶片贴图」
function geometryOf(t, species, referenceHeight) {
  const branches = t.branchesMesh.geometry;
  const leaves = t.leavesMesh.geometry;
  branches.computeBoundingBox();
  const base = branches.boundingBox.min.y;
  branches.translate(0, -base, 0);
  leaves.translate(0, -base, 0);
  branches.computeBoundingBox();
  leaves.computeBoundingBox();
  const bb = branches.boundingBox;
  const height = bb.max.y;
  const width = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z);
  if (!species.shrub && !species.bamboo) {
    const {sections,segments} = t.options.branch;
    // ez-tree emits the trunk first, one ring per section plus the last ring.
    const trunkVertices=(sections[0]+1)*(segments[0]+1);
    const crownBase=height*.14;
    const lift=TREE_CROWN_LIFT*(referenceHeight??height)/((species.height[0]+species.height[1])*.5);
    liftTreeCanopy(branches,crownBase,lift,trunkVertices);
    liftTreeCanopy(leaves,crownBase,lift,0);
  }
  const trunkIndexCount = t.options.branch.sections[0] * t.options.branch.segments[0] * 6;
  return {branches, leaves, height, width, trunkIndexCount};
}

// 远景树轮廓替身：低模树干 + 几团多面体树冠，顶点色区分树皮与树冠，保证远距离仍有完整剪影，
// 不会因稀疏叶片卡片缩小到像素以下后消失而露出后方建筑/地面。
function silhouetteGeometry(sp, detail) {
  const box = detail.branches.boundingBox.clone().union(detail.leaves.boundingBox);
  const height = Math.max(.5, box.max.y);
  const width = Math.max(.4, box.max.x - box.min.x, box.max.z - box.min.z);
  const green = new THREE.Color(sp.green), bark = new THREE.Color(sp.bark);
  const trunkColor = [bark.r / green.r, bark.g / green.g, bark.b / green.b]
    .map(v => Math.min(2.3, Math.max(.15, v)));
  const pieces = [];
  const add = (base, x, y, z, sx, sy, sz, color) => {
    const g = base.index ? base.toNonIndexed() : base.clone();
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal') g.deleteAttribute(key);
    }
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    const count = g.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = color[0];
      colors[i * 3 + 1] = color[1];
      colors[i * 3 + 2] = color[2];
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    pieces.push(g);
  };
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const low = new THREE.OctahedronGeometry(1, 0);
  const crown = (x, y, z, sx, sy, sz, shade = 1) => add(ico, x, y, z, sx, sy, sz, [shade, shade, shade]);
  // 侧团树冠用八角体：远处只是轮廓里的一块明暗，20 面降到 8 面几乎看不出
  const lobe = (x, y, z, sx, sy, sz, shade = 1) => add(low, x, y, z, sx, sy, sz, [shade, shade, shade]);
  // 树干：低段圆柱（灌木只留很短的根颈）
  const trunkH = height * (sp.shrub ? .24 : .5);
  const radius = Math.max(.055, width * .032);
  const trunk = new THREE.CylinderGeometry(radius * .55, radius, trunkH, 4, 1, true);
  add(trunk, 0, trunkH * .5, 0, 1, 1, 1, trunkColor);
  trunk.dispose();
  if (sp.shrub) {
    crown(0, height * .46, 0, width * .5, height * .46, width * .5, 1);
    lobe(-width * .15, height * .42, width * .06, width * .33, height * .3, width * .33, .9);
  } else if (sp.bamboo) {
    crown(0, height * .56, 0, width * .36, height * .36, width * .36, .98);
    lobe(width * .09, height * .76, -width * .04, width * .28, height * .26, width * .28, 1.04);
  } else if (sp.droop) {
    crown(0, height * .64, 0, width * .48, height * .35, width * .48, 1);
    lobe(width * .2, height * .54, -width * .04, width * .3, height * .25, width * .3, .89);
  } else {
    crown(0, height * .68, 0, width * .46, height * .34, width * .46, 1);
    lobe(width * .2, height * .58, -width * .05, width * .3, height * .22, width * .3, .87);
  }
  ico.dispose();
  low.dispose();
  const merged = mergeGeometries(pieces, false);
  for (const piece of pieces) piece.dispose();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function silhouetteMaterial(sp) {
  const color = new THREE.Color(sp.green);
  const material = new THREE.MeshStandardMaterial({
    color, vertexColors: true, roughness: .95, metalness: 0, flatShading: true,
    transparent: true, depthWrite: true,
  });
  patchMaterial(material, 'base');
  material.emissive.copy(color).multiplyScalar(.1);
  return material;
}

/**
 * 载入树木数据并铺满校园
 * @param {{species:string[], trees:number[][]}} data trees.json
 */
export function createTrees(data, heightAt, {renderView,mobile=false} = {}) {
  const group = new THREE.Group();
  group.name = 'ez-tree · 校园原有树种';

  // 每种树生成一份远近两级的几何（几何共享，靠 InstancedMesh 复制）
  const kinds = new Map();
  for (const name of data.species) {
    const sp = SPECIES[name];
    const detail = geometryOf(generate(sp, 7, true),sp);
    kinds.set(name, { sp, detail });
  }

  const barkMat = (sp) => {
    const material = new THREE.MeshStandardMaterial({ color: sp.bark, roughness: .92 });
    patchMaterial(material, 'bark');
    return material;
  };
  const foliageMaps = [leafCluster(false), leafCluster(true)];
  const crowns = [];
  function setArt(style) {
    for (const {material, broad} of crowns) {
      material.map = crownMap(style, broad, foliageMaps[Number(broad)]);
    }
  }
  const leafMat = sp => {
    const color = new THREE.Color(sp.green);
    const material = new THREE.MeshStandardMaterial({
      color, map: foliageMaps[Number(Boolean(sp.lobed))], alphaTest: .23,
      side: THREE.DoubleSide, roughness: .96, envMapIntensity: .36,
      emissive: color.clone().multiplyScalar(0.14),
    });
    crowns.push({ material, broad: Boolean(sp.lobed) });
    patchMaterial(material, 'foliage');
    return material;
  };

  // 每棵树的数据：位置、朝向、缩放
  const items = new Map();               // species → { near:[], far:[] }
  const rand = mulberry(20261126);
  for (const [x, z, y, w, h, si, referenceGround = 1.8, bearing] of data.trees) {
    const name = data.species[si], sp = SPECIES[name], k = kinds.get(name);
    // 树高：按原模型树冠尺寸估，但一定落在该树种的范围内（最高约三层楼）
    const [hMin, hMax] = sp.height;
    const wantH = THREE.MathUtils.clamp((y + h - referenceGround) * 1.1, hMin, hMax);
    const hScale = wantH / k.detail.height;
    // 树冠宽度尽量还原原模型，允许高大行道树更修长（不盖住道路和建筑）
    const minRatio = name === 'plane' && wantH > 10.5 ? 0.38 : 0.62;
    const wScale = hScale * THREE.MathUtils.clamp((w || k.detail.width) / k.detail.width, minRatio, 1.45);
    const s = new THREE.Vector3(wScale, hScale, wScale);
    const trunkScale = name === 'plane' && wantH > 10.5 ? new THREE.Vector3(wScale * 0.72, hScale, wScale * 0.72) : s;
    const randomYaw = rand() * Math.PI * 2;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Number.isFinite(bearing) ? -THREE.MathUtils.degToRad(bearing) : randomYaw);
    const color = 0.81 + rand() * 0.41;
    const ground = heightAt(x, z);
    if (ground === undefined) continue;
    const pos = new THREE.Vector3(x, ground - .08, z);
    if (!items.has(name)) items.set(name, []);
    items.get(name).push({ pos, q, s, mat: new THREE.Matrix4().compose(pos, q, s), branchMat: new THREE.Matrix4().compose(pos, q, trunkScale), color });
  }

  // 每个距离层各有一个枝干网格和一个叶冠网格
  const entries = [];
  // (近景淡出起, 近景淡出止, 远景替身接管起, 替身接管止)，单位米
  const transition = { value: new THREE.Vector4(75, 115, 185, 225) };
  function fadeTree(material, slot) {
    const compile = material.onBeforeCompile;
    const cacheKey = material.customProgramCacheKey.bind(material);
    const originalKey = cacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      shader.uniforms.uTreeTransition = transition;
      shader.uniforms.uLodSlot = { value: slot };
      shader.vertexShader = 'varying float vTreeDistance;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vTreeDistance = length((modelMatrix * instanceMatrix * vec4(0.,0.,0.,1.)).xyz - cameraPosition);`);
      // 三级 LOD 用同一块噪声做互补切分（权重 w0+w1+w2 恒为 1，所以永远不会露缝也不会重叠）：
      //   w0 = 1-m1                     近景，m1 = 在 [x,y] 里淡出
      //   w1 = m1*(1-m2)                中景，m2 = 在 [z,w] 里继续淡出
      //   w2 = m1*m2                    远景替身
      // 阈值 A = 1-m1、B = 1-m1*m2，slot 0/1/2 各取一段。
      shader.fragmentShader = 'varying float vTreeDistance; uniform vec4 uTreeTransition; uniform float uLodSlot;\n' +
        shader.fragmentShader.replace('#include <alphatest_fragment>', `
          #include <alphatest_fragment>
          float m1 = smoothstep(uTreeTransition.x, uTreeTransition.y, vTreeDistance);
          float m2 = smoothstep(uTreeTransition.z, uTreeTransition.w, vTreeDistance);
          float thresholdA = 1.0 - m1;
          float thresholdB = 1.0 - m1 * m2;
          float lodNoise = fract(52.9829189 * fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          bool keepPixel = uLodSlot < .5 ? lodNoise < thresholdA
                         : uLodSlot < 1.5 ? (lodNoise >= thresholdA && lodNoise < thresholdB)
                                          : lodNoise >= thresholdB;
          if (!keepPixel) discard;`);
    };
    material.customProgramCacheKey = () => originalKey + ':tree-lod:' + slot;
  }

  for (const [name, list] of items) {
    const k = kinds.get(name);
    const mk = (g, cast, slot) => {
      const bark = barkMat(k.sp);
      const leaf = leafMat(k.sp);
      fadeTree(bark, slot);
      fadeTree(leaf, slot);
      const nb = new THREE.InstancedMesh(g.branches, bark, list.length);
      const nl = new THREE.InstancedMesh(g.canopy ?? g.leaves, leaf, list.length);
      for (const m of [nb, nl]) {
        m.frustumCulled = !renderView; m.receiveShadow = true; m.castShadow = cast; m.count = 0;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        group.add(m);
      }
      // 同一层内维持原来的实例顺序，只上传发生变化的部分。
      return { branch: nb, leaves: nl, instances: [], firstChange: Infinity };
    };
    const sprite = distantTree(k.detail);
    // 远景替身：不再是会缩小消失的稀疏叶片卡片，而是低模树干 + 多面体树冠的实心剪影，
    // 保留树干轮廓和几团树冠明暗层次，远距离也能挡住后方建筑/地面。
    const silhouette = silhouetteGeometry(k.sp, k.detail);
    const silMaterial = silhouetteMaterial(k.sp);
    fadeTree(silMaterial, 2);
    const sil = new THREE.InstancedMesh(silhouette, silMaterial, list.length);
    sil.frustumCulled = !renderView;
    sil.receiveShadow = true;
    sil.castShadow = false;
    sil.count = 0;
    sil.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(sil);
    const entry = {
      list, sp: k.sp,
      near: mk(k.detail, true, 0),
      far: mk(sprite, false, 1),
      impostor: { branch: sil, leaves: sil, instances: [], firstChange: Infinity },
    };
    if (renderView) {
      const envelope = new THREE.Box3();
      for (const shape of [k.detail, sprite]) {
        for (const geometry of [shape.branches, shape.canopy ?? shape.leaves]) {
          if (!geometry.boundingBox) geometry.computeBoundingBox();
          envelope.union(geometry.boundingBox);
        }
      }
      envelope.union(silhouette.boundingBox);
      for (const tree of list) {
        tree.crown = envelope.clone().applyMatrix4(tree.mat).getBoundingSphere(new THREE.Sphere());
        tree.crown.radius *= 1.1;
      }
    }
    entries.push(entry);
  }

  const inverse = new THREE.Matrix4(), p = new THREE.Vector3(), shade = new THREE.Color();
  const last = new THREE.Vector3(Infinity, 0, 0);
  let previousView = -1;
  let lodFactor = 1;   // 树木 LOD 距离系数：流畅 0.5 / 均衡 0.7 / 高画质 1.0 / 电影 1.2
  function setQuality(level, mode) {
    lodFactor = mode ? tierOf(mode).treeLod ?? 1 : (level === 2 ? 1 : 0.7);
    const base = mobile ? 34 : 42;
    const start = Math.max(12, Math.round(base * lodFactor));
    // 近景高模只在 42m 内使用；中间一层短距离过渡，其余直接交给低成本实心轮廓
    transition.value.set(start,start+14,start+20,start+32);
    last.x = Infinity;
  }

  function appendTree(target, tree) {
    const i = target.branch.count++;
    if (target.instances[i] === tree) return;
    target.instances[i] = tree;
    target.firstChange = Math.min(i, target.firstChange);
    if (target.branch === target.leaves) {
      target.branch.setMatrixAt(i, tree.mat);
      target.branch.setColorAt(i, shade.setScalar(tree.color));
      return;
    }
    target.branch.setMatrixAt(i, tree.branchMat);
    target.leaves.setMatrixAt(i, tree.mat);
    target.leaves.setColorAt(i, shade.setScalar(tree.color));
  }

  function update(camPos, view) {
    p.copy(camPos).applyMatrix4(inverse);
    if (view ? previousView === view.version && Number.isFinite(last.x) : p.distanceToSquared(last) < 12 * 12) return;
    if (view) previousView = view.version;
    last.copy(p);
    const { x, y, z, w } = transition.value;
    for (const entry of entries) {
      const { list, near, far, impostor } = entry;
      near.branch.count = far.branch.count = impostor.branch.count = 0;
      for (const t of list) {
        const d2 = t.pos.distanceToSquared(p);
        // 实心轮廓替身代价很低：把可见距离放到覆盖整座校园，避免远处树被裁掉后露出后方建筑。
        if (d2 > (mobile ? 1400 : 2200) ** 2) continue;
        if (view && d2 > 19**2) {
          if (!view.frustum.intersectsSphere(t.worldCrown) || view.occluded(t.worldBounds)) continue;
        }
        if (!Number.isFinite(d2)) continue;
        const distance = Math.sqrt(d2) * group.scale.x;
        // 仅在着色器的两段渐变区同时提交相邻两级。
        if (distance < y) appendTree(near, t);
        if (distance > x && distance < w) appendTree(far, t);
        if (distance > z) appendTree(impostor, t);
      }
      for (const layer of [near, far, impostor]) {
        const { branch, leaves, firstChange } = layer;
        leaves.count = branch.count;
        layer.instances.length = branch.count;
        branch.visible = branch.count > 0;
        leaves.visible = branch.visible && leaves.material.opacity > .009;
        if (!branch.visible || !Number.isFinite(firstChange)) continue;
        layer.firstChange = Infinity;
        branch.instanceMatrix.needsUpdate = true;
        leaves.instanceMatrix.needsUpdate = leaves.instanceMatrix.needsUpdate || branch !== leaves;
        leaves.instanceColor.needsUpdate = true;
        if (view) {
          const start = leaves.instanceMatrix.updateRanges.length ? 0 : firstChange;
          branch.instanceMatrix.clearUpdateRanges();
          leaves.instanceMatrix.clearUpdateRanges();
          leaves.instanceColor.clearUpdateRanges();
          const count = branch.count - start;
          branch.instanceMatrix.addUpdateRange(start * 16, count * 16);
          if (leaves !== branch) leaves.instanceMatrix.addUpdateRange(start * 16, count * 16);
          leaves.instanceColor.addUpdateRange(start * 3, count * 3);
        } else {
          branch.computeBoundingSphere();
          if (leaves !== branch) leaves.computeBoundingSphere();
        }
      }
    }
  }

  renderView?.(view=>update(view.eye,view));

  function attach(model) {
    group.position.copy(model.position);
    group.scale.copy(model.scale);
    group.updateMatrixWorld(true);
    inverse.copy(group.matrixWorld).invert();
    if (renderView) {
      for (const { list } of entries) {
        for (const tree of list) {
          tree.worldCrown = tree.crown.clone().applyMatrix4(group.matrixWorld);
          tree.worldBounds = tree.worldCrown.getBoundingBox(new THREE.Box3());
        }
      }
    }
    last.x = Infinity;
  }

  let season, previousCoverage, wasMoving;
  const springTint = new THREE.Color('#94a950');
  const targetColor = new THREE.Color();
  function setSeason(key, winter, moving, dt) {
    const coverage = Math.max(0, 1 - winter);
    if (key === season && coverage === previousCoverage && !moving && !wasMoving) return false;
    const initially = season === undefined;
    season = key;
    wasMoving = moving;
    const shadowChanged = coverage !== previousCoverage;
    const colorWeight = initially || !moving ? 1 : 1 - Math.exp(-dt * 3);
    previousCoverage = coverage;
    for (const { sp, near, far, impostor } of entries) {
      targetColor.set(key === 'autumn' ? sp.autumn : sp.green);
      if (key === 'summer') targetColor.lerp(new THREE.Color(sp.lobed ? '#42813b' : '#86a541'), .34);
      if (key === 'spring') {
        if (sp.spring) targetColor.set(sp.spring);
        else targetColor.lerp(springTint, .22);
      }
      for (const { leaves } of [near, far, impostor]) {
        const leaf = leaves.material;
        leaves.visible = leaves.count > 0 && coverage > .009;
        const shedding = coverage > .009 && coverage < .999;
        if (leaf.alphaHash !== shedding) {
          leaf.alphaHash = shedding;
          leaf.needsUpdate = true;
        }
        leaf.opacity = coverage;
        leaf.alphaTest = (leaf.defines.IS_TREE_IMPOSTOR !== undefined ? .18 : .23) * Math.max(.01, coverage);
        leaf.color.lerp(targetColor, colorWeight);
        leaf.emissive.copy(leaf.color).multiplyScalar(.14);
      }
    }
    return shadowChanged;
  }

  return { group, setArt, update: renderView ? undefined : update, attach, setSeason, setQuality, count: entries.reduce((count, entry) => count + entry.list.length, 0), kinds };
}

// 把简化树的枝干投影和叶簇烘成两张透明贴图，远处每棵树只画少量三角形。
// Keep the same textured leaf cards, distributed across the original crown.
function distantTree(tree, { keepEvery = 0 } = {}) {
  const leaves = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(tree.leaves.attributes)) {
    leaves.setAttribute(name, attribute);
  }
  const source = tree.leaves.index.array;
  const indices = [];
  const cardIndices = 12; // ez-tree uses two crossed quads per card.
  for (let offset = 0; offset < source.length; offset += cardIndices) {
    const card = Math.floor(offset / cardIndices);
    // 中景树保留低模树的全部叶片卡片（以前隔一张丢一张，远处树冠看着太空太方）。
    if (keepEvery > 1 && card % keepEvery !== 0) continue;
    for (let i = offset; i < Math.min(source.length, offset + cardIndices); i++) indices.push(source[i]);
  }
  leaves.setIndex(indices);
  const branches = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(tree.branches.attributes)) branches.setAttribute(name, attribute);
  branches.setIndex(new THREE.BufferAttribute(tree.branches.index.array.slice(0, tree.trunkIndexCount), 1));
  branches.boundingBox = tree.branches.boundingBox;
  return {branches, leaves};
}

function leafCluster(lobed) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const random = mulberry(lobed ?  31  : 84);
  for (let i = 0; i < 240; i++) {
    const radial = Math.pow(random(), 0.56);
    const angle = random() * Math.PI * 2;
    const x = Math.cos(angle) * radial * 105;
    const y = Math.sin(angle) * radial * 108;
    const length = 13 + random() * 17;
    const width = length * (lobed ? 0.68 : 0.40);
    const value = 159 + Math.floor(random() * 96);
    ctx.save();
    ctx.translate(128 + x, 128 + y);
    ctx.rotate(angle + (random() - 0.5) * 2.7);
    ctx.fillStyle = `rgb(${value}, ${value}, ${value})`;
    ctx.beginPath();
    ctx.moveTo(-length * 0.43, 0);
    if (lobed) {
      for (const [u, v] of [[-.26,-.68],[.02,-.5],[.15,-.86],[.28,-.27],[.63,0],
        [.28,.27],[.15,.86],[.02,.5],[-.26,.68]]) ctx.lineTo(u * length, v * width);
    } else {
      ctx.quadraticCurveTo(0, -width, length * 0.63, 0);
      ctx.quadraticCurveTo(0, width, -length * 0.43, 0);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// 可复现的伪随机
function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
