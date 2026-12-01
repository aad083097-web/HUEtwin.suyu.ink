const paths = {
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15"/>',
  log: '<path d="M5 3h13v18H5zM8 7h7m-7 4h7m-7 4h4"/>',
  flag: '<path d="M5 22V3m0 2c5-6 9 4 15-1v10c-6 5-10-5-15 1"/>',
  build: '<path d="m12 3 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5m-9 5v8"/>',
  journal: '<path d="M5 4h13a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2V6a2 2 0 0 1 1-2Zm2 12h13M8 8h7m-7 4h4"/>',
  chat: '<path d="M4 5h16v11h-9l-5 4v-4H4zM8 9h8m-8 3h5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  target: '<path d="m12 2 10 10-10 10L2 12z"/><circle cx="12" cy="12" r="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  camera: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="m8 6 2-3h4l2 3"/><circle cx="12" cy="12" r="3"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3zm13 0a4.5 4.5 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
};

export function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

export const pages = [
  ['explore', '地图', 'map', 'M'],
  ['story', '任务', 'log', 'J'],
  ['survival', '挑战', 'flag', '3'],
  ['create', '工坊', 'build', '4'],
  ['journal', '手记', 'journal', '5'],
  ['partner', '同行', 'chat', '6'],
];

export function mountInterface() {
  document.body.insertAdjacentHTML('beforeend', `
    <header class="echo-top" aria-label="世界状态">
      <div class="echo-mark"><span class="campus-sigil" aria-hidden="true"></span>
        <div><strong>校园回声</strong><small id="echo-place">南门</small></div>
      </div>
      <div class="echo-compass" aria-label="角色朝向">
        <span aria-hidden="true">· · ┊ · ·</span><output id="echo-bearing">北 · 000°</output><span aria-hidden="true">· · ┊ · ·</span>
      </div>
      <div class="echo-top-actions">
        <div class="echo-calendar">${icon('clock')}
          <div><small id="echo-day">第 1 天</small><strong><span id="echo-clock">08:40</span><span id="echo-weather"></span></strong></div>
        </div>
        <button id="echo-pause" class="echo-icon-button" type="button" title="暂停菜单（Esc）" aria-label="暂停菜单">${icon('menu')}</button>
      </div>
    </header>
    <aside id="echo-mission" class="echo-mission" aria-label="当前任务" hidden>
      <div class="echo-tracker-head">${icon('target')}<span id="echo-current-mode">主线追踪</span></div>
      <h2 id="echo-mission-title"></h2><p id="echo-objective"></p>
      <button type="button" id="echo-task-action" hidden><kbd>J</kbd><span>任务详情</span></button>
      <div class="echo-progress"><span id="echo-track"></span><output id="echo-resources"></output></div>
    </aside>
    <span class="echo-aim" aria-hidden="true"></span>
    <div class="echo-prompt">
      <button type="button" id="echo-interact" hidden><kbd>E</kbd><span></span></button>
      <button type="button" id="echo-next-action" title="切换附近目标" hidden><kbd>R</kbd><span></span></button>
    </div>
    <div class="echo-drive" aria-label="骑行工具"><output id="echo-speed" hidden></output>
      <button type="button" id="echo-bell" aria-label="响车铃" hidden><kbd>B</kbd> 车铃</button>
    </div>
    <nav class="echo-dock" aria-label="游戏快捷入口">
      <button type="button" data-tab="explore">${icon('map')}地图 <kbd>M</kbd></button>
      <button type="button" data-tab="story">${icon('log')}任务 <kbd>J</kbd></button>
      <button type="button" id="echo-view">${icon('camera')}运镜 <kbd>V</kbd></button>
    </nav>
    <section class="echo-camera-hud" id="echo-camera-hud" aria-label="自由运镜" hidden>
      <div><strong>自由运镜</strong><span>左键环绕 · 右键平移 · 滚轮推拉 · WASD 移动 · Q/E 升降 · Shift 加速</span></div>
      <button type="button">返回角色 <kbd>V</kbd></button>
    </section>
    <p class="echo-control-tip" id="echo-control-tip">WASD 移动 · 点击场景控制视角</p>
    <p class="echo-toast" id="echo-toast" role="status" hidden></p>
    <dialog class="echo-dialog" id="echo-dialog" aria-labelledby="echo-dialog-title">
      <header><div><p class="echo-dialog-label">校园回声</p><h2 id="echo-dialog-title"></h2></div>
        <button type="button" id="echo-close" aria-label="关闭">${icon('close')}<kbd>Esc</kbd></button>
      </header>
      <nav class="echo-tabs" aria-label="游戏档案">
        ${pages.map(([id, label, symbol, key]) => `<button type="button" data-panel="${id}">${icon(symbol)} <span>${label}</span><kbd>${key}</kbd></button>`).join('')}
      </nav>
      <div class="echo-content" id="echo-content"></div>
    </dialog>`);
}
