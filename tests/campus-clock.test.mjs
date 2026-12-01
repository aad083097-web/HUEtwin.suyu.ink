import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLOCK_KEY, SECONDS_PER_GAME_MINUTE, createCampusClock, dailyForecast } from '../js/campus-clock.mjs';

function storageFor(seed, minute) {
  let data = JSON.stringify({ seed, minute });
  return {
    getItem: key => key === CLOCK_KEY ? data : null,
    setItem: (key, value) => { assert.equal(key, CLOCK_KEY); data = value; },
  };
}

test('time advances at one game minute per two seconds, with stable weather within the day', () => {
  const seed = 452, storage = storageFor(seed, 720);
  const clock = createCampusClock({ storage });
  const before = clock.sample();
  assert.equal(SECONDS_PER_GAME_MINUTE, 2);
  clock.tick(2);
  assert.equal(clock.sample().hours, 721 / 60);
  assert.equal(clock.sample().weather, before.weather);
  clock.tick(0);
  assert.equal(clock.sample().hours, 721 / 60);
});

test('midnight rolls the day and deterministically chooses the next weather', () => {
  const seed = 32, storage = storageFor(seed, 1439.75);
  const clock = createCampusClock({ storage });
  clock.tick(1);
  const { day, weather, hours } = clock.sample();
  assert.equal(day, 2);
  assert.equal(hours, .25 / 60);
  assert.equal(weather, dailyForecast(seed, day).weather);
  clock.save();
  assert.deepEqual(createCampusClock({ storage, seed: 199 }).sample(), clock.sample());
});

test('night drills do not replace the saved day or roll time back', () => {
  const storage = storageFor(32, 1438);
  const clock = createCampusClock({ storage });
  clock.startDrill('snow');
  assert.deepEqual(clock.sample(), { day:1, season:'winter', weather:'snowy', hours:18.75, drill:'snow' });
  clock.tick(10);
  assert.equal(clock.sample().day, 2);
  clock.save();
  assert.equal(createCampusClock({ storage }).sample().hours, .05);
  clock.endDrill();
  assert.equal(clock.sample().hours, .05);
  assert.equal(clock.sample().weather, dailyForecast(32, 2).weather);
});

test('waiting on the hill uses the next predetermined clear night and never rerolls it', () => {
  const seed = 32, storage = storageFor(seed, 1430);
  const clock = createCampusClock({ storage });
  assert.equal(clock.waitForStars(), true);
  const view = clock.sample();
  assert.ok(view.day > 1);
  assert.equal(view.hours, 21.5);
  assert.ok(['clear', 'sunny'].includes(dailyForecast(seed, view.day).weather));
  assert.deepEqual(createCampusClock({ storage }).sample(), view);
});

test('season changes at the start of day thirteen without changing the time step', () => {
  const storage = storageFor(90, 1440 * 12 - .5);
  const clock = createCampusClock({ storage });
  assert.equal(clock.sample().season, 'autumn');
  clock.tick(1);
  assert.equal(clock.sample().day, 13);
  assert.equal(clock.sample().season, 'winter');
  assert.equal(clock.sample().hours, 0);
});

test('an older open tab cannot rewind the saved calendar', () => {
  const storage = storageFor(50, 786);
  const older = createCampusClock({ storage });
  const newer = createCampusClock({ storage });
  newer.tick(60);
  newer.save();
  older.tick(2);
  older.save();
  assert.equal(createCampusClock({ storage }).sample().hours, 816 / 60);
});
