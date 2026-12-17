import * as THREE from 'three';
import { looksLawn } from './lawn-surface.mjs?v=20261215-snow';

// 以模型坐标查询地形和草坪三角面，让树和草跟随缓坡、台地及种植池。
//
// 返回的 heightAt(x,z) 查「所有可站地面」（含 landscape__ 这类大地面，树高、草高都用它）；
// heightAt.lawn(x,z) 只查「明确是草坪」的三角面 —— 判断该不该长草时用这份，
// 免得两头都错：广场草岛认不出来（草坪上没草）、大片硬地被当成草坪（路面长草）。
// 使用紧凑 Float32Array + 校内裁剪框，避免扩展模型 8km 远景地形撑爆手机内存。
const CELL_SIZE = 20;
const MIN_X = -1150, MAX_X = 1150;
const MIN_Z = -1050, MAX_Z = 1050;
const MIN_I = Math.floor(MIN_X / CELL_SIZE), MAX_I = Math.floor(MAX_X / CELL_SIZE);
const MIN_J = Math.floor(MIN_Z / CELL_SIZE), MAX_J = Math.floor(MAX_Z / CELL_SIZE);
const GRID_W = MAX_I - MIN_I + 1;
const GRID_H = MAX_J - MIN_J + 1;
const GRID_LEN = GRID_W * GRID_H;
const STRIDE = 10; // ax, ay, az, bx, by, bz, cx, cy, cz, area

export function createPlantGround(model) {
  model.updateMatrixWorld(true);
  const local = model.matrixWorld.clone().invert();
  const transform = new THREE.Matrix4();
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();

  let capacity = 1 << 14, count = 0;
  let faces = new Float32Array(capacity * STRIDE);
  let strictFlags = new Uint8Array(capacity);
  const grow = () => {
    const next = Math.ceil(capacity * 1.6);
    const nf = new Float32Array(next * STRIDE); nf.set(faces); faces = nf;
    const ns = new Uint8Array(next); ns.set(strictFlags); strictFlags = ns;
    capacity = next;
  };

  const allCounts = new Uint32Array(GRID_LEN);
  const lawnCounts = new Uint32Array(GRID_LEN);

  model.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.visible) return;
    const name = mesh.userData.name || mesh.name;
    // 湖底兜底面、湿地木栈道、人工草坪操场均不当作自然种植草地生成植被。
    if (name === '校园地表 · 连续底面' || /栈道|栈桥|boardwalk|第一操场|第三操场|体育中心|north_basketball|north_tennis|third_field/i.test(name)) return;
    const base = /^(landscape__|学院湖畔连体草坡__)|树池/.test(name);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const lawnIndex = i => {
      const mn = materials[i]?.name || '';
      if (mn === '操场草坪' || mn === '湿地栈道深红褐木') return false;
      return materials[i]?.defines?.IS_LAWN !== undefined || looksLawn(name, mn);
    };
    const strictAny = materials.some((_, i) => lawnIndex(i));
    if (!base && !strictAny) return;
    const { attributes: { position }, index } = mesh.geometry;
    if (!position) return;
    transform.multiplyMatrices(local, mesh.matrixWorld);
    const corners = index ? index.count : position.count;
    // 多材质网格（「广场绿岛」= 草面 + 石缘）按 materialGroup 拆开，只有草坪那一份算严格草坪；
    // 单材质网格整体一个区间，是否草坪看材质名。
    let ranges = materials.length > 1
      ? mesh.geometry.groups.map(group => ({ start: group.start, count: group.count, strict: lawnIndex(group.materialIndex) }))
      : [{ start: 0, count: corners, strict: strictAny }];
    if (!base) ranges = ranges.filter(range => range.strict);
    for (const { start, count: rCount, strict } of ranges) {
      const end = Math.min(start + rCount, corners);
      for (let i = start; i + 2 < end; i += 3) {
        const ia = index ? index.getX(i) : i;
        const ib = index ? index.getX(i + 1) : i + 1;
        const ic = index ? index.getX(i + 2) : i + 2;
        va.fromBufferAttribute(position, ia).applyMatrix4(transform);
        vb.fromBufferAttribute(position, ib).applyMatrix4(transform);
        vc.fromBufferAttribute(position, ic).applyMatrix4(transform);
        const triMinX = Math.min(va.x, vb.x, vc.x), triMaxX = Math.max(va.x, vb.x, vc.x);
        if (triMaxX < MIN_X || triMinX > MAX_X) continue;
        const triMinZ = Math.min(va.z, vb.z, vc.z), triMaxZ = Math.max(va.z, vb.z, vc.z);
        if (triMaxZ < MIN_Z || triMinZ > MAX_Z) continue;
        const bx = vb.x - va.x, bz = vb.z - va.z, cx = vc.x - va.x, cz = vc.z - va.z;
        const area = bx * cz - bz * cx;
        if (Math.abs(area) < 1e-8) continue;
        if (count === capacity) grow();
        const o = count * STRIDE;
        faces[o] = va.x; faces[o + 1] = va.y; faces[o + 2] = va.z;
        faces[o + 3] = bx; faces[o + 4] = vb.y - va.y; faces[o + 5] = bz;
        faces[o + 6] = cx; faces[o + 7] = vc.y - va.y; faces[o + 8] = cz;
        faces[o + 9] = area;
        const isStrictLawn = strict && Math.max(va.y, vb.y, vc.y) <= 33 ? 1 : 0;
        strictFlags[count] = isStrictLawn;
        const i0 = Math.max(MIN_I, Math.floor(triMinX / CELL_SIZE));
        const i1 = Math.min(MAX_I, Math.floor(triMaxX / CELL_SIZE));
        const j0 = Math.max(MIN_J, Math.floor(triMinZ / CELL_SIZE));
        const j1 = Math.min(MAX_J, Math.floor(triMaxZ / CELL_SIZE));
        for (let ci = i0; ci <= i1; ci++) {
          const rx = ci - MIN_I;
          for (let cj = j0; cj <= j1; cj++) {
            const idxCell = (cj - MIN_J) * GRID_W + rx;
            allCounts[idxCell]++;
            if (isStrictLawn) lawnCounts[idxCell]++;
          }
        }
        count++;
      }
    }
  });

  const F = faces.slice(0, count * STRIDE);
  const allGrid = new Array(GRID_LEN);
  const lawnGrid = new Array(GRID_LEN);
  const allPos = new Uint32Array(GRID_LEN);
  const lawnPos = new Uint32Array(GRID_LEN);
  for (let k = 0; k < GRID_LEN; k++) {
    if (allCounts[k]) allGrid[k] = new Int32Array(allCounts[k]);
    if (lawnCounts[k]) lawnGrid[k] = new Int32Array(lawnCounts[k]);
  }
  for (let id = 0; id < count; id++) {
    const o = id * STRIDE;
    const ax = F[o], az = F[o + 2];
    const bx = ax + F[o + 3], bz = az + F[o + 5];
    const cx = ax + F[o + 6], cz = az + F[o + 8];
    const i0 = Math.max(MIN_I, Math.floor(Math.min(ax, bx, cx) / CELL_SIZE));
    const i1 = Math.min(MAX_I, Math.floor(Math.max(ax, bx, cx) / CELL_SIZE));
    const j0 = Math.max(MIN_J, Math.floor(Math.min(az, bz, cz) / CELL_SIZE));
    const j1 = Math.min(MAX_J, Math.floor(Math.max(az, bz, cz) / CELL_SIZE));
    const isStrict = strictFlags[id];
    for (let ci = i0; ci <= i1; ci++) {
      const rx = ci - MIN_I;
      for (let cj = j0; cj <= j1; cj++) {
        const idxCell = (cj - MIN_J) * GRID_W + rx;
        allGrid[idxCell][allPos[idxCell]++] = id;
        if (isStrict) lawnGrid[idxCell][lawnPos[idxCell]++] = id;
      }
    }
  }

  const sample = (grid) => (x, z) => {
    const ci = Math.floor(x / CELL_SIZE), cj = Math.floor(z / CELL_SIZE);
    if (ci < MIN_I || ci > MAX_I || cj < MIN_J || cj > MAX_J) return undefined;
    const ids = grid[(cj - MIN_J) * GRID_W + (ci - MIN_I)];
    if (!ids) return undefined;
    let height;
    for (let k = 0; k < ids.length; k++) {
      const o = ids[k] * STRIDE;
      const dx = x - F[o], dz = z - F[o + 2];
      const bx = F[o + 3], bz = F[o + 5], cx = F[o + 6], cz = F[o + 8], area = F[o + 9];
      const u = (dx * cz - dz * cx) / area;
      const v = (bx * dz - bz * dx) / area;
      if (u >= -1e-7 && v >= -1e-7 && u + v <= 1.0000001) {
        const y = F[o + 1] + u * F[o + 4] + v * F[o + 7];
        if (height === undefined || y > height) height = y;
      }
    }
    return height;
  };

  const heightAt = sample(allGrid);
  heightAt.lawn = sample(lawnGrid);
  return heightAt;
}
