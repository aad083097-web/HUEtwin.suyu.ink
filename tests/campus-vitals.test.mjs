import assert from 'node:assert/strict';
import test from 'node:test';
import { createCampusWallet } from '../js/echo/campus-vitals.js';

test('an existing wallet retains its balance without a new automatic credit', () => {
  let writes = 0;
  const wallet = createCampusWallet({vitals:{coins:25,health:0,hunger:0,allowanceSeason:10}}, () => writes++);
  assert.equal(wallet.data.coins, 25);
  assert.equal(wallet.data.health, undefined);
  assert.equal(wallet.data.hunger, undefined);
  assert.equal(writes, 0);
  assert.equal(createCampusWallet({}, () => {}).data.coins, 0);
});

test('check-in awards 100 once per Shanghai calendar day across saves', () => {
  let now = new Date('2026-12-06T15:59:59Z');
  const clock = () => now;
  const life = {};
  const wallet = createCampusWallet(life, () => {}, clock);
  assert.equal(wallet.checkIn(), 'granted');
  assert.deepEqual(wallet.data.history[0], {label:'每日签到',amount:100});
  const reopened = createCampusWallet(JSON.parse(JSON.stringify(life)), () => {}, clock);
  assert.equal(reopened.checkIn(), 'claimed');
  now = new Date('2026-12-06T16:00:00Z');
  assert.equal(reopened.checkIn(), 'granted');
  assert.equal(reopened.data.coins, 200);
  now = new Date('2026-12-06T15:59:59Z');
  assert.equal(reopened.checkIn(), 'claimed');
});

test('a guest tab can reconcile a saved check-in without applying it twice', () => {
  const clock = () => new Date('2026-12-06T15:59:59Z');
  const first = createCampusWallet({}, () => {}, clock);
  const second = createCampusWallet({}, () => {}, clock);
  first.checkIn();
  second.syncCheckIn(first.data);
  second.syncCheckIn(first.data);
  assert.equal(second.checkIn(), 'claimed');
  assert.equal(second.data.coins, 100);
});

test('a failed save keeps the sign-in available and restores the balance', () => {
  const wallet = createCampusWallet({}, () => false);
  assert.equal(wallet.checkIn(), 'unsaved');
  assert.equal(wallet.canCheckIn(), true);
  assert.equal(wallet.data.coins, 0);
  assert.deepEqual(wallet.data.history, []);
});
