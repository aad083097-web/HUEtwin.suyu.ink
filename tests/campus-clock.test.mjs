import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECONDS_PER_GAME_MINUTE, WORLD_EPOCH, createCampusClock, dailyForecast } from '../js/campus-clock.mjs';
import { createEnvironmentControls } from '../js/environment-controls.mjs';

const atMinute = minute => WORLD_EPOCH + minute * 500;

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


test('summer rain and winter snow both arrive in frequent 3–24 hour windows',()=>{
  const events={summer:[],winter:[]};
  for(let day=1;day<=400;day++) {
    const forecast=dailyForecast(0x48454245,day);
    const expected={summer:'rainy',winter:'snowy'}[forecast.season];
    if(!expected||!forecast.precipitation) continue;
    assert.equal(forecast.precipitation,expected);
    assert.ok(forecast.duration>=180&&forecast.duration<=1440);
    assert.ok(forecast.startsAt>=0&&forecast.startsAt+forecast.duration<=1440);
    events[forecast.season].push(forecast.duration);

    const start=(day-1)*1440+forecast.startsAt;
    const clock=createCampusClock({now:()=>atMinute(start+forecast.duration/2)});
    assert.equal(clock.sample().weather,expected);
    if(forecast.startsAt+forecast.duration<1440) {
      assert.equal(createCampusClock({now:()=>atMinute(start+forecast.duration)}).sample().weather,forecast.weather);
    }
  }
  for(const durations of Object.values(events)) {
    assert.ok(durations.length>=35);
    assert.ok(new Set(durations).size>20);
  }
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
