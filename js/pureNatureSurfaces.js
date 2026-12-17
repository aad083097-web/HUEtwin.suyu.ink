import * as THREE from 'three';
import { createLakeReflection } from './lake-reflection.js?v=20261217-jlu17';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';
import { looksLawn } from './lawn-surface.mjs?v=20261215-snow';

// 整校模型的湖面名（QGIS 水面 · 精工湖 / 校园水面 · ... / 校外河水 · ...）全部认作反光水体。
export const PURE_WATER = /湖水$|湿地水$|景观池塘灰绿水$|池塘\s*·\s*清蓝水面$|^QGIS 水面 · |^校园水面 · |^校外河水 · |^湖水(?:\s+\d+)?$|^Pure Nature · 湖水 · /;
const CAMPUS_LAKE = 'lake__校园湖水';
const LAKE_BANK = 'lake_natural_bank__精工湖自然岸坡';
const LAKE_BED = 'lake__精工湖底地面';

export function shapeCampusLake(model) {
  let lake, bank, qgisLake, islandTop, fittedTurf;
  const islandParts = [];
  const islandFoliage = /湖心岛植被|夏季树冠/;
  model.updateMatrixWorld(true);
  model.traverse(mesh=>{
    const name=mesh.userData.name||mesh.name;
    if (/^lake_(?:crescent_island|island_trees)__/.test(name) &&
        !/^lake_(?:crescent_island|island_trees)__/.test(mesh.parent?.userData.name||mesh.parent?.name||'')) {
      islandParts.push(mesh);
      if (name.endsWith('湖心岛植被')) islandTop=mesh;
    }
    if(!mesh.isMesh) return;
    if(mesh.userData.fittedTurf) fittedTurf=mesh;
    if(name===CAMPUS_LAKE) lake=mesh;
    if(name===LAKE_BANK) bank=mesh;
    if(name==='QGIS 水面 · 精工湖') qgisLake=mesh;
  });
  if (qgisLake && islandTop && !model.userData.islandAtWaterline) {
    const waterY = new THREE.Box3().setFromObject(qgisLake,true).max.y;
    const islandBounds = new THREE.Box3().setFromObject(islandTop,true);
    const islandY = islandBounds.max.y;
    const offset = waterY + .065 * model.scale.y - islandY;
    const position = new THREE.Vector3();
    for (const part of islandParts) {
      part.getWorldPosition(position);
      position.y += offset;
      part.position.copy(part.parent.worldToLocal(position));
      const name=part.userData.name||part.name;
      if (!islandFoliage.test(name)) continue;
      part.traverse(mesh=>{
        if (!mesh.isMesh) return;
        const tint = material => {
          const copy = material.clone();
          delete copy.userData.fxPatched;
          patchMaterial(copy,name.endsWith('湖心岛植被')?'lawn':'veg');
          return copy;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tint) : tint(mesh.material);
      });
    }
    // The grass infill treats the water mesh's island cutout as dry land.
    // Remove that flat infill above this island so its own shore supplies the floor.
    if (fittedTurf?.geometry.index) {
      const source = fittedTurf.geometry;
      const indices = [];
      const v = new THREE.Vector3();
      const margin = .45 * model.scale.x;
      for (let i=0; i<source.index.count; i+=3) {
        const triangle = [source.index.getX(i),source.index.getX(i+1),source.index.getX(i+2)];
        const islandInfill = triangle.every(index=>{
          v.fromBufferAttribute(source.attributes.position,index).applyMatrix4(fittedTurf.matrixWorld);
          return v.y > islandY && v.x > islandBounds.min.x-margin && v.x < islandBounds.max.x+margin &&
            v.z > islandBounds.min.z-margin && v.z < islandBounds.max.z+margin;
        });
        if (!islandInfill) indices.push(...triangle);
      }
      source.setIndex(indices);
    }
    model.userData.islandAtWaterline = true;
    model.updateMatrixWorld(true);
  }
  if(!lake||!bank) return;
  const scale=model.scale.y;
  const vertex=new THREE.Vector3();
  const level=vertex.fromBufferAttribute(lake.geometry.attributes.position,0).applyMatrix4(lake.matrixWorld).y;
  function changeHeights(mesh,change) {
    const geometry=mesh.geometry.clone();
    const positions=geometry.attributes.position;
    const local=mesh.matrixWorld.clone().invert();
    for(let i=0;i<positions.count;i++) {
      vertex.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
      vertex.y=change(vertex.y);
      vertex.applyMatrix4(local);
      positions.setXYZ(i,vertex.x,vertex.y,vertex.z);
    }
    positions.needsUpdate=true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    mesh.geometry=geometry;
  }
  changeHeights(bank,y=>{
    const depth=(level-y)/scale;
    if(depth<=0) return y;
    // Flatten the wading zone and keep the lower shelf joined to the lake bed.
    const shallow=Math.min(depth,.75)*.56;
    const deep=Math.max(0,depth-.75)*1.2;
    return level-(shallow+deep)*scale;
  });
  const bed=lake.clone(false);
  bed.name=bed.userData.name=LAKE_BED;
  bed.material=new THREE.MeshStandardMaterial({color:'#4d5541',roughness:.96,side:THREE.DoubleSide});
  bed.castShadow=false;
  bed.material.defines = {...bed.material.defines, IS_LAKE_BED:''};
  patchMaterial(bed.material);
  changeHeights(bed,()=>level-.91*scale);
  lake.parent.add(bed);

  // The original water and bank shared an edge at the same height.
  // Sink the edge just into the bank so separate meshes overlap at the shoreline.
  changeHeights(lake,y=>y-.045*scale);
  lake.material=lake.material.clone();
  delete lake.material.userData.fxPatched;
  patchMaterial(lake.material,'water');
  lake.material.side=THREE.DoubleSide;
  lake.material.transparent=true;
  lake.material.opacity=.76;
  lake.material.depthWrite=false;
  lake.castShadow=false;
}

const LANDSCAPE_MESH = /草地|草坪|草坡|土坡|树池|绿篱底|地被种植带|草面/;
const SHORE_SIZE = 256;

function withSurface(material, cacheKey, uniforms, common, surface) {
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + common)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n{\n' + surface + '\n}');
  };
  material.customProgramCacheKey = () => 'pure-nature-' + cacheKey;
  material.needsUpdate = true;
}

const GROUND_COMMON = /* glsl */ `
  uniform sampler2D pnGrass, pnGrassNormal, pnSoil, pnRock;
`;
const GROUND_SURFACE = /* glsl */ `
  vec3 baseGround = diffuseColor.rgb;
  float pnBlend = 1.0;
  #ifdef PN_MIXED_GROUND
    pnBlend = smoothstep(.008, .052, baseGround.g - max(baseGround.r, baseGround.b));
  #endif
  vec3 worldNormal = inverseTransformDirection(normal, viewMatrix);
  pnBlend *= smoothstep(.18, .7, worldNormal.y);
  vec2 groundXZ = vWorldPosFx.xz;
  vec2 groundUV = groundXZ * .216;
  float variation = fxNoise(groundXZ * .031);
  vec3 turf = texture2D(pnGrass, groundUV).rgb;
  vec3 dirt = texture2D(pnSoil, groundXZ * .174).rgb;
  float patchiness = smoothstep(.55, .91, variation) * .085;
  vec3 foliageGround = turf * vec3(1.83, 1.54, 1.93) * mix(.82, 1.17, variation);
  foliageGround = mix(foliageGround, dirt * .88, patchiness);
  foliageGround = fxGrassTint(foliageGround) * fxTurfPattern(groundXZ);
  #ifdef PN_MIXED_GROUND
    foliageGround *= clamp(dot(baseGround, vec3(.21,.72,.07)) * 2.3 + .39, .50, 1.11);
  #endif
  #ifdef PN_OUTSKIRTS
    // 远山（太行山）离开近景草皮，用岩层纹理 + 冲沟明暗 + 山脊法线细节 + 傍晚深暗剪影刻画立体山脉
    float mtnMask = smoothstep(20.0, 95.0, vWorldPosFx.y);
    pnBlend *= (1.0 - mtnMask);
  #endif
  diffuseColor.rgb = mix(baseGround, foliageGround, pnBlend * mix(.89,1.0,uGrassCure));
  #ifdef PN_OUTSKIRTS
    if (mtnMask > 0.001) {
      float steep = smoothstep(0.08, 0.52, 1.0 - worldNormal.y);
      float strataNoise = fxNoise(groundXZ * 0.0014);
      float strata = sin(vWorldPosFx.y * 0.048 + strataNoise * 6.0) * 0.5 + 0.5;
      float gullyCoarse = fxNoise(groundXZ * 0.0036 + vec2(3.1, -1.7));
      float gullyFine = fxNoise(groundXZ * 0.013 + vec2(-5.4, 2.8));
      float rockPattern = texture2D(pnRock, groundXZ * 0.0075 + vWorldPosFx.y * 0.006).r;
      // 山脚松林深绿 → 山腰层岩褐灰 → 陡崖深青石，谷底自遮蔽压暗
      vec3 forestCol = mix(vec3(0.055, 0.095, 0.062), vec3(0.095, 0.145, 0.082), gullyFine);
      vec3 rockCol = mix(vec3(0.115, 0.108, 0.102), vec3(0.245, 0.222, 0.198), rockPattern * 0.55 + strata * 0.45);
      rockCol *= mix(0.68, 1.18, gullyCoarse);
      float rockBand = clamp(smoothstep(90.0, 420.0, vWorldPosFx.y) * 0.85 + steep * 0.85, 0.0, 1.0);
      vec3 mtnCol = mix(forestCol, rockCol, rockBand);
      // 谷地微暗 AO + 峰脊略亮，增加层次纵深
      float valleyAO = mix(0.64, 1.12, smoothstep(40.0, 900.0, vWorldPosFx.y) * 0.65 + gullyCoarse * 0.35);
      mtnCol *= valleyAO;
      // 冬季高海拔山脊留薄雪肌理，夜晚不被提亮发白
      float ridgeSnow = smoothstep(480.0, 1180.0, vWorldPosFx.y) * smoothstep(0.35, 0.72, worldNormal.y)
        * clamp(uSnow * 0.75 + uWinterCover * 0.45, 0.0, 0.78);
      mtnCol = mix(mtnCol, vec3(0.66, 0.71, 0.78), ridgeSnow * (0.35 + 0.65 * gullyFine));
      // 傍晚与夜间远山压成深邃暗色剪影，不再发白发灰
      float duskDark = mix(0.15, 1.0, smoothstep(0.02, 0.56, uDay));
      mtnCol *= duskDark;
      diffuseColor.rgb = mix(diffuseColor.rgb, mtnCol, mtnMask);
      // 程序化岩脊微法线：让日光和斜阳刻出清晰的山体阴面与阳面棱线
      float n0 = fxNoise(groundXZ * 0.0085 + vWorldPosFx.y * 0.004);
      float nx = fxNoise((groundXZ + vec2(22.0, 0.0)) * 0.0085 + vWorldPosFx.y * 0.004) - n0;
      float nz = fxNoise((groundXZ + vec2(0.0, 22.0)) * 0.0085 + vWorldPosFx.y * 0.004) - n0;
      float sGrad = cos(vWorldPosFx.y * 0.048 + strataNoise * 6.0) * 0.14;
      vec3 mtnPerturb = mat3(viewMatrix) * vec3(nx * 1.45, sGrad, nz * 1.45);
      normal = normalize(normal + mtnPerturb * mtnMask * 0.55);
    }
  #endif
  float groundNear = (1.0 - smoothstep(32.0, 170.0, distance(vWorldPosFx, cameraPosition))) * pnBlend;
  vec2 relief = texture2D(pnGrassNormal, groundUV).rg * 2.0 - 1.0;
  normal = normalize(normal + mat3(viewMatrix) * vec3(relief.x, 0.0, relief.y) * groundNear * .16);
  // 草坪与地表草皮严格无反光（Lambert 档没有 roughness/metalness 变量）
  #ifndef FX_LAMBERT
    roughnessFactor = mix(roughnessFactor, 1.0, pnBlend);
    metalnessFactor = mix(metalnessFactor, 0.0, pnBlend);
  #endif
`;

export function applyPureGround(material, maps, mixed, outskirts = false) {
  if (material.userData.pureSurface) return;
  material.userData.pureSurface = true;
  if (material.isMeshStandardMaterial) {
    material.roughness = 1.0;
    material.metalness = 0.0;
    material.envMapIntensity = 0.0;
  }
  material.defines = { ...material.defines, PN_GROUND: '', ...(mixed ? { PN_MIXED_GROUND: '' } : {}), ...(outskirts ? { PN_OUTSKIRTS: '' } : {}) };
  withSurface(material, outskirts ? 'outskirts' : mixed ? 'mixed-ground' : 'ground', {
    pnGrass: { value: maps.Grass01_a }, pnGrassNormal: { value: maps.Grass01_n },
    pnSoil: { value: maps.Mud01_a }, pnRock: { value: maps.Boulders_a },
  }, GROUND_COMMON, GROUND_SURFACE);
}

// 只留下水面三角网的外边和岛岸，忽略 UV 接缝上的重复顶点。
function shoreline(mesh) {
  const {index,attributes:{position}} = mesh.geometry;
  const points = new Map(), edges = new Map();
  const ids = Array.from({length:position.count}, (_,i) => {
    const p = new THREE.Vector3().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
    const key = [p.x,p.z].map(v=>v.toFixed(4)).join(',');
    if (!points.has(key)) points.set(key,{p,id:points.size});
    return points.get(key);
  });
  const at = i => ids[index ? index.getX(i) : i];
  for (let i=0;i<(index?.count ?? ids.length);i+=3) {
    for (let j=0;j<3;j++) {
      const a=at(i+j), b=at(i+(j+1)%3);
      if (a===b) continue;
      const key=Math.min(a.id,b.id)*ids.length+Math.max(a.id,b.id);
      if (edges.has(key)) edges.delete(key);
      else edges.set(key,new THREE.Line3(a.p,b.p));
    }
  }
  return [...edges.values()];
}

function makeShoreMap(mesh) {
  const geo = mesh.geometry;
  geo.computeBoundingBox();
  const box = geo.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
  const map = document.createElement('canvas');
  map.width = map.height = SHORE_SIZE;
  const ctx = map.getContext('2d', { willReadFrequently: true });
  const vertex = new THREE.Vector3();
  const pos = geo.attributes.position, index = geo.index;
  const minX = box.min.x - 2, minZ = box.min.z - 2;
  const width = box.max.x - minX + 2, depth = box.max.z - minZ + 2;
  const xy = Array.from({ length: pos.count }, (_, i) => {
    vertex.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    return [(vertex.x - minX) / width * SHORE_SIZE, (vertex.z - minZ) / depth * SHORE_SIZE];
  });
  ctx.beginPath();
  const count = index?.count ?? pos.count;
  for (let i = 0; i < count; i += 3) {
    ctx.moveTo(...xy[index ? index.getX(i) : i]);
    ctx.lineTo(...xy[index ? index.getX(i + 1) : i + 1]);
    ctx.lineTo(...xy[index ? index.getX(i + 2) : i + 2]);
    ctx.closePath();
  }
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  const pixels = ctx.getImageData(0, 0, SHORE_SIZE, SHORE_SIZE).data;
  const sx = width / SHORE_SIZE, sz = depth / SHORE_SIZE, sd = Math.hypot(sx, sz);
  const dist = Float32Array.from({ length: SHORE_SIZE ** 2 }, (_, i) => pixels[i * 4 + 3] > 128 ? 99 : 0);
  for (let i = 0; i < dist.length; i++) {
    const x = i % SHORE_SIZE;
    if (x) dist[i] = Math.min(dist[i], dist[i - 1] + sx);
    if (i >= SHORE_SIZE) {
      dist[i] = Math.min(dist[i], dist[i - SHORE_SIZE] + sz);
      if (x) dist[i] = Math.min(dist[i], dist[i - SHORE_SIZE - 1] + sd);
      if (x < SHORE_SIZE - 1) dist[i] = Math.min(dist[i], dist[i - SHORE_SIZE + 1] + sd);
    }
  }
  for (let i = dist.length - 1; i >= 0; i--) {
    const x = i % SHORE_SIZE;
    if (x < SHORE_SIZE - 1) dist[i] = Math.min(dist[i], dist[i + 1] + sx);
    if (i < dist.length - SHORE_SIZE) {
      dist[i] = Math.min(dist[i], dist[i + SHORE_SIZE] + sz);
      if (x) dist[i] = Math.min(dist[i], dist[i + SHORE_SIZE - 1] + sd);
      if (x < SHORE_SIZE - 1) dist[i] = Math.min(dist[i], dist[i + SHORE_SIZE + 1] + sd);
    }
  }
  const depthPixels=Uint8Array.from(dist,distance=>Math.min(distance*255/18,255));
  const tex=new THREE.DataTexture(depthPixels,SHORE_SIZE,SHORE_SIZE,THREE.RedFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return {
    tex, bounds: box, rect: new THREE.Vector4(minX, minZ, width, depth),
    bankAt(x, z) {
      const col = Math.floor((x - minX) / sx), row = Math.floor((z - minZ) / sz);
      if (col < 0 || col >= SHORE_SIZE || row < 0 || row >= SHORE_SIZE) return 0;
      return dist[row * SHORE_SIZE + col];
    },
  };
}

const WATER_COMMON = /* glsl */ `
  uniform sampler2D pnRipples, pnFoam, pnShore;
  uniform vec4 pnShoreRect;
  uniform float pnSoftLake;
`;
const WATER_SURFACE = /* glsl */ `
  vec2 waterXZ = vWorldPosFx.xz;
  vec2 region = (waterXZ - pnShoreRect.xy) / pnShoreRect.zw;
  float bank = texture2D(pnShore,region).r * 18.0;
  float towardDeep = smoothstep(.28, mix(12.5,6.0,pnSoftLake), bank);
  vec2 rippleUV = waterXZ * .072;
  vec2 currentA = texture2D(pnRipples, rippleUV + uWaterSeconds * vec2(.014, .010)).rg * 2.0 - 1.0;
  vec2 currentB = texture2D(pnRipples, rippleUV.yx * 2.56 + uWaterSeconds * vec2(-.017, .012)).rg * 2.0 - 1.0;
  vec2 ripple = mix(currentA, currentB, .33);
  vec3 eye = normalize(cameraPosition - vWorldPosFx);
  float grazing = pow(1.0 - clamp(abs(eye.y), 0.0, 1.0), 3.0);
  bool below = eye.y < 0.0;
  bankShade = (1. - smoothstep(.2, 12., bank)) * (.32 + .68 * grazing);
  if (pnSoftLake > .5) {
    diffuseColor.a = below ? mix(.26, .72, grazing)
      : mix(.71, .94, towardDeep) + grazing * .055;
    diffuseColor.a = mix(diffuseColor.a, .98, uIce);
  }
  vec3 shallow = vec3(.024, .092, .128);
  vec3 deep = vec3(.018, .084, .096);
  vec3 waterColor = mix(shallow, deep, towardDeep);
  float foamMap = texture2D(pnFoam, waterXZ * .085 + ripple * .03).r;
  float foam = (1.0 - smoothstep(.30, .85, bank)) * smoothstep(.62, .95, foamMap);
  float dayColor = .48 + .52 * uDay;
  diffuseColor.rgb = waterColor * dayColor;
  // 冬天结冰时全部水体统一压成不透明钢蓝冰面，避免露出白色底面
  float icy = smoothstep(.25, .9, uIce);
  if (pnSoftLake > .5) diffuseColor.a = mix(diffuseColor.a, .94, icy);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.24, .34, .42), icy * .62);
  totalEmissiveRadiance += waterColor * dayColor * (.29 + .20 * grazing) * (1.0 - uIce);
  if (below && pnSoftLake > .5) {
    diffuseColor.rgb = mix(waterColor, vec3(.18,.38,.43), max(0.0, -eye.y) * (.18 + .45 * uDay));
    float ripples = smoothstep(.19,.80,length(currentA + currentB*.65));
    totalEmissiveRadiance += vec3(.025,.076,.092) * (.30 + uDay) * (.66 + ripples * .75);
  }
  // 法线贴图的坐标沿湖面平流。远处靠 mipmap 滤除小波，避免反光像素跳动。
  lakeSlope += ripple * vec2(.17, .24);
  normal = normalize(normal + mat3(viewMatrix) * vec3(lakeSlope.x, 0., lakeSlope.y) * (1. - uIce));
  #ifndef FX_LAMBERT
    roughnessFactor = mix(.17 + length(ripple) * .11, .40, foam);
  #endif
`;

// 校外狭长分段河流使用均匀深水距离图，避免跨分段接缝与粗像素边缘
let sharedRiverTex = null;
function makeRiverZone(mesh) {
  const geo = mesh.geometry;
  geo.computeBoundingBox();
  const box = geo.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
  if (!sharedRiverTex) {
    sharedRiverTex = new THREE.DataTexture(new Uint8Array([165, 165, 165, 165]), 2, 2, THREE.RedFormat);
    sharedRiverTex.minFilter = sharedRiverTex.magFilter = THREE.LinearFilter;
    sharedRiverTex.needsUpdate = true;
  }
  return {
    tex: sharedRiverTex,
    bounds: box,
    rect: new THREE.Vector4(box.min.x - 1, box.min.z - 1, Math.max(2, box.max.x - box.min.x + 2), Math.max(2, box.max.z - box.min.z + 2)),
    bankAt(x, z) {
      return (x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z) ? 10 : 0;
    },
  };
}

// 没有整套水面贴图的设备也保留全校水面与河流倒影
export function lightLakeReflection(model) {
  const reflection = createLakeReflection();
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.userData.name || mesh.name;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!(PURE_WATER.test(name) || mats.some(m => m && PURE_WATER.test(m.name)))) return;
    if (!mesh.material.isMeshStandardMaterial) return;
    const isRiver = /^校外河水 · /.test(name);
    const material = mesh.material.clone();
    delete material.userData.fxPatched;
    patchMaterial(material, 'water');
    reflection.patch(material);
    mesh.material = material;
    mesh.userData.skipBatch = true;
    reflection.add(mesh, new THREE.Box3().setFromObject(mesh, true), { isCampus: !isRiver });
  });
  return reflection;
}

export function applyPureSurfaces(model, maps, { groundOnly = false } = {}) {
  const zones = [];
  const reflection = createLakeReflection();
  const t = { value: 0 };
  model.updateMatrixWorld(true);
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.userData.name || mesh.name;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    // groundOnly：只铺草皮，水面与岸石保持原样（手机端只补了地表贴图时走这条）
    if (groundOnly && (name === LAKE_BED || PURE_WATER.test(name) || mats.some(m => PURE_WATER.test(m.name)))) return;
    if(name===LAKE_BED) {
      withSurface(mesh.material,'lake-bed',{pnSediment:{value:maps.Mud01_a},pnWaterTime:t},
        'uniform sampler2D pnSediment; uniform float pnWaterTime;', /* glsl */ `
          vec2 bedXZ = vWorldPosFx.xz;
          diffuseColor.rgb *= mix(vec3(.42,.55,.48), texture2D(pnSediment, bedXZ*.30).rgb, .45);
          vec2 flow = bedXZ * 1.55;
          float caustic = sin(flow.x + pnWaterTime*.75 + sin(flow.y*.78))
            * sin(flow.y - pnWaterTime*.52 + sin(flow.x*.86));
          totalEmissiveRadiance += vec3(.045,.072,.059) * smoothstep(.36,.95,caustic) * uDay;
        `);
      return;
    }
    if (PURE_WATER.test(name) || mats.some(m => PURE_WATER.test(m.name))) {
      const softLake = name === CAMPUS_LAKE || /QGIS.*精工湖/.test(name);
      const isRiver = /^校外河水 · /.test(name);
      const zone = isRiver ? makeRiverZone(mesh) : makeShoreMap(mesh);
      const { tex, rect } = zone;
      zone.bankEdges = isRiver ? [] : shoreline(mesh);
      zones.push(zone);
      mesh.castShadow = false;
      mesh.userData.isWater = true;
      mesh.userData.skipBatch = true;
      reflection.add(mesh, zone.bounds, { isCampus: !isRiver });
      mesh.material = new THREE.MeshStandardMaterial({
        name: 'Pure Nature · 湖水 · ' + name, color: model.userData.paperAppearance ? mats[0].color : '#5a867c',
        roughness: .21, metalness: .20, envMapIntensity: 1.24,
        side: THREE.DoubleSide,
        transparent: softLake, depthWrite: !softLake, forceSinglePass: softLake,
      });
      patchMaterial(mesh.material, 'water');
      withSurface(mesh.material, 'water', {
        pnRipples: { value: maps.Water01_n }, pnFoam: { value: maps.Water01_foam_mask },
        pnShore: { value: tex }, pnShoreRect: { value: rect }, pnSoftLake: { value: Number(softLake) },
      }, WATER_COMMON, WATER_SURFACE);
      reflection.patch(mesh.material);
      return;
    }
    const paper=model.userData.paperAppearance;
    for (const material of mats) {
      if (!material.isMeshStandardMaterial || material.userData.pureSurface) continue;
      if (!paper && /岸石材$|自然土石岸$/.test(name) && !/footbridge/.test(name)) {
        const finish = new THREE.MeshStandardMaterial({ name: 'Pure Nature · 岸石', color: '#83897a',
          side: material.side, roughness: .91 });
        patchMaterial(finish);
        withSurface(finish, 'bank-stone', {
          pnStone: { value: maps.Stones_a }, pnStoneNormal: { value: maps.Stones_n },
        }, 'uniform sampler2D pnStone, pnStoneNormal;', /* glsl */ `
          vec3 face = inverseTransformDirection(normal, viewMatrix);
          vec2 pos = abs(face.y) > .45 ? vWorldPosFx.xz : (abs(face.x) > abs(face.z) ? vWorldPosFx.zy : vWorldPosFx.xy);
          vec2 stoneUV = pos * .28;
          diffuseColor.rgb = texture2D(pnStone, stoneUV).rgb * vec3(.91, 1.0, .83);
          vec2 grit = texture2D(pnStoneNormal, stoneUV).rg * 2.0 - 1.0;
          normal = normalize(normal + vec3(grit.y, grit.x, 0.0) * .17);
        `);
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(m => m === material ? finish : m) : finish;
        continue;
      }
      // 老模型给草坪材质挂了 IS_LAWN；CG / MG 两套复修模型只有 33 个通用材质名
      // （CG · grass / MG · turf…），没有标记 —— 于是整片草地拿不到程序化草纹，
      // 只剩模型自带的浅绿贴图，看着像一块块平涂。这里复用同一套名字规则。
      // 人工草坪操场（操场草坪）与湿地木栈道绝不套用四季枯黄自然草皮着色器，始终保持鲜绿人造草坪/原木质感。
      const isArtificialSportsOrBoardwalk = material.name === '操场草坪' || material.name === '湿地栈道深红褐木'
        || /^(?:第一操场|第三操场|体育中心|north_basketball|north_tennis|third_field|湿地栈道)/.test(name);
      if (isArtificialSportsOrBoardwalk) continue;
      const lawn = material.defines?.IS_LAWN !== undefined || looksLawn(name, material.name);
      const aerialGrass = material.defines?.IS_VEG !== undefined;
      if (lawn || aerialGrass) {
        applyPureGround(material, maps, !lawn);
      } else if (LANDSCAPE_MESH.test(name) && !/边界/.test(name)) {
        // Geometry with a shared architectural palette gets its own grass material.
        const finish = material.clone();
        delete finish.userData.fxPatched;
        patchMaterial(finish, 'lawn');
        applyPureGround(finish, maps, false);
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(m => m === material ? finish : m) : finish;
      }
    }
  });
  let last = -Infinity;
  return {
    reflection,
    waterCount: zones.length,
    waterAt(x, z) {
      const worldX = model.position.x + x * model.scale.x;
      const worldZ = model.position.z + z * model.scale.z;
      for (const zone of zones) {
        const bank = zone.bankAt(worldX, worldZ);
        if (bank > 0) {
          return {
            bank: bank / model.scale.x,
            height: (zone.bounds.max.y - model.position.y) / model.scale.y,
          };
        }
      }
    },
    // 到最近水域边缘的直线距离（世界坐标，米）：用来控制湖浪声的远近
    shoreDistance: makeBankDistance(model,zones),
    update(now, position, quality) {
      // 低画质也让水面动：只是把推进频率降到 12 Hz，水纹靠 uniform 驱动，几乎不花性能
      const rate = quality === 0 ? 1 / 12 : 1 / 24;
      if (now - last < rate || !zones.some(zone => zone.bounds.distanceToPoint(position) < 145)) return false;
      last = t.value = now;
      return true;
    },
  };
}


function makeBankDistance(model,zones) {
  return function shoreDistance(position) {
      let best = Infinity;
      const closest = new THREE.Vector3();
      for (const zone of zones) {
        const dy = Math.max(0, Math.abs(position.y-zone.bounds.max.y) - 2 * model.scale.y);
        if (dy >= 15 * model.scale.y || position.x < zone.bounds.min.x - 15 * model.scale.x ||
            position.x > zone.bounds.max.x + 15 * model.scale.x ||
            position.z < zone.bounds.min.z - 15 * model.scale.z ||
            position.z > zone.bounds.max.z + 15 * model.scale.z) continue;
        for (const edge of zone.bankEdges) {
          edge.closestPointToPoint(position,true,closest);
          best = Math.min(best, Math.hypot(position.x-closest.x,position.z-closest.z,dy));
        }
      }
      return best;
    };
}

export function lightBankDistance(model) {
  const zones=[];
  model.traverse(mesh=>{
    if (!mesh.isMesh) return;
    const mats=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    if (!PURE_WATER.test(mesh.userData.name||mesh.name) && !mats.some(m=>m&&PURE_WATER.test(m.name))) return;
    if(/^校外河水/.test(mesh.userData.name||mesh.name))return;
    zones.push({bounds:new THREE.Box3().setFromObject(mesh,true),bankEdges:shoreline(mesh)});
  });
  return makeBankDistance(model,zones);
}
