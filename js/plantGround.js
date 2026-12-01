import * as THREE from 'three';

// 以模型坐标查询地形和草坪三角面，让树和草跟随缓坡、台地及种植池。
export function createPlantGround(model) {
  model.updateMatrixWorld(true);
  const local = model.matrixWorld.clone().invert();
  const cellSize = 20;
  const cells = new Map();
  const cell = (v) => Math.floor(v / cellSize);
  const key = (x, z) => `${x}:${z}`;

  model.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.visible) return;
    const name = mesh.userData.name || mesh.name;
    const base=/^(landscape__|学院湖畔连体草坡__)|树池/.test(name);
    const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    const lawn=i=>materials[i]?.defines?.IS_LAWN!==undefined;
    if(!base&&!materials.some((_,i)=>lawn(i))) return;
    const { attributes: { position }, index } = mesh.geometry;
    const transform = new THREE.Matrix4().multiplyMatrices(local, mesh.matrixWorld);
    const vertices = Array.from({ length: position.count }, (_, i) =>
      new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(transform));
    const corners = index ? index.count : position.count;
    const ranges=materials.length>1&&!base?mesh.geometry.groups.filter(g=>lawn(g.materialIndex)):[{start:0,count:corners}];
    for(const {start,count} of ranges) for(let i=start;i+2<Math.min(start+count,corners);i+=3) {
      const [a, b, c] = [i, i + 1, i + 2].map(j => vertices[index ? index.getX(j) : j]);
      const bx = b.x - a.x, bz = b.z - a.z, cx = c.x - a.x, cz = c.z - a.z;
      const area = bx * cz - bz * cx;
      if (Math.abs(area) < 1e-8) continue;
      const face = { a, bx, bz, cx, cz, area, by: b.y - a.y, cy: c.y - a.y };
      for (let x = cell(Math.min(a.x, b.x, c.x)); x <= cell(Math.max(a.x, b.x, c.x)); x++) {
        for (let z = cell(Math.min(a.z, b.z, c.z)); z <= cell(Math.max(a.z, b.z, c.z)); z++) {
          const k = key(x, z);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(face);
        }
      }
    }
  });

  return (x, z) => {
    let height;
    for (const { a, bx, bz, cx, cz, area, by, cy } of cells.get(key(cell(x), cell(z))) || []) {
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
}
