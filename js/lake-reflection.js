import * as THREE from 'three';
import {createLakeSilhouette} from './lake-silhouette.js';

// 常用档画精简岸景，电影档画完整场景。镜面和主画面必须用同一帧的相机，
// 把旧视点的透视图投到新视点的水面会在平移时拉长岸边的物体。
export function createLakeReflection() {
  const mirror = new THREE.PerspectiveCamera();
  const frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), corner = new THREE.Vector4();
  const direction = new THREE.Vector3(), savedSky = new THREE.Vector3();
  const water = [], hidden = [];
  const uniforms = {
    pnMirror: {value: null}, pnMirrorVP: {value: new THREE.Matrix4()}, pnMirrorStrength: {value: 0},
  };
  const stats = {frames: 0, active: false};
  let lake, target, shore;
  function prepare(model, trees, sky) {
    if (!lake || shore) return;
    shore = createLakeSilhouette(model, lake, trees, sky);
    stats.shoreTriangles = shore.triangles;
    stats.trees = shore.trees;
  }
  function add(mesh, bounds) {
    water.push(mesh);
    lake = bounds;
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

  function render(renderer, scene, camera, sky, mode, ice) {
    const full = mode === 'cinematic';
    const width = full ? 640 : mode === 'high' ? 512 : (mode === 'balanced' || mode === 'anime') ? 384 : 256;
    if (target && target.width !== width) {
      target.dispose();
      target = uniforms.pnMirror.value = null;
    }
    const enabled = (full || shore) && lake && camera.isPerspectiveCamera && ice < .95;
    stats.active = false;
    uniforms.pnMirrorStrength.value = 0;
    if (!enabled) return;
    const height = lake.max.y;
    camera.updateWorldMatrix(true, false);
    mirror.position.setFromMatrixPosition(camera.matrixWorld);
    // 地面视角只在岸边启用；升空后逐渐扩大可视距离。
    const altitude = mirror.position.y - height;
    const range = Math.min(520, 90 + altitude * 4);
    const distance = lake.distanceToPoint(mirror.position);
    if (altitude <= .025 || distance >= range) return;
    const weight = 1 - THREE.MathUtils.smoothstep(distance, range * .78, range);
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!frustum.setFromProjectionMatrix(vp).intersectsBox(lake)) return;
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
  return {uniforms, add, patch, prepare, render, stats};
}
