// 地图投放工作台（admin-map.html 的控制层）
// 三种玩法都走同一条路：改内存里的 placements → 三维里立刻长出实体 → 最后一次性 PUT 回库。
//   自由飞行：准星投放，右键锁/松鼠标，点已有的自动选中
//   正射图：先「选择」（框选 / 套索），再「操作」（转向、对齐、删除）
import { createCampusMap3d, KINDS } from './campus-map-3d.js?v=20261215-snow6';
import { requestGlbThumb, requestObjectThumb } from './glb-thumb.js';
import { bikeModel } from './echo/bicycle-model.js';
import { makeElectricScooter } from './echo/electric-scooter.js';
import { createTrees } from './trees.js';
import { createNight } from './night.js?v=20261215-snow2';
import { makeCharacter } from './echo/character.js';
import { ACTIVITY_PROP_DEFAULTS } from './echo/campus-activities-data.mjs';

const LAMP_MODE_SIZE = 6.55; // 校园现有 905 盏路灯高度众数（437 盏为 6.55m）
/** Shift 键按下时，在 45° 倍数 ±5° 冗余范围内自动磁吸对齐 */
function snapAngle45(deg, shiftHeld) {
  const norm = ((Math.round(deg) % 360) + 360) % 360;
  if (!shiftHeld) return norm;
  const nearest = Math.round(norm / 45) * 45;
  return Math.abs(norm - nearest) <= 5 ? (nearest % 360) : norm;
}

const isLampModel = model => /灯|单臂|多球|太阳能|庭院|高低|球场|照明|lamp/i.test(model?.name || '');
const lampLibrary = () => state.library.filter(isLampModel);
const propLibrary = () => state.library.filter(m => !isLampModel(m));
const glbModelUrl = id => new URL(`./echo-api/content/models/${encodeURIComponent(id)}`, location.href).href;

const TREE_NAMES = {
  broad: '阔叶树', bush: '灌木', cherry: '樱花', crabapple: '海棠', ginkgo: '银杏',
  golden: '金叶树', maple: '枫树', plane: '法桐', willow: '柳树',
};
const TREE_COLORS = {
  broad: '#3f7d47', bush: '#5d8f44', cherry: '#e89bb4', crabapple: '#e38ca4', ginkgo: '#d8ad38',
  golden: '#cfa43a', maple: '#c85138', plane: '#5c844a', willow: '#72a35c',
};
const KIND_COLORS = {
  tree: '#237456', lamp: '#b96e09', prop: '#7a5c3e', text: '#c2410c', cat: '#a33e66',
  dog: '#8b532f', bicycle: '#276ec5', scooter: '#624ec4', npc: '#2f7d8a',
};
const KIND_ORDER = ['tree', 'lamp', 'bicycle', 'scooter', 'npc', 'prop', 'text'];
// 面板：单车和电车共用一块（同一套「成排投放」参数），其余一类一块
const PANE_OF = { bicycle: 'vehicle', scooter: 'vehicle' };
const VEHICLE_LABEL = { bicycle: '单车', scooter: '电车' };

// ---------- 摊位：内置活动设施的落点（小吃车 / 公告板 / 集市）----------
// 这几个不是 placements，而是游戏启动时按坐标程序化生成的，所以单独走 /activity-props 这条线。
const STALL_IDS = ['gate-snack', 'pg-snack', 'notice-board', 'flea-market'];
const STALL_DEFS = ACTIVITY_PROP_DEFAULTS.filter(def => STALL_IDS.includes(def.id));
let stallOverrides = {};

const stallValue = (def, key) => {
  const ov = stallOverrides[def.id] || {};
  return Number.isFinite(ov[key]) ? ov[key] : def[key];
};

async function loadStalls() {
  try {
    const data = await call('/activity-props');
    stallOverrides = data?.props || {};
  } catch (error) {
    console.warn('[摊位] 坐标读取失败', error);
    stallOverrides = {};
  }
  renderStalls();
}

function renderStalls() {
  const host = $('#stallList');
  if (!host) return;
  host.replaceChildren(...STALL_DEFS.map(def => {
    const ov = stallOverrides[def.id] || {};
    const name = ov.name || def.name;
    const card = el('div', 'stall-card');
    card.dataset.id = def.id;
    const head = el('div', 'stall-head');
    head.append(el('strong', '', name), el('em', '', def.category));
    const coords = el('div', 'stall-coords');
    const mk = (label, key, step) => {
      const label2 = el('label', '', label);
      const input = el('input');
      input.type = 'number';
      input.step = String(step);
      input.value = String(stallValue(def, key));
      input.dataset.key = key;
      label2.append(input);
      return label2;
    };
    coords.append(mk('X 坐标', 'x', 0.5), mk('Z 坐标', 'z', 0.5), mk('朝向(弧度)', 'yaw', 0.1));
    const actions = el('div', 'stall-actions');
    const saveBtn = el('button', '', '保存');
    saveBtn.type = 'button';
    saveBtn.className = 'primary';
    const resetBtn = el('button', '', '恢复默认');
    resetBtn.type = 'button';

    const markDirty = () => { card.dataset.dirty = '1'; };
    for (const input of coords.querySelectorAll('input')) on(input, 'input', markDirty);

    on(saveBtn, 'click', async () => {
      const read = key => Number(coords.querySelector(`input[data-key="${key}"]`).value);
      if (![read('x'), read('z'), read('yaw')].every(Number.isFinite)) { toast('X / Z / 朝向都要填数字'); return; }
      const payload = {
        name, sub: ov.sub ?? def.sub, color: ov.color ?? def.color,
        x: read('x'), z: read('z'), yaw: read('yaw'),
      };
      saveBtn.disabled = true;
      try {
        const saved = await call(`/activity-props/${def.id}`, 'PUT', payload);
        stallOverrides[def.id] = { ...ov, ...saved };
        delete card.dataset.dirty;
        toast(`已保存「${name}」· ${payload.x}, ${payload.z}`);
        setStatus(`摊位「${name}」已保存到 X ${payload.x} / Z ${payload.z} / 朝向 ${payload.yaw.toFixed(2)}`);
      } catch (error) {
        toast(error.message);
      } finally {
        saveBtn.disabled = false;
      }
    });

    on(resetBtn, 'click', async () => {
      resetBtn.disabled = true;
      try {
        await call(`/activity-props/${def.id}`, 'DELETE');
        delete stallOverrides[def.id];
        toast(`「${name}」已回默认位置`);
        renderStalls();
      } catch (error) {
        toast(error.message);
      } finally {
        resetBtn.disabled = false;
      }
    });

    actions.append(saveBtn, resetBtn);
    card.append(head, coords, actions);
    return card;
  }));
}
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
  sceneEdits: { trees: {}, lamps: {} }, // 校园原有树木/路灯的移动、换种、改高、删除覆盖
  sceneSelection: new Set(), // 多选中的校园原有树/灯：'tree:123' / 'lamp:45'
  library: [],              // GLB 模型库（服务器上的全集），投放时按需生成 type
  limit: 32 * 1024 * 1024,  // 单个 GLB 上限，服务端会说真话，这里只是兜底
  catalog: { animals: [], story: [], trees: [] },
  placing: 'tree',
  selectedLampModelId: null, // 路灯面板选中 GLB 路灯模型 id（空则用内置道路灯/步道灯）
  editorTool: 'select',      // select | marquee | lasso | place | eyedropper | measure
  eyedropperInfo: null,      // 吸管工具最近一次取样信息
  measureInfo: null,         // 测距尺最近一次测量与面积信息
  gridOn: false,
  gridStep: 2,
  gridSpan: 1200,
  gridOpacity: 0.32,
  gridSnap: true,
  showGridPanel: false,      // 开启/点击网格时在右侧展示网格密度与大小设置面板
  timeOfDay: 'day',          // day | dusk | night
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
  redoStack: [],             // 重做栈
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
let autoSaveTimer = 0;
let autoSaving = false;
function scheduleAutoSave() {
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    if (!state.dirty || autoSaving || !state.token) return;
    void save({ silent: true });
  }, 650);
}
function markDirty() {
  state.dirty = true;
  $('#saveBtn').disabled = false;
  const badge = $('#dirtyBadge');
  badge.className = 'badge dirty';
  badge.textContent = '自动保存中…';
  scheduleAutoSave();
}
function markSaved() {
  state.dirty = false;
  $('#saveBtn').disabled = true;
  const badge = $('#dirtyBadge');
  badge.className = 'badge saved';
  badge.textContent = '已自动保存';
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
  state.sceneEdits = {
    trees: Object.fromEntries(Object.entries(data.sceneEdits?.trees || {}).map(([k, v]) => [k, { ...v }])),
    lamps: Object.fromEntries(Object.entries(data.sceneEdits?.lamps || {}).map(([k, v]) => [k, { ...v }])),
  };
  if (data.catalog) state.catalog = { ...state.catalog, ...data.catalog };
}

const pointOf = id => state.placements.find(point => point.id === id) || null;
const selectedPoints = () => [...state.selection].map(pointOf).filter(Boolean);
const countOfKind = kind => state.placements.filter(point => point.kind === kind).length;
const sceneKey = (kind, idx) => `${kind}:${idx}`;
function parseSceneKey(key) {
  const [kind, raw] = String(key).split(':');
  return { kind, idx: Number(raw) };
}
function selectedSceneItems() {
  const out = [];
  for (const key of state.sceneSelection) {
    const { kind, idx } = parseSceneKey(key);
    const item = kind === 'tree' ? state.map?.getBaseTree?.(idx) : state.map?.getBaseLamp?.(idx);
    if (item) out.push({ kind, ...item });
  }
  return out;
}

// ---------- 撤销 / 重做 ----------
function cloneSceneEdits(src = state.sceneEdits) {
  return {
    trees: Object.fromEntries(Object.entries(src?.trees || {}).map(([k, v]) => [k, { ...v }])),
    lamps: Object.fromEntries(Object.entries(src?.lamps || {}).map(([k, v]) => [k, { ...v }])),
  };
}
function snapshot() {
  return {
    placements: state.placements.map(point => ({
      ...point,
      ...(point.path ? { path: point.path.map(node => ({ ...node })) } : {}),
    })),
    types: state.types.map(type => ({ ...type })),
    sceneEdits: cloneSceneEdits(),
    sceneSelection: [...state.sceneSelection],
    selection: [...state.selection],
    pending: [...state.pending],
  };
}
function restoreSnapshot(snap) {
  state.placements = snap.placements;
  state.types = snap.types;
  state.sceneEdits = cloneSceneEdits(snap.sceneEdits);
  state.sceneSelection = new Set(snap.sceneSelection || []);
  state.selection = new Set(snap.selection);
  state.pending = new Set(snap.pending);
}
/** 任何会改数据的动作都从这里过：先拍快照，再动，再刷新 */
function commit(mutate) {
  state.history.push(snapshot());
  if (state.history.length > 80) state.history.shift();
  state.redoStack.length = 0;
  mutate();
  markDirty();
  refresh();
}
function undo() {
  const previous = state.history.pop();
  if (!previous) { toast('没有可撤销的操作'); return; }
  state.redoStack.push(snapshot());
  if (state.redoStack.length > 80) state.redoStack.shift();
  restoreSnapshot(previous);
  markDirty();
  refresh();
  toast('已撤销 · Ctrl+Y 可重做');
}
function redo() {
  const next = state.redoStack.pop();
  if (!next) { toast('没有可重做的操作'); return; }
  state.history.push(snapshot());
  restoreSnapshot(next);
  markDirty();
  refresh();
  toast('已重做');
}

// ---------- 专业工具栏 / 坐标轴 Gizmo ----------
const TOD_LABEL = { day: '白天', dusk: '黄昏', night: '夜晚' };
function syncToolbar() {
  for (const btn of document.querySelectorAll('[data-etool]')) {
    const et = btn.dataset.etool;
    const pressed = et === 'marquee'
      ? (state.editorTool === 'marquee' || state.editorTool === 'lasso')
      : et === state.editorTool;
    btn.setAttribute('aria-pressed', String(pressed));
  }
  const selBtn = $('#toolSelectBtn');
  if (selBtn) {
    selBtn.innerHTML = state.mode === 'plan' ? '移动 <kbd>V</kbd>' : '移动选择 <kbd>V</kbd>';
  }
  const mqBtn = $('#toolMarqueeBtn');
  if (mqBtn) {
    mqBtn.innerHTML = state.editorTool === 'lasso' ? '套索 <kbd>M</kbd>' : '框选 <kbd>M</kbd>';
  }
  const gridBtn = $('#gridBtn');
  if (gridBtn) gridBtn.classList.toggle('on', state.gridOn);
  const undoBtn = $('#undoBtn');
  if (undoBtn) undoBtn.disabled = state.history.length === 0;
  const redoBtn = $('#redoBtn');
  if (redoBtn) redoBtn.disabled = state.redoStack.length === 0;
  const hasAny = state.selection.size > 0 || state.sceneSelection.size > 0;
  const dupBtn = $('#dupBtn');
  if (dupBtn) dupBtn.disabled = !hasAny;
  const focusBtn = $('#focusBtn');
  if (focusBtn) focusBtn.disabled = !hasAny;
  const todBtn = $('#todBtn');
  if (todBtn) {
    todBtn.textContent = TOD_LABEL[state.timeOfDay] || '白天';
    todBtn.classList.toggle('on', state.timeOfDay !== 'day');
  }
}

function setEditorTool(next) {
  state.editorTool = next || 'select';
  state.showGridPanel = false;
  state.map?.setEditorTool?.(state.editorTool);
  if (state.editorTool !== 'measure') {
    state.measureInfo = null;
    const mr = $('#measureReadout');
    if (mr) mr.hidden = true;
  }
  syncToolbar();
  renderProps();
  const hints = {
    select: state.mode === 'plan'
      ? '正射移动模式 · 左键拖动平移（空格+左键 / 中键随时平移）；按 M 切换框选/套索'
      : '移动选择模式 · 左键点选/框选，按住 X/Y/Z/Q/R 滑动变换松开即固定，右键锁鼠标移视角',
    marquee: '矩形框选模式 · 左键拖动框选多选（再按 M 切到自由套索）',
    lasso: '自由套索模式 · 左键拖动圈选多选（再按 M 切回矩形框选）',
    place: '投放模式 · 左键点击地图投放左侧所选类别（按 V 切回移动选择）',
    eyedropper: '吸管工具 · 点击任意树木、路灯或模型，右侧查看详细属性与一键同款投放',
    measure: '测距尺 · 点击测距；按住 ⌘/Shift 连续多点，点绿色起点闭合计算多边形周长与面积',
  };
  setStatus(hints[state.editorTool] || '');
}

function applyGrid() {
  state.map?.setGrid?.({
    on: state.gridOn,
    step: state.gridStep,
    span: state.gridSpan,
    opacity: state.gridOpacity,
    snap: state.gridSnap,
  });
  const sel = $('#gridStep');
  if (sel && [...sel.options].some(o => Number(o.value) === state.gridStep)) sel.value = String(state.gridStep);
  syncToolbar();
}

function toggleGrid() {
  state.gridOn = !state.gridOn;
  state.showGridPanel = state.gridOn;
  applyGrid();
  renderProps();
  toast(state.gridOn ? `网格已开启（${state.gridStep}m · 右侧可调密度与格子大小）` : '网格已关闭');
}

function cycleTimeOfDay() {
  const order = ['day', 'dusk', 'night'];
  state.timeOfDay = order[(order.indexOf(state.timeOfDay) + 1) % order.length];
  state.map?.setTimeOfDay?.(state.timeOfDay);
  syncToolbar();
  toast(`光照已切换为：${TOD_LABEL[state.timeOfDay]}`);
}

function syncGizmo() {
  if (!state.map?.setGizmoTarget) return;
  const sceneItems = selectedSceneItems();
  state.map.setSceneHighlights?.(sceneItems);
  const pts = selectedPoints();
  const coords = [...pts.map(p => ({ x: p.x, z: p.z })), ...sceneItems.map(s => ({ x: s.x, z: s.z }))];
  if (!coords.length) {
    state.map.setGizmoTarget(null);
    return;
  }
  const cx = coords.reduce((s, c) => s + c.x, 0) / coords.length;
  const cz = coords.reduce((s, c) => s + c.z, 0) / coords.length;
  state.map.setGizmoTarget({ kind: 'selection', x: cx, z: cz, count: coords.length });
}

function focusSelected() {
  const sceneItems = selectedSceneItems();
  const pts = selectedPoints();
  const coords = [...pts.map(p => ({ x: p.x, z: p.z })), ...sceneItems.map(s => ({ x: s.x, z: s.z }))];
  if (!coords.length) { toast('请先选中一个对象'); return; }
  const mx = coords.reduce((s, p) => s + p.x, 0) / coords.length;
  const mz = coords.reduce((s, p) => s + p.z, 0) / coords.length;
  state.map?.focus?.(mx, mz, coords.length > 1 ? 65 : 36);
}

function duplicateSelected() {
  const sceneItems = selectedSceneItems();
  const pts = selectedPoints();
  if (!pts.length && !sceneItems.length) { toast('请先选中要复制的对象'); return; }
  const clones = [];
  commit(() => {
    for (const item of sceneItems) {
      const base = {
        id: `placement-${crypto.randomUUID()}`,
        kind: item.kind,
        x: Number((item.x + 2).toFixed(2)),
        z: Number(item.z.toFixed(2)),
        bearing: Math.round(item.bearing || 0) % 360,
        name: item.kind === 'tree'
          ? `${TREE_NAMES[item.species] ?? item.species} ${countOfKind('tree') + 1}`
          : `${item.type === 'path' ? '步道灯' : '道路灯'} ${countOfKind('lamp') + 1}`,
        ...(item.kind === 'tree' ? { species: item.species || 'broad' } : { variant: item.type === 'path' ? 'path' : 'street' }),
      };
      state.placements.push(base);
      state.pending.add(base.id);
      clones.push(base.id);
    }
    for (const p of pts) {
      const copy = {
        ...p,
        id: `placement-${crypto.randomUUID()}`,
        x: Number((p.x + 2).toFixed(2)),
        name: `${p.name || '复制'} 副本`.slice(0, 36),
        ...(p.path ? { path: p.path.map(n => ({ x: Number((n.x + 2).toFixed(2)), z: n.z })) } : {}),
      };
      state.placements.push(copy);
      state.pending.add(copy.id);
      clones.push(copy.id);
    }
    state.sceneSelection = new Set();
    state.selection = new Set(clones);
  });
  toast(`已复制 ${clones.length} 项（已沿 X 轴偏移 +2m）`);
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
    const isVehTab = button.dataset.kind === 'bicycle' && (state.placing === 'bicycle' || state.placing === 'scooter');
    button.setAttribute('aria-pressed', String(isVehTab || button.dataset.kind === state.placing));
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
    renderVehicleGrid();
  }
  $('#npcFinish').disabled = !state.routeId;
  // 摊位页签不改三维的投放状态，免得在地图上点一下就多出一个「摊位」点位
  state.map?.setPlacing(state.placing === 'stall' ? null : state.placing);
}

function svgThumb(svgInner, bg = '#f3ede1') {
  const wrap = el('div', 'thumb-pic');
  wrap.style.background = bg;
  wrap.innerHTML = `<svg viewBox="0 0 48 48" width="38" height="38" fill="none">${svgInner}</svg>`;
  return wrap;
}

function fillTreeSpecies() {
  const select = $('#treeSpecies');
  const list = state.catalog.trees?.length ? state.catalog.trees : Object.keys(TREE_NAMES);
  const previous = select.value || list[0];
  select.replaceChildren(...list.map(name => {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = TREE_NAMES[name] ?? name;
    return option;
  }));
  if (list.includes(previous)) select.value = previous;
  renderTreeGrid();
}

function renderTreeGrid() {
  const host = $('#treeGrid');
  if (!host) return;
  const select = $('#treeSpecies');
  const list = state.catalog.trees?.length ? state.catalog.trees : Object.keys(TREE_NAMES);
  const cur = select.value || list[0];
  host.replaceChildren(...list.map(name => {
    const color = TREE_COLORS[name] || '#3f7d47';
    const card = el('button', 'thumb-card');
    card.type = 'button';
    card.setAttribute('aria-pressed', String(name === cur));
    const pic = svgThumb(`<rect x="21.5" y="26" width="5" height="15" rx="2" fill="#7c5b3e"/><circle cx="24" cy="19" r="12" fill="${color}"/>`);
    requestObjectThumb(`builtin-tree-${name}`, () => {
      const t = createTrees({ species: [name], trees: [[0, 0, 0, 5, name === 'bush' ? 1.8 : 7.5, 0, 0, 0]] }, () => 0);
      t.setSeason('summer', 0, false, 0);
      t.setQuality(1);
      t.update({ x: 0, y: 2, z: 10 });
      return t.group;
    }, dataUrl => {
      const img = document.createElement('img');
      img.src = dataUrl;
      img.alt = TREE_NAMES[name] ?? name;
      pic.replaceChildren(img);
    }, { dispose: true });
    card.append(pic, el('span', 'thumb-name', TREE_NAMES[name] ?? name));
    on(card, 'click', () => {
      select.value = name;
      renderTreeGrid();
      setEditorTool('place');
    });
    return card;
  }));
}

function renderLampGrid() {
  const host = $('#lampGrid');
  if (!host) return;
  const select = $('#lampVariant');
  const curBuiltIn = state.selectedLampModelId ? '' : (select.value || 'street');
  const builtIns = [
    { value: 'street', label: '道路灯 6.5m', height: 6.55 },
    { value: 'path', label: '步道灯 3.4m', height: 3.4 },
  ];
  const cards = builtIns.map(it => {
    const card = el('button', 'thumb-card');
    card.type = 'button';
    card.setAttribute('aria-pressed', String(it.value === curBuiltIn));
    const pic = svgThumb('<rect x="22" y="10" width="4" height="30" rx="1.5" fill="#9ca3af"/>');
    requestObjectThumb(`builtin-lamp-${it.value}`, () => {
      const n = createNight({ lamps: [[0, 0, 0, -1, it.value, it.height]] }, () => 0, { lampGround: () => 0 });
      n.setQuality(0);
      n.setWeight(1);
      return n.group;
    }, dataUrl => {
      const img = document.createElement('img');
      img.src = dataUrl;
      img.alt = it.label;
      pic.replaceChildren(img);
    }, { dispose: true });
    card.append(pic, el('span', 'thumb-name', it.label));
    on(card, 'click', () => {
      state.selectedLampModelId = null;
      select.value = it.value;
      renderLampGrid();
      setEditorTool('place');
    });
    return card;
  });
  for (const model of lampLibrary()) {
    const card = el('button', 'thumb-card');
    card.type = 'button';
    card.title = `${model.name} · ${model.size ?? 6}m`;
    card.setAttribute('aria-pressed', String(state.selectedLampModelId === model.id));
    const pic = svgThumb('<rect x="22" y="10" width="4" height="30" rx="1.5" fill="#9ca3af"/>');
    card.append(pic, el('span', 'thumb-name', model.name || '路灯'));
    requestGlbThumb(model.id, glbModelUrl(model.id), dataUrl => {
      const img = document.createElement('img');
      img.src = dataUrl;
      img.alt = model.name || '';
      pic.replaceChildren(img);
    });
    on(card, 'click', () => {
      state.selectedLampModelId = model.id;
      renderLampGrid();
      setEditorTool('place');
    });
    cards.push(card);
  }
  host.replaceChildren(...cards);
}

function renderVehicleGrid() {
  const host = $('#vehicleGrid');
  if (!host) return;
  const curCount = Number($('#rowCount').value) || 4;
  const presets = [
    { kind: 'bicycle', n: 1, label: '单车 · 单辆' },
    { kind: 'bicycle', n: 4, label: '单车 ×4 排' },
    { kind: 'bicycle', n: 6, label: '单车 ×6 排' },
    { kind: 'bicycle', n: 10, label: '单车 ×10 排' },
    { kind: 'scooter', n: 1, label: '电车 · 单辆' },
    { kind: 'scooter', n: 4, label: '电车 ×4 排' },
    { kind: 'scooter', n: 6, label: '电车 ×6 排' },
    { kind: 'scooter', n: 10, label: '电车 ×10 排' },
  ];
  host.replaceChildren(...presets.map(p => {
    const isScooter = p.kind === 'scooter';
    const thumbKey = isScooter ? 'builtin-scooter' : 'builtin-bicycle';
    const card = el('button', 'thumb-card');
    card.type = 'button';
    card.setAttribute('aria-pressed', String(state.placing === p.kind && curCount === p.n));
    const pic = svgThumb('<circle cx="24" cy="24" r="10" stroke="#9ca3af" stroke-width="2"/>');
    requestObjectThumb(thumbKey, () => (isScooter ? makeElectricScooter() : bikeModel()), dataUrl => {
      const img = document.createElement('img');
      img.src = dataUrl;
      img.alt = p.label;
      pic.replaceChildren(img);
    });
    card.append(pic, el('span', 'thumb-name', p.label));
    on(card, 'click', () => {
      state.placing = p.kind;
      $('#rowCount').value = String(p.n);
      $('#rowGap').value = isScooter ? '1.03' : '0.75';
      renderPalette();
      setEditorTool('place');
    });
    return card;
  }));
}

function renderNpcGrid() {
  const host = $('#npcGrid');
  if (!host) return;
  const presets = [
    { name: '巡逻保安', speed: 1.2, loop: 'loop', style: 1, backpack: false, colors: { coat: 0x264673, pants: 0x1f2937, hair: 0x1e1a17 } },
    { name: '散步同学', speed: 1.0, loop: 'pingpong', style: 0, backpack: true, colors: { coat: 0x2f7d6d, pants: 0x3b4856, hair: 0x2b211b } },
    { name: '校园跑者', speed: 2.8, loop: 'loop', style: 2, backpack: false, colors: { coat: 0xd95f38, pants: 0x272c30, hair: 0x241d18 } },
    { name: '志愿导览', speed: 0.6, loop: 'once', style: 3, backpack: true, colors: { coat: 0x7c4dff, pants: 0x374151, hair: 0x2a201a } },
  ];
  const cur = $('#npcName').value.trim();
  host.replaceChildren(...presets.map((p, idx) => {
    const card = el('button', 'thumb-card');
    card.type = 'button';
    card.setAttribute('aria-pressed', String(cur === p.name));
    const pic = svgThumb('<circle cx="24" cy="14" r="6" fill="#9ca3af"/><path d="M14 38 C14 27 34 27 34 38" fill="#9ca3af"/>');
    requestObjectThumb(`builtin-npc-${idx}`, () => makeCharacter(p.colors, p.style, { backpack: p.backpack }).root, dataUrl => {
      const img = document.createElement('img');
      img.src = dataUrl;
      img.alt = p.name;
      pic.replaceChildren(img);
    }, { dispose: true });
    card.append(pic, el('span', 'thumb-name', p.name));
    on(card, 'click', () => {
      $('#npcName').value = p.name;
      $('#npcSpeed').value = String(p.speed);
      $('#npcLoop').value = p.loop;
      renderNpcGrid();
      setEditorTool('place');
    });
    return card;
  }));
}

function renderPropGrid() {
  const host = $('#propGrid');
  if (!host) return;
  const select = $('#propType');
  const propsOnly = propLibrary();
  const cur = select.value;
  if (!propsOnly.length) {
    host.replaceChildren(el('p', 'empty', '模型库暂无非路灯模型（路灯已归类到「路灯」标签页）'));
    return;
  }
  host.replaceChildren(...propsOnly.map(model => {
    const card = el('button', 'thumb-card');
    card.type = 'button';
    card.title = `${model.name} · ${model.size ?? 2}m`;
    card.setAttribute('aria-pressed', String(model.id === cur));
    const pic = svgThumb('<path d="M24 8 L38 16 L38 32 L24 40 L10 32 L10 16 Z" fill="#e6dbc9" stroke="#b9853a" stroke-width="2"/>');
    card.append(pic, el('span', 'thumb-name', model.name || '未命名'));
    requestGlbThumb(model.id, glbModelUrl(model.id), dataUrl => {
      const img = document.createElement('img');
      img.src = dataUrl;
      img.alt = model.name || '';
      pic.replaceChildren(img);
    });
    on(card, 'click', () => {
      select.value = model.id;
      syncPropSize();
      renderPropGrid();
      setEditorTool('place');
    });
    return card;
  }));
}

function propTypes() {
  return state.types.filter(type => type.kind === 'prop');
}

/** 模型库 → 投放类型：同一个模型按 kind 只生成一个 type，已经有了就复用 */
function ensureType(model, kind = 'prop') {
  let type = state.types.find(item => item.kind === kind && item.model === model.id);
  if (!type) {
    // 路灯统一默认使用校园路灯高度众数 6.55m
    const defaultSize = kind === 'lamp' ? LAMP_MODE_SIZE : (model.size ?? 2);
    type = { id: `type-${crypto.randomUUID()}`, kind, name: String(model.name || '模型').slice(0, 36), size: defaultSize, model: model.id };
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
  const list = propLibrary();
  const previous = selectId ?? select.value;
  const head = document.createElement('option');
  head.value = '';
  head.textContent = list.length ? '— 选一个模型 —' : '模型库暂无非路灯模型';
  select.replaceChildren(head, ...list.map(model => {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = `${model.name} · ${model.size ?? 2} m`;
    return option;
  }));
  if (list.some(model => model.id === previous)) select.value = previous;
  else if (list.length) select.value = list[0].id;
  syncPropSize();
  renderPropGrid();
  renderLampGrid();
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
  syncGizmo();
  syncToolbar();
  renderList();
  renderProps();
}

// ---------- 属性卡片 ----------
/** 高灵敏度拖拽滑条：按住左右滑动即可实时调整，双击可直接输入精确数值 */
function makeScrubPill({ tag, tagClass = 'ts', value, sensitivity = 0.08, min = -900, max = 900, decimals = 2, suffix = '', onPreview, onCommit }) {
  const pill = el('div', 'scrub-pill');
  pill.title = '按住左右拖动快速调节，双击可手输';
  const tagEl = el('span', `tag ${tagClass}`, tag);
  const valEl = el('span', 'val', `${Number(value).toFixed(decimals)}${suffix}`);
  pill.append(tagEl, valEl);
  let curVal = Number(value) || 0;
  let dragInfo = null;
  on(pill, 'pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    dragInfo = { startX: event.clientX, startVal: curVal, moved: false };
    pill.classList.add('dragging');
    try { pill.setPointerCapture(event.pointerId); } catch { /* 忽略 */ }
  });
  on(pill, 'pointermove', event => {
    if (!dragInfo) return;
    const dx = event.clientX - dragInfo.startX;
    if (Math.abs(dx) > 2) dragInfo.moved = true;
    if (!dragInfo.moved) return;
    const next = Math.min(max, Math.max(min, Number((dragInfo.startVal + dx * sensitivity).toFixed(decimals))));
    curVal = next;
    valEl.textContent = `${next.toFixed(decimals)}${suffix}`;
    onPreview?.(next);
  });
  const finish = () => {
    if (!dragInfo) return;
    const moved = dragInfo.moved;
    dragInfo = null;
    pill.classList.remove('dragging');
    if (moved) onCommit?.(curVal);
  };
  on(pill, 'pointerup', finish);
  on(pill, 'pointercancel', finish);
  on(pill, 'dblclick', () => {
    const raw = prompt(`输入 ${tag} 数值`, String(curVal));
    if (raw === null) return;
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    const next = Math.min(max, Math.max(min, Number(n.toFixed(decimals))));
    curVal = next;
    valEl.textContent = `${next.toFixed(decimals)}${suffix}`;
    onCommit?.(next);
  });
  return pill;
}

function bearingControl(point, { onLive, onDone } = {}) {
  const wrap = el('div', 'bearing');
  const dial = el('div', 'dial');
  dial.style.cursor = 'grab';
  dial.title = '按住圆盘拖动 360° 自由旋转';
  let angle = ((Number(point.bearing) || 0) % 360 + 360) % 360;

  const needle = el('span', 'needle');
  needle.style.transform = `rotate(${angle}deg)`;
  dial.append(needle, el('span', 'hub'));

  const valSpan = el('span', 'value', `${Math.round(angle)}°`);

  const radius = 24;
  for (let index = 0; index < 8; index++) {
    const tickAngle = index * 45;
    const radians = (tickAngle - 90) * Math.PI / 180;
    const tick = el('span', 'tick');
    tick.style.left = `${31 + radius * Math.cos(radians)}px`;
    tick.style.top = `${31 + radius * Math.sin(radians)}px`;
    tick.title = `${tickAngle}°`;
    tick.setAttribute('aria-pressed', String(Math.round(angle / 45) * 45 % 360 === tickAngle));
    on(tick, 'click', event => {
      event.stopPropagation();
      if (onDone) onDone(tickAngle);
      else setBearing([point.id], tickAngle);
    });
    dial.append(tick);
  }

  // 支持直接按住圆盘拖动 360° 实时旋转
  let dialDragging = false;
  const angleFromEvent = event => {
    const rect = dial.getBoundingClientRect();
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    const deg = Math.atan2(event.clientX - cx, -(event.clientY - cy)) * 180 / Math.PI;
    return snapAngle45(deg, event.shiftKey === true);
  };
  on(dial, 'pointerdown', event => {
    if (event.button !== 0 || event.target.classList.contains('tick')) return;
    event.preventDefault();
    dialDragging = true;
    dial.style.cursor = 'grabbing';
    needle.style.transition = 'none';
    try { dial.setPointerCapture(event.pointerId); } catch { /* 忽略 */ }
    angle = angleFromEvent(event);
    needle.style.transform = `rotate(${angle}deg)`;
    valSpan.textContent = `${angle}°`;
    if (onLive) onLive(angle);
    else {
      point.bearing = angle;
      state.map?.setPlacements(state.placements, [...state.selection]);
    }
  });
  on(dial, 'pointermove', event => {
    if (!dialDragging) return;
    angle = angleFromEvent(event);
    needle.style.transform = `rotate(${angle}deg)`;
    valSpan.textContent = `${angle}°`;
    if (onLive) onLive(angle);
    else {
      point.bearing = angle;
      state.map?.setPlacements(state.placements, [...state.selection]);
    }
  });
  const endDial = () => {
    if (!dialDragging) return;
    dialDragging = false;
    dial.style.cursor = 'grab';
    needle.style.transition = '';
    if (onDone) onDone(angle);
    else setBearing([point.id], angle);
  };
  on(dial, 'pointerup', endDial);
  on(dial, 'pointercancel', endDial);

  const turns = el('div', 'turns');
  const ccw = el('button', '', '↺');
  ccw.type = 'button';
  ccw.title = '逆时针 45°';
  on(ccw, 'click', () => onDone ? onDone((angle - 45 + 360) % 360) : turn([point.id], -45));
  const cw = el('button', '', '↻');
  cw.type = 'button';
  cw.title = '顺时针 45°';
  on(cw, 'click', () => onDone ? onDone((angle + 45) % 360) : turn([point.id], 45));
  turns.append(ccw, cw);

  wrap.append(dial, turns, valSpan);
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
  if (point.kind === 'bicycle' || point.kind === 'scooter' || point.kind === 'npc' || point.kind === 'text') return [];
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
  if (point.kind === 'text') card.append(textControls(point));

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

  // 高灵敏度可拖拽 XYZ 位置条（支持左右拖动，双击手输）
  const liveMove = () => {
    state.map?.setPlacements(state.placements, [...state.selection]);
    syncGizmo();
  };
  const posGrid = el('div', 'scrub-grid');
  posGrid.append(
    makeScrubPill({
      tag: 'X', tagClass: 'tx', value: point.x, sensitivity: 0.08, min: -900, max: 900,
      onPreview: v => { point.x = v; liveMove(); },
      onCommit: v => commit(() => { point.x = v; state.pending.add(point.id); }),
    }),
    makeScrubPill({
      tag: 'Y', tagClass: 'ty', value: point.yOffset || 0, sensitivity: 0.04, min: -5, max: 40,
      onPreview: v => { point.yOffset = v; liveMove(); },
      onCommit: v => commit(() => { point.yOffset = v; state.pending.add(point.id); }),
    }),
    makeScrubPill({
      tag: 'Z', tagClass: 'tz', value: point.z, sensitivity: 0.08, min: -850, max: 750,
      onPreview: v => { point.z = v; liveMove(); },
      onCommit: v => commit(() => { point.z = v; state.pending.add(point.id); }),
    }),
  );
  card.append(posGrid);

  // 缩放与长宽比（按 T 也可鼠标滑动缩放）
  if (point.kind === 'prop' || point.kind === 'text') {
    const scaleGrid = el('div', 'scrub-grid');
    scaleGrid.append(
      makeScrubPill({
        tag: '缩放', tagClass: 'ts', value: point.scale || 1, sensitivity: 0.015, min: 0.1, max: 10, decimals: 2, suffix: 'x',
        onPreview: v => { point.scale = v; liveMove(); },
        onCommit: v => commit(() => { point.scale = v; state.pending.add(point.id); }),
      }),
      makeScrubPill({
        tag: '宽', tagClass: 'tx', value: point.aspectX || 1, sensitivity: 0.012, min: 0.2, max: 5, decimals: 2,
        onPreview: v => { point.aspectX = v; liveMove(); },
        onCommit: v => commit(() => { point.aspectX = v; state.pending.add(point.id); }),
      }),
      makeScrubPill({
        tag: '高', tagClass: 'ty', value: point.aspectY || 1, sensitivity: 0.012, min: 0.2, max: 5, decimals: 2,
        onPreview: v => { point.aspectY = v; liveMove(); },
        onCommit: v => commit(() => { point.aspectY = v; state.pending.add(point.id); }),
      }),
    );
    card.append(scaleGrid);
    if (point.kind === 'prop') {
      const zRow = el('div', 'btn-row');
      zRow.append(
        makeScrubPill({
          tag: '深Z', tagClass: 'tz', value: point.aspectZ || 1, sensitivity: 0.012, min: 0.2, max: 5, decimals: 2,
          onPreview: v => { point.aspectZ = v; liveMove(); },
          onCommit: v => commit(() => { point.aspectZ = v; state.pending.add(point.id); }),
        }),
        (() => {
          const reset = el('button', 'subbtn', '重置 1:1');
          reset.type = 'button';
          on(reset, 'click', () => commit(() => {
            delete point.scale; delete point.aspectX; delete point.aspectY; delete point.aspectZ; delete point.yOffset;
            state.pending.add(point.id);
          }));
          return reset;
        })(),
      );
      card.append(zRow);
    }
  }

  const quickRow = el('div', 'btn-row');
  const dupBtn = el('button', 'subbtn', '复制 (⌘D)');
  dupBtn.type = 'button';
  on(dupBtn, 'click', () => { state.selection = new Set([point.id]); duplicateSelected(); });
  const focusBtn = el('button', 'subbtn', '聚焦 (F)');
  focusBtn.type = 'button';
  on(focusBtn, 'click', () => state.map?.focus?.(point.x, point.z, 36));
  quickRow.append(dupBtn, focusBtn);
  card.append(quickRow);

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

function textControls(point) {
  const wrap = el('div');
  wrap.style.display = 'grid';
  wrap.style.gap = '6px';

  const txtField = el('label');
  txtField.append(el('span', '', '贴字内容'));
  const txtInput = el('input');
  txtInput.maxLength = 60;
  txtInput.value = point.text || point.name || '';
  on(txtInput, 'change', () => {
    const val = txtInput.value.trim().slice(0, 60);
    if (!val) return;
    commit(() => { point.text = val; point.name = val.slice(0, 36); state.pending.add(point.id); });
  });
  txtField.append(txtInput);
  wrap.append(txtField);

  const row1 = el('div', 'row');
  const dirField = el('label');
  dirField.append(el('span', '', '方向'));
  const dirSel = document.createElement('select');
  fillSelect(dirSel, [{ value: 'h', label: '横排' }, { value: 'v', label: '竖排' }], point.direction || 'h');
  on(dirSel, 'change', () => commit(() => { point.direction = dirSel.value; state.pending.add(point.id); }));
  dirField.append(dirSel);

  const bgField = el('label');
  bgField.append(el('span', '', '底板'));
  const bgSel = document.createElement('select');
  fillSelect(bgSel, [{ value: 'none', label: '透明' }, { value: 'dark', label: '深底' }, { value: 'light', label: '暖白' }], point.bg || 'none');
  on(bgSel, 'change', () => commit(() => { point.bg = bgSel.value; state.pending.add(point.id); }));
  bgField.append(bgSel);
  row1.append(dirField, bgField);
  wrap.append(row1);

  const row2 = el('div', 'row');
  const colField = el('label');
  colField.append(el('span', '', '颜色'));
  const colInput = el('input');
  colInput.type = 'color';
  colInput.style.padding = '2px 4px';
  colInput.value = point.color || '#ffffff';
  on(colInput, 'change', () => commit(() => { point.color = colInput.value; state.pending.add(point.id); }));
  colField.append(colInput);

  const sizeField = el('label');
  sizeField.append(el('span', '', '字号(米)'));
  const sizeInput = el('input');
  sizeInput.type = 'number'; sizeInput.min = '0.3'; sizeInput.max = '15'; sizeInput.step = '0.2';
  sizeInput.value = String(Number(point.fontSize) || 1.6);
  on(sizeInput, 'change', () => {
    const v = Number(sizeInput.value);
    if (v >= 0.3 && v <= 15) commit(() => { point.fontSize = v; state.pending.add(point.id); });
  });
  sizeField.append(sizeInput);
  row2.append(colField, sizeField);
  wrap.append(row2);
  return wrap;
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
  bearingField.append(el('span', '', points.every(p => VEHICLE_LABEL[p.kind]) ? '整排旋转（首车朝向°）' : '统一朝向（度）'));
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

// ---------- 校园原有树木 / 路灯编辑 ----------
function updateSceneItem(kind, idx, patch) {
  const bucketKey = kind === 'tree' ? 'trees' : 'lamps';
  const key = String(idx);
  commit(() => {
    const prev = state.sceneEdits[bucketKey][key] || {};
    state.sceneEdits[bucketKey][key] = { ...prev, ...patch };
  });
}

function deleteSceneItem(kind, idx) {
  const bucketKey = kind === 'tree' ? 'trees' : 'lamps';
  const key = String(idx);
  commit(() => {
    state.sceneEdits[bucketKey][key] = { ...(state.sceneEdits[bucketKey][key] || {}), deleted: true };
    state.sceneSelection.delete(sceneKey(kind, idx));
  });
  toast(`已隐藏校园原有${kind === 'tree' ? '树木' : '路灯'} #${idx} · Ctrl+Z 可撤销`);
}

function deleteAllSelected() {
  const pIds = [...state.selection];
  const sKeys = [...state.sceneSelection];
  if (!pIds.length && !sKeys.length) { toast('还没选中东西'); return; }
  commit(() => {
    if (pIds.length) {
      state.placements = state.placements.filter(point => !state.selection.has(point.id));
      for (const id of pIds) state.pending.delete(id);
      state.selection = new Set();
    }
    for (const sk of sKeys) {
      const { kind, idx } = parseSceneKey(sk);
      const bkey = kind === 'tree' ? 'trees' : 'lamps';
      state.sceneEdits[bkey][String(idx)] = { ...(state.sceneEdits[bkey][String(idx)] || {}), deleted: true };
    }
    state.sceneSelection = new Set();
  });
  const total = pIds.length + sKeys.length;
  setStatus(`已删除 ${total} 项 · Ctrl+Z 可以撤回来`);
  toast(`已删除 ${total} 项 · Ctrl+Z 可撤销`);
}

function resetSceneItem(kind, idx) {
  const bucketKey = kind === 'tree' ? 'trees' : 'lamps';
  const key = String(idx);
  if (!state.sceneEdits[bucketKey][key]) return;
  commit(() => {
    delete state.sceneEdits[bucketKey][key];
  });
  toast(`已恢复默认属性 · #${idx}`);
}

function sceneCard(target) {
  const { kind, idx } = target;
  const item = kind === 'tree' ? state.map?.getBaseTree?.(idx) : state.map?.getBaseLamp?.(idx);
  if (!item) return el('p', 'props-empty', '该原有对象已被隐藏或不存在。');

  const bucketKey = kind === 'tree' ? 'trees' : 'lamps';
  const edited = Boolean(state.sceneEdits[bucketKey][String(idx)]);

  const card = el('div', 'card');
  const head = el('div', 'card-head');
  const dot = el('span', 'dot');
  dot.style.background = KIND_COLORS[kind] ?? '#237456';
  head.append(dot, el('strong', '', kind === 'tree' ? `原有树木 #${idx}` : `原有路灯 #${idx}`));
  if (edited) head.append(el('span', 'scene-tag', '已修改'));
  const close = el('button', 'close', '×');
  close.type = 'button';
  close.title = '取消选中';
  on(close, 'click', () => { state.sceneSelection.delete(sceneKey(kind, idx)); syncSelection(); });
  head.append(close);
  card.append(head);

  card.append(el('p', 'tip', '拖动 <b>红 X / 蓝 Z / 金盘</b> 平移，拖动 <b>青环</b> 绕轴旋转，保存后游戏端同步生效。'));

  if (kind === 'tree') {
    const spField = el('label');
    spField.append(el('span', '', '树种'));
    const spSelect = document.createElement('select');
    const speciesList = (state.catalog.trees?.length ? state.catalog.trees : Object.keys(TREE_NAMES))
      .map(name => ({ value: name, label: TREE_NAMES[name] ?? name }));
    fillSelect(spSelect, speciesList, item.species || 'broad');
    on(spSelect, 'change', () => updateSceneItem('tree', idx, { species: spSelect.value }));
    spField.append(spSelect);
    card.append(spField);
  } else {
    const typeField = el('label');
    typeField.append(el('span', '', '灯型'));
    const typeSelect = document.createElement('select');
    fillSelect(typeSelect, [
      { value: 'street', label: '道路灯 6.5m' },
      { value: 'path', label: '步道灯 3.4m' },
    ], item.type === 'path' ? 'path' : 'street');
    on(typeSelect, 'change', () => updateSceneItem('lamp', idx, { type: typeSelect.value }));
    typeField.append(typeSelect);
    card.append(typeField);
  }

  // 旋转圆盘（拖动 360° 实时旋转）
  card.append(bearingControl({ id: `scene:${idx}`, bearing: item.bearing || 0 }, {
    onLive: deg => {
      const k = String(idx);
      state.sceneEdits[bucketKey][k] = { ...(state.sceneEdits[bucketKey][k] || {}), bearing: deg };
      state.map?.setSceneEdits?.(state.sceneEdits);
    },
    onDone: deg => updateSceneItem(kind, idx, { bearing: deg }),
  }));

  // 高灵敏度可拖拽 X / 高(Y) / Z 滑条
  const liveScene = patch => {
    const k = String(idx);
    state.sceneEdits[bucketKey][k] = { ...(state.sceneEdits[bucketKey][k] || {}), ...patch };
    state.map?.setSceneEdits?.(state.sceneEdits);
    syncGizmo();
  };
  const posGrid = el('div', 'scrub-grid');
  posGrid.append(
    makeScrubPill({
      tag: 'X', tagClass: 'tx', value: item.x, sensitivity: 0.08, min: -900, max: 900,
      onPreview: v => liveScene({ x: v }),
      onCommit: v => updateSceneItem(kind, idx, { x: v }),
    }),
    kind === 'tree'
      ? makeScrubPill({
        tag: '高', tagClass: 'ty', value: item.height || 7, sensitivity: 0.05, min: 1, max: 28, decimals: 1, suffix: 'm',
        onPreview: v => liveScene({ height: v }),
        onCommit: v => updateSceneItem('tree', idx, { height: v }),
      })
      : makeScrubPill({
        tag: 'Y', tagClass: 'ty', value: 0, sensitivity: 0.05, min: 0, max: 0, decimals: 1,
        onPreview: () => {}, onCommit: () => {},
      }),
    makeScrubPill({
      tag: 'Z', tagClass: 'tz', value: item.z, sensitivity: 0.08, min: -700, max: 700,
      onPreview: v => liveScene({ z: v }),
      onCommit: v => updateSceneItem(kind, idx, { z: v }),
    }),
  );
  card.append(posGrid);

  const actRow = el('div', 'btn-row');
  const dupBtn = el('button', 'subbtn', '复制为新投放');
  dupBtn.type = 'button';
  on(dupBtn, 'click', duplicateSelected);
  const focusBtn = el('button', 'subbtn', '聚焦 (F)');
  focusBtn.type = 'button';
  on(focusBtn, 'click', focusSelected);
  actRow.append(dupBtn, focusBtn);
  card.append(actRow);

  if (edited) {
    const resetBtn = el('button', 'subbtn', '恢复默认属性');
    resetBtn.type = 'button';
    on(resetBtn, 'click', () => resetSceneItem(kind, idx));
    card.append(resetBtn);
  }

  const delBtn = el('button', 'del', kind === 'tree' ? '删除这棵原有树' : '删除这盏原有灯');
  delBtn.type = 'button';
  on(delBtn, 'click', () => deleteSceneItem(kind, idx));
  card.append(delBtn);

  return card;
}

function mixedBatchCard(points, sceneItems) {
  const total = points.length + sceneItems.length;
  const trees = sceneItems.filter(s => s.kind === 'tree');
  const lamps = sceneItems.filter(s => s.kind === 'lamp');
  const card = el('div', 'card');
  const head = el('div', 'card-head');
  const dot = el('span', 'dot');
  dot.style.background = '#06b6d4';
  head.append(dot, el('strong', '', `已多选 ${total} 项`));
  const close = el('button', 'close', '×');
  close.type = 'button';
  close.title = '取消全部选择';
  on(close, 'click', () => { state.selection = new Set(); state.sceneSelection = new Set(); syncSelection(); });
  head.append(close);
  card.append(head);

  const parts = [];
  if (trees.length) parts.push(`${trees.length} 棵原有树`);
  if (lamps.length) parts.push(`${lamps.length} 盏原有灯`);
  if (points.length) parts.push(`${points.length} 项投放`);
  card.append(el('p', 'tip', `${parts.join(' · ')}。拖 <b>红X/蓝Z/金盘</b> 一起平移，拖 <b>青环</b> 一起旋转。`));

  if (trees.length) {
    const spField = el('label');
    spField.append(el('span', '', `批量换树种（${trees.length} 棵原有树）`));
    const spSelect = document.createElement('select');
    const speciesList = (state.catalog.trees?.length ? state.catalog.trees : Object.keys(TREE_NAMES))
      .map(name => ({ value: name, label: TREE_NAMES[name] ?? name }));
    fillSelect(spSelect, [{ value: '', label: '— 选择树种统一替换 —' }, ...speciesList], '');
    on(spSelect, 'change', () => {
      if (!spSelect.value) return;
      commit(() => {
        for (const t of trees) {
          const k = String(t.idx);
          state.sceneEdits.trees[k] = { ...(state.sceneEdits.trees[k] || {}), species: spSelect.value };
        }
      });
      toast(`已把 ${trees.length} 棵树改为 ${TREE_NAMES[spSelect.value] ?? spSelect.value}`);
    });
    spField.append(spSelect);
    card.append(spField);
  }

  const turnRow = el('div', 'btn-row');
  const ccw = el('button', 'subbtn', '↺ 一起转 -45°');
  ccw.type = 'button';
  on(ccw, 'click', () => batchTurnAll(-45));
  const cw = el('button', 'subbtn', '↻ 一起转 +45°');
  cw.type = 'button';
  on(cw, 'click', () => batchTurnAll(45));
  turnRow.append(ccw, cw);
  card.append(turnRow);

  const actRow = el('div', 'btn-row');
  const dupBtn = el('button', 'subbtn', '复制 (⌘D)');
  dupBtn.type = 'button';
  on(dupBtn, 'click', duplicateSelected);
  const focusBtn = el('button', 'subbtn', '聚焦 (F)');
  focusBtn.type = 'button';
  on(focusBtn, 'click', focusSelected);
  actRow.append(dupBtn, focusBtn);
  card.append(actRow);

  const del = el('button', 'del', `删除这 ${total} 项 (Del)`);
  del.type = 'button';
  on(del, 'click', deleteAllSelected);
  card.append(del);
  return card;
}

function batchTurnAll(delta) {
  const pts = selectedPoints();
  const sceneItems = selectedSceneItems();
  if (!pts.length && !sceneItems.length) return;
  commit(() => {
    for (const p of pts) {
      p.bearing = ((Number(p.bearing) || 0) + delta + 360) % 360;
      state.pending.add(p.id);
    }
    for (const item of sceneItems) {
      const bkey = item.kind === 'tree' ? 'trees' : 'lamps';
      const k = String(item.idx);
      const cur = Number(state.sceneEdits[bkey][k]?.bearing ?? item.bearing) || 0;
      state.sceneEdits[bkey][k] = { ...(state.sceneEdits[bkey][k] || {}), bearing: ((cur + delta) % 360 + 360) % 360 };
    }
  });
}

function measurePanelCard() {
  const info = state.measureInfo;
  const card = el('div', 'card');
  const head = el('div', 'card-head');
  const dot = el('span', 'dot');
  dot.style.background = '#f97316';
  head.append(dot, el('strong', '', '测距与多边形面积'));
  card.append(head);

  if (!info || !info.points?.length) {
    card.append(el('p', 'tip', '点击地图打点测距；<b>按住 ⌘ / Shift 连续点击</b>可绘制多段折线；点回绿色起点或点下方「闭合算面积」即可计算面积与周长。'));
    return card;
  }

  const stats = el('div', 'row');
  const lenBox = el('label');
  lenBox.append(el('span', '', info.closed ? '多边形周长' : '累计总长'), el('strong', '', `${info.totalDist.toFixed(2)} m`));
  const areaBox = el('label');
  areaBox.append(el('span', '', '多边形面积'), el('strong', '', info.closed ? `${info.area.toFixed(2)} ㎡` : '未闭合'));
  stats.append(lenBox, areaBox);
  card.append(stats);

  if (info.closed) {
    card.append(el('p', 'tip', `约合 <b>${(info.area / 666.67).toFixed(3)} 亩</b> · 共 ${info.points.length} 个顶点`));
  } else {
    card.append(el('p', 'tip', `已打 <b>${info.points.length}</b> 个点 · 按住 <b>⌘ / Shift</b> 继续点下一处`));
  }

  if (info.segments?.length) {
    const segList = el('div', 'tip');
    segList.style.maxHeight = '110px';
    segList.style.overflow = 'auto';
    segList.innerHTML = info.segments.map((d, i) => `第 ${i + 1} 段：<b>${d.toFixed(2)} m</b>`).join('<br>');
    card.append(segList);
  }

  const row = el('div', 'btn-row');
  const closeBtn = el('button', 'subbtn', '闭合算面积');
  closeBtn.type = 'button';
  closeBtn.disabled = info.closed || info.points.length < 3;
  on(closeBtn, 'click', () => state.map?.closeMeasure?.());
  const undoBtn = el('button', 'subbtn', '撤回末点');
  undoBtn.type = 'button';
  on(undoBtn, 'click', () => state.map?.undoMeasurePoint?.());
  row.append(closeBtn, undoBtn);
  card.append(row);

  const clearBtn = el('button', 'del', '清空重测');
  clearBtn.type = 'button';
  on(clearBtn, 'click', () => state.map?.clearMeasure?.());
  card.append(clearBtn);
  return card;
}

function eyedropperPanelCard() {
  const info = state.eyedropperInfo;
  const card = el('div', 'card');
  const head = el('div', 'card-head');
  const dot = el('span', 'dot');
  dot.style.background = '#b9853a';
  head.append(dot, el('strong', '', '吸管取样属性'));
  card.append(head);

  if (!info) {
    card.append(el('p', 'tip', '点击校园里任意一棵树、一盏路灯或投放模型，此处会显示其详细参数，并可一键按同款参数投放。'));
    return card;
  }

  const rows = [
    ['类别', info.kindLabel || info.kind],
    ['名称 / 款式', info.detail || info.name || '—'],
    ['坐标 (X, Z)', Number.isFinite(info.x) ? `${info.x.toFixed(2)}, ${info.z.toFixed(2)}` : '—'],
    ['高度 / 朝向', `${info.height ? `${info.height.toFixed(1)}m · ` : ''}${Math.round(info.bearing || 0)}°`],
  ];
  for (const [k, v] of rows) {
    const r = el('div', 'row');
    r.append(el('span', 'tip', k), el('strong', '', v));
    card.append(r);
  }

  const useBtn = el('button', 'subbtn', '按此同款立即投放 (B)');
  useBtn.type = 'button';
  on(useBtn, 'click', () => setEditorTool('place'));
  card.append(useBtn);
  return card;
}

function gridPanelCard() {
  const card = el('div', 'card');
  const head = el('div', 'card-head');
  const dot = el('span', 'dot');
  dot.style.background = '#2f4a3f';
  head.append(dot, el('strong', '', '网格与吸附设置'));
  const close = el('button', 'close', '×');
  close.type = 'button';
  close.title = '关闭网格面板';
  on(close, 'click', () => { state.showGridPanel = false; renderProps(); });
  head.append(close);
  card.append(head);

  const row1 = el('div', 'row');
  const stepField = el('label');
  stepField.append(el('span', '', '格子大小（米）'));
  const stepSel = document.createElement('select');
  fillSelect(stepSel, [
    { value: '0.5', label: '0.5 m（精细）' },
    { value: '1', label: '1 m' },
    { value: '2', label: '2 m（推荐）' },
    { value: '5', label: '5 m' },
    { value: '10', label: '10 m（宏观）' },
  ], String(state.gridStep));
  on(stepSel, 'change', () => { state.gridStep = Number(stepSel.value) || 2; applyGrid(); renderProps(); });
  stepField.append(stepSel);

  const spanField = el('label');
  spanField.append(el('span', '', '网格范围 / 密度'));
  const spanSel = document.createElement('select');
  fillSelect(spanSel, [
    { value: '200', label: '局部 200m（高密）' },
    { value: '600', label: '片区 600m（中密）' },
    { value: '1200', label: '半校 1200m' },
    { value: '2000', label: '全校园 2000m' },
  ], String(state.gridSpan));
  on(spanSel, 'change', () => { state.gridSpan = Number(spanSel.value) || 1200; applyGrid(); });
  spanField.append(spanSel);
  row1.append(stepField, spanField);
  card.append(row1);

  const opField = el('label');
  opField.append(el('span', '', `网格透明度：${Math.round(state.gridOpacity * 100)}%`));
  const opInput = document.createElement('input');
  opInput.type = 'range'; opInput.min = '0.1'; opInput.max = '0.8'; opInput.step = '0.05';
  opInput.value = String(state.gridOpacity);
  on(opInput, 'input', () => {
    state.gridOpacity = Number(opInput.value) || 0.32;
    opField.firstChild.textContent = `网格透明度：${Math.round(state.gridOpacity * 100)}%`;
    applyGrid();
  });
  opField.append(opInput);
  card.append(opField);

  const snapRow = el('label', 'row');
  snapRow.style.alignItems = 'center';
  const snapBox = el('input');
  snapBox.type = 'checkbox';
  snapBox.style.width = '16px'; snapBox.style.height = '16px'; snapBox.style.flex = 'none';
  snapBox.checked = state.gridSnap;
  on(snapBox, 'change', () => { state.gridSnap = snapBox.checked; applyGrid(); });
  snapRow.append(snapBox, el('span', '', '移动/投放自动吸附到网格交叉点'));
  card.append(snapRow);

  const toggleBtn = el('button', 'subbtn', state.gridOn ? '关闭网格 (G)' : '开启网格 (G)');
  toggleBtn.type = 'button';
  on(toggleBtn, 'click', toggleGrid);
  card.append(toggleBtn);
  return card;
}

function toolInfoCard() {
  const card = el('div', 'card');
  const head = el('div', 'card-head');
  const dot = el('span', 'dot');
  const tool = state.editorTool;
  if (tool === 'marquee' || tool === 'lasso') {
    dot.style.background = '#b9853a';
    head.append(dot, el('strong', '', tool === 'lasso' ? '自由套索工具 (M)' : '矩形框选工具 (M)'));
    card.append(head);
    card.append(el('p', 'tip', '按住左键直接拖动圈选树、路灯和模型；按住 <b>⌘</b> 累加多选，不按则切换新选区。'));
    const row = el('div', 'btn-row');
    const swBtn = el('button', 'subbtn', tool === 'lasso' ? '切到矩形框选 (M)' : '切到自由套索 (M)');
    swBtn.type = 'button';
    on(swBtn, 'click', () => setEditorTool(tool === 'lasso' ? 'marquee' : 'lasso'));
    const allBtn = el('button', 'subbtn', '全选投放物');
    allBtn.type = 'button';
    on(allBtn, 'click', () => selectBy(() => state.placements.map(p => p.id)));
    row.append(swBtn, allBtn);
    card.append(row);
    return card;
  }
  if (tool === 'place') {
    dot.style.background = KIND_COLORS[state.placing] || '#b9853a';
    const label = KINDS[state.placing] ?? state.placing;
    head.append(dot, el('strong', '', `投放工具 · ${label}`));
    card.append(head);
    const detail = state.placing === 'text'
      ? `当前文字：「${$('#textContent')?.value || '河北工程大学'}」· 点击任意墙面或地面自动吸附贴字。`
      : state.placing === 'tree'
        ? `当前树种：${TREE_NAMES[$('#treeSpecies')?.value] ?? '阔叶树'} · 点击地图直接种植。`
        : state.placing === 'lamp'
          ? `当前路灯：${state.selectedLampModelId ? (state.library.find(m => m.id === state.selectedLampModelId)?.name || '自定义路灯') : ($('#lampVariant')?.value === 'path' ? '步道灯 3.4m' : '道路灯 6.5m')} · 默认高度 6.55m。`
          : `左键点击地面即可投放「${label}」，修改会自动保存。`;
    card.append(el('p', 'tip', detail));
    const backBtn = el('button', 'subbtn', '切回移动选择 (V)');
    backBtn.type = 'button';
    on(backBtn, 'click', () => setEditorTool('select'));
    card.append(backBtn);
    return card;
  }
  dot.style.background = '#2f7d8a';
  head.append(dot, el('strong', '', state.mode === 'plan' ? '正射移动工具 (V)' : '移动选择工具 (V)'));
  card.append(head);
  card.append(el('p', 'tip', state.mode === 'plan'
    ? '左键任意拖动平移（<b>空格+左键 / 中键</b> 随时平移），按 <b>M</b> 切换框选/套索。'
    : '点选或拖动框选任意树、灯和模型；按住 <b>⌘</b> 多选；选中后按住 <b>X/Y/Z/Q/R</b> 滑动变换，双击 <b>Y</b> 贴地，右键锁鼠标移视角。'));
  const gBtn = el('button', 'subbtn', state.gridOn ? '调整网格密度 / 大小' : '开启网格设置 (G)');
  gBtn.type = 'button';
  on(gBtn, 'click', () => {
    if (!state.gridOn) toggleGrid();
    else { state.showGridPanel = true; renderProps(); }
  });
  card.append(gBtn);
  return card;
}

function renderProps() {
  const host = $('#props');
  if (state.showGridPanel) {
    host.replaceChildren(gridPanelCard());
    return;
  }
  if (state.editorTool === 'measure') {
    host.replaceChildren(measurePanelCard());
    return;
  }
  if (state.editorTool === 'eyedropper') {
    host.replaceChildren(eyedropperPanelCard());
    return;
  }
  const points = selectedPoints();
  const sceneItems = selectedSceneItems();
  const total = points.length + sceneItems.length;
  if (!total) {
    host.replaceChildren(toolInfoCard());
    return;
  }
  if (sceneItems.length === 1 && points.length === 0) {
    host.replaceChildren(sceneCard(sceneItems[0]));
    return;
  }
  if (sceneItems.length > 0) {
    host.replaceChildren(mixedBatchCard(points, sceneItems));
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

// 每帧从手势起点计算，避免连续拖动累积舍入误差。
function rotateVehicleRow(points, delta) {
  if (points.length < 2 || !points.every(o => VEHICLE_LABEL[pointOf(o.id)?.kind])) return false;
  const cx = points.reduce((sum, o) => sum + o.x, 0) / points.length;
  const cz = points.reduce((sum, o) => sum + o.z, 0) / points.length;
  const angle = delta * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  for (const o of points) {
    const p = pointOf(o.id);
    const x = o.x - cx, z = o.z - cz;
    p.x = Number((cx + x * c - z * s).toFixed(2));
    p.z = Number((cz + x * s + z * c).toFixed(2));
    p.bearing = (((Number(o.bearing) || 0) + delta) % 360 + 360) % 360;
    state.pending.add(p.id);
  }
  return true;
}

function setBearing(ids, degrees) {
  const value = ((Number(degrees) % 360) + 360) % 360;
  commit(() => {
    const points = ids.map(pointOf).filter(Boolean);
    if (rotateVehicleRow(points, value - (Number(points[0]?.bearing) || 0))) return;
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
  const editCount = Object.keys(state.sceneEdits?.trees || {}).length + Object.keys(state.sceneEdits?.lamps || {}).length;
  if (editCount) bits.push(`修改原有 ${editCount} 处`);
  bits.push(`${state.placements.length} 项投放`);
  return bits.join(' · ');
}

function refresh() {
  state.map?.setTypes(state.types);
  state.map?.setSceneEdits?.(state.sceneEdits);
  state.map?.setPlacements(state.placements, [...state.selection]);
  if (state.selection.size) {
    const alive = [...state.selection].filter(id => pointOf(id));
    if (alive.length !== state.selection.size) state.selection = new Set(alive);
  }
  syncGizmo();
  syncToolbar();
  renderList();
  renderProps();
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
  if (kind === 'text') {
    const content = ($('#textContent')?.value || '').trim().slice(0, 60);
    if (!content) { toast('请先在左侧输入要贴的文字'); return; }
    const base = {
      id: `placement-${crypto.randomUUID()}`,
      kind: 'text',
      x: Number(x.toFixed(2)),
      y: Number.isFinite(meta.y) ? Number(meta.y.toFixed(2)) : 0,
      z: Number(z.toFixed(2)),
      nx: Number.isFinite(meta.nx) ? meta.nx : 0,
      ny: Number.isFinite(meta.ny) ? meta.ny : 1,
      nz: Number.isFinite(meta.nz) ? meta.nz : 0,
      bearing: 0,
      name: content.slice(0, 36),
      text: content,
      color: $('#textColor')?.value || '#ffffff',
      fontSize: Math.max(0.3, Math.min(15, Number($('#textFontSize')?.value) || 2.0)),
      direction: $('#textDir')?.value === 'v' ? 'v' : 'h',
      bg: $('#textBg')?.value || 'none',
    };
    commit(() => {
      state.placements.push(base);
      state.pending.add(base.id);
      state.sceneSelection = new Set();
      state.selection = new Set([base.id]);
    });
    toast(`已贴字「${base.name}」`);
    setStatus('贴字已自动吸附到表面 · 选中后可按 X/Y/Z 移动、T 缩放或右侧改样式');
    return;
  }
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
    base.bearing = (Number($('#lampBearing').value) || 0) % 360;
    const lampModel = state.selectedLampModelId ? state.library.find(item => item.id === state.selectedLampModelId) : null;
    if (lampModel) {
      const type = ensureType(lampModel, 'lamp');
      base.type = type.id;
      base.variant = 'street';
      base.name = `${type.name} ${index}`.slice(0, 36);
    } else {
      base.variant = $('#lampVariant').value === 'path' ? 'path' : 'street';
      base.name = `${base.variant === 'path' ? '步道灯' : '道路灯'} ${index}`;
    }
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
async function save({ silent = false } = {}) {
  if (state.dirty === false || autoSaving) return;
  autoSaving = true;
  const button = $('#saveBtn');
  button.disabled = true;
  if (!silent) button.textContent = '保存中…';
  try {
    const response = await call('', 'PUT', {
      revision: state.revision,
      placements: state.placements,
      animals: state.animals,
      story: state.story,
      types: state.types,
      sceneEdits: state.sceneEdits,
    });
    const keep = [...state.selection];
    const keepScene = [...state.sceneSelection];
    adopt(response);
    state.selection = new Set(keep);
    state.sceneSelection = new Set(keepScene);
    if (!silent) {
      state.pending.clear();
      $('#savedGroup').open = false;
    }
    markSaved();
    if (!silent) {
      refresh();
      setStatus(`已保存到数据库 · 修订 ${state.revision}`);
      toast('已同步，游戏端刷新就能看到');
    }
  } catch (error) {
    if (!silent) toast(error.message);
    button.disabled = false;
    setStatus(error.message);
  } finally {
    autoSaving = false;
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
  $('#planTools').hidden = true;
  $('#palette').hidden = false;
  if (mode !== 'plan' && state.tool !== 'click') setTool('click');
  syncToolbar();
  setStatus(mode === 'plan'
    ? '正射图 · V 移动（空格+左键 / 中键随时平移），按 M 切换框选/套索'
    : '自由飞行 · 右键锁定鼠标移视角 · 选中后按住 X/Y/Z/Q/R 滑动变换松开即固定');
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
    renderLampGrid();
    renderVehicleGrid();
    renderNpcGrid();
    loadStalls();
    markSaved();

    let gizmoDragOrigin = null;
    let dragSelState = null;
    state.map = createCampusMap3d($('#view'), {
      onPick: addPlacement,
      onSelect: (id, extra = {}) => {
        if (extra.additive) { toggleSelection(id); return; }
        state.sceneSelection = new Set();
        state.selection = new Set([id]);
        syncSelection();
        setStatus(`已选中「${pointOf(id)?.name ?? ''}」· 拖红X/蓝Z/金盘移动，拖青环绕轴旋转`);
      },
      onSelectSceneItem: (item, extra = {}) => {
        if (!item) {
          if (!extra?.additive) {
            state.selection = new Set();
            state.sceneSelection = new Set();
            syncSelection();
          }
          return;
        }
        const sk = sceneKey(item.kind, item.idx);
        if (extra?.additive) {
          if (state.sceneSelection.has(sk)) state.sceneSelection.delete(sk);
          else state.sceneSelection.add(sk);
        } else {
          state.selection = new Set();
          state.sceneSelection = new Set([sk]);
        }
        syncSelection();
        setStatus(`已选中校园原有${item.kind === 'tree' ? '树木' : '路灯'} #${item.idx} · 拖红X/蓝Z/金盘移动，拖青环旋转`);
      },
      onGizmoMove: ({ dx = 0, dy = 0, dz = 0 }) => {
        if (!gizmoDragOrigin) {
          state.history.push(snapshot());
          if (state.history.length > 80) state.history.shift();
          state.redoStack.length = 0;
          gizmoDragOrigin = {
            pts: selectedPoints().map(p => ({ id: p.id, x: p.x, z: p.z, yOffset: p.yOffset || 0, bearing: Number(p.bearing) || 0, path: p.path?.map(n => ({ ...n })) })),
            scene: selectedSceneItems().map(s => ({ kind: s.kind, idx: s.idx, x: s.x, z: s.z, height: s.height || 7, bearing: Number(s.bearing) || 0 })),
          };
        }
        for (const orig of gizmoDragOrigin.pts) {
          const p = pointOf(orig.id);
          if (!p) continue;
          p.x = Number((orig.x + dx).toFixed(2));
          p.z = Number((orig.z + dz).toFixed(2));
          if (dy !== 0) p.yOffset = Number(Math.max(-5, Math.min(40, orig.yOffset + dy)).toFixed(2));
          if (orig.path && p.path) {
            p.path = orig.path.map(n => ({ x: Number((n.x + dx).toFixed(2)), z: Number((n.z + dz).toFixed(2)) }));
          }
          state.pending.add(p.id);
        }
        let sceneChanged = false;
        for (const orig of gizmoDragOrigin.scene) {
          const bkey = orig.kind === 'tree' ? 'trees' : 'lamps';
          const k = String(orig.idx);
          const next = {
            ...(state.sceneEdits[bkey][k] || {}),
            x: Number((orig.x + dx).toFixed(2)),
            z: Number((orig.z + dz).toFixed(2)),
          };
          if (dy !== 0 && orig.kind === 'tree') {
            next.height = Number(Math.max(1, Math.min(28, orig.height + dy)).toFixed(2));
          }
          state.sceneEdits[bkey][k] = next;
          sceneChanged = true;
        }
        if (gizmoDragOrigin.pts.length) state.map?.setPlacements(state.placements, [...state.selection]);
        if (sceneChanged) {
          state.map?.setSceneEdits?.(state.sceneEdits);
          state.map?.setSceneHighlights?.(selectedSceneItems());
        }
      },
      onGizmoRotate: ({ deltaDeg, shiftKey, x: cx, z: cz }) => {
        if (!gizmoDragOrigin) {
          state.history.push(snapshot());
          if (state.history.length > 80) state.history.shift();
          state.redoStack.length = 0;
          gizmoDragOrigin = {
            pts: selectedPoints().map(p => ({ id: p.id, x: p.x, z: p.z, bearing: Number(p.bearing) || 0, path: p.path?.map(n => ({ ...n })) })),
            scene: selectedSceneItems().map(s => ({ kind: s.kind, idx: s.idx, x: s.x, z: s.z, bearing: Number(s.bearing) || 0 })),
          };
        }
        const total = gizmoDragOrigin.pts.length + gizmoDragOrigin.scene.length;
        const snappedDelta = shiftKey ? snapAngle45(deltaDeg, true) : deltaDeg;
        const radDelta = snappedDelta * Math.PI / 180;
        const cos = Math.cos(radDelta), sin = Math.sin(radDelta);
        const first = gizmoDragOrigin.pts[0]?.bearing ?? 0;
        const rowDelta = snapAngle45(first + deltaDeg, shiftKey) - first;
        if (gizmoDragOrigin.scene.length || !rotateVehicleRow(gizmoDragOrigin.pts, rowDelta)) for (const orig of gizmoDragOrigin.pts) {
          const p = pointOf(orig.id);
          if (!p) continue;
          p.bearing = snapAngle45(orig.bearing + deltaDeg, shiftKey);
          if (total > 1) {
            const rx = orig.x - cx, rz = orig.z - cz;
            p.x = Number((cx + rx * cos - rz * sin).toFixed(2));
            p.z = Number((cz + rx * sin + rz * cos).toFixed(2));
          }
          state.pending.add(p.id);
        }
        let sceneChanged = false;
        for (const orig of gizmoDragOrigin.scene) {
          const bkey = orig.kind === 'tree' ? 'trees' : 'lamps';
          const k = String(orig.idx);
          const next = {
            ...(state.sceneEdits[bkey][k] || {}),
            bearing: snapAngle45(orig.bearing + deltaDeg, shiftKey),
          };
          if (total > 1) {
            const rx = orig.x - cx, rz = orig.z - cz;
            next.x = Number((cx + rx * cos - rz * sin).toFixed(2));
            next.z = Number((cz + rx * sin + rz * cos).toFixed(2));
          }
          state.sceneEdits[bkey][k] = next;
          sceneChanged = true;
        }
        if (gizmoDragOrigin.pts.length) state.map?.setPlacements(state.placements, [...state.selection]);
        if (sceneChanged) {
          state.map?.setSceneEdits?.(state.sceneEdits);
          state.map?.setSceneHighlights?.(selectedSceneItems());
        }
        setStatus(`绕轴旋转：${deltaDeg >= 0 ? '+' : ''}${Math.round(deltaDeg)}°${shiftKey ? '（Shift 45° 磁吸）' : ''}`);
      },
      onGizmoEnd: () => {
        if (!gizmoDragOrigin) return;
        gizmoDragOrigin = null;
        markDirty();
        syncGizmo();
        syncToolbar();
        renderList();
        renderProps();
      },
      onDragSelect: ({ phase, mode, x, y, additive, shiftKey }) => {
        const isAdd = Boolean(additive || shiftKey);
        const rect = $('#selectLayer').getBoundingClientRect();
        const lx = x - rect.left, ly = y - rect.top;
        if (phase === 'start') {
          dragSelState = { mode, startX: lx, startY: ly, path: [{ x: lx, y: ly }] };
          if (mode === 'marquee') {
            const box = $('#marquee');
            box.hidden = false;
            box.style.left = `${lx}px`; box.style.top = `${ly}px`;
            box.style.width = '0px'; box.style.height = '0px';
          } else {
            $('#lassoSvg').hidden = false;
            $('#lassoPath').setAttribute('points', `${lx},${ly}`);
          }
        } else if (phase === 'move' && dragSelState) {
          if (dragSelState.mode === 'marquee') {
            const box = $('#marquee');
            box.style.left = `${Math.min(dragSelState.startX, lx)}px`;
            box.style.top = `${Math.min(dragSelState.startY, ly)}px`;
            box.style.width = `${Math.abs(lx - dragSelState.startX)}px`;
            box.style.height = `${Math.abs(ly - dragSelState.startY)}px`;
          } else {
            dragSelState.path.push({ x: lx, y: ly });
            $('#lassoPath').setAttribute('points', dragSelState.path.map(p => `${p.x},${p.y}`).join(' '));
          }
        } else if (phase === 'end' && dragSelState) {
          const done = dragSelState;
          dragSelState = null;
          $('#marquee').hidden = true;
          $('#lassoSvg').hidden = true;
          let pIds = [], sItems = [];
          if (done.mode === 'marquee') {
            const box = {
              x1: rect.left + Math.min(done.startX, lx), y1: rect.top + Math.min(done.startY, ly),
              x2: rect.left + Math.max(done.startX, lx), y2: rect.top + Math.max(done.startY, ly),
            };
            pIds = state.map?.pickInRect?.(box) ?? [];
            sItems = state.map?.pickSceneInRect?.(box) ?? [];
          } else if (done.path.length >= 3) {
            const poly = done.path.map(p => ({ x: rect.left + p.x, y: rect.top + p.y }));
            pIds = state.map?.pickInPolygon?.(poly) ?? [];
            sItems = state.map?.pickSceneInPolygon?.(poly) ?? [];
          }
          if (!isAdd) {
            state.selection = new Set(pIds);
            state.sceneSelection = new Set(sItems.map(s => sceneKey(s.kind, s.idx)));
          } else {
            for (const id of pIds) state.selection.add(id);
            for (const s of sItems) state.sceneSelection.add(sceneKey(s.kind, s.idx));
          }
          syncSelection();
          const count = state.selection.size + state.sceneSelection.size;
          if (count) setStatus(`已选中 ${count} 项 · 按住 ⌘ 可继续加选，按住 X/Y/Z/Q/R 滑动变换`);
          else toast('框选范围内没有树、路灯或投放物');
        }
      },
      onEyedropper: (item) => {
        if (item.kind === 'tree') {
          state.placing = 'tree';
          const sel = $('#treeSpecies');
          if (sel && item.species) sel.value = item.species;
          renderPalette();
          renderTreeGrid();
          state.eyedropperInfo = {
            kind: 'tree', kindLabel: '校园树木', detail: TREE_NAMES[item.species] ?? item.species,
            x: item.x, z: item.z, height: item.height, bearing: item.bearing || 0,
          };
          renderProps();
          toast(`已吸取树种：${TREE_NAMES[item.species] ?? item.species}`);
        } else if (item.kind === 'lamp') {
          state.placing = 'lamp';
          state.selectedLampModelId = null;
          const sel = $('#lampVariant');
          if (sel) sel.value = (item.type || item.variant) === 'path' ? 'path' : 'street';
          renderPalette();
          renderLampGrid();
          state.eyedropperInfo = {
            kind: 'lamp', kindLabel: '校园路灯', detail: (item.type || item.variant) === 'path' ? '步道灯 3.4m' : '道路灯 6.5m',
            x: item.x, z: item.z, bearing: item.bearing || 0,
          };
          renderProps();
          toast(`已吸取路灯：${state.eyedropperInfo.detail}`);
        } else if (item.kind === 'placement') {
          const p = pointOf(item.id);
          if (!p) return;
          const m = p.type ? modelOfType(p.type) : null;
          if (p.kind === 'prop' && m) {
            state.placing = 'prop';
            $('#propType').value = m.id;
            syncPropSize();
            renderPalette();
            renderPropGrid();
          } else if (p.kind === 'lamp' && m) {
            state.placing = 'lamp';
            state.selectedLampModelId = m.id;
            renderPalette();
            renderLampGrid();
          } else if (p.kind === 'tree' && p.species) {
            state.placing = 'tree';
            $('#treeSpecies').value = p.species;
            renderPalette();
            renderTreeGrid();
          } else if (p.kind === 'bicycle' || p.kind === 'scooter') {
            state.placing = p.kind;
            renderPalette();
          }
          state.eyedropperInfo = {
            kind: p.kind, kindLabel: KINDS[p.kind] ?? p.kind,
            detail: m ? `${m.name} (${m.size ?? 2}m)` : (p.name || p.species || p.variant || '—'),
            x: p.x, z: p.z, bearing: p.bearing || 0,
          };
          renderProps();
          toast(`已吸取「${p.name || KINDS[p.kind]}」`);
        }
      },
      onCursor: ({ x, z, y }) => {
        const coord = $('#cursorCoord');
        if (coord) coord.textContent = `X ${x.toFixed(1)} · Z ${z.toFixed(1)} · Y ${y.toFixed(1)}`;
      },
      onMeasure: (info) => {
        state.measureInfo = info;
        if (state.editorTool === 'measure') renderProps();
        const mr = $('#measureReadout');
        if (!mr) return;
        if (!info || !info.points?.length) { mr.hidden = true; return; }
        mr.hidden = false;
        if (info.closed) {
          mr.textContent = `周长 ${info.totalDist.toFixed(2)}m · 面积 ${info.area.toFixed(2)}㎡`;
        } else if (info.points.length === 1) {
          mr.textContent = `起点 (${info.a.x.toFixed(1)}, ${info.a.z.toFixed(1)}) · ⌘/Shift 连点`;
        } else {
          mr.textContent = `${info.points.length}点 · 总长 ${info.totalDist.toFixed(2)}m`;
        }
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
    state.map.setSceneEdits?.(state.sceneEdits);
    state.map.setAnimals(state.catalog.animals ?? []);
    state.map.setLayers({ trees: true, hedges: true, lamps: true, grass: true, animals: true, placements: true });
    renderPalette();
    renderList();
    renderProps();
    setEditorTool('select');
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
      // 摊位是别的坐标系里生成的设施，点地图不会新建点位，直接回到选择工具
      if (state.placing === 'stall') {
        if (state.tool !== 'click') setTool('click');
        if (state.editorTool !== 'select') setEditorTool('select');
        renderPalette();
        renderStalls();
        setStatus('摊位：改 X / Z / 朝向后点「保存」，游戏里立刻按新坐标生成');
        return;
      }
      // 正在框选/套索时点类别，说明要回去投放了，工具自动切回单点 + 投放模式
      if (state.tool !== 'click') setTool('click');
      if (state.editorTool !== 'place') setEditorTool('place');
      renderPalette();
      if (state.placing === 'prop' && !state.library.length) setStatus('模型库还是空的：先上传一个 GLB，或者打开「GLB 模型库」批量导入');
    });
  }
  // 专业编辑工具栏绑定
  for (const btn of document.querySelectorAll('[data-etool]')) {
    on(btn, 'click', () => {
      const et = btn.dataset.etool;
      if (et === 'marquee') {
        setEditorTool(state.editorTool === 'marquee' ? 'lasso' : 'marquee');
      } else {
        setEditorTool(et);
      }
    });
  }
  on($('#gridBtn'), 'click', toggleGrid);
  on($('#gridStep'), 'change', () => {
    const step = Number($('#gridStep').value) || 2;
    state.gridStep = step;
    if (!state.gridOn) state.gridOn = true;
    state.showGridPanel = true;
    applyGrid();
    renderProps();
    toast(`网格格子大小：${step}m`);
  });
  on($('#undoBtn'), 'click', undo);
  on($('#redoBtn'), 'click', redo);
  on($('#dupBtn'), 'click', duplicateSelected);
  on($('#focusBtn'), 'click', focusSelected);
  on($('#todBtn'), 'click', cycleTimeOfDay);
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
  on($('#saveBtn'), 'click', () => save({ silent: false }));
  on($('#newListBtn'), 'click', newList);
  on($('#npcFinish'), 'click', finishRoute);
  on($('#propType'), 'change', syncPropSize);
  on($('#propSize'), 'change', updatePropSize);
  on($('#propAdd'), 'click', addPropType);
  for (const sw of document.querySelectorAll('#textSwatches .swatch')) {
    on(sw, 'click', () => {
      const col = sw.dataset.color;
      if ($('#textColor')) $('#textColor').value = col;
      for (const s of document.querySelectorAll('#textSwatches .swatch')) {
        s.setAttribute('aria-pressed', String(s === sw));
      }
    });
  }
  bindSelectLayer();

  // ---------- 键盘 X / Y / Z / T(缩放) / R(旋转) 鼠标左右滑动快捷变换 ----------
  let axisSlide = null;
  let lastMouseX = window.innerWidth / 2;
  on(window, 'pointermove', event => {
    lastMouseX = event.clientX;
    if (!axisSlide) return;
    const dxPx = event.clientX - axisSlide.startX;
    const hud = $('#axisSlideHud');
    const pts = axisSlide.pts;
    const sceneItems = axisSlide.scene;
    if (axisSlide.mode === 'x' || axisSlide.mode === 'z') {
      const delta = Number((dxPx * 0.08).toFixed(2));
      for (const orig of pts) {
        const p = pointOf(orig.id);
        if (!p) continue;
        if (axisSlide.mode === 'x') p.x = Number((orig.x + delta).toFixed(2));
        else p.z = Number((orig.z + delta).toFixed(2));
        state.pending.add(p.id);
      }
      for (const orig of sceneItems) {
        const bkey = orig.kind === 'tree' ? 'trees' : 'lamps';
        const k = String(orig.idx);
        state.sceneEdits[bkey][k] = {
          ...(state.sceneEdits[bkey][k] || {}),
          ...(axisSlide.mode === 'x' ? { x: Number((orig.x + delta).toFixed(2)) } : { z: Number((orig.z + delta).toFixed(2)) }),
        };
      }
      if (hud) hud.textContent = `沿 ${axisSlide.mode.toUpperCase()} 轴移动：${delta >= 0 ? '+' : ''}${delta.toFixed(2)}m · 左键/Enter 确认 · Esc 取消`;
    } else if (axisSlide.mode === 'y') {
      const delta = Number((dxPx * 0.04).toFixed(2));
      for (const orig of pts) {
        const p = pointOf(orig.id);
        if (!p) continue;
        p.yOffset = Number(Math.max(-5, Math.min(40, orig.yOffset + delta)).toFixed(2));
        state.pending.add(p.id);
      }
      for (const orig of sceneItems) {
        if (orig.kind !== 'tree') continue;
        const k = String(orig.idx);
        state.sceneEdits.trees[k] = {
          ...(state.sceneEdits.trees[k] || {}),
          height: Number(Math.max(1, Math.min(28, orig.height + delta)).toFixed(2)),
        };
      }
      if (hud) hud.textContent = `沿 Y 轴调高：${delta >= 0 ? '+' : ''}${delta.toFixed(2)}m · 左键/Enter 确认 · Esc 取消`;
    } else if (axisSlide.mode === 'q' || axisSlide.mode === 't') {
      const factor = Math.max(0.1, Math.min(6, Number((1 + dxPx * 0.008).toFixed(2))));
      for (const orig of pts) {
        const p = pointOf(orig.id);
        if (!p) continue;
        p.scale = Number(Math.max(0.1, Math.min(10, orig.scale * factor)).toFixed(2));
        state.pending.add(p.id);
      }
      for (const orig of sceneItems) {
        if (orig.kind !== 'tree') continue;
        const k = String(orig.idx);
        state.sceneEdits.trees[k] = {
          ...(state.sceneEdits.trees[k] || {}),
          height: Number(Math.max(1, Math.min(28, orig.height * factor)).toFixed(2)),
        };
      }
      if (hud) hud.textContent = `按住 Q 缩放（底部向上）：${factor.toFixed(2)}x · 松开立即固定 · Esc 取消`;
    } else if (axisSlide.mode === 'r') {
      const deltaDeg = Math.round(dxPx * 0.7);
      const useSnap = event.shiftKey === true;
      const first = pts[0]?.bearing ?? 0;
      const rowDelta = snapAngle45(first + deltaDeg, useSnap) - first;
      if (sceneItems.length || !rotateVehicleRow(pts, rowDelta)) for (const orig of pts) {
        const p = pointOf(orig.id);
        if (!p) continue;
        p.bearing = snapAngle45(orig.bearing + deltaDeg, useSnap);
        state.pending.add(p.id);
      }
      for (const orig of sceneItems) {
        const bkey = orig.kind === 'tree' ? 'trees' : 'lamps';
        const k = String(orig.idx);
        state.sceneEdits[bkey][k] = {
          ...(state.sceneEdits[bkey][k] || {}),
          bearing: snapAngle45(orig.bearing + deltaDeg, useSnap),
        };
      }
      if (hud) hud.textContent = `按住 R 旋转：${deltaDeg >= 0 ? '+' : ''}${deltaDeg}°${useSnap ? ' · 45° 磁吸(±5°)' : '（按住 Shift 吸 45°）'} · 松开固定`;
    }
    if (pts.length) state.map?.setPlacements(state.placements, [...state.selection]);
    if (sceneItems.length) {
      state.map?.setSceneEdits?.(state.sceneEdits);
      state.map?.setSceneHighlights?.(selectedSceneItems());
    }
    syncGizmo();
  });

  function startAxisSlide(mode, holdKey = mode) {
    const pts = selectedPoints();
    const sceneItems = selectedSceneItems();
    if (!pts.length && !sceneItems.length) return;
    if (state.map?.isPointerLocked?.()) return;
    if (axisSlide) return;
    axisSlide = {
      mode,
      holdKey,
      startX: lastMouseX,
      snap: snapshot(),
      pts: pts.map(p => ({ id: p.id, x: p.x, z: p.z, yOffset: p.yOffset || 0, scale: p.scale || 1, bearing: Number(p.bearing) || 0 })),
      scene: sceneItems.map(s => ({ kind: s.kind, idx: s.idx, x: s.x, z: s.z, height: s.height || 7, bearing: Number(s.bearing) || 0 })),
    };
    const hud = $('#axisSlideHud');
    const labels = { x: '按住 X 移动', y: '按住 Y 调高', z: '按住 Z 移动', q: '按住 Q 底部向上缩放', t: '按住 T 底部向上缩放', r: '按住 R 旋转' };
    if (hud) {
      hud.hidden = false;
      hud.textContent = `${labels[mode]}：左右滑动鼠标 · 松开按键立即固定 · Esc 取消`;
    }
  }
  function confirmAxisSlide() {
    if (!axisSlide) return;
    const snap = axisSlide.snap;
    axisSlide = null;
    const hud = $('#axisSlideHud');
    if (hud) hud.hidden = true;
    state.history.push(snap);
    if (state.history.length > 80) state.history.shift();
    state.redoStack.length = 0;
    markDirty();
    syncGizmo();
    syncToolbar();
    renderList();
    renderProps();
  }
  function cancelAxisSlide() {
    if (!axisSlide) return;
    const snap = axisSlide.snap;
    axisSlide = null;
    const hud = $('#axisSlideHud');
    if (hud) hud.hidden = true;
    restoreSnapshot(snap);
    refresh();
    toast('已取消变换');
  }
  on(window, 'keyup', event => {
    if (!axisSlide) return;
    if (event.key.toLowerCase() === axisSlide.holdKey) confirmAxisSlide();
  });
  on(window, 'blur', () => { if (axisSlide) confirmAxisSlide(); });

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
    const key = event.key.toLowerCase();
    if (meta && key === 'z' && event.shiftKey) { event.preventDefault(); redo(); return; }
    if (meta && key === 'z') { event.preventDefault(); undo(); return; }
    if (meta && key === 'y') { event.preventDefault(); redo(); return; }
    if (meta && key === 'd') { event.preventDefault(); duplicateSelected(); return; }
    if (meta && key === 's') { event.preventDefault(); save(); return; }
    if (event.key === 'Escape') {
      if (axisSlide) { cancelAxisSlide(); return; }
      if (!$('#selectMenu').hidden || !$('#opMenu').hidden) { closeMenus(); return; }
      if (state.routeId) { finishRoute(); return; }
      state.selection = new Set();
      state.sceneSelection = new Set();
      syncSelection();
      return;
    }
    if (event.key === 'Enter' && axisSlide) { event.preventDefault(); confirmAxisSlide(); return; }
    if (!meta && !event.repeat && (state.selection.size || state.sceneSelection.size) && !state.map?.isPointerLocked?.()) {
      if (key === 'y') {
        const now = performance.now();
        if (now - (window.__lastYTapAt || 0) < 380) {
          window.__lastYTapAt = 0;
          event.preventDefault();
          if (axisSlide) cancelAxisSlide();
          const pts = selectedPoints();
          if (pts.length) {
            commit(() => {
              for (const p of pts) { delete p.yOffset; state.pending.add(p.id); }
            });
            toast('已自动贴地（Y = 0）');
          }
          return;
        }
        window.__lastYTapAt = now;
      }
      if (key === 'x' || key === 'y' || key === 'z' || key === 'q' || key === 't' || key === 'r') {
        event.preventDefault();
        startAxisSlide(key, key);
        return;
      }
    }
    if (!meta && key === 'v') { setEditorTool('select'); return; }
    if (!meta && key === 'm') { setEditorTool(state.editorTool === 'marquee' ? 'lasso' : 'marquee'); return; }
    if (!meta && key === 'b') { setEditorTool('place'); return; }
    if (!meta && key === 'i') { setEditorTool('eyedropper'); return; }
    if (!meta && key === 'k') { setEditorTool('measure'); return; }
    if (!meta && key === 'g') { toggleGrid(); return; }
    if (!meta && key === 'f') { focusSelected(); return; }
    if (!meta && key === 'l') { cycleTimeOfDay(); return; }
    if (event.key === '[') { batchTurnAll(-45); return; }
    if (event.key === ']') { batchTurnAll(45); return; }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (state.selection.size || state.sceneSelection.size) {
        event.preventDefault();
        deleteAllSelected();
      }
      return;
    }
    if (event.key === 'Enter') { if (state.routeId) { event.preventDefault(); finishRoute(); } return; }
    if (event.key === '1') document.querySelector('[data-kind="tree"]')?.click();
    if (event.key === '2') document.querySelector('[data-kind="lamp"]')?.click();
    if (event.key === '3') document.querySelector('[data-kind="bicycle"]')?.click();
    if (event.key === '4') document.querySelector('[data-kind="npc"]')?.click();
    if (event.key === '5') document.querySelector('[data-kind="prop"]')?.click();
    if (event.key === '6') document.querySelector('[data-kind="text"]')?.click();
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
