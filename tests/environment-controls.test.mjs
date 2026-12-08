import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEnvironmentControls, createTimeTransition, shortestHourDelta } from '../js/environment-controls.mjs';

test('chapter time uses the manual dial easing without modifying the campus clock', () => {
  const calendar = { hours: 7, season: 'autumn', weather: 'foggy' };
  const manual = createEnvironmentControls();
  manual.setTime(15, calendar.hours);
  const chapter = createTimeTransition(calendar.hours, shortestHourDelta(calendar.hours, 15));
  assert.deepEqual(chapter(0), { hours: 7, done: false });
  const early = chapter(1);
  assert.equal(early.hours, manual.update(calendar, 1).hours);
  assert.ok(early.hours > 7 && early.hours < 9);
  assert.equal(early.done, false);
  assert.deepEqual(chapter(9), { hours: 15, done: true });
  assert.deepEqual(calendar, { hours: 7, season: 'autumn', weather: 'foggy' });
});

test('chapter time takes the short path across midnight in either direction', () => {
  for (const [from, to, delta] of [[23, 1, 2], [1, 23, -2]]) {
    assert.equal(shortestHourDelta(from, to), delta);
    const chapter = createTimeTransition(from, delta);
    assert.deepEqual(chapter(1.1), { hours: 0, done: false });
    assert.deepEqual(chapter(1.1), { hours: to, done: true });
  }
});
