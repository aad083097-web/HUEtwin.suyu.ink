import * as THREE from 'three';
import { fx, patchMaterial } from './materialFx.js';
import { flowerGeometry } from './grass.js';
import { SCENERY_PRESETS } from './render-range.mjs';

const STEP = .9;
const TILE = 72;
const COMPONENTS = 4;
const PAUSE = () => new Promise(resolve => setTimeout(resolve, 0));
const NAMES = ['草坪 · 远景贴图', '草坪 · 原版 LOD2', '草坪 · 原版 LOD1', '草坪 · 季节野花'];

function instancedGeometry(source) {
  const geometry=new THREE.InstancedBufferGeometry();
  for (const [name,attribute] of Object.entries(source.attributes)) geometry.setAttribute(name,attribute);
  geometry.setIndex(source.index);
  return geometry;
}

function billboard(span) {
  // The oversized triangle contains a whole UV square. The fragment shader
  // discards its margins and keeps the grass's original cutout silhouette.
  const h=span*.5;
  const mesh=new THREE.InstancedBufferGeometry();
  mesh.setAttribute('position',new THREE.Float32BufferAttribute([-h,-h,0,h*3,-h,0,-h,h*3,0],3));
  mesh.setAttribute('aGrassAtlasUV',new THREE.Float32BufferAttribute([0,0,2,0,0,2],2));
  return mesh;
}

function grassMaterial(tier, bands, wind, asset, atlas, mobile) {
  const far=tier===0, bloom=tier===3;
  let material;
  if (far) {
    material=new THREE.MeshBasicMaterial({color:asset.material.color,side:THREE.DoubleSide});
  } else if (bloom) {
    material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,side:THREE.DoubleSide});
    patchMaterial(material,'foliage');
  } else {
    material=asset.material.clone();
    material.onBeforeCompile=asset.material.onBeforeCompile;
    if (mobile) material.alphaTest=Math.max(material.alphaTest,.45);
  }
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=(shader,renderer)=>{
    compile(shader,renderer);
    shader.uniforms.uGrassBands=bands;
    shader.uniforms.uGrassWind=wind;
    if (bloom) shader.uniforms.uBloom=fx.uBloom;
    if (far) {
      Object.assign(shader.uniforms,fx);
      shader.uniforms.uGrassAtlas={value:atlas.map};
      shader.uniforms.uAtlasCenter={value:atlas.center.y};
      shader.uniforms.uAtlasTexel={value:atlas.texel};
    }
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aGrassRoot;
        uniform vec4 uGrassBands;
        uniform vec2 uGrassWind;
        ${bloom?'uniform float uBloom;':''}
        ${far?'attribute vec2 aGrassAtlasUV; uniform float uAtlasCenter; varying vec2 vGrassUV; varying float vGrassOverhead;':''}
        varying vec2 vGrassTransition;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float grassAngle=aGrassRoot.w*6.2831853;
        mat2 grassRotation=mat2(cos(grassAngle),sin(grassAngle),-sin(grassAngle),cos(grassAngle));
        objectNormal.xz=grassRotation*objectNormal.xz;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 rootWorld=(modelMatrix * vec4(aGrassRoot.xyz,1.0)).xyz;
        vec3 eye=cameraPosition-rootWorld;
        // 分层只看水平距离：以前用 length(eye)，相机飞高 60m 时距离直接 >60，
        // near/middle 两层 alpha 全归零，草整片消失（自由视角一升高就光板）。
        float distanceToGrass=length(eye.xz);
        float seed=aGrassRoot.w;
        float jitter=(seed-.5)*2.5;
        float middle=1.0-smoothstep(uGrassBands.x+jitter,uGrassBands.y+jitter,distanceToGrass);
        float near=1.0-smoothstep(uGrassBands.z+jitter,uGrassBands.w+jitter,distanceToGrass);
        vGrassTransition=vec2(near,near+(1.0-near)*middle);
        float heightScale=mix(.65,1.0,seed)*${mobile?'1.62':'1.0'};
        ${far?`
          vec3 facing=eye/max(.001,length(eye));   // 这里要用三维方向（判断俯视程度），不能拿水平距离当分母
          vec3 right=vec3(facing.z,0.,-facing.x);
          right=length(right)>.001?normalize(right):vec3(1.,0.,0.);
          vec3 up=cross(facing,right);
          vGrassUV=aGrassAtlasUV;
          vGrassOverhead=smoothstep(.28,.89,abs(facing.y));
          transformed=(right*position.x+up*position.y)*heightScale+vec3(0.,uAtlasCenter*heightScale,0.);
          if (vGrassTransition.y>=.999) transformed=vec3(0.);
        `:`
          transformed.xz=grassRotation*transformed.xz;
          transformed.y*=heightScale;
          ${bloom?'transformed*=near*smoothstep(seed*.65,seed*.65+.30,uBloom);':''}
          ${tier>=2?`
          if (near>0.0 && uGrassWind.y>0.0) {
            float wave=.65*sin(uGrassWind.x*2.1-dot(aGrassRoot.xz,vec2(.16,.087)))
                      +.35*sin(uGrassWind.x*4.2-dot(aGrassRoot.xz,vec2(.29,-.22)));
            float tip=max(0.,transformed.y);
            transformed.xz+=vec2(.88,.48)*tip*smoothstep(0.,.25,tip)*(.12+wave*.56)*near*uGrassWind.y;
          }`:''}
        `}
        transformed+=aGrassRoot.xyz;`);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vGrassTransition;
        ${far?`varying vec2 vGrassUV; varying float vGrassOverhead;
          uniform sampler2D uGrassAtlas; uniform float uAtlasTexel;
          uniform float uGrassCure,uWinterCover,uSnow,uWet,uDay; uniform vec3 uLightTint;`:''}`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        ${bloom?'':`
        float dither=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        ${far?'if (dither < vGrassTransition.y) discard;':tier===1
          ?'if (dither < vGrassTransition.x || dither >= vGrassTransition.y) discard;'
          :'if (dither >= vGrassTransition.x) discard;'}
        `}`);
    if (far) {
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <map_fragment>', `
          if (min(vGrassUV.x,vGrassUV.y)<0.0 || max(vGrassUV.x,vGrassUV.y)>1.0) discard;
          vec2 uv=(vGrassUV*(1.0-uAtlasTexel)+uAtlasTexel*.5)*vec2(.5,1.0);
          vec4 grassTexel=mix(texture2D(uGrassAtlas,uv),texture2D(uGrassAtlas,uv+vec2(.5,0.)),vGrassOverhead);
          if (grassTexel.a<.27) discard;
          diffuseColor.rgb*=grassTexel.rgb/max(grassTexel.a,.25);
        `)
        .replace('#include <opaque_fragment>', `
          outgoingLight=mix(outgoingLight,vec3(.36,.29,.11),uGrassCure);
          outgoingLight=mix(outgoingLight,vec3(.82,.88,.94),max(uWinterCover,uSnow*.68));
          outgoingLight*=(1.0-uWet*.18)*mix(.22,.91,uDay)*uLightTint;
          #include <opaque_fragment>`);
    }
  };
  material.customProgramCacheKey=()=> 'synty-campus-grass-'+tier+'-'+Number(mobile);
  return material;
}

export async function createCampusGrass({model, bounds, heightAt, canPlant, canSample, renderView, mobileFlowers=false, asset, atlas}) {
  const group = new THREE.Group();
  group.name = '校园草坪 LOD';
  group.position.copy(model.position);
  group.scale.copy(model.scale);
  const scale = model.scale.x;
  const terrain = bounds.clone().applyMatrix4(model.matrixWorld.clone().invert());
  const minX = Math.floor(terrain.min.x / STEP), maxX = Math.ceil(terrain.max.x / STEP);
  const minZ = Math.floor(terrain.min.z / STEP), maxZ = Math.ceil(terrain.max.z / STEP);
  const viewport = new THREE.Vector3(), lastUpdate = new THREE.Vector3(Infinity, 0, 0);
  const bands = {value:new THREE.Vector4(...SCENERY_PRESETS.balanced.grassBands)};
  const wind = {value:new THREE.Vector2()};
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const tiles = [];
  const baseMesh=billboard(atlas.span), baseMaterial=grassMaterial(0,bands,wind,asset,atlas,mobileFlowers);
  const padding=Math.max(2.5,atlas.span*scale*2);
  let readyAt = performance.now() + 9, total = 0;
  const point = new THREE.Vector3();

  // All static planting points are settled before the first playable frame.
  for (let tileX = minX; tileX <= maxX; tileX += TILE) {
    for (let tileZ = minZ; tileZ <= maxZ; tileZ += TILE) {
      const roots = [];
      const box = new THREE.Box3();
      const endX = Math.min(tileX + TILE, maxX + 1), endZ = Math.min(tileZ + TILE, maxZ + 1);
      for (let i = tileX; i < endX; i++) {
        for (let j = tileZ; j < endZ; j++) {
          const mixed = Math.imul(i,73856093) ^ Math.imul(j,19349663);
          const hash = Math.imul(mixed ^ (mixed >>> 13),1274126177) >>> 0;
          const x = (i + .1 + (hash & 255) * .8 / 255) * STEP;
          const z = (j + .1 + ((hash >>> 8) & 255) * .8 / 255) * STEP;
          if (!canSample(x,z)) continue;
          const y = heightAt(x,z);
          if (y === undefined || !canPlant(x,z,y)) continue;
          roots.push(x,y-.004,z,(hash>>>16)/65535);
          box.expandByPoint(point.set(x,y,z));
        }
        if (performance.now() >= readyAt) {
          await PAUSE();
          readyAt = performance.now() + 9;
        }
      }
      if (!roots.length) continue;
      const points = new Float32Array(roots);
      const geometry=instancedGeometry(baseMesh);
      geometry.setAttribute('aGrassRoot',new THREE.InstancedBufferAttribute(points,COMPONENTS));
      geometry.instanceCount = points.length/COMPONENTS;
      box.expandByScalar(atlas.span*2);
      geometry.boundingBox = box;
      geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(geometry,baseMaterial);
      mesh.name = NAMES[0];
      group.add(mesh);
      total += geometry.instanceCount;
      tiles.push({box,points,mesh,world:box.clone().applyMatrix4(model.matrixWorld)});
    }
  }

  const sourceGeometry=[null,asset.middleGeometry??asset.geometry,asset.geometry,mobileFlowers?flowerGeometry():null];
  const detail = (mobileFlowers?[1,2,3]:[1,2]).map(tier=>{
    const outer = Math.max(...Object.values(SCENERY_PRESETS).map(profile=>profile.grassBands[tier===1?1:3]));
    const side = 2 * ((outer + padding) / scale + STEP * 2);
    const capacity = Math.ceil(side / STEP) ** 2;
    const geometry=instancedGeometry(sourceGeometry[tier]);
    const roots = new THREE.InstancedBufferAttribute(new Float32Array(capacity * COMPONENTS), COMPONENTS)
      .setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aGrassRoot',roots);
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry,grassMaterial(tier,bands,wind,asset,atlas,mobileFlowers));
    mesh.name = NAMES[tier];
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    return {mesh,roots};
  });
  const outsideView = [];
  let visibilityVersion = -1, hasNearGrass = false, lastWind = -Infinity, blooms = false;
  group.userData.plantingPoints = total;

  renderView(view=>{
    if (visibilityVersion!==view.version) {
      visibilityVersion=view.version;
      outsideView.length=0;
      for (const {mesh,world} of tiles) {
        if (!view.frustum.intersectsBox(world)||view.occluded(world)) outsideView.push(mesh);
      }
    }
    for (const mesh of outsideView) view.hide(mesh);
    viewport.copy(view.eye).sub(model.position).divide(model.scale);
    const flower = mobileFlowers && fx.uBloom.value>.006;
    if (viewport.distanceToSquared(lastUpdate) < (1/scale)**2 && flower===blooms) return;
    lastUpdate.copy(viewport);
    blooms=flower;
    const middleRange = (bands.value.y + padding) / scale;
    const nearRange = (bands.value.w + padding) / scale;
    let middleCount = 0, nearCount = 0, flowerCount=0;
    const middleRoots = detail[0].roots.array;
    const nearRoots = detail[1].roots.array;
    const flowerRoots = detail[2]?.roots.array;
    for (const tile of tiles) {
      // 只用「水平距离」判断远近：草是铺在地上的，相机飞高以后垂直距离几十米，
      // 用三维距离会把附近的 tile 全部判成"太远"→ 一根 3D 草都不生成（自由视角一飞高就只剩远景贴图）。
      const vx = Math.min(Math.max(viewport.x, tile.box.min.x), tile.box.max.x);
      const vz = Math.min(Math.max(viewport.z, tile.box.min.z), tile.box.max.z);
      const fx = viewport.x - vx, fz = viewport.z - vz;
      if (fx * fx + fz * fz > middleRange * middleRange) continue;
      const points = tile.points;
      for (let i = 0; i < points.length; i += COMPONENTS) {
        const dx = viewport.x - points[i], dz = viewport.z - points[i + 2];
        const d2 = dx * dx + dz * dz;
        if (d2 > middleRange * middleRange) continue;
        for (let j=0;j<COMPONENTS;j++) middleRoots[middleCount*COMPONENTS+j]=points[i+j];
        middleCount++;
        if (d2 > nearRange**2) continue;
        for (let j=0;j<COMPONENTS;j++) nearRoots[nearCount*COMPONENTS+j]=points[i+j];
        nearCount++;
        if (flower && points[i+3]<.125) {
          for (let j=0;j<COMPONENTS;j++) flowerRoots[flowerCount*COMPONENTS+j]=points[i+j];
          flowerCount++;
        }
      }
    }
    hasNearGrass = nearCount>0;
    const counts=mobileFlowers?[middleCount,nearCount,flowerCount]:[middleCount,nearCount];
    for (const [index,count] of counts.entries()) {
      const {mesh,roots} = detail[index];
      mesh.visible = count>0;
      mesh.geometry.instanceCount = count;
      if (!count) continue;
      roots.clearUpdateRanges();
      roots.addUpdateRange(0,count*COMPONENTS);
      roots.needsUpdate = true;
    }
  });

  return {
    group,
    setScenery(profile) {
      const next = profile.grassBands;
      if (bands.value.x===next[0]) return;
      bands.value.fromArray(next);
      lastUpdate.x = Infinity;
    },
    tickWind(now, rain) {
      const strength = reducedMotion.matches ? 0 : .94 + rain * .38;
      if (!strength || !hasNearGrass) {
        if (!wind.value.y) return false;
        wind.value.y=0;
        return true;
      }
      if (now-lastWind<1/24) return false;
      wind.value.set(now,strength);
      lastWind=now;
      return true;
    },
  };
}
