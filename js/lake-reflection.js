import * as THREE from 'three';

// 精工湖只用一个镜像相机。水纹每帧在主视图算，昂贵的倒影按画质限频，
// 复用上次的投影矩阵，这样相机转动时楼房倒影仍然锚在世界坐标上。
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
  let lake, target, last = -Infinity;
  function add(mesh, bounds, main) {
    water.push(mesh);
    if (main) lake = bounds;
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
          vec2 lakeDistortion = vec2(0.);
        `)
        .replace('#include <opaque_fragment>', `
          if (cameraPosition.y > vWorldPosFx.y && pnMirrorStrength > .0 && uIce < .95) {
            vec3 lakeView = normalize(cameraPosition - vWorldPosFx);
            float fresnel = pow(1. - clamp(lakeView.y,0.,1.),3.);
            vec4 proj = pnMirrorVP * vec4(vWorldPosFx, 1.);
            vec2 uv = .5 + .5 * proj.xy / max(.001, proj.w);
            uv += lakeDistortion * mix(1., .45, fresnel);
            vec2 edge = min(uv, 1. - uv);
            float valid = smoothstep(.002,.042,min(edge.x, edge.y));
            vec3 mirrored = texture2D(pnMirror, uv).rgb * vec3(.79,.88,.91);
            outgoingLight = mix(outgoingLight, mirrored, pnMirrorStrength * valid * (.28 + .61*fresnel) * (1. - uIce));
          }
          #include <opaque_fragment>`);
    };
  }

  function render(renderer, scene, camera, sky, mode, ice) {
    const enabled = mode !== 'low' && lake && camera.isPerspectiveCamera && ice < .95;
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
    const width = mode === 'cinematic' ? 960 : mode === 'high' ? 640 : 384;
    const now = performance.now();
    if (target?.width === width && now - last < (width === 960 ? 48 : width === 640 ? 90 : 160)) {
      stats.active = true;
      uniforms.pnMirrorStrength.value = weight;
      return;
    }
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

    if (!target) target = new THREE.WebGLRenderTarget(width, width * 9/16);
    target.setSize(width, width * 9/16);
    const previous = renderer.getRenderTarget();
    const shadow = renderer.shadowMap;
    const {autoUpdate, needsUpdate} = shadow;
    savedSky.copy(sky.position);
    try {
      for (const mesh of water) if (mesh.visible) {
        hidden.push(mesh);
        mesh.visible = false;
      }
      shadow.autoUpdate = shadow.needsUpdate = false;
      sky.position.copy(mirror.position);
      renderer.setRenderTarget(target);
      renderer.render(scene, mirror);
      uniforms.pnMirror.value = target.texture;
      uniforms.pnMirrorVP.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
      uniforms.pnMirrorStrength.value = weight;
      last = now;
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
  return {uniforms, add, patch, render, stats};
}
