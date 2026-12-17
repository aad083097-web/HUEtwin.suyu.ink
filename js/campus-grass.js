import * as THREE from 'three';
import {artMode} from './campus-art.js';
import { fx, vegFx, GRASS_TINT_GLSL, patchMaterial } from './materialFx.js?v=20261217-jlu17';
import { SCENERY_PRESETS } from './render-range.mjs';

// 布点间距（米）。SM_Env_Grass_01 缩到 0.7 后单丛约 1.3m 宽，
// 0.9m 的间距刚好微微叠一层、连成草坪；再密（0.62）只会让实例翻倍而看不出区别。
const STEP = 1.08;
// 手机上株距放大到 1.15m：布点要逐点做地面查询（每点数十次射线），
// 在手机上光这一步就几十秒，而且整套点集还要吃几十 MB 内存 —— 这是「手机端一直在加载」的主因之一。
const STEP_MOBILE = 1.65;
const TILE = 72;
const COMPONENTS = 4;
const DETAIL_HEIGHT = 23, ATLAS_HEIGHT = 46, FRINGE = 14;
// 草株随距离缩小的起止（米）。原来 75~135m 才缩，中景那一段（20~45m）
// 每丛都是一颗清晰的圆团，从高处看就是一片「点阵」。改成 30~58m 后，
// 中远景的草株在几个档位里迅速收细、融进地面的程序化草纹，
// 远处看到的是连片草坪，而不是一格一格的草球。
const FAR_DENSITY_START = 30;
const FAR_DENSITY_END = 58;
const PAUSE = () => new Promise(resolve => setTimeout(resolve, 0));
const NAMES = ['草坪 · 远景贴图', '草坪 · 原版 LOD2', '草坪 · 原版 LOD1'];

function instancedGeometry(source) {
  const geometry=new THREE.InstancedBufferGeometry();
  for (const [name,attribute] of Object.entries(source.attributes)) geometry.setAttribute(name,attribute);
  geometry.setIndex(source.index);
  return geometry;
}

function billboard(span) {
  // Keep rasterization inside the atlas footprint.
  const h=span*.5;
  const mesh=new THREE.InstancedBufferGeometry();
  mesh.setAttribute('position',new THREE.Float32BufferAttribute([-h,-h,0,h,-h,0,-h,h,0,h,h,0],3));
  mesh.setAttribute('aGrassAtlasUV',new THREE.Float32BufferAttribute([0,0,1,0,0,1,1,1],2));
  mesh.setIndex([0,1,2,2,1,3]);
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
    shader.uniforms.uCampusArt=artMode;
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
        uniform float uCampusArt;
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
        // 3D 草叶在俯视时只是侧影（几乎看不见），这种角度该交给带顶视贴图的远景 billboard。
        // 以前只按高度淡出（7m 起），8~20m 这段近处草叶已经淡掉、billboard 又还没接上 —— 就是那段「空窗期」。
        // 现在同时看俯角和高差：平视时哪怕贴脸也保留草叶，只有真的从上方往下看才切换到 billboard。
        vec3 eyeDir=eye/max(.001,length(eye));
        float aboveCamera=smoothstep(3.,6.,abs(eye.y));
        float overhead=smoothstep(.55,.85,abs(eyeDir.y))*aboveCamera;
        float groundDetail=(1.-smoothstep(6.,${DETAIL_HEIGHT.toFixed(1)},abs(eye.y)))*(1.-overhead);
        near*=groundDetail;
        middle*=groundDetail;
        vGrassTransition=vec2(near,near+(1.0-near)*middle);
        float heightScale=mix(.65,1.0,seed)*${mobile?'1.12':'1.0'};
        ${far?`
          // 稀疏化按水平距离：以前用 length(eye)，相机一飞高整片草都被判成「太远」而变矮变稀
          float thinning = smoothstep(${FAR_DENSITY_START.toFixed(1)}, ${FAR_DENSITY_END.toFixed(1)}, distanceToGrass);
          bool retained = seed < .5;
          heightScale *= 1. - smoothstep(uGrassBands.y, uGrassBands.y + ${FRINGE.toFixed(1)}, distanceToGrass);
          heightScale *= 1. - smoothstep(${DETAIL_HEIGHT.toFixed(1)}, ${ATLAS_HEIGHT.toFixed(1)}, abs(eye.y));
          heightScale *= retained ? mix(1., 1.24, thinning) : 1. - thinning;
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
          if (uCampusArt>.5) {
            float sway=sin(dot(aGrassRoot.xz,vec2(.29,.47)) + uGrassWind.x*1.7);
            transformed.xz+=vec2(.18,.08)*sway*transformed.y*near*uGrassWind.y;
            transformed.y*=(uCampusArt>1.5 && uCampusArt<2.5) ? .76 : .82+seed*.23;
          }
          // 中远景的草株随距离收细：不缩的话，20~45m 那一段每丛都是一颗
          // 边界清楚的圆团，从高处俯视就是一片「点阵」。收到 0.4 之后它们
          // 融进地面的程序化草纹里，看着才是连片草坪。
          {
            float fadeOut=smoothstep(uGrassBands.z, uGrassBands.y*1.15, distanceToGrass);
            transformed.y*=mix(1.0, .40, fadeOut);
            transformed.xz*=mix(1.0, .78, fadeOut);
          }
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
          if (grassTexel.a<.16) discard;
          diffuseColor.rgb*=grassTexel.rgb/max(grassTexel.a,.16);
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
  const step = mobile ? STEP_MOBILE : STEP;
  const minX = Math.floor(terrain.min.x / step), maxX = Math.ceil(terrain.max.x / step);
  const minZ = Math.floor(terrain.min.z / step), maxZ = Math.ceil(terrain.max.z / step);
  const viewport = new THREE.Vector3(), lastUpdate = new THREE.Vector3(Infinity, 0, 0);
  const bands = {value:new THREE.Vector4(...SCENERY_PRESETS.balanced.grassBands)};
  const wind = {value:new THREE.Vector2()};
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const tiles = [];
  const baseMesh=billboard(atlas.span), baseMaterial=grassMaterial(0,bands,wind,asset,atlas,mobile);
  const padding=Math.max(2.5,atlas.span*scale*2);
  // 草片比中景多覆盖一段，等 3D 草完全退场后再淡出。
  const middleOuter = Math.max(...Object.values(SCENERY_PRESETS).map(profile=>profile.grassBands[1]));
  const middleRangeMax = (middleOuter + FRINGE + padding) / scale;
  const billboardCapacity = Math.ceil(2 * middleRangeMax / step + 4) ** 2;
  const billboardGeometry = instancedGeometry(baseMesh);
  const billboardRoots = new THREE.InstancedBufferAttribute(new Float32Array(billboardCapacity * COMPONENTS), COMPONENTS)
    .setUsage(THREE.DynamicDrawUsage);
  billboardGeometry.setAttribute('aGrassRoot', billboardRoots);
  billboardGeometry.instanceCount = 0;
  const billboardMesh = new THREE.Mesh(billboardGeometry, baseMaterial);
  billboardMesh.name = NAMES[0];
  billboardMesh.frustumCulled = false;
  billboardMesh.visible = false;
  group.add(billboardMesh);
  let readyAt = performance.now() + 9, total = 0;
  let density = 1;   // 草密度：流畅 40% / 均衡 70% / 高画质与电影 100%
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
          const x = (i + .1 + (hash & 255) * .8 / 255) * step;
          const z = (j + .1 + ((hash >>> 8) & 255) * .8 / 255) * step;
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
      tiles.push({box, points, world:box.clone().applyMatrix4(model.matrixWorld)});
    }
  }

  const sourceGeometry=[null,asset.middleGeometry??asset.geometry,asset.geometry];
  const detail = [1,2].map(tier=>{
    const outer = Math.max(...Object.values(SCENERY_PRESETS).map(profile=>profile.grassBands[tier===1?1:3]));
    const side = 2 * ((outer + padding) / scale + step * 2);
    const capacity = Math.ceil(side / step) ** 2;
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
  // 为两次更新间的移动和转向预留距离，避免镜头边缘缺草。
  const footprint = new THREE.Sphere();
  const lastFrustum = new THREE.Frustum();
  let visibleTiles = [];
  let visibilityVersion = -1, hasNearGrass = false, lastWind = -Infinity;
  group.userData.plantingPoints = total;

  renderView(view=>{
    let changed = false;
    if (visibilityVersion !== view.version) {
      visibilityVersion = view.version;
      const next = tiles.filter(tile => view.frustum.intersectsBox(tile.world) && !view.occluded(tile.world));
      changed = next.length !== visibleTiles.length || next.some((tile, i) => tile !== visibleTiles[i]);
      visibleTiles = next;
      group.userData.visibleTiles = visibleTiles.length;
    }
    viewport.copy(view.eye).sub(model.position).divide(model.scale);
    const planes = view.frustum.planes;
    const turned = planes?.some((plane, i) =>
      plane.normal.distanceToSquared(lastFrustum.planes[i].normal) > .015 ** 2);
    if (!changed && !turned && viewport.distanceToSquared(lastUpdate) < (1/scale)**2) return;
    if (planes) lastFrustum.copy(view.frustum);
    lastUpdate.copy(viewport);
    const middleRange = (bands.value.y + padding) / scale;
    const atlasRange = middleRange + FRINGE / scale;
    const nearRange = (bands.value.w + padding) / scale;
    const atlasRange2 = atlasRange * atlasRange, nearRange2 = nearRange * nearRange;
    let middleCount = 0, nearCount = 0, billboardCount = 0;
    const middleRoots = detail[0].roots.array;
    const nearRoots = detail[1].roots.array;
    const billboardArray = billboardRoots.array;
    for (const tile of visibleTiles) {
      if (view.eye.y > tile.world.max.y + ATLAS_HEIGHT + padding ||
          view.eye.y < tile.world.min.y - ATLAS_HEIGHT - padding) continue;
      // 只用「水平距离」判断远近：草是铺在地上的，相机飞高以后垂直距离几十米，
      // 用三维距离会把附近的 tile 全部判成"太远"→ 一根 3D 草都不生成（自由视角一飞高就只剩远景贴图）。
      const vx = Math.min(Math.max(viewport.x, tile.box.min.x), tile.box.max.x);
      const vz = Math.min(Math.max(viewport.z, tile.box.min.z), tile.box.max.z);
      const fx = viewport.x - vx, fz = viewport.z - vz;
      if (fx * fx + fz * fz > atlasRange2) continue;
      const points = tile.points;
      for (let i = 0; i < points.length; i += COMPONENTS) {
        // 低档按固定随机量抽稀（近景/中景/远景贴片用同一批点，密度一致）
        if (density < 1 && points[i + 3] >= density) continue;
        const dx = viewport.x - points[i], dz = viewport.z - points[i + 2];
        const d2 = dx * dx + dz * dz;
        if (d2 > atlasRange2) continue;
        if (planes) {
          footprint.center.fromArray(points, i).multiply(model.scale).add(model.position);
          footprint.radius = padding + 1 + .015 * footprint.center.distanceTo(view.eye);
          if (!view.frustum.intersectsSphere(footprint)) continue;
        }
        // 俯视和中远景均由同一批贴片补足。
        if (billboardCount < billboardCapacity) {
          for (let j=0;j<COMPONENTS;j++) billboardArray[billboardCount*COMPONENTS+j]=points[i+j];
          billboardCount++;
        }
        // 与顶点着色器的抖动和俯视淡出对齐，留足 1 米移动余量。
        const height = Math.abs(viewport.y - points[i + 1]) * scale;
        if (height >= DETAIL_HEIGHT + 1) continue;
        const distance = Math.sqrt(d2) * scale;
        const jitter = (points[i + 3] - .5) * 2.5;
        if (distance > bands.value.y + jitter + 1) continue;
        if (height > 2 || distance + 1 > bands.value.z + jitter) {
          for (let j=0;j<COMPONENTS;j++) middleRoots[middleCount*COMPONENTS+j]=points[i+j];
          middleCount++;
        }
        if (d2 > nearRange2 || distance > bands.value.w + jitter + 1) continue;
        for (let j=0;j<COMPONENTS;j++) nearRoots[nearCount*COMPONENTS+j]=points[i+j];
        nearCount++;

      }
    }
    hasNearGrass = nearCount>0;
    billboardMesh.visible = billboardCount>0;
    billboardGeometry.instanceCount = billboardCount;
    if (billboardCount) {
      billboardRoots.clearUpdateRanges();
      billboardRoots.addUpdateRange(0,billboardCount*COMPONENTS);
      billboardRoots.needsUpdate = true;
    }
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
    setScenery(profile, nextDensity = 1) {
      const next = profile.grassBands;
      const nextDensityValue = Number.isFinite(nextDensity) ? nextDensity : 1;
      if (bands.value.x===next[0] && density===nextDensityValue) return;
      bands.value.fromArray(next);
      density = nextDensityValue;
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
