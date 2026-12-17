// 管理端投放的 NPC：一个落点 + 一串巡逻路径点，游戏里照这条线走来走去。
// 只做「路上有人」这件事：模型用打包角色，动作复用 makePackCharacter 的行走动画。
// 不参与剧情、对话和任务，免得和原有 NPC 的作息/剧情系统打架。
import * as T from 'three';
import { makePackCharacter } from './packCharacter.js';
import { nameTag } from './scene.js?v=20261217-jlu16';
import { addContactShadow } from './contact-shadow.js';
import { tierOf, npcSkipEvery } from '../quality-tiers.mjs';

const MODELS = ['man-casual', 'woman-casual', 'man-skate', 'woman-skate', 'woman-business', 'man-cyclist'];
const LOOKS = [0, 1, 2, 3];
const PALETTE = [
  { color: 0x5b6f7d, skin: 0xd6a07a, hair: 0x2f2a28 },
  { color: 0x7d6a58, skin: 0xe0ac86, hair: 0x3a2f26 },
  { color: 0x4f6b5c, skin: 0xbe8264, hair: 0x262120 },
  { color: 0x6d5f7c, skin: 0xd99b70, hair: 0x382b28 },
];
const hash = text => {
  let value = 0;
  for (let i = 0; i < String(text).length; i++) value = (value * 31 + String(text).charCodeAt(i)) >>> 0;
  return value;
};
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * @param {object} options {group, walk, requestRender, placements}
 * group —— 和校园模型同缩放/同位置的容器，NPC 挂进去后坐标就是底图米制坐标
 */
export function createPlacedNpcRoutes({ group, walk, requestRender, placements, obstacles, getMode }) {
  const records = [];
  const sources = (placements ?? []).filter(point =>
    point?.kind === 'npc' && Number.isFinite(point?.x) && Number.isFinite(point?.z));
  if (!sources.length) return { tick() {}, list: () => records, debug: () => [] };

  // 每个 NPC 一个圆柱碰撞体，玩家走过去会被挡住而不是穿过去
  const NPC_RADIUS = .34, NPC_HALF = .9;
  function syncCollider(record) {
    obstacles?.post('npc:' + record.id, {
      x: record.pos.x, y: (record.pos.floor ?? 0) + NPC_HALF, z: record.pos.z,
      radius: NPC_RADIUS, halfHeight: NPC_HALF,
    });
  }

  const routeOf = point => [{ x: point.x, z: point.z }, ...(point.path ?? [])
    .filter(node => Number.isFinite(node?.x) && Number.isFinite(node?.z))
    .map(node => ({ x: node.x, z: node.z }))];

  for (const point of sources) {
    const nodes = routeOf(point);
    const seed = hash(point.id);
    const model = MODELS[seed % MODELS.length];
    const colors = PALETTE[(seed >>> 3) % PALETTE.length];
    const actor = makePackCharacter(model, {
      colors, style: LOOKS[(seed >>> 5) % LOOKS.length], backpack: (seed & 8) !== 0,
    }, requestRender);
    actor.root.name = point.name || 'NPC';
    actor.root.userData.placedNpc = point.id;
    const label = nameTag(point.name || 'NPC', { compact: true });
    label.position.y = 2.28;
    label.scale.multiplyScalar(0.6);
    actor.root.add(label);
    addContactShadow(actor.root, 1.24, 1.04);
    group.add(actor.root);

    const lengths = [];
    let total = 0;
    for (let i = 1; i < nodes.length; i++) {
      const length = Math.hypot(nodes[i].x - nodes[i - 1].x, nodes[i].z - nodes[i - 1].z);
      lengths.push(length);
      total += length;
    }
    records.push({
      id: point.id,
      name: point.name || 'NPC',
      actor, label, nodes, lengths, total,
      traveled: 0,
      direction: 1,
      speed: Math.min(6, Math.max(0.2, Number(point.speed) || 1.1)),
      mode: ['loop', 'pingpong', 'once'].includes(point.loop) ? point.loop : 'loop',
      phase: 0,
      pos: { x: nodes[0].x, z: nodes[0].z, floor: undefined },
      bearing: Number(point.bearing) || 0,
      nextFeet: 0,
      visible: false,
    });
    // 没有路线的人也先站在落点上，等玩家靠近再转身
    place(records[records.length - 1], nodes[0], records[records.length - 1].bearing);
  }

  function localFloor(x, z) {
    const wx = group.position.x + x * walk.scale;
    const wz = group.position.z + z * walk.scale;
    const floor = walk.walkableGround?.(wx, wz) ?? walk.surfaceAt?.(wx, wz);
    return floor === undefined ? undefined : (floor - group.position.y) / walk.scale;
  }

  function place(record, node, bearing) {
    const floor = localFloor(node.x, node.z);
    if (floor === undefined) return false;
    record.pos = { x: node.x, z: node.z, floor };
    record.bearing = bearing;
    record.actor.root.position.set(node.x, floor + 0.006, node.z);
    record.actor.root.rotation.y = -T.MathUtils.degToRad(bearing);
    syncCollider(record);
    record.colliderX = node.x;
    record.colliderZ = node.z;
    return true;
  }

  /** 沿路线走了多远 → 落点 */
  function at(record, traveled) {
    let rest = traveled;
    for (let i = 0; i < record.lengths.length; i++) {
      const length = record.lengths[i];
      if (rest <= length || i === record.lengths.length - 1) {
        const from = record.nodes[i], to = record.nodes[i + 1];
        const k = length > 0 ? Math.min(1, rest / length) : 0;
        return { x: from.x + (to.x - from.x) * k, z: from.z + (to.z - from.z) * k };
      }
      rest -= length;
    }
    return record.nodes[0];
  }

  let frame = 0;
  function tick(now, dt, pose) {
    if (!dt || dt <= 0) return;
    frame++;
    const tier = tierOf(getMode?.());
    const skip = tier.npc.skipEvery > 1 ? tier.npc.skipRadius : Infinity;
    const cap = tier.npc.visibleCap;
    // 同时可见角色上限（15 / 30 / 不限 / 不限）：按距离取最近的 cap 个
    const gaps = cap > 0 ? new Map(records.map(r => [r, pose ? distance(pose, r.pos) : 0])) : null;
    let visibleSet = null;
    if (cap > 0 && records.length > cap) {
      visibleSet = new Set([...records].sort((a, b) => gaps.get(a) - gaps.get(b)).slice(0, cap));
    }
    for (const record of records) {
      const gap = gaps ? gaps.get(record) : (pose ? distance(pose, record.pos) : 0);
      // 远处角色降频：流畅 50m 外每 3 帧、均衡 80m 外每 2 帧、高画质 120m 外每 2 帧、电影每帧
      if (gap > skip && frame % tier.npc.skipEvery !== 0) continue;
      // 游戏是「有变化才渲染」，远处的 NPC 可能好几帧才 tick 一次；
      // 按各自的真实时间差推进，才不会因为没出帧而原地踏步。
      const step = record.lastAt === undefined ? dt : Math.min(0.4, (now - record.lastAt) / 1000);
      record.lastAt = now;
      if (!(step > 0)) continue;
      // 走位是纯算术，多远都照算（不然远处的巡逻的人会停在原地，走近一看才突然动起来）；
      // 只有骨骼动画和脚下贴地是贵的，才按距离裁掉。
      const animateNear = gap < 80;
      const shouldShow = gap < 300 && (!visibleSet || visibleSet.has(record));
      if (record.actor.root.visible !== shouldShow) {
        record.actor.root.visible = shouldShow;
        requestRender();
      }

      if (record.total > 0.05) {
        record.traveled += record.speed * step * record.direction;
        if (record.mode === 'loop') {
          if (record.traveled > record.total) record.traveled -= record.total;
        } else if (record.mode === 'pingpong') {
          if (record.traveled > record.total) { record.traveled = record.total; record.direction = -1; }
          else if (record.traveled < 0) { record.traveled = 0; record.direction = 1; }
        } else if (record.traveled > record.total) {
          record.traveled = record.total;
        }
        const next = at(record, record.traveled);
        const floor = localFloor(next.x, next.z);
        // 路径点要是跨进了水里或者楼里，就停在原地别硬走
        if (floor !== undefined) {
          const bearing = Math.atan2(next.x - record.pos.x, record.pos.z - next.z) * 180 / Math.PI;
          const moved = Math.hypot(next.x - record.pos.x, next.z - record.pos.z);
          if (moved > 0.01) {
            record.bearing = T.MathUtils.euclideanModulo(bearing, 360);
            record.phase += moved * 2.7;
          }
          record.pos = { x: next.x, z: next.z, floor };
          record.actor.root.position.set(next.x, floor + 0.006, next.z);
          record.actor.root.rotation.y = -T.MathUtils.degToRad(record.bearing);
          // 碰撞体跟着走，但没必要每帧重建：挪过半米再更新
          if (Math.hypot(next.x - (record.colliderX ?? next.x), next.z - (record.colliderZ ?? next.z)) > .5) {
            syncCollider(record);
            record.colliderX = next.x;
            record.colliderZ = next.z;
          }
          if (gap < 160) requestRender(1);
        }
      }

      if (!animateNear) continue;
      const pace = record.total > 0.05 ? record.speed : 0;
      if (record.actor.animate(record.phase, pace, step)) requestRender(1);
      if (now >= record.nextFeet) {
        record.nextFeet = now + 40;
        record.actor.groundFeet(walk.physics, true);
      }
      // 走近了才显示名牌，跟校园里的其他 NPC 一致
      const showLabel = gap < 20;
      if (record.label.visible !== showLabel) {
        record.label.visible = showLabel;
        requestRender();
      }
    }
  }

  return {
    tick,
    list: () => records,
    debug: () => records.map(record => ({
      name: record.name,
      points: record.nodes.length,
      traveled: Number(record.traveled.toFixed(2)),
      pos: [Number(record.pos.x.toFixed(2)), Number(record.pos.z.toFixed(2))],
      visible: record.actor.root.visible,
    })),
  };
}
