// 雪地脚印 / 车辙：踩在积雪上留下鞋印，骑车时留下窄窄的车轮印。
// 默认保留游戏内 1 小时（按 campus-clock 的时间尺度换算成现实秒）。
// 用 InstancedMesh 环形缓冲：最多留 MAX 个，超了从最旧的开始顶掉。
// 每个「踩的人」独立记状态（key），这样自己和联机里的别人可以一起留印子。
import * as THREE from 'three';
import { SECONDS_PER_GAME_MINUTE } from './campus-clock.mjs';

const LIFE_HOURS = 1;                                   // 游戏内保留时长（小时）
const HOUR_SECONDS = SECONDS_PER_GAME_MINUTE * 60;      // 游戏 1 小时 = 现实多少秒
const MAX = 900;                                        // 脚印
const MAX_TIRE = 700;                                   // 车辙
const STEP = 0.44;                                      // 走多远落一只脚（场景单位，约 0.7 米）
const TIRE_STEP = 0.32;                                 // 车辙更密一点，才连得起来
const SIDE = 0.085;                                     // 左右脚横向偏移

function printTexture() {
  const width = 64, height = 96;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(28,40,52,.92)';
  // 前掌
  ctx.beginPath();
  ctx.ellipse(width / 2, height * 0.38, width * 0.40, height * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();
  // 后跟
  ctx.beginPath();
  ctx.ellipse(width / 2, height * 0.80, width * 0.30, height * 0.17, 0, 0, Math.PI * 2);
  ctx.fill();
  // 鞋底横纹（挖空一点，免得像一块实心黑斑）
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(width * 0.18, height * (0.26 + i * 0.09), width * 0.64, height * 0.035);
  }
  ctx.globalCompositeOperation = 'source-over';
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// 车辙：一条窄带，中间带几道胎纹缺口，压出来的痕迹才不会像一根黑线
function tireTexture() {
  const width = 48, height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(30,42,54,.86)';
  ctx.beginPath();
  ctx.roundRect(width * 0.22, 0, width * 0.56, height, width * 0.24);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 7; i++) {
    ctx.fillRect(width * 0.16, height * (0.06 + i * 0.13), width * 0.68, height * 0.032);
  }
  ctx.globalCompositeOperation = 'source-over';
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createSnowFootprints() {
  const group = new THREE.Group();
  group.name = 'snow-prints';
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI / 2);
  const layer = (name, texture, max) => {
    const material = new THREE.MeshBasicMaterial({
      map: texture, transparent: true, opacity: .55, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, max);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.count = max;
    group.add(mesh);
    return { mesh, material, prints: new Array(max).fill(null), cursor: 0, count: 0, max };
  };
  const feet = layer('snow-prints', printTexture(), MAX);
  const tires = layer('snow-tire-prints', tireTexture(), MAX_TIRE);

  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (const item of [feet, tires]) {
    for (let i = 0; i < item.max; i++) item.mesh.setMatrixAt(i, zero);
    item.mesh.instanceMatrix.needsUpdate = true;
  }

  let hours = 0;                       // 累计的游戏内小时
  const walkers = new Map();           // key → 每个踩的人的行程状态

  const quaternion = new THREE.Quaternion();
  const axisY = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3();
  const footScale = new THREE.Vector3(.17, 1, .30);
  const tireScale = new THREE.Vector3(.15, 1, .46);

  function expire(item) {
    if (!item.count) return;
    for (let guard = 0; guard < item.max; guard++) {
      const oldest = item.prints[item.cursor];
      if (!oldest || oldest.born + LIFE_HOURS > hours) break;
      item.mesh.setMatrixAt(item.cursor, zero);
      item.prints[item.cursor] = null;
      item.cursor = (item.cursor + 1) % item.max;
      item.count--;
      item.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  function place(item, x, z, y, yaw, born, scale) {
    quaternion.setFromAxisAngle(axisY, yaw);
    position.set(x, y + .012, z);
    const matrix = new THREE.Matrix4().compose(position, quaternion, scale);
    item.mesh.setMatrixAt(item.cursor, matrix);
    item.prints[item.cursor] = { born };
    item.mesh.instanceMatrix.needsUpdate = true;
    item.cursor = (item.cursor + 1) % item.max;
    item.count = Math.min(item.count + 1, item.max);
  }

  /**
   * state: {active, x, z, ground, snow, tire?, wet?:(x,z)=>boolean}
   * key: 谁踩的（默认自己）；联机里每个人一个 key
   */
  function update(dt, state, key = 'self') {
    hours += dt / HOUR_SECONDS;
    expire(feet);
    expire(tires);

    const snow = state.snow ?? 0;
    const opacity = .26 + .30 * Math.min(1, snow * 1.6);   // 雪越厚越清楚，化雪时自动淡掉
    feet.material.opacity = opacity;
    tires.material.opacity = opacity * .95;

    const walker = walkers.get(key) || { lastX: null, lastZ: 0, lastY: 0, foot: 1, travelled: 0 };
    walkers.set(key, walker);

    const ok = state.active && snow > .18 && Number.isFinite(state.x) && Number.isFinite(state.z);
    if (!ok) { walker.lastX = null; walker.travelled = 0; return false; }

    if (walker.lastX === null) {
      walker.lastX = state.x; walker.lastZ = state.z; walker.lastY = state.ground ?? 0;
      return false;
    }
    const dx = state.x - walker.lastX, dz = state.z - walker.lastZ;
    const step = Math.hypot(dx, dz);
    if (step < 1e-4) return false;
    walker.travelled += step;
    const yaw = Math.atan2(dx, dz);
    const tire = Boolean(state.tire);
    const need = tire ? TIRE_STEP : STEP;
    if (walker.travelled < need - 1e-4) { walker.lastX = state.x; walker.lastZ = state.z; walker.lastY = state.ground ?? walker.lastY; return false; }
    walker.travelled = 0;
    walker.lastX = state.x; walker.lastZ = state.z; walker.lastY = state.ground ?? walker.lastY;

    // 踩水里、踩在屋顶外的地方不落脚印
    if (state.wet?.(state.x, state.z)) return false;
    if (tire) {
      place(tires, state.x, state.z, walker.lastY, yaw, hours, tireScale);
    } else {
      walker.foot = -walker.foot;
      const sideX = Math.cos(yaw) * SIDE * walker.foot;
      const sideZ = -Math.sin(yaw) * SIDE * walker.foot;
      place(feet, state.x + sideX, state.z + sideZ, walker.lastY, yaw + Math.PI, hours, footScale);
    }
    return true;
  }

  function clear(key) {
    if (key !== undefined) { walkers.delete(key); return; }
    for (const item of [feet, tires]) {
      for (let i = 0; i < item.max; i++) item.mesh.setMatrixAt(i, zero);
      item.prints.fill(null);
      item.cursor = 0;
      item.count = 0;
      item.mesh.instanceMatrix.needsUpdate = true;
    }
    walkers.clear();
  }

  return {
    group,
    update,
    clear,
    get count() { return feet.count + tires.count; },
    get footprintCount() { return feet.count; },
    get tireCount() { return tires.count; },
    setOpacity(value) {
      feet.material.opacity = THREE.MathUtils.clamp(value, 0, .8);
      tires.material.opacity = feet.material.opacity;
    },
  };
}
