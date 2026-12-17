const twin = globalThis.__twin;
const scene = twin.scene;
const out = { trees: [], campus: {} };
const treeRoot = scene.getObjectByName('ez-tree · 校园原有树种');
if (treeRoot) {
  treeRoot.traverseVisible(o => {
    if (!o.isMesh) return;
    const g = o.geometry;
    const count = g.index ? g.index.count : (g.attributes.position?.count ?? 0);
    const inst = o.isInstancedMesh ? o.count : 1;
    out.trees.push({
      name: (o.userData?.name || o.name || '?') + '',
      inst, per: Math.round(count / 3), total: Math.round(count / 3 * inst),
      cast: o.castShadow, tiers: o.userData?.tier ?? null,
    });
  });
  out.trees.sort((a, b) => b.total - a.total);
}
// 校园模型的 1735 个网格按名字前缀归类
const bucket = new Map();
scene.traverseVisible(o => {
  if (!o.isMesh) return;
  let root = o;
  while (root.parent && root.parent !== scene) root = root.parent;
  if (root.name) return;
  const name = (o.userData?.name || o.name || o.material?.name || '?') + '';
  const key = name.replace(/[\d._-]+/g, '').slice(0, 18) || '?';
  const g = o.geometry;
  const count = g.index ? g.index.count : (g.attributes.position?.count ?? 0);
  const row = bucket.get(key) || { meshes: 0, tris: 0, names: [] };
  row.meshes++; row.tris += count / 3;
  if (row.names.length < 3) row.names.push(name.slice(0, 30));
  bucket.set(key, row);
});
out.campus = [...bucket.entries()].map(([k, r]) => ({ k, meshes: r.meshes, tris: Math.round(r.tris), eg: r.names }))
  .sort((a, b) => b.meshes - a.meshes).slice(0, 16);
return out;
