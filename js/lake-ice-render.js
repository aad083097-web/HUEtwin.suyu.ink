import * as THREE from 'three';
import { ICE_MAX_HOLES, ICE_SURFACE_OFFSET } from './lake-ice.mjs';

export function attachLakeIce(lake, campus, ice) {
  if (!lake) return () => false;
  const { model, scale } = campus;
  const amount = { value: 0 };
  const origin = { value: new THREE.Vector3(model.position.x, scale, model.position.z) };
  const holes = { value: Array.from({ length: ICE_MAX_HOLES }, () => new THREE.Vector3()) };
  // 冰面不是雪地：偏青灰、有点透光感、表面有裂纹和霜花，
  // 原来 0x9ecbdb 在冬天的强逆光下一片惨白，整片湖看着就像铺了雪。
  const frost = new THREE.MeshStandardMaterial({
    color: 0x6f9cb4, roughness: .26, metalness: .04, side: THREE.DoubleSide,
  });
  frost.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { iceAmount: amount, iceOrigin: origin, iceHoles: holes });
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nvarying vec2 iceWorld;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        iceWorld = (modelMatrix * vec4(transformed, 1.0)).xz;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 iceWorld;
      uniform float iceAmount;
      uniform vec3 iceOrigin;
      uniform vec3 iceHoles[${ICE_MAX_HOLES}];`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 icePos = (iceWorld - iceOrigin.xz) / iceOrigin.y;
        float frostLine = .5 + .22 * sin(icePos.x * .074) + .17 * cos(icePos.y * .091);
        if (iceAmount < frostLine) discard;
        float rim = 0.0;
        for (int i = 0; i < ${ICE_MAX_HOLES}; i++) {
          if (iceHoles[i].z <= 0.0) continue;
          float edge = distance(icePos, iceHoles[i].xy) - iceHoles[i].z;
          if (edge < 0.0) discard;
          rim = max(rim, 1.0 - smoothstep(.03, .16, edge));
        }
        // 冰的质感靠三层叠加：细霜纹、大片深浅、以及裂纹的暗线
        float grain = sin(icePos.x * .82 + cos(icePos.y * .91)) * sin(icePos.y * 1.21);
        float patch = sin(icePos.x * .11 + 1.7) * cos(icePos.y * .13 - .6);
        float cracks = smoothstep(.55, .95, abs(sin(icePos.x * .37 + patch) * sin(icePos.y * .29)));
        diffuseColor.rgb *= .86 + .12 * grain + .09 * patch;
        diffuseColor.rgb *= 1.0 - cracks * .16;
        // 破冰口边缘更白一点，像碎冰堆在边上
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.87, .94, .96), rim * .34);`);
  };
  const surface = new THREE.Mesh(lake.geometry, frost);
  surface.name = '精工湖冬季冰面';
  // Keep the ice in world space at the same height used by the physics collider.
  lake.updateWorldMatrix(true, false);
  surface.matrix.copy(lake.matrixWorld);
  surface.matrix.elements[13] += ICE_SURFACE_OFFSET * scale;
  surface.matrixAutoUpdate = false;
  surface.visible = false;
  let last = '';
  return (scene) => {
    if (!surface.parent) scene.add(surface);
    const frame = ice.snapshot();
    const key = [frame.amount.toFixed(4), ...frame.holes.flatMap(h => [h.x, h.z, h.radius.toFixed(4)])].join(':');
    if (key === last) return false;
    last = key;
    amount.value = frame.amount;
    surface.visible = frame.amount >= .11;
    holes.value.forEach((value, i) => {
      const hole = frame.holes[i];
      if (hole) value.set(hole.x, hole.z, hole.radius);
      else value.set(0, 0, 0);
    });
    return true;
  };
}
