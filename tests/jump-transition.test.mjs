import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jumpStyle, steppedJumpFrame, STEP_JUMP_SECONDS } from '../js/echo/jump-transition.mjs';

test('both jump styles are available and a stepped jump takes twice the original duration',()=>{
  assert.equal(jumpStyle(()=>.1),'smooth');
  assert.equal(jumpStyle(()=>.9),'stepped');
  assert.equal(STEP_JUMP_SECONDS,3.1*2);
});

test('the overhead view holds between beats, glides at constant height, then hands off to gameplay',()=>{
  assert.deepEqual(steppedJumpFrame(.70),steppedJumpFrame(1.899));
  const early=steppedJumpFrame(2.6), late=steppedJumpFrame(4);
  assert.equal(early.overhead,1);
  assert.equal(early.height,1);
  assert.equal(late.height,early.height);
  assert.equal(late.beat,early.beat);
  assert.ok(late.travel>early.travel);
  assert.equal(steppedJumpFrame(5.79).beat,4);
  assert.equal(steppedJumpFrame(STEP_JUMP_SECONDS).handoff,1);
});

test('the two ascent beats cut to fixed heights 1.2 seconds apart',()=>{
  for(const [time,previous,next] of [[.70,0,.36],[1.90,.36,1]]) {
    assert.equal(steppedJumpFrame(time-.001).height,previous);
    assert.equal(steppedJumpFrame(time).height,next);
    assert.equal(steppedJumpFrame(time+.10).height,next);
  }
});
