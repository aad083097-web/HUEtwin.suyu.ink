const twin = globalThis.__twin;
const pq = globalThis.__plantQuery;
const night = twin.night;
const model = twin.scene.getObjectByName('校园模型') || twin.model;
const out = { groupScale: night.group.scale.toArray(), groupPos: night.group.position.toArray(), parent: night.group.parent?.name, lamps: night.stats };
out.rows = night.lamps.slice(0, 400).map(l => {
  const g = v => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
  return {
    id: (l.id ?? '') + '', style: l.style, h: g(l.height),
    y: g(l.y),
    surf: g(pq.surface?.(l.x, l.z)),
    verge: g(pq.verge?.(l.x, l.z)),
    plantH: g(pq.height?.(l.x, l.z)),
    pavedTop: g(pq.pavedTop?.(l.x, l.z)),
    hidden: !!l.hidden,
  };
});
// 直接看几盏灯的世界坐标：fixture 实例矩阵的平移
const fixtures = night.group.children[0];
out.fixtures = fixtures.children.map(m => m.name + ' count=' + m.count + ' visible=' + m.visible);
return out;
