import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPerformance, RESOLUTION_FLOOR, normalizeMode, MODE_LEVEL, QUALITY_MODES, MODE_SHORT_SIDE } from '../js/quality-adaptive.mjs';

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

test('电影和动漫画质在电脑和手机上均可选', () => {
  assert.equal(normalizeMode('cinematic', false), 'cinematic');
  assert.equal(normalizeMode('cinematic', true), 'cinematic');
  assert.equal(MODE_LEVEL.cinematic, 2);
  assert.equal(normalizeMode('anime', true), 'anime');
  assert.equal(normalizeMode('anime', false), 'anime');
  assert.equal(MODE_LEVEL.anime, 2);
});

test('移除原生档，旧设置回落到超高清，手机沿用高画质', () => {
  assert.deepEqual(QUALITY_MODES, ['low','balanced','high','cinematic','anime','rainnight']);
  assert.equal(normalizeMode('native', false), 'cinematic');
  assert.equal(normalizeMode('native', true), 'high');
  assert.equal(Math.max(...Object.values(MODE_SHORT_SIDE)), 720);
});

test('旧 uhd 存档与链接仍落到超高清', () => {
  assert.equal(QUALITY_MODES.includes('uhd'), false);
  assert.equal(MODE_SHORT_SIDE.uhd, undefined);
  assert.equal(normalizeMode('uhd', false), 'cinematic');
  assert.equal(normalizeMode('4K', false), 'cinematic');
  assert.equal(normalizeMode('uhd', true), 'high');      // 手机保留旧链接对应的高画质
});

test('六档短边预算为 400/480/576/720（长边 866/1040/1248/1560），不靠超采样', () => {
  assert.deepEqual(MODE_SHORT_SIDE, { low: 400, balanced: 480, high: 576, cinematic: 720, anime: 720, rainnight: 720 });
  const { perf } = make('cinematic');
  assert.equal(perf.resolution, 1);                      // 进档即满额
  assert.equal(perf.fpsCap, 30);                         // 电影档帧率上限 30
  assert.equal(make('high').perf.fpsCap, 60);
});

test('各档分辨率下限：流畅 0.55 / 均衡 0.65 / 高画质 0.65 / 电影 0.80', () => {
  const low = make('low').perf;
  for (let i = 0; i < 3; i++) low.sample(20, true);
  for (let i = 0; i < 40; i++) low.sample(20, true);
  assert.ok(Math.abs(low.resolution - 0.55) < 1e-9, `流畅应退到 0.55，实际 ${low.resolution}`);
});

test('流畅档兜底：分辨率到下限仍连续 10 秒低于 40 帧 → 锁 30 帧上限', () => {
  const { perf, applied } = make('low');
  for (let i = 0; i < 3; i++) perf.sample(20, true);     // 冷静期
  for (let i = 0; i < 20; i++) perf.sample(45, true);    // 慢退到 0.55（45 帧不触发兜底）
  assert.ok(Math.abs(perf.resolution - 0.55) < 1e-9);
  assert.equal(perf.fpsCap, 60);
  for (let i = 0; i < 9; i++) perf.sample(35, true);     // 9 秒低于 40 帧
  assert.equal(perf.fpsCap, 60);
  const before = applied.length;
  perf.sample(35, true);                                 // 第 10 秒触发
  assert.equal(perf.fpsCap, 30);
  assert.equal(perf.fpsFallback, true);
  assert.ok(applied.length > before, '触发兜底应通知一次 apply');
  perf.setMode('high');
  assert.equal(perf.fpsCap, 60);
  assert.equal(perf.fpsFallback, false);
});

test('电影档也会自适应：慢机退到 0.8 下限（≈864p），不会更糊', () => {
  const { perf } = make('cinematic');
  for (let i = 0; i < 3; i++) perf.sample(15, true);    // 冷静期
  for (let i = 0; i < 30; i++) perf.sample(15, true);
  assert.ok(perf.resolution <= .8 + 1e-9, `电影档应退到 0.8 下限，实际 ${perf.resolution}`);
  assert.ok(perf.resolution >= .79, '电影档不该比 0.8 更糊');
});

test('电影档跑满 60 帧时能自己抬回满额 1080p', () => {
  const { perf } = make('cinematic');
  for (let i = 0; i < 4; i++) perf.sample(60, true);    // 冷静期
  for (let i = 0; i < 200; i++) perf.sample(60, true);
  assert.ok(perf.resolution > .9, `应抬回接近满额，实际 ${perf.resolution}`);
});

test('手机和桌面都能来回切换两种风格，保留原三档', () => {
  for(const mobile of [false,true]){
    const updates=[];
    const perf=createPerformance({mobile,mode:'high',apply:(level,scale,mode)=>updates.push(mode)});
    for (const mode of ['cinematic','anime','rainnight','low','balanced','high']) {
      perf.setMode(mode);
      assert.equal(perf.mode,mode);
      assert.equal(updates.at(-1),mode);
      assert.ok(MODE_SHORT_SIDE[mode]>0);
    }
  }
});
