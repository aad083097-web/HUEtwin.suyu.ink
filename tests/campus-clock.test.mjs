import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECONDS_PER_GAME_MINUTE, WORLD_EPOCH, createCampusClock, createStoryClock, dailyForecast } from '../js/campus-clock.mjs';
import { createEnvironmentControls } from '../js/environment-controls.mjs';

const atMinute = minute => WORLD_EPOCH + minute * 500;

test('story time keeps the campus rate and resumes automatic weather after the opening cue', () => {
  let now = atMinute(720);
  const campus = createCampusClock({now:()=>now});
  const story = createStoryClock({now:()=>now});
  const cue = {date:'2027 年 9 月 1 日',hours:23.5,season:'autumn',weather:'foggy',startedAt:now};
  assert.equal(story(cue).weather,'foggy');
  now += 1000;
  assert.equal(story(cue).hours,1412/60);
  assert.equal(campus.sample().hours,722/60);
  now += 30000;
  assert.equal(story(cue).date,'2027 年 9 月 2 日');
  assert.equal(story(cue).hours,32/60);
  assert.notEqual(story(cue).weather,'foggy');
  assert.equal(story({...cue,hours:7.25,fixed:true}).hours,7.25);
});

test('a local pause freezes ordinary and story time and resumes from the same moment', () => {
  let now = atMinute(720);
  const local = createCampusClock({now:()=>now});
  const publicClock = createCampusClock({now:()=>now});
  const story = createStoryClock({now:()=>now,elapsedSince:local.elapsedSince});
  const cue = {date:'2027 年 9 月',season:'autumn',hours:6.5,weather:'foggy',startedAt:now};
  now += 1000;
  local.setPaused(true);
  const frozen = local.sample(), scene = story(cue);
  now += 40000;
  assert.deepEqual(local.sample(),frozen);
  assert.deepEqual(story(cue),scene);
  assert.ok(publicClock.sample().hours>frozen.hours);
  local.setPaused(false);
  assert.deepEqual(local.sample(),frozen);
  assert.deepEqual(story(cue),scene);
  now += 1000;
  assert.equal(local.sample().hours,724/60);
  assert.equal(story(cue).hours,394/60);
});

test('public time advances two game minutes per real second without any game ticks', () => {
  let now = atMinute(720);
  const clock = createCampusClock({ now: () => now });
  assert.equal(SECONDS_PER_GAME_MINUTE, .5);
  assert.equal(clock.sample().hours, 12);
  now += 1000;
  assert.equal(clock.sample().hours, 722 / 60);
  assert.deepEqual(createCampusClock({ now: () => now }).sample(), clock.sample());
});

test('server synchronization gives clients with skewed clocks the same calendar', () => {
  let now = atMinute(1439);
  const a = createCampusClock({ now: () => now + 300_000 });
  const b = createCampusClock({ now: () => now - 500_000 });
  a.synchronize(now - 40, 80);
  b.synchronize(now - 10, 20);
  assert.deepEqual(a.sample(), b.sample());
  now += 500;
  assert.equal(a.sample().day, 2);
  assert.equal(a.sample().hours, 0);
  assert.deepEqual(a.sample(), b.sample());
});

test('day eleven starts a new season while the clock stays shared', () => {
  let now = atMinute(14400) - 500;
  const clock = createCampusClock({ now: () => now });
  assert.equal(clock.sample().season, 'autumn');
  now += 500;
  assert.equal(clock.sample().day, 11);
  assert.equal(clock.sample().season, 'winter');
  assert.equal(clock.sample().hours, 0);
});

test('drills and stargazing leave the shared calendar untouched', () => {
  let now = atMinute(1438);
  const world = createCampusClock({ now: () => now });
  const privateView = createCampusClock({ now: () => now });
  privateView.startDrill('snow');
  now += 2000;
  privateView.tick(2);
  assert.equal(privateView.sample().drill, 'snow');
  assert.equal(privateView.sample().hours, 18.75 + 1/60);
  privateView.endDrill();
  assert.deepEqual(privateView.sample(), world.sample());
  assert.equal(privateView.waitForStars(), true);
  assert.equal(privateView.sample().hours, 21.5);
  assert.equal(world.sample().hours, 2/60);
  privateView.resumeWorld();
  assert.deepEqual(privateView.sample(), world.sample());
});

test('manual time stays local, and restore tracks the advancing public time', () => {
  let now = atMinute(9*60);
  const clock = createCampusClock({ now: () => now });
  const manual = createEnvironmentControls();
  manual.season = 'spring';
  manual.weather = 'snowy';
  manual.setTime(18, 9);
  assert.equal(manual.update(clock.sample(), 9).hours, 18);
  assert.equal(manual.update(clock.sample(), 0).weather, 'snowy');
  assert.equal(clock.sample().hours, 9);
  assert.deepEqual(createEnvironmentControls().update(clock.sample(), 0), clock.sample());
  manual.restore(18, 9);
  now += 7000;
  assert.equal(manual.update(clock.sample(), 7).hours.toFixed(8), clock.sample().hours.toFixed(8));
});


test('each season has three precipitation days, and only summer keeps one all-day event', () => {
  const seed = 0x48454245;
  const durations = new Set();
  const starts = new Set();
  for (let first = 1; first <= 400; first += 10) {
    const forecasts = Array.from({length: 10}, (_, index) => dailyForecast(seed, first + index));
    const rainyDays = forecasts.filter(forecast => forecast.precipitation);
    const full = forecasts.filter(forecast => forecast.duration === 1440);
    const short = forecasts.filter(forecast => forecast.duration > 0 && forecast.duration < 1440);
    assert.equal(rainyDays.length, 3);
    const season = forecasts[0].season;
    if (season === 'summer') {
      assert.equal(full.length, 1);
      assert.equal(short.length, 2);
      assert.equal(full[0].startsAt, 0);
    } else {
      assert.equal(full.length, 0);
      assert.equal(short.length, 3);
    }
    for (const forecast of short) {
      assert.ok(forecast.duration >= 90 && forecast.duration <= 180);
      assert.ok(forecast.startsAt >= 0 && forecast.startsAt + forecast.duration <= 1440);
      durations.add(forecast.duration);
      starts.add(forecast.startsAt);
    }
    for (const [index, forecast] of forecasts.entries()) {
      if (!forecast.precipitation) continue;
      const expected = forecast.season === 'winter' ? 'snowy' : 'rainy';
      const midnight = (first + index - 1) * 1440;
      const start = midnight + forecast.startsAt;
      const end = start + forecast.duration;
      const weatherAt = minute => createCampusClock({now: () => atMinute(minute)}).sample().weather;
      assert.equal(weatherAt(start), expected);
      assert.equal(weatherAt(end - 1), expected);
      if (end < midnight + 1440) {
        assert.equal(weatherAt(end), forecast.afterRainFog ? 'foggy' : 'overcast');
      }
    }
  }
  assert.ok(durations.size > 20);
  assert.ok(starts.size > 20);
});

test('one randomly placed morning mist day per four days matches the shared clock', () => {
  const seed = 0x48454245;
  const offsets = new Set();
  for (let first = 1; first <= 400; first += 4) {
    const fog = Array.from({length: 4}, (_, index) => dailyForecast(seed, first + index).morningFog);
    assert.equal(fog.filter(Boolean).length, 1);
    offsets.add(fog.indexOf(true));
    for (const [index, expected] of fog.entries()) {
      const morning = (first + index - 1) * 1440 + 390;
      assert.equal(createCampusClock({now: () => atMinute(morning)}).sample().morningFog, expected);
    }
  }
  assert.ok(offsets.size >= 3);
});

test('roughly two thirds of rain events leave fog, including across midnight', () => {
  const seed = 0x48454245;
  const weatherAt = minute => createCampusClock({now: () => atMinute(minute)}).sample().weather;
  let rains = 0, fogs = 0, fogsAcrossMidnight = 0;
  for (let day = 1; day <= 400; day++) {
    const forecast = dailyForecast(seed, day);
    if (forecast.precipitation !== 'rainy') {
      assert.ok(!forecast.afterRainFog);
      continue;
    }
    rains++;
    if (!forecast.afterRainFog) continue;
    fogs++;
    assert.ok(forecast.afterRainFog >= 45 && forecast.afterRainFog <= 90);
    const end = (day - 1) * 1440 + forecast.startsAt + forecast.duration;
    const midnight = day * 1440;
    if (end + forecast.afterRainFog <= midnight) {
      assert.equal(weatherAt(end + forecast.afterRainFog - 1), 'foggy');
      if (end + forecast.afterRainFog < midnight) {
        assert.notEqual(weatherAt(end + forecast.afterRainFog), 'foggy');
      }
    } else {
      const next = dailyForecast(seed, day + 1);
      if (!next.precipitation || next.startsAt > 0) {
        assert.equal(weatherAt(midnight), 'foggy');
        fogsAcrossMidnight++;
      } else {
        assert.equal(weatherAt(midnight), next.precipitation);
      }
    }
  }
  assert.ok(fogs / rains > .55 && fogs / rains < .78);
  assert.ok(fogsAcrossMidnight > 0);
});

test('rain and snow have independent overcast windows within one hour on either side', () => {
  const seed = 0x48454245;
  const durations = new Set();
  const weatherAt = minute => createCampusClock({now: () => atMinute(minute)}).sample().weather;
  let checkedBeforeMidnight = false;
  for (let day = 2; day <= 400; day++) {
    const forecast = dailyForecast(seed, day);
    if (!forecast.precipitation) continue;
    const midnight = (day - 1) * 1440;
    const start = midnight + forecast.startsAt;
    for (const duration of [forecast.cloudsBefore, forecast.cloudsAfter]) {
      assert.ok(duration >= 10 && duration <= 60);
      durations.add(duration);
    }
    assert.equal(weatherAt(start), forecast.precipitation);
    if (forecast.startsAt >= forecast.cloudsBefore) {
      assert.equal(weatherAt(start - 1), 'overcast');
    } else {
      const previous = dailyForecast(seed, day - 1);
      const previousEnd = previous.startsAt + previous.duration;
      if (previousEnd + Math.max(previous.afterRainFog, previous.cloudsAfter) < 1440 - forecast.cloudsBefore) {
        assert.equal(weatherAt(midnight - 1), 'overcast');
        checkedBeforeMidnight = true;
      }
    }
  }
  assert.ok(durations.size > 20);
  assert.ok(checkedBeforeMidnight);
});

test('allowance season follows shared time across scenario and personal time overrides',()=>{
  let now=atMinute(14399);
  const clock=createCampusClock({now:()=>now});
  assert.equal(clock.worldSeason(),0);
  clock.waitForStars();
  clock.startDrill('snow');
  assert.equal(clock.worldSeason(),0);
  now+=500;
  assert.equal(clock.worldSeason(),1);
});
