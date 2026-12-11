// 网页端树木：用 ez-tree 生成树形，再把每棵树按原模型位置复制摆放（InstancedMesh），远树自动降级
import * as THREE from 'three';
import { Tree, TreePreset, Billboard } from '../libs/ez-tree/ez-tree.es.js';
import { patchMaterial } from './materialFx.js';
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
  b.levels = detail ? 3 : 2;
  b.start = { 1: sp.shrub ? 0.12 : 0.46, 2: 0.28, 3: 0.24 };
  b.children = { 0: detail ? 6 : 4, 1: detail ? 3 : 2, 2: 2 };
  b.sections = { 0: detail ? 8 : 3, 1: detail ? 5 : 2, 2: detail ? 3 : 1, 3: 2 };
  b.segments = { 0: detail ? 8 : 4, 1: detail ? 5 : 3, 2: 3, 3: 3 };
  b.length = { 0: sp.shrub ? 1.5 : 4.3, 1: sp.lobed ? 2.3 : 2.7, 2: 1.5, 3: 0.85 };
  b.radius = { 0: 0.28, 1: 0.73, 2: 0.60, 3: 0.49 };
  b.angle = { 1: sp.droop ? 67 : 48, 2: 40, 3: 42 };
  b.taper = { 0: 0.85, 1: 0.79, 2: 0.83, 3: 0.9 };
  b.force = sp.droop
    ? { direction: { x: 0, y: -1, z: 0 }, strength: 0.008 }
    : { direction: { x: 0, y: 1, z: 0 }, strength: 0.005 };
  b.gnarliness = { 0: 0.035, 1: 0.075, 2: 0.12, 3: 0.17 };
  const leaves = t.options.leaves;
  leaves.count = detail ? 4 : 2;
  leaves.size = detail ? 1.70 : 2.75;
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
  return {branches, leaves, height, width};
}

/**
 * 载入树木数据并铺满校园
 * @param {{species:string[], trees:number[][]}} data trees.json
 */
export function createTrees(data, heightAt, {renderView} = {}) {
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
  const leafMat = (sp, atlas) => {
    const color = new THREE.Color(sp.green);
    const material = new THREE.MeshStandardMaterial({
      color, map: atlas ?? foliageMaps[Number(Boolean(sp.lobed))], alphaTest: atlas ? .18 : .23,
      side: THREE.DoubleSide, roughness: .96, envMapIntensity: .36,
      emissive: color.clone().multiplyScalar(0.14),
    });
    patchMaterial(material, atlas ? 'treeImpostor' : 'foliage');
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
    const color = 0.86 + rand() * 0.22;
    const ground = heightAt(x, z);
    if (ground === undefined) continue;
    const pos = new THREE.Vector3(x, ground - .08, z);
    if (!items.has(name)) items.set(name, []);
    items.get(name).push({ pos, q, s, mat: new THREE.Matrix4().compose(pos, q, s), branchMat: new THREE.Matrix4().compose(pos, q, trunkScale), color });
  }

  // 每个距离层各有一个枝干网格和一个叶冠网格
  const entries = [];
  const transition = { value: new THREE.Vector2(75, 115) };
  function fadeTree(material, distant) {
    const compile = material.onBeforeCompile;
    const cacheKey = material.customProgramCacheKey.bind(material);
    const originalKey = cacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      shader.uniforms.uTreeTransition = transition;
      shader.vertexShader = 'varying float vTreeDistance;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vTreeDistance = length((modelMatrix * instanceMatrix * vec4(0.,0.,0.,1.)).xyz - cameraPosition);`);
      shader.fragmentShader = 'varying float vTreeDistance; uniform vec2 uTreeTransition;\n' +
        shader.fragmentShader.replace('#include <alphatest_fragment>', `
          #include <alphatest_fragment>
          float lodMix = smoothstep(uTreeTransition.x,uTreeTransition.y,vTreeDistance);
          float lodNoise = fract(52.9829189 * fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          if (${distant ? 'lodNoise >= lodMix' : 'lodNoise < lodMix'}) discard;`);
    };
    material.customProgramCacheKey = () => originalKey + ':tree-lod:' + distant;
  }

  for (const [name, list] of items) {
    const k = kinds.get(name);
    const mk = (g, cast, maps) => {
      const bark = barkMat(k.sp);
      const leaf = leafMat(k.sp, maps?.leaves);
      if (maps) {
        bark.map = maps.bark;
        bark.side = THREE.DoubleSide;
        bark.alphaTest = .22;
      }
      fadeTree(bark, Boolean(maps));
      fadeTree(leaf, Boolean(maps));
      const nb = new THREE.InstancedMesh(g.branches, bark, list.length);
      const nl = new THREE.InstancedMesh(g.canopy ?? g.leaves, leaf, list.length);
      for (const m of [nb, nl]) {
        m.frustumCulled = !renderView; m.receiveShadow = true; m.castShadow = cast; m.count = 0;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        group.add(m);
      }
      return { branch: nb, leaves: nl };
    };
    const sprite = treeImpostor(k.detail, foliageMaps[Number(Boolean(k.sp.lobed))]);
    const entry = { list, sp: k.sp, near: mk(k.detail, true), far: mk(sprite, false, sprite) };
    if (renderView) {
      const envelope = new THREE.Box3();
      for (const shape of [k.detail,sprite]) {
        for (const geometry of [shape.branches,shape.canopy ?? shape.leaves]) {
          if (!geometry.boundingBox) geometry.computeBoundingBox();
          envelope.union(geometry.boundingBox);
        }
      }
      for (const tree of list) {
        tree.crown = envelope.clone().applyMatrix4(tree.mat).getBoundingSphere(new THREE.Sphere());
        tree.crown.radius *= 1.1;
      }
    }
    entries.push(entry);
  }

  const inverse = new THREE.Matrix4(), p = new THREE.Vector3(), shade = new THREE.Color();
  const last = new THREE.Vector3(Infinity, 0, 0);
  const crown = new THREE.Sphere();
  const bounds = new THREE.Box3();
  const extents = new THREE.Vector3();
  let previousView = -1;
  function setQuality(level) {
    const start = [45, 65, 85][level] ?? 65;
    transition.value.set(start, start + 30);
    last.x = Infinity;
  }

  function update(camPos, view) {
    p.copy(camPos).applyMatrix4(inverse);
    if (view ? previousView === view.version && Number.isFinite(last.x) : p.distanceToSquared(last) < 12 * 12) return;
    if (view) previousView = view.version;
    last.copy(p);
    for (const { list, near, far } of entries) {
      near.branch.count = far.branch.count = 0;
      for (const t of list) {
        const d2 = t.pos.distanceToSquared(p);
        if (view && d2 > 19**2) {
          crown.copy(t.crown).applyMatrix4(group.matrixWorld);
          if (!view.frustum.intersectsSphere(crown)) continue;
          extents.setScalar(crown.radius);
          bounds.min.copy(crown.center).sub(extents);
          bounds.max.copy(crown.center).add(extents);
          if (view.occluded(bounds)) continue;
        }
        const worldDistance = Math.sqrt(d2) * group.scale.x;
        const lods = worldDistance < transition.value.x ? [near] :
          worldDistance > transition.value.y ? [far] : [near, far];
        for (const lod of lods) {
        const i = lod.branch.count++;
        lod.branch.setMatrixAt(i, t.branchMat);
        lod.leaves.setMatrixAt(i, t.mat);
        lod.leaves.setColorAt(i, shade.setScalar(t.color));
        }
      }
      for (const { branch, leaves } of [near, far]) {
        leaves.count = branch.count;
        if (branch.count) {
          branch.instanceMatrix.needsUpdate = leaves.instanceMatrix.needsUpdate = true;
          leaves.instanceColor.needsUpdate = true;
          if (view) {
            branch.instanceMatrix.clearUpdateRanges();
            leaves.instanceMatrix.clearUpdateRanges();
            leaves.instanceColor.clearUpdateRanges();
            branch.instanceMatrix.addUpdateRange(0,branch.count*16);
            leaves.instanceMatrix.addUpdateRange(0,leaves.count*16);
            leaves.instanceColor.addUpdateRange(0,leaves.count*3);
          } else {
            branch.computeBoundingSphere();
            leaves.computeBoundingSphere();
          }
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
    for (const { sp, near, far } of entries) {
      targetColor.set(key === 'autumn' ? sp.autumn : sp.green);
      if (key === 'spring') {
        if (sp.spring) targetColor.set(sp.spring);
        else targetColor.lerp(springTint, .22);
      }
      for (const { leaves } of [near, far]) {
        const leaf = leaves.material;
        leaves.visible = coverage > .009;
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

  return { group, update: renderView ? undefined : update, attach, setSeason, setQuality, count: entries.reduce((count, entry) => count + entry.list.length, 0), kinds };
}

// 把简化树的枝干投影和叶簇烘成两张透明贴图，远处每棵树只画少量三角形。
function treeImpostor(tree, leafMap) {
  const size = 256;
  const bounds = tree.branches.boundingBox.clone().union(tree.leaves.boundingBox);
  const radius = Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x), Math.abs(bounds.min.z), Math.abs(bounds.max.z)) * 1.06;
  const bottom = Math.min(0, bounds.min.y);
  const height = (bounds.max.y - bottom) * 1.03;
  const yOf = y => (1 - (y - bottom) / height) * size;
  const xOf = x => (x / (radius * 2) + .5) * size;
  function texture(paint) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    paint(canvas.getContext('2d'));
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }
  const bark = texture(ctx => {
    const { index, attributes: { position } } = tree.branches;
    ctx.fillStyle = '#ddd';
    for (let i = 0; i < index.count; i += 3) {
      ctx.beginPath();
      for (let j = 0; j < 3; j++) {
        const v = index.getX(i + j), x = xOf(position.getX(v)), y = yOf(position.getY(v));
        if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.fill();
    }
  });
  const atlas = document.createElement('canvas');
  atlas.width = size * 2;
  atlas.height = size;
  const ctx = atlas.getContext('2d');
  const { position } = tree.leaves.attributes;
  const rand = mulberry(348);
  const clusters = [];
  // ez-tree 双面叶簇每 8 个顶点共用同一个中心。
  for (let i = 0; i < position.count; i += 8) {
    const a = i, b = i + 2;
    clusters.push({
      x: (position.getX(a) + position.getX(b)) * .5,
      y: (position.getY(a) + position.getY(b)) * .5,
      z: (position.getZ(a) + position.getZ(b)) * .5,
      radius: (22 + rand() * 23) * (2.7 / Math.max(2.7, radius)),
      angle: rand() * Math.PI * 2,
    });
  }
  // 侧视和俯视均从三维叶簇重新投影，俯视图保留真实的 X/Z 冠幅。
  for (const overhead of [false, true]) {
    const start = overhead ? size : 0;
    ctx.save();
    ctx.beginPath();
    ctx.rect(start + 2, 2, size - 4, size - 4);
    ctx.clip();
    const sorted = clusters.slice().sort((a, b) => overhead ? a.y - b.y : a.z - b.z);
    for (const cluster of sorted) {
      const w = cluster.radius;
      const x = xOf(cluster.x), y = overhead ? xOf(cluster.z) : yOf(cluster.y);
      ctx.save();
      ctx.translate(start + x, y);
      ctx.rotate(cluster.angle);
      ctx.drawImage(leafMap.image, -w, -w, w * 2, w * 2);
      ctx.restore();
    }
    ctx.restore();
  }
  const leaves = new THREE.CanvasTexture(atlas);
  leaves.colorSpace = THREE.SRGBColorSpace;
  leaves.anisotropy = 2;
  const side = new THREE.PlaneGeometry(radius * 2, height).translate(0, bottom + height / 2, 0);
  const cross = side.clone().rotateY(Math.PI / 2);
  const branches = mergeGeometries([side, cross]);
  const top = new THREE.PlaneGeometry(radius * 2, radius * 2).rotateX(-Math.PI / 2)
    .translate(0, bottom + height * .72, 0);
  for (const [face, plane] of [side, cross, top].entries()) {
    const { uv } = plane.attributes;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + Number(face === 2)) * .5);
    plane.setAttribute('aTreeFace', new THREE.Float32BufferAttribute(new Float32Array(uv.count).fill(face), 1));
  }
  const canopy = mergeGeometries([side, cross, top]);
  side.dispose(); cross.dispose(); top.dispose();
  return { branches, leaves, bark, canopy };
}

// 透明叶簇贴图有独立叶片和疏密变化，远近两级都保留透光的空隙。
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
