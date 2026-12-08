// 图鉴存档：规则来自 codex.mjs，照片走 photo.js 的 IndexedDB，收集状态存本机 localStorage。
import { writePhoto, readPhoto, removePhoto } from './photo.js';
import { compressPhoto } from './image-compress.js';
import {
  VOLUME, TITLES, PHOTO_CHALLENGES,
  readCodex, writeCodex, codexStats, shotPhotoKey, realPhotoKey,
} from './codex.mjs';

export function createCodex({ places = () => [], notify = () => {}, onChange = () => {} } = {}) {
  let data = readCodex();
  let placeList = [];
  const save = () => { writeCodex(data); onChange(data); };
  const stats = () => codexStats(data, placeList);

  // 把「达成但还没发」的挑战、称号和副本补齐，顺带播报。
  function refresh(silent = false) {
    placeList = places() || [];
    const current = stats();
    const gained = [];
    for (const challenge of PHOTO_CHALLENGES) {
      if (data.challenges[challenge.id]) continue;
      if (!challenge.test({ data, stats: current })) continue;
      data.challenges[challenge.id] = Date.now();
      gained.push('挑战 · ' + challenge.name);
    }
    for (const title of TITLES) {
      if (data.titles[title.id]) continue;
      const [have, need] = title.goal(current);
      if (!need || have < need) continue;
      data.titles[title.id] = Date.now();
      gained.push('称号 · ' + title.name);
    }
    const frames = VOLUME.frames.filter(frame => data.shots[frame.id]).length;
    if (!data.volume && frames >= VOLUME.frames.length) {
      data.volume = Date.now();
      gained.push('副本点亮 · ' + VOLUME.name);
    }
    if (gained.length) save();
    if (!silent) for (const text of gained) notify(text);
    return gained;
  }

  // 老存档可能在规则更新后还差一次补发，这里静默补一遍。
  refresh(true);

  return {
    get data() { return data; },
    get places() { return placeList; },
    stats: () => { placeList = places() || []; return stats(); },
    reload() { data = readCodex(); refresh(true); },
    recordShot(place, meta = {}, preview) {
      const id = place.id || place.name;
      const existing = data.shots[id];
      data.shots[id] = {
        name: place.name,
        at: Date.now(),
        first: existing?.first || Date.now(),
        season: meta.season || '',
        seasons: [...new Set([...(existing?.seasons || []), meta.season].filter(Boolean))],
        weather: meta.weather || '',
        hours: Number.isFinite(meta.hours) ? meta.hours : undefined,
        day: meta.day,
        count: (existing?.count || 0) + 1,
      };
      save();
      // 快照统一 1080P、100 KB 以内；已经是合格 Blob 的直接落库，别重复编码。
      if (preview) {
        const save = value => writePhoto(shotPhotoKey(id), value).catch(() => {});
        if (preview instanceof Blob && preview.size <= 100 * 1024) save(preview);
        else compressPhoto(preview).then(save).catch(() => {});
      }
      if (!existing) notify('图鉴收录 · ' + place.name);
      refresh();
      return !existing;
    },
    recordAnimal(coat) {
      if (!coat || data.animals[coat]) return false;
      data.animals[coat] = Date.now();
      save();
      notify('图鉴收录 · ' + coat);
      refresh();
      return true;
    },
    async recordReal(key, blob) {
      if (!key || !blob) return false;
      let stored;
      try { stored = await compressPhoto(blob); }
      catch { return false; }
      try { await writePhoto(realPhotoKey(key), stored); }
      catch { return false; }
      data.real[key] = Date.now();
      save();
      notify('现实对照已存进图鉴 · ' + Math.max(1, Math.round(stored.size / 1024)) + ' KB');
      refresh();
      return stored;
    },
    async clearReal(key) {
      try { await removePhoto(realPhotoKey(key)); } catch { /* 可能本来就没有 */ }
      delete data.real[key];
      save();
      refresh(true);
    },
    recordChallenge(id) {
      if (!id || data.challenges[id]) return false;
      data.challenges[id] = Date.now();
      save();
      refresh();
      return true;
    },
    readShot: id => readPhoto(shotPhotoKey(id)),
    readReal: key => readPhoto(realPhotoKey(key)),
  };
}
