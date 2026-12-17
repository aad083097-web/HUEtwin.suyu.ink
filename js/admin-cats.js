// 猫狗档案（admin-cats.html 的控制层）
// 干三件事：改名字、划活动范围、传真实照片。数据和游戏图鉴共用同一份内容库。
import { CAMPUS_CATS, CAT_COATS } from './echo/campus-cats.mjs';
import { COAT_COLORS } from './echo/codex.mjs';
import { compressPhoto, photoSizeLabel } from './echo/image-compress.js';

const TOKEN_KEY = 'echo-story-token';
const API = new URL('./echo-api/content/admin', location.href).href;
const IMAGE_BASE = new URL('./echo-api/content/images/', location.href).href;

const $ = selector => document.querySelector(selector);
const on = (node, type, handler) => node?.addEventListener(type, handler);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const coatColor = index => COAT_COLORS[CAT_COATS[index]] || '#b9b3a8';
const coatName = index => CAT_COATS[index] || '';

const state = {
  token: localStorage.getItem(TOKEN_KEY) || '',
  cats: [],
  dogs: [],
  areas: [],
  editing: null,
  busy: false,
};

let toastTimer = 0;
function toast(text) {
  const box = $('#toast');
  box.textContent = text;
  box.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('on'), 2600);
}
const setStatus = text => { $('#status').textContent = text; };
const setEditTip = (text, isError = false) => {
  const tip = $('#editTip');
  tip.textContent = text;
  tip.classList.toggle('err', Boolean(isError));
};

// 片区中心：拿库存猫窝的平均值当参考点，「按片区取中心」就填这个
function areaCenters() {
  const map = new Map();
  for (const cat of CAMPUS_CATS) {
    const hit = map.get(cat.area) ?? { area: cat.area, x: 0, z: 0, count: 0 };
    hit.x += cat.x;
    hit.z += cat.z;
    hit.count += 1;
    map.set(cat.area, hit);
  }
  return [...map.values()].map(item => ({
    area: item.area,
    x: Math.round((item.x / item.count) * 10) / 10,
    z: Math.round((item.z / item.count) * 10) / 10,
  }));
}

async function call(path = '', method = 'GET', body) {
  const headers = { 'x-admin-token': state.token };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(API + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (response.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    state.token = '';
    $('#gate').hidden = false;
    throw new Error('口令不对或已失效');
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `请求失败（${response.status}）`);
  return payload;
}

function fillAreaPicker() {
  state.areas = areaCenters();
  const select = $('#areaPicker');
  const previous = select.value;
  select.replaceChildren(new Option('全部', ''), ...state.areas.map(item => new Option(item.area, item.area)));
  if (state.areas.some(item => item.area === previous)) select.value = previous;
  $('#areaList').replaceChildren(...state.areas.map(item => {
    const option = document.createElement('option');
    option.value = item.area;
    return option;
  }));
}

async function load() {
  setStatus('正在读取档案…');
  const data = await call('/cats');
  state.cats = data.cats ?? [];
  state.dogs = data.dogs ?? [];
  fillAreaPicker();
  render();
  setStatus(`已载入 ${state.cats.length} 只猫、${state.dogs.length} 只狗`);
}

function render() {
  const query = $('#search').value.trim().toLowerCase();
  const filter = $('#filter').value;
  const area = $('#areaPicker').value;
  const all = [...state.cats, ...state.dogs];
  const shown = all.filter(item => {
    if (filter === 'photo' && !item.image) return false;
    if (filter === 'nophoto' && item.image) return false;
    if (filter === 'cat' && item.kind !== 'cat') return false;
    if (filter === 'dog' && item.kind !== 'dog') return false;
    if (area && item.area !== area) return false;
    if (query && !`${item.name}${item.stockName}${item.area}`.toLowerCase().includes(query)) return false;
    return true;
  });

  const host = $('#groups');
  host.replaceChildren();
  $('#empty').hidden = shown.length > 0;
  $('#total').textContent = shown.length === all.length
    ? `共 ${all.length} 只`
    : `${shown.length} / ${all.length} 只`;
  const photos = all.filter(item => item.image).length;
  $('#hint').textContent = `已配真实照片 ${photos} / ${all.length} · 保存后游戏里下次打开图鉴就生效`;

  const groups = new Map();
  for (const item of shown) {
    const key = item.area || '校园';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  for (const [key, items] of groups) {
    const section = el('section', 'group');
    section.append(el('h3', undefined, `${key} · ${items.length} 只 · 有照片 ${items.filter(item => item.image).length}`));
    const grid = el('div', 'grid');
    for (const item of items) grid.append(cardOf(item));
    section.append(grid);
    host.append(section);
  }
}

function cardOf(item) {
  const card = el('button', 'card');
  card.dataset.id = item.id;
  const thumb = el('div', 'thumb');
  if (item.image) {
    const img = el('img');
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = item.name;
    img.src = IMAGE_BASE + item.image;
    thumb.append(img);
  } else {
    const coat = el('div', 'coat');
    coat.style.background = coatColor(item.coat);
    thumb.append(coat);
  }
  thumb.append(el('span', `badge${item.image ? ' photo' : ''}`, item.image ? '有照片' : '待补照片'));
  const body = el('div', 'body');
  body.append(
    el('div', 'name', item.name),
    el('div', 'meta', `${item.kind === 'dog' ? '狗' : coatName(item.coat)} · ${Math.round(item.radius)} 米`),
  );
  card.append(thumb, body);
  on(card, 'click', () => openEditor(item));
  return card;
}

function paintPhoto(item) {
  const box = $('#photoBox');
  box.replaceChildren();
  if (item.image) {
    const img = el('img');
    img.alt = item.name;
    img.src = IMAGE_BASE + item.image;
    box.append(img);
    return;
  }
  const wrap = el('div');
  wrap.style.cssText = 'display:grid;gap:10px;place-items:center;padding:12px;text-align:center';
  const coat = el('div', 'coat');
  coat.style.background = coatColor(item.coat);
  wrap.append(coat, el('span', 'none', '还没有真实照片'));
  box.append(wrap);
}

function openEditor(item) {
  state.editing = item;
  $('#modal').hidden = false;
  $('#editTitle').textContent = item.name;
  $('#editId').textContent = item.id + (item.placed ? ' · 已单独标过活动范围' : ' · 还在用库存的窝');
  $('#fName').value = item.name;
  $('#fIntro').value = item.intro || '';
  $('#fArea').value = item.area || '';
  $('#fRadius').value = Math.round(item.radius);
  $('#fX').value = item.x;
  $('#fZ').value = item.z;
  setEditTip(item.stockName && item.stockName !== item.name ? `库存原名：${item.stockName}` : '');
  paintPhoto(item);
}

function closeEditor() {
  $('#modal').hidden = true;
  state.editing = null;
}

function absorb(row) {
  const slot = row.kind === 'dog' ? state.dogs : state.cats;
  const at = slot.findIndex(entry => entry.id === row.id);
  if (at >= 0) slot[at] = row;
  else slot.push(row);
  if (state.editing && state.editing.id === row.id) state.editing = row;
  render();
  $('#editTitle').textContent = row.name;
  return row;
}

async function save() {
  const item = state.editing;
  if (!item || state.busy) return;
  const body = {
    name: $('#fName').value.trim(),
    intro: $('#fIntro').value.trim(),
    area: $('#fArea').value.trim(),
    radius: Number($('#fRadius').value),
    x: Number($('#fX').value),
    z: Number($('#fZ').value),
  };
  if (!body.name) return setEditTip('名字不能空着', true);
  if (!Number.isFinite(body.x) || !Number.isFinite(body.z)) return setEditTip('中心坐标要填数字', true);
  if (body.x < -900 || body.x > 900 || body.z < -700 || body.z > 700) return setEditTip('坐标要落在校园底图范围内', true);
  if (!Number.isFinite(body.radius) || body.radius < 4 || body.radius > 80) return setEditTip('活动半径要在 4 到 80 米之间', true);

  state.busy = true;
  $('#saveBtn').disabled = true;
  setEditTip('保存中…');
  try {
    const row = await call('/cats/' + encodeURIComponent(item.id), 'PATCH', body);
    absorb(row);
    $('#editId').textContent = row.id + ' · 已保存';
    setEditTip('已保存，游戏里下次打开图鉴就是这个');
    toast('已保存 · ' + row.name);
  } catch (error) {
    setEditTip(error.message, true);
  } finally {
    state.busy = false;
    $('#saveBtn').disabled = false;
  }
}

async function uploadPhoto(file) {
  const item = state.editing;
  if (!item || !file) return;
  if (!/^image\//.test(file.type)) return setEditTip('请选图片文件', true);
  try {
    setEditTip('正在压缩成 1080P…');
    const blob = await compressPhoto(file);
    setEditTip('正在上传 ' + photoSizeLabel(blob.size) + '…');
    const response = await fetch(API + '/image', {
      method: 'POST',
      headers: { 'x-admin-token': state.token, 'content-type': 'image/jpeg' },
      body: blob,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error || `上传失败（${response.status}）`);
    const row = await call('/cats/' + encodeURIComponent(item.id), 'PATCH', { image: payload.id });
    absorb(row);
    paintPhoto(row);
    setEditTip('照片已更新，' + photoSizeLabel(blob.size));
    toast('照片已更新 · ' + row.name);
  } catch (error) {
    setEditTip(error.message, true);
  }
}

async function clearPhoto() {
  const item = state.editing;
  if (!item || !item.image) return setEditTip('本来就没有照片');
  try {
    const row = await call('/cats/' + encodeURIComponent(item.id), 'PATCH', { image: '' });
    absorb(row);
    paintPhoto(row);
    setEditTip('照片已删掉');
  } catch (error) {
    setEditTip(error.message, true);
  }
}

function wire() {
  on($('#refreshBtn'), 'click', async () => {
    try { await load(); toast('已刷新'); }
    catch (error) { toast(error.message); setStatus(error.message); }
  });
  on($('#search'), 'input', render);
  on($('#filter'), 'change', render);
  on($('#areaPicker'), 'change', render);

  on($('#closeBtn'), 'click', closeEditor);
  on($('#modal'), 'click', event => { if (event.target === $('#modal')) closeEditor(); });
  on(window, 'keydown', event => {
    if (event.key === 'Escape' && !$('#modal').hidden) closeEditor();
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !$('#modal').hidden) save();
  });

  on($('#saveBtn'), 'click', save);
  on($('#centerBtn'), 'click', () => {
    const name = $('#fArea').value.trim();
    const center = state.areas.find(item => item.area === name);
    if (!center) return setEditTip('先填一个已有的片区名，或者直接手填坐标', true);
    $('#fX').value = center.x;
    $('#fZ').value = center.z;
    setEditTip(`已填 ${name} 的中心（${center.x}, ${center.z}）`);
  });
  on($('#pickPhoto'), 'click', () => $('#photoInput').click());
  on($('#photoInput'), 'change', () => {
    const file = $('#photoInput').files?.[0];
    $('#photoInput').value = '';
    if (file) uploadPhoto(file);
  });
  on($('#clearPhoto'), 'click', clearPhoto);

  on($('#enterBtn'), 'click', async () => {
    const value = $('#tokenInput').value.trim();
    if (value.length < 4) { toast('口令看起来太短'); return; }
    state.token = value;
    localStorage.setItem(TOKEN_KEY, value);
    $('#gate').hidden = true;
    try { await load(); }
    catch (error) { toast(error.message); setStatus(error.message); }
  });
  on($('#tokenInput'), 'keydown', event => { if (event.key === 'Enter') $('#enterBtn').click(); });
}

wire();
// 支持 ?t=口令 直接进
const urlToken = new URLSearchParams(location.search).get('t');
if (urlToken && urlToken.trim().length >= 4) {
  state.token = urlToken.trim();
  localStorage.setItem(TOKEN_KEY, state.token);
}
if (state.token) {
  load().catch(error => {
    setStatus(error.message);
    toast(error.message);
  });
} else {
  $('#gate').hidden = false;
}
