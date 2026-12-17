import { bindWindowClose, WINDOW_CLOSE_HINT } from './window-close.js';
const paths = {
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15"/>',
  log: '<path d="M5 3h13v18H5zM8 7h7m-7 4h7m-7 4h4"/>',
  flag: '<path d="M5 22V3m0 2c5-6 9 4 15-1v10c-6 5-10-5-15 1"/>',
  build: '<path d="m12 3 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5m-9 5v8"/>',
  journal: '<path d="M5 4h13a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2V6a2 2 0 0 1 1-2Zm2 12h13M8 8h7m-7 4h4"/>',
  atlas: '<path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>',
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
  sparkle: '<path d="m12 3 2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z"/>',
};

export function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

export const pages = [
  ['explore', '地图', 'map', 'M'],
  ['activities', '活动', 'sparkle', 'Y'],
  ['plaza', '公告', 'log', 'H'],
  ['codex', '图鉴', 'atlas', '7'],
  ['bag', '背包', 'bag', 'K'],
  ['status', '钱包', 'status', 'O'],
  ['pause', '设置', 'settings', 'Esc'],
];

const page = id => pages.find(item => item[0] === id);

// 菜单顺序：手机和电脑共用这一套（手机端额外多出「时间环境 / 切换视角 / 我的校园 / 分享」四项）。
// 排法按使用频率：拍照 → 地图 → 任务 → 图鉴 → 挑战 → 工坊 → 背包 → 钱包 → AI 搭档，
// 环境与视角类放后面，隐藏 UI 和设置收尾。原来「手机」夹在中间、相机反而难找，顺手改名「拍照」。
export const menuOrder = [
  ['phone', '拍照', 'camera', 'P'],
  page('explore'),
  page('activities'),
  ['plaza-notice', '公告板', 'log', null],
  ['plaza-rank', '排行榜', 'flag', null],
  ['plaza-flea', '跳蚤市场', 'bag', null],
  page('codex'),
  page('bag'),
  page('status'),
  ['time', '时间环境', 'clock', null, 'touch'],
  ['view', '切换视角', 'eye', null, 'touch'],
  ['profile', '我的校园', 'avatar', null, 'touch'],
  ['share', '分享', 'share', null, 'touch'],
  ['hide', '隐藏 UI', 'eye', 'U'],
  ['pause', '设置', 'settings', null],
];

// 兼容旧名字：其它地方还在引用 menuShortcuts
export const menuShortcuts = menuOrder;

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
          <button type="button" id="echo-menu-login" data-tab="login">微信登录</button>
          ${(() => {
            // 切换视角 / 我的校园 / 分享 本来是顶栏按钮，手机端把它们搬到菜单里的固定位置；
            // 其余项直接生成按钮（时间环境只在手机端出现，桌面上走日历那颗按钮）
            const moved = ['view', 'profile', 'share'];
            return menuOrder
              .filter(([, , , , only]) => !only || (only === 'touch') === touchMode)
              .map(([id, label, symbol, key]) => {
                if (touchMode && moved.includes(id)) return `<span data-menu-slot="${id}"></span>`;
                return `<button type="button"${id === 'pause' ? ' id="echo-pause"' : ''} data-tab="${id}"${!touchMode && key ? ' aria-keyshortcuts="' + key + '"' : ''}>${icon(symbol)}<span>${label}</span>${!touchMode && key ? '<kbd>' + key + '</kbd>' : ''}</button>`;
              })
              .join('\n          ');
          })()}
        </nav>
      </div>
    </header>
    ${touchMode?'<div id="echo-mobile-left">':''}
    <aside id="echo-mission" class="echo-mission" aria-label="当前任务" hidden>
      <div class="echo-tracker-head">${icon('target')}<span id="echo-current-mode">主线追踪</span></div>
      <div class="echo-mission-heading"><h2 id="echo-mission-title"></h2><button type="button" id="echo-task-exit" class="echo-exit" hidden>退出任务</button></div><p id="echo-objective"></p>
      <button type="button" id="echo-task-jump" aria-keyshortcuts="T" hidden><span>快速跳转</span><kbd aria-hidden="true">T</kbd></button>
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
      <button type="button" id="echo-photo-shortcut">${icon('camera')}<span>拍照</span></button>
      <button type="button" id="echo-film-shortcut">${icon('eye')}<span>自由运镜</span></button>
    </nav>`}
      <div class="echo-performance" aria-label="渲染状态">
        <span id="echo-resolution" title="当前内部渲染分辨率">分辨率 —</span>
        <span id="echo-fps" title="静止时按需绘制">帧率 —</span>
      </div>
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
      <p class="echo-film-keyboard">W / S 沿准心飞行 · A / D 平移 · 可穿墙自由通行</p>
      <p class="echo-film-keyboard">空格上升 · C 下降 · Shift 双倍速 · 滚轮变焦</p>
      <p class="echo-film-keyboard">右键锁定 / 释放 · 1–4 运镜 · M 巡游 · N 无人机 · I 退出</p>
      <div class="echo-row">
        <button type="button" data-film="drone">无人机 <kbd>N</kbd></button>
        <button type="button" data-film="cruise">定速巡航 <kbd>F</kbd></button>
        <button type="button" data-film="tour">电影巡游 <kbd>M</kbd></button>
        <button type="button" data-film="record">录制短片 <kbd>R</kbd></button>
        <button type="button" data-film="target">选目标 <kbd>T</kbd></button>
        <button type="button" data-film="manual">手动飞行 <kbd>G</kbd></button>
        <button type="button" data-film="photo">拍照 <kbd>P</kbd></button>
        <button type="button" data-film="hide">隐藏界面 <kbd>H</kbd></button>
        <button type="button" data-film="env" aria-expanded="false">切换环境</button>
        <button type="button" data-film="reel" aria-expanded="false">运镜出片</button>
        <button type="button" data-film="close">退出自由视角</button>
      </div>
      <section data-film-env hidden aria-label="自由视角环境设置">
        <div class="echo-film-env-row">
          <span>时间 <strong data-film-time-read>15:15</strong></span>
          <input type="range" data-film-time min="0" max="1435" step="5" value="915" aria-label="调节时间" />
          <div class="echo-film-env-chips">
            <button type="button" data-env-preset="6.5">清晨</button>
            <button type="button" data-env-preset="15.25">午后</button>
            <button type="button" data-env-preset="18.75">日落</button>
            <button type="button" data-env-preset="21.5">夜晚</button>
            <button type="button" data-env-preset="auto">实时</button>
          </div>
        </div>
        <div class="echo-film-env-row">
          <span>季节</span>
          <div class="echo-film-env-chips">
            <button type="button" data-env-season="">自动</button>
            <button type="button" data-env-season="spring">春</button>
            <button type="button" data-env-season="summer">夏</button>
            <button type="button" data-env-season="autumn">秋</button>
            <button type="button" data-env-season="winter">冬</button>
          </div>
        </div>
        <div class="echo-film-env-row">
          <span>天气</span>
          <div class="echo-film-env-chips">
            <button type="button" data-env-weather="">自动</button>
            <button type="button" data-env-weather="sunny">晴</button>
            <button type="button" data-env-weather="cloudy">多云</button>
            <button type="button" data-env-weather="overcast">阴</button>
            <button type="button" data-env-weather="rainy">雨</button>
            <button type="button" data-env-weather="snowy">雪</button>
            <button type="button" data-env-weather="foggy">雾</button>
          </div>
        </div>
      </section>
      <section data-reel hidden aria-label="运镜出片">
        <p>点画面或从列表添加目标，按列表顺序录制。</p>
        <select aria-label="选择录制目标"></select>
        <div class="echo-row">
          <button type="button" data-film="addReel">添加目标</button>
          <button type="button" data-film="libraryReel">图书馆长镜头</button>
        </div>
        <div class="echo-row">
          <select data-reel-mode aria-label="剪辑方式">
            <option value="continuous">一镜到底</option>
            <option value="cuts">分镜转切</option>
          </select>
          <select data-reel-style aria-label="运镜手法">
            <option value="dolly">推拉变焦</option>
            <option value="push">推进</option>
            <option value="orbit">环绕</option>
            <option value="slide">平移</option>
          </select>
        </div>
        <ol aria-label="经过顺序"></ol>
        <div class="echo-row">
          <button type="button" data-film="exportReel">一键出片</button>
          <button type="button" data-film="clearReel">清空</button>
        </div>
      </section>
    </aside>
    <section class="echo-phone" id="echo-phone" aria-label="校园相机" hidden>
      <div class="echo-phone-layout">
        <header class="echo-phone-head"><strong>校园相机</strong><button type="button" data-phone="close" aria-label="关闭相机" aria-keyshortcuts="Space Escape">×${WINDOW_CLOSE_HINT}</button></header>
        <div class="echo-phone-view" tabindex="0" aria-label="照片取景范围，拖动屏幕调整视角，左摇杆移动人物，右摇杆升降相机">
          <i aria-hidden="true"></i><span class="echo-photo-corners" aria-hidden="true"></span>
          <div class="echo-photo-modes" role="group" aria-label="相机视角">
            <button type="button" data-phone="first" aria-pressed="false">第一人称</button>
            <button type="button" data-phone="third" aria-pressed="false">第三人称</button>
            <button type="button" data-phone="free" aria-pressed="false" hidden>自由机位</button>
          </div>
          <div class="echo-photo-stick echo-photo-stick--move" data-photo-stick="move" role="group" aria-label="移动人物"><i aria-hidden="true"></i></div>
          <div class="echo-photo-stick echo-photo-stick--lift" data-photo-stick="lift" role="group" aria-label="升降相机"><i aria-hidden="true"></i></div>
          <label class="echo-photo-zoom">变焦 <input aria-label="变焦" type="range" min="0.7" max="3" step="0.1" value="1"><span>1×</span></label>
        </div>
        <div class="echo-photo-rail">
          <button type="button" class="echo-shutter" data-phone="shutter" aria-label="按下快门" title="Enter 拍照"></button>
          <div class="echo-photo-group" role="group" aria-label="照片方向">
            <button type="button" data-phone="format" aria-label="切换横竖屏比例">横屏</button>
          </div>
          <div class="echo-photo-group" role="group" aria-label="专业摄影">
            <button type="button" data-phone="pro" aria-expanded="false" aria-controls="echo-photo-pro">专业</button>
          </div>
        </div>
        <output role="status">拖动屏幕转视角 · 左摇杆移动 · 右摇杆升降 · 快门拍照</output>
      </div>
      <section class="echo-photo-pro" id="echo-photo-pro" aria-label="专业摄影设置" hidden>
        <header><strong>专业摄影</strong><button type="button" data-pro-close aria-label="收起专业面板">收起</button></header>
        <label class="echo-pro-row">
          <span>焦距 <output data-pro-read="focal">33 mm</output></span>
          <input type="range" data-pro="focal" min="12" max="180" step="1" value="33" aria-label="焦距（等效毫米）" />
        </label>
        <label class="echo-pro-row">
          <span>曝光 <output data-pro-read="exposure">+0.0 EV</output></span>
          <input type="range" data-pro="exposure" min="-2" max="2" step="0.1" value="0" aria-label="曝光补偿（EV）" />
        </label>
        <div class="echo-pro-row">
          <span>胶片色调</span>
          <div class="echo-pro-chips">
            <button type="button" data-pro-film="none" aria-pressed="true">原片</button>
            <button type="button" data-pro-film="warm" aria-pressed="false">暖阳</button>
            <button type="button" data-pro-film="cool" aria-pressed="false">清冷</button>
            <button type="button" data-pro-film="film" aria-pressed="false">胶片</button>
            <button type="button" data-pro-film="mono" aria-pressed="false">黑白</button>
            <button type="button" data-pro-film="retro" aria-pressed="false">复古</button>
          </div>
        </div>
        <div class="echo-pro-row">
          <span>慢门</span>
          <div class="echo-pro-chips">
            <button type="button" data-pro-slow="0" aria-pressed="true">关闭</button>
            <button type="button" data-pro-slow="2" aria-pressed="false">2 秒</button>
            <button type="button" data-pro-slow="4" aria-pressed="false">4 秒</button>
          </div>
        </div>
        <div class="echo-pro-row">
          <span>延时</span>
          <div class="echo-pro-chips">
            <button type="button" data-pro-timer="0" aria-pressed="true">关闭</button>
            <button type="button" data-pro-timer="3" aria-pressed="false">3 秒</button>
            <button type="button" data-pro-timer="10" aria-pressed="false">10 秒</button>
          </div>
        </div>
        <div class="echo-pro-row echo-pro-actions">
          <button type="button" data-pro="reset">恢复默认</button>
        </div>
      </section>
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
    // 菜单里给「切换视角 / 我的校园 / 分享」留了固定位置，把顶栏那两个按钮和分享键按顺序搬进去
    for (const slot of shortcuts.querySelectorAll('[data-menu-slot]')) {
      const node={view,profile,share:document.getElementById('echo-share')}[slot.dataset.menuSlot];
      if (!node) { slot.remove(); continue; }
      node.classList.add('echo-menu-entry');
      slot.replaceWith(node);
    }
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
    if(focus&&!touchMode) (open?shortcuts.querySelector('button'):toggle).focus();
  }
  toggle.addEventListener('click',()=>setMenu(shortcuts.hidden,true));
  document.addEventListener('click',event=>{
    if (!shortcuts.hidden&&!toggle.contains(event.target)) setMenu(false);
  });
  return {closeMenu:()=>setMenu(false)};
}
