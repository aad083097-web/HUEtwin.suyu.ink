import * as THREE from 'three';
import { TREES, GRASSES, DETAILS } from './pureNatureAssets.js';
import { patchMaterial } from './materialFx.js';

const TAU = Math.PI * 2;
const HILL_TREES = ['Pine3', 'Fir1', 'Spruce1', 'Fir3', 'Spruce3', 'Pine3'];
const TREE_CELL = 9;
// 草只能长在“最上层就是这块草坪”的地方：广场石材压在草坪上面时（图书馆广场的草坪是一层垫在石砖下 1.6 厘米的
// 低草坪），再往上长草就会从石板缝里钻出来。留 4 毫米容差只吸收网格之间的共面误差。
const SURFACE_LIMIT = .004;
const isMeadow = (x, z) => x > -225 && x < -104 && z > 210 && z < 413;
// 情人坡与思政亭所在的北侧起伏区。高度限制把山脚道路和平地留给校园原有树种。
const onConiferHill = (x, z, ground) => x >= -122 && x <= 145 && z >= -648 && z <= -436 && ground > 4;
const GREENS = {
  Pine3: '#536b34',
  Fir1: '#467543', Fir3: '#41653c', Spruce1: '#466b40', Spruce3: '#3d6649',
};
const DECOR_COLORS = {
  Grass1: '#6d8947', Grass2: '#718f48', Grass3: '#77944a', GrassMountain1: '#698645',
  GroundShrub: '#688545', Fern1: '#71974e', Fern2: '#648944', Lupin1: '#e8e1ed', Reeds: '#c0cb9c',
};

function hash(i, j, seed = 0) {
  let h = Math.imul(i + seed, 0x9e3779b1) ^ Math.imul(j - seed, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function makeBatches(group, parts, capacity, cast = false) {
  return parts.map(({ geometry, material, tinted }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.count = 0;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return { mesh, tinted };
  });
}

// Fade at the instance origin, so nearby clumps remain fixed as the camera moves.
function fadeWithDistance(material, limits, wind) {
  const compile = material.onBeforeCompile;
  const cacheKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    shader.uniforms.plantRange = { value: limits };
    if(wind) shader.uniforms.plantWind=wind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 plantRange;' + (wind ? '\nuniform vec3 plantWind;' : ''))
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
        transformed *= incoming * outgoing;
      `);
  };
  material.customProgramCacheKey = () => cacheKey + (wind ? '-plant-wind' : '-plant-distance');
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
    }
  }
}

export function createPureNaturePlants(assets, data, groundAt, surfaceAt, waterAt, blockedAt) {
  const group = new THREE.Group();
  group.name = 'Pure Nature · 全校植被与自然景观';
  const treePoints = Object.fromEntries(TREES.map(name => [name, []]));
  const axis = new THREE.Vector3(0, 1, 0), rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3(), position = new THREE.Vector3(), color = new THREE.Color();
  const winterTint = new THREE.Color('#62765a');
  const campusToLocal = new THREE.Matrix4(), matrix = new THREE.Matrix4();
  const campusTrees = { species: data.species, trees: [] };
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
    const fit = sizes[name];
    const spread = width / Math.max(fit.x, fit.z);
    scale.set(spread, height / fit.y, spread);
    position.set(x, floor - .06, z);
    rotation.setFromAxisAngle(axis, r * TAU);
    treePoints[name].push({
      pos: position.clone(), transform: new THREE.Matrix4().compose(position, rotation, scale),
      value,
    });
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
  let infill = 0;
  for (let i = Math.floor(extents.min.x / treeStep); i <= Math.ceil(extents.max.x / treeStep); i++) {
    for (let j = Math.floor(extents.min.y / treeStep); j <= Math.ceil(extents.max.y / treeStep); j++) {
      const r = hash(i, j, 181);
      if (r < .37) continue;
      const x = (i + .15 + hash(i, j, 53) * .7) * treeStep;
      const z = (j + .15 + hash(i, j, 97) * .7) * treeStep;
      if (x > -210 && x < -120 && z > 231 && z < 393) continue;
      if (!forestGap(x, z)) continue;
      const floor = safeSurface(x, z, 2.15);
      if (floor === undefined) continue;
      const variety = hash(i, j, 71);
      const name = HILL_TREES[Math.floor(variety * HILL_TREES.length)];
      const height = 5.8 + hash(i, j, 13) * 2.7;
      const width = height * (.57 + variety * .19);
      if (onConiferHill(x, z, floor)) {
        putTree(x, z, floor, width, height, name, r, .88 + variety * .20);
      } else {
        campusTrees.trees.push([x, z, floor, width, height / 1.1, broadType, floor]);
      }
      registerTree(x, z, false);
      infill++;
    }
  }

  const trees = TREES.flatMap(name => {
    const points = treePoints[name];
    if (!points.length) return [];
    const asset = assets.meshes[name];
    return [{
      name, points,
      near: makeBatches(group, asset.near, points.length, true),
      middle: makeBatches(group, asset.middle, points.length),
      far: makeBatches(group, asset.far, points.length),
    }];
  });

  const grassBands = [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()];
  const decorationFade = new THREE.Vector4();
  const wind={value:new THREE.Vector3()};
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let lastWind=-Infinity, nearPlants=false;
  const small = [...GRASSES, ...DETAILS, 'GroundShrub', 'GrassHorizon'];
  const decorations = Object.fromEntries(small.map(name => {
    const alias = name === 'GroundShrub' ? 'Bush2' : name === 'GrassHorizon' ? 'GrassMountain1' : name;
    const asset = assets.meshes[alias];
    // Using the source LOD2 for rocks avoids high-poly rocks making repeated draw passes expensive.
    const parts = alias !== name
      ? asset.middle.map(part => ({ ...part, tinted: false, material: part.material.clone() }))
      : asset.middle;
    if (alias !== name) {
      for (const { material } of parts) {
        delete material.userData.fxPatched;
        patchMaterial(material, 'foliage');
      }
    }
    const band = name === 'GrassHorizon' ? 2 : name === 'GrassMountain1' ? 1 : GRASSES.includes(name) ? 0 : -1;
    const capacity = band > 0 ? 6800 : band === 0 ? 3200 : 3000;
    const batches = makeBatches(group, parts, capacity);
    for (const { mesh } of batches) {
      mesh.material.color.set(DECOR_COLORS[name === 'GrassHorizon' ? 'GrassMountain1' : name] || '#ffffff');
      fadeWithDistance(mesh.material, grassBands[band] ?? decorationFade,
        band>=0||name==='Daisy'||name==='Lupin1'||name==='Reeds'?wind:null);
    }
    return [name, batches];
  }));
  const groups = Object.values(decorations).flat();
  const p = new THREE.Vector3(), previous = new THREE.Vector3(Infinity, 0, 0);
  const hillTrees = trees.reduce((count, tree) => count + tree.points.length, 0);
  const stats = { trees: campusTrees.trees.length + hillTrees, campusTrees: campusTrees.trees.length,
    hillTrees, newTrees: infill, grass: 0, flowers: 0, ferns: 0, shrubs: 0, reeds: 0, rocks: 0 };

  function safeSurface(x, z, clearance) {
    const y = groundAt(x, z);
    if (y === undefined || waterAt(x, z) !== undefined) return;
    const diag = clearance * Math.SQRT1_2;
    for (const [dx, dz] of [[0, 0], [clearance, 0], [-clearance, 0], [0, clearance], [0, -clearance],
      [diag, diag], [diag, -diag], [-diag, diag], [-diag, -diag]]) {
      const tx = x + dx, tz = z + dz;
      const ground = groundAt(tx, tz);
      if (ground === undefined || Math.abs(ground - y) > .57 ||
          (surfaceAt(tx, tz) ?? ground) - ground > SURFACE_LIMIT || blockedAt(tx, tz, ground) ||
          waterAt(tx, tz) !== undefined) return;
    }
    return y;
  }

  function setTreeTransforms() {
    const nearRadius = [13, 20, 28][quality], midRadius = [32, 57, 80][quality];
    for (const { name, points, near, middle, far } of trees) {
      const batches = [...near, ...middle, ...far];
      for (const { mesh } of batches) mesh.count = 0;
      for (const { pos, transform, value } of points) {
        const range = pos.distanceToSquared(p);
        const target = range < nearRadius ** 2 ? near : range < midRadius ** 2 ? middle : far;
        color.set(GREENS[name]);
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
    const spread = name === 'GrassHorizon' ? 1.5 : name === 'GrassMountain1' ? 1.3 : 1;
    const heightScale = spread > 1 ? .84 : 1;
    scale.set(s * spread, s * heightScale, s * spread);
    rotation.setFromAxisAngle(axis, r * TAU);
    matrix.compose(position, rotation, scale);
    addInstance(batches, matrix, color);
    return true;
  }

  const grassCache = new Map();
  const decorationCache = new Map();
  const shoreOffsets = [[4.4, 0], [-4.4, 0], [0, 4.4], [0, -4.4], [3.1, 3.1], [-3.1, -3.1],
    [7.6, 0], [-7.6, 0], [0, 7.6], [0, -7.6]];
  let modelScale = 1;

  function canGrow(x, z, y) {
    return y !== undefined && (surfaceAt(x, z) ?? y) - y <= SURFACE_LIMIT &&
      !blockedAt(x, z, y) && waterAt(x, z) === undefined;
  }

  function grassAt(i, j, step, tier) {
    const key = step + ':' + tier + ':' + i + ':' + j;
    if (grassCache.has(key)) return grassCache.get(key);
    const a = hash(i, j, 41 + tier), b = hash(i, j, 19 + tier), r = hash(i, j);
    const x = (i + .1 + a * .8) * step, z = (j + .1 + b * .8) * step;
    const y = groundAt(x, z);
    let point = null;
    if (canGrow(x, z, y)) {
      const kind = tier === 2 ? 'GrassHorizon' : tier === 1 ? 'GrassMountain1' : GRASSES[Math.floor(r * 3)];
      const factor = [1.27, 1.42, 1.50][tier] * (isMeadow(x, z) ? 1.13 : 1);
      point = { x, y, z, kind, factor, shade: b };
    }
    grassCache.set(key, point);
    return point;
  }

  function detailAt(i, j, step) {
    const key = cellKey(i, j);
    if (decorationCache.has(key)) return decorationCache.get(key);
    const a = hash(i, j, 73), b = hash(i, j, 9), r = hash(i, j, 110);
    const x = (i + a) * step, z = (j + b) * step;
    const meadow = isMeadow(x, z);
    const water = waterAt(x, z);
    let point = null;
    if (water) {
      if (water.bank < 2.45 && r > .42) point = { x, y: water.height - .13, z, kind: 'Reeds', factor: 1.62, stat: 'reeds', shade: b };
    } else {
      const shore = shoreOffsets.some(([dx, dz]) => waterAt(x + dx, z + dz) !== undefined);
      const rock = r > .975, shrub = !meadow && r > .932 && !rock;
      if (r >= (meadow ? .24 : .58) || (shore && r > .30)) {
        const y = safeSurface(x, z, rock ? 1.0 : shrub ? .78 : .46);
        if (y !== undefined) {
          let kind, factor, stat;
          if (rock) {
            kind = a > .58 ? 'Boulder1' : 'Stone2';
            factor = a > .58 ? .65 : .27;
            stat = 'rocks';
          } else if (shore) {
            kind = 'Reeds'; factor = 1.25; stat = 'reeds';
          } else if (shrub) {
            kind = 'GroundShrub'; factor = .43; stat = 'shrubs';
          } else if (meadow || r < .85) {
            kind = a > .52 ? 'Daisy' : 'Lupin1'; factor = meadow ? 1.7 : 1.35; stat = 'flowers';
          } else {
            kind = a > .5 ? 'Fern1' : 'Fern2'; factor = 1.65; stat = 'ferns';
          }
          point = { x, y, z, kind, factor, stat, shade: b };
        }
      }
    }
    decorationCache.set(key, point);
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
        if (!point || (season === 'winter' && point.stat !== 'rocks')) continue;
        const { x, y, z, kind, factor, shade, stat = 'grass' } = point;
        const distance = (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2;
        if (distance < inner2 || distance > radius2) continue;
        if (put(kind, x, y, z, factor, shade)) stats[stat]++;
      }
    }
  }

  function setDecorations() {
    for (const { mesh } of groups) mesh.count = 0;
    Object.assign(stats, { grass: 0, flowers: 0, ferns: 0, shrubs: 0, reeds: 0, rocks: 0 });
    const bands = [[0, 0, 15, 25], [14, 24, 43, 61], [42, 60, 85, 116]];
    const steps = [[1.13, 1.97, 3.9], [.83, 1.58, 3.42], [.70, 1.43, 3.05]][quality];
    const altitude = p.y - (groundAt(p.x, p.z) ?? 2);
    if (season !== 'winter') {
      for (const [tier, band] of bands.entries()) {
        grassBands[tier].fromArray(band).multiplyScalar(modelScale);
        if (altitude < band[3] + 8) fill(band[3], band[0], steps[tier], (i, j, step) => grassAt(i, j, step, tier));
      }
    }
    decorationFade.set(0, 0, 116 * modelScale, 150 * modelScale);
    if (altitude < 158) fill(150, 0, 5.4, detailAt);
    nearPlants=altitude<34&&(stats.grass+stats.flowers+stats.reeds)>0;
    if (grassCache.size > 200000) grassCache.clear();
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
    tickWind(now, rain) {
      const strength=reducedMotion.matches?0:.48+.24*(rain||0);
      if(!strength) {
        if(!wind.value.y) return false;
        wind.value.y=0;
        return true;
      }
      if(!nearPlants||season==='winter'||now-lastWind<1/24) return false;
      lastWind=now;
      wind.value.set(now,strength,1/modelScale);
      return true;
    },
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
      if (next === season) return false;
      season = next;
      previous.x = Infinity;
      return true;
    },
  };
}
