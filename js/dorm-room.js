import * as THREE from 'three';
import {coatGlass} from './rain-finish.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 宿舍房间：在真实宿舍楼里按真实层高、真实窗洞位置生成一间房，窗外就是校园本身
// （同一套 scene，不额外加载任何模型）。
//
// 三条硬约束（都是踩过的）：
//   1. 坐标用**世界米**，房间挂 scene 不挂 model —— model 被缩放过，挂上去要乘 1/scale。
//   2. 窗洞高度不能写死：楼面标高由（屋面 - 地面）/层数 推，窗洞上下沿靠射线在立面上实测，
//      否则窗框会被砖墙啃掉一条。
//   3. 「远景建筑立面后衬」是挂在每栋楼外面的一圈深色竖幕（每层高、轴对齐的大四边形），
//      从室内往外看会被它挡住。只剔「窗心那条射线打中的那一片」，其余原样保留 ——
//      按包围盒去剔会连带剔掉邻居楼的遮罩，外面看就是一个大洞。
//
// 实测（第一社区 A 栋，2026-12-11 整校模型）：
//   砖墙世界范围 x[-431.5,-366.6] z[-205.7,-178.2] y[2.1,18.1]，屋面 16.5
//   6 层 → 层高 (16.5-2.1)/6 = 2.4；东立面（x≈-366.6）朝校园

const FLOOR_H = 2.4;
const BAY_W = 3.6;          // 开间
const DEPTH = 4.5;          // 进深
const WALL_T = .12;
const WIN_W = 2.6;          // 我们这间的窗宽（比开间窄一点，两侧留墙垛）

const MATERIALS = {
  // 配色照实拍（河北工程大学四人间）：浅灰金属床架 + 草绿柜门 + 灰白桌面 + 亮面米色地砖
  floor: new THREE.MeshStandardMaterial({ color: 0xe7e4dd, roughness: .3, metalness: .04, emissive: 0x3a3730, emissiveIntensity: .26 }),
  grout: new THREE.MeshStandardMaterial({ color: 0xc9c6bd, roughness: .9 }),
  wall: new THREE.MeshStandardMaterial({ color: 0xece7de, roughness: .96, emissive: 0x4b463e, emissiveIntensity: .26 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0xe4e1d8, roughness: .97, emissive: 0x4f4a42, emissiveIntensity: .12 }),
  trim: new THREE.MeshStandardMaterial({ color: 0xdcd8cf, roughness: .85 }),
  frame: new THREE.MeshStandardMaterial({ color: 0xc7ccc7, roughness: .5, metalness: .35 }),
  glass: coatGlass(new THREE.MeshPhysicalMaterial({
    color: 0xdce9f2, transparent: true, opacity: .1, roughness: .08, metalness: 0,
    side: THREE.DoubleSide, depthWrite: false,
  })),
  bedFrame: new THREE.MeshStandardMaterial({ color: 0xb9bfb9, roughness: .62, metalness: .22 }),
  green: new THREE.MeshStandardMaterial({ color: 0x74a162, roughness: .55, metalness: .18 }),
  greenDark: new THREE.MeshStandardMaterial({ color: 0x5a8a4c, roughness: .55, metalness: .18 }),
  mattress: new THREE.MeshStandardMaterial({ color: 0xe4e1d6, roughness: .96 }),
  quilt: new THREE.MeshStandardMaterial({ color: 0x93a6ba, roughness: .96 }),
  pillow: new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: .97 }),
  wood: new THREE.MeshStandardMaterial({ color: 0xdadcd6, roughness: .6, metalness: .2 }),      // 桌面（灰白）
  woodDark: new THREE.MeshStandardMaterial({ color: 0xb9bdb6, roughness: .55, metalness: .3 }),  // 书架隔板
  fabric: new THREE.MeshStandardMaterial({ color: 0xe9e4d9, roughness: .96 }),                   // 窗帘
  metal: new THREE.MeshStandardMaterial({ color: 0x9aa09a, roughness: .38, metalness: .6 }),
  lamp: new THREE.MeshStandardMaterial({ color: 0xfff5e0, emissive: 0xffe6c4, emissiveIntensity: 1.05, roughness: .6 }),
  leaf: new THREE.MeshStandardMaterial({ color: 0x4f7c4b, roughness: .92 }),
  rug: new THREE.MeshStandardMaterial({ color: 0xc8c9c0, roughness: .98 }),
  backing: new THREE.MeshBasicMaterial({ color: 0x2a2a28, side: THREE.DoubleSide }),
};

const meshOf = (model, name) => {
  let hit = null;
  model.traverse(object => {
    if (hit || !object.isMesh) return;
    if ((object.userData?.name || object.name) === name) hit = object;
  });
  return hit;
};

// 从 (x,y,z) 朝 dir 打一条射线，返回最近命中（跳过 ignore 集合里的对象）
function castAll(objects, origin, direction, far = 50) {
  const raycaster = new THREE.Raycaster(origin.clone(), direction.clone().normalize(), 0, far);
  return raycaster.intersectObjects(objects, true).filter(hit => hit.object.isMesh && hit.object.visible);
}

function cast(objects, origin, direction, far = 50) {
  return castAll(objects, origin, direction, far)[0];
}

// 立面开口：从外往里打一条水平射线，打不中墙的位置就是窗洞
function measureOpening(wall, faceX, z, yFrom, yTo) {
  const origin = new THREE.Vector3(), inward = new THREE.Vector3(-1, 0, 0);
  let low = null, high = null;
  for (let y = yFrom; y <= yTo; y += .02) {
    origin.set(faceX + .9, y, z);
    const hit = cast([wall], origin, inward, 2.2);
    if (!hit) {
      if (low === null) low = y;
      high = y;
    }
  }
  if (low === null || high === null || high - low < .45) return null;
  return { y0: low, y1: high };
}

// 立面开口的横向范围：在同一高度沿 z 扫，打不中砖墙的一段就是窗洞
function measureOpeningZ(wall, faceX, y, zCenter, reach) {
  const origin = new THREE.Vector3(), inward = new THREE.Vector3(-1, 0, 0);
  const open = z => {
    origin.set(faceX + .9, y, z);
    return !cast([wall], origin, inward, 2.2);
  };
  if (!open(zCenter)) return null;
  let z0 = zCenter, z1 = zCenter;
  while (z0 > zCenter - reach && open(z0 - .02)) z0 -= .02;
  while (z1 < zCenter + reach && open(z1 + .02)) z1 += .02;
  return { z0, z1, w: z1 - z0 };
}

// 剔掉一个网格里「落在窗洞空间体积内」的三角，返回被剔三角的包围盒（没有则 null）。
// 遮罩是每栋楼一圈的竖幕（每层高、轴对齐的大四边形），窗台/百叶是贴在立面上的小片，
// 两种都用同一套「包围盒相交就剔」的判断 —— 它们都远比整个立面小，不会误伤邻居。
function cutInVolume(mesh, volume) {
  const geometry = mesh.geometry, position = geometry.attributes.position, index = geometry.index;
  const vertexId = offset => index ? index.getX(offset) : offset;
  const count = index ? index.count : position.count;
  const kept = [];
  const removed = new THREE.Box3();
  let hits = 0;
  const vector = new THREE.Vector3();
  for (let i = 0; i < count; i += 3) {
    const ids = [vertexId(i), vertexId(i + 1), vertexId(i + 2)];
    const points = ids.map(id => vector.clone().fromBufferAttribute(position, id).applyMatrix4(mesh.matrixWorld));
    let overlap = true;
    for (const axis of ['x', 'y', 'z']) {
      const values = points.map(point => point[axis]);
      if (Math.max(...values) < volume[axis][0] || Math.min(...values) > volume[axis][1]) { overlap = false; break; }
    }
    if (overlap) {
      hits++;
      for (const point of points) removed.expandByPoint(point);
      continue;
    }
    kept.push(ids[0], ids[1], ids[2]);
  }
  if (!hits) return null;
  const Arr = index ? index.array.constructor : Uint32Array;
  geometry.setIndex(new THREE.BufferAttribute(new Arr(kept), 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return removed;
}

/**
 * 造一间宿舍。
 * @param {THREE.Object3D} model 校园模型（只读：量尺寸、剔遮罩）
 * @param {{building?: string, floor?: number, bay?: number, scene: THREE.Object3D}} options
 */
export function locateRoom(model, { building = '第一社区 A 栋', floor = 6, bay = 2 } = {}) {
  const wall = meshOf(model, `${building}__明亮橙砖墙`);
  const roof = meshOf(model, `${building}__浅灰屋面`);
  if (!wall || !roof) return null;

  model.updateMatrixWorld(true);
  const wallBox = new THREE.Box3().setFromObject(wall);
  const roofY = new THREE.Box3().setFromObject(roof).min.y;
  const groundY = wallBox.min.y + .05;
  const floors = Math.max(1, Math.round((roofY - groundY) / FLOOR_H));
  const level = THREE.MathUtils.clamp(Math.round(floor), 1, floors);
  const floorY = groundY + (level - 1) * FLOOR_H;
  const ceilingY = floorY + FLOOR_H;

  const wallFaceX = wallBox.max.x;                    // 东立面朝校园（砖墙外皮）
  const span = wallBox.max.z - wallBox.min.z;
  const bays = Math.max(1, Math.floor((span - 1.2) / BAY_W));
  const bayIndex = THREE.MathUtils.clamp(bay, 0, bays - 1);
  const zCenter = wallBox.max.z - .8 - (bayIndex + .5) * BAY_W;

  // 窗洞实测：贴着这块开间的中线扫一遍楼层高度，找砖墙「没有面」的那一段
  const opening = measureOpening(wall, wallFaceX, zCenter, floorY + .15, ceilingY - .15);
  if (!opening) return null;
  const winY0 = opening.y0 + .02, winY1 = opening.y1 - .02;
  // 窗宽也得实测：模型里每个开间的窗洞宽度不一样，写死 2.6 米会在窗边露出砖墙
  // （红线一样的红砖墙挂在窗外，特别出戏）。
  const widthProbe = measureOpeningZ(wall, wallFaceX, (winY0 + winY1) / 2, zCenter, BAY_W / 2 - WALL_T);
  const winW = THREE.MathUtils.clamp(widthProbe ? widthProbe.w - .06 : WIN_W, 1.1, BAY_W - 1.0);

  // 模型的「立面后衬」挂在砖墙往里 0.3~0.4 米处，房间必须建在它**后面**，
  // 否则那块深色遮罩会横在屋里（上一版整面墙发黑就是它）。
  const shells = [];
  model.traverse(object => {
    if (object.isMesh && (object.userData?.name || object.name) === '远景建筑立面后衬') shells.push(object);
  });
  const shellHit = cast(shells, new THREE.Vector3(wallFaceX - 2, floorY + 1.2, zCenter), new THREE.Vector3(1, 0, 0), 12);
  const faceX = shellHit ? shellHit.point.x - .04 : wallFaceX - .05;

  const innerX = faceX - DEPTH;
  const halfW = BAY_W / 2 - WALL_T / 2;
  const z0 = zCenter - halfW, z1 = zCenter + halfW;
  const winZ0 = zCenter - winW / 2, winZ1 = zCenter + winW / 2;
  const winY = (winY0 + winY1) / 2, winH = winY1 - winY0;

  return {
    wall, roof, wallBox, groundY, floors, level, floorY, ceilingY,
    wallFaceX, bays, bayIndex, zCenter,
    faceX, innerX, halfW, z0, z1, winZ0, winZ1, winY0, winY1, winY, winH, winW,
  };
}

/**
 * 挑一扇窗外最开阔的窗：从窗心朝外打一条射线，跟别的楼的包围盒比距离。
 * 宿舍楼是一排排对着的，有些开间正对面就是隔壁楼的砖墙（实测 3 号房右半边就是）。
 * @returns {{bay:number, clear:number, bays:number}|null}
 */
export function bestBay(model, { building = '第一社区 A 栋', floor = 6 } = {}) {
  const probe = locateRoom(model, { building, floor, bay: 0 });
  if (!probe) return null;
  const boxes = [];
  model.traverse(object => {
    if (!object.isMesh) return;
    const name = object.userData?.name || object.name || '';
    if (!/__明亮橙砖墙$/.test(name) || name.startsWith(`${building}__`)) return;
    boxes.push(new THREE.Box3().setFromObject(object));
  });
  const ray = new THREE.Raycaster();
  const point = new THREE.Vector3();
  let best = 0, bestClear = -1;
  for (let index = 0; index < probe.bays; index++) {
    const spot = locateRoom(model, { building, floor, bay: index });
    if (!spot) continue;
    point.set(spot.faceX + .5, spot.winY, spot.zCenter);
    ray.set(point, new THREE.Vector3(1, 0, 0));
    ray.far = 90;
    let clear = 90;
    for (const box of boxes) {
      const hit = ray.ray.intersectBox(box, new THREE.Vector3());
      if (!hit) continue;
      const away = point.distanceTo(hit);
      if (away > .3 && away < clear) clear = away;
    }
    if (clear > bestClear) { bestClear = clear; best = index; }
  }
  return { bay: best, clear: Math.round(bestClear), bays: probe.bays };
}

export function buildDormRoom(model, { building = '第一社区 A 栋', floor = 6, bay = 2, scene } = {}) {
  if (!scene) return null;
  const located = locateRoom(model, { building, floor, bay });
  if (!located) return null;
  const {
    wall, wallBox, floors, level, floorY, ceilingY, wallFaceX, bays, bayIndex, zCenter,
    faceX, innerX, halfW, z0, z1, winZ0, winZ1, winY0, winY1, winY, winH, winW,
  } = located;

  const group = new THREE.Group();
  group.name = 'dorm-room';
  group.userData.building = building;
  group.userData.floor = level;
  group.userData.bay = bayIndex;

  const parts = new Map();
  const push = (key, geometry) => {
    if (!parts.has(key)) parts.set(key, []);
    parts.get(key).push(geometry);
  };
  const boxAt = (key, cx, cy, cz, sx, sy, sz) => {
    const geometry = new THREE.BoxGeometry(sx, sy, sz);
    geometry.translate(cx, cy, cz);
    push(key, geometry);
  };

  // —— 楼板 / 天花 / 背墙 / 侧墙 ——
  boxAt('floor', (innerX + faceX) / 2, floorY - .06, zCenter, DEPTH + .02, .12, BAY_W + .02);
  boxAt('ceiling', (innerX + faceX) / 2, ceilingY + .05, zCenter, DEPTH + .02, .1, BAY_W + .02);
  boxAt('wall', innerX - WALL_T / 2, (floorY + ceilingY) / 2, zCenter, WALL_T, FLOOR_H, BAY_W);
  boxAt('wall', (innerX + faceX) / 2, (floorY + ceilingY) / 2, z0 - WALL_T / 2, DEPTH, FLOOR_H, WALL_T);
  boxAt('wall', (innerX + faceX) / 2, (floorY + ceilingY) / 2, z1 + WALL_T / 2, DEPTH, FLOOR_H, WALL_T);

  // —— 立面内侧墙面：窗洞四周补墙，尺寸跟着实测窗洞走 ——
  const linerX = faceX - .06;
  boxAt('wall', linerX, (floorY + winY0) / 2, zCenter, .06, Math.max(.02, winY0 - floorY), BAY_W);   // 窗下墙
  boxAt('wall', linerX, (winY1 + ceilingY) / 2, zCenter, .06, Math.max(.02, ceilingY - winY1), BAY_W); // 窗上墙
  boxAt('wall', linerX, winY, (z0 + winZ0) / 2, .06, winH, Math.max(.02, winZ0 - z0));               // 左垛
  boxAt('wall', linerX, winY, (winZ1 + z1) / 2, .06, winH, Math.max(.02, z1 - winZ1));               // 右垛

  // —— 窗：框 + 中挺 + 窗台板 + 玻璃 ——
  const frameT = .05, frameD = .1;
  boxAt('frame', faceX - .1, winY0 - frameT / 2, zCenter, frameD, frameT, winW + frameT * 2);
  boxAt('frame', faceX - .1, winY1 + frameT / 2, zCenter, frameD, frameT, winW + frameT * 2);
  boxAt('frame', faceX - .1, winY, winZ0 - frameT / 2, frameD, winH, frameT);
  boxAt('frame', faceX - .1, winY, winZ1 + frameT / 2, frameD, winH, frameT);
  boxAt('frame', faceX - .1, winY, zCenter, frameD, winH, .04);
  boxAt('trim', faceX - .26, winY0 - .03, zCenter, .32, .05, winW + .18);

  const glassGeometry = new THREE.PlaneGeometry(winW, winH);
  glassGeometry.rotateY(-Math.PI / 2);
  glassGeometry.translate(faceX - .14, winY, zCenter);
  const glass = new THREE.Mesh(glassGeometry, MATERIALS.glass);
  glass.name = '宿舍房间 · glass';
  glass.userData.name = glass.name;
  glass.renderOrder = 2;
  group.add(glass);

  // —— 门（背墙，关着：这版走廊还没有内容，不让人走出去） ——
  // 必须正对中间那条 1.6 米过道。之前门放在 zCenter + .8，正好压在右侧床架和
  // 衣柜前面 —— 门框和床柱贴在一起，看着就是「门被床堵死」。
  boxAt('woodDark', innerX + .02, floorY + 1.03, zCenter, .05, 2.06, .92);
  boxAt('trim', innerX + .04, floorY + 1.05, zCenter, .06, 2.12, 1.02);
  boxAt('metal', innerX + .07, floorY + 1, zCenter + .38, .04, .12, .05);

  // —— 地面：600 砖，中间留缝（照片里是亮面米色大砖） ——
  const tile = .6;
  const tileX = Math.round(DEPTH / tile), tileZ = Math.round(BAY_W / tile);
  const cellX = DEPTH / tileX, cellZ = BAY_W / tileZ;
  boxAt('grout', (innerX + faceX) / 2, floorY - .075, zCenter, DEPTH, .05, BAY_W);
  for (let ix = 0; ix < tileX; ix++) {
    for (let iz = 0; iz < tileZ; iz++) {
      boxAt('floor',
        innerX + cellX * (ix + .5), floorY - .02, z0 + cellZ * (iz + .5),
        cellX - .012, .04, cellZ - .012);
    }
  }

  // —— 家具：四人间「上床下桌」，照实拍（浅灰金属床架 + 草绿柜门 + 灰色书架） ——
  // 左右各两套：下面是书桌 + 书架 + 绿色衣柜 + 椅子，中间 1.6 米过道。
  // 床面高度 **1.48 米**（原来 1.74）：这栋楼的层高只有 2.4 米，床面 1.74 时上铺净空
  // 只有 0.66 米、被子快顶到灯管，坐着直不起腰。1.48 之后上铺 0.92、桌下 0.70，
  // 上铺能坐直、桌子还能坐人，床也不再像「贴着天花板」。
  const BED_TOP = 1.48;
  const deckY = floorY + BED_TOP;
  const unit = (ux0, zw, d) => {
    const L = 2.04, ux1 = ux0 + L;
    const zf = depth => zw + d * depth;
    // 床架：四角立柱 + 上下横梁 + 床板托
    boxAt('bedFrame', (ux0 + ux1) / 2, deckY - .035, zf(.47), L - .02, .06, .94);
    for (const bx of [ux0 + .035, ux1 - .035]) {
      for (const bz of [zf(.055), zf(.9)]) boxAt('bedFrame', bx, floorY + BED_TOP / 2, bz, .05, BED_TOP, .05);
    }
    boxAt('bedFrame', (ux0 + ux1) / 2, deckY, zf(.055), L - .02, .05, .05);
    boxAt('bedFrame', (ux0 + ux1) / 2, deckY + .52, zf(.055), L - .02, .04, .04);
    boxAt('bedFrame', (ux0 + ux1) / 2, deckY + .52, zf(.9), L - .02, .04, .04);
    // 床垫 / 被子 / 枕头
    boxAt('mattress', (ux0 + ux1) / 2, deckY + .1, zf(.47), L - .12, .13, .84);
    boxAt('quilt', (ux0 + ux1) / 2 + .06, deckY + .2, zf(.47), L - .5, .09, .86);
    boxAt('pillow', ux1 - .3, deckY + .22, zf(.47), .38, .11, .56);
    // 护栏：两道横杆 + 中间一块绿色校名板（照片里就是这种通透栏杆，不是整块挡板）
    for (const railY of [deckY + .14, deckY + .48]) {
      boxAt('bedFrame', (ux0 + ux1) / 2, railY, zf(.925), L - .1, .035, .035);
    }
    boxAt('green', (ux0 + ux1) / 2, deckY + .3, zf(.93), 1.02, .22, .022);
    for (const bx of [ux0 + .05, ux1 - .05]) boxAt('bedFrame', bx, deckY + .3, zf(.47), .035, .5, .035);
    // 爬梯：贴过道一侧立一根，横档朝外。**必须放在床头（贴背墙那一端）**：
    // 靠窗那两套的床尾离外墙只有 0.3 米，爬梯立在那儿正好两根柱子把窗夹住，
    // 站在屋里看出去就是「窗户两边各竖一根杆」，等于看不见外面。
    boxAt('bedFrame', ux0 + .12, floorY + BED_TOP / 2, zf(.9), .035, BED_TOP, .04);
    for (let step = 1; step <= 4; step++) boxAt('bedFrame', ux0 + .12, floorY + BED_TOP / 5 * step, zf(.78), .035, .028, .26);
    // 书桌 + 桌下绿柜
    const deskX = ux0 + .55;
    boxAt('wood', deskX, floorY + .74, zf(.3), 1.08, .04, .6);
    boxAt('green', deskX - .3, floorY + .3, zf(.3), .42, .58, .56);
    boxAt('metal', deskX - .3, floorY + .3, zf(.585), .14, .02, .02);
    // 书架：两层隔板 + 两侧立板 + 顶板（灰色金属，跟照片一致）
    for (const height of [.95, 1.14]) boxAt('woodDark', deskX, floorY + height, zf(.17), 1.08, .022, .3);
    for (const px of [deskX - .53, deskX + .53]) boxAt('woodDark', px, floorY + 1.06, zf(.17), .022, .64, .3);
    boxAt('woodDark', deskX, floorY + 1.32, zf(.17), 1.08, .022, .32);
    boxAt('lamp', deskX + .3, floorY + .84, zf(.16), .1, .16, .1);
    // 书架上摆几摞书、桌上一台显示器，别让格子空着
    boxAt('greenDark', deskX - .34, floorY + 1.03, zf(.17), .18, .14, .22);
    boxAt('quilt', deskX - .14, floorY + 1.02, zf(.17), .06, .12, .2);
    boxAt('greenDark', deskX + .02, floorY + 1.02, zf(.17), .05, .1, .21);
    boxAt('metal', deskX - .12, floorY + .92, zf(.14), .34, .3, .04);
    boxAt('metal', deskX - .12, floorY + .79, zf(.16), .1, .09, .06);
    // 椅子（绿色）
    boxAt('green', deskX, floorY + .44, zf(.72), .44, .05, .42);
    boxAt('green', deskX, floorY + .7, zf(.91), .42, .46, .05);
    for (const dx of [deskX - .18, deskX + .18]) {
      for (const dz of [zf(.54), zf(.88)]) boxAt('metal', dx, floorY + .21, dz, .035, .42, .035);
    }
    // 绿色金属衣柜（塞在床板下，一直顶到床架）：两扇门 + 通气孔 + 踢脚
    const wardrobeW = L - 1.14;
    const wardrobeX = ux0 + 1.1 + wardrobeW / 2;
    const wardrobeH = BED_TOP - .08;
    boxAt('green', wardrobeX, floorY + .08 + wardrobeH / 2, zf(.29), wardrobeW, wardrobeH, .58);
    const doorW = (wardrobeW - .07) / 2;
    for (const side of [-1, 1]) {
      boxAt('greenDark', wardrobeX + side * (doorW / 2 + .018), floorY + .14 + (wardrobeH - .14) / 2, zf(.588), doorW, wardrobeH - .14, .02);
      boxAt('metal', wardrobeX + side * .07, floorY + .92, zf(.6), .022, .13, .022);
    }
    for (let vent = 0; vent < 3; vent++) {
      boxAt('metal', wardrobeX, floorY + wardrobeH - .06 - vent * .05, zf(.595), wardrobeW - .26, .014, .012);
    }
    boxAt('greenDark', wardrobeX, floorY + .04, zf(.3), wardrobeW - .04, .08, .56);
  };
  unit(innerX + .06, z0, 1);
  unit(innerX + 2.18, z0, 1);
  unit(innerX + .06, z1, -1);
  unit(innerX + 2.18, z1, -1);

  // —— 窗下暖气片（照片里窗下就是暖气）、窗帘、空调、垃圾桶 ——
  for (let fin = 0; fin < 7; fin++) {
    boxAt('trim', faceX - .3, floorY + .34, zCenter - .78 + fin * .26, .12, .58, .2);
  }
  boxAt('fabric', faceX - .22, (winY0 + winY1) / 2 + .08, winZ0 - .16, .04, winH + .5, .26);
  boxAt('fabric', faceX - .22, (winY0 + winY1) / 2 + .08, winZ1 + .16, .04, winH + .5, .26);
  boxAt('trim', faceX - .34, ceilingY - .3, zCenter, .32, .3, .86);          // 空调（窗上方）
  boxAt('metal', faceX - .5, ceilingY - .3, zCenter, .02, .22, .78);
  boxAt('woodDark', innerX + .34, floorY + .16, zCenter + 1.16, .26, .32, .26);  // 垃圾桶

  // 顶灯：一根日光灯管（照片里就是吊着的白管）
  boxAt('trim', (innerX + faceX) / 2, ceilingY - .07, zCenter, 1.2, .05, .16);
  boxAt('lamp', (innerX + faceX) / 2, ceilingY - .1, zCenter, 1.14, .03, .1);
  // 顶灯：原来是点光 20 + 全屋自发光，整个房间像一只发光盒子，没有暗部，
  // 站在里面发闷。换成聚光并**真的投影**：床板压着衣柜、桌下、墙角都有影子，
  // 房间才有层次。强度也降到 1/3 左右。
  const light = new THREE.SpotLight(0xffe8cc, 16, 9, Math.PI * .58, .9, 1.5);
  light.position.set((innerX + faceX) / 2, ceilingY - .14, zCenter);
  light.target.position.set((innerX + faceX) / 2, floorY, zCenter);
  light.castShadow = true;
  light.shadow.mapSize.set(512, 512);
  light.shadow.camera.near = .25;
  light.shadow.camera.far = 6.5;
  light.shadow.bias = -.0016;
  light.shadow.radius = 2;
  group.add(light, light.target);

  // 窗外天光：从窗口斜着照进来的一层冷光。不开阴影 —— 开了会被外墙整片挡住，
  // 房间反而更黑；这里要的是「白天窗边的漫射」，让靠窗一侧比背墙亮，屋里不再一片平。
  const sky = new THREE.DirectionalLight(0xd6e4f2, .32);
  sky.position.set(faceX + 4.5, ceilingY + 2.2, zCenter + 1.6);
  sky.target.position.set(innerX + .5, floorY + .3, zCenter);
  group.add(sky, sky.target);

  // —— 合并（每个材质一个网格） ——
  let triangles = 0;
  for (const [key, list] of parts) {
    const geometry = mergeGeometries(list, false);
    for (const item of list) item.dispose();
    if (!geometry) continue;
    const mesh = new THREE.Mesh(geometry, MATERIALS[key] || MATERIALS.wall);
    mesh.name = `宿舍房间 · ${key}`;
    mesh.userData.name = mesh.name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    triangles += geometry.index ? geometry.index.count / 3 : geometry.attributes.position.count / 3;
    group.add(mesh);
  }

  // —— 窗外：把窗洞空间体积里的遮挡全剔掉，再按每层遮罩自己的 x 补回去 ——
  // 楼体外皮里插入的遮挡有四类：砖墙（本来就有洞）、立面后衬（深色竖幕，每栋一圈）、
  // 实拍式窗台与百叶、补齐窗间百叶（背板/叶片/边框）、航拍窗扇与航拍玻璃（模型自带的
  // 窗贴片，从室内看就是一堵假窗）。后衬要补（否则从楼外看是一个大洞），
  // 其余都是纯装饰，直接剔掉，位置由我们自己的窗框和窗台板接手。
  //
  // **必须反复剔**：建筑区块流式会把主包里的替身几何换成详细区块（实测同一块窗台板
  // 651 三角 → 5432 三角、geometry.uuid 直接换掉），进房间那一刻剔掉的几何过几秒就
  // 被丢进垃圾堆了，窗口又变回一堵墙。所以房间存在期间盯着 uuid，一换就重剔。
  const volume = {
    x: [faceX - .9, wallFaceX + .1],
    y: [winY0 - .05, winY1 + .05],
    z: [winZ0 - .05, winZ1 + .05],
  };
  // 砖墙也必须算进来：进房间那一刻量到的窗洞是「主包替身」的几何，等建筑区块把
  // 详细几何换上来，真实洞口只有 1.1 米宽、而且一间开间里是两个洞（中间隔着墙垛），
  // 我们按替身量出的 2.6 米窗必然跨过墙垛 —— 那半扇窗后面就是砖。剔掉窗口体积内的
  // 砖墙三角，窗口严格等于我们自己造的那扇窗，从楼外看是窗套 + 玻璃，仍然是一扇窗。
  //
  // 还要认材质名：campusBatches 会把「社区宿舍 · 百叶深色底」这类小件合并进
  // `campus-batches` 下的大网格（名字丢了、材质还在），按名字挑必然漏 —— 漏的那块
  // 正好竖在窗中间，看起来就是一根挡视线的深灰柱子。
  const BLOCKER_NAME = /明亮橙砖墙|远景建筑立面后衬|实拍式窗台与百叶|补齐百叶|补齐窗间百叶|航拍窗扇|航拍玻璃|航拍 ?· ?深灰铝窗框|航拍 ?· ?宿舍浅灰窗台/;
  const BLOCKER_MATERIAL = /百叶|窗扇|窗台|窗框|后衬|幕墙|立面遮罩/;
  const isBlocker = object => BLOCKER_NAME.test(object.userData?.name || object.name || '') ||
    BLOCKER_MATERIAL.test(object.material?.name || '');
  // 剔除过的几何记下来，没换就不重算（区块替换才是常态，别每 1.2 秒全扫一遍三角）
  const cut = new Map();
  let backing = null, backingHits = 0;

  function refitWindow() {
    const blockers = [];
    model.traverse(object => {
      if (object.isMesh && isBlocker(object)) blockers.push(object);
    });
    let changed = false;
    const patches = [];
    for (const blocker of blockers) {
      const key = `${blocker.uuid}|${blocker.geometry.uuid}`;
      if (cut.get(blocker) === key) continue;
      const removed = cutInVolume(blocker, volume);
      cut.set(blocker, key);
      if (!removed) continue;
      changed = true;
      if (!/后衬/.test(blocker.userData?.name || blocker.name || '')) continue;   // 装饰片不补
      backingHits++;
      const at = (removed.min.x + removed.max.x) / 2;
      const plane = (y0, y1, zA, zB) => {
        if (y1 - y0 < .02 || zB - zA < .02) return;
        const geometry = new THREE.PlaneGeometry(zB - zA, y1 - y0);
        geometry.rotateY(Math.PI / 2);
        geometry.translate(at + .03, (y0 + y1) / 2, (zA + zB) / 2);
        patches.push(geometry);
      };
      plane(removed.min.y, winY0, removed.min.z, removed.max.z);
      plane(winY1, removed.max.y, removed.min.z, removed.max.z);
      plane(winY0, winY1, removed.min.z, winZ0);
      plane(winY0, winY1, winZ1, removed.max.z);
    }
    if (!changed) return false;
    if (patches.length) {
      const geometry = mergeGeometries(patches, false);
      patches.forEach(item => item.dispose());
      if (geometry) {
        if (backing) { group.remove(backing); backing.geometry.dispose(); }
        backing = new THREE.Mesh(geometry, MATERIALS.backing);
        backing.name = '宿舍房间 · backing-patch';
        backing.userData.name = backing.name;
        backing.renderOrder = 1;
        group.add(backing);
      }
    }
    return true;
  }

  refitWindow();
  // 区块替换发生在移动/镜头变化之后，1.2 秒一轮足够跟上，而且只重算换过几何的那几个网格
  const refitTimer = setInterval(refitWindow, 1200);

  scene.add(group);

  return {
    group, building, floor: level, floors,
    floorY, ceilingY, faceX, innerX, zCenter, bay: bayIndex, bays,
    window: { y0: winY0, y1: winY1, z0: winZ0, z1: winZ1, w: winW },
    eye: new THREE.Vector3((innerX + faceX) / 2, floorY + 1.66, zCenter),
    lookAt: new THREE.Vector3(faceX + 8, floorY + 1.5, zCenter),
    center: { x: (wallBox.min.x + wallBox.max.x) / 2, z: zCenter },
    label: `${building.replace('第一社区 ', '')} · ${level} 楼 ${bayIndex + 1} 号房`,
    stats: { triangles: Math.round(triangles), backing: backing ? 'patched' : 'none', backingHits },
    refitWindow,
    dispose() {
      clearInterval(refitTimer);
      scene.remove(group);
      group.traverse(object => { if (object.isMesh) object.geometry.dispose(); });
    },
  };
}
