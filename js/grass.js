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

export function createGrass(heightAt, surfaceAt, meadowAt, waterAt) {
  const group = new THREE.Group();
  group.name = 'lawn-blades';
  const STEP=.65, NEAR=34, FAR=92*CAMPUS_DETAIL_RANGE, COARSE=5;
  const capacity = 2 * (Math.ceil(2 * NEAR / STEP) + 2) ** 2
    + (Math.ceil(NEAR*CAMPUS_DETAIL_RANGE / STEP) + 2) ** 2
    + (Math.ceil(2 * FAR / (STEP * COARSE)) + 2) ** 2;
  const mat = new THREE.MeshStandardMaterial({ color: '#6c983b', roughness: .97, side: THREE.DoubleSide });
  patchMaterial(mat, 'grass');
  const mesh = new THREE.InstancedMesh(tuftGeometry(), mat, capacity);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(mesh);

  const p = new THREE.Vector3(), inverse = new THREE.Matrix4();
  const matrix = new THREE.Matrix4();
  let lastX = Infinity, lastZ = Infinity;
  let nearRadius = NEAR, farRadius = FAR;

  function setQuality(level) {
    nearRadius = [21, 27, NEAR][level];
    farRadius = [42,64,92][level]*CAMPUS_DETAIL_RANGE;
    lastX = Infinity;
  }

  function update(camPos) {
    p.copy(camPos).applyMatrix4(inverse);
    // 俯瞰时细草叶不足一个像素，草坪底纹继续显示。
    if (p.y > (heightAt(p.x, p.z) ?? 2) + 43*CAMPUS_DETAIL_RANGE) {
      mesh.count = 0;
      lastX = Infinity;
      return;
    }
    if ((p.x - lastX) ** 2 + (p.z - lastZ) ** 2 < 6 ** 2) return;
    lastX = p.x; lastZ = p.z;
    let count = 0;

    function place(x, z, hash) {
      const y = heightAt(x, z);
      if (y === undefined || (surfaceAt(x, z) ?? y) - y > .10) return;
      const water = waterAt?.(x, z);
      if (water !== undefined && y < water - .02) return;
      const angle = ((hash >>> 16) & 255) / 255 * Math.PI * 2;
      const height = .65 + .35 * ((hash >>> 24) & 255) / 255;
      matrix.makeRotationY(angle);
      matrix.elements[5] = height;
      matrix.setPosition(x, y - .006, z);
      mesh.setMatrixAt(count++, matrix);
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
          place(x, z, hash);
          if (stride === 1 && x > -156 && x < -103 && z > 210 && z < 413) {
            const px = x + .32, pz = z + .27;
            if (meadowAt?.(px, pz) !== undefined) place(px, pz, ~hash);
          }
        }
      }
    }

    fill(nearRadius,1,0);
    fill(nearRadius*CAMPUS_DETAIL_RANGE,2,nearRadius);
    fill(farRadius,COARSE,nearRadius*CAMPUS_DETAIL_RANGE);
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
  }

  function attach(model) {
    group.position.copy(model.position);
    group.scale.copy(model.scale);
    group.updateMatrixWorld(true);
    inverse.copy(group.matrixWorld).invert();
    lastX = lastZ = Infinity;
  }

  return { group, update, attach, setQuality, get count() { return mesh.count; } };
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
