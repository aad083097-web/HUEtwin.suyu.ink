import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPerformance, RESOLUTION_FLOOR, normalizeMode, MODE_LEVEL } from '../js/quality-adaptive.mjs';

const make = (mode = 'high', mobile = false) => {
  const applied = [];
  const perf = createPerformance({ mobile, mode, apply: (level, resolution, m) => applied.push([level, resolution, m]) });
  return { perf, applied };
};

test('档位映射：流畅/均衡都是最低渲染等级，高画质才是 level 2', () => {
  assert.equal(MODE_LEVEL.low, 0);
  assert.equal(MODE_LEVEL.balanced, 0);
  assert.equal(MODE_LEVEL.high, 2);
  assert.equal(normalizeMode('high720', false), 'high');
  assert.equal(normalizeMode('smooth', false), 'balanced');
});

test('开局加载期的低帧率不会把分辨率锁在低位', () => {
  const { perf } = make();
  for (let i = 0; i < 3; i++) perf.sample(18, true);   // 解贴图、合批那几秒
  assert.equal(perf.resolution, 1);
  perf.resetResolution();                              // 首帧画完
  for (let i = 0; i < 2; i++) perf.sample(20, true);   // 重置后还有两帧冷静期
  assert.equal(perf.resolution, 1);
});

test('持续 30 帧的机器会一路退到下限，且不会更糊', () => {
  const { perf } = make();
  for (let i = 0; i < 3; i++) perf.sample(30, true);   // 吃掉冷静期
  for (let i = 0; i < 40; i++) perf.sample(30, true);
  assert.equal(perf.resolution, RESOLUTION_FLOOR);
  for (let i = 0; i < 40; i++) perf.sample(20, true);
  assert.equal(perf.resolution, RESOLUTION_FLOOR);
});

test('满 60 帧的机器不会无缘无故降分辨率', () => {
  const { perf } = make();
  for (let i = 0; i < 60; i++) perf.sample(60, true);
  assert.equal(perf.resolution, 1);
});

test('机器修好后分辨率会自己爬回去', () => {
  const { perf } = make();
  for (let i = 0; i < 3; i++) perf.sample(30, true);
  for (let i = 0; i < 40; i++) perf.sample(30, true);
  assert.equal(perf.resolution, RESOLUTION_FLOOR);
  for (let i = 0; i < 400; i++) perf.sample(60, true);
  assert.equal(perf.resolution, 1);
});

test('换档会重置自适应比例', () => {
  const { perf, applied } = make();
  for (let i = 0; i < 3; i++) perf.sample(30, true);
  for (let i = 0; i < 40; i++) perf.sample(30, true);
  assert.ok(perf.resolution < 1);
  perf.setMode('balanced');
  assert.equal(perf.resolution, 1);
  assert.equal(perf.mode, 'balanced');
  assert.equal(applied.at(-1)[0], 0);                  // 均衡 → level 0（关反射/凹凸）
});

test('电影画质只在电脑端保留，手机上落到高画质', () => {
  assert.equal(normalizeMode('cinematic', false), 'cinematic');
  assert.equal(normalizeMode('cinematic', true), 'high');
  assert.equal(MODE_LEVEL.cinematic, 2);
});
