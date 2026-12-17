// 四档画质参数表（quality-tiers.mjs）的单一事实来源：
// 这些数字改动会直接改变渲染预算，用测试钉住，避免调某一项时漏改别处。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUALITY, tierOf, npcSkipEvery } from '../js/quality-tiers.mjs';
import { MODE_SHORT_SIDE, MODE_MAX_LONG, maxLongForShortSide, longSideScale, drawScaleFor } from '../js/render-scale.mjs';

const order = ['low', 'balanced', 'high', 'cinematic'];

test('渲染与分辨率：短边 400/480/576/720、长边上限 866/1040/1248/1560、下限 0.55/0.65/0.65/0.80', () => {
  assert.deepEqual(order.map(m => QUALITY[m].shortSide), [400, 480, 576, 720]);
  assert.deepEqual(order.map(m => QUALITY[m].maxLong), [866, 1040, 1248, 1560]);
  assert.deepEqual(order.map(m => QUALITY[m].minScale), [0.55, 0.65, 0.65, 0.80]);
  assert.deepEqual(MODE_SHORT_SIDE, { low: 400, balanced: 480, high: 576, cinematic: 720, anime: 720, rainnight: 720 });
  assert.deepEqual(MODE_MAX_LONG, { low: 866, balanced: 1040, high: 1248, cinematic: 1560, anime: 1560, rainnight: 1560 });
  // 帧率上限：流畅/均衡/高画质 60，电影 30
  assert.deepEqual(order.map(m => QUALITY[m].fpsCap), [60, 60, 60, 30]);
  // 流畅档兜底：分辨率到下限后连续 10 秒 <40 帧锁 30
  assert.deepEqual(QUALITY.low.lowFpsFallback, { below: 40, seconds: 10, fpsCap: 30 });
  assert.equal(QUALITY.balanced.lowFpsFallback, null);
});

test('长边预算 clamp：宽屏上不会把长边撑过 866/1040/1248/1560', () => {
  const at = (target, w, h) => drawScaleFor({ shortSide: Math.min(w, h), dpr: 2, mobile: false, level: 2, targetShortSide: target, forceShortSide: true })
    * Math.max(w, h);
  assert.ok(at(400, 1920, 1080) <= 866 + 1e-6 || at(400, 1920, 1080) <= 866 * 1.01);
  assert.equal(maxLongForShortSide(480), 1040);
  assert.equal(maxLongForShortSide(720), 1560);
  assert.equal(maxLongForShortSide(123), Infinity);
  // 3840×1080 超宽屏：短边 400 目标会想画 1422 长边，长边上限压到 866
  assert.ok(longSideScale(maxLongForShortSide(400), 3840, 1080) < 400 / 1080 + 1e-9);
});

test('光照与阴影：流畅关、均衡 512(±30m,200ms)、高画质 1024(±46m,100ms)、电影 2048(±55m,100ms,PCFSoft)', () => {
  assert.deepEqual(order.map(m => QUALITY[m].shadow.size), [0, 512, 1024, 2048]);
  assert.deepEqual(order.map(m => QUALITY[m].shadow.radius), [0, 30, 46, 55]);
  assert.deepEqual(order.map(m => QUALITY[m].shadow.interval), [200, 200, 100, 100]);
  assert.deepEqual(order.map(m => QUALITY[m].shadow.mapType), ['PCF', 'PCF', 'PCF', 'PCFSoft']);
});

test('湖面倒影：流畅关、均衡 256×144 每 2 帧无树、高画质 512×288 每 2 帧树减半、电影 640×360 每帧完整', () => {
  assert.deepEqual(order.map(m => QUALITY[m].reflection.enabled), [false, true, true, true]);
  assert.deepEqual(order.map(m => QUALITY[m].reflection.width), [0, 256, 512, 640]);
  assert.deepEqual(order.map(m => QUALITY[m].reflection.every), [0, 2, 2, 1]);
  assert.deepEqual(order.map(m => QUALITY[m].reflection.trees), ['none', 'none', 'half', 'full']);
});

test('后处理、材质、贴图、雾/far 与密度系数', () => {
  assert.deepEqual(order.map(m => QUALITY[m].postfx), ['off', 'off', 'high', 'cinematic']);
  assert.deepEqual(order.map(m => QUALITY[m].materials), ['lambert-all', 'lambert-veg', 'standard', 'standard']);
  assert.deepEqual(order.map(m => QUALITY[m].texMax), [512, 1024, 1024, 2048]);
  assert.deepEqual(order.map(m => QUALITY[m].anisotropy), [1, 2, 4, 4]);
  assert.deepEqual(order.map(m => QUALITY[m].far), [3000, 6000, 12000, 30000]);
  assert.deepEqual(order.map(m => Math.round(QUALITY[m].fogMul * 0.00012 * 1e5) / 1e5), [0.0004, 0.0002, 0.00012, 0.00012]);
  assert.deepEqual(order.map(m => QUALITY[m].treeLod), [0.5, 0.7, 1, 1.2]);
  assert.deepEqual(order.map(m => QUALITY[m].visibility), [0.5, 0.7, 1, 1.2]);
  assert.deepEqual(order.map(m => QUALITY[m].grassDensity), [0.4, 0.7, 1, 1]);
  assert.deepEqual(order.map(m => QUALITY[m].particles), [0.25, 0.5, 1, 1]);
  assert.equal(tierOf('unknown').key, 'balanced');
});

test('分区与资源 + 游戏逻辑：常驻 2/3/4/5、预取 70/80/95/110、释放 120/135/155/180、动物 tick 200/150/100/100', () => {
  assert.deepEqual(order.map(m => QUALITY[m].zone.resident), [2, 3, 4, 5]);
  assert.deepEqual(order.map(m => QUALITY[m].zone.prefetch), [70, 80, 95, 110]);
  assert.deepEqual(order.map(m => QUALITY[m].zone.release), [120, 135, 155, 180]);
  assert.deepEqual(order.map(m => QUALITY[m].zone.releaseDelay), [1000, 1500, 1500, 1500]);
  assert.deepEqual(order.map(m => QUALITY[m].animalTick), [200, 150, 100, 100]);
  assert.deepEqual(order.map(m => QUALITY[m].npc.visibleCap), [15, 30, 0, 0]);
  // 远处角色更新：50m 外每 3 帧 / 80m 外每 2 帧 / 120m 外每 2 帧 / 每帧
  assert.equal(npcSkipEvery(QUALITY.low, 49), 1);
  assert.equal(npcSkipEvery(QUALITY.low, 51), 3);
  assert.equal(npcSkipEvery(QUALITY.balanced, 81), 2);
  assert.equal(npcSkipEvery(QUALITY.high, 121), 2);
  assert.equal(npcSkipEvery(QUALITY.cinematic, 500), 1);
});
