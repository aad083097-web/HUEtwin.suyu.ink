import { createDormSystem, BUILDINGS } from './dorm-system.js?v=20261211-dorm14';

// 宿舍界面：快捷栏里的「回宿舍」按钮 + 一张选楼选层的面板。
// 按钮插在「拍照 / 自由运镜」后面（.echo-dock 里），触屏没有快捷栏时退回左下角浮窗。
// 样式跟着 echo.css 的变量走（--gold / --raised / --rule），没定义时用兜底色。
// 进宿舍前必须先退出指针锁定，否则鼠标不可见、按钮点不到。

const STYLE = `
#echo-dorm-shortcut[data-inside="true"]{border-color:var(--gold,#b4843c);color:var(--gold,#b4843c)}
#dorm-indoor{display:none;width:100%;aspect-ratio:1;box-sizing:border-box;border-radius:11px;
  padding:8px 6px;flex-direction:column;align-items:center;justify-content:center;gap:3px;text-align:center;
  background:radial-gradient(120% 100% at 50% 0%,#fdf7ea,#efe4d1);color:#3a332b}
#dorm-indoor svg{width:32px;height:32px;color:#a8823f;margin-bottom:1px}
#dorm-indoor b{font-size:.86rem;font-weight:700;letter-spacing:.02em;line-height:1.3;color:#2f2a24}
#dorm-indoor small{font-size:.7rem;color:#7d7466;line-height:1.35}
#dorm-indoor i{font-style:normal;margin-top:5px;padding:1px 9px;border-radius:999px;font-size:.62rem;
  letter-spacing:.14em;background:#b4843c;color:#fff}
body.dorm-inside .echo-map-button .echo-vector-map{display:none}
body.dorm-inside #dorm-indoor{display:flex}
#dorm-entry{position:fixed;z-index:9;left:18px;bottom:18px;display:flex;align-items:center;gap:7px;
  min-height:36px;padding:0 13px;border:1px solid var(--rule,#d9d2c4);border-radius:999px;
  background:var(--raised,#fbf8f2);color:var(--ink,#2f2a24);font:inherit;font-size:.78rem;
  box-shadow:0 6px 18px rgba(40,30,20,.16);cursor:pointer}
#dorm-entry:hover{border-color:var(--gold,#b4843c);color:var(--gold,#b4843c)}
#dorm-entry[data-inside="true"]{background:var(--gold,#b4843c);color:#fff;border-color:transparent}
#dorm-panel{position:fixed;z-index:10;left:50%;top:50%;transform:translate(-50%,-50%);
  width:min(560px,calc(100vw - 32px));max-height:min(76vh,620px);overflow:auto;
  padding:18px 20px 16px;border-radius:14px;background:#fbf8f2;color:#2f2a24;
  box-shadow:0 24px 60px rgba(30,22,14,.28);display:none}
#dorm-panel[data-open="true"]{display:block}
#dorm-panel h2{margin:0 0 2px;font-size:1.02rem;letter-spacing:.04em;color:#2f2a24}
#dorm-panel p{margin:0 0 14px;color:#8a8172;font-size:.74rem}
#dorm-panel h3{color:#8a8172}
.dorm-close{position:absolute;right:12px;top:10px;border:0;background:transparent;font-size:1.1rem;
  color:#8a8172;cursor:pointer;line-height:1}
.dorm-group{margin-bottom:14px}
.dorm-group h3{margin:0 0 7px;font-size:.72rem;font-weight:600;letter-spacing:.12em;color:var(--quiet,#8a8172)}
.dorm-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:7px}
.dorm-grid button{min-height:34px;padding:4px 8px;border:1px solid var(--rule,#d9d2c4);border-radius:8px;
  background:#fff;color:#3a332b;font:inherit;font-size:.75rem;cursor:pointer}
.dorm-grid button[aria-pressed="true"]{border-color:var(--gold,#b4843c);color:var(--gold,#b4843c);font-weight:700}
.dorm-actions{display:flex;gap:10px;align-items:center;margin-top:4px}
.dorm-actions button{min-height:36px;padding:0 16px;border-radius:9px;border:1px solid transparent;
  background:var(--gold,#b4843c);color:#fff;font:inherit;font-size:.8rem;cursor:pointer}
.dorm-actions button.ghost{background:transparent;color:#7d7466;border-color:#d9d2c4}
.dorm-note{font-size:.72rem;color:#8a8172}
#dorm-tip{position:fixed;z-index:9;left:50%;bottom:76px;transform:translateX(-50%);
  padding:7px 14px;border-radius:999px;background:rgba(24,20,16,.72);color:#fff;font-size:.74rem;
  opacity:0;pointer-events:none;transition:opacity .2s}
#dorm-tip[data-show="true"]{opacity:1}
`;

export function mountDormUI(twin) {
  if (document.getElementById('dorm-entry')) return null;
  const system = createDormSystem(twin);
  const buildings = system.buildings.length ? system.buildings : BUILDINGS.slice();
  let building = buildings.find(name => name === '第一社区 A 栋') || buildings[0];
  let floor = 6;
  let bay = null;   // null = 自动挑视野最好的一间

  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.append(style);

  // 快捷栏（桌面端）里插第三格，紧跟「拍照 / 自由运镜」；触屏没有快捷栏，退回左下角浮窗。
  const dock = document.querySelector('.echo-dock');
  const entry = document.createElement('button');
  entry.type = 'button';
  entry.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.2 12 4.4l8 6.8V20a.8.8 0 0 1-.8.8h-4.6V15H9.4v5.8H4.8A.8.8 0 0 1 4 20z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg><span>回宿舍</span>`;
  if (dock) {
    entry.id = 'echo-dorm-shortcut';
    dock.append(entry);
    // 桌面端快捷栏是两列网格（4fr 5fr），加第三格要一起改，否则会被压成两条竖条
    if (getComputedStyle(dock).display === 'grid') dock.style.gridTemplateColumns = 'minmax(0,3fr) minmax(0,4fr) minmax(0,3fr)';
  } else {
    entry.id = 'dorm-entry';
    entry.textContent = '回宿舍';
    document.body.append(entry);
  }

  // 室内时把地图换掉：这张矢量图是从旧模型导的，建筑轮廓和现在的整校 glb 差十几米，
  // 站在楼里任何一个点画上去都像"踩在楼顶/楼檐上"。索性换成室内卡，信息更准。
  const mapButton = document.querySelector('.echo-map-button');
  const indoorCard = document.createElement('div');
  indoorCard.id = 'dorm-indoor';
  indoorCard.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18v-6h18v6M5 12V8.5A1.5 1.5 0 0 1 6.5 7H13v5M3 18a1.6 1.6 0 0 0 1.6 1.6h14.8A1.6 1.6 0 0 0 21 18M8.5 7V5.4A1.4 1.4 0 0 1 9.9 4h2.2a1.4 1.4 0 0 1 1.4 1.4V7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg><b></b><small></small><i>室 内</i>`;
  if (mapButton) mapButton.append(indoorCard);
  else document.body.append(indoorCard);

  const panel = document.createElement('div');
  panel.id = 'dorm-panel';
  panel.innerHTML = `
    <button class="dorm-close" type="button" aria-label="关闭">×</button>
    <h2>回宿舍</h2>
    <p>选一栋楼、一层楼，进去就是那间宿舍；窗外是校内实时场景，不是贴图。</p>
    <div class="dorm-group"><h3>楼栋</h3><div class="dorm-grid" data-buildings></div></div>
    <div class="dorm-group"><h3>楼层</h3><div class="dorm-grid" data-floors></div></div>
    <div class="dorm-group"><h3>房间</h3><div class="dorm-grid" data-bays></div></div>
    <div class="dorm-actions">
      <button type="button" data-enter>进去</button>
      <button type="button" class="ghost" data-leave>回校园</button>
      <span class="dorm-note" data-status></span>
    </div>`;
  document.body.append(panel);

  const tip = document.createElement('div');
  tip.id = 'dorm-tip';
  document.body.append(tip);

  const buildingBox = panel.querySelector('[data-buildings]');
  const floorBox = panel.querySelector('[data-floors]');
  const bayBox = panel.querySelector('[data-bays]');
  const status = panel.querySelector('[data-status]');

  const paint = () => {
    buildingBox.innerHTML = '';
    for (const name of buildings) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.setAttribute('aria-pressed', String(name === building));
      button.onclick = () => { building = name; paint(); };
      buildingBox.append(button);
    }
    floorBox.innerHTML = '';
    for (let index = 1; index <= 6; index++) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${index} 楼`;
      button.setAttribute('aria-pressed', String(index === floor));
      button.onclick = () => { floor = index; paint(); };
      floorBox.append(button);
    }
    bayBox.innerHTML = '';
    const auto = document.createElement('button');
    auto.type = 'button';
    auto.textContent = '自动（视野最好）';
    auto.setAttribute('aria-pressed', String(bay === null));
    auto.onclick = () => { bay = null; paint(); };
    bayBox.append(auto);
    const bays = system.bayCount(building, floor) || 4;
    for (let index = 0; index < bays; index++) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `第 ${index + 1} 间`;
      button.setAttribute('aria-pressed', String(index === bay));
      button.onclick = () => { bay = index; paint(); };
      bayBox.append(button);
    }
    entry.dataset.inside = String(system.inside);
    entry.setAttribute('aria-pressed', String(system.inside));
    const caption = entry.querySelector('span');
    if (caption) caption.textContent = system.inside ? '回校园' : '回宿舍';
    else entry.textContent = system.inside ? '回校园' : '回宿舍';
    status.textContent = system.inside && system.room
      ? `现在在 ${system.room.building.replace('第一社区 ', '')} ${system.room.floor} 楼`
      : '';
    document.body.classList.toggle('dorm-inside', system.inside);
    if (system.inside && system.room) {
      indoorCard.querySelector('b').textContent = system.room.building.replace('第一社区 ', '');
      indoorCard.querySelector('small').textContent = `${system.room.floor} 楼 · ${system.room.bay + 1} 号房`;
    }
    entry.onclick = () => {
      if (system.inside) { leave(); return; }
      open();
    };
  };

  const open = () => {
    document.exitPointerLock?.();
    panel.dataset.open = 'true';
    paint();
  };
  const close = () => { panel.dataset.open = 'false'; };

  const enter = () => {
    const result = system.enter({ building, floor, bay });
    if (result.error) {
      status.textContent = result.error;
      return;
    }
    floor = result.floor;
    if (bay !== null) bay = result.bay;
    close();
    paint();
    showTip('已回到宿舍 · 按 Esc 或点快捷栏「回校园」出去');
  };
  const leave = () => {
    const result = system.leave();
    if (result.error) { status.textContent = result.error; return; }
    close();
    paint();
    showTip('已回到校园');
  };

  let tipTimer = 0;
  const showTip = text => {
    tip.textContent = text;
    tip.dataset.show = 'true';
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => { tip.dataset.show = 'false'; }, 4200);
  };

  panel.querySelector('.dorm-close').onclick = close;
  panel.querySelector('[data-enter]').onclick = enter;
  panel.querySelector('[data-leave]').onclick = leave;
  panel.addEventListener('pointerdown', event => event.stopPropagation());
  entry.addEventListener('pointerdown', event => event.stopPropagation());

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (panel.dataset.open === 'true') close();
    else if (system.inside) leave();
  });

  paint();
  system.onChange(paint);
  twin.dorm = system;
  return system;
}
