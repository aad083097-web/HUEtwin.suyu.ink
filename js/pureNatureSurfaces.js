import * as THREE from 'three';
import { patchMaterial } from './materialFx.js';

export const PURE_WATER = /湖水$|湿地水$|景观池塘灰绿水$|池塘\s*·\s*清蓝水面$/;
const LANDSCAPE_MESH = /草地|草坪|草坡|树池|绿篱底|地被种植带|草面/;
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
  vec3 foliageGround = turf * vec3(1.68, 1.67, 2.3) * mix(.91, 1.11, variation);
  foliageGround = mix(foliageGround, dirt * .88, patchiness);
  foliageGround = fxGrassTint(foliageGround) * fxTurfPattern(groundXZ);
  #ifdef PN_MIXED_GROUND
    foliageGround *= clamp(dot(baseGround, vec3(.21,.72,.07)) * 2.3 + .39, .50, 1.11);
  #endif
  diffuseColor.rgb = mix(baseGround, foliageGround, pnBlend * mix(.89,1.0,uGrassCure));
  #ifdef PN_OUTSKIRTS
    float rockSlope = smoothstep(.11, .53, 1.0 - worldNormal.y) * (1.0 - pnBlend);
    float rockPattern = texture2D(pnRock, groundXZ * .010 + vWorldPosFx.y * .008).r;
    float ridge = fxNoise(groundXZ * .0038 + vWorldPosFx.y * .007);
    diffuseColor.rgb *= 1.0 + ((rockPattern - .22) * .56 + (ridge - .5) * .19) * rockSlope;
  #endif
  float groundNear = (1.0 - smoothstep(32.0, 170.0, distance(vWorldPosFx, cameraPosition))) * pnBlend;
  vec2 relief = texture2D(pnGrassNormal, groundUV).rg * 2.0 - 1.0;
  normal = normalize(normal + mat3(viewMatrix) * vec3(relief.x, 0.0, relief.y) * groundNear * .16);
`;

export function applyPureGround(material, maps, mixed, outskirts = false) {
  if (material.userData.pureSurface) return;
  material.userData.pureSurface = true;
  material.defines = { ...material.defines, PN_GROUND: '', ...(mixed ? { PN_MIXED_GROUND: '' } : {}), ...(outskirts ? { PN_OUTSKIRTS: '' } : {}) };
  withSurface(material, outskirts ? 'outskirts' : mixed ? 'mixed-ground' : 'ground', {
    pnGrass: { value: maps.Grass01_a }, pnGrassNormal: { value: maps.Grass01_n },
    pnSoil: { value: maps.Mud01_a }, pnRock: { value: maps.Boulders_a },
  }, GROUND_COMMON, GROUND_SURFACE);
}

function makeShoreMap(mesh,roundShore) {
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
  // Feather the lake mask before thresholding to trim the sharp vertices of the original outline.
  let outline=Float32Array.from(dist, value=>Number(value>0));
  if (roundShore) {
    let scratch=new Float32Array(outline.length);
    for (let pass=0;pass<10;pass++) {
      const horizontal=pass%2===0, stride=horizontal?1:SHORE_SIZE;
      for (let i=0;i<outline.length;i++) {
        const axis=horizontal?i%SHORE_SIZE:Math.floor(i/SHORE_SIZE);
        if (axis<2||axis>=SHORE_SIZE-2) {scratch[i]=outline[i];continue;}
        scratch[i]=(outline[i-stride*2]+4*outline[i-stride]+6*outline[i]+4*outline[i+stride]+outline[i+stride*2])/16;
      }
      [outline,scratch]=[scratch,outline];
    }
  }
  const pixelsRG=new Uint8Array(dist.length*2);
  for (let i=0;i<dist.length;i++) {
    pixelsRG[i*2]=Math.min(dist[i]*255/18,255);
    pixelsRG[i*2+1]=Math.round(outline[i]*255);
  }
  const tex=new THREE.DataTexture(pixelsRG,SHORE_SIZE,SHORE_SIZE,THREE.RGFormat);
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
  uniform float pnWaterTime, pnSoftLake;
`;
const WATER_SURFACE = /* glsl */ `
  vec2 waterXZ = vWorldPosFx.xz;
  vec2 region = (waterXZ - pnShoreRect.xy) / pnShoreRect.zw;
  vec2 shoreline = texture2D(pnShore,region).rg;
  if (pnSoftLake > .5 && shoreline.g < .57) discard;
  float bank = shoreline.r * 18.0;
  float towardDeep = smoothstep(.28, mix(12.5,6.0,pnSoftLake), bank);
  vec2 rippleUV = waterXZ * .072;
  vec2 currentA = texture2D(pnRipples, rippleUV + pnWaterTime * vec2(.014, .010)).rg * 2.0 - 1.0;
  vec2 currentB = texture2D(pnRipples, rippleUV.yx * 2.56 + pnWaterTime * vec2(-.017, .012)).rg * 2.0 - 1.0;
  vec2 ripple = mix(currentA, currentB, .33);
  vec3 eye = normalize(cameraPosition - vWorldPosFx);
  float grazing = pow(1.0 - clamp(eye.y, 0.0, 1.0), 3.0);
  vec3 shallow = mix(vec3(.123,.216,.133),vec3(.026,.095,.126),pnSoftLake);
  vec3 deep = vec3(.021, .087, .133);
  vec3 waterColor = mix(shallow, deep, towardDeep);
  float foamMap = texture2D(pnFoam, waterXZ * .085 + ripple * .03).r;
  float foam = (1.0 - smoothstep(.42, 1.13, bank)) * smoothstep(.55, .91, foamMap);
  float dayColor = .48 + .52 * uDay;
  diffuseColor.rgb = mix(waterColor * dayColor, vec3(.35, .45, .40) * dayColor, foam * .26 * (1.0-pnSoftLake));
  totalEmissiveRadiance += waterColor * dayColor * (.29 + .20 * grazing) * (1.0 - uIce);
  normal = normalize(normal + mat3(viewMatrix) * vec3(ripple.x, 0.0, ripple.y) * .24 * (1.0 - uIce));
  #ifdef ENVMAP_TYPE_CUBE_UV
    vec3 reflectWorld = reflect(-eye, inverseTransformDirection(normal, viewMatrix));
    vec3 reflectedSky = textureCubeUV(envMap, envMapRotation * reflectWorld, .12).rgb;
    totalEmissiveRadiance += reflectedSky * (.10 + grazing * .31) * (1.0 - uIce) * (.28 + .72 * uDay);
  #endif
  roughnessFactor = mix(.17 + length(ripple) * .11, .40, foam);
`;

export function applyPureSurfaces(model, maps) {
  const zones = [];
  const t = { value: 0 };
  model.updateMatrixWorld(true);
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.userData.name || mesh.name;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (PURE_WATER.test(name) || mats.some(m => PURE_WATER.test(m.name))) {
      const softLake=name==='lake__校园湖水';
      const zone = makeShoreMap(mesh,softLake);
      const { tex, rect } = zone;
      zones.push(zone);
      mesh.castShadow = false;
      mesh.material = new THREE.MeshStandardMaterial({
        name: 'Pure Nature · ' + name, color: '#5a867c', roughness: .21, metalness: .20, envMapIntensity: 1.24,
        side: mesh.material.side ?? THREE.FrontSide,
      });
      patchMaterial(mesh.material, 'water');
      withSurface(mesh.material, 'water', {
        pnRipples: { value: maps.Water01_n }, pnFoam: { value: maps.Water01_foam_mask },
        pnShore: { value: tex }, pnShoreRect: { value: rect }, pnWaterTime: t, pnSoftLake:{value:Number(softLake)},
      }, WATER_COMMON, WATER_SURFACE);
      return;
    }
    for (const material of mats) {
      if (!material.isMeshStandardMaterial || material.userData.pureSurface) continue;
      if (/岸石材$|自然土石岸$/.test(name) && !/footbridge/.test(name)) {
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
      const lawn = material.defines?.IS_LAWN !== undefined;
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
    update(now, position, quality) {
      if (quality === 0 || now - last < 1 / 24 || !zones.some(zone => zone.bounds.distanceToPoint(position) < 145)) return false;
      last = t.value = now;
      return true;
    },
  };
}
