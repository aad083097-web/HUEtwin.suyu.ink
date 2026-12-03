import { bindWindowClose, WINDOW_CLOSE_HINT } from './window-close.js';
const paths = {
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15"/>',
  log: '<path d="M5 3h13v18H5zM8 7h7m-7 4h7m-7 4h4"/>',
  flag: '<path d="M5 22V3m0 2c5-6 9 4 15-1v10c-6 5-10-5-15 1"/>',
  build: '<path d="m12 3 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5m-9 5v8"/>',
  journal: '<path d="M5 4h13a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2V6a2 2 0 0 1 1-2Zm2 12h13M8 8h7m-7 4h4"/>',
  chat: '<path d="M4 5h16v11h-9l-5 4v-4H4zM8 9h8m-8 3h5"/>',
  avatar: '<circle cx="12" cy="8" r="3.2"/><path d="M5 20v-1.5a7 5 0 0 1 14 0V20"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  jump: '<circle cx="15.7" cy="4.7" r="2"/><path d="m12.9 8.1-2.7 4.8 4.2 2.5-2.1 4.1M10.2 12.9l-3.3 2.6-3-1m9-6.4 3.9 2.2 3.1-2.1M12.9 8.1l-4.3.8-2.2 2.7m10.4 8.4h3.8"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="17" r="2" fill="currentColor"/>',
  eyeClosed: '<path d="M3 8c2.5 3 5.5 4.5 9 4.5S18.5 11 21 8M6 11l-2 3m8-1.5V16m6-5 2 3"/>',
  eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  target: '<path d="m12 2 10 10-10 10L2 12z"/><circle cx="12" cy="12" r="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  camera: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="m8 6 2-3h4l2 3"/><circle cx="12" cy="12" r="3"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3zm13 0a4.5 4.5 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  world: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  swap: '<path d="M4 8h15l-3-3m4 11H5l3 3"/>',
  share: '<path d="M12 15V3m-4 4 4-4 4 4M7 11H4v9h16v-9h-3"/>',
  fish: '<path d="M17 5v10a4 4 0 1 1-4-4m-3 3 3-3 3 3m1-9V3"/>',
  bag: '<rect x="4" y="8" width="16" height="13" rx="2"/><path d="M8 8V6a4 4 0 0 1 8 0v2M4 13h16m-10 0v3h4v-3"/>',
  status: '<path d="M3 12h4l3-6 4 12 3-6h4"/><rect x="2" y="3" width="20" height="18" rx="3"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 18h4"/>',
  fishShape: '<path d="M3 12s4-5 9-5c3 0 5 3 5 5s-2 5-5 5c-5 0-9-5-9-5Zm14 0 4-4v8zM7 11h.1"/>',
  mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 3v7M6 10h12"/><path d="M8.5 6.5h1" stroke-width="2.5"/>',
};

export function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

export const pages = [
  ['explore', '地图', 'map', 'M'],
  ['story', '任务', 'log', 'J'],
  ['survival', '挑战', 'flag', 'N'],
  ['create', '工坊', 'build', '4'],
  ['journal', '手记', 'journal', '5'],
  ['partner', 'AI 搭档', 'chat', '6'],
  ['bag', '背包', 'bag', 'K'],
  ['status', '状态', 'status', 'O'],
];

export const menuShortcuts = [
  ...pages.slice(0,4),
  pages[6],
  ['phone','手机','phone','P'],
  pages[5],
  pages[7],
  ['hide','隐藏 UI','eye','U'],
];

export function mountInterface(touchMode) {
  bindWindowClose();
  document.body.insertAdjacentHTML('beforeend', `
    <header class="echo-top" aria-label="世界状态">
      <div class="echo-mark"><span class="campus-sigil" aria-hidden="true"></span>
        <div><strong>校园回声</strong><small id="echo-place">南门</small></div>
      </div>
      <div class="echo-compass" aria-label="角色朝向">
        <span aria-hidden="true">· · ┊ · ·</span><output id="echo-bearing">北 · 000°</output><span aria-hidden="true">· · ┊ · ·</span>
      </div>
      <div class="echo-top-actions">
        <button id="echo-calendar" class="echo-calendar" type="button" aria-label="打开时间与环境">${icon('clock')}
          <span class="echo-calendar-readout">
            <strong><span id="echo-clock">--:--</span><span id="echo-season"></span></strong>
            <span class="echo-calendar-meta"><small id="echo-date"></small><small id="echo-clock-mode" hidden>夜骑演练</small></span>
          </span>
        </button>
        ${touchMode?`<button id="echo-profile" class="echo-icon-button echo-profile" type="button" aria-label="我的校园">${icon('avatar')}</button>`:''}
        <button id="echo-mobile-menu" class="echo-icon-button" type="button" aria-expanded="false" aria-controls="echo-menu" aria-label="菜单">${icon('menu')}${touchMode?'':'<span>菜单</span>'}</button>
        <button id="echo-share" class="echo-icon-button" type="button" title="分享" aria-label="分享">${icon('share')}<span>分享</span></button>
        <nav class="echo-menu" id="echo-menu" aria-label="游戏菜单" hidden>
          ${menuShortcuts.map(([id,label,symbol,key])=>`<button type="button" data-tab="${id}"${touchMode?'':' aria-keyshortcuts="'+key+'"'}>${icon(symbol)}<span>${label}</span>${touchMode?'':'<kbd>'+key+'</kbd>'}</button>`).join('')}
          <button id="echo-pause" type="button" data-tab="pause">${icon('settings')}<span>设置</span></button>
          ${touchMode?`<button type="button" data-tab="time">${icon('clock')}<span>时间环境</span></button>`:''}
        </nav>
      </div>
    </header>
    ${touchMode?'<div id="echo-mobile-left">':''}
    <aside id="echo-mission" class="echo-mission" aria-label="当前任务" hidden>
      <div class="echo-tracker-head">${icon('target')}<span id="echo-current-mode">主线追踪</span></div>
      <h2 id="echo-mission-title"></h2><p id="echo-objective"></p>
      <button type="button" id="echo-task-jump" hidden>快速跳转</button>
      <button type="button" id="echo-task-action" hidden><kbd>J</kbd><span>任务详情</span></button>
      ${touchMode?'<button type="button" id="echo-mobile-task" aria-label="打开任务"></button>':''}
      <div class="echo-progress"><span id="echo-track"></span><output id="echo-resources"></output></div>
    </aside>
    ${touchMode?'</div><div id="echo-mobile-social"></div>':''}
    <span class="echo-aim" aria-hidden="true"></span>
    <div class="echo-prompt" id="echo-interaction-prompt" aria-label="附近互动" hidden>
      <button type="button" id="echo-interact" hidden><kbd>F</kbd><span></span></button>
    </div>
    <div class="echo-prompt echo-prompt--side" id="echo-side-prompt" aria-label="猫咪与钓鱼" hidden></div>
    <div class="echo-touch-controls" aria-label="触屏操作">
      <div class="echo-touch-stick" id="echo-touch-stick" aria-label="移动摇杆"><i aria-hidden="true"></i></div>
      <div class="echo-touch-actions">
        <button type="button" id="echo-touch-view" aria-label="切换视角">${icon('eye')}</button>
        <button type="button" id="echo-touch-boost" hidden>加速</button>
        <div class="echo-touch-vertical">
          <button type="button" id="echo-touch-jump" aria-label="跳跃">${icon('jump')}<span>跳跃</span></button>
        </div>
      </div>
    </div>
    <div class="echo-drive" aria-label="骑行工具"><output id="echo-speed" hidden></output>
      <button type="button" id="echo-bell" aria-label="响车铃" hidden><kbd>B</kbd> 车铃</button>
    </div>
    ${touchMode?'':`<nav class="echo-dock" aria-label="游戏快捷入口">
      <button type="button" id="echo-photo-shortcut">${icon('camera')}<span>拍照</span><kbd>P</kbd></button>
      <button type="button" id="echo-film-shortcut">${icon('eye')}<span>自由运镜</span><kbd>I</kbd></button>
    </nav>`}
    <button type="button" class="echo-icon-button" id="echo-hud-restore" hidden>恢复界面 <kbd>U</kbd></button>
    <section class="echo-camera-hud" id="echo-camera-hud" aria-label="自由视角" hidden>
      <p role="status"></p>
      <div class="echo-row" data-shots hidden>
        <button type="button" data-shot="orbit">环绕</button>
        <button type="button" data-shot="push">推进</button>
        <button type="button" data-shot="zoom">变焦</button>
        <button type="button" data-shot="slide">平移</button>
      </div>
    </section>
    <div id="echo-film-reticle" aria-hidden="true" hidden></div>
    <aside class="echo-film-tools" id="echo-film-tools" aria-label="自由视角快捷菜单" hidden>
      <strong>自由视角</strong>
      <p class="echo-film-keyboard">W / S 沿准心飞行 · A / D 平移</p>
      <p class="echo-film-keyboard">空格上升 · C 下降 · Shift 双倍速 · 滚轮变焦</p>
      <p class="echo-film-keyboard">右键锁定 / 释放 · 1–4 运镜 · I 退出</p>
      <div class="echo-row">
        <button type="button" data-film="target">选目标 <kbd>T</kbd></button>
        <button type="button" data-film="manual">手动飞行 <kbd>G</kbd></button>
        <button type="button" data-film="photo">拍照 <kbd>P</kbd></button>
        <button type="button" data-film="hide">隐藏界面 <kbd>H</kbd></button>
        <button type="button" data-film="close">退出自由视角</button>
      </div>
    </aside>
    <section class="echo-phone" id="echo-phone" aria-label="校园相机" hidden>
      <div class="echo-phone-layout">
        <header class="echo-phone-head"><strong>校园相机</strong><button type="button" data-phone="close" aria-label="关闭相机" aria-keyshortcuts="Space Escape">×${WINDOW_CLOSE_HINT}</button></header>
        <div class="echo-phone-view" tabindex="0" aria-label="照片取景范围，拖动调整视角，方向键移动人物">
          <i aria-hidden="true"></i><span class="echo-photo-corners" aria-hidden="true"></span>
          <div class="echo-photo-movement" role="group" aria-label="移动人物">
            <button type="button" data-photo-move="ArrowUp" aria-label="向前移动">↑</button>
            <button type="button" data-photo-move="ArrowLeft" aria-label="向左移动">←</button>
            <button type="button" data-photo-move="ArrowDown" aria-label="向后移动">↓</button>
            <button type="button" data-photo-move="ArrowRight" aria-label="向右移动">→</button>
          </div>
        </div>
        <div class="echo-photo-toolbar">
          <div class="echo-photo-group" role="group" aria-label="相机视角">
            <button type="button" data-phone="first" aria-pressed="false">第一人称</button>
            <button type="button" data-phone="third" aria-pressed="false">第三人称</button>
            <button type="button" data-phone="free" aria-pressed="false" hidden>自由机位</button>
          </div>
          <div class="echo-photo-group" role="group" aria-label="照片方向">
            <button type="button" data-phone="portrait" aria-pressed="true">竖屏</button>
            <button type="button" data-phone="landscape" aria-pressed="false">横屏</button>
          </div>
          <label class="echo-photo-zoom">变焦 <input aria-label="变焦" type="range" min="0.7" max="3" step="0.1" value="1"><span>1×</span></label>
          <button type="button" class="echo-shutter" data-phone="shutter" aria-label="按下快门" title="Enter 拍照"></button>
        </div>
        <output role="status">WASD / 方向键移动 · 拖动转动视角 · Enter 拍照</output>
      </div>
    </section>
    <p class="echo-control-tip" id="echo-control-tip"></p>
    <p class="echo-season-note" id="echo-season-note" role="status" hidden></p>
    <div class="echo-notice-stack" id="echo-notice-stack">
      <p class="echo-toast" id="echo-toast" role="status" hidden></p>
    </div>
    <dialog class="echo-dialog" id="echo-dialog" aria-labelledby="echo-dialog-title">
      <header><div><p class="echo-dialog-label">校园回声</p><h2 id="echo-dialog-title"></h2></div>
        <button type="button" id="echo-close" aria-label="关闭" aria-keyshortcuts="Space Escape">${icon('close')}${WINDOW_CLOSE_HINT}</button>
      </header>
      <nav class="echo-tabs" aria-label="游戏档案">
        ${pages.map(([id, label, symbol, key]) => `<button type="button" data-panel="${id}">${icon(symbol)} <span>${label}</span><kbd>${key}</kbd></button>`).join('')}
      </nav>
      <div class="echo-content" id="echo-content"></div>
    </dialog>`);
  const toggle=document.getElementById('echo-mobile-menu');
  const shortcuts=document.getElementById('echo-menu');
  if (touchMode) {
    const view=document.getElementById('echo-touch-view');
    const profile=document.getElementById('echo-profile');
    view.title='切换视角';
    view.insertAdjacentHTML('beforeend','<span>切换视角</span>');
    profile.insertAdjacentHTML('beforeend','<span>我的校园</span>');
    shortcuts.append(view,profile,document.getElementById('echo-share'));
    toggle.parentElement.prepend(document.getElementById('echo-speed'));
  }
  function setMenu(open,focus=false) {
    shortcuts.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
    if(open&&!touchMode) {
      toggle.setAttribute('aria-keyshortcuts','Space Escape');
      toggle.title='关闭菜单（空格 / Esc）';
    } else {
      toggle.removeAttribute('aria-keyshortcuts');
      toggle.title='';
    }
    if(focus) (open?shortcuts.querySelector('button'):toggle).focus();
  }
  toggle.addEventListener('click',()=>setMenu(shortcuts.hidden,true));
  document.addEventListener('click',event=>{
    if (!shortcuts.hidden&&!toggle.contains(event.target)) setMenu(false);
  });
  return {closeMenu:()=>setMenu(false)};
}
