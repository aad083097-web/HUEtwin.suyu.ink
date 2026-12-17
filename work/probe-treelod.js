const twin = globalThis.__twin;
const groups = [];
twin.scene.traverse(o => { if (o.name === 'ez-tree · 校园原有树种') groups.push(o); });
const cam = twin.echo.viewCamera();
const out = { groups: [], totalTris: 0 };
for (const group of groups) {
  const inv = group.matrixWorld.clone().invert();
  const p = cam.position.clone().applyMatrix4(inv);
  const scale = group.scale.x;
  let near = null, nearCap = 0;
  group.traverse(o => {
    if (!o.isInstancedMesh) return;
    const c = Math.round((o.geometry.index ? o.geometry.index.count : 0) / 3);
    if (c === 1120 && o.instanceMatrix.count > nearCap) { near = o; nearCap = o.instanceMatrix.count; }
  });
  const m = cam.matrixWorld.clone();
  const v = cam.position.clone();
  let inNearBand = 0, beyond = 0, tris = 0, nearCount = near?.count ?? 0;
  if (near) {
    for (let i = 0; i < near.count; i++) {
      near.getMatrixAt(i, m);
      v.setFromMatrixPosition(m);
      const d = v.distanceTo(p) * scale;
      if (d < 75) inNearBand++; else beyond++;
    }
    nearCount = near.count;
    tris = near.count * 1120;
  }
  out.groups.push({
    pos: group.position.toArray().map(n => +n.toFixed(2)),
    scale: +scale.toFixed(3),
    modelScale: twin.walk?.model?.scale?.x,
    cameraModel: p.toArray().map(n => Math.round(n)),
    nearCount, inNearBand, beyond, tris,
  });
  out.totalTris += tris;
  if (groups.length > 3) break;
}
out.cameraWorld = cam.position.toArray().map(n => Math.round(n));
return out;
