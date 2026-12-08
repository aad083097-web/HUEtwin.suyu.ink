import assert from 'node:assert/strict';
import test from 'node:test';
import { PLACES } from '../js/echo/world.mjs';
import {
  VOLUME, TITLES, PHOTO_CHALLENGES, emptyCodex, normalizeCodex,
  codexStats, codexTitle, shotList,
} from '../js/echo/codex.mjs';

const shot = (patch = {}) => ({ name: '图书馆', at: 1, season: 'autumn', weather: 'sunny', hours: 12, ...patch });
const withShots = shots => ({ ...emptyCodex(), shots });

test('副本的六格底片都对应真实地标，拍齐才会点亮', () => {
  const ids = new Set(PLACES.map(place => place.id));
  assert.equal(VOLUME.frames.length, 6);
  for (const frame of VOLUME.frames) assert.ok(ids.has(frame.id), frame.id);
  assert.equal(new Set(VOLUME.frames.map(frame => frame.id)).size, 6);
  const partial = withShots(Object.fromEntries(VOLUME.frames.slice(0, 5).map(frame => [frame.id, shot()])));
  assert.equal(codexStats(partial, PLACES).landmarks, 5);
  assert.ok(codexStats(partial, PLACES).landmarks < VOLUME.frames.length);
});

test('统计按地方、季节、夜间分别累计', () => {
  const data = withShots({
    library: shot({ season: 'autumn' }),
    lake: shot({ name: '精工湖', season: 'winter', hours: 20 }),
  });
  const stats = codexStats(data, PLACES);
  assert.equal(stats.shots, 2);
  assert.equal(stats.seasons.length, 2);
  assert.equal(stats.night, true);
  assert.equal(shotList(data).length, 2);
});

test('拍摄挑战按天气、时间、同景四季判定', () => {
  const challenge = id => PHOTO_CHALLENGES.find(item => item.id === id);
  const ctx = data => ({ data, stats: codexStats(data, PLACES) });

  assert.equal(challenge('night-library').test(ctx(withShots({ library: shot({ hours: 21 }) }))), true);
  assert.equal(challenge('night-library').test(ctx(withShots({ library: shot({ hours: 9 }) }))), false);
  assert.equal(challenge('rain-lake').test(ctx(withShots({ lake: shot({ name: '精工湖', weather: 'rainy' }) }))), true);
  assert.equal(challenge('rain-lake').test(ctx(withShots({ lake: shot({ name: '精工湖', weather: 'sunny' }) }))), false);
  assert.equal(challenge('snow-gate').test(ctx(withShots({ gate: shot({ name: '南门', weather: 'snowy' }) }))), true);
  assert.equal(challenge('snow-gate').test(ctx(withShots({ gate: shot({ name: '南门', weather: 'rainy' }) }))), false);

  const seasons = ['spring', 'summer', 'autumn', 'winter'];
  const fourSeasons = withShots({ library: shot({ season: 'winter', seasons: ['spring', 'summer', 'autumn', 'winter'] }) });
  assert.equal(challenge('one-building-four-seasons').test(ctx(fourSeasons)), true);
  const twoSeasons = withShots({ library: shot({ season: 'winter', seasons: ['spring', 'winter'] }) });
  assert.equal(challenge('one-building-four-seasons').test(ctx(twoSeasons)), false);
  const spread = withShots(Object.fromEntries(seasons.map((season, index) => ['library-' + index, shot({ season })])));
  assert.equal(challenge('one-building-four-seasons').test(ctx(spread)), false, '不同地方各拍一季不算同一处');
});

test('称号按进度点亮，首页显示最新点亮的称号', () => {
  const first = TITLES.find(title => title.id === 'first-shot');
  assert.deepEqual(first.goal({ shots: 0 }), [0, 1]);
  assert.deepEqual(first.goal({ shots: 3 }), [3, 1]);
  assert.equal(codexTitle(emptyCodex()), '还没拿到称号');
  assert.equal(codexTitle({ ...emptyCodex(), titles: { 'first-shot': 1, recorder: 2 } }), '校园记录者');
});

test('存档会把脏数据收敛成空图鉴', () => {
  assert.deepEqual(normalizeCodex(null), emptyCodex());
  assert.deepEqual(normalizeCodex({ shots: [] }).shots, {});
  const restored = normalizeCodex({ shots: { library: shot() }, volume: 12, titles: { 'first-shot': 3 } });
  assert.equal(Object.keys(restored.shots).length, 1);
  assert.equal(restored.volume, 12);
  assert.equal(restored.titles['first-shot'], 3);
});
