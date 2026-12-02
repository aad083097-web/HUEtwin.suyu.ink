// 校园回声 · 私人明信片墙（第一阶段：只在本机）
// 图片存 IndexedDB，元信息存 localStorage。不上传、不对其他访客可见。

import { previewDbName, localStore } from '../preview-storage.js';
const META_KEY = 'campus-echo-postcards-v1';
const DB_NAME = 'campus-echo-postcards';
const STORE = 'cards';
const MAX_CARDS = 24;
const CARD_W = 720, CARD_H = 900;
const PAPER = '#fff9ef';

const open = () => new Promise((resolve, reject) => {
  const request = indexedDB.open(previewDbName(DB_NAME), 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE);
  request.onerror = () => reject(request.error);
  request.onsuccess = () => resolve(request.result);
});

async function writeBlob(id, blob) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function readBlob(id) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(id);
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function dropBlob(id) {
  const db = await open();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); resolve(); };
  });
}

// 同机位：横向 2 米、朝向 15 度以内算同一个机位，用来做「这一年」的时间序列。
export function poseKey(pose = {}) {
  const x = Math.round((pose.x || 0) / 2) * 2;
  const z = Math.round((pose.z || 0) / 2) * 2;
  const bearing = Math.round((pose.bearing || 0) / 15) * 15 % 360;
  return `${x}:${z}:${bearing}`;
}

const load = () => {
  try {
    const value = JSON.parse(localStore.getItem(META_KEY) || '[]');
    return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string') : [];
  } catch { return []; }
};

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

function paint(img, record) {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W; canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, CARD_W, CARD_H);

  const inset = 28, bottom = 112;
  const box = { x: inset, y: inset, w: CARD_W - inset * 2, h: CARD_H - inset - bottom };
  const scale = Math.max(box.w / img.width, box.h / img.height);
  const dw = img.width * scale, dh = img.height * scale;
  ctx.save();
  ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip();
  ctx.drawImage(img, box.x + (box.w - dw) / 2, box.y + (box.h - dh) / 2, dw, dh);
  ctx.restore();

  ctx.strokeStyle = 'rgba(40,55,76,.16)'; ctx.lineWidth = 2;
  ctx.strokeRect(box.x + 1, box.y + 1, box.w - 2, box.h - 2);

  const base = CARD_H - 44;
  ctx.fillStyle = '#a74352';
  ctx.font = '700 26px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText('校园回声', inset, base);

  ctx.fillStyle = '#53647c';
  ctx.font = '400 22px "PingFang SC","Microsoft YaHei",sans-serif';
  const stamp = [record.season, record.weather, record.clock].filter(Boolean).join(' · ');
  ctx.textAlign = 'right';
  ctx.fillText(stamp, CARD_W - inset, base);
  ctx.textAlign = 'left';

  if (record.text) {
    ctx.fillStyle = '#28374c';
    ctx.font = '500 26px "PingFang SC","Microsoft YaHei",sans-serif';
    let label = record.text;
    while (label.length > 1 && ctx.measureText(label).width > CARD_W - inset * 2) label = label.slice(0, -1);
    ctx.fillText(label, inset, base - 44);
  }
  return canvas;
}

export function createPostcards() {
  let records = load();
  const urls = new Map();

  function persist() {
    try { localStore.setItem(META_KEY, JSON.stringify(records)); } catch { /* 空间不足时只保留内存 */ }
  }

  function url(id) {
    if (urls.has(id)) return urls.get(id);
    return null;
  }

  async function ensureUrl(id) {
    if (urls.has(id)) return urls.get(id);
    const blob = await readBlob(id).catch(() => null);
    if (!blob) return null;
    const next = URL.createObjectURL(blob);
    urls.set(id, next);
    return next;
  }

  async function add(shot, { text = '', place, season, weather, clock, day, pose } = {}) {
    if (!shot?.data) throw Error('这张照片暂时读不到');
    if (records.length >= MAX_CARDS) throw Error('明信片最多留 ' + MAX_CARDS + ' 张，先撤回一张再放');
    const id = crypto.randomUUID?.() ?? (Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
    const record = {
      id, place, text: String(text).slice(0, 24), season, weather, clock, day,
      poseKey: poseKey(pose), at: Date.now(),
    };
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(Error('这张照片解码失败'));
      image.src = shot.data;
    });
    const canvas = paint(image, record);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .82));
    if (!blob) throw Error('明信片生成失败，请再试一次');
    await writeBlob(id, blob);
    records = [...records, record];
    persist();
    await ensureUrl(id);
    return record;
  }

  function list(place) {
    const items = place ? records.filter(item => item.place === place) : records.slice();
    return items.sort((a, b) => a.at - b.at);
  }

  // 同一面墙、同一个机位的所有明信片，按时间排成一条序列。
  function series(place) {
    const map = new Map();
    for (const item of list(place)) {
      const key = item.poseKey || '0:0:0';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    }
    return [...map.entries()]
      .map(([key, items]) => ({ key, items }))
      .filter(group => group.items.length > 1)
      .sort((a, b) => b.items.length - a.items.length);
  }

  async function remove(id) {
    records = records.filter(item => item.id !== id);
    persist();
    const live = urls.get(id);
    if (live) { URL.revokeObjectURL(live); urls.delete(id); }
    await dropBlob(id);
  }

  async function warm(place) {
    for (const item of list(place)) await ensureUrl(item.id).catch(() => null);
    return list(place).map(item => ({ ...item, url: url(item.id) })).filter(item => item.url);
  }

  return { add, list, series, remove, url, ensureUrl, warm, get count() { return records.length; } };
}
