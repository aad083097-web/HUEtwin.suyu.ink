// 图鉴存档：规则来自 codex.mjs，照片走 photo.js 的 IndexedDB，收集状态存本机 localStorage。
import { writePhoto, readPhoto, removePhoto } from './photo.js';
import { compressPhoto } from './image-compress.js';
import {
  VOLUME, TITLES, IDIOM_ACHIEVEMENTS, ALL_TITLES, PHOTO_CHALLENGES, findTitle,
  readCodex, writeCodex, codexStats, shotPhotoKey, realPhotoKey, normalizeTitleColor,
} from './codex.mjs';

export function createCodex({ places = () => [], notify = () => {}, onUnlock = () => {}, onChange = () => {} } = {}) {
  let data = readCodex();
  let placeList = [];
  let lastSavedAt = 0;
  const save = () => { lastSavedAt = Date.now(); writeCodex(data); onChange(data); };
  const stats = () => codexStats(data, placeList);

  // 把「达成但还没发」的挑战、成语成就、称号和副本补齐，顺带播报。
  function refresh(silent = false) {
    placeList = places() || [];
    const current = stats();
    const gained = [];
    const unlockedItems = [];
    for (const challenge of PHOTO_CHALLENGES) {
      if (data.challenges[challenge.id]) continue;
      if (!challenge.test({ data, stats: current })) continue;
      data.challenges[challenge.id] = Date.now();
      gained.push('挑战 · ' + challenge.name);
    }
    for (const title of ALL_TITLES) {
      if (data.titles[title.id]) continue;
      const [have, need] = title.goal(current);
      if (!need || have < need) continue;
      data.titles[title.id] = Date.now();
      gained.push('称号 · ' + title.name);
      unlockedItems.push(title);
    }
    const frames = VOLUME.frames.filter(frame => data.shots[frame.id]).length;
    if (!data.volume && frames >= VOLUME.frames.length) {
      data.volume = Date.now();
      gained.push('副本点亮 · ' + VOLUME.name);
    }
    if (gained.length) save();
    if (!silent) {
      for (const item of unlockedItems) onUnlock(item);
      for (const text of gained) if (!text.startsWith('称号 · ')) notify(text);
    }
    return gained;
  }

  // 老存档可能在规则更新后还差一次补发，这里静默补一遍。
  refresh(true);

  return {
    get data() { return data; },
    get places() { return placeList; },
    stats: () => { placeList = places() || []; return stats(); },
    reload() { data = readCodex(); refresh(true); },
    track(delta = {}) {
      const m = data.metrics;
      let dirty = false;
      for (const key of ['playSeconds', 'walkMeters', 'bikeMeters', 'boatMeters', 'interactions', 'sitSeconds', 'chats', 'parties', 'boards', 'bikeSplash', 'fishCaught', 'nightWalks']) {
        const v = Number(delta[key]);
        if (Number.isFinite(v) && v > 0) { m[key] = (m[key] || 0) + v; dirty = true; }
      }
      if (typeof delta.spot === 'string' && delta.spot && !m.spots.includes(delta.spot)) {
        m.spots.push(delta.spot); dirty = true;
      }
      if (typeof delta.season === 'string' && delta.season && !m.seasonsSeen.includes(delta.season)) {
        m.seasonsSeen.push(delta.season); dirty = true;
      }
      if (!dirty) return;
      const gained = refresh(false);
      if (!gained.length && Date.now() - lastSavedAt > 10000) save();
    },
    equipTitle(id) {
      if (!id) {
        data.equippedTitle = null;
        save();
        return null;
      }
      // 允许佩戴已解锁的成语/摄影称号，或猫咪自定义称号（前缀 cat:）
      if (id.startsWith('cat:')) {
        data.equippedTitle = id;
        save();
        return id.slice(4);
      }
      if (!data.titles[id]) return null;
      const found = findTitle(id);
      if (!found) return null;
      data.equippedTitle = id;
      save();
      return found.name;
    },
    /** 称号颜色（空字符串＝默认白字），设置页改完立刻生效 */
    get titleColor() { return data.titleColor || ''; },
    setTitleColor(color) {
      const next = normalizeTitleColor(color);
      if (data.titleColor === next) return next;
      data.titleColor = next;
      save();
      return next;
    },
    equippedTitleName(fallback = null) {
      const id = data.equippedTitle;
      if (!id) return fallback || null;
      if (id.startsWith('cat:')) return id.slice(4) || fallback || null;
      const found = findTitle(id);
      return (found && data.titles[id]) ? found.name : (fallback || null);
    },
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
