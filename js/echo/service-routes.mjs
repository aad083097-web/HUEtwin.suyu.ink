export const STOPS = [
  { id:'gate', name:'南门站', x:0, z:534 },
  { id:'library', name:'图书馆站', x:0, z:315 },
  { id:'lake', name:'精工湖站', x:-39, z:-26 },
];
export const STOP_ORDER = [0,1,2,1];
export const HUBS = {
  dispatch:{ place:'gate', label:'接驳站台', x:4, z:530, marker:'shuttle' },
  archive:{ place:'library', label:'声音档案桌', x:21, z:263, marker:'archive' },
  lake:{ place:'lake', label:'湖畔观察点', x:-36, z:-44, marker:'record' },
  stadium:{ place:'stadium', label:'操场声音点', x:-488, z:462, marker:'record' },
  workshop:{ place:'j01', label:'器材工坊', x:-187, z:125, marker:'cart' },
  delivery:{ place:'library', label:'器材收货点', x:12, z:289, marker:'cargo' },
};

export function createTransit(routes) {
  let leg = 0, segment = 1, dwell = 10;
  const position = { x: routes[0][0][0], z: routes[0][0][1], bearing: 0 };
  function advance(dt, blocked = false) {
    if (dwell > 0) {
      dwell = Math.max(0, dwell - dt);
      return;
    }
    if (blocked) return;
    const points = routes[leg];
    let budget = 8 * dt;
    while (budget > 0 && segment < points.length) {
      const [x,z] = points[segment];
      const dx = x - position.x, dz = z - position.z;
      const length = Math.hypot(dx,dz);
      if (length > .001) position.bearing = Math.atan2(dx,-dz) * 180 / Math.PI;
      if (budget < length) {
        position.x += dx * budget / length;
        position.z += dz * budget / length;
        return;
      }
      position.x = x;position.z = z;
      budget -= length;segment++;
    }
    if (segment === points.length) {
      leg = (leg + 1) % routes.length;
      segment = 1;dwell = 10;
    }
  }
  return {
    position, advance,
    get stopped() { return dwell > 0; },
    get remaining() { return Math.ceil(dwell); },
    get stop() { return STOPS[STOP_ORDER[leg]]; },
    get next() { return STOPS[STOP_ORDER[(leg + 1) % STOP_ORDER.length]]; },
  };
}
