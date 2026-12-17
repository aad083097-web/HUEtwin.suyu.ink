import { buildDormRoom, bestBay } from './dorm-room.js?v=20261212-dorm17';

// 宿舍系统：负责「进哪间、怎么进去、怎么出来、物理怎么接」。
// 房间本身（几何、家具、窗外遮罩）在 dorm-room.js，这里只管状态与传送。
//
// 传送用的是 walk.setPose（吃模型本地坐标），落地交给 placeOnGround —— 只要房间地板
// 进了物理的 floors 集合，人就会稳稳站在房间里，不会掉到楼下的地基上。

export const BUILDINGS = ['第一社区 A 栋', '第一社区 B 栋', '第一社区 C 栋', '第一社区 D 栋', '第一社区 E 栋', '第一社区 F 栋'];

// 站在房间里朝窗户看：+x 方向 → bearing 90°
const FACING_WINDOW = 90;

export function buildingList(model) {
  const names = new Set();
  model.traverse(object => {
    if (!object.isMesh) return;
    const name = object.userData?.name || object.name || '';
    const match = name.match(/^(.+?栋)__明亮橙砖墙$/);
    if (match) names.add(match[1]);
  });
  // 第一社区排前面（学生宿舍就在这儿），其余按名字排
  const rank = name => (name.startsWith('第一社区') ? 0 : 1);
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'zh'));
}

export function createDormSystem(twin) {
  const model = twin.walk?.model;
  const state = { room: null, saved: null, inside: false, notify: null };
  const changed = () => { try { state.notify?.(); } catch (error) { console.warn('[宿舍]', error); } };

  function enter({ building = BUILDINGS[0], floor = 6, bay = null } = {}) {
    if (!model || !twin.walk) return { error: '还没进入校园' };
    if (state.inside) leave({ restore: false });
    state.saved = twin.walk.pose();

    // 没指定开间就自动挑一扇窗外最开阔的（宿舍楼一排排对着，有些开间正对隔壁楼砖墙）
    let target = bay;
    if (target === null || target === undefined) {
      const pick = bestBay(model, { building, floor });
      target = pick ? pick.bay : 0;
    }
    const room = buildDormRoom(model, { building, floor, bay: target, scene: twin.scene });
    if (!room) return { error: `${building} ${floor} 楼这间没有可用窗洞`, building, floor };

    state.room = room;
    const walk = twin.walk;
    const physics = walk.physics;
    physics.addStaticGroup(room.group);

    // 楼顶屋面板也是「可站立地面」，直接落地会站到 16.5 米的屋顶上（实测过）。
    // 进宿舍期间把这块房间的地面查询接管掉：房间范围里地面就是房间地板。
    state.restore = {
      terrain: physics.terrain,
      support: physics.support,
      x0: room.innerX, x1: room.faceX + .2, z0: room.zCenter - 1.9, z1: room.zCenter + 1.9,
    };
    const inside = (x, z) => x > state.restore.x0 && x < state.restore.x1 && z > state.restore.z0 && z < state.restore.z1;
    physics.terrain = (x, z, top) => (inside(x, z) ? room.floorY : state.restore.terrain.call(physics, x, z, top));
    physics.support = (x, z, top, depth) => (inside(x, z) ? room.floorY : state.restore.support.call(physics, x, z, top, depth));

    // 进屋后相机收紧：第三人称默认臂长 5.7×scale（约 2 米），在 4.5×3.6 米的宿舍里
    // 一转身就顶到墙，再往外就是楼体内部。臂长砍到 0.52，并给相机一个房间外框，
    // 万一 clipCamera 从墙角漏出去，这一层也能把相机夹回屋里。
    state.cameraArm = walk.cameraArm;
    state.cameraBounds = walk.cameraBounds;
    walk.cameraArm = .52;
    const pad = .18, halfZ = 1.74 - pad;
    walk.cameraBounds = {
      min: { x: room.innerX + pad, y: room.floorY + .38, z: room.zCenter - halfZ },
      max: { x: room.faceX - pad, y: room.ceilingY - pad, z: room.zCenter + halfZ },
    };

    walk.standAt(room.eye.x, room.eye.z, room.floorY);
    // 房间是按世界米造的（层高 2.4 米），而人物眼高按模型本地单位算只有 1.0 米 ——
    // 站在屋里像小孩。进宿舍期间把眼高抬到 1.62 米，出去时还原。
    state.eyeHeight = walk.eyeHeight;
    walk.eyeHeight = 1.62 / (walk.scale || 1);
    walk.camera.position.y = room.floorY + 1.62;
    walk.eye = walk.camera.position.y;
    walk.rotation.set(-3 * Math.PI / 180, -FACING_WINDOW * Math.PI / 180, 0, 'YXZ');
    walk.camera.rotation.copy(walk.rotation);
    walk.onChange?.();
    state.inside = true;
    twin.requestRender?.(3);
    changed();
    return { ok: true, room, building, floor: room.floor, bay: room.bay };
  }

  function leave({ restore = true } = {}) {
    if (!state.inside) return { error: '不在宿舍里' };
    const saved = state.saved;
    state.room?.dispose();
    state.room = null;
    state.inside = false;
    if (state.restore) {
      twin.walk.physics.terrain = state.restore.terrain;
      twin.walk.physics.support = state.restore.support;
      state.restore = null;
    }
    if (state.eyeHeight !== undefined) {
      twin.walk.eyeHeight = state.eyeHeight;
      state.eyeHeight = undefined;
    }
    if (state.cameraArm !== undefined) {
      twin.walk.cameraArm = state.cameraArm;
      twin.walk.cameraBounds = state.cameraBounds;
      state.cameraArm = state.cameraBounds = undefined;
    }
    if (restore && saved) {
      twin.walk.setPose(saved);
      twin.requestRender?.(3);
    }
    changed();
    return { ok: true };
  }

  const bayCache = new Map();
  function bayCount(building, floor) {
    const key = `${building}|${floor}`;
    if (!bayCache.has(key)) {
      const probe = bestBay(model, { building, floor });
      bayCache.set(key, probe ? probe.bays : 0);
    }
    return bayCache.get(key);
  }

  return {
    enter,
    leave,
    bayCount,
    get inside() { return state.inside; },
    get room() { return state.room; },
    get buildings() { return buildingList(model); },
    // 外部（UI）订阅进/出宿舍，按钮文案和状态跟着变
    onChange(handler) { state.notify = handler; },
  };
}
