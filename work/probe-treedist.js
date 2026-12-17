const twin = globalThis.__twin;
const group = twin.scene.getObjectByName('ez-tree · 校园原有树种');
const cam = twin.echo.viewCamera();
const p = cam.position.clone();
// 找一个 cap 最大、每实例 1120 面 的"近景叶冠"网格
let target = null;
group.traverse(o => {
  if (!o.isInstancedMesh) return;
  const c = o.geometry.index ? o.geometry.index.count / 3 : 0;
  if (Math.round(c) === 1120 && (!target || o.instanceMatrix.count > target.instanceMatrix.count)) target = o;
});
const m = new (cam.matrixWorld.constructor)();
const v = cam.position.clone();
const hist = { '<40': 0, '40-75': 0, '75-115': 0, '>115': 0 };
const radii = [];
for (let i = 0; i < target.count; i++) {
  target.getMatrixAt(i, m);
  v.setFromMatrixPosition(m).applyMatrix4(group.matrixWorld);
  const d = v.distanceTo(p);
  if (d < 40) hist['<40']++; else if (d < 75) hist['40-75']++; else if (d < 115) hist['75-115']++; else hist['>115']++;
  if (radii.length < 5) radii.push(Math.round(d));
}
return { nearCount: target.count, cap: target.instanceMatrix.count, camera: p.toArray().map(n => Math.round(n)), hist, firstDistances: radii };
