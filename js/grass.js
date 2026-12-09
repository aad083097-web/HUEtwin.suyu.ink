import { CAMPUS_DETAIL_RANGE } from './render-range.mjs';
// 网页端草坪：在模型草坪表面按世界网格补草，远处由草坪材质承接。
import * as THREE from 'three';
import { patchMaterial } from './materialFx.js';

/** 一丛草：6 片低矮的草叶，共 6 个三角面 */
function tuftGeometry() {
  const pos = [], idx = [];
  const rand = mulberry(991);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand() * 0.8;
    const lean = 0.12 + rand() * 0.22, h = 0.08 + rand() * 0.12, w = 0.019 + rand() * 0.025;
    const dx = Math.cos(a), dz = Math.sin(a);
    const bx = dx * 0.08, bz = dz * 0.08;
    const tx = dx * lean, tz = dz * lean;
    const px = -dz * w, pz = dx * w;
    const b = pos.length / 3;
    pos.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, tx, h, tz);
    idx.push(b, b + 1, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function flowerGeometry() {
  const positions=[], colors=[];
  const leaf=new THREE.Color('#879b51'), petal=new THREE.Color('#fff8df'), center=new THREE.Color('#e7ad46');
  function triangle(a,b,c,color) {
    positions.push(...a,...b,...c);
    for(let i=0;i<3;i++) colors.push(color.r,color.g,color.b);
  }
  triangle([-.017,0,0],[.017,0,0],[0,.36,0],leaf);
  triangle([0,0,-.017],[0,0,.017],[0,.36,0],leaf);
  triangle([0,.13,0],[-.105,.24,.025],[0,.185,.012],leaf);
  triangle([0,.20,0],[0,.24,0],[.095,.28,-.04],leaf);
  const hub=[0,.355,0];
  for(let i=0;i<5;i++) {
    const a=i*Math.PI*.4;
    const point=(offset,rise,r)=>[Math.cos(a+offset)*r,rise,Math.sin(a+offset)*r];
    triangle(hub,point(-.37,.36,.07),point(0,.4,.095),petal);
    triangle(hub,point(0,.4,.095),point(.37,.36,.07),petal);
    triangle([0,.365,0],point(-.63,.365,.03),point(.63,.365,.03),center);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  return g;
}

function addPlantSway(material, clock) {
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=(shader,renderer)=>{
    compile(shader,renderer);
    shader.uniforms.uLawnWind=clock;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nuniform float uLawnWind;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vec2 plantOrigin = instanceMatrix[3].xz;
        float breeze = .65 * sin(uLawnWind * 2.1 - dot(plantOrigin, vec2(.16,.087)))
                     + .35 * sin(uLawnWind * 4.2 - dot(plantOrigin, vec2(.29,-.22)));
        vec3 windDirection = vec3(.88,0.,.48);
        vec2 localWind = vec2(dot(windDirection, normalize(instanceMatrix[0].xyz)),
                              dot(windDirection, normalize(instanceMatrix[2].xyz)));
        float tip = max(0., transformed.y);
        transformed.xz += localWind * tip * smoothstep(0.,.25,tip) * (.12 + breeze*.56);
      `);
  };
  const key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+'-lawn-wind';
}

export function createGrass(heightAt, surfaceAt, meadowAt, waterAt, { mobile = false, blockedAt, grass = null } = {}) {
  const group = new THREE.Group();
  group.name = 'lawn-blades';
  const STEP=mobile?.51:.65, NEAR=34, FAR=92*CAMPUS_DETAIL_RANGE, COARSE=5;
  const capacity = 2 * (Math.ceil(2 * NEAR / STEP) + 2) ** 2
    + (Math.ceil(NEAR*CAMPUS_DETAIL_RANGE / STEP) + 2) ** 2
    + (Math.ceil(2 * FAR / (STEP * COARSE)) + 2) ** 2;
  // 传了 grass（Synty 的 SM_Env_Grass_01）就用真草网格；没传退回程序生成的草簇
  const mat = grass?.material ?? new THREE.MeshStandardMaterial({ color: '#6c983b', roughness: .97, side: THREE.DoubleSide });
  if (!grass) patchMaterial(mat, 'grass');
  const wind = grass?.wind ?? {value:0};
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
  if (mobile || grass) addPlantSway(mat,wind);
  const mesh = new THREE.InstancedMesh(grass?.geometry ?? tuftGeometry(), mat, capacity);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(mesh);
  let flowers, detail=[];
  const flowering={value:0};
  const flowerColors=['#fff8e9','#f1b6ce','#d4cbff','#ffe7a6'].map(color=>new THREE.Color(color));
  if (mobile) {
    const petals=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.94,side:THREE.DoubleSide});
    patchMaterial(petals);
    addPlantSway(petals,wind);
    const compile=petals.onBeforeCompile;
    petals.onBeforeCompile=(shader,renderer)=>{
      compile(shader,renderer);
      shader.uniforms.uLawnFlowering=flowering;
      shader.vertexShader=shader.vertexShader
        .replace('#include <common>','#include <common>\nuniform float uLawnFlowering;')
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          float individual = fract(sin(dot(instanceMatrix[3].xz, vec2(41.7, 77.3))) * 43758.5);
          transformed *= smoothstep(individual * .85, individual * .85 + .15, uLawnFlowering);
        `);
    };
    petals.customProgramCacheKey=()=> 'lawn-flower-wind';
    flowers=new THREE.InstancedMesh(flowerGeometry(),petals,Math.ceil(capacity*.45));
    flowers.name='手机草地野花';
    flowers.frustumCulled=false;
    flowers.count=0;
    flowers.visible=false;
    flowers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(flowers);
  }


  const p = new THREE.Vector3(), inverse = new THREE.Matrix4();
  const matrix = new THREE.Matrix4();
  let lastX = Infinity, lastZ = Infinity;
  let nearRadius = NEAR, farRadius = FAR, nearDetail = 0, lastWind = -Infinity;
  function setDetail(variants) {
    detail=variants.map(({name,parts})=>{
      // Each variant gets its own instance buffer. Bound the near-field cost on mobile.
      const meshes=parts.map(({geometry,material})=>{
        addPlantSway(material,wind);
        const batch=new THREE.InstancedMesh(geometry,material,8700);
        batch.name='手机风动草 · '+name;
        batch.count=0;batch.frustumCulled=false;
        batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        group.add(batch);
        return batch;
      });
      return {meshes,count:0};
    });
    lastX=Infinity;
  }

  function setQuality(level) {
    nearRadius = [21, 27, NEAR][level];
    farRadius = [42,64,92][level]*CAMPUS_DETAIL_RANGE;
    nearDetail=[29,36,43][level];
    lastX = Infinity;
  }

  function update(camPos, now = 0) {
    wind.value=reduceMotion.matches?0:now/1000;
    p.copy(camPos).applyMatrix4(inverse);
    // 俯瞰时细草叶不足一个像素，草坪底纹继续显示。
    if (p.y > (heightAt(p.x, p.z) ?? 2) + 43*CAMPUS_DETAIL_RANGE) {
      mesh.count = 0;
      if (flowers) flowers.count=0;
      for (const {meshes} of detail) for (const batch of meshes) batch.count=0;
      lastX = Infinity;
      return;
    }
    if ((p.x - lastX) ** 2 + (p.z - lastZ) ** 2 < 6 ** 2) return;
    lastX = p.x; lastZ = p.z;
    let count = 0, flowerCount = 0;
    for (const variant of detail) variant.count=0;

    function place(x, z, hash, nearby, detailed=false) {
      const y = heightAt(x, z);
      if (y === undefined || (surfaceAt(x, z) ?? y) - y > .10 ||
          blockedAt?.(x,z,y) || waterAt?.(x,z)!==undefined) return;
      const angle = ((hash >>> 16) & 255) / 255 * Math.PI * 2;
      const height = .65 + .35 * ((hash >>> 24) & 255) / 255;
      matrix.makeRotationY(angle);
      matrix.elements[5] = height * (mobile ? 1.62 : 1);
      matrix.setPosition(x, y - .006, z);
      if (detailed && detail.length) {
        const variation=detail[(hash>>>11)%detail.length];
        if (variation.count<variation.meshes[0].instanceMatrix.count) {
          const spread=.84+.32*((hash>>>7)&255)/255;
          for (const index of [0,2,8,10]) matrix.elements[index]*=spread;
          matrix.elements[5]=height*(1.01+.26*Math.sin(x*.16+z*.12)**2);
          for (const batch of variation.meshes) batch.setMatrixAt(variation.count,matrix);
          variation.count++;
        }
      } else mesh.setMatrixAt(count++, matrix);
      if (flowers && flowerCount < flowers.instanceMatrix.count && nearby && (hash >>> 6 & 255) < (meadowAt?.(x,z)===undefined ? 33 : 157)) {
        matrix.elements[5]=height+.38;
        flowers.setMatrixAt(flowerCount,matrix);
        flowers.setColorAt(flowerCount++,flowerColors[hash >>> 12 & 3]);
      }
    }

    function fill(radius, stride, innerRadius) {
      const grid = STEP * stride;
      for (let i = Math.floor((p.x - radius) / grid); i <= Math.ceil((p.x + radius) / grid); i++) {
        for (let j = Math.floor((p.z - radius) / grid); j <= Math.ceil((p.z + radius) / grid); j++) {
          const hash = (Math.imul(i * stride, 73856093) ^ Math.imul(j * stride, 19349663)) >>> 0;
          const x = (i * stride + ((hash & 255) / 255 - .5) * .8) * STEP;
          const z = (j * stride + (((hash >>> 8) & 255) / 255 - .5) * .8) * STEP;
          const distance = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (distance >= radius ** 2 || distance < innerRadius ** 2) continue;
          const detailed=stride<=2&&distance<=nearDetail**2;
          place(x, z, hash, stride <= 2, detailed);
          if (stride === 1 && x > -156 && x < -103 && z > 210 && z < 413) {
            const px = x + .32, pz = z + .27;
            if (meadowAt?.(px, pz) !== undefined) place(px, pz, ~hash, true, detailed);
          }
        }
      }
    }

    fill(nearRadius,1,0);
    fill(nearRadius*CAMPUS_DETAIL_RANGE,2,nearRadius);
    fill(farRadius,COARSE,nearRadius*CAMPUS_DETAIL_RANGE);
    for (const variant of detail) for (const batch of variant.meshes) {
      batch.count=variant.count;
      batch.instanceMatrix.needsUpdate=true;
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (flowers) {
      flowers.count=flowerCount;
      flowers.instanceMatrix.needsUpdate=true;
      if (flowers.instanceColor) flowers.instanceColor.needsUpdate=true;
    }
  }

  function attach(model) {
    group.position.copy(model.position);
    group.scale.copy(model.scale);
    group.updateMatrixWorld(true);
    inverse.copy(group.matrixWorld).invert();
    lastX = lastZ = Infinity;
  }

  function setSeason(key,dormancy,moving,dt,bloom) {
    if (!flowers) return false;
    flowering.value=key==='autumn'?Math.max(bloom,.19):bloom;
    const visible=flowering.value>.006;
    if (flowers.visible===visible) return false;
    flowers.visible=visible;
    return true;
  }

  function tickWind(now) {
    if (reduceMotion.matches||!detail.some(variant=>variant.meshes[0].count)||now-lastWind<1000/20) return false;
    lastWind=now;
    return true;
  }

  return { group, update, attach, setQuality, setSeason, setDetail, tickWind, get count() { return mesh.count+detail.reduce((sum,variant)=>sum+variant.count,0); } };
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
