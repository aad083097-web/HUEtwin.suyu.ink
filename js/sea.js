// 东边远处的海：贴着 terrain.js 的海岸线铺开，岸线凹进去的那一段形成海湾。
// 近岸密、远海疏：越往东格子越大，远处反正落在雾里，省下几万个三角形。
import * as THREE from 'three';
import { coastX, SEA_LEVEL } from './terrain.js';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';

const Z_NEAR = 20000;                 // 南北各铺 2 万单位（约 35 公里），足够糊满天边
const X_FAR = 24000;                  // 往东铺到 2.4 万单位
const RINGS = 26;                     // 每一列从海岸往外分的圈数
const GROWTH = 1.42;                  // 圈距递增比例

export function createSea({ mobile = false } = {}) {
  const group = new THREE.Group();
  group.name = 'sea';
  const step = mobile ? 400 : 240;
  const columns = [];
  for (let z = -Z_NEAR; z <= Z_NEAR; z += step) {
    const start = coastX(z) - 24;       // 稍微压进岸里一点，接缝藏在沙滩下面
    columns.push({ z, start });
  }

  const positions = new Float32Array(columns.length * RINGS * 3);
  const ratios = [];
  let span = 0;
  for (let i = 0; i < RINGS; i++) {
    span += Math.pow(GROWTH, i);
    ratios.push(span);
  }
  const total = ratios[RINGS - 1];
  columns.forEach((column, ci) => {
    for (let ri = 0; ri < RINGS; ri++) {
      const x = column.start + (X_FAR - column.start) * (ratios[ri] / total);
      const at = (ci * RINGS + ri) * 3;
      positions[at] = x;
      positions[at + 1] = SEA_LEVEL;
      positions[at + 2] = column.z;
    }
  });

  const indices = [];
  for (let ci = 0; ci < columns.length - 1; ci++) {
    for (let ri = 0; ri < RINGS - 1; ri++) {
      const a = ci * RINGS + ri, b = a + RINGS;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }

  // 近岸偏青、远海偏深：水浅的地方透出一点绿，远处压成深蓝，看起来才有深度
  const colors = new Float32Array(columns.length * RINGS * 3);
  const shallow = new THREE.Color('#63a8bb'), mid = new THREE.Color('#2f7d95'), deep = new THREE.Color('#1d4f68');
  const tmp = new THREE.Color();
  columns.forEach((column, ci) => {
    for (let ri = 0; ri < RINGS; ri++) {
      const t = ri / (RINGS - 1);
      tmp.copy(shallow).lerp(mid, Math.min(1, t * 2.2)).lerp(deep, Math.max(0, (t - .35) / .65));
      const at = (ci * RINGS + ri) * 3;
      colors[at] = tmp.r; colors[at + 1] = tmp.g; colors[at + 2] = tmp.b;
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff', vertexColors: true, roughness: .16, metalness: .18,
  });
  patchMaterial(material, 'water');     // 雾、日夜压暗、结冰系数都跟校园湖同一套

  const surface = new THREE.Mesh(geometry, material);
  surface.name = 'sea-surface';
  surface.frustumCulled = false;
  surface.receiveShadow = false;
  surface.castShadow = false;
  group.add(surface);
  return group;
}
