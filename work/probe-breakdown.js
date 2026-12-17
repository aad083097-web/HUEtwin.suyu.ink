const twin = globalThis.__twin;
const scene = twin.scene;
const top = new Map();
const perMesh = [];
scene.traverseVisible(o => {
  if (!o.isMesh) return;
  const g = o.geometry;
  if (!g) return;
  const count = g.index ? g.index.count : (g.attributes.position?.count ?? 0);
  const inst = o.isInstancedMesh ? o.count : (g.instanceCount ?? 1);
  const tris = (count / 3) * inst;
  if (!tris) return;
  let root = o;
  while (root.parent && root.parent !== scene) root = root.parent;
  const key = root.name || root.type;
  const row = top.get(key) || { tris: 0, meshes: 0, off: 0 };
  row.tris += tris; row.meshes++;
  if (!o.visible) row.off++;
  top.set(key, row);
  perMesh.push({ name: (o.userData?.name || o.name || o.material?.name || '?') + '', tris: Math.round(tris), inst, root: key });
});
const rows = [...top.entries()].map(([name, r]) => ({ name, tris: Math.round(r.tris), meshes: r.meshes })).sort((a, b) => b.tris - a.tris);
perMesh.sort((a, b) => b.tris - a.tris);
const total = rows.reduce((s, r) => s + r.tris, 0);
return {
  totalTris: total,
  byRoot: rows.slice(0, 18),
  byMesh: perMesh.slice(0, 22),
};
