import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { registerHooks } from 'node:module';

const three = new URL('../libs/three/build/three.module.js', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === 'three' ? three : specifier, context);
  },
});

const {
  postfxTargetPlan,
  sceneTargetFallbackChain,
  MODES,
} = await import('../js/postfx.js');
const { facadeFloorShader } = await import('../js/facadeFloors.js');

const root = join(import.meta.dirname, '..');

test('电影画质后处理：半浮点 + 4x MSAA，锐化很低，IGN 抖动', () => {
  const plan = postfxTargetPlan('cinematic');
  assert.equal(plan.enabled, true);
  assert.equal(plan.samples, 4);
  assert.equal(plan.halfFloat, true);
  assert.equal(plan.ditherIgn, true);
  assert.ok(plan.sharpen < 0.1, `cinematic sharpen should be near 0, got ${plan.sharpen}`);
  // IGN 抖动按 3 个 LSB 抖：半浮点 RT 落到 8bit 帧缓冲时它才压得住天空渐变的条带
  assert.ok(plan.dither >= 1 / 255 && plan.dither <= 3 / 255, `dither ${plan.dither}`);
  // 辉光从 0.7 收到 0.5：太阳本体是 HDR 一大块亮面，0.7 会把它糊成一整块白盘。
  assert.equal(plan.bloom, 0.5);
  assert.equal(plan.fxaa, 1);
  assert.deepEqual(postfxTargetPlan('strong'), plan);
});

test('高画质/均衡后处理仍是 8bit、无 MSAA、旧锐化与抖动', () => {
  for (const mode of ['full', 'light']) {
    const plan = postfxTargetPlan(mode);
    assert.equal(plan.samples, 0);
    assert.equal(plan.halfFloat, false);
    assert.equal(plan.ditherIgn, false);
    assert.equal(plan.sharpen, 0.45);
    assert.equal(plan.dither, 0.004);
  }
  assert.equal(postfxTargetPlan('full').bloom, 0.35);
  assert.equal(postfxTargetPlan('light').bloom, 0);
});

test('场景 RT 回退链：半浮点优先于丢掉 MSAA，最后才回到 8bit', () => {
  assert.deepEqual(sceneTargetFallbackChain({ samples: 4, halfFloat: true }), [
    { samples: 4, halfFloat: true },
    { samples: 0, halfFloat: true },
    { samples: 4, halfFloat: false },
    { samples: 0, halfFloat: false },
  ]);
  assert.deepEqual(sceneTargetFallbackChain({ samples: 0, halfFloat: false }), [
    { samples: 0, halfFloat: false },
  ]);
  assert.deepEqual(sceneTargetFallbackChain({ samples: 4, halfFloat: false }), [
    { samples: 4, halfFloat: false },
    { samples: 0, halfFloat: false },
  ]);
});

test('行政楼幕墙竖向分格用 fwidth(along) 过滤，不再误用竖向导数', () => {
  const shader = facadeFloorShader('administrationGlass');
  assert.match(shader, /fwidth\(along\)/);
  assert.match(shader, /pillarFade/);
  assert.doesNotMatch(shader, /smoothstep\(\.032, \.055 \+ edge, pillar\)/);
});

test('窗内百叶条纹对 uv.y 相位做 fwidth 衰减', () => {
  const src = readFileSync(join(root, 'js/windowGlass.js'), 'utf8');
  assert.match(src, /slatPhase = uv\.y \* 102\.0/);
  assert.match(src, /fwidth\(slatPhase\)/);
  assert.match(src, /slatAmp/);
});

test('MODES 导出含 cinematic，且合成着色器带 IGN 分支', () => {
  assert.ok(MODES.cinematic);
  const src = readFileSync(join(root, 'js/postfx.js'), 'utf8');
  assert.match(src, /uDitherIgn/);
  assert.match(src, /52\.9829189/);
  assert.match(src, /HalfFloatType/);
  assert.match(src, /samples/);
});

test('4K 后处理档已下线，未知档位安全回落到 full', () => {
  assert.equal(MODES.uhd, undefined);
  const plan = postfxTargetPlan('uhd');
  const full = postfxTargetPlan('full');
  assert.deepEqual(plan, full);
});
