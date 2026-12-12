import * as THREE from 'three';
import { looksLawn } from './lawn-surface.mjs?v=20261211-triple';

// 以模型坐标查询地形和草坪三角面，让树和草跟随缓坡、台地及种植池。
//
// 返回的 heightAt(x,z) 查「所有可站地面」（含 landscape__ 这类大地面，树高、草高都用它）；
// heightAt.lawn(x,z) 只查「明确是草坪」的三角面 —— 判断该不该长草时用这份，
// 免得两头都错：广场草岛认不出来（草坪上没草）、大片硬地被当成草坪（路面长草）。
export function createPlantGround(model) {
  model.updateMatrixWorld(true);
  const local = model.matrixWorld.clone().invert();
  const cellSize = 20;
  const cells = new Map();      // 全部可站地面
  const lawns = new Map();      // 只有明确是草坪的面
  const cell = (v) => Math.floor(v / cellSize);
  const key = (x, z) => `${x}:${z}`;
  const push = (map, x, z, face) => {
    const k = key(x, z);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(face);
  };

  model.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.visible) return;
    const name = mesh.userData.name || mesh.name;
    // 湖底兜底面也用了 grass 材质，不能当作地表生成植被。
    if (name === '校园地表 · 连续底面') return;
    const base=/^(landscape__|学院湖畔连体草坡__)|树池/.test(name);
    const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    const lawnIndex=i=>materials[i]?.defines?.IS_LAWN!==undefined || looksLawn(name, materials[i]?.name);
    const strictAny=materials.some((_,i)=>lawnIndex(i));
    if(!base&&!strictAny) return;
    const { attributes: { position }, index } = mesh.geometry;
    const transform = new THREE.Matrix4().multiplyMatrices(local, mesh.matrixWorld);
    const vertices = Array.from({ length: position.count }, (_, i) =>
      new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(transform));
    const corners = index ? index.count : position.count;
    // 多材质网格（「广场绿岛」= 草面 + 石缘）按 materialGroup 拆开，只有草坪那一份算严格草坪；
    // 单材质网格整体一个区间，是否草坪看材质名。
    let ranges = materials.length > 1
      ? mesh.geometry.groups.map(group => ({ start: group.start, count: group.count, strict: lawnIndex(group.materialIndex) }))
      : [{ start: 0, count: corners, strict: strictAny }];
    if (!base) ranges = ranges.filter(range => range.strict);
    for (const { start, count, strict } of ranges) {
      for (let i = start; i + 2 < Math.min(start + count, corners); i += 3) {
        const [a, b, c] = [i, i + 1, i + 2].map(j => vertices[index ? index.getX(j) : j]);
        const bx = b.x - a.x, bz = b.z - a.z, cx = c.x - a.x, cz = c.z - a.z;
        const area = bx * cz - bz * cx;
        if (Math.abs(area) < 1e-8) continue;
        const face = { a, bx, bz, cx, cz, area, by: b.y - a.y, cy: c.y - a.y };
        for (let x = cell(Math.min(a.x, b.x, c.x)); x <= cell(Math.max(a.x, b.x, c.x)); x++) {
          for (let z = cell(Math.min(a.z, b.z, c.z)); z <= cell(Math.max(a.z, b.z, c.z)); z++) {
            push(cells, x, z, face);
            if (strict) push(lawns, x, z, face);
          }
        }
      }
    }
  });

  const sample = (map) => (x, z) => {
    let height;
    for (const { a, bx, bz, cx, cz, area, by, cy } of map.get(key(cell(x), cell(z))) || []) {
      const dx = x - a.x, dz = z - a.z;
      const u = (dx * cz - dz * cx) / area;
      const v = (bx * dz - bz * dx) / area;
      if (u >= -1e-7 && v >= -1e-7 && u + v <= 1.0000001) {
        const y = a.y + u * by + v * cy;
        if (height === undefined || y > height) height = y;
      }
    }
    return height;
  };

  const heightAt = sample(cells);
  heightAt.lawn = sample(lawns);
  return heightAt;
}
