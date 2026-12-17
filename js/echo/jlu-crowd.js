// JLU Campus 校园人流：使用原游戏导出的 JLU 学生模型（assets/jlu/npc/jlu-student.glb），
// 覆盖上课步行、骑车、路边看手机、长椅读书、操场跑步和食堂人流。
// 行为与人数分布参考 game/actor/ambience.gd 与 routes.gd（GPL-3.0-only），坐标改用
// 当前校园（河北工程大学）PLACES 与建筑名称实时定位。原 game 的 12 套服装色板保留在 PALETTE。

import * as THREE from 'three';
import { createJluStudentFactory } from './jlu-student.js?v=20261217-jlu7';
import { bikeModel } from './bicycle-model.js';
import { tierOf } from '../quality-tiers.mjs';

const TAU = Math.PI * 2;
const clamp = v => Math.max(0, Math.min(1, v));
const fposmod = (x, m) => ((x % m) + m) % m;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const distance2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// 主要步行路线（校园模型米制坐标，x 东、z 南；尽量落在已知道路 / 广场 / 湖岸 / 操场）
const WALK_ROUTES = [
  // 南门 → 中轴 → 图书馆
  [[0, 548], [3, 520], [7, 465], [10, 400], [12, 345], [12, 292], [8, 270]],
  // 图书馆前广场绕行
  [[-16, 280], [6, 290], [24, 286], [33, 277], [22, 250], [6, 260], [12, 286]],
  // 中轴向西去 J01 教学楼
  [[12, 300], [-40, 270], [-100, 220], [-150, 170], [-190, 140], [-199, 118]],
  // 精工湖南岸与环湖步道（按当前模型真实湖面范围 x[-78,110] z[-335,-133] 布置）
  [[-96, -150], [-58, -118], [-8, -104], [48, -108], [98, -126], [134, -190], [128, -280], [80, -352], [12, -364], [-58, -350], [-104, -282], [-110, -210], [-96, -150]],
  // 南门广场内侧
  [[-12, 548], [-14, 535], [-4, 528], [12, 532], [22, 544], [14, 558], [-2, 560]],
  // 体育中心看台外圈
  [[-444, 452], [-452, 482], [-476, 496], [-502, 482], [-512, 452], [-494, 428], [-464, 430]],
  // 情人坡下步道
  [[-14, -430], [-30, -448], [-40, -466], [-24, -492], [-8, -474], [-2, -450]],
];

export function createJluCrowd({ scene, model, walk, requestRender, seats, content, mode = 'balanced' }) {
  const group = new THREE.Group();
  group.name = 'JLU · 校园人流';
  group.position.copy(model.position);
  group.scale.copy(model.scale);
  scene.add(group);

  const clock = { value: 0 };
  const actors = [];
  let factory = null, disposed = false, ready = false;

  const scale = model.scale.x || 1;
  const floorCache = new Map();
  function localFloor(x, z) {
    const key = `${Math.round(x * 2)},${Math.round(z * 2)}`;
    if (floorCache.has(key)) return floorCache.get(key);
    let result;
    try {
      const wx = model.position.x + x * scale, wz = model.position.z + z * scale;
      const floor = walk.walkableGround?.(wx, wz) ?? walk.surfaceAt?.(wx, wz);
      if (floor !== undefined) {
        const water = walk.physics?.water?.(wx, wz, floor + 8 * scale, 8 * scale);
        if (water === undefined) result = (floor - model.position.y) / scale;
      }
    } catch {}
    floorCache.set(key, result);
    if (floorCache.size > 4000) floorCache.delete(floorCache.keys().next().value);
    return result;
  }
  /** 附近的可行走点（找不到就返回空，NPC 不投进墙里/水里） */
  function nearestWalkable(x, z) {
    const f = localFloor(x, z);
    if (f !== undefined) return { x, z, y: f };
    for (const r of [.8, 1.6, 2.6, 4]) {
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * TAU;
        const nx = x + Math.cos(a) * r, nz = z + Math.sin(a) * r;
        const nf = localFloor(nx, nz);
        if (nf !== undefined) return { x: nx, z: nz, y: nf };
      }
    }
    return null;
  }

  function makeRoute(points, closed = true) {
    const dense = [];
    const source = closed ? [...points, points[0]] : points;
    for (let i = 1; i < source.length; i++) {
      const a = source[i - 1], b = source[i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.ceil(len / 1.2));
      for (let s = 0; s < steps; s++) {
        const k = s / steps;
        const p = nearestWalkable(lerp(a[0], b[0], k), lerp(a[1], b[1], k));
        if (p) dense.push(p);
      }
    }
    const last = nearestWalkable(source[source.length - 1][0], source[source.length - 1][1]);
    if (last) dense.push(last);
    if (dense.length < 3) return null;
    let total = 0;
    for (let i = 0; i < dense.length; i++) {
      const prev = dense[(i - 1 + dense.length) % dense.length];
      const d = closed ? Math.hypot(dense[i].x - prev.x, dense[i].z - prev.z) : 0;
      dense[i].s = i === 0 ? 0 : dense[i - 1].s + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].z - dense[i - 1].z);
      if (i === 0) dense[i].s = 0;
      total = dense[i].s;
    }
    if (closed) total += Math.hypot(dense[0].x - dense[dense.length - 1].x, dense[0].z - dense[dense.length - 1].z);
    return { pts: dense, total, closed };
  }
  function sampleRoute(route, distance) {
    let d = fposmod(distance, route.total);
    const pts = route.pts;
    let i = 0;
    while (i < pts.length - 1 && pts[i + 1].s < d) i++;
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const k = segLen > 1e-4 ? clamp((d - a.s) / segLen) : 0;
    // 在段内线性，遇到拐角做一点平滑
    let x = lerp(a.x, b.x, k), z = lerp(a.z, b.z, k), y = lerp(a.y, b.y, k);
    const tx = b.x - prev.x, tz = b.z - prev.z;
    const yaw = Math.atan2(-tx, -tz);
    return { x, y, z, yaw };
  }

  // 定位食堂/餐厅（按模型名字），找不到用校园东侧生活区近似
  function findDiningSpots() {
    const spots = [];
    model.traverse(mesh => {
      if (!mesh.isMesh) return;
      const name = mesh.userData.name || mesh.name;
      if (!/食堂|餐厅|餐饮|canteen|dining/i.test(name)) return;
      if (spots.length >= 4) return;
      const box = new THREE.Box3().setFromObject(mesh);
      if (!Number.isFinite(box.min.x)) return;
      const c = box.getCenter(new THREE.Vector3());
      const x = (c.x - model.position.x) / scale, z = (c.z - model.position.z) / scale;
      // 过滤不是楼的大面积草地
      const size = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / scale;
      if (size < 6 || size > 160) return;
      if (spots.some(s => Math.hypot(s.x - x, s.z - z) < 18)) return;
      spots.push({ x, z, r: Math.min(18, Math.max(7, size * .42)) });
    });
    if (!spots.length) spots.push({ x: -150, z: 40, r: 11 }, { x: 100, z: 190, r: 10 });
    return spots;
  }

  // 找操场中心（体育中心见 campus-activities-data，椭圆跑道）
  const stadiumCenter = { x: -626, z: 394 };
  // 湖心 / 岸边（PLACES 精工湖）
  const lakeSpot = { x: -37, z: -35 };

  function buildActors() {
    const modes = mode;
    // ── 1) 步行上学 / 放学（主路线上的学生）
    const routes = WALK_ROUTES.map(points => makeRoute(points, true)).filter(Boolean);
    const walkers = [];
    routes.forEach((route, r) => {
      const count = Math.max(2, Math.round(route.total / 66));
      for (let j = 0; j < count; j++) {
        const actor = factory.create({ name: 'JLU 学生', look: r * 3 + j, scale: .92 + .1 * ((j * 37 + r * 11) % 7) / 7 });
        group.add(actor.root);
        const item = {
          kind: 'walker', actor, route,
          offset: (j / count + .12 * r) * route.total,
          speed: 1.02 + .42 * ((j * 13 + r * 7) % 9) / 9,
          seed: (j + r * 3) * 1.713,
          pitch: .92 + .12 * ((j * 5 + r) % 4) / 4,
          yaw: 0, mode: 'walk', gait: 0, lastPose: -1,
        };
        actors.push(item); walkers.push(item);
      }
    });

    // ── 2) 路边看手机（原 JLU 固定手机用户点位，落在校园地标附近）
    const phoneSpots = [
      { x: 14, z: 536, yaw: -.9 }, { x: 28, z: 280, yaw: -.6 }, { x: -20, z: 270, yaw: 1.2 },
      { x: -44, z: -28, yaw: 1.9 }, { x: -190, z: 128, yaw: .7 }, { x: -610, z: 438, yaw: 2.4 },
    ];
    phoneSpots.forEach((spot, i) => {
      const p = nearestWalkable(spot.x, spot.z);
      if (!p) return;
      const actor = factory.create({ name: '看手机的学生', look: i * 2 + 1, scale: .93 + .08 * (i % 3) / 2 });
      actor.root.position.set(p.x, p.y + .006, p.z);
      actor.root.rotation.y = -spot.yaw;
      group.add(actor.root);
      const item = { kind: 'phone', actor, pos: p, yaw: -spot.yaw, offset: i * .31, speed: 0, gait: 0, lastPose: -1 };
      actors.push(item);
    });

    // ── 3) 长椅 / 桌椅上读书的人（优先用游戏已识别 seats）
    const seatList = (seats || []).filter(s => Number.isFinite(s.centerX) && Number.isFinite(s.centerZ));
    const usedSeats = [];
    for (const seat of seatList) {
      if (usedSeats.length >= 7) break;
      const x = (seat.centerX - model.position.x) / scale, z = (seat.centerZ - model.position.z) / scale;
      if (x < -620 || x > 620 || z < -620 || z > 620) continue;
      if (usedSeats.some(s => Math.hypot(s.x - x, s.z - z) < 9)) continue;
      usedSeats.push({ x, z, bearing: seat.bearing || 0, height: seat.height || .45 });
    }
    // 兜底：常坐人的湖边长椅与图书馆台阶（避免 seats 为空时没人读书）
    if (usedSeats.length < 5) {
      for (const p of [{ x: 22, z: 249, bearing: 240 }, { x: -197, z: 145, bearing: 180 }, { x: 20, z: 536, bearing: 165 }, { x: 70, z: -128, bearing: 20 }]) {
        if (usedSeats.length >= 6) break;
        if (!usedSeats.some(s => Math.hypot(s.x - p.x, s.z - p.z) < 8)) usedSeats.push({ ...p, height: .45 });
      }
    }
    usedSeats.forEach((seat, i) => {
      const f = localFloor(seat.x, seat.z) ?? 0;
      const actor = factory.create({ name: '读书的学生', look: i * 3 + 2, scale: .9 + .06 * (i % 3) / 2 });
      actor.root.position.set(seat.x, f + .006, seat.z);
      actor.root.rotation.y = -THREE.MathUtils.degToRad(seat.bearing);
      group.add(actor.root);
      actors.push({ kind: 'reader', actor, pos: { x: seat.x, y: f, z: seat.z }, offset: i * .77, gait: 0, lastPose: -1 });
    });

    // ── 4) 食堂人流：用餐时段密集、出门走动 / 排队看手机
    const dining = findDiningSpots();
    const hour = walk?.twin?.clock?.hours ?? 12;
    const mealBoost = Math.max(
      Math.exp(-Math.pow((hour - 12.1) / .8, 2)),
      Math.exp(-Math.pow((hour - 18) / .9, 2)),
      Math.exp(-Math.pow((hour - 7.2) / .6, 2)),
    );
    const dinersPerSpot = 3 + Math.round(mealBoost * 5);
    dining.forEach((spot, di) => {
      for (let j = 0; j < dinersPerSpot; j++) {
        const angle = (j / dinersPerSpot) * TAU + di * .7;
        const rad = spot.r + 1.5 + (j % 3) * 2.4;
        const p = nearestWalkable(spot.x + Math.cos(angle) * rad, spot.z + Math.sin(angle) * rad);
        if (!p) continue;
        const actor = factory.create({ name: '食堂学生', look: di * 5 + j, scale: .92 + .09 * ((j * 3 + di) % 5) / 4 });
        group.add(actor.root);
        const stand = j % 4 === 3;
        actors.push({
          kind: stand ? 'diner-idle' : 'diner-walk', actor,
          center: { x: spot.x, z: spot.z, r: rad, angle },
          route: null, offset: j * 7.3 + di * 3, speed: stand ? 0 : .62 + .2 * (j % 3) / 2,
          gait: 0, lastPose: -1, seed: j + di * 9,
        });
      }
    });

    // ── 5) 操场跑步（沿椭圆跑道内五道，参考 JLU ambience 的 TRACK 组）
    const runners = 7;
    for (let j = 0; j < runners; j++) {
      const actor = factory.create({ name: '跑步的同学', look: j * 2 + 4, scale: 1 });
      group.add(actor.root);
      actors.push({
        kind: 'runner', actor,
        rx: 26.0 + 1.15 * (j % 5), rz: 41.5 + .85 * (j % 5),
        angle: 0.3 + j * .91, speed: (3.05 + .95 * ((j * 7) % 5) / 5) / 30,
        gait: j * 1.1, lastPose: -1, yaw: 0,
      });
    }

    // ── 6) 校园骑车（沿主路线 / 湖边道路，使用游戏原有自行车模型 + JLU 骑行姿态）
    const bikeRoutes = routes.filter((_, i) => i === 0 || i === 2 || i === 3);
    bikeRoutes.forEach((route, ri) => {
      const actor = factory.create({ name: '骑车的同学', look: ri * 3, scale: .94 });
      const bike = bikeModel({ parked: false });
      actor.root.add(bike);
      group.add(actor.root);
      actors.push({
        kind: 'cyclist', actor, bike, route,
        offset: ri * (route.total / 3.2), speed: 3.05 + .45 * ri,
        gait: 0, lastPose: -1, yaw: 0,
      });
    });

    // 记录总数
    ready = true;
    console.info('[JLU 人流] 已就位', actors.length, '人（步行', walkers.length, '· 食堂点', dining.length, '· 长椅', usedSeats.length, '）');
  }

  // 固定种子颜色表（与 JLU ambience.gd 的 CLOTH 色板一致，通过 look 索引进入 factory）
  function tick(now, dt) {
    clock.value = now * .001;
    const t = clock.value;
    const tier = tierOf(mode);
    // 当前相机位置（局部坐标）用于距离裁剪
    const camWorld = walk?.camera?.position;
    const cam = camWorld ? {
      x: (camWorld.x - model.position.x) / scale,
      z: (camWorld.z - model.position.z) / scale,
    } : { x: 0, z: 300 };
    let frame = Math.round(now / 16.67);
    for (const item of actors) {
      const { actor } = item;
      const root = actor.root;
      let px = root.position.x, pz = root.position.z;
      if (item.kind === 'walker' || item.kind === 'cyclist') {
        const distTravel = t * item.speed + item.offset;
        const sample = sampleRoute(item.route, distTravel);
        px = sample.x; pz = sample.z;
        const gap = Math.hypot(px - cam.x, pz - cam.z);
        if (gap > 145) { root.visible = false; continue; }
        root.visible = true;
        root.position.set(px, sample.y + .006, pz);
        // 平滑朝向
        let dy = sample.yaw - item.yaw;
        while (dy > Math.PI) dy -= TAU;
        while (dy < -Math.PI) dy += TAU;
        // 绕行一圈后的样式：按速度换算步态
        root.rotation.y = item.yaw + dy * .22;
        item.yaw = root.rotation.y;
        const stroke = item.kind === 'cyclist' ? item.speed / .33 : item.speed / (1.4 + .9 * smooth(2.25, 4.35, item.speed));
        actor.pose(item.kind === 'cyclist' ? 'ride' : 'walk', 0, distTravel / (item.kind === 'cyclist' ? (TAU * .12) : (1.36)) * TAU, item.speed, 0, 0, t + item.seed);
        if (item.bike) {
          const wheels = item.bike.userData?.wheels || [];
          for (const wheel of wheels) wheel.rotation.x = -distTravel / .33;
          const crank = item.bike.userData?.crank;
          if (crank) crank.rotation.x = -distTravel / .33 * .42;
        }
        // 远处低频更新：按画质档的 npc 降频设置，只影响姿态不回传位置
        if (gap > (tier.npc.skipRadius || 80) && frame % (tier.npc.skipEvery || 1) !== 0) {
          // 位置已更新，姿态可跳过；为避免跳变，继续使用上一姿态
        }
        actor.root.traverse(o => { if (o.isSkinnedMesh) o.castShadow = gap < 26; });
      } else if (item.kind === 'phone') {
        const gap = Math.hypot(item.pos.x - cam.x, item.pos.z - cam.z);
        if (gap > 125) { root.visible = false; continue; }
        root.visible = true;
        if (gap > 55 && frame % 2) continue;
        const cycle = fposmod(t * .19 + item.offset, 1);
        // 抬头看手机，再低头点两下屏幕，然后抬头张望
        const phase = cycle < .78 ? fposmod(cycle * 1.15, 1) : 1;
        actor.pose('scan', phase, 0, 0, 0, 0, t + item.offset * 3);
        root.rotation.y = item.yaw + Math.sin(t * .35 + item.offset) * .10;
      } else if (item.kind === 'reader') {
        const gap = Math.hypot(item.pos.x - cam.x, item.pos.z - cam.z);
        if (gap > 90) { root.visible = false; continue; }
        root.visible = true;
        if (gap > 45 && frame % 2) continue;
        actor.pose('sit', 1, 0, 0, 0, 0, t + item.offset * 2);
        // 偶尔翻页似的小幅抬头
        root.rotation.x = Math.sin(t * .27 + item.offset) * .015;
      } else if (item.kind === 'diner-walk') {
        const a = item.center.angle + t * .07;
        const sx = item.center.x + Math.cos(a) * item.center.r, sz = item.center.z + Math.sin(a) * item.center.r;
        const p = nearestWalkable(sx, sz);
        if (!p) { root.visible = false; continue; }
        const gap = Math.hypot(p.x - cam.x, p.z - cam.z);
        if (gap > 105) { root.visible = false; continue; }
        root.visible = true;
        root.position.set(p.x, p.y + .006, p.z);
        const targetYaw = Math.atan2(-(-Math.sin(a)), -(Math.cos(a)));
        let dy = targetYaw - item.yaw;
        while (dy > Math.PI) dy -= TAU;
        while (dy < -Math.PI) dy += TAU;
        item.yaw += dy * .12;
        root.rotation.y = item.yaw;
        actor.pose('walk', 0, t * item.speed * 3.1 + item.seed, item.speed, 0, 0, t + item.seed);
      } else if (item.kind === 'diner-idle') {
        const p = nearestWalkable(item.center.x + Math.cos(item.center.angle + Math.sin(t * .1 + item.seed) * .12) * item.center.r,
          item.center.z + Math.sin(item.center.angle + Math.sin(t * .1 + item.seed) * .12) * item.center.r);
        if (!p) { root.visible = false; continue; }
        const gap = Math.hypot(p.x - cam.x, p.z - cam.z);
        if (gap > 100) { root.visible = false; continue; }
        root.visible = true;
        root.position.set(p.x, p.y + .006, p.z);
        // 面向食堂中心
        const yaw = Math.atan2(-(item.center.x - p.x), -(item.center.z - p.z));
        root.rotation.y = yaw;
        const cycle = fposmod(t * .14 + item.seed * .23, 1);
        if (cycle > .55 && cycle < .86) actor.pose('scan', (cycle - .55) / .31, 0, 0, 0, 0, t + item.seed);
        else actor.pose('walk', 0, item.seed, 0, 0, 0, t + item.seed);
      } else if (item.kind === 'runner') {
        const a = item.angle + t * item.speed;
        const sx = stadiumCenter.x + Math.cos(a) * item.rx, sz = stadiumCenter.z + Math.sin(a) * item.rz;
        const p = nearestWalkable(sx, sz);
        if (!p) { root.visible = false; continue; }
        const gap = Math.hypot(p.x - cam.x, p.z - cam.z);
        if (gap > 135) { root.visible = false; continue; }
        root.visible = true;
        root.position.set(p.x, p.y + .006, p.z);
        const yaw = Math.atan2(Math.sin(a) * item.rx, Math.cos(a) * item.rz);
        let dy = yaw - item.yaw;
        while (dy > Math.PI) dy -= TAU;
        while (dy < -Math.PI) dy += TAU;
        item.yaw += dy * .18;
        root.rotation.y = item.yaw;
        const speed = 3.2 + .5 * Math.sin(a * 2 + item.gait);
        actor.pose('walk', 0, t * speed * 1.95 + item.gait, speed, 0, 0, t + item.gait);
        root.traverse(o => { if (o.isSkinnedMesh) o.castShadow = gap < 30; });
      }
    }
    if (requestRender && actors.length) requestRender(0);
  }

  // 加载原模型（约 3.6MB）；加载失败不影响游戏其它部分
  const readyPromise = createJluStudentFactory(new URL('../../assets/jlu/npc/jlu-student.glb', import.meta.url).href)
    .then(f => { if (disposed) return; factory = f; buildActors(); })
    .catch(error => console.warn('[JLU 人流] 模型加载失败', error));

  return {
    group, actors,
    get ready() { return ready; },
    get count() { return actors.length; },
    tick,
    readyPromise,
    setMode(next) {
      mode = next || mode;
    },
    debug() {
      const kinds = {};
      for (const a of actors) kinds[a.kind] = (kinds[a.kind] || 0) + 1;
      return { count: actors.length, kinds, ready };
    },
    dispose() { disposed = true; group.removeFromParent(); },
  };
}
