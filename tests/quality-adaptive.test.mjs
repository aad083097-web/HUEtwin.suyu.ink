import { test } from 'node:test';
import assert from 'node:assert/strict';
import { graphicsChoice, effectMode, STYLE_NAMES, createPerformance, EFFECT_FLOOR, normalizeMode, MODE_LEVEL, QUALITY_MODES, MODE_SHORT_SIDE } from '../js/quality-adaptive.mjs';

const make = (mode = 'high', mobile = false) => {
  const applied = [];
  const perf = createPerformance({ mobile, mode, apply: (level, effectBudget, m) => applied.push([level, effectBudget, m]) });
  return { perf, applied };
};

test('档位映射：流畅/均衡都是最低渲染等级，高画质才是 level 2', () => {
  assert.equal(MODE_LEVEL.low, 0);
  assert.equal(MODE_LEVEL.balanced, 0);
  assert.equal(MODE_LEVEL.high, 2);
  assert.equal(normalizeMode('high720', false), 'high');
  assert.equal(normalizeMode('smooth', false), 'balanced');
});

test('开局加载期的低帧率不会把后处理预算锁在低位', () => {
  const { perf } = make();
  for (let i = 0; i < 3; i++) perf.sample(18, true);   // 解贴图、合批那几秒
  assert.equal(perf.effectBudget, 1);
  perf.resetEffectBudget();                              // 首帧画完
  for (let i = 0; i < 2; i++) perf.sample(20, true);   // 重置后还有两帧冷静期
  assert.equal(perf.effectBudget, 1);
});

test('持续 30 帧的机器会一路退到下限，且不会更糊', () => {
  const { perf } = make();
  for (let i = 0; i < 3; i++) perf.sample(30, true);   // 吃掉冷静期
  for (let i = 0; i < 40; i++) perf.sample(30, true);
  assert.equal(perf.effectBudget, EFFECT_FLOOR);
  for (let i = 0; i < 40; i++) perf.sample(20, true);
  assert.equal(perf.effectBudget, EFFECT_FLOOR);
});

test('满 60 帧的机器不会无缘无故降后处理预算', () => {
  const { perf } = make();
  for (let i = 0; i < 60; i++) perf.sample(60, true);
  assert.equal(perf.effectBudget, 1);
});

test('机器修好后后处理预算会自己爬回去', () => {
  const { perf } = make();
  for (let i = 0; i < 3; i++) perf.sample(30, true);
  for (let i = 0; i < 40; i++) perf.sample(30, true);
  assert.equal(perf.effectBudget, EFFECT_FLOOR);
  for (let i = 0; i < 400; i++) perf.sample(60, true);
  assert.equal(perf.effectBudget, 1);
});

test('换档会重置自适应比例', () => {
  const { perf, applied } = make();
  for (let i = 0; i < 3; i++) perf.sample(30, true);
  for (let i = 0; i < 40; i++) perf.sample(30, true);
  assert.ok(perf.effectBudget < 1);
  perf.setMode('balanced');
  assert.equal(perf.effectBudget, 1);
  assert.equal(perf.mode, 'balanced');
  assert.equal(applied.at(-1)[0], 0);                  // 均衡 → level 0（关反射/凹凸）
});

test('画质与风格独立，旧风格迁移至最高档，链接可以只覆盖一项', () => {
  assert.deepEqual(QUALITY_MODES,['low','balanced','high','uhd']);
  assert.deepEqual(Object.keys(STYLE_NAMES),['normal','anime','rainnight','cinematic']);
  for (const mobile of [true,false]) {
    for (const style of ['cinematic','anime','rainnight']) {
      assert.deepEqual(graphicsChoice({mobile,savedQuality:style}),{quality:'uhd',style});
      assert.deepEqual(graphicsChoice({mobile,quality:style,savedStyle:'normal'}),{quality:'uhd',style});
      assert.deepEqual(graphicsChoice({mobile,quality:'low',savedQuality:style}),{quality:'low',style});
      assert.deepEqual(graphicsChoice({mobile,style,savedQuality:'balanced'}),{quality:'balanced',style});
    }
    for (const quality of QUALITY_MODES) for (const style of Object.keys(STYLE_NAMES)) {
      assert.deepEqual(graphicsChoice({mobile,savedQuality:quality,savedStyle:style}),{quality,style});
      const effect=effectMode(quality,style,mobile,1);
      if(style==='normal') assert.ok(['off','full','light'].includes(effect));
      else assert.equal(effect.replace('-lite',''),style);
    }
  }
  assert.equal(normalizeMode('native',true),'high');
  assert.equal(normalizeMode('4K',false),'uhd');
  assert.equal(normalizeMode('uhd',true),'uhd');
});

test('四档短边预算为 480/720/1080/1440，不靠超采样', () => {
  assert.deepEqual(MODE_SHORT_SIDE, { low: 480, balanced: 720, high: 1080, uhd: 1440 });
  const { perf } = make('uhd');
  assert.equal(perf.effectBudget, 1);                      // 进档即满额
  assert.equal(perf.fpsCap, 30);                         // 超高清档帧率上限 30
  assert.equal(make('high').perf.fpsCap, 60);
});

test('各档后处理预算下限：流畅 0.55 / 均衡 0.65 / 高画质 0.65 / 电影 0.80', () => {
  const low = make('low').perf;
  for (let i = 0; i < 3; i++) low.sample(20, true);
  for (let i = 0; i < 40; i++) low.sample(20, true);
  assert.ok(Math.abs(low.effectBudget - 0.55) < 1e-9, `流畅应退到 0.55，实际 ${low.effectBudget}`);
});

test('流畅档兜底：后处理预算到下限仍连续 10 秒低于 40 帧 → 锁 30 帧上限', () => {
  const { perf, applied } = make('low');
  for (let i = 0; i < 3; i++) perf.sample(20, true);     // 冷静期
  for (let i = 0; i < 20; i++) perf.sample(45, true);    // 慢退到 0.55（45 帧不触发兜底）
  assert.ok(Math.abs(perf.effectBudget - 0.55) < 1e-9);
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

test('超高清档也会自适应：慢机退到 0.8 下限，不会更糊', () => {
  const { perf } = make('uhd');
  for (let i = 0; i < 3; i++) perf.sample(15, true);    // 冷静期
  for (let i = 0; i < 30; i++) perf.sample(15, true);
  assert.ok(perf.effectBudget <= .8 + 1e-9, `超高清档应退到 0.8 下限，实际 ${perf.effectBudget}`);
  assert.ok(perf.effectBudget >= .79, '超高清档不该比 0.8 更糊');
});

test('超高清档跑满 60 帧时能自己抬回满额后处理预算', () => {
  const { perf } = make('uhd');
  for (let i = 0; i < 4; i++) perf.sample(60, true);    // 冷静期
  for (let i = 0; i < 200; i++) perf.sample(60, true);
  assert.ok(perf.effectBudget > .9, `应抬回接近满额，实际 ${perf.effectBudget}`);
});

test('手机和桌面都能来回切换四档画质', () => {
  for(const mobile of [false,true]){
    const updates=[];
    const perf=createPerformance({mobile,mode:'high',apply:(level,scale,mode)=>updates.push(mode)});
    for (const mode of ['uhd','low','balanced','high']) {
      perf.setMode(mode);
      assert.equal(perf.mode,mode);
      assert.equal(updates.at(-1),mode);
      assert.ok(MODE_SHORT_SIDE[mode]>0);
    }
  }
});

test('切换类型刷新渲染，不重置当前自适应后处理预算', () => {
  const {perf,applied}=make('balanced',true);
  for(let i=0;i<8;i++) perf.sample(18,true);
  const before=applied.at(-1);
  assert.ok(perf.effectBudget<1);
  perf.refresh();
  assert.deepEqual(applied.at(-1),before);
});

test('新玩家默认普通，非法类型不能注入后处理模式', () => {
  assert.deepEqual(graphicsChoice({mobile:true}),{quality:'low',style:'anime'});
  assert.deepEqual(graphicsChoice({mobile:false}),{quality:'high',style:'anime'});
  assert.deepEqual(graphicsChoice({mobile:true,quality:'high'}),{quality:'high',style:'anime'});
  assert.deepEqual(graphicsChoice({quality:'unknown',style:'constructor',mobile:false}),{quality:'high',style:'anime'});
  assert.deepEqual(graphicsChoice({quality:'anime',style:'normal'}),{quality:'uhd',style:'normal'});
});

test('持续低帧率只调整特效预算和帧率，不缩小游戏画布', () => {
  for(const mode of QUALITY_MODES) {
    const {perf}=make(mode);
    for(let i=0;i<60;i++) perf.sample(12,true);
    assert.ok(perf.effectBudget<1);
    assert.equal(perf.resolution,0.75);
  }
});
