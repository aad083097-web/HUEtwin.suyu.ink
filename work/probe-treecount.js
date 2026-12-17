const twin = globalThis.__twin;
const group = twin.scene.getObjectByName('ez-tree · 校园原有树种');
const rows = [];
let totalInstances = 0, nearInstances = 0, farInstances = 0;
group.traverseVisible(o => {
  if (!o.isInstancedMesh) return;
  const g = o.geometry;
  const count = g.index ? g.index.count : g.attributes.position.count;
  rows.push({ n: Math.round(count / 3), count: o.count, cap: o.instanceMatrix.count });
  totalInstances += o.count;
});
// 相机到这些树的距离分布
const trees = twin.plants?.length ?? null;
return {
  rows: rows.slice(0, 12),
  totalInstances,
  treeCount: group.parent ? undefined : undefined,
  camera: twin.echo?.viewCamera?.()?.position.toArray().map(v => Math.round(v)),
  counts: rows.map(r => r.count),
};
