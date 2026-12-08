// 地图投放工作台（admin-map.html 的控制层）
// 只做一件事：把「点地图 → 立刻长出实体 → 最后一并保存」这条路串起来。
import { createCampusMap3d, KINDS } from './campus-map-3d.js';

const TREE_NAMES = {
  broad: '阔叶树', bush: '灌木', cherry: '樱花', crabapple: '海棠', ginkgo: '银杏',
  golden: '金叶树', maple: '枫树', plane: '法桐', willow: '柳树',
};
const KIND_COLORS = {
  tree: '#237456', lamp: '#b96e09', prop: '#7a5c3e', cat: '#a33e66',
  dog: '#8b532f', bicycle: '#276ec5', scooter: '#624ec4',
};
const TOKEN_KEY = 'echo-story-token';
const API = new URL('./echo-api/content/admin', location.href).href;

const $ = (selector) => document.querySelector(selector);
const on = (node, type, handler) => node.addEventListener(type, handler);

const state = {
  token: localStorage.getItem(TOKEN_KEY) || '',
  revision: 0,
  placements: [],
  animals: [],
  story: [],
  types: [],
  catalog: { animals: [], story: [], trees: [] },
  placing: 'tree',
  selected: null,
  dirty: false,
  boots: false,
  map: null,
};

let toastTimer = 0;
function toast(text) {
  const box = $('#toast');
  box.textContent = text;
  box.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('on'), 2200);
}
function setStatus(text) { $('#status').textContent = text; }
function setStat(text) { $('#stat').textContent = text; }
function markDirty() {
  state.dirty = true;
  $('#saveBtn').disabled = false;
  const badge = $('#dirtyBadge');
  badge.className = 'badge dirty';
  badge.textContent = '有未保存改动';
}
function markSaved() {
  state.dirty = false;
  $('#saveBtn').disabled = true;
  const badge = $('#dirtyBadge');
  badge.className = 'badge saved';
  badge.textContent = '已同步';
}

async function call(path = '', method = 'GET', body, type) {
  const headers = { 'x-admin-token': state.token };
  if (body !== undefined) headers['content-type'] = type || 'application/json';
  const response = await fetch(API + path, {
    method,
    headers,
    body: body === undefined ? undefined : (type ? body : JSON.stringify(body)),
    signal: AbortSignal.timeout(30000),
  });
  if (response.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    state.token = '';
    $('#gate').hidden = false;
    throw new Error('口令不对或已失效');
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || '请求失败');
  return payload;
}

function adopt(data) {
  state.revision = data.revision ?? 0;
  state.placements = (data.placements ?? []).map(point => ({ ...point }));
  state.animals = (data.animals ?? []).map(row => ({ ...row }));
  state.story = (data.story ?? []).map(row => ({ ...row }));
  state.types = (data.types ?? []).map(row => ({ ...row }));
  if (data.catalog) state.catalog = { ...state.catalog, ...data.catalog };
}

const countOfKind = kind => state.placements.filter(point => point.kind === kind).length;
const selectedPoint = () => state.placements.find(point => point.id === state.selected) || null;

// ---------- 投放面板 ----------
function renderPalette() {
  for (const button of document.querySelectorAll('.palette-tabs button')) {
    button.setAttribute('aria-pressed', String(button.dataset.kind === state.placing));
  }
  for (const pane of document.querySelectorAll('[data-pane]')) {
    pane.hidden = pane.dataset.pane !== state.placing;
  }
  state.map?.setPlacing(state.placing);
}

function fillTreeSpecies() {
  const select = $('#treeSpecies');
  const list = state.catalog.trees?.length ? state.catalog.trees : Object.keys(TREE_NAMES);
  const previous = select.value;
  select.replaceChildren(...list.map(name => {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = TREE_NAMES[name] ?? name;
    return option;
  }));
  if (list.includes(previous)) select.value = previous;
}

function propTypes() {
  return state.types.filter(type => type.kind === 'prop');
}

function fillPropTypes(selectId) {
  const select = $('#propType');
  const list = propTypes();
  const previous = selectId ?? select.value;
  const head = document.createElement('option');
  head.value = '';
  head.textContent = list.length ? '— 选一个模型 —' : '模型库是空的，先上传一个';
  select.replaceChildren(head, ...list.map(type => {
    const option = document.createElement('option');
    option.value = type.id;
    option.textContent = `${type.name} · ${type.size} m`;
    return option;
  }));
  if (list.some(type => type.id === previous)) select.value = previous;
  syncPropSize();
}

function syncPropSize() {
  const type = state.types.find(item => item.id === $('#propType').value);
  if (type) $('#propSize').value = String(type.size ?? 2);
}

// ---------- 清单 ----------
function renderList() {
  const list = $('#list');
  $('#count').textContent = state.placements.length + ' 项';
  if (!state.placements.length) {
    list.replaceChildren(Object.assign(document.createElement('p'), { className: 'empty', textContent: '还没有投放。在左边选好类别，点一下地图。' }));
    return;
  }
  list.replaceChildren(...state.placements.map(point => {
    const item = document.createElement('div');
    item.className = 'item';
    item.dataset.selected = String(point.id === state.selected);
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = KIND_COLORS[point.kind] ?? '#6b6459';
    const text = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = point.name || '(未命名)';
    const sub = document.createElement('div');
    sub.className = 'sub';
    sub.textContent = `${KINDS[point.kind] ?? point.kind} · ${Math.round(point.x)}, ${Math.round(point.z)}`;
    text.append(name, sub);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.title = '删除';
    on(remove, 'click', event => { event.stopPropagation(); removePoint(point.id); });
    item.append(dot, text, remove);
    on(item, 'click', () => {
      state.selected = point.id;
      state.map?.focus(point.x, point.z, point.kind === 'tree' ? 90 : 60);
      renderList();
      renderEditor();
    });
    return item;
  }));
}

function renderEditor() {
  const point = selectedPoint();
  const editor = $('#editor');
  editor.hidden = !point;
  if (!point) return;
  $('#editorTitle').textContent = point.name || '(未命名)';
  $('#editName').value = point.name ?? '';
  $('#editX').value = Number(point.x).toFixed(2);
  $('#editZ').value = Number(point.z).toFixed(2);
  $('#editBearing').value = String(Number(point.bearing) || 0);
}

function refresh({ keepSelection = true } = {}) {
  if (!keepSelection) state.selected = null;
  state.map?.setPlacements(state.placements, state.selected);
  state.map?.setTypes(state.types);
  renderList();
  renderEditor();
  if (state.selected && !selectedPoint()) state.selected = null;
  const stats = state.map?.stats?.();
  if (stats) setStat(`${stats.trees} 棵树 · ${stats.lamps} 盏灯 · ${state.placements.length} 项投放`);
}

// ---------- 投放 ----------
function addPlacement(x, z, meta = {}) {
  const kind = state.placing;
  const index = countOfKind(kind) + 1;
  const base = {
    id: `placement-${crypto.randomUUID()}`,
    kind,
    x: Number(x.toFixed(2)),
    z: Number(z.toFixed(2)),
    bearing: 0,
    name: '',
  };
  if (meta.water && kind !== 'prop') {
    toast('这里是水面，换个地方放');
    return;
  }
  // 点到的面比原地表高出 6 米以上，基本就是楼顶/雨棚了，实体落地会钻进楼里
  if (Number(meta.raised) > 6) {
    toast('这里是楼顶或高处，实体落不到地面上，换个位置');
    return;
  }
  if (kind === 'tree') {
    const species = $('#treeSpecies').value || state.catalog.trees?.[0] || 'broad';
    const bearing = $('#treeBearing').value.trim();
    base.species = species;
    base.bearing = bearing === '' ? Math.floor(Math.random() * 360) : Number(bearing) % 360;
    base.name = `${TREE_NAMES[species] ?? species} ${index}`;
  } else if (kind === 'lamp') {
    base.variant = $('#lampVariant').value === 'path' ? 'path' : 'street';
    base.bearing = (Number($('#lampBearing').value) || 0) % 360;
    base.name = `${base.variant === 'path' ? '步道灯' : '道路灯'} ${index}`;
  } else {
    const type = state.types.find(item => item.id === $('#propType').value);
    if (!type) {
      toast('先从模型库里选一个模型，或用下面的表单上传');
      return;
    }
    if (!(Number(type.size) >= 0.1)) {
      toast('这个模型的尺寸还没设好');
      return;
    }
    base.type = type.id;
    base.name = `${type.name} ${index}`;
  }
  state.placements.push(base);
  state.selected = base.id;
  markDirty();
  refresh();
  toast(`已投放 · ${base.name}`);
  setStatus('点更多位置继续投放，或改完参数后统一保存');
}

function removePoint(id) {
  const point = state.placements.find(item => item.id === id);
  if (!point) return;
  if (!confirm(`删除「${point.name || '未命名'}」？`)) return;
  state.placements = state.placements.filter(item => item.id !== id);
  if (id.startsWith('placement-')) state.animals = state.animals.filter(row => row.id !== id);
  if (state.selected === id) state.selected = null;
  markDirty();
  refresh({ keepSelection: false });
}

// ---------- 模型库（其他投放）----------
async function addPropType() {
  const file = $('#propFile').files?.[0];
  const name = $('#propName').value.trim();
  const size = Number($('#propSize').value);
  if (!file) { toast('先选一个 .glb 文件'); return; }
  if (!name) { toast('给这个模型起个名字'); return; }
  if (!(size >= 0.1 && size <= 30)) { toast('大小要在 0.1 到 30 米之间'); return; }
  const button = $('#propAdd');
  button.disabled = true;
  button.textContent = '上传中…';
  try {
    const { id } = await call('/model', 'POST', file, 'model/gltf-binary');
    const type = { id: `type-${crypto.randomUUID()}`, kind: 'prop', name, size, model: id };
    state.types.push(type);
    markDirty();
    fillPropTypes(type.id);
    refresh();
    toast('模型已加入，点地图就能放');
    setStatus('模型已入库，在这个模型被保存前不要关页面');
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = '加入模型库';
  }
}

function updatePropSize() {
  const type = state.types.find(item => item.id === $('#propType').value);
  const size = Number($('#propSize').value);
  if (!type || !(size >= 0.1 && size <= 30)) return;
  if (type.size === size) return;
  type.size = size;
  markDirty();
  state.map?.invalidateModels?.();
  refresh();
}

// ---------- 保存 ----------
async function save() {
  if (state.dirty === false) return;
  const button = $('#saveBtn');
  button.disabled = true;
  button.textContent = '保存中…';
  try {
    const response = await call('', 'PUT', {
      revision: state.revision,
      placements: state.placements,
      animals: state.animals,
      story: state.story,
      types: state.types,
    });
    const keep = state.selected;
    adopt(response);
    state.selected = keep;
    markSaved();
    refresh();
    setStatus(`已保存到数据库 · 修订 ${state.revision}`);
    toast('已同步，游戏端刷新就能看到');
  } catch (error) {
    toast(error.message);
    button.disabled = false;
    setStatus(error.message);
  } finally {
    button.textContent = '保存到数据库';
    if (!state.dirty) button.disabled = true;
  }
}

// ---------- 模式与图层 ----------
function syncMode(mode) {
  $('#modeReal').setAttribute('aria-selected', String(mode === 'real'));
  $('#modePlan').setAttribute('aria-selected', String(mode === 'plan'));
  $('#flyBtn').hidden = mode !== 'real';
  if (mode === 'plan') setStatus('正式图 · 拖动平移、滚轮缩放，镜头始终朝下');
  else setStatus('真实模式 · 拖动转视角，F 键或上面按钮进入自由飞行');
}

// ---------- 启动 ----------
async function boot() {
  if (state.boots) return;
  state.boots = true;
  const status = setStatus;
  try {
    status('正在读取内容库…');
    const data = await call('');
    adopt(data);
    fillTreeSpecies();
    fillPropTypes();
    markSaved();

    state.map = createCampusMap3d($('#view'), {
      onPick: addPlacement,
      onSelect: id => { state.selected = id; renderList(); renderEditor(); },
      onStatus: text => setStatus(text),
      onReady: stats => setStat(`${stats.trees} 棵树 · ${stats.lamps} 盏灯 · ${state.placements.length} 项投放`),
      onMode: syncMode,
    });
    if (new URLSearchParams(location.search).has('debug')) window.__map3d = state.map;
    state.map.setPlacements(state.placements, null);
    state.map.setTypes(state.types);
    state.map.setAnimals(state.catalog.animals ?? []);
    state.map.setLayers({ trees: true, hedges: true, lamps: true, grass: true, animals: true, placements: true });
    renderPalette();
    renderList();
    renderEditor();
    syncMode('real');

    await state.map.ready;
    setStat(`${state.map.stats().trees} 棵树 · ${state.map.stats().lamps} 盏灯 · ${state.placements.length} 项投放`);
    status('就绪 · 点地图就能投放');
  } catch (error) {
    if (!state.token) return;
    setStatus(error.message);
    toast(error.message);
  }
}

function wire() {
  for (const button of document.querySelectorAll('.palette-tabs button')) {
    on(button, 'click', () => {
      state.placing = button.dataset.kind;
      renderPalette();
      if (state.placing === 'prop' && !propTypes().length) setStatus('模型库还是空的：先上传一个 GLB，再点地图投放');
    });
  }
  on($('#modeReal'), 'click', () => state.map?.setMode('real'));
  on($('#modePlan'), 'click', () => state.map?.setMode('plan'));
  on($('#flyBtn'), 'click', () => {
    const next = !state.map?.isFly?.();
    state.map?.setFly?.(next);
    $('#flyBtn').classList.toggle('on', next);
  });
  on($('#layersBtn'), 'click', () => { $('#layers').hidden = !$('#layers').hidden; });
  for (const input of document.querySelectorAll('#layers input')) {
    on(input, 'change', () => {
      const layers = {};
      for (const item of document.querySelectorAll('#layers input')) layers[item.dataset.layer] = item.checked;
      state.map?.setLayers(layers);
    });
  }
  on($('#saveBtn'), 'click', save);
  on($('#propType'), 'change', syncPropSize);
  on($('#propSize'), 'change', updatePropSize);
  on($('#propAdd'), 'click', addPropType);
  on($('#deselect'), 'click', () => {
    state.selected = null;
    renderList();
    renderEditor();
    state.map?.setPlacements(state.placements, null);
  });
  on($('#deleteBtn'), 'click', () => { if (state.selected) removePoint(state.selected); });
  on($('#editName'), 'change', () => {
    const point = selectedPoint();
    if (!point) return;
    point.name = $('#editName').value.trim().slice(0, 36) || point.name;
    markDirty();
    renderList();
    renderEditor();
  });
  for (const [id, key] of [['#editX', 'x'], ['#editZ', 'z'], ['#editBearing', 'bearing']]) {
    on($(id), 'change', () => {
      const point = selectedPoint();
      if (!point) return;
      const value = Number($(id).value);
      if (!Number.isFinite(value)) return;
      if (key === 'bearing') point.bearing = ((value % 360) + 360) % 360;
      else point[key] = Number(value.toFixed(2));
      markDirty();
      refresh();
    });
  }
  on($('#enterBtn'), 'click', () => {
    const value = $('#tokenInput').value.trim();
    if (value.length < 4) { toast('口令看起来太短'); return; }
    state.token = value;
    localStorage.setItem(TOKEN_KEY, value);
    $('#gate').hidden = true;
    state.boots = false;
    boot();
  });
  on($('#tokenInput'), 'keydown', event => { if (event.key === 'Enter') $('#enterBtn').click(); });

  on(window, 'keydown', event => {
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (event.key === 'f' || event.key === 'F') { $('#flyBtn').click(); }
    if (event.key === 'Escape') { state.selected = null; renderList(); renderEditor(); }
    if (event.key === '1') document.querySelector('[data-kind="tree"]').click();
    if (event.key === '2') document.querySelector('[data-kind="lamp"]').click();
    if (event.key === '3') document.querySelector('[data-kind="prop"]').click();
    if ((event.metaKey || event.ctrlKey) && event.key === 's') { event.preventDefault(); save(); }
  });

  on(window, 'beforeunload', event => {
    if (!state.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

wire();
if (state.token) boot();
else $('#gate').hidden = false;
