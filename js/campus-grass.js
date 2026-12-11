import * as THREE from 'three';
import { fx, vegFx, GRASS_TINT_GLSL, patchMaterial } from './materialFx.js';
import { SCENERY_PRESETS } from './render-range.mjs';

const STEP = .9;
const TILE = 72;
const COMPONENTS = 4;
const DETAIL_HEIGHT = 23;
const PAUSE = () => new Promise(resolve => setTimeout(resolve, 0));
const NAMES = ['草坪 · 远景贴图', '草坪 · 原版 LOD2', '草坪 · 原版 LOD1'];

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
  const far=tier===0;
  let material;
  if (far) {
    material=new THREE.MeshBasicMaterial({color:asset.material.color,side:THREE.DoubleSide});
  } else {
    material=asset.material.clone();
    material.defines={...asset.material.defines};
    material.onBeforeCompile=asset.material.onBeforeCompile;
    if (mobile) material.alphaTest=Math.max(material.alphaTest,.45);
  }
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=(shader,renderer)=>{
    compile(shader,renderer);
    shader.uniforms.uGrassBands=bands;
    shader.uniforms.uGrassWind=wind;
    if (far) {
      Object.assign(shader.uniforms,fx,vegFx);
      shader.uniforms.uGrassAtlas={value:atlas.map};
      shader.uniforms.uAtlasCenter={value:atlas.center.y};
      shader.uniforms.uAtlasTexel={value:atlas.texel};
    }
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aGrassRoot;
        uniform vec4 uGrassBands;
        uniform vec2 uGrassWind;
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
        // Switch the same roots to camera-facing coverage for steep overhead views.
        float groundDetail=1.-smoothstep(7.,${DETAIL_HEIGHT.toFixed(1)},abs(eye.y));
        near*=groundDetail;
        middle*=groundDetail;
        vGrassTransition=vec2(near,near+(1.0-near)*middle);
        float heightScale=mix(.65,1.0,seed)*${mobile?'1.12':'1.0'};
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
          uniform float uGrassCure,uWinterCover,uSnow,uWet,uDay,uGrassMix;
          uniform vec3 uLightTint,uGrassColor;
          ${GRASS_TINT_GLSL}`:''}`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        float dither=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        ${far?'if (dither < smoothstep(.28, 1., vGrassTransition.y)) discard;':tier===1
          ?'if (dither < smoothstep(.28, 1., vGrassTransition.x) || dither >= vGrassTransition.y) discard;'
          :'if (dither >= vGrassTransition.x) discard;'}
        `);
    if (far) {
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <map_fragment>', `
          if (min(vGrassUV.x,vGrassUV.y)<0.0 || max(vGrassUV.x,vGrassUV.y)>1.0) discard;
          vec2 uv=(vGrassUV*(1.0-uAtlasTexel)+uAtlasTexel*.5)*vec2(.5,1.0);
          vec4 grassTexel=mix(texture2D(uGrassAtlas,uv),texture2D(uGrassAtlas,uv+vec2(.5,0.)),vGrassOverhead);
          if (grassTexel.a<.27) discard;
          diffuseColor.rgb*=grassTexel.rgb/max(grassTexel.a,.25);
          float grassLuma = dot(diffuseColor.rgb, vec3(.299,.587,.114));
          float green = smoothstep(.01,.08,diffuseColor.g-max(diffuseColor.r,diffuseColor.b));
          diffuseColor.rgb = mix(diffuseColor.rgb,uGrassColor*(grassLuma*2.2+.06),uGrassMix*green);
          diffuseColor.rgb = fxGrassTint(diffuseColor.rgb);
        `)
        .replace('#include <opaque_fragment>', `
          outgoingLight=mix(outgoingLight,vec3(.82,.88,.94),max(uWinterCover,uSnow*.68));
          outgoingLight*=(1.0-uWet*.22)*mix(.20,.74,uDay)*uLightTint;
          #include <opaque_fragment>`);
    }
  };
  material.customProgramCacheKey=()=> 'synty-campus-grass-'+tier+'-'+Number(mobile);
  return material;
}

function readRootKeys(encoded) {
  const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
  const view = new DataView(bytes.buffer), keys = new Set();
  for (let offset = 0; offset < bytes.length; offset += 4) keys.add(view.getUint32(offset,true));
  return keys;
}

export async function createCampusGrass({model, bounds, heightAt, canPlant, canSample, renderView, mobile=false, asset, atlas, plantingOverrides}) {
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
  const baseMesh=billboard(atlas.span), baseMaterial=grassMaterial(0,bands,wind,asset,atlas,mobile);
  const padding=Math.max(2.5,atlas.span*scale*2);
  let readyAt = performance.now() + 9, total = 0;
  const point = new THREE.Vector3();

  // A small delta preserves the exact planting mask from the full-detail model.
  const include = plantingOverrides ? readRootKeys(plantingOverrides.add) : null;
  const exclude = plantingOverrides ? readRootKeys(plantingOverrides.remove) : null;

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
          const key = (i+1024)*4096+j+1024;
          const original = include?.has(key);
          if (!original && (exclude?.has(key) || !canSample(x,z))) continue;
          const y = heightAt(x,z);
          if (y === undefined || !canPlant(x,z,y,original)) continue;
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
      box.expandByScalar(atlas.span*2);
      total += points.length/COMPONENTS;
      tiles.push({box, points, world:box.clone().applyMatrix4(model.matrixWorld), mesh:null, lastVisible:0});
    }
  }

  const sourceGeometry=[null,asset.middleGeometry??asset.geometry,asset.geometry];
  const detail = [1,2].map(tier=>{
    const outer = Math.max(...Object.values(SCENERY_PRESETS).map(profile=>profile.grassBands[tier===1?1:3]));
    const side = 2 * ((outer + padding) / scale + STEP * 2);
    const capacity = Math.ceil(side / STEP) ** 2;
    const geometry=instancedGeometry(sourceGeometry[tier]);
    const roots = new THREE.InstancedBufferAttribute(new Float32Array(capacity * COMPONENTS), COMPONENTS)
      .setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aGrassRoot',roots);
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry,grassMaterial(tier,bands,wind,asset,atlas,mobile));
    mesh.name = NAMES[tier];
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    return {mesh,roots};
  });
  const renderedTiles = new Set();
  let visibleTiles = [];
  let visibilityVersion = -1, hasNearGrass = false, lastWind = -Infinity;
  group.userData.plantingPoints = total;

  function mount(tile) {
    const geometry = instancedGeometry(baseMesh);
    geometry.setAttribute('aGrassRoot', new THREE.InstancedBufferAttribute(tile.points, COMPONENTS));
    geometry.instanceCount = tile.points.length / COMPONENTS;
    geometry.boundingBox = tile.box;
    geometry.boundingSphere = tile.box.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(geometry, baseMaterial);
    mesh.name = NAMES[0];
    group.add(mesh);
    tile.mesh = mesh;
    renderedTiles.add(tile);
  }

  renderView(view=>{
    let changed = false;
    if (visibilityVersion !== view.version) {
      visibilityVersion = view.version;
      const now = performance.now();
      const next = tiles.filter(tile => view.frustum.intersectsBox(tile.world) && !view.occluded(tile.world));
      changed = next.length !== visibleTiles.length || next.some((tile, i) => tile !== visibleTiles[i]);
      visibleTiles = next;
      const visible = new Set(next);
      for (const tile of visibleTiles) {
        if (!tile.mesh) mount(tile);
        tile.mesh.visible = true;
        tile.lastVisible = now;
      }
      for (const tile of renderedTiles) {
        if (visible.has(tile)) continue;
        tile.mesh.visible = false;
        if (now - tile.lastVisible < 12000 || tile.world.distanceToPoint(view.eye) < 145) continue;
        const geometry = tile.mesh.geometry;
        // The billboard attributes are shared. Only release this tile's roots.
        for (const name of Object.keys(baseMesh.attributes)) geometry.deleteAttribute(name);
        geometry.dispose();
        group.remove(tile.mesh);
        tile.mesh = null;
        renderedTiles.delete(tile);
      }
      group.userData.residentTiles = renderedTiles.size;
      group.userData.visibleTiles = visibleTiles.length;
    }
    viewport.copy(view.eye).sub(model.position).divide(model.scale);
    if (!changed && viewport.distanceToSquared(lastUpdate) < (1/scale)**2) return;
    lastUpdate.copy(viewport);
    const middleRange = (bands.value.y + padding) / scale;
    const nearRange = (bands.value.w + padding) / scale;
    let middleCount = 0, nearCount = 0;
    const middleRoots = detail[0].roots.array;
    const nearRoots = detail[1].roots.array;
    for (const tile of visibleTiles) {
      if (view.eye.y > tile.world.max.y + DETAIL_HEIGHT + padding ||
          view.eye.y < tile.world.min.y - DETAIL_HEIGHT - padding) continue;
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

      }
    }
    hasNearGrass = nearCount>0;
    const counts=[middleCount,nearCount];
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
