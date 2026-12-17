// JLU Campus 校园人流：使用原游戏导出的 JLU 学生模型（assets/jlu/npc/jlu-student.glb），
// 覆盖上课步行、骑车、路边看手机、长椅读书、操场跑步和食堂人流。
// 行为与人数分布参考 game/actor/ambience.gd 与 routes.gd（GPL-3.0-only），坐标改用
// 当前校园（河北工程大学）PLACES 与建筑名称实时定位。原 game 的 12 套服装色板保留在 PALETTE。

import * as THREE from 'three';
import { createJluStudentFactory } from './jlu-student.js?v=20261217-jlu16';
import { bikeModel } from './bicycle-model.js';
import { campusPath, decodeGrid } from './route-worker.js';
import { loadNavigation } from './navigation-data.js';
import { tierOf } from '../quality-tiers.mjs';
import { mergeBakedStatic, mergeStaticGroup } from '../static-merge.js?v=20261217-jlu16';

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

export function createJluCrowd({ scene, model, walk, requestRender, seats, content, mode = 'balanced', mobile = false }) {
  const group = new THREE.Group();
  group.name = 'JLU · 校园人流';
  group.position.copy(model.position);
  group.scale.copy(model.scale);
  scene.add(group);

  const clock = { value: 0 };
  const actors = [];
  let factory = null, disposed = false, ready = false, navGrid = null;

  const scale = model.scale.x || 1;
  const floorCache = new Map();
  function isWaterAt(wx, wz, floor) {
    try {
      return walk.physics?.water?.(wx, wz, floor + 8 * scale, 8 * scale) !== undefined;
    } catch { return false; }
  }
  // 地表高度（忽略投放家具等碰撞体，只排除水面）：给座椅、路面上的 NPC 落点用
  function localGround(x, z) {
    const key = `${Math.round(x * 2)},${Math.round(z * 2)}`;
    if (floorCache.has(key)) return floorCache.get(key);
    let result;
    try {
      const wx = model.position.x + x * scale, wz = model.position.z + z * scale;
      const floor = walk.surfaceAt?.(wx, wz) ?? walk.walkableGround?.(wx, wz);
      if (floor !== undefined && !isWaterAt(wx, wz, floor)) result = (floor - model.position.y) / scale;
    } catch {}
    floorCache.set(key, result);
    if (floorCache.size > 4000) floorCache.delete(floorCache.keys().next().value);
    return result;
  }
  const gridCell = (x, z) => {
    if (!navGrid) return 1;
    const col = Math.round((x - navGrid.x) / navGrid.step), row = Math.round((z - navGrid.z) / navGrid.step);
    if (col < 0 || col >= navGrid.width || row < 0 || row >= navGrid.height) return 0;
    return navGrid.cells[row * navGrid.width + col];
  };
  /** 附近可行走点（排除湖面/水沟；road=true 时优先贴到导航网格里的道路/步道格） */
  function nearestWalkable(x, z, { road = false } = {}) {
    const ok = (px, pz) => {
      const f = localGround(px, pz);
      if (f === undefined) return null;
      if (road && navGrid && gridCell(px, pz) > 2) return null;
      return { x: px, z: pz, y: f };
    };
    const first = ok(x, z);
    if (first) return first;
    for (const r of [1.2, 2.4, 3.6, 5.2, 7.2]) {
      for (let i = 0; i < 12; i++) {
        const a = i / 12 * TAU;
        const hit = ok(x + Math.cos(a) * r, z + Math.sin(a) * r);
        if (hit) return hit;
      }
    }
    return null;
  }

  function makeRoute(points, closed = true, snap = true) {
    const dense = [];
    const source = closed ? [...points, points[0]] : points;
    const at = (x, z) => {
      if (snap) return nearestWalkable(x, z);
      const y = localGround(x, z);
      return y === undefined ? null : { x, z, y };
    };
    for (let i = 1; i < source.length; i++) {
      const a = source[i - 1], b = source[i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.ceil(len / 1.2));
      for (let s = 0; s < steps; s++) {
        const k = s / steps;
        const p = at(lerp(a[0], b[0], k), lerp(a[1], b[1], k));
        if (p) dense.push(p);
      }
    }
    const last = at(source[source.length - 1][0], source[source.length - 1][1]);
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
    // ── 1) 步行上学 / 放学：用校园导航网格把路线钉在车行道/步道上（格值 1/2），不穿越草地与湖面
    const roadPairs = [
      [[0, 552], [-76, 284]],      // 南门 → 中轴 → 图书馆
      [[-76, 284], [-36, -32]],    // 图书馆 → 精工湖南岸
      [[-76, 284], [-204, 104]],   // 图书馆 → J01 教学楼
      [[0, 552], [-488, 452]],     // 南门 → 体育中心
    ];
    const roadRoutes = [];
    if (navGrid) for (const [a, b] of roadPairs) {
      const path = campusPath(navGrid, { x: a[0], z: a[1] }, { x: b[0], z: b[1] }, false);
      if (!path) continue;
      // 沿同一条路往返形成闭环，学生沿道路双向步行
      const loop = [...path.points, ...path.points.slice(0, -1).reverse()];
      const route = makeRoute(loop, true, false);
      if (route) roadRoutes.push(route);
    }
    const routes = roadRoutes.length ? roadRoutes : WALK_ROUTES.map(points => makeRoute(points, true)).filter(Boolean);
    const walkers = [];
    routes.forEach((route, r) => {
      const count = Math.max(mobile ? 1 : 2, Math.round(route.total / (mobile ? 120 : 72)));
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
    (mobile ? phoneSpots.slice(0, 4) : phoneSpots).forEach((spot, i) => {
      const p = nearestWalkable(spot.x, spot.z, { road: true }) ?? nearestWalkable(spot.x, spot.z);
      if (!p) return;
      const actor = factory.create({ name: '看手机的学生', look: i * 2 + 1, scale: .93 + .08 * (i % 3) / 2 });
      actor.root.position.set(p.x, p.y + .006, p.z);
      actor.root.rotation.y = -spot.yaw;
      group.add(actor.root);
      const item = { kind: 'phone', actor, pos: p, yaw: -spot.yaw, offset: i * .31, speed: 0, gait: 0, lastPose: -1 };
      actors.push(item);
    });

    // ── 3) 长椅 / 桌椅上读书的人：按管理端「可坐」摆件量出的真实座面中心、朝向与高度落座
    const seatList = (seats || []).filter(s => Number.isFinite(s.centerX) && Number.isFinite(s.centerZ));
    const usedSeats = [];
    const maxSeats = mobile ? 5 : 10;
    const addSeatSpot = (seat, localSeatX, localSeatZ, faceLocalX, faceLocalZ) => {
      if (usedSeats.length >= maxSeats) return;
      const yaw = -THREE.MathUtils.degToRad(Number.isFinite(seat.bearing) ? seat.bearing : 0);
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const x = seat.centerX + localSeatX * cy + localSeatZ * sy;
      const z = seat.centerZ - localSeatX * sy + localSeatZ * cy;
      const faceX = faceLocalX * cy + faceLocalZ * sy;
      const faceZ = -faceLocalX * sy + faceLocalZ * cy;
      const bearing = Math.atan2(faceX, -faceZ) * 180 / Math.PI;
      const top = seat.measureSeat?.(x, z) ?? (seat.height || .9) * .5;
      if (usedSeats.some(s => Math.hypot(s.x - x, s.z - z) < 1.4)) return;
      usedSeats.push({ x, z, bearing, top, floorY: seat.floorY });
    };
    for (const seat of seatList) {
      if (usedSeats.length >= maxSeats) break;
      const hx = Math.max(.2, seat.halfX || .5), hz = Math.max(.2, seat.halfZ || .5);
      const minH = Math.min(hx, hz), maxH = Math.max(hx, hz);
      if (minH >= .55 && maxH >= 1.0) {
        // 桌椅组合：两张长椅分列桌侧，各坐一人，面向桌心
        if (hx >= hz) {
          addSeatSpot(seat, hx * .74, 0, -1, 0);
          addSeatSpot(seat, -hx * .74, 0, 1, 0);
        } else {
          addSeatSpot(seat, 0, hz * .74, 0, -1);
          addSeatSpot(seat, 0, -hz * .74, 0, 1);
        }
      } else if (hx >= hz) {
        addSeatSpot(seat, 0, hz * .10, 0, 1);
      } else {
        addSeatSpot(seat, hx * .10, 0, 1, 0);
      }
    }
    usedSeats.forEach((seat, i) => {
      const f = localGround(seat.x, seat.z);
      if (f === undefined) return; // 不在水面或不可站立处放读书人
      const actor = factory.create({ name: '读书的学生', look: i * 3 + 2, scale: .9 + .06 * (i % 3) / 2 });
      // 坐姿髋骨在模型局部 y≈0.562，按人物缩放把髋部放到真实座面上，避免悬空。
      const hipSeat = (.562 - .075) * actor.figure.scale.x;
      const y = f + Math.max(0, seat.top - hipSeat) + .004;
      actor.root.position.set(seat.x, y, seat.z);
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
    const dinersPerSpot = (mobile ? 1 : 3) + Math.round(mealBoost * (mobile ? 2 : 5));
    const diningSpots = mobile ? dining.slice(0, 2) : dining;
    diningSpots.forEach((spot, di) => {
      for (let j = 0; j < dinersPerSpot; j++) {
        const angle = (j / dinersPerSpot) * TAU + di * .7;
        const rad = spot.r + 1.5 + (j % 3) * 2.4;
        const p = nearestWalkable(spot.x + Math.cos(angle) * rad, spot.z + Math.sin(angle) * rad, { road: true }) ?? nearestWalkable(spot.x + Math.cos(angle) * rad, spot.z + Math.sin(angle) * rad);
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
    const runners = mobile ? 4 : 7;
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
    const bikeRoutes = routes.filter((_, i) => i === 0 || i === 1 || i === 2).slice(0, mobile ? 2 : 3);
    bikeRoutes.forEach((route, ri) => {
      const actor = factory.create({ name: '骑车的同学', look: ri * 3, scale: .94 });
      const bike = bikeModel({ parked: false });
      // 车架/车筐/座管等静态件按材质合并，只留车轮/曲柄/转向独立做动画
      const movingParts = [bike.userData?.steering, bike.userData?.crank, ...(bike.userData?.wheels || [])].filter(Boolean);
      mergeBakedStatic(bike, { extraSkip: movingParts });
      mergeStaticGroup(bike, { extraSkip: movingParts });
      actor.root.add(bike);
      group.add(actor.root);
      actors.push({
        kind: 'cyclist', actor, bike, route,
        offset: ri * (route.total / 3.2), speed: 3.05 + .45 * ri,
        seed: ri * 1.73 + 4.2, gait: 0, lastPose: -1, yaw: 0,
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
        let py = sample.y;
        // 路线跨过水面/不可站立区域时，贴回最近的岸上落点；找不到就暂时隐藏，绝不走到湖面上
        if (localGround(px, pz) === undefined) {
          const shore = nearestWalkable(px, pz);
          if (!shore) { root.visible = false; continue; }
          px = shore.x; pz = shore.z; py = shore.y;
        }
        const gap = Math.hypot(px - cam.x, pz - cam.z);
        if (gap > (mobile ? 115 : 145)) { root.visible = false; continue; }
        root.visible = true;
        root.position.set(px, py + .006, pz);
        // 平滑朝向
        let dy = sample.yaw - item.yaw;
        while (dy > Math.PI) dy -= TAU;
        while (dy < -Math.PI) dy += TAU;
        // 绕行一圈后的样式：按速度换算步态
        root.rotation.y = item.yaw + dy * .22;
        item.yaw = root.rotation.y;
        const stroke = item.kind === 'cyclist' ? item.speed / .33 : item.speed / (1.36);
        if (item.bike) {
          const wheels = item.bike.userData?.wheels || [];
          for (const wheel of wheels) wheel.rotation.x = -distTravel / .33;
          const crank = item.bike.userData?.crank;
          if (crank) crank.rotation.x = -distTravel / .33 * .42;
        }
        // 远处低频更新：位置每帧都算，蒙皮姿态按档位/手机距离降频，省下大量骨骼矩阵计算
        const skipEvery = Math.max(tier.npc.skipEvery || 1, mobile && gap > 42 ? 2 : 1);
        if (skipEvery > 1 && frame % skipEvery !== 0) continue;
        // 蹬踏节奏必须跟曲柄同一速比（.42<->.33m 轮径），连方向也要一致，不然脚和踏板对不上
        const gait = item.kind === 'cyclist' ? -distTravel / .33 * .42 : distTravel / 1.36 * TAU;
        actor.pose(item.kind === 'cyclist' ? 'ride' : 'walk', 0, gait, item.speed, 0, 0, t + item.seed);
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
  const wait = mobile ? 3600 : 0;
  const readyPromise = new Promise(resolve => { if (wait > 0) setTimeout(resolve, wait); else resolve(); })
    .then(() => { if (disposed) return null;
      return Promise.all([
        createJluStudentFactory(new URL('../../assets/jlu/npc/jlu-student.glb?v=20261217-jlu16', import.meta.url).href),
        loadNavigation().then(decodeGrid).catch(() => null),
      ]);
    })
    .then(result => {
      if (!result || disposed) return;
      const [f, grid] = result;
      factory = f; navGrid = grid;
      // 手机：分批挂载人物，每帧只建几个，避免一次性克隆骨骼/蒙皮把主线程顶到 200%
      if (!mobile) { buildActors(); return; }
      buildActors();
    })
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
