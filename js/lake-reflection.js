import * as THREE from 'three';
import {createLakeSilhouette} from './lake-silhouette.js?v=20261217-jlu17';
import {tierOf} from './quality-tiers.mjs';

// 分档倒影（参数见 quality-tiers.mjs）：
//   流畅：关（水面只用材质里的天空渐变与高光，不渲染镜面 pass）
//   均衡：256×144、每 2 帧、只画地形与建筑（不画树冠）
//   高画质：512×288、每 2 帧、树冠减半
//   电影：640×360、每帧、完整场景
// 镜面和主画面必须用同一帧的相机，把旧视点的透视图投到新视点的水面会拉长岸边的物体。
export function createLakeReflection() {
  const mirror = new THREE.PerspectiveCamera();
  const frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), corner = new THREE.Vector4();
  const direction = new THREE.Vector3(), savedSky = new THREE.Vector3();
  const water = [], bodies = [], hidden = [];
  const tmpCenter = new THREE.Vector3();
  const uniforms = {
    pnMirror: {value: null}, pnMirrorVP: {value: new THREE.Matrix4()}, pnMirrorStrength: {value: 0},
  };
  const stats = {frames: 0, active: false};
  let lake, campusLake, target, shore, crownFull = 0, mirrorFrame = 0, lastMode;
  function prepare(model, trees, sky, terrain) {
    const shoreBounds = campusLake || lake;
    if (!shoreBounds || shore) return;
    shore = createLakeSilhouette(model, shoreBounds, trees, sky, terrain);
    stats.shoreTriangles = shore.triangles;
    stats.trees = shore.trees;
    crownFull = shore.trees;
  }
  // Reuse the actual lamp halo positions. Single draw inside the existing mirror pass.
  let glints;
  function attachLights(night) {
    if(!shore||!night) return;
    night.group.traverse(o=>{
      if(!o.isPoints||glints) return;
      o.updateWorldMatrix(true,false);
      const material=new THREE.ShaderMaterial({
        uniforms:{light:{value:0},pixels:{value:1}},
        transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
        vertexShader:`
          uniform float pixels;
          varying float fade;
          void main(){
            vec4 v=modelViewMatrix*vec4(position,1.);
            gl_Position=projectionMatrix*v;
            fade=1.-smoothstep(100.,330.,-v.z);
            gl_PointSize=pixels*clamp(1150./max(1.,-v.z),10.,24.);
          }`,
        fragmentShader:`
          uniform float light;
          varying float fade;
          void main(){
            vec2 p=gl_PointCoord*2.-1.;
            float core=exp(-dot(p,p)*60.);
            float tail=exp(-abs(p.x)*16.-abs(p.y)*2.6)*(.56+.44*sin(31.*p.y+gl_FragCoord.x));
            gl_FragColor=vec4(1.,.65,.24,light*fade*(core+1.25*tail));
          }`
      });
      glints=new THREE.Points(o.geometry,material);
      glints.applyMatrix4(o.matrixWorld);
      glints.frustumCulled=false;
      glints.renderOrder=8;
      shore.scene.add(glints);
      stats.lampPoints=o.geometry.attributes.position.count;
    });
  }
  function add(mesh, bounds, { isCampus = true } = {}) {
    water.push(mesh);
    const box = bounds.clone();
    const center = box.getCenter(new THREE.Vector3());
    bodies.push({ mesh, bounds: box, height: box.max.y, center, isCampus });
    lake = lake ? lake.clone().union(box) : box.clone();
    if (isCampus) campusLake = campusLake ? campusLake.clone().union(box) : box.clone();
  }

  // 日漫描边读取深度。透明湖水仍混合湖床颜色，但深度必须来自水面。
  const originalDepth = new WeakMap();
  function setAnimeDepth(enabled) {
    for (const mesh of water) {
      const mat = mesh.material;
      if (!mat?.transparent) continue;
      if (!originalDepth.has(mat)) originalDepth.set(mat,mat.depthWrite);
      mat.depthWrite = enabled || originalDepth.get(mat);
    }
  }
  function patch(material) {
    material.defines.PN_LAKE_MIRROR = '';
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D pnMirror;
          uniform mat4 pnMirrorVP;
          uniform float pnMirrorStrength;
        `)
        .replace('#include <opaque_fragment>', `
          if (cameraPosition.y > vWorldPosFx.y && pnMirrorStrength > .0 && uIce < .95) {
            vec3 lakeView = normalize(cameraPosition - vWorldPosFx);
            float fresnel = pow(1. - clamp(lakeView.y,0.,1.),3.);
            vec4 proj = pnMirrorVP * vec4(vWorldPosFx, 1.);
            vec2 uv = .5 + .5 * proj.xy / max(.001, proj.w);
            uv += lakeSlope * vec2(.012, .048) * mix(1., .35, fresnel);
            vec2 edge = min(uv, 1. - uv);
            float valid = smoothstep(.002,.042,min(edge.x, edge.y));
            vec3 mirrored = texture2D(pnMirror, uv).rgb * vec3(.79,.88,.91);
            outgoingLight = mix(outgoingLight, mirrored, pnMirrorStrength * valid * (.23 + .56*fresnel) * (1. - uIce));
          }
          #include <opaque_fragment>`);
    };
  }

  function render(renderer, scene, camera, sky, mode, ice, light=0) {
    const cfg = tierOf(mode).reflection;
    if (mode !== lastMode) { lastMode = mode; mirrorFrame = 0; }
    // 流畅档：关掉镜面 pass（低档不花这份 GPU）
    if (!cfg.enabled) {
      if (target) { target.dispose(); target = uniforms.pnMirror.value = null; }
      uniforms.pnMirrorStrength.value = 0;
      stats.active = false;
      if (glints) glints.visible = false;
      return;
    }
    // 均衡/高画质每 2 帧更新一次镜面：跳过的帧沿用上一帧贴图与强度，不闪
    const every = Math.max(1, cfg.every || 1);
    mirrorFrame++;
    if ((mirrorFrame - 1) % every !== 0) return;
    const full = mode === 'uhd';
    const width = cfg.width;
    if(glints){
      glints.visible=light>.015;
      glints.material.uniforms.light.value=light;
      glints.material.uniforms.pixels.value=width/320;
    }
    if (target && target.width !== width) {
      target.dispose();
      target = uniforms.pnMirror.value = null;
    }
    // 岸景树冠按档位精简：均衡不画树，高画质减半，电影完整
    if (shore?.crown) {
      const trees = cfg.trees || 'full';
      shore.crown.count = trees === 'none' ? 0 : trees === 'half' ? Math.floor(crownFull / 2) : crownFull;
      shore.crown.visible = shore.crown.count > 0;
      stats.treeInstances = shore.crown.count;
    }
    const enabled = (full || shore) && bodies.length > 0 && camera.isPerspectiveCamera && ice < .95;
    stats.active = false;
    uniforms.pnMirrorStrength.value = 0;
    if (!enabled) return;
    camera.updateWorldMatrix(true, false);
    mirror.position.setFromMatrixPosition(camera.matrixWorld);
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(vp);
    // 在所有视野内且高于水面的水体中挑选离镜头最近的一处作为当前镜面平面，
    // 兼顾精工湖、图书馆西侧、一社区东南、三食堂对面湿地及校外河流，单帧仍只做一次镜像渲染不掉帧。
    let active = null, bestDist = Infinity, bestCenter = Infinity, activeRange = 90;
    for (const body of bodies) {
      if (!body.mesh.visible) continue;
      const alt = mirror.position.y - body.height;
      if (alt <= .025) continue;
      const range = body.isCampus
        ? Math.min(520, 90 + alt * 4)
        : Math.min(900, 140 + alt * 5);
      const dist = body.bounds.distanceToPoint(mirror.position);
      if (dist >= range) continue;
      if (!frustum.intersectsBox(body.bounds)) continue;
      const cDist = tmpCenter.copy(body.center).distanceTo(mirror.position);
      const closer = dist < bestDist - .05
        || (Math.abs(dist - bestDist) <= .05 && ((body.isCampus && !active?.isCampus) || cDist < bestCenter));
      if (closer) {
        active = body;
        bestDist = dist;
        bestCenter = cDist;
        activeRange = range;
      }
    }
    if (!active) return;
    const height = active.height;
    const weight = 1 - THREE.MathUtils.smoothstep(bestDist, activeRange * .78, activeRange);
    mirror.position.y = 2 * height - mirror.position.y;
    camera.getWorldDirection(direction);
    direction.y *= -1;
    mirror.up.setFromMatrixColumn(camera.matrixWorld, 1).negate();
    mirror.up.y *= -1;
    mirror.lookAt(direction.add(mirror.position));
    mirror.updateMatrixWorld();
    mirror.near = camera.near;
    mirror.far = camera.far;
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    const p = mirror.projectionMatrix.elements;
    p[0] *= .9;
    p[5] *= .9;
    // 把镜像相机的近裁面贴在湖面，防止水底、地基遮住湖对岸。
    plane.normal.set(0,1,0);
    plane.constant = -height;
    plane.applyMatrix4(mirror.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    corner.set((Math.sign(clip.x)+p[8])/p[0], (Math.sign(clip.y)+p[9])/p[5], -1, (1+p[10])/p[14]);
    if (clip.dot(corner) < 1e-5) return;
    clip.multiplyScalar(2 / clip.dot(corner));
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();

    target ??= new THREE.WebGLRenderTarget(width, width * 9/16);
    const previous = renderer.getRenderTarget();
    const shadow = renderer.shadowMap;
    const {autoUpdate, needsUpdate} = shadow;
    savedSky.copy(sky.position);
    try {
      if (full) for (const mesh of water) if (mesh.visible) {
        hidden.push(mesh);
        mesh.visible = false;
      }
      shadow.autoUpdate = shadow.needsUpdate = false;
      (full ? sky : shore.dome).position.copy(mirror.position);
      renderer.setRenderTarget(target);
      renderer.render(full ? scene : shore.scene, mirror);
      uniforms.pnMirror.value = target.texture;
      uniforms.pnMirrorVP.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
      uniforms.pnMirrorStrength.value = weight;
      stats.active = true;
      stats.frames++;
    } finally {
      renderer.setRenderTarget(previous);
      sky.position.copy(savedSky);
      shadow.autoUpdate = autoUpdate;
      shadow.needsUpdate = needsUpdate;
      for (const mesh of hidden) mesh.visible = true;
      hidden.length = 0;
    }
  }
  return {uniforms, setAnimeDepth, attachLights, add, patch, prepare, render, stats};
}
