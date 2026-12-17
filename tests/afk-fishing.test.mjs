import test from 'node:test';
import assert from 'node:assert/strict';
import { afkOutcome, AFK_CATCH_RATE } from '../js/echo/life.js';

test('挂机钓鱼上鱼率固定 30%', () => {
  assert.equal(AFK_CATCH_RATE, 0.3);
  // 用确定性的伪随机跑满 10 万次，验证阈值是 0.3 而不是别的数
  let caught = 0;
  for (let i = 0; i < 100000; i++) {
    const value = (i + 0.5) / 100000;      // 均匀分布在 (0,1)
    if (afkOutcome(() => value) === 'caught') caught++;
  }
  assert.equal(caught, 30000);
});

test('挂机钓鱼的判定只有上鱼 and 跑鱼两种结果', () => {
  assert.equal(afkOutcome(() => 0), 'caught');
  assert.equal(afkOutcome(() => 0.2999), 'caught');
  assert.equal(afkOutcome(() => 0.3), 'lost');
  assert.equal(afkOutcome(() => 0.999), 'lost');
});
