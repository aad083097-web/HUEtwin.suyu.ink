// 地图投放工作台（admin-map.html 的控制层）
// 三种玩法都走同一条路：改内存里的 placements → 三维里立刻长出实体 → 最后一次性 PUT 回库。
//   自由飞行：准星投放，右键锁/松鼠标，点已有的自动选中
//   正射图：先「选择」（框选 / 套索），再「操作」（转向、对齐、删除）
import { createCampusMap3d, KINDS } from './campus-map-3d.js';

const TREE_NAMES = {
  broad: '阔叶树', bush: '灌木', cherry: '樱花', crabapple: '海棠', ginkgo: '银杏',
  golden: '金叶树', maple: '枫树', plane: '法桐', willow: '柳树',
};
const KIND_COLORS = {
  tree: '#237456', lamp: '#b96e09', prop: '#7a5c3e', cat: '#a33e66',
  dog: '#8b532f', bicycle: '#276ec5', scooter: '#624ec4', npc: '#2f7d8a',
};
const KIND_ORDER = ['tree', 'lamp', 'bicycle', 'scooter', 'npc', 'prop'];
// 面板：单车和电车共用一块（同一套「成排投放」参数），其余一类一块
const PANE_OF = { bicycle: 'vehicle', scooter: 'vehicle' };
const VEHICLE_LABEL = { bicycle: '单车', scooter: '电车' };
const TOKEN_KEY = 'echo-story-token';
const API = new URL('./echo-api/content/admin', location.href).href;

const $ = (selector) => document.querySelector(selector);
const on = (node, type, handler) => node?.addEventListener(type, handler);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const state = {
  token: localStorage.getItem(TOKEN_KEY) || '',
  revision: 0,
  placements: [],
  animals: [],
  story: [],
  types: [],
  library: [],              // GLB 模型库（服务器上的全集），投放时按需生成 type
  limit: 32 * 1024 * 1024,  // 单个 GLB 上限，服务端会说真话，这里只是兜底
  catalog: { animals: [], story: [], trees: [] },
  placing: 'tree',
  selection: new Set(),      // 多选：框选一批时里面会有很多个
  hover: null,
  dirty: false,
  boots: false,
  map: null,
  mode: 'real',
  routeId: null,             // 正在画路线的 NPC（点地图就是加路径点）
  tool: 'click',             // click | marquee | lasso
  pending: new Set(),        // 本次清单：这一轮新增或改过的 id
  history: [],               // 撤销栈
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

const pointOf = id => state.placements.find(point => point.id === id) || null;
const selectedPoints = () => [...state.selection].map(pointOf).filter(Boolean);
const countOfKind = kind => state.placements.filter(point => point.kind === kind).length;

// ---------- 撤销 ----------
function snapshot() {
  return {
    placements: state.placements.map(point => ({
      ...point,
      ...(point.path ? { path: point.path.map(node => ({ ...node })) } : {}),
    })),
    types: state.types.map(type => ({ ...type })),
    selection: [...state.selection],
    pending: [...state.pending],
  };
}
/** 任何会改数据的动作都从这里过：先拍快照，再动，再刷新 */
function commit(mutate) {
  state.history.push(snapshot());
  if (state.history.length > 80) state.history.shift();
  mutate();
  markDirty();
  refresh();
}
function undo() {
  const previous = state.history.pop();
  if (!previous) { toast('没有可撤销的操作'); return; }
  state.placements = previous.placements;
  state.types = previous.types;
  state.selection = new Set(previous.selection);
  state.pending = new Set(previous.pending);
  markDirty();
  refresh();
  toast('已撤销 · 再按 Ctrl+Z 继续退');
}

// ---------- 自动对齐 ----------
// 一排已经摆了两三个了，再往下点就吸到这条线上，并按已有间距续下一格
function autoAlign(x, z, kind) {
  const peers = state.placements
    .filter(point => point.kind === kind && Number.isFinite(point.x) && Number.isFinite(point.z))
    .map(point => ({ point, distance: Math.hypot(point.x - x, point.z - z) }))
    .filter(item => item.distance > 0.6 && item.distance < 45)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 6)
    .map(item => item.point);
  if (peers.length < 2) return null;

  // 方向：两个点直接连线，多了就用最小二乘主轴，避免一两个歪点把整排带偏
  let ux, uz;
  if (peers.length === 2) {
    const dx = peers[1].x - peers[0].x, dz = peers[1].z - peers[0].z;
    const length = Math.hypot(dx, dz);
    if (length < 0.001) return null;
    ux = dx / length; uz = dz / length;
  } else {
    const mx = peers.reduce((sum, p) => sum + p.x, 0) / peers.length;
    const mz = peers.reduce((sum, p) => sum + p.z, 0) / peers.length;
    let sxx = 0, sxz = 0, szz = 0;
    for (const p of peers) {
      const ax = p.x - mx, az = p.z - mz;
      sxx += ax * ax; sxz += ax * az; szz += az * az;
    }
    const theta = 0.5 * Math.atan2(2 * sxz, sxx - szz);
    ux = Math.cos(theta); uz = Math.sin(theta);
  }

  const origin = peers[0];
  const dx = x - origin.x, dz = z - origin.z;
  const along = dx * ux + dz * uz;          // 沿排方向走了多远
  const perp = Math.abs(dx * uz - dz * ux); // 离这条线多远
  if (perp > 6) return null;                // 离得太远，说明是另起一排

  // 已有间距（取相邻投影差的中位数，去掉个别挤在一起的）
  const spread = peers
    .map(p => (p.x - origin.x) * ux + (p.z - origin.z) * uz)
    .sort((a, b) => a - b);
  const steps = [];
  for (let i = 1; i < spread.length; i++) {
    const gap = spread[i] - spread[i - 1];
    if (gap > 1.2) steps.push(gap);
  }
  steps.sort((a, b) => a - b);
  const step = steps.length ? steps[Math.floor(steps.length / 2)] : 0;

  let target = along;
  if (step > 1.2) {
    const snapped = Math.round(along / step) * step;
    // 手点在两格中间就不硬掰，只在半个间距（最多 6 米）以内拉一下
    if (Math.abs(snapped - along) <= Math.min(step * 0.5, 6)) target = snapped;
  }

  const nx = origin.x + ux * target;
  const nz = origin.z + uz * target;
  if (Math.hypot(nx - x, nz - z) > 10) return null;
  return { x: Math.round(nx * 100) / 100, z: Math.round(nz * 100) / 100, step, angle: Math.atan2(uz, ux) };
}

// ---------- 投放面板 ----------
function renderPalette() {
  for (const button of document.querySelectorAll('.palette-tabs button')) {
    button.setAttribute('aria-pressed', String(button.dataset.kind === state.placing));
  }
  const pane = PANE_OF[state.placing] ?? state.placing;
  for (const item of document.querySelectorAll('[data-pane]')) {
    item.hidden = item.dataset.pane !== pane;
  }
  const vehicle = PANE_OF[state.placing];
  if (vehicle) {
    $('#rowTitle').textContent = `${VEHICLE_LABEL[state.placing]} · 成排投放`;
    // 单车窄、电单车宽：默认车距跟着换，省得每次手动改
    const gap = Number($('#rowGap').value);
    if (state.placing === 'bicycle' && gap === 1.03) $('#rowGap').value = '0.75';
    if (state.placing === 'scooter' && gap === 0.75) $('#rowGap').value = '1.03';
  }
  $('#npcFinish').disabled = !state.routeId;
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

/** 模型库 → 投放类型：同一个模型只生成一个 type，已经有了就复用 */
function ensureType(model) {
  let type = state.types.find(item => item.kind === 'prop' && item.model === model.id);
  if (!type) {
    // 库里的名字最长 48，投放类型的名字服务端只收 36，这里先截一下免得存不进去
    type = { id: `type-${crypto.randomUUID()}`, kind: 'prop', name: String(model.name || '模型').slice(0, 36), size: model.size ?? 2, model: model.id };
    state.types.push(type);
  }
  return type;
}

const modelOfType = typeId => {
  const type = state.types.find(item => item.id === typeId);
  return type ? state.library.find(model => model.id === type.model) ?? null : null;
};

function fillPropTypes(selectId) {
  const select = $('#propType');
  const list = state.library;
  const previous = selectId ?? select.value;
  const head = document.createElement('option');
  head.value = '';
  head.textContent = list.length ? '— 选一个模型 —' : '模型库是空的，先上传一个';
  select.replaceChildren(head, ...list.map(model => {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = `${model.name} · ${model.size ?? 2} m`;
    return option;
  }));
  if (list.some(model => model.id === previous)) select.value = previous;
  syncPropSize();
}

function syncPropSize() {
  const model = state.library.find(item => item.id === $('#propType').value);
  if (model) $('#propSize').value = String(model.size ?? 2);
}

// ---------- 清单 ----------
function listItem(point, withRemove = true) {
  const item = el('div', 'item');
  item.dataset.selected = String(state.selection.has(point.id));
  const dot = el('span', 'dot');
  dot.style.background = KIND_COLORS[point.kind] ?? '#6b6459';
  const text = el('div');
  const detail = point.kind === 'npc'
    ? `${KINDS.npc} · 路线 ${(point.path ?? []).length} 点 · ${Number(point.speed) || 1.1} m/s`
    : `${KINDS[point.kind] ?? point.kind} · ${Math.round(point.x)}, ${Math.round(point.z)}`;
  text.append(
    el('div', 'name', point.name || '(未命名)'),
    el('div', 'sub', detail),
  );
  item.append(dot, text);
  if (withRemove) {
    const remove = el('button', '', '×');
    remove.type = 'button';
    remove.title = '删除（可撤销）';
    on(remove, 'click', event => { event.stopPropagation(); removePoint(point.id); });
    item.append(remove);
  }
  on(item, 'click', event => {
    if (event.shiftKey || event.metaKey || event.ctrlKey) toggleSelection(point.id);
    else {
      state.selection = new Set([point.id]);
      state.map?.focus(point.x, point.z, point.kind === 'tree' ? 90 : 60);
      syncSelection();
    }
  });
  on(item, 'mouseenter', () => state.map?.setHovered(point.id));
  on(item, 'mouseleave', () => state.map?.setHovered(null));
  return item;
}

function renderList() {
  const pending = state.placements.filter(point => state.pending.has(point.id));
  const saved = state.placements.filter(point => !state.pending.has(point.id));

  $('#count').textContent = `${pending.length} 项`;
  $('#savedCount').textContent = `${saved.length} 项`;
  $('#newListBtn').disabled = !pending.length && !state.dirty;

  const list = $('#list');
  list.replaceChildren(...(pending.length
    ? pending.map(point => listItem(point))
    : [el('p', 'empty', state.dirty || state.placements.length
      ? '本次清单是空的 · 点地图继续投，或点「新开清单」'
      : '还没有投放。选好类别，点一下地图。')]));

  const savedList = $('#savedList');
  savedList.replaceChildren(...saved.map(point => listItem(point)));
  $('#savedGroup').hidden = !saved.length;
}

/** 只改选中集的时候走这条：三维里只换光圈样式，不重建几何 */
function syncSelection() {
  state.map?.setSelection([...state.selection]);
  renderList();
  renderProps();
}

// ---------- 属性卡片 ----------
function bearingControl(point) {
  const wrap = el('div', 'bearing');
  const dial = el('div', 'dial');
  const angle = Number(point.bearing) || 0;

  const needle = el('span', 'needle');
  needle.style.transform = `rotate(${angle}deg)`;
  dial.append(needle, el('span', 'hub'));

  const radius = 24;
  for (let index = 0; index < 8; index++) {
    const tickAngle = index * 45;
    const radians = (tickAngle - 90) * Math.PI / 180;
    const tick = el('span', 'tick');
    tick.style.left = `${31 + radius * Math.cos(radians)}px`;
    tick.style.top = `${31 + radius * Math.sin(radians)}px`;
    tick.title = `${tickAngle}°`;
    tick.setAttribute('aria-pressed', String(Math.round(angle / 45) * 45 % 360 === tickAngle));
    on(tick, 'click', event => { event.stopPropagation(); setBearing([point.id], tickAngle); });
    dial.append(tick);
  }

  const turns = el('div', 'turns');
  const ccw = el('button', '', '↺');
  ccw.type = 'button';
  ccw.title = '逆时针 45°';
  on(ccw, 'click', () => turn([point.id], -45));
  const cw = el('button', '', '↻');
  cw.type = 'button';
  cw.title = '顺时针 45°';
  on(cw, 'click', () => turn([point.id], 45));
  turns.append(ccw, cw);

  wrap.append(dial, turns, el('span', 'value', `${Math.round(angle)}°`));
  return wrap;
}

function variantOptions(point) {
  if (point.kind === 'tree') {
    return (state.catalog.trees?.length ? state.catalog.trees : Object.keys(TREE_NAMES))
      .map(name => ({ value: name, label: TREE_NAMES[name] ?? name }));
  }
  if (point.kind === 'lamp') {
    return [{ value: 'street', label: '道路灯 6.5m' }, { value: 'path', label: '步道灯 3.4m' }];
  }
  if (point.kind === 'bicycle' || point.kind === 'scooter' || point.kind === 'npc') return [];
  return state.library.map(model => ({ value: model.id, label: `${model.name} · ${model.size ?? 2}m` }));
}

/** 属性卡片里那个下拉当前该显示谁：树看树种，摆件要反查它用的是库里哪个模型 */
function variantValue(point) {
  if (point.kind === 'tree') return point.species;
  if (point.kind === 'lamp') return point.variant;
  return modelOfType(point.type)?.id ?? point.type;
}

function fillSelect(select, options, current) {
  select.replaceChildren(...options.map(option => {
    const node = document.createElement('option');
    node.value = option.value;
    node.textContent = option.label;
    return node;
  }));
  if (options.some(option => option.value === current)) select.value = current;
}

function pointCard(point) {
  const card = el('div', 'card');
  card.dataset.id = point.id;

  const head = el('div', 'card-head');
  const dot = el('span', 'dot');
  dot.style.background = KIND_COLORS[point.kind] ?? '#6b6459';
  head.append(dot, el('strong', '', point.name || '(未命名)'));
  const close = el('button', 'close', '×');
  close.type = 'button';
  close.title = '从选中里移除';
  on(close, 'click', () => toggleSelection(point.id, true));
  head.append(close);
  card.append(head);

  const name = el('input');
  name.value = point.name ?? '';
  name.maxLength = 36;
  on(name, 'change', () => {
    const value = name.value.trim().slice(0, 36);
    if (!value || value === point.name) return;
    commit(() => { point.name = value; state.pending.add(point.id); });
  });
  const nameField = el('label');
  nameField.append(el('span', '', '名称'), name);
  card.append(nameField);

  const row = el('div', 'row');
  const kindField = el('label');
  kindField.append(el('span', '', '类别'));
  const kindSelect = document.createElement('select');
  fillSelect(kindSelect, KIND_ORDER.map(kind => ({ value: kind, label: KINDS[kind] ?? kind })), point.kind);
  on(kindSelect, 'change', () => changeKind(point.id, kindSelect.value));
  kindField.append(kindSelect);

  const options = variantOptions(point);
  if (options.length) {
    const variantField = el('label');
    variantField.append(el('span', '', point.kind === 'tree' ? '树种' : point.kind === 'lamp' ? '灯型' : '模型'));
    const variantSelect = document.createElement('select');
    fillSelect(variantSelect, options, variantValue(point));
    on(variantSelect, 'change', () => changeVariant(point.id, variantSelect.value));
    variantField.append(variantSelect);
    row.append(kindField, variantField);
  } else {
    row.append(kindField);
  }
  card.append(row);

  card.append(bearingControl(point));

  if (point.kind === 'npc') card.append(npcControls(point));

  // 摆件可以标成能坐的：游戏里走近会多一个「坐下歇会儿」
  if (point.kind === 'prop') {
    const sitRow = el('label', 'row');
    sitRow.style.alignItems = 'center';
    const sitBox = el('input');
    sitBox.type = 'checkbox';
    sitBox.style.width = '16px';
    sitBox.style.height = '16px';
    sitBox.style.flex = 'none';
    sitBox.checked = point.sit === true;
    on(sitBox, 'change', () => commit(() => {
      if (sitBox.checked) point.sit = true;
      else delete point.sit;
      state.pending.add(point.id);
    }));
    sitRow.append(sitBox, el('span', '', '可以坐'));
    card.append(sitRow);
  }

  const coord = el('div', 'row');
  for (const [key, label] of [['x', 'X'], ['z', 'Z']]) {
    const field = el('label');
    field.append(el('span', '', label));
    const input = el('input');
    input.type = 'number';
    input.step = '0.01';
    input.value = Number(point[key]).toFixed(2);
    on(input, 'change', () => {
      const value = Number(input.value);
      if (!Number.isFinite(value)) return;
      commit(() => { point[key] = Number(value.toFixed(2)); state.pending.add(point.id); });
    });
    field.append(input);
    coord.append(field);
  }
  card.append(coord);

  const remove = el('button', 'del', '删除这个投放');
  remove.type = 'button';
  on(remove, 'click', () => removePoint(point.id));
  card.append(remove);

  on(card, 'mouseenter', () => {
    card.dataset.hover = 'true';
    state.map?.setHovered(point.id);
  });
  on(card, 'mouseleave', () => {
    card.dataset.hover = 'false';
    state.map?.setHovered(null);
  });
  return card;
}

function npcControls(point) {
  const wrap = el('div');
  const row = el('div', 'row');

  const speedField = el('label');
  speedField.append(el('span', '', '速度（米/秒）'));
  const speed = el('input');
  speed.type = 'number'; speed.min = '0.2'; speed.max = '4'; speed.step = '0.1';
  speed.value = String(Number(point.speed) || 1.1);
  on(speed, 'change', () => {
    const value = Number(speed.value);
    if (!(value >= 0.2 && value <= 4)) { speed.value = String(Number(point.speed) || 1.1); return; }
    commit(() => { point.speed = value; state.pending.add(point.id); });
  });
  speedField.append(speed);

  const loopField = el('label');
  loopField.append(el('span', '', '走法'));
  const loop = document.createElement('select');
  fillSelect(loop, [
    { value: 'loop', label: '绕圈' },
    { value: 'pingpong', label: '来回走' },
    { value: 'once', label: '走一遍停' },
  ], point.loop ?? 'loop');
  on(loop, 'change', () => commit(() => { point.loop = loop.value; state.pending.add(point.id); }));
  loopField.append(loop);
  row.append(speedField, loopField);
  wrap.append(row);

  const actions = el('div', 'row');
  const drawing = state.routeId === point.id;
  const edit = el('button', 'btn mini', drawing ? '结束画线' : '编辑路线');
  edit.type = 'button';
  on(edit, 'click', () => { if (drawing) finishRoute(); else startRoute(point.id); });
  const undoPoint = el('button', 'btn mini', '撤末点');
  undoPoint.type = 'button';
  undoPoint.disabled = !(point.path ?? []).length;
  on(undoPoint, 'click', () => undoWaypoint(point.id));
  actions.append(edit, undoPoint);
  wrap.append(actions);

  const extra = el('div', 'row');
  const clear = el('button', 'btn mini', '清空路线');
  clear.type = 'button';
  clear.disabled = !(point.path ?? []).length;
  on(clear, 'click', () => clearRoute(point.id));
  const reverse = el('button', 'btn mini', '反向');
  reverse.type = 'button';
  reverse.disabled = (point.path ?? []).length < 2;
  on(reverse, 'click', () => reverseRoute(point.id));
  extra.append(clear, reverse);
  wrap.append(extra);

  wrap.append(el('p', 'tip', drawing
    ? '正在画线：<b>左键点地图加路径点</b>，Enter 或「结束画线」收尾。'
    : `路线 ${(point.path ?? []).length} 个路径点，${(point.loop ?? 'loop') === 'loop' ? '绕圈走' : (point.loop === 'once' ? '走一遍就停' : '来回走')}。`));
  return wrap;
}

function startRoute(id) {
  const point = pointOf(id);
  if (!point || point.kind !== 'npc') return;
  state.routeId = id;
  state.selection = new Set([id]);
  state.placing = 'npc';
  state.map?.setRoute?.(id);
  if (state.tool !== 'click') setTool('click');
  renderPalette();
  syncSelection();
  setStatus('正在画 NPC 路线 · 左键点地图加路径点 · Enter 结束');
  toast('左键接着点路径，Enter 结束');
}

function finishRoute() {
  if (!state.routeId) return;
  const point = pointOf(state.routeId);
  state.routeId = null;
  state.map?.setRoute?.(null);
  renderPalette();
  renderProps();
  toast(`路线完成 · ${(point?.path ?? []).length} 个路径点`);
  setStatus('路线已收尾 · 选中 NPC 还能改速度、走法和坐标');
}

function appendWaypoint(x, z) {
  const point = pointOf(state.routeId);
  if (!point) { state.routeId = null; state.map?.setRoute?.(null); return; }
  commit(() => {
    if (!point.path) point.path = [];
    point.path.push({ x: Number(Number(x).toFixed(2)), z: Number(Number(z).toFixed(2)) });
    state.pending.add(point.id);
  });
}

function undoWaypoint(id) {
  const point = pointOf(id);
  if (!point?.path?.length) return;
  commit(() => {
    point.path.pop();
    state.pending.add(point.id);
  });
}

function clearRoute(id) {
  const point = pointOf(id);
  if (!point?.path?.length) return;
  commit(() => {
    point.path = [];
    state.pending.add(point.id);
  });
  toast('路线已清空 · Ctrl+Z 可撤销');
}

function reverseRoute(id) {
  const point = pointOf(id);
  if (!point?.path?.length) return;
  commit(() => {
    // 反向：路线整体倒着走，原来的终点变成新的起点
    const nodes = [{ x: point.x, z: point.z }, ...point.path.map(node => ({ x: node.x, z: node.z }))].reverse();
    point.x = nodes[0].x;
    point.z = nodes[0].z;
    point.path = nodes.slice(1);
    state.pending.add(point.id);
  });
}

/** 选中很多个（比如一整排车）时不再堆十几张一样的卡片，给一张批量卡 */
function batchCard(points) {
  const card = el('div', 'card');
  const head = el('div', 'card-head');
  const dot = el('span', 'dot');
  dot.style.background = KIND_COLORS[points[0].kind] ?? '#6b6459';
  head.append(dot, el('strong', '', `已选 ${points.length} 项`));
  const close = el('button', 'close', '×');
  close.type = 'button';
  close.title = '取消选择';
  on(close, 'click', () => { state.selection = new Set(); syncSelection(); });
  head.append(close);
  card.append(head);

  const kinds = [...new Set(points.map(point => KINDS[point.kind] ?? point.kind))];
  card.append(el('p', 'tip', `${kinds.join(' / ')} · 拖动视角看效果，下面的操作对全部生效`));

  const bearingRow = el('div', 'row');
  const bearingField = el('label');
  bearingField.append(el('span', '', '统一朝向（度）'));
  const bearing = el('input');
  bearing.type = 'number'; bearing.min = '0'; bearing.max = '359'; bearing.step = '1';
  bearing.value = String(Math.round(Number(points[0].bearing) || 0));
  on(bearing, 'change', () => {
    const value = Number(bearing.value);
    if (Number.isFinite(value)) setBearing(points.map(point => point.id), value);
  });
  bearingField.append(bearing);

  const turnField = el('label');
  turnField.append(el('span', '', '转 45°'));
  const turns = el('div', 'row');
  const ccw = el('button', 'btn mini', '↺');
  ccw.type = 'button';
  on(ccw, 'click', () => turn(points.map(point => point.id), -45));
  const cw = el('button', 'btn mini', '↻');
  cw.type = 'button';
  on(cw, 'click', () => turn(points.map(point => point.id), 45));
  turns.append(ccw, cw);
  turnField.append(turns);
  bearingRow.append(bearingField, turnField);
  card.append(bearingRow);

  const del = el('button', 'del', `删除这 ${points.length} 项`);
  del.type = 'button';
  on(del, 'click', () => deleteSelection());
  card.append(del);
  return card;
}

function renderProps() {
  const host = $('#props');
  const points = selectedPoints();
  if (!points.length) {
    host.replaceChildren(el('p', 'props-empty',
      state.mode === 'plan'
        ? '正射图：先用「选择」框选或套索，选中后这里出现每一项的属性。'
        : '左键点一个投放物就能选中，这里显示它的属性。'));
    return;
  }
  // 超过 6 个就上批量卡：十几张一样的卡片既费 DOM 也没人看
  if (points.length > 6) { host.replaceChildren(batchCard(points)); return; }
  host.replaceChildren(...points.map(point => pointCard(point)));
}

// ---------- 选中 ----------
function toggleSelection(id, forceOff = false) {
  const next = new Set(state.selection);
  if (forceOff || next.has(id)) next.delete(id);
  else next.add(id);
  state.selection = next;
  syncSelection();
}

function selectBy(pick) {
  const ids = pick();
  if (!ids.length) { toast('这个范围里没有投放物'); return; }
  state.selection = new Set(ids);
  syncSelection();
  setStatus(`已选中 ${ids.length} 项 · 在右侧改属性，或用「操作」批量处理`);
}

function setBearing(ids, degrees) {
  const value = ((Number(degrees) % 360) + 360) % 360;
  commit(() => {
    for (const id of ids) {
      const point = pointOf(id);
      if (!point) continue;
      point.bearing = value;
      state.pending.add(id);
    }
  });
}

function turn(ids, delta) {
  commit(() => {
    for (const id of ids) {
      const point = pointOf(id);
      if (!point) continue;
      point.bearing = ((Number(point.bearing) || 0) + delta + 360) % 360;
      state.pending.add(id);
    }
  });
}

function changeKind(id, kind) {
  const point = pointOf(id);
  if (!point || point.kind === kind) return;
  if (kind === 'prop' && !state.library.length) {
    toast('模型库是空的，先在左边上传一个 GLB 再改成其他投放');
    renderProps();
    return;
  }
  commit(() => {
    point.kind = kind;
    delete point.species;
    delete point.variant;
    delete point.type;
    delete point.speed;
    delete point.loop;
    delete point.path;
    // 序号按「除自己以外已有的同类数量」算，不然改完类别名字会比实际多一
    const others = state.placements.filter(item => item.kind === kind && item.id !== id).length;
    if (kind === 'tree') {
      point.species = $('#treeSpecies').value || state.catalog.trees?.[0] || 'broad';
      point.name = `${TREE_NAMES[point.species] ?? point.species} ${others + 1}`;
    } else if (kind === 'lamp') {
      point.variant = 'street';
      point.name = `道路灯 ${others + 1}`;
    } else if (kind === 'bicycle' || kind === 'scooter') {
      point.bearing = 180;
      point.name = `${VEHICLE_LABEL[kind]} ${others + 1}`;
    } else if (kind === 'npc') {
      point.speed = 1.1;
      point.loop = 'loop';
      point.path = [];
      point.name = `NPC ${others + 1}`;
    } else {
      const type = ensureType(state.library[0]);
      point.type = type.id;
      point.name = `${type.name} ${others + 1}`;
    }
    state.pending.add(id);
  });
}

function changeVariant(id, value) {
  const point = pointOf(id);
  if (!point) return;
  const model = state.library.find(item => item.id === value) ?? null;
  if (point.kind === 'prop' && !model) return;
  commit(() => {
    if (point.kind === 'tree') point.species = value;
    else if (point.kind === 'lamp') point.variant = value;
    else if (model) point.type = ensureType(model).id;
    state.pending.add(id);
  });
}

// ---------- 刷新 ----------
/** 顶栏那行小字：树、灯、车、NPC 各多少，别把零项的漏出来刷屏 */
function statText(stats = {}) {
  const counts = { bicycle: 0, scooter: 0, npc: 0, prop: 0 };
  for (const point of state.placements) if (point.kind in counts) counts[point.kind] += 1;
  const bits = [`${stats.trees ?? 0} 棵树`, `${stats.lamps ?? 0} 盏灯`];
  const vehicles = counts.bicycle + counts.scooter;
  if (vehicles) bits.push(`${vehicles} 辆车`);
  if (counts.npc) bits.push(`${counts.npc} 个 NPC`);
  if (counts.prop) bits.push(`${counts.prop} 个摆件`);
  bits.push(`${state.placements.length} 项投放`);
  return bits.join(' · ');
}

function refresh() {
  state.map?.setTypes(state.types);
  state.map?.setPlacements(state.placements, [...state.selection]);
  renderList();
  renderProps();
  if (state.selection.size) {
    const alive = [...state.selection].filter(id => pointOf(id));
    if (alive.length !== state.selection.size) state.selection = new Set(alive);
  }
  const stats = state.map?.stats?.();
  if (stats) setStat(statText(stats));
}

// ---------- 投放 ----------
function addPlacement(x, z, meta = {}) {
  // 正在画 NPC 路线：点地图就是加一个路径点，不再新建投放物
  if (state.routeId) {
    if (meta.water) { toast('路线点别落在水里'); return; }
    if (Number(meta.raised) > 6) { toast('这个点在高处，人会走在楼顶，换一个'); return; }
    appendWaypoint(x, z);
    setStatus(`已加路径点 · 共 ${(pointOf(state.routeId)?.path ?? []).length} 个 · Enter 结束`);
    return;
  }
  const kind = state.placing;
  if (kind === 'npc') { createNpc(x, z, meta); return; }
  if (kind === 'bicycle' || kind === 'scooter') { placeVehicleRow(x, z, meta); return; }
  if (meta.water && kind !== 'prop') { toast('这里是水面，换个地方放'); return; }
  // 点到的面比原地表高出 6 米以上，基本就是楼顶/雨棚了，实体落地会钻进楼里
  if (Number(meta.raised) > 6) { toast('这里是楼顶或高处，实体落不到地面上，换个位置'); return; }

  const aligned = autoAlign(x, z, kind);
  if (aligned) { x = aligned.x; z = aligned.z; }

  const base = {
    id: `placement-${crypto.randomUUID()}`,
    kind,
    x: Number(x.toFixed(2)),
    z: Number(z.toFixed(2)),
    bearing: 0,
    name: '',
  };
  const index = countOfKind(kind) + 1;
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
    const model = state.library.find(item => item.id === $('#propType').value);
    if (!model) { toast('先从模型库里选一个模型，或用下面的表单上传'); return; }
    const type = ensureType(model);
    const size = Number($('#propSize').value);
    if (size >= 0.1 && size <= 30) type.size = size;
    if (!(Number(type.size) >= 0.1)) { toast('这个模型的尺寸还没设好'); return; }
    base.type = type.id;
    base.name = `${type.name} ${index}`;
    if ($('#propSit').checked) base.sit = true;
  }

  commit(() => {
    state.placements.push(base);
    state.pending.add(base.id);
    state.selection = new Set([base.id]);
  });
  toast(aligned ? `已对齐到这一排 · ${base.name}` : `已投放 · ${base.name}`);
  setStatus(aligned ? '已按已有间距对齐，接着往下点就能续成一排' : '点更多位置继续投放，或改完参数后统一保存');
}

// ---------- 车辆成排投放 ----------
const rad = degrees => (Number(degrees) || 0) * Math.PI / 180;

function placeVehicleRow(x, z, meta = {}) {
  const kind = state.placing;
  if (meta.water) { toast('水里停不了车，换块地面'); return; }
  if (Number(meta.raised) > 6) { toast('这里是楼顶或高处，车停不上去'); return; }

  const count = Math.max(1, Math.min(12, Math.round(Number($('#rowCount').value) || 4)));
  const gap = Math.max(0.5, Math.min(3, Number($('#rowGap').value) || 0.9));
  let bearing = ((Number($('#rowBearing').value) || 0) % 360 + 360) % 360;

  const nearest = state.placements
    .filter(point => point.kind === kind && Number.isFinite(point.x) && Number.isFinite(point.z))
    .map(point => ({ point, distance: Math.hypot(point.x - x, point.z - z) }))
    .filter(item => item.distance < 30)
    .sort((a, b) => a.distance - b.distance)[0] ?? null;

  const positions = [];
  let snapped = false;
  if (nearest) {
    const peerBearing = ((Number(nearest.point.bearing) || 0) % 360 + 360) % 360;
    const diff = Math.abs(((peerBearing - bearing + 540) % 360) - 180);
    if (diff <= 35) {
      // 接排：和旁边那排同朝向，沿排向的格距续下去
      bearing = peerBearing;
      const rx = Math.cos(rad(bearing)), rz = Math.sin(rad(bearing));
      const dx = x - nearest.point.x, dz = z - nearest.point.z;
      const along = dx * rx + dz * rz;
      const sign = along >= 0 ? 1 : -1;
      // 直接续在最近那辆旁边：点多远都按「紧挨着接上」算，排才不会中间空一截
      const start = sign * gap;
      for (let i = 0; i < count; i++) {
        positions.push({
          x: nearest.point.x + rx * (start + sign * i * gap),
          z: nearest.point.z + rz * (start + sign * i * gap),
        });
      }
      snapped = true;
    }
  }
  if (!positions.length) {
    // 新起一排：以点击点为中点向两侧排开
    const rx = Math.cos(rad(bearing)), rz = Math.sin(rad(bearing));
    const offset = (count - 1) / 2;
    for (let i = 0; i < count; i++) {
      const step = (i - offset) * gap;
      positions.push({ x: x + rx * step, z: z + rz * step });
    }
  }

  const label = VEHICLE_LABEL[kind] ?? '车';
  let index = countOfKind(kind);
  const made = [];
  commit(() => {
    for (const spot of positions) {
      index += 1;
      const point = {
        id: `placement-${crypto.randomUUID()}`,
        kind,
        x: Number(spot.x.toFixed(2)),
        z: Number(spot.z.toFixed(2)),
        bearing,
        name: `${label} ${index}`,
      };
      state.placements.push(point);
      state.pending.add(point.id);
      made.push(point);
    }
    state.selection = new Set(made.map(point => point.id));
  });
  toast(snapped ? `接上旁边那排 · 又放了 ${count} 辆${label}` : `放下了 ${count} 辆${label}`);
  setStatus(snapped
    ? '已沿旁边那排对齐续放 · 空格/C 调整高度，接着点还能继续排'
    : '再点一下就能接着排；点在已有车排边上会自动接上');
}

// ---------- NPC ----------
function createNpc(x, z, meta = {}) {
  if (meta.water) { toast('NPC 不能站在水里'); return; }
  if (Number(meta.raised) > 6) { toast('这里是楼顶，NPC 走不上去'); return; }
  const name = ($('#npcName').value || '').trim().slice(0, 24);
  const speed = Math.max(0.2, Math.min(4, Number($('#npcSpeed').value) || 1.1));
  const loop = $('#npcLoop').value || 'loop';
  const index = countOfKind('npc') + 1;
  const point = {
    id: `placement-${crypto.randomUUID()}`,
    kind: 'npc',
    x: Number(x.toFixed(2)),
    z: Number(z.toFixed(2)),
    bearing: 180,
    name: name || `NPC ${index}`,
    speed,
    loop,
    path: [],
  };
  commit(() => {
    state.placements.push(point);
    state.pending.add(point.id);
    state.selection = new Set([point.id]);
  });
  startRoute(point.id);
  setStatus('NPC 已放下 · 左键接着点就是他的巡逻路线，Enter 结束');
}

function removePoint(id) {
  const point = pointOf(id);
  if (!point) return;
  commit(() => {
    state.placements = state.placements.filter(item => item.id !== id);
    if (id.startsWith('placement-')) state.animals = state.animals.filter(row => row.id !== id);
    state.selection.delete(id);
    state.pending.delete(id);
  });
  toast(`已删除「${point.name || '未命名'}」 · Ctrl+Z 可撤销`);
}

// ---------- 模型库（其他投放）----------
function updatePropSize() {
  const model = state.library.find(item => item.id === $('#propType').value);
  const size = Number($('#propSize').value);
  if (!model || !(size >= 0.1 && size <= 30)) return;
  if (model.size === size) return;
  model.size = size;
  // 同一个模型可能已经被投放了好几次，尺寸跟着一起改
  for (const type of state.types) if (type.model === model.id) type.size = size;
  markDirty();
  state.map?.invalidateModels?.();
  refresh();
}

// ---------- 模型库上传（在投放面板里直接传一个）----------
async function addPropType() {
  const file = $('#propFile').files?.[0];
  const name = $('#propName').value.trim();
  const size = Number($('#propSize').value);
  if (!file) { toast('先选一个 .glb 文件'); return; }
  if (!/\.glb$/i.test(file.name)) { toast('只收 .glb 文件'); return; }
  if (!name) { toast('给这个模型起个名字'); return; }
  if (!(size >= 0.1 && size <= 30)) { toast('大小要在 0.1 到 30 米之间'); return; }

  const button = $('#propAdd');
  const box = $('#propProgress');
  const bar = $('#propBar');
  const text = $('#propProgressText');
  button.disabled = true;
  button.textContent = '上传中…';
  box.hidden = false;
  bar.style.width = '0%';
  text.textContent = `读取 ${file.name} · ${(file.size / 1048576).toFixed(1)} MB`;

  try {
    const url = new URL(`${API}/model`);
    url.searchParams.set('name', name);
    url.searchParams.set('size', String(size));
    url.searchParams.set('source', file.name);
    url.searchParams.set('original', String(file.size));
    const row = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url.href);
      xhr.setRequestHeader('x-admin-token', state.token);
      xhr.setRequestHeader('content-type', 'model/gltf-binary');
      xhr.timeout = 300000;
      xhr.upload.onprogress = event => {
        if (!event.lengthComputable) return;
        const ratio = event.loaded / event.total;
        bar.style.width = `${Math.round(ratio * 100)}%`;
        text.textContent = `上传中 ${Math.round(ratio * 100)}% · ${(event.loaded / 1048576).toFixed(1)} / ${(event.total / 1048576).toFixed(1)} MB`;
      };
      xhr.onload = () => {
        let payload = null;
        try { payload = JSON.parse(xhr.responseText); } catch { /* 不是 JSON */ }
        if (xhr.status === 401) {
          localStorage.removeItem(TOKEN_KEY);
          state.token = '';
          $('#gate').hidden = false;
          reject(new Error('口令失效了，重新输一次'));
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(payload ?? {});
        else if (xhr.status === 413) reject(new Error(`服务器拒收：文件超过上限（当前 ${(state.limit ?? 32) / 1048576} MB）`));
        else reject(new Error(payload?.error || `上传失败（HTTP ${xhr.status}）`));
      };
      xhr.onerror = () => reject(new Error('网络断了，检查一下连接再试'));
      xhr.ontimeout = () => reject(new Error('上传超时了，网太慢或者文件太大'));
      xhr.send(file);
    });

    bar.style.width = '100%';
    text.textContent = `已入库 · ${(row.bytes / 1048576 >= 1 ? `${(row.bytes / 1048576).toFixed(1)} MB` : `${Math.round(row.bytes / 1024)} KB`)}`;
    state.library = [row, ...state.library.filter(model => model.id !== row.id)];
    const type = ensureType(row);
    type.size = Number($('#propSize').value) || row.size || 2;
    markDirty();
    fillPropTypes(row.id);
    refresh();
    toast(`${row.name} 已入库，点地图就能放`);
    setStatus(`${row.name} 已入库 · 想批量传就去「GLB 模型库」`);
    $('#propName').value = '';
    $('#propFile').value = '';
  } catch (error) {
    text.textContent = error.message;
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = '上传并加入模型库';
    setTimeout(() => { box.hidden = true; bar.style.width = '0%'; }, 4000);
  }
}
// ---------- 保存 / 新开清单 ----------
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
    const keep = [...state.selection];
    adopt(response);
    state.selection = new Set(keep);
    // 保存完的这一批自动收进「已保存」，清单退回空的，可以接着开新的一轮
    state.pending.clear();
    $('#savedGroup').open = false;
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

async function newList() {
  if (state.dirty) {
    if (!confirm('本次清单还有没保存的改动。先保存，再开新清单？')) return;
    await save();
    if (state.dirty) return;
  }
  if (state.routeId) finishRoute();
  state.selection = new Set();
  state.pending.clear();
  $('#savedGroup').open = false;
  syncSelection();
  toast('新清单已开始 · 接着点地图投放');
  setStatus('新清单 · 点在已有的一排上会自动对齐');
}

// ---------- 模式 ----------
function syncMode(mode) {
  state.mode = mode;
  $('#modeReal').setAttribute('aria-selected', String(mode === 'real'));
  $('#modePlan').setAttribute('aria-selected', String(mode === 'plan'));
  $('#planTools').hidden = mode !== 'plan';
  $('#palette').hidden = false;
  if (mode !== 'plan' && state.tool !== 'click') setTool('click');
  setStatus(mode === 'plan'
    ? '正射图 · 拖动平移、滚轮缩放；「选择」框选或套索，再「操作」'
    : '自由飞行 · 空格上升 C 下降 · 左键投放 · 右键松开鼠标点选');
  renderProps();
}

// ---------- 正射图工具条 ----------
function setTool(tool) {
  state.tool = tool;
  const labels = { click: '选择', marquee: '选择 · 框选', lasso: '选择 · 套索' };
  $('#toolSelect').textContent = labels[tool] ?? '选择';
  for (const button of document.querySelectorAll('[data-select]')) {
    button.setAttribute('aria-checked', String(button.dataset.select === tool || (tool === 'click' && button.dataset.select === 'click')));
  }
  $('#selectLayer').style.pointerEvents = tool === 'click' ? 'none' : 'auto';
  $('#selectLayer').style.cursor = tool === 'click' ? '' : 'crosshair';
  if (tool === 'click') {
    $('#marquee').hidden = true;
    $('#lassoSvg').hidden = true;
  }
  closeMenus();
}

function closeMenus() {
  $('#selectMenu').hidden = true;
  $('#opMenu').hidden = true;
  $('#toolSelect').setAttribute('aria-expanded', 'false');
  $('#toolOp').setAttribute('aria-expanded', 'false');
}

// ---------- 框选 / 套索 ----------
let selecting = null;
function layerPoint(event) {
  const rect = $('#selectLayer').getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}
function bindSelectLayer() {
  const layer = $('#selectLayer');
  on(layer, 'pointerdown', event => {
    if (state.tool === 'click' || event.button !== 0) return;
    event.preventDefault();
    const start = layerPoint(event);
    selecting = { start, path: [start], pointerId: event.pointerId };
    try { layer.setPointerCapture(event.pointerId); } catch { /* 忽略 */ }
    if (state.tool === 'marquee') {
      const box = $('#marquee');
      box.hidden = false;
      box.style.left = `${start.x}px`;
      box.style.top = `${start.y}px`;
      box.style.width = '0px';
      box.style.height = '0px';
    } else {
      $('#lassoSvg').hidden = false;
      $('#lassoPath').setAttribute('points', `${start.x},${start.y}`);
    }
  });
  on(layer, 'pointermove', event => {
    if (!selecting) return;
    const point = layerPoint(event);
    if (state.tool === 'marquee') {
      const box = $('#marquee');
      box.style.left = `${Math.min(selecting.start.x, point.x)}px`;
      box.style.top = `${Math.min(selecting.start.y, point.y)}px`;
      box.style.width = `${Math.abs(point.x - selecting.start.x)}px`;
      box.style.height = `${Math.abs(point.y - selecting.start.y)}px`;
    } else {
      selecting.path.push(point);
      $('#lassoPath').setAttribute('points', selecting.path.map(p => `${p.x},${p.y}`).join(' '));
    }
  });
  const finish = event => {
    if (!selecting) return;
    const done = selecting;
    selecting = null;
    $('#marquee').hidden = true;
    $('#lassoSvg').hidden = true;
    const rect = $('#selectLayer').getBoundingClientRect();
    if (state.tool === 'marquee') {
      const end = layerPoint(event);
      const box = {
        x1: rect.left + Math.min(done.start.x, end.x), y1: rect.top + Math.min(done.start.y, end.y),
        x2: rect.left + Math.max(done.start.x, end.x), y2: rect.top + Math.max(done.start.y, end.y),
      };
      if (box.x2 - box.x1 < 6 && box.y2 - box.y1 < 6) return;
      selectBy(() => state.map?.pickInRect(box) ?? []);
    } else {
      if (done.path.length < 4) return;
      const polygon = done.path.map(p => ({ x: rect.left + p.x, y: rect.top + p.y }));
      selectBy(() => state.map?.pickInPolygon(polygon) ?? []);
    }
  };
  on(layer, 'pointerup', finish);
  on(layer, 'pointercancel', () => {
    selecting = null;
    $('#marquee').hidden = true;
    $('#lassoSvg').hidden = true;
  });
}

// ---------- 操作 ----------
function alignSelection() {
  const points = selectedPoints();
  if (points.length < 2) { toast('至少选中两个才谈得上对齐'); return; }
  const mx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const mz = points.reduce((sum, p) => sum + p.z, 0) / points.length;
  let sxx = 0, sxz = 0, szz = 0;
  for (const p of points) {
    const ax = p.x - mx, az = p.z - mz;
    sxx += ax * ax; sxz += ax * az; szz += az * az;
  }
  const theta = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const ux = Math.cos(theta), uz = Math.sin(theta);
  commit(() => {
    for (const p of points) {
      const along = (p.x - mx) * ux + (p.z - mz) * uz;
      p.x = Number((mx + ux * along).toFixed(2));
      p.z = Number((mz + uz * along).toFixed(2));
      state.pending.add(p.id);
    }
  });
  toast(`已把 ${points.length} 项对齐成一条线`);
}

function deleteSelection() {
  const ids = [...state.selection];
  if (!ids.length) { toast('还没选中东西'); return; }
  commit(() => {
    state.placements = state.placements.filter(point => !state.selection.has(point.id));
    for (const id of ids) state.pending.delete(id);
    state.selection = new Set();
  });
  setStatus(`已删除 ${ids.length} 项 · Ctrl+Z 可以撤回来`);
  toast(`已删除 ${ids.length} 项 · Ctrl+Z 可撤销`);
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
    // 模型库单独取一次；取不到也别耽误投放，只是「其他」这一栏会空着
    try {
      const library = await call('/models');
      state.library = library.models ?? [];
      if (library.limit) state.limit = library.limit;
    } catch (error) {
      console.warn('[投放] 模型库读取失败', error);
    }
    fillTreeSpecies();
    fillPropTypes();
    markSaved();

    state.map = createCampusMap3d($('#view'), {
      onPick: addPlacement,
      onSelect: (id, extra = {}) => {
        if (extra.additive) { toggleSelection(id); return; }
        state.selection = new Set([id]);
        syncSelection();
        setStatus(`已选中「${pointOf(id)?.name ?? ''}」· 右侧可以直接改类别和朝向`);
      },
      onStatus: text => setStatus(text),
      onReady: stats => setStat(statText(stats)),
      onMode: syncMode,
    });
    if (new URLSearchParams(location.search).has('debug')) {
      window.__map3d = state.map;
      // 调试口：验证脚本读编辑器状态用，正式访问不带 ?debug 就没有这个
      window.__editor = {
        get placements() { return state.placements; },
        get pending() { return [...state.pending]; },
        get routeId() { return state.routeId; },
        get selection() { return [...state.selection]; },
        save, refresh,
      };
    }
    state.map.setPlacements(state.placements, []);
    state.map.setTypes(state.types);
    state.map.setAnimals(state.catalog.animals ?? []);
    state.map.setLayers({ trees: true, hedges: true, lamps: true, grass: true, animals: true, placements: true });
    renderPalette();
    renderList();
    renderProps();
    syncMode('real');

    await state.map.ready;
    state.map.startFly();
    setStat(statText(state.map.stats()));
    status('就绪 · 点一下画面锁定鼠标，WASD 飞起来');
  } catch (error) {
    if (!state.token) return;
    setStatus(error.message);
    toast(error.message);
  }
}

function wire() {
  for (const button of document.querySelectorAll('.palette-tabs button')) {
    on(button, 'click', () => {
      if (state.routeId && button.dataset.kind !== 'npc') finishRoute();
      state.placing = button.dataset.kind;
      // 正在框选/套索时点类别，说明要回去投放了，工具自动切回单点
      if (state.tool !== 'click') setTool('click');
      renderPalette();
      if (state.placing === 'prop' && !state.library.length) setStatus('模型库还是空的：先上传一个 GLB，或者打开「GLB 模型库」批量导入');
    });
  }
  on($('#modeReal'), 'click', () => { closeMenus(); state.map?.setMode('real'); });
  on($('#modePlan'), 'click', () => state.map?.setMode('plan'));

  // 正射图工具条
  on($('#toolSelect'), 'click', event => {
    event.stopPropagation();
    const open = $('#selectMenu').hidden;
    closeMenus();
    $('#selectMenu').hidden = !open;
    $('#toolSelect').setAttribute('aria-expanded', String(open));
  });
  on($('#toolOp'), 'click', event => {
    event.stopPropagation();
    const open = $('#opMenu').hidden;
    closeMenus();
    $('#opMenu').hidden = !open;
    $('#toolOp').setAttribute('aria-expanded', String(open));
  });
  on(document, 'click', event => {
    if (!event.target.closest?.('#planTools')) closeMenus();
  });
  for (const button of document.querySelectorAll('[data-select]')) {
    on(button, 'click', () => {
      const action = button.dataset.select;
      if (action === 'all') selectBy(() => state.placements.map(point => point.id));
      else if (action === 'invert') selectBy(() => state.placements.filter(p => !state.selection.has(p.id)).map(p => p.id));
      else if (action === 'none') { state.selection = new Set(); syncSelection(); }
      else setTool(action);
    });
  }
  for (const button of document.querySelectorAll('[data-op]')) {
    on(button, 'click', () => {
      const action = button.dataset.op;
      if (action === 'cw') turn([...state.selection], 45);
      else if (action === 'ccw') turn([...state.selection], -45);
      else if (action === 'align') alignSelection();
      else if (action === 'delete') deleteSelection();
      closeMenus();
    });
  }

  on($('#layersBtn'), 'click', () => { $('#layers').hidden = !$('#layers').hidden; });
  for (const input of document.querySelectorAll('#layers input')) {
    on(input, 'change', () => {
      const layers = {};
      for (const item of document.querySelectorAll('#layers input')) layers[item.dataset.layer] = item.checked;
      state.map?.setLayers(layers);
    });
  }
  on($('#saveBtn'), 'click', save);
  on($('#newListBtn'), 'click', newList);
  on($('#npcFinish'), 'click', finishRoute);
  on($('#propType'), 'change', syncPropSize);
  on($('#propSize'), 'change', updatePropSize);
  on($('#propAdd'), 'click', addPropType);
  bindSelectLayer();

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
    // 画线时 Enter 一律算收尾，哪怕光标还停在面板输入框里
    if (event.key === 'Enter' && state.routeId) { event.preventDefault(); finishRoute(); return; }
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const meta = event.metaKey || event.ctrlKey;
    if (meta && event.key.toLowerCase() === 'z') { event.preventDefault(); undo(); return; }
    if (meta && event.key.toLowerCase() === 's') { event.preventDefault(); save(); return; }
    if (event.key === 'Escape') {
      if (!$('#selectMenu').hidden || !$('#opMenu').hidden) { closeMenus(); return; }
      if (state.routeId) { finishRoute(); return; }
      state.selection = new Set();
      syncSelection();
      return;
    }
    if (event.key === 'm' || event.key === 'M') { if (state.mode === 'plan') setTool('marquee'); return; }
    if (event.key === 'l' || event.key === 'L') { if (state.mode === 'plan') setTool('lasso'); return; }
    if (event.key === '[') { turn([...state.selection], -45); return; }
    if (event.key === ']') { turn([...state.selection], 45); return; }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (state.selection.size) { event.preventDefault(); deleteSelection(); }
      return;
    }
    if (event.key === 'Enter') { if (state.routeId) { event.preventDefault(); finishRoute(); } return; }
    if (event.key === '1') document.querySelector('[data-kind="tree"]').click();
    if (event.key === '2') document.querySelector('[data-kind="lamp"]').click();
    if (event.key === '3') document.querySelector('[data-kind="bicycle"]').click();
    if (event.key === '4') document.querySelector('[data-kind="scooter"]').click();
    if (event.key === '5') document.querySelector('[data-kind="npc"]').click();
    if (event.key === '6') document.querySelector('[data-kind="prop"]').click();
  });

  on(window, 'beforeunload', event => {
    if (!state.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

wire();
const urlToken = new URLSearchParams(location.search).get('t');
if (urlToken && urlToken.trim().length >= 4) {
  state.token = urlToken.trim();
  localStorage.setItem(TOKEN_KEY, state.token);
}
if (state.token) boot();
else $('#gate').hidden = false;
