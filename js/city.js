// 校外远景建筑：西边邯郸市区（楼群）、南边和零星几个村子（小房子）。全部用实例化网格，大概的样子，不追求精细。
// 摆放位置和地形配色共用 landuse.js 的分布函数，所以地面颜色和房子一定对得上。
import * as THREE from 'three';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';
import { plainHeight } from './noise.js';
import { CITY, VILLAGES, cityK, villageK } from './landuse.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const CITY_COLORS = ['#c9c4b8', '#b9b6ae', '#d6d0c2', '#a9a69f', '#cfc7b6', '#bdb3a0', '#9fa5ab', '#c4b8a6'].map((c) => new THREE.Color(c));
const WALL_COLORS = ['#d8cfbd', '#c9bfa8', '#b9a98e', '#d0c4ac', '#a89c86'].map((c) => new THREE.Color(c));
const ROOF_COLORS = ['#8a4a36', '#7a4030', '#9a5a3e', '#6f4a3a', '#845a46'].map((c) => new THREE.Color(c));

function unitBox() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);               // 底面在 y = 0，按高度缩放时不会悬空
  return g;
}

function ground(x, z) { return plainHeight(x, z, 2000) - 0.4; }

export function createCity({ mobile = false } = {}) {
  const group = new THREE.Group();
  group.name = 'outskirts';
  const rand = rng(20240611);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);

  // ---------- 市区：街区格子，每格里放一栋或一小簇楼；越靠近市中心越高 ----------
  const cells = [];
  const STEP = mobile ? 90 : 62;                         // 街区边长（约 110 米 / 155 米）
  const cityRot = 0.2;                                    // 街区整体转一个角度，不要和坐标轴严格对齐
  const cr = Math.cos(cityRot), sr = Math.sin(cityRot);
  for (let a = -CITY.rx; a <= CITY.rx; a += STEP) {
    for (let b = -CITY.rz; b <= CITY.rz; b += STEP) {
      const x = CITY.x + a * cr - b * sr, z = CITY.z + a * sr + b * cr;
      const k = cityK(x, z);
      if (k < 0.32 || rand() > 0.35 + k * 0.6) continue;
      const centre = 1 - Math.min(1, Math.hypot((x - CITY.x) / CITY.rx, (z - CITY.z) / CITY.rz));
      cells.push({ x, z, k, centre });
    }
  }
  const cityGeo = unitBox();
  const cityMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
  patchMaterial(cityMat, 'facade');                       // 复用外墙着色：夜里窗户亮灯、雪天落雪
  const buildings = [];
  for (const c of cells) {
    const n = rand() < 0.3 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const w = 16 + rand() * 20, d = 16 + rand() * 22;
      const tall = rand() < 0.1 + c.centre * 0.4;
      const h = (tall ? 38 + rand() * 60 * (0.5 + c.centre) : 10 + rand() * 24) * (0.55 + 0.6 * c.k);
      buildings.push({ x: c.x + (rand() - 0.5) * 18 + (i ? 22 : 0), z: c.z + (rand() - 0.5) * 18, w, d, h, rot: cityRot + (rand() < 0.15 ? rand() * 0.6 : 0) });
    }
  }
  const cityMesh = buildings.length ? new THREE.InstancedMesh(cityGeo, cityMat, buildings.length) : null;
  buildings.forEach((b, i) => {
    q.setFromAxisAngle(yAxis, b.rot);
    m4.compose(pos.set(b.x, ground(b.x, b.z), b.z), q, scl.set(b.w, b.h, b.d));
    cityMesh.setMatrixAt(i, m4);
    cityMesh.setColorAt(i, CITY_COLORS[Math.floor(rand() * CITY_COLORS.length)]);
  });
  if (cityMesh) {
    cityMesh.name = 'city';
    cityMesh.computeBoundingSphere();
    group.add(cityMesh);
  }

  // ---------- 村子：错落的小院子，砖红色坡顶 ----------
  const houses = [];
  for (const v of VILLAGES) {
    for (let x = v.x - v.rx; x <= v.x + v.rx; x += 15) {
      for (let z = v.z - v.rz; z <= v.z + v.rz; z += 17) {
        const jx = x + (rand() - 0.5) * 6, jz = z + (rand() - 0.5) * 7;
        if (villageK(jx, jz, v) < 0.5 || rand() < 0.2) continue;
        houses.push({ x: jx, z: jz, w: 6 + rand() * 3, d: 5 + rand() * 2.5, h: 2.1 + rand() * 0.8, rot: (rand() < 0.5 ? 0 : Math.PI / 2) + (rand() - 0.5) * 0.15 });
      }
    }
  }
  const wallMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  patchMaterial(wallMat, 'facade');
  const roofGeo = new THREE.ConeGeometry(0.72, 1, 4);     // 四面坡屋顶：底面方，尖在上
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.translate(0, 0.5, 0);
  const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  patchMaterial(roofMat, 'base');
  const wallMesh = houses.length ? new THREE.InstancedMesh(unitBox(), wallMat, houses.length) : null;
  const roofMesh = houses.length ? new THREE.InstancedMesh(roofGeo, roofMat, houses.length) : null;
  houses.forEach((hs, i) => {
    q.setFromAxisAngle(yAxis, hs.rot);
    const y = ground(hs.x, hs.z);
    m4.compose(pos.set(hs.x, y, hs.z), q, scl.set(hs.w, hs.h, hs.d));
    wallMesh.setMatrixAt(i, m4);
    wallMesh.setColorAt(i, WALL_COLORS[Math.floor(rand() * WALL_COLORS.length)]);
    m4.compose(pos.set(hs.x, y + hs.h, hs.z), q, scl.set(hs.w * 1.18, 1.3 + rand() * 0.5, hs.d * 1.18));
    roofMesh.setMatrixAt(i, m4);
    roofMesh.setColorAt(i, ROOF_COLORS[Math.floor(rand() * ROOF_COLORS.length)]);
  });
  for (const mesh of [wallMesh, roofMesh]) {
    if (!mesh) continue;
    mesh.name = 'village';
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  group.userData.stats = { city: buildings.length, houses: houses.length };
  return group;
}
