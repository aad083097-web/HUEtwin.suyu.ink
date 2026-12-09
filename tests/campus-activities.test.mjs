import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHECKIN_STAMPS, CONCERT_STAGES, isRealEveningShow, ORIENTEERING_POINTS, ORIENTEERING_ROUTES,
  dailyOrienteeringRoute, PLAYGROUND_SPOTS, CAMPUS_RUN_GATES,
  SNACK_BUFFS, SEED_DRIFT_BOTTLES, emptyActivitiesState,
  normalizeActivitiesState, pickDriftBottle,
} from '../js/echo/campus-activities-data.mjs';

test('东操场与西操场舞台配置及现实晚间活动时段判定正确', () => {
  assert.equal(CONCERT_STAGES.length, 2);
  assert.ok(CONCERT_STAGES.some(s => s.id === 'west-stage' && s.x < -500));
  assert.ok(CONCERT_STAGES.some(s => s.id === 'east-stage' && s.x > 500));
  assert.equal(isRealEveningShow(new Date('2026-12-09T19:30:00+08:00')), true);
  assert.equal(isRealEveningShow(new Date('2026-12-09T22:45:00+08:00')), true);
  assert.equal(isRealEveningShow(new Date('2026-12-09T10:00:00+08:00')), false);
});

test('8 个地标打卡点坐标完整，且具备天象/时段金章判定', () => {
  assert.equal(CHECKIN_STAMPS.length, 8);
  const ids = new Set(CHECKIN_STAMPS.map(s => s.id));
  assert.equal(ids.size, 8);
  assert.equal(CHECKIN_STAMPS.find(s => s.id === 'lake-east').isGold({ hours: 18 }), true);
  assert.equal(CHECKIN_STAMPS.find(s => s.id === 'lake-east').isGold({ hours: 12 }), false);
  assert.equal(CHECKIN_STAMPS.find(s => s.id === 'sakura').isGold({ season: 'spring' }), true);
});

test('定向越野路线与每日随机成语赛均引用有效点位', () => {
  const valid = new Set(ORIENTEERING_POINTS.map(p => p.id));
  for (const r of ORIENTEERING_ROUTES) {
    assert.ok(r.points.length >= 4);
    for (const id of r.points) assert.ok(valid.has(id));
  }
  const d1 = dailyOrienteeringRoute('2026-12-09');
  const d2 = dailyOrienteeringRoute('2026-12-09');
  assert.deepEqual(d1.points, d2.points);
  assert.equal(new Set(d1.points).size, 4);
});

import {
  SHOP_ITEMS, BAG_CATEGORIES, fishSellPrice, emptyBagState, normalizeBagState, bagTotalCount,
} from '../js/echo/campus-bag.mjs';
import {
  AFFINITY_TIERS, getAffinityTier, applyAffinityGain,
} from '../js/echo/friend-affinity.mjs';
import {
  BOARD_CHECKIN_REWARD, BROADCAST_COST, LEADERBOARD_TABS,
  buildLeaderboard, sanitizePublicText, emptyPlazaState, claimBoardCheckIn,
} from '../js/echo/campus-hub-data.mjs';

test('公告板每日签到(+10币)、5大排行榜与全服喊话合规过滤正常', () => {
  assert.equal(BOARD_CHECKIN_REWARD, 10);
  assert.equal(BROADCAST_COST, 100);
  assert.equal(LEADERBOARD_TABS.length, 5);
  const st = emptyPlazaState();
  const c1 = claimBoardCheckIn(st, '2026-12-09');
  assert.equal(c1.granted, true);
  assert.equal(c1.reward, 10);
  assert.equal(c1.streak, 1);
  assert.equal(claimBoardCheckIn(st, '2026-12-09').granted, false);
  const c2 = claimBoardCheckIn(st, '2026-12-10');
  assert.equal(c2.streak, 2);
  const board = buildLeaderboard('coins', { name: '测试同学', title: '新生', score: 9999 });
  assert.equal(board[0].isSelf, true);
  assert.equal(board[0].rank, 1);
  assert.equal(sanitizePublicText('今晚西操场音乐会见！').ok, true);
  assert.equal(sanitizePublicText('兼职刷单加微信').ok, false);
});

test('背包商品目录涵盖五大分类（含手抓饼/煎饼果子与好友礼物），库存与渔获计数、鱼价计算正常', () => {
  assert.equal(BAG_CATEGORIES.length, 5);
  for (const cat of BAG_CATEGORIES) {
    assert.ok(SHOP_ITEMS.some(i => i.category === cat.id));
  }
  assert.ok(SHOP_ITEMS.some(i => i.id === 'shouzhua-bing' && i.buff?.jumpMult > 1));
  assert.ok(SHOP_ITEMS.some(i => i.id === 'jianbing-guozi' && i.buff?.speedAdd > 0));
  const init = emptyBagState();
  assert.equal(init.items['empty-bottle'], 1);
  assert.equal(bagTotalCount(init, { carp: { count: 3 } }), 4);
  assert.equal(fishSellPrice({ tier: 'rare' }), 48);
  const norm = normalizeBagState({ items: { 'running-shoes': 1, invalid: 9 }, equipped: ['running-shoes', 'empty-bottle'] });
  assert.deepEqual(norm.equipped, ['running-shoes']);
  assert.equal(norm.items.invalid, undefined);
});

test('好友成语好感度分级、聊天每日上限、组队与送礼升级正常', () => {
  assert.equal(AFFINITY_TIERS.length, 7);
  assert.equal(getAffinityTier(0).name, '萍水相逢');
  assert.equal(getAffinityTier(120).name, '一见如故');
  assert.equal(getAffinityTier(1250).name, '管鲍之交');
  const map = {};
  const r1 = applyAffinityGain(map, 'u1', 140, 'gift', '2026-12-09');
  assert.equal(r1.added, 140);
  assert.equal(r1.upgraded?.to, '一见如故');
  // 聊天每日上限 50
  for (let i = 0; i < 15; i++) applyAffinityGain(map, 'u1', 5, 'chat', '2026-12-09');
  assert.equal(map.u1.points, 190);
  // 组队 +25 升到 215 -> 志同道合
  const r2 = applyAffinityGain(map, 'u1', 25, 'team', '2026-12-09');
  assert.equal(r2.upgraded?.to, '志同道合');
});

test('操场设施、校园跑门、小吃 Buff 与漂流瓶捞取逻辑正常', () => {
  assert.equal(CAMPUS_RUN_GATES.length, 6);
  assert.ok(PLAYGROUND_SPOTS.runStart && PLAYGROUND_SPOTS.penalty && PLAYGROUND_SPOTS.hoop && PLAYGROUND_SPOTS.stage);
  assert.equal(SNACK_BUFFS.length, 3);
  const st = normalizeActivitiesState({ foundBottles: SEED_DRIFT_BOTTLES.slice(0, 11).map(b => b.id) });
  const picked = pickDriftBottle(st, () => 0);
  assert.equal(picked.id, SEED_DRIFT_BOTTLES[11].id);
  assert.deepEqual(normalizeActivitiesState(null), emptyActivitiesState());
});
