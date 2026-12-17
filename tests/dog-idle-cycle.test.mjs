import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDLE_LOOPS, IDLE_REST_MS, idleSchedule } from '../js/echo/dog-idle-cycle.mjs';

test('待机动作按片段时长完整做 3 遍，再站定休息 3 秒',()=>{
  // 小狗的待机片段（A_smell / B_idle / C_idle / B_play）都是 2 秒
  const plan=idleSchedule(2000);
  assert.equal(IDLE_LOOPS,3);
  assert.equal(IDLE_REST_MS,3000);
  assert.equal(plan.loop,2000);
  assert.equal(plan.loops,3);
  assert.equal(plan.actionMs,6000);
  assert.equal(plan.restMs,3000);
  assert.equal(plan.cycleMs,9000);
});

test('叫声只做一遍，缺时长的动作走兜底',()=>{
  assert.equal(idleSchedule(2000,{loops:1}).actionMs,2000);
  for(const bad of [0,-5,NaN,undefined,null]) {
    assert.equal(idleSchedule(bad).actionMs,3600,bad+' 应走兜底 1200ms × 3 遍');
  }
});
