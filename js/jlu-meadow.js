// JLU Campus 草地渲染方式移植（game/world/meadow.gd + blade.gdshader）：
// 固定世界网格上的多叶片草簇、按世界坐标哈希落点（相机移动不滑动）、风浪由
// 大尺度阵风 + 小尺度波纹驱动、顶点色由叶根深绿过渡到叶尖亮黄绿，并加背光透光。
// 草地分三层 LOD（近 / 中 / 远）铺到远处，层间用着色器按相机距离平滑放大/淡出：
// 最远先以贴近草坪的颜色铺底，走近后颜色自然加深，避免硬边、斑点与“远处秃地”。
// 密度按四档分档：流畅约 60%、均衡约 80%、高画质/电影满铺；手机端叶片/半径更省。
import * as THREE from 'three';
import { tierOf } from './quality-tiers.mjs';

const TAU = Math.PI * 2;
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
function hash2(ix, iz) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** JLU meadow.gd tuft() 的细草簇：每丛若干片带高度的三角草叶；中/远景加宽叶片保证远处仍有草量感 */
function tuftGeometry(bladeCount = 10, widthScale = 1, heightScale = 1) {
  const positions = [], colors = [], indices = [], tips = [];
  const rand = rng(6310);
  const baseColor = new THREE.Color(.018, .060, .014), tipColor = new THREE.Color(.205, .46, .075);
  for (let b = 0; b < bladeCount; b++) {
    const theta = rand() * TAU;
    const dx = Math.sin(theta), dz = Math.cos(theta);
    const ox = (rand() - .5) * .28, oz = (rand() - .5) * .28;
    const h = (.16 + rand() * .28) * heightScale;
    const width = (.0075 + rand() * .0065) * widthScale;
    const side = { x: dz * width, z: -dx * width };
    const lean = rand() * .14 + .06;
    const tint = rand();
    const midY = h * .56, midLean = lean * .32;
    const tipX = ox + dx * lean * 1.6, tipZ = oz + dz * lean * 1.6;
    const ox2 = ox + dx * midLean, oz2 = oz + dz * midLean;
    const k = positions.length / 3;
    const pts = [
      [ox - side.x, 0, oz - side.z, 0],
      [ox + side.x, 0, oz + side.z, 0],
      [ox2 - side.x * .72, midY, oz2 - side.z * .72, .56],
      [ox2 + side.x * .72, midY, oz2 + side.z * .72, .56],
      [tipX, h, tipZ, 1],
    ];
    for (const [x, y, z, t] of pts) {
      positions.push(x, y, z);
      tips.push(t);
      const c = baseColor.clone().lerp(tipColor, Math.pow(t, .8) * (.8 + .25 * tint));
      colors.push(c.r, c.g, c.b);
    }
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('aTip', new THREE.Float32BufferAttribute(tips, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .2, 0), .62);
  return g;
}

// 各档近景草簇覆盖半径 / 网格步距（越大越密）：[radius, step]
import { artMode } from './campus-art.js';
import { fx } from './materialFx.js?v=20261217-jlu17';
const MEADOW_SHAPE = {
  low:       { mobile: [17, .44], desktop: [22, .44] },
  balanced:  { mobile: [19, .40], desktop: [23, .42] },
  high:      { mobile: [20, .42], desktop: [25, .40] },
  uhd: { mobile: [20, .42], desktop: [26, .38] },
};

// 中景 / 远景 LOD 系数（均相对近景的 radius / step）：
// 中景铺到 2.7 倍近景半径、远景铺到 8.4 倍（桌面），手机端收短以保住帧率。
// overlap：后一层从上一层覆盖半径的 72% 处就开始长，保证交接处没有空带。
const LOD = {
  desktop: {
    midR: 2.7, midStep: 3.2, farR: 8.4, farStep: 11, overlap: .72, grow: .22, outerFade: .78,
    blades: [15, 7, 3], width: [1, 1.75, 2.5], height: [1, 1.02, 1.10],
    midSize: [1.15, .55], farSize: [1.90, .75],
  },
  mobile: {
    midR: 2.2, midStep: 3.4, farR: 7.0, farStep: 12, overlap: .72, grow: .22, outerFade: .78,
    blades: [11, 5, 3], width: [1, 1.85, 2.7], height: [1, 1.02, 1.10],
    midSize: [1.20, .55], farSize: [1.95, .75],
  },
};

function shapeListFor(lod, mobile) {
  const list = [];
  for (const [key, byDevice] of Object.entries(MEADOW_SHAPE)) {
    const [r, step] = byDevice[mobile ? 'mobile' : 'desktop'];
    const midR = r * lod.midR;
    const farR = r * lod.farR;
    const innerMid = r * lod.overlap;
    const innerFar = midR * lod.overlap;
    const stepMid = step * lod.midStep;
    const stepFar = step * lod.farStep;
    // 着色器 uMeadowLod = (内圈长入起, 内圈长入止, 外圈淡出起, 外圈淡出止)
    list.push({
      key,
      nearR: r, nearStep: step,
      midR, innerMid, midStep: stepMid,
      farR, innerFar, farStep: stepFar,
      nearLod: [-1, -.5, r * lod.outerFade, r],
      midLod: [innerMid, innerMid + r * lod.grow, midR * lod.outerFade, midR],
      farLod: [innerFar, innerFar + midR * lod.grow, farR * lod.outerFade, farR],
    });
  }
  return list;
}

function capacityFor(outer, inner, step) {
  return Math.max(64, Math.ceil(Math.PI * Math.max(0, outer * outer - inner * inner) / (step * step) * 1.16 + 128));
}

export function createJluMeadow(heightAt, surfaceAt, waterAt, { mobile = false, blockedAt, lawnAt } = {}) {
  const group = new THREE.Group();
  group.name = 'JLU · 风动草地';
  const lod = LOD[mobile ? 'mobile' : 'desktop'];
  const shapes = shapeListFor(lod, mobile);
  const baseShape = shapes.find(s => s.key === 'balanced') || shapes[0];
  const caps = [
    Math.max(...shapes.map(s => capacityFor(s.nearR, 0, s.nearStep))),
    Math.max(...shapes.map(s => capacityFor(s.midR, s.innerMid, s.midStep))),
    Math.max(...shapes.map(s => capacityFor(s.farR, s.innerFar, s.farStep))),
  ];

  const shared = {
    uJluGrassTime: { value: 0 },
    uJluDay: fx.uDay,
    uGrassCure: fx.uGrassCure, uWinterCover: fx.uWinterCover, uSnow: fx.uSnow,
    uMeadowCam: { value: new THREE.Vector2() },
    uMeadowShade: { value: new THREE.Vector2(baseShape.nearR * .95, baseShape.nearR * 2.8) },
  };

  function makeMaterial(lodUniform) {
    const mat = new THREE.MeshLambertMaterial({
      color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, emissive: 0x000000,
    });
    mat.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, shared, { uCampusArt: artMode, uMeadowLod: lodUniform });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uJluGrassTime;
          uniform float uCampusArt, uGrassCure, uWinterCover, uSnow;
          uniform vec2 uMeadowCam;
          uniform vec2 uMeadowShade;
          uniform vec4 uMeadowLod;
          attribute float aTip;
          varying float vGrassTip;`)
        .replace('#include <color_vertex>', `#include <color_vertex>
          #ifdef USE_INSTANCING
            float mwColorDist = distance(instanceMatrix[3].xz, uMeadowCam);
          #else
            float mwColorDist = 0.0;
          #endif
          // 远处只留柔和的草绿色、压掉叶根的黑影；走近后逐渐恢复原本的深浅层次
          float mwFar = smoothstep(uMeadowShade.x, uMeadowShade.y, mwColorDist);
          vec3 mwFarGreen = mix(vec3(.085, .215, .055), vec3(.190, .400, .120), smoothstep(.05, .85, aTip));
          vColor.rgb = mix(vColor.rgb, mwFarGreen, mwFar * .72);`)
        .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
          vGrassTip = aTip;
          if ((uCampusArt>1.5 && uCampusArt<2.5)) {
            transformed.y *= .84;
            transformed.xz *= 1.12;
            vColor.rgb = mix(vec3(.028,.148,.098),vec3(.48,.74,.17),smoothstep(.28,.58,aTip));
          } else if (uCampusArt > .5) {
            transformed.y *= 1.06;
            transformed.xz *= .94;
            vColor.rgb *= vec3(.96,1.,1.23);
          }
          {
            // 在日漫调色与远景染色之后统一枯黄，积雪压低草丛并盖住叶根。
            float snow = max(uWinterCover,uSnow);
            float tip = smoothstep(.05,.95,aTip);
            vec3 straw = mix(vec3(.20,.113,.036),vec3(.82,.58,.215),tip);
            vColor.rgb = mix(vColor.rgb,straw,smoothstep(.0,.9,uGrassCure));
            transformed.y *= 1.-.81*snow;
            vColor.rgb = mix(vColor.rgb,vec3(.85,.91,.99),smoothstep(.0,.68,snow-.74*tip));
            vec2 mwRoot = vec2(0.0);
            #ifdef USE_INSTANCING
              mwRoot = instanceMatrix[3].xz;
            #endif
            float mwDist = distance(mwRoot, uMeadowCam);
            float mwGrow = smoothstep(uMeadowLod.x, uMeadowLod.y, mwDist);
            float mwKeep = 1.0 - smoothstep(uMeadowLod.z, uMeadowLod.w, mwDist);
            float mwLod = mwGrow * mwKeep;
            transformed *= mwLod;
            float gust = sin(dot(mwRoot, vec2(.74, .31)) + uJluGrassTime * 1.14 + sin(mwRoot.y * .717 - uJluGrassTime * .61));
            float wave = .69 * gust + .36 * sin(dot(mwRoot, vec2(2.42, -.817)) + uJluGrassTime * 2.4 + position.z * 5.0);
            transformed.xz += vec2(.056, -.032) * aTip * (wave * .78 + .25) * mwLod;
          }`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vGrassTip;\nuniform float uJluDay, uWinterCover, uSnow;')
        .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
          // 背光透光：与 JLU blade.gdshader 的 BACKLIGHT 同向的暖绿透光（只在白天）
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.24, 1.0, .47) * .17 * smoothstep(.15, .95, vGrassTip) * uJluDay;
          float frost = smoothstep(.0,.68,max(uSnow,uWinterCover)-.74*smoothstep(.05,.95,vGrassTip));
          totalEmissiveRadiance += vec3(.43,.50,.59)*frost*uJluDay;`);
    };
    mat.customProgramCacheKey = () => 'jlu-meadow-lod';
    return mat;
  }

  const geometries = [
    tuftGeometry(lod.blades[0], lod.width[0], lod.height[0]),
    tuftGeometry(lod.blades[1], lod.width[1], lod.height[1]),
    tuftGeometry(lod.blades[2], lod.width[2], lod.height[2]),
  ];

  const layers = ['near', 'mid', 'far'].map((key, i) => {
    const lodUniform = { value: new THREE.Vector4() };
    const mat = makeMaterial(lodUniform);
    const target = new THREE.InstancedMesh(geometries[i], mat, caps[i]);
    target.name = i === 0 ? 'JLU 草簇' : i === 1 ? 'JLU 草簇 · 中景' : 'JLU 草簇 · 远景';
    target.frustumCulled = true;
    target.count = 0;
    target.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    target.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(caps[i] * 3), 3);
    target.instanceColor.setUsage(THREE.DynamicDrawUsage);
    group.add(target);
    return {
      key, mesh: target, material: mat, lodUniform,
      inner: i === 0 ? 0 : i === 1 ? baseShape.innerMid : baseShape.innerFar,
      outer: i === 0 ? baseShape.nearR : i === 1 ? baseShape.midR : baseShape.farR,
      step: i === 0 ? baseShape.nearStep : i === 1 ? baseShape.midStep : baseShape.farStep,
      rebuildDistance: i === 0 ? (mobile ? 5 : 3.6) : i === 1 ? (mobile ? 8 : 6.5) : (mobile ? 16 : 14),
      lastX: Infinity, lastZ: Infinity, lastBuild: -Infinity, ready: false,
    };
  });
  const material = layers[0].material;

  const pos = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const scaleVec = new THREE.Vector3();
  let density = 1, ready = false;
  let cacheSig = '';
  let activeShape = baseShape;
  const stats = {
    cells: 0, hash: 0, near: 0, ground: 0, water: 0, blocked: 0, surf: 0, plantable: 0, lawn: 0,
    hits: 0, misses: 0, count: 0, nearCount: 0, midCount: 0, farCount: 0, truncated: 0, ms: 0,
  };
  const groundCache = new Map();

  function groundAt(layerIndex, i, j, x, z) {
    const key = ((i + 32768) * 65536 + (j + 32768)) * 4 + layerIndex;
    let value = groundCache.get(key);
    if (value !== undefined) { stats.hits++; return value; }
    stats.misses++;
    const g = heightAt(x, z);
    let out = NaN;
    if (g !== undefined) {
      stats.ground++;
      if (waterAt?.(x, z) !== undefined) stats.water++;
      else if (blockedAt?.(x, z, g)) stats.blocked++;
      else {
        const surf = surfaceAt?.(x, z);
        if (surf !== undefined && surf - g > .10) stats.surf++;
        else if (lawnAt && lawnAt(x, z) === undefined && (surf ?? g) > g + .08) stats.lawn++;
        else { stats.plantable++; out = g; }
      }
    }
    groundCache.set(key, out);
    return out;
  }

  function rebuildLayer(layerIndex) {
    const startedAt = performance.now();
    const layer = layers[layerIndex];
    const { inner, outer, step, mesh: target } = layer;
    const keep = layerIndex === 0 ? Math.min(1, .45 + .55 * density) : Math.min(1, .32 + .68 * density);
    const r2 = outer * outer, inner2 = inner * inner;
    const minI = Math.floor((pos.x - outer) / step), maxI = Math.ceil((pos.x + outer) / step);
    const minJ = Math.floor((pos.z - outer) / step), maxJ = Math.ceil((pos.z + outer) / step);
    const cap = target.instanceMatrix.count;
    const oi = layerIndex * 173, oj = layerIndex * 97;
    let count = 0;
    for (let j = minJ; j <= maxJ; j++) {
      for (let i = minI; i <= maxI; i++) {
        // 用格子中心快速跳过圆外/圆内侧的角落，减少不必要的哈希与地面查询
        const cdx = (i + .5) * step - pos.x, cdz = (j + .5) * step - pos.z;
        const cd2 = cdx * cdx + cdz * cdz;
        if (cd2 > (outer + step) * (outer + step) || cd2 < Math.max(0, inner - step) ** 2) continue;
        stats.cells++;
        if (hash2(i + oi, j + oj) > keep) continue;
        stats.hash++;
        const jx = hash2(i + 91 + oi, j + 17 + oj), jz = hash2(i - 33 + oi, j + 59 + oj);
        const x = (i + .15 + .7 * jx) * step + (hash2(i + oi, j + 7 + oj) - .5) * step * .36;
        const z = (j + .15 + .7 * jz) * step + (hash2(i + 5 + oi, j + oj) - .5) * step * .36;
        const dx = x - pos.x, dz = z - pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2 || d2 <= inner2) continue;
        stats.near++;
        const y = groundAt(layerIndex, i, j, x, z);
        if (Number.isNaN(y)) continue;
        let scaleH;
        if (layerIndex === 0) {
          const fade = 1.18 - .42 * (d2 / r2);
          scaleH = (.80 + .44 * hash2(i + 3 + oi, j - 11 + oj)) * fade;
        } else {
          const [base, range] = layerIndex === 1 ? lod.midSize : lod.farSize;
          scaleH = base + range * hash2(i + 3 + oi, j - 11 + oj);
        }
        matrix.makeRotationY(hash2(i + 41 + oi, j + 23 + oj) * TAU);
        scaleVec.set(scaleH, scaleH, scaleH);
        matrix.scale(scaleVec);
        matrix.setPosition(x, y - .012, z);
        if (count >= cap) { stats.truncated++; break; }
        target.setMatrixAt(count, matrix);
        const tone = hash2(i + 13 + oi, j + 71 + oj);
        const tint = .82 + .34 * tone;
        if (tone > .95) color.setRGB(1.08 * tint, .84 * tint, .40 * tint);       // 枯黄草尖
        else if (tone < .07) color.setRGB(.72 * tint, .98 * tint, .58 * tint);
        else color.setRGB(.84 * tint, 1.06 * tint, .68 * tint);
        target.setColorAt(count, color);
        count++;
      }
    }
    target.count = count;
    // 实例数为 0 的 InstancedMesh 仍会被提交成一次绘制调用，直接藏起来省掉
    target.visible = count > 0;
    target.instanceMatrix.needsUpdate = true;
    if (target.instanceColor) target.instanceColor.needsUpdate = true;
    if (count > 0 && typeof target.computeBoundingSphere === 'function') target.computeBoundingSphere();
    layer.lastX = pos.x;
    layer.lastZ = pos.z;
    layer.lastBuild = performance.now();
    layer.ready = true;
    stats.ms = Math.round((performance.now() - startedAt) * 10) / 10;
    stats[layerIndex === 0 ? 'nearCount' : layerIndex === 1 ? 'midCount' : 'farCount'] = count;
    stats.count = layers[0].mesh.count + layers[1].mesh.count + layers[2].mesh.count;
    ready = layers.every(l => l.ready);
  }

  function rebuildAll() {
    if (groundCache.size > 160000) groundCache.clear();
    Object.assign(stats, { cells: 0, hash: 0, near: 0, ground: 0, water: 0, blocked: 0, surf: 0, plantable: 0, lawn: 0, hits: 0, misses: 0, truncated: 0, ms: 0 });
    // 相机抬到很高的航拍视角时细草叶不足一个像素，藏起来交给地表草皮
    const height = heightAt(pos.x, pos.z);
    if (height !== undefined && pos.y - height > 40) {
      for (const layer of layers) { layer.mesh.count = 0; layer.mesh.visible = false; layer.ready = true; layer.lastX = Infinity; layer.lastBuild = -Infinity; }
      stats.count = stats.nearCount = stats.midCount = stats.farCount = 0;
      ready = true;
      return;
    }
    for (let i = 0; i < layers.length; i++) rebuildLayer(i);
  }

  function update(camPos, now = 0) {
    if (!heightAt || !camPos?.isVector3) return false;
    shared.uJluGrassTime.value = now * .001;
    group.worldToLocal(pos.copy(camPos));
    shared.uMeadowCam.value.set(pos.x, pos.z);
    if (layers.some(l => !l.ready)) {
      rebuildAll();
      return true;
    }
    const height = heightAt(pos.x, pos.z);
    if (height !== undefined && pos.y - height > 40) {
      if (layers[0].mesh.count || layers[1].mesh.count || layers[2].mesh.count) {
        for (const layer of layers) { layer.mesh.count = 0; layer.mesh.visible = false; layer.lastX = Infinity; layer.lastBuild = -Infinity; }
        stats.count = stats.nearCount = stats.midCount = stats.farCount = 0;
        return true;
      }
      return false;
    }
    let changed = false;
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if ((pos.x - layer.lastX) ** 2 + (pos.z - layer.lastZ) ** 2 >= layer.rebuildDistance ** 2) {
        if (!layer.ready || now - layer.lastBuild >= (mobile ? 520 : 0)) {
          rebuildLayer(i);
          changed = true;
        }
      }
    }
    return changed;
  }

  function setQuality(level, mode) {
    const key = mode || (level >= 2 ? 'high' : 'low');
    const tier = tierOf(key);
    density = tier.grassDensity ?? (level === 0 ? .5 : 1);
    const shape = shapes.find(s => s.key === key) || shapes.find(s => s.key === 'balanced') || shapes[0];
    activeShape = shape;
    const setup = [
      [0, 0, shape.nearR, shape.nearStep, shape.nearLod],
      [1, shape.innerMid, shape.midR, shape.midStep, shape.midLod],
      [2, shape.innerFar, shape.farR, shape.farStep, shape.farLod],
    ];
    for (const [i, inner, outer, step, range] of setup) {
      const layer = layers[i];
      layer.inner = inner; layer.outer = outer; layer.step = step;
      layer.lodUniform.value.set(range[0], range[1], range[2], range[3]);
      layer.ready = false;
      layer.lastX = Infinity;
    }
    shared.uMeadowShade.value.set(shape.nearR * .95, shape.nearR * 2.8);
    const sig = `${shape.nearStep}|${shape.midStep}|${shape.farStep}`;
    if (sig !== cacheSig) { cacheSig = sig; groundCache.clear(); }
    ready = false;
  }

  setQuality(2, 'high');

  return {
    group, update, setQuality,
    tickWind(t) {
      shared.uJluGrassTime.value = t;
      return true;
    },
    get count() { return layers[0].mesh.count + layers[1].mesh.count + layers[2].mesh.count; },
    get stats() { return { ...stats }; },
    get radius() { return activeShape.farR; },
    get nearRadius() { return activeShape.nearR; },
    get layers() { return layers.map(l => ({ key: l.key, count: l.mesh.count, inner: l.inner, outer: l.outer, step: l.step, capacity: l.mesh.instanceMatrix.count, ready: l.ready })); },
    get material() { return material; },
    attach(model) {
      group.position.copy(model.position);
      group.scale.copy(model.scale);
      group.updateMatrixWorld(true);
      groundCache.clear();
      for (const layer of layers) { layer.ready = false; layer.lastX = Infinity; }
      ready = false;
    },
  };
}
