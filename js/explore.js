// 漫游界面：指南针、飞行状态、校园地图与探索进度、环境面板开关、快捷键。操作逻辑照 Unity 校园漫游。
//   E 环境面板（天气 / 时间 / 季节） · M 校园地图 · R 回南门 · F 飞行（见 walk.js）
// 探索进度存在 localStorage，键名和 id 与 Unity 版（/campus/）相同；两个页面同域，已有进度会直接沿用。
const $ = (id) => document.getElementById(id);

const NAV = ['北 · N', '东北 · NE', '东 · E', '东南 · SE', '南 · S', '西南 · SW', '西 · W', '西北 · NW'];
const STORAGE_KEY = 'hebeu-campus-discovery-v1';
const MAP_HALF_X = 900, MAP_HALF_Z = 700;            // 地图图片对应的范围：x ∈ [-900, 900]，z ∈ [-700, 700]（米）
const EYE_HEIGHT = 1.68;

// 地图：北朝上；模型坐标里 -z 是北，所以越靠北（z 越小）越靠上
const mapPercent = (x, z) => [50 + 50 * x / MAP_HALF_X, 50 + 50 * z / MAP_HALF_Z];

export async function bindExplore({ walk, requestRender }) {
  const hud = $('walk-hud'), canvas = walk.canvas, dialog = $('campus-map');
  const flyButton = $('walk-fly'), envButton = $('walk-env');
  const hint = $('walk-hint'), notice = $('walk-notice'), flightStatus = $('flight-status');
  let points = [], visited = new Set(), noticeTimer = null, nextReport = 0;
  try { visited = new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')); } catch { /* 隐私模式下读不到，当作没探索过 */ }

  // ---------- 提示条 ----------
  const say = (text, ms = 2500) => {
    notice.textContent = text;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, ms);
  };
  const updateHint = () => {
    if (walk.coarse || !walk.active) { hint.textContent = ''; return; }
    if (walk.locked) hint.textContent = '';
    else hint.textContent = walk.hintOverride || '点击画面继续漫游 · F 切换飞行 · Esc 已释放鼠标';
  };

  // ---------- 面板 ----------
  const setEnvironment = (open) => {
    document.body.classList.toggle('env-open', open);
    envButton.setAttribute('aria-expanded', String(open));
    if (open) { walk.releaseLock(); walk.keys.clear(); }
    requestRender();
  };
  const openMap = () => {
    if (!walk.active || dialog.open) return;
    setEnvironment(false);
    walk.releaseLock();
    walk.keys.clear();
    dialog.showModal();
    placeLocation();
  };
  const closeMap = () => { if (dialog.open) dialog.close(); };

  // ---------- 地图与地标 ----------
  const refreshVisited = () => {
    $('map-count').textContent = `已探索 ${points.filter((p) => visited.has(p.id)).length} / ${points.length} 个地标`;
    for (const p of points) p.marker?.classList.toggle('visited', visited.has(p.id));
  };
  const place = (element, x, z) => {
    const [left, top] = mapPercent(x, z);
    element.style.left = `${left}%`;
    element.style.top = `${top}%`;
  };
  const placeLocation = () => { const p = walk.pose(); place($('map-location'), p.x, p.z); };

  try {
    const response = await fetch(new URL('./data/checkpoints.json', import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    points = await response.json();
    for (const p of points) {
      const marker = document.createElement('button');
      marker.type = 'button';
      marker.textContent = p.name;
      marker.className = 'marker';
      marker.addEventListener('click', () => { $('map-description').textContent = p.tip; });
      $('map-frame').append(marker);
      p.marker = marker;
      place(marker, p.x, p.z);
    }
    refreshVisited();
  } catch (error) {
    console.error('校园地标加载失败', error);
    $('map-description').textContent = '校园地标数据暂不可用';
  }

  // ---------- 每帧：朝向、位置、地标到达（节流 0.18 秒）----------
  function tick(now) {
    if (!walk.active || now < nextReport) return;
    nextReport = now + 180;
    const p = walk.pose();
    $('walk-heading').textContent = NAV[Math.floor((p.bearing + 22.5) / 45) % 8];
    const height = `飞行 · ${Math.max(0, Math.round(p.height - EYE_HEIGHT))} m`;
    const text = walk.coarse ? height : `${height} ｜ 空格上升 · C 下降 · Shift 加速 · F 降落`;
    flightStatus.hidden = !p.flying;
    if (p.flying && flightStatus.textContent !== text) flightStatus.textContent = text;
    if (dialog.open) place($('map-location'), p.x, p.z);
    for (const point of points) {
      if (visited.has(point.id) || Math.hypot(p.x - point.x, p.z - point.z) > point.radius) continue;
      visited.add(point.id);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...visited])); } catch { /* 存不了就只在本次访问里记 */ }
      refreshVisited();
      say(`到达 ${point.name}`);
    }
  }

  // ---------- 按钮与快捷键 ----------
  flyButton.addEventListener('click', () => { walk.toggleFlight(); canvas.focus(); });
  $('walk-exit').addEventListener('click', () => walk.stop());
  $('walk-gate').addEventListener('click', () => { walk.placeAtGate(); closeMap(); canvas.focus(); });
  $('walk-map').addEventListener('click', () => (dialog.open ? closeMap() : openMap()));
  envButton.addEventListener('click', () => setEnvironment(!document.body.classList.contains('env-open')));
  $('map-close').addEventListener('click', closeMap);
  dialog.addEventListener('close', () => { canvas.focus(); requestRender(); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) closeMap(); });   // 点遮罩关闭
  canvas.addEventListener('click', () => { if (walk.active && document.body.classList.contains('env-open')) setEnvironment(false); });

  document.addEventListener('keydown', (e) => {
    if (!walk.active || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Escape' && document.body.classList.contains('env-open')) { setEnvironment(false); return; }
    if (e.code === 'KeyM') { e.preventDefault(); if (dialog.open) closeMap(); else openMap(); }
    if (dialog.open) return;
    if (e.code === 'KeyE') { e.preventDefault(); setEnvironment(!document.body.classList.contains('env-open')); }
    if (e.code === 'KeyR') { walk.placeAtGate(); }
  }, { capture: true });

  // ---------- 漫游事件 ----------
  walk.addEventListener('start', () => { nextReport = 0; walk.hintOverride = null; updateHint(); });
  walk.addEventListener('stop', () => {
    setEnvironment(false);
    closeMap();
    flightStatus.hidden = true;
    notice.hidden = true;
    updateHint();
  });
  walk.addEventListener('lock', () => { walk.hintOverride = null; updateHint(); });
  walk.addEventListener('lockfailed', () => { walk.hintOverride = '按住画面拖动视角 · WASD 移动 · F 飞行'; updateHint(); });
  walk.addEventListener('flight', ({ flying }) => {
    flyButton.setAttribute('aria-pressed', String(flying));
    nextReport = 0;
  });
  walk.addEventListener('notice', ({ text }) => say(text));

  return { tick, say, hud, setEnvironment };
}
