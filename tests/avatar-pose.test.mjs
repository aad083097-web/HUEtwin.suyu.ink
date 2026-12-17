import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVATAR_MODES, localVehicleMode, resolveAvatarAction,
  computeAvatarPositionY, buildAnimateOptions,
} from '../js/echo/avatar-pose.mjs';

test('统一模式码覆盖坐下、划船、骑行、游泳、钓鱼等全部状态', () => {
  assert.ok(AVATAR_MODES.boat && AVATAR_MODES.sit && AVATAR_MODES.ebike);
  assert.equal(localVehicleMode({ riding: true, electricBike: true }), 'ebike');
  assert.equal(localVehicleMode({ riding: true, electricBike: false }), 'bike');
  assert.equal(localVehicleMode({ boating: true }), 'boat');
  assert.equal(localVehicleMode({ sitting: true }), 'sit');
  assert.equal(localVehicleMode({ actorFishing: true }), 'fish');
  assert.equal(localVehicleMode({ swimming: true }), 'swim');
  assert.equal(localVehicleMode({}), '');
});

test('船上钓鱼与长椅坐姿保持 seated=true 且高度不悬空', () => {
  const boatFish = resolveAvatarAction({ mode: 'boat', fishing: true, speed: 0 });
  assert.equal(boatFish.action, 'fish');
  assert.equal(boatFish.onBoat, true);
  assert.equal(boatFish.seated, true);

  const yBoat = computeAvatarPositionY({ onBoat: true, groundY: -2, waterY: 0.5, boatDeck: 0.16, air: 0.5 });
  assert.equal(yBoat, 0.66);

  const ySwim = computeAvatarPositionY({ swimming: true, groundY: -2, waterY: 0.5, sink: 0.22 });
  assert.equal(ySwim, 0.28);

  const sitRes = buildAnimateOptions({ mode: 'sit', speed: 2, crouch: 1 });
  assert.equal(sitRes.options.seated, true);
  assert.equal(sitRes.moveSpeed, 0);
  assert.equal(sitRes.options.crouch, 0);
});
