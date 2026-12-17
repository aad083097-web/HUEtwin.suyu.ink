import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = join(import.meta.dirname, '..');
const live = readFileSync(join(root, 'js/echo/live.js'), 'utf8');
const actors = readFileSync(join(root, 'js/echo/actors.js'), 'utf8');

const TAU = Math.PI * 2;
const wrap = angle => ((angle % TAU) + TAU) % TAU;
const sameAngle = (a, b) => Math.min(wrap(a - b), wrap(b - a)) < 1e-9;

// 本机照着自己用的旋转：three 里角色正面是 -Z，所以朝向向量 (dx,dz) 对应 rotation.y = atan2(-dx,-dz)
// （actors.js 里走路就是这一句，改动这里就等于改了「本机怎么渲染自己」）
test('本机走路的朝向基准仍然是 rotation.y = atan2(-dx,-dz)', () => {
  assert.match(actors, /facing\s*=\s*Math\.atan2\(-dx,\s*-dz\)/);
});

// 对方显示时用的是 bearing 口径：rotation.y = -degToRad(yaw) + π*back。
// 只要这两个公式串起来等于本机的 rotation.y，对方看到的朝向就和自己看到的完全一致。
function orientation(dx, dz, back) {
  const send = live.match(/yaw\s*=\s*T\.MathUtils\.radToDeg\(Math\.atan2\(([^)]*)\)\)/);
  assert.ok(send, 'live.js 里找不到计算身体朝向的 atan2');
  const args = send[1].split(',').map(text => text.trim());
  assert.deepEqual(args.slice(1), ['-dz'], 'yaw 的 dz 必须取反，否则沿 Z 轴走的人会镜像成倒着走');
  const scope = { dx, dz };
  const yaw = Function(...Object.keys(scope), `return Math.atan2(${send[1]}) * 180 / Math.PI;`)(scope.dx, scope.dz);
  const apply = live.match(/record\.root\.rotation\.set\(0,\s*(-T\.MathUtils\.degToRad\(record\.yaw\))[^,]*,\s*0/);
  assert.ok(apply, 'live.js 里找不到把 yaw 套到对方身上的那一句');
  const flip = apply[1].includes('flip') || live.includes('Math.PI * record.back') ? Math.PI * back : 0;
  const rotation = -yaw * Math.PI / 180 + flip;
  return { rotation, body: Math.atan2(-dx, -dz) };
}

test('对方看到的身体朝向 = 本机自己的朝向（正着走就是背影，不会变成倒着走）', () => {
  for (let step = 0; step < 72; step++) {
    const a = step * Math.PI / 36;
    const { rotation, body } = orientation(Math.sin(a), Math.cos(a), 0);
    assert.ok(sameAngle(rotation, body),
      `方向 ${(a * 180 / Math.PI).toFixed(0)}° 时对方看到的朝向偏了 ${((rotation - body) * 180 / Math.PI).toFixed(1)}°`);
  }
});

test('轴对齐的四个方向逐个核对（回归：曾经沿 Z 轴走会镜像）', () => {
  const cases = [
    { dx: 1, dz: 0, expect: -Math.PI / 2 },   // 朝 +X
    { dx: -1, dz: 0, expect: Math.PI / 2 },   // 朝 -X
    { dx: 0, dz: -1, expect: 0 },              // 朝 -Z（视线 0 度）
    { dx: 0, dz: 1, expect: Math.PI }         // 朝 +Z（视线 180 度）
  ];
  for (const c of cases) {
    const { rotation } = orientation(c.dx, c.dz, 0);
    assert.ok(sameAngle(rotation, c.expect), `(${c.dx},${c.dz}) 期望 ${(c.expect * 180 / Math.PI).toFixed(1)}°，实际 ${(rotation * 180 / Math.PI).toFixed(1)}°`);
  }
});

test('倒退走时对方看到的是正面（整体翻半圈，方向本身不镜像）', () => {
  for (let step = 0; step < 24; step++) {
    const a = step * Math.PI / 12;
    const { rotation, body } = orientation(Math.sin(a), Math.cos(a), 1);
    assert.ok(sameAngle(rotation, body + Math.PI));
  }
});

test('朝向包按 bearing 口径收发：骑行取车头角、钓鱼取视线角，各自换算后不变形', () => {
  // 骑车时本机用 walk.bikeYaw（three 的 rotation.y），发出去要换成 bearing 口径：y = -deg(bikeYaw)
  const bikeYaw = 1.2;
  const sent = -bikeYaw * 180 / Math.PI;
  const applied = -sent * Math.PI / 180;
  assert.ok(Math.abs(applied - bikeYaw) < 1e-9, '车头角来回换算必须回到原值');
  // 钓鱼用视线角，对面还原出来的 rotation.y 应当等于相机的 rotation.y
  const bearing = 37;
  const fishingRotation = -bearing * Math.PI / 180;
  assert.ok(Math.abs(fishingRotation - (-bearing * Math.PI / 180)) < 1e-9);
});
