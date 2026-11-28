// 网页端草丛：按原模型的草坪区域撒草，只画相机附近的，远处不画
import * as THREE from 'three';
import { patchMaterial } from './materialFx.js';

/** 一丛草：6 片窄叶，共 12 个三角面 */
function tuftGeometry() {
  const pos = [], idx = [];
  const rand = mulberry(991);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand() * 0.8;
    const lean = 0.15 + rand() * 0.35, h = 0.7 + rand() * 0.8, w = 0.05 + rand() * 0.05;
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

/**
 * @param {number[][]} points 草坪采样点 [x,z]（模型坐标）
 */
export function createGrass(points, heightAt) {
  const group = new THREE.Group();
  const rand = mulberry(20261127);

  // 每个采样点多撒几丛，错开位置，铺得自然
  const list = [];
  for (const [x, z] of points) {
    for (let k = 0; k < 3; k++) {
      const px = x + (rand() - 0.5) * 5, pz = z + (rand() - 0.5) * 5;
      const s = 1.0 + rand() * 1.2;
      const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      const scale = new THREE.Vector3(s, s * (0.8 + rand() * 0.5), s);
      const ground = heightAt(px, pz);
      if (ground === undefined) continue;
      list.push({
        x: px, z: pz,
        mat: new THREE.Matrix4().compose(new THREE.Vector3(px, ground - .035, pz), rotation, scale),
      });
    }
  }

  const mat = new THREE.MeshStandardMaterial({ color: '#9bd45f', roughness: .9, side: THREE.DoubleSide });
  patchMaterial(mat, 'grass');
  const mesh = new THREE.InstancedMesh(tuftGeometry(), mat, list.length);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const c = new THREE.Color();
  list.forEach((g, i) => { const v = 0.82 + rand() * 0.3; c.setRGB(v, v, v); mesh.setColorAt(i, c); });
  mesh.instanceColor.needsUpdate = true;
  group.add(mesh);

  let last = new THREE.Vector3(1e9, 0, 0), lastT = -1;
  /** 只画相机周围 150 米内的草 */
  function update(camPos, now) {
    if (camPos.distanceToSquared(last) < 64 && now - lastT < 300) return;
    last.copy(camPos); lastT = now;
    const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const p = camPos.clone().applyMatrix4(inv);
    const R2 = 150 * 150;
    let n = 0;
    for (const g of list) {
      const d2 = (g.x - p.x) ** 2 + (g.z - p.z) ** 2;
      if (d2 < R2) mesh.setMatrixAt(n++, g.mat);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }

  function attach(model) {
    group.position.copy(model.position);
    group.scale.copy(model.scale);
    group.updateMatrixWorld(true);
    last.set(1e9, 0, 0);
  }

  return { group, update, attach, count: list.length };
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
