// 碰撞障碍登记处
// 物理世界要在校园模型加载完之后才建起来，可摆件是提前异步加载的，
// 所以这里先排队，等 physics 到位再一次性灌进去。
// 坐标统一用「模型本地米」：和 root.position.set(x, y, z) 是同一套数值。

export function createObstacleField() {
  let physics = null;
  const queued = new Map();
  const live = new Set();

  function apply(key, spec) {
    live.add(key);
    if (physics) physics.setObstacle(key, spec);
    else queued.set(key, spec);
  }

  return {
    /** physics 建好后调用，把排队的障碍一次补上 */
    attach(instance) {
      physics = instance;
      if (!physics) return 0;
      for (const [key, spec] of queued) physics.setObstacle(key, spec);
      const count = queued.size;
      queued.clear();
      return count;
    },
    /** 加一个盒状障碍（摆件、车）；spec 用本地米：x/y/z 是中心点，hx/hy/hz 是半长 */
    box(key, spec) { apply(key, spec); },
    /** 加一个圆柱障碍（NPC、动物）；radius / halfHeight */
    post(key, spec) { apply(key, spec); },
    remove(key) {
      live.delete(key);
      queued.delete(key);
      if (physics) physics.clearObstacle(key);
    },
    clear() {
      queued.clear();
      if (physics) for (const key of live) physics.clearObstacle(key);
      live.clear();
    },
    get ready() { return Boolean(physics); },
    get pending() { return queued.size; },
    get count() { return live.size; },
  };
}
