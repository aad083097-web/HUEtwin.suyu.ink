import { treeDetailBand } from './render-range.mjs';
import * as THREE from 'three';
import { spaceCampusTrees } from './tree-spacing.mjs';
import { TREES } from './pureNatureAssets.js?v=20261211-lakeside';
import { patchMaterial } from './materialFx.js';

const TAU = Math.PI * 2;
const HILL_TREES = ['Pine3', 'Fir1', 'Spruce1', 'Fir3', 'Spruce3', 'Pine3'];
const TREE_CELL = 9;
// 草只能长在“最上层就是这块草坪”的地方：广场石材压在草坪上面时（图书馆广场的草坪是一层垫在石砖下 1.6 厘米的
// 低草坪），再往上长草就会从石板缝里钻出来。留 4 毫米容差只吸收网格之间的共面误差。
const SURFACE_LIMIT = .004;
// 以前这里写死一块矩形（图书馆西南）当"花海"，里面的花密度 ×1.7、还优先种花。
// 一是这块矩形和模型里真正的花海网格（x -128..-60, z 130..246）完全对不上，
// 二是草地就在矩形边上被切成"一边有花一边没有"的两块。现在取消这个特殊区域：
// 全校园的草地按同一套规则长野花，没有"只在某一块开花"。
// 情人坡与思政亭所在的北侧起伏区。高度限制把山脚道路和平地留给校园原有树种。
const onConiferHill = (x, z, ground) => x >= -122 && x <= 145 && z >= -648 && z <= -436 && ground > 4;
const GREENS = {
  Pine3: '#536b34',
  Fir1: '#467543', Fir3: '#41653c', Spruce1: '#466b40', Spruce3: '#3d6649',
};
const DECOR_COLORS = { Boulder1: '#6f6b60', Stone2: '#7d786c', Pebble: '#8a8578' };

function hash(i, j, seed = 0) {
  let h = Math.imul(i + seed, 0x9e3779b1) ^ Math.imul(j - seed, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function makeBatches(group, parts, capacity, cast = false, cull = false) {
  return parts.map(({ geometry, material, tinted }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.count = 0;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.frustumCulled = cull;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return { mesh, tinted };
  });
}

// Fade at the instance origin, so nearby clumps remain fixed as the camera moves.
export function fadeWithDistance(material, limits, wind, growth, dry) {
  const compile = material.onBeforeCompile;
  const cacheKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    shader.uniforms.plantRange = { value: limits };
    if(wind) shader.uniforms.plantWind=wind;
    if(growth) shader.uniforms.plantGrowth=growth;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 plantRange;' + (wind ? '\nuniform vec3 plantWind;' : '') + (growth ? '\nuniform float plantGrowth;' : ''))
      .replace('#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        vec3 plantOrigin = (modelMatrix * instanceMatrix[3]).xyz;
        float range = distance(cameraPosition, plantOrigin);
        float incoming = plantRange.y > 0.0 ? smoothstep(plantRange.x, plantRange.y, range) : 1.0;
        float outgoing = 1.0 - smoothstep(plantRange.z, plantRange.w, range);
        ${wind ? `
        // 把校园坐标中的统一风向转换到每株随机旋转后的局部坐标。
        vec2 gp = instanceMatrix[3].xz;
        float gust = .62 * sin(plantWind.x * 2.1 - dot(gp, vec2(.16,.087)))
                   + .38 * sin(plantWind.x * 4.2 - dot(gp, vec2(.29,-.22)));
        vec3 direction = vec3(.88,0.,.48);
        vec2 localWind = vec2(dot(direction, normalize(instanceMatrix[0].xyz)),
                              dot(direction, normalize(instanceMatrix[2].xyz)));
        float tip = max(0., transformed.y);
        transformed.xz += localWind * tip * smoothstep(0.,.28,tip) * (.2+gust) * plantWind.y
                       * (1.-smoothstep(35.,70.,range*plantWind.z));
        ` : ''}
        transformed *= incoming * outgoing${growth ? ' * plantGrowth' : ''};
      `);
    if (dry) shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      #ifndef IS_GRASS
        diffuseColor.rgb = fxGrassTint(diffuseColor.rgb);
      #endif
    `);
  };
  material.customProgramCacheKey = () => cacheKey + (wind ? '-plant-wind' : '-plant-distance') + (growth ? '-season' : '') + (dry ? '-dry' : '');
}

function addInstance(batches, matrix, color) {
  for (const { mesh, tinted } of batches) {
    const i = mesh.count++;
    mesh.setMatrixAt(i, matrix);
    if (tinted) mesh.setColorAt(i, color);
  }
}

function upload(batches) {
  for (const { mesh } of batches) {
    if (mesh.count) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (mesh.frustumCulled) mesh.computeBoundingSphere();
    }
  }
}

export function createPureNaturePlants(assets, data, groundAt, surfaceAt, waterAt, blockedAt, plazaLawn) {
  const group = new THREE.Group();
  group.name = 'Pure Nature · 全校植被与自然景观';
  const treePoints = Object.fromEntries(TREES.map(name => [name, []]));
  const axis = new THREE.Vector3(0, 1, 0), rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3(), position = new THREE.Vector3(), color = new THREE.Color();
  const winterTint = new THREE.Color('#62765a');
  const autumnTint = new THREE.Color('#a18b53');
  const campusToLocal = new THREE.Matrix4(), matrix = new THREE.Matrix4();
  const campusTrees = { species: data.species, trees: [] };
  const hillTreeRows = [];
  const broadType = data.species.indexOf('broad');
  let season = 'summer', quality = 1;

  const sizes = Object.fromEntries(TREES.map(name => [name, assets.meshes[name].bounds.getSize(new THREE.Vector3())]));
  const cells = new Map();
  const cellKey = (i, j) => i + ':' + j;
  const treeCell = coordinate => Math.floor(coordinate / TREE_CELL);
  const extents = new THREE.Box2();
  const location = new THREE.Vector2();

  function registerTree(x, z, originalBroad) {
    const key = cellKey(treeCell(x), treeCell(z));
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({ x, z, originalBroad });
  }

  function putTree(x, z, floor, width, height, name, r, value) {
    const row = [x, z, floor, width, height, broadType];
    hillTreeRows.push(row);
    const fit = sizes[name];
    const spread = width / Math.max(fit.x, fit.z);
    scale.set(spread, height / fit.y, spread);
    position.set(x, floor - .06, z);
    rotation.setFromAxisAngle(axis, r * TAU);
    treePoints[name].push({
      pos: position.clone(), transform: new THREE.Matrix4().compose(position, rotation, scale),
      value, row,
    });
    return row;
  }

  for (const [index, row] of data.trees.entries()) {
    const [x, z, y, w, h, type, referenceGround = 1.8] = row;
    const ground = groundAt(x, z);
    if (type === broadType && onConiferHill(x, z, ground)) {
      const r = hash(index, 517, 29);
      const name = HILL_TREES[Math.floor(r * HILL_TREES.length)];
      const height = THREE.MathUtils.clamp((y + h - referenceGround) * 1.1, 6, 9.8);
      const width = THREE.MathUtils.clamp(w * .85, height * .40, height);
      putTree(x, z, ground, width, height, name, r, .88 + hash(index, 11, 17) * .18);
    } else {
      campusTrees.trees.push(row);
    }
    if (data.species[type] === 'bush') continue;
    registerTree(x, z, type === broadType);
    extents.expandByPoint(location.set(x, z));
  }

  function forestGap(x, z) {
    const cx = treeCell(x), cz = treeCell(z);
    let neighbors = 0;
    for (let i = cx - 3; i <= cx + 3; i++) {
      for (let j = cz - 3; j <= cz + 3; j++) {
        for (const tree of cells.get(cellKey(i, j)) ?? []) {
          const distance = (tree.x - x) ** 2 + (tree.z - z) ** 2;
          if (distance < 4.3 ** 2) return false;
          if (tree.originalBroad && distance < 24 ** 2) neighbors++;
        }
      }
    }
    return neighbors >= 2;
  }

  const treeStep = 6.5;
  const infill = [];
  for (let i = Math.floor(extents.min.x / treeStep); i <= Math.ceil(extents.max.x / treeStep); i++) {
    for (let j = Math.floor(extents.min.y / treeStep); j <= Math.ceil(extents.max.y / treeStep); j++) {
      const r = hash(i, j, 181);
      if (r < .37) continue;
      const x = (i + .15 + hash(i, j, 53) * .7) * treeStep;
      const z = (j + .15 + hash(i, j, 97) * .7) * treeStep;
      if (x > -210 && x < -120 && z > 231 && z < 393) continue;
      if (x > -20 && x < 38 && z > 412 && z < 524) continue;
      if (!forestGap(x, z)) continue;
      const floor = safeSurface(x, z, 2.15);
      if (floor === undefined) continue;
      const variety = hash(i, j, 71);
      const name = HILL_TREES[Math.floor(variety * HILL_TREES.length)];
      const height = 5.8 + hash(i, j, 13) * 2.7;
      const width = height * (.57 + variety * .19);
      if (onConiferHill(x, z, floor)) {
        infill.push(putTree(x, z, floor, width, height, name, r, .88 + variety * .20));
      } else {
        const row = [x, z, floor, width, height / 1.1, broadType, floor];
        campusTrees.trees.push(row);
        infill.push(row);
      }
      registerTree(x, z, false);
    }
  }

  const retained = new Set(spaceCampusTrees([...campusTrees.trees, ...hillTreeRows], data.species.indexOf('bush')));
  campusTrees.trees = campusTrees.trees.filter(row => retained.has(row));
  const trees = TREES.flatMap(name => {
    const points = treePoints[name].filter(point => retained.has(point.row));
    if (!points.length) return [];
    const asset = assets.meshes[name];
    return [{
      name, points,
      near: makeBatches(group, asset.near, points.length, true, true),
      middle: makeBatches(group, asset.middle, points.length, true, true),
      far: makeBatches(group, asset.far, points.length, false, true),
    }];
  });

  const decorationFade = new THREE.Vector4(), pebbleFade = new THREE.Vector4();
  const decorations = Object.fromEntries(Object.entries(DECOR_COLORS).map(([name, color])=>{
    const asset = assets.meshes[name === 'Pebble' ? 'Stone2' : name];
    const parts = asset.middle.map(part=>{
      const material=part.material.clone();
      delete material.userData.fxPatched;
      patchMaterial(material);
      material.color.set(color);
      fadeWithDistance(material,name==='Pebble'?pebbleFade:decorationFade);
      return {...part,material,tinted:false};
    });
    const batches=makeBatches(group,parts,name==='Pebble'?1600:3000);
    for (const {mesh} of batches) mesh.name='Pure Nature · '+name;
    return [name,batches];
  }));
  const groups = Object.values(decorations).flat();
  const p = new THREE.Vector3(), previous = new THREE.Vector3(Infinity, 0, 0);
  const hillTrees = trees.reduce((count, tree) => count + tree.points.length, 0);
  const stats = { trees: campusTrees.trees.length + hillTrees, campusTrees: campusTrees.trees.length,
    hillTrees, newTrees: infill.filter(row => retained.has(row)).length, flowers: 0, ferns: 0, shrubs: 0, reeds: 0, rocks: 0, pebbles: 0, bloomSlots: 0, plantingSlots: 0 };

  function safeSurface(x, z, clearance) {
    const y = groundAt(x, z);
    if (y === undefined || plazaLawn(x,z)!==undefined || waterAt(x, z) !== undefined) return;
    const diag = clearance * Math.SQRT1_2;
    for (const [dx, dz] of [[0, 0], [clearance, 0], [-clearance, 0], [0, clearance], [0, -clearance],
      [diag, diag], [diag, -diag], [-diag, diag], [-diag, -diag]]) {
      const tx = x + dx, tz = z + dz;
      const ground = groundAt(tx, tz);
      if (ground === undefined || Math.abs(ground - y) > .57 || plazaLawn(tx,tz)!==undefined ||
          (surfaceAt(tx, tz) ?? ground) - ground > SURFACE_LIMIT || blockedAt(tx, tz, ground) ||
          waterAt(tx, tz) !== undefined) return;
    }
    return y;
  }

  function setTreeTransforms() {
    const nearRadius=[12,18,25][quality];
    const midRadius=[34,52,78][quality];
    for (const { name, points, near, middle, far } of trees) {
      const batches = [...near, ...middle, ...far];
      for (const { mesh } of batches) mesh.count = 0;
      for (const point of points) {
        const {pos,transform,value}=point;
        const range=pos.distanceToSquared(p);
        point.level=treeDetailBand(range,nearRadius,midRadius,point.level);
        const target=point.level===0?near:point.level===1?middle:far;
        color.set(GREENS[name]);
        if (season === 'autumn') color.lerp(autumnTint, .62);
        if (season === 'winter') color.lerp(winterTint, .42);
        color.multiplyScalar(value);
        addInstance(target, transform, color);
      }
      upload(batches);
    }
  }

  function put(name, x, y, z, factor, r) {
    const batches = decorations[name];
    if (batches[0].mesh.count >= batches[0].mesh.instanceMatrix.count) return false;
    position.set(x, y - .014, z);
    const s = factor * (.72 + .56 * r);
    scale.setScalar(s);
    rotation.setFromAxisAngle(axis, r * TAU);
    matrix.compose(position, rotation, scale);
    addInstance(batches, matrix, color);
    return true;
  }

  const decorationCache = new Map();
  let modelScale = 1;

  function detailAt(i, j, step) {
    const key = step+':'+cellKey(i, j);
    if (decorationCache.has(key)) return decorationCache.get(key);
    const a = hash(i, j, 73), b = hash(i, j, 9);
    const x = (i + a) * step, z = (j + b) * step;
    const y = hash(i,j,110) > .94 ? safeSurface(x,z,1) : undefined;
    const point = y === undefined ? null :
      { x, y, z, kind: a > .58 ? 'Boulder1' : 'Stone2', factor: a > .58 ? .24 : .18, shade:b, stat:'rocks' };
    decorationCache.set(key, point);
    return point;
  }

  function pebbleAt(i,j,step) {
    const key='pebble:'+cellKey(i,j);
    if (decorationCache.has(key)) return decorationCache.get(key);
    const a=hash(i,j,159),b=hash(i,j,211),r=hash(i,j,83);
    const x=(i+a)*step,z=(j+b)*step;
    const y=r>.47?safeSurface(x,z,.19):undefined;
    const point=y===undefined?null:{x,y,z,kind:'Pebble',factor:.052+.092*a,shade:b,stat:'pebbles'};
    decorationCache.set(key,point);
    return point;
  }

  function fill(radius, inner, step, getPoint) {
    // Reserve a small off-screen band so grass is present when it begins to grow into view.
    const radius2 = (radius + 7) ** 2, inner2 = Math.max(0, inner - 7) ** 2;
    const reach = radius + 7, cellReach2 = (reach + step * .75) ** 2;
    for (let i = Math.floor((p.x - reach) / step); i <= Math.ceil((p.x + reach) / step); i++) {
      const dx2 = (p.x - (i + .5) * step) ** 2;
      for (let j = Math.floor((p.z - reach) / step); j <= Math.ceil((p.z + reach) / step); j++) {
        const cellDistance = dx2 + (p.z - (j + .5) * step) ** 2;
        if (cellDistance > cellReach2) continue;
        const point = getPoint(i, j, step);
        if (!point) continue;
        const { x, y, z, kind, factor, shade, stat } = point;
        const distance = (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2;
        if (distance < inner2 || distance > radius2) continue;
        if (put(kind,x,y,z,factor,shade)) stats[stat]++;
      }
    }
  }

  function setDecorations() {
    for (const { mesh } of groups) mesh.count = 0;
    Object.assign(stats, { flowers: 0, ferns: 0, shrubs: 0, reeds: 0, rocks: 0, pebbles: 0, bloomSlots: 0, plantingSlots: 0 });
    const range = [1.05, 1.2, 1.4][quality];
    const altitude = p.y - (groundAt(p.x, p.z) ?? 2);
    const decorationRadius = 92 * range;
    decorationFade.set(0,0,.72*decorationRadius*modelScale,decorationRadius*modelScale);
    if (altitude<decorationRadius+8) fill(decorationRadius,0,9.2,detailAt);
    const pebbleRadius=[34,45,58][quality];
    pebbleFade.set(0,0,pebbleRadius*.70,pebbleRadius).multiplyScalar(modelScale);
    if (altitude<pebbleRadius) fill(pebbleRadius,0,4.4,pebbleAt);
    upload(groups);
  }

  function update(cameraPosition) {
    p.copy(cameraPosition).applyMatrix4(campusToLocal);
    if (p.distanceToSquared(previous) < 7 ** 2) return;
    previous.copy(p);
    setTreeTransforms();
    setDecorations();
  }

  return {
    group, stats, campusTrees, update,
    woodlandTrees: [...retained],
    attach(model) {
      group.position.copy(model.position);
      group.scale.copy(model.scale);
      modelScale = model.scale.x;
      group.updateMatrixWorld(true);
      campusToLocal.copy(group.matrixWorld).invert();
      previous.x = Infinity;
    },
    setQuality(level) { quality = level; previous.x = Infinity; },
    setSeason(next) {
      const changed=next!==season;
      season=next;
      if (changed) previous.x=Infinity;
      return changed;
    },
  };
}
