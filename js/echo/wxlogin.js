// 校园回声 · 微信登录（只挡在线功能，不影响单机）
import { PRESETS, loadProfile, saveProfile, createPreview } from './appearance.js';

const SESSION_KEY = 'campus-wx-session';
const API = new URL('echo-api/wx/', location.href).toString();
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let qrLoading = null;
function loadQr() {
  if (window.QRCode) return Promise.resolve(true);
  if (qrLoading) return qrLoading;
  qrLoading = new Promise(resolve => {
    const script = document.createElement('script');
    script.src = new URL('../../libs/qrcode.min.js', import.meta.url).toString();
    script.onload = () => resolve(!!window.QRCode);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return qrLoading;
}
function paintQr(box, text) {
  const empty = box.querySelector('.wx-qr-empty');
  box.querySelectorAll('canvas, img').forEach(node => node.remove());
  if (empty) { empty.hidden = false; empty.textContent = '正在生成二维码…'; }
  loadQr().then(ok => {
    if (!ok) { if (empty) empty.textContent = '二维码组件没加载出来，刷新页面再试'; return; }
    box.querySelectorAll('canvas, img').forEach(node => node.remove());
    if (empty) empty.hidden = true;
    new window.QRCode(box, { text, width: 200, height: 200, correctLevel: window.QRCode.CorrectLevel.L });
  });
}

function read(key) { try { return localStorage.getItem(key) || ''; } catch { return ''; } }
function write(key, value) { try { localStorage.setItem(key, value); } catch { /* 隐私模式 */ } }

let session = read(SESSION_KEY);
let user = null;
let pending = null;
let ui = null;
let onLogin = () => {};
let liveRef = null;

// 从微信授权回跳的地址里接住 session
(function capture() {
  try {
    const url = new URL(location.href);
    const value = url.searchParams.get('wx_session');
    if (!value) return;
    session = value;
    write(SESSION_KEY, value);
    url.searchParams.delete('wx_session');
    history.replaceState(null, '', url.toString());
  } catch { /* ignore */ }
})();

async function api(path, options = {}) {
  const res = await fetch(API + path, { cache: 'no-store', ...options });
  return res.json();
}

export function getSession() { return session; }
export function getUser() { return user; }
export function isLogged() { return !!session && !!user; }

export async function refresh() {
  if (!session) return null;
  try {
    const data = await api(`me?session=${encodeURIComponent(session)}`);
    if (data.ok) { user = data.user; return user; }
  } catch { /* 网络不好先当作没登录 */ }
  session = ''; user = null; write(SESSION_KEY, '');
  return null;
}

function close() {
  if (!ui) return;
  ui.remove();
  ui = null;
}

function mount(html, cls = '') {
  close();
  ui = document.createElement('div');
  ui.className = `wx-gate ${cls}`;
  ui.innerHTML = html;
  document.body.appendChild(ui);
  return ui;
}

// ---------- 扫码登录 ----------
export function openLogin() {
  if (pending) return pending;
  pending = new Promise(resolve => {
    let alive = true;
    let ticket = '';
    const wechat = /MicroMessenger/i.test(navigator.userAgent);
    const box = mount(`
      <div class="wx-card" role="dialog" aria-modal="true" aria-label="微信登录">
        <button type="button" class="wx-x" aria-label="关闭">×</button>
        <div class="wx-brand">
          <i class="wx-logo" aria-hidden="true">微</i>
          <div><b>微信登录</b><span>校园回声 · 在线模式</span></div>
        </div>
        <div class="wx-body">
          <div class="wx-qr">
            <img alt="微信登录二维码" hidden>
            <div class="wx-qr-empty">正在获取二维码…</div>
          </div>
          <div class="wx-side">
            <strong>扫码进入校园</strong>
            <p>用微信扫一扫，授权后自动登录。第一次登录需要填一下昵称和资料。</p>
            <ul><li>好友、私聊、公屏要用</li><li>单机剧情不用登录</li></ul>
          </div>
        </div>
        <p class="wx-state" role="status">等待扫码…</p>
        <div class="wx-actions">
          <button type="button" class="wx-refresh">刷新二维码</button>
          ${wechat ? '<a class="wx-wechat" href="#">微信一键登录</a>' : ''}
          <button type="button" class="wx-dev" hidden>模拟扫码（开发）</button>
        </div>
        <p class="wx-note">登录状态只存在这台设备上；换设备需要重新扫码。</p>
      </div>`);

    const stateNode = box.querySelector('.wx-state');
    const qrBox = box.querySelector('.wx-qr');
    const empty = box.querySelector('.wx-qr-empty');
    const devButton = box.querySelector('.wx-dev');

    const fail = text => { stateNode.textContent = text; stateNode.dataset.tone = 'bad'; };
    const done = data => {
      session = data.session;
      user = data.user;
      write(SESSION_KEY, session);
      alive = false;
      close();
      onLogin(user);
      resolve(true);
    };

    async function poll() {
      if (!alive) return;
      try {
        const data = await api(`poll?ticket=${encodeURIComponent(ticket)}`);
        if (data.status === 'ok' && data.session) return done(data);
        if (data.status === 'expired') { fail('二维码过期了，点下面刷新'); return; }
      } catch { /* 抖动继续 */ }
      setTimeout(poll, 1600);
    }

    async function start() {
      stateNode.textContent = '正在获取二维码…';
      delete stateNode.dataset.tone;
      qrBox.querySelectorAll('canvas, img').forEach(node => node.remove());
      empty.hidden = false;
      empty.textContent = '正在获取二维码…';
      try {
        const data = await api('start');
        if (!data.ok) {
          empty.textContent = data.error || '微信接口没配好';
          fail(data.error || '微信接口没配好');
          return;
        }
        ticket = data.ticket;
        if (data.url) paintQr(qrBox, data.url);
        else { empty.textContent = '开发模式：点下面的“模拟扫码”'; }
        devButton.hidden = data.dev !== true;
        stateNode.textContent = '等待扫码…';
        poll();
      } catch {
        fail('连不上服务器，检查网络后再试');
      }
    }

    box.querySelector('.wx-x').addEventListener('click', () => { alive = false; close(); resolve(false); });
    box.querySelector('.wx-refresh').addEventListener('click', start);
    box.querySelector('.wx-wechat')?.addEventListener('click', event => {
      event.preventDefault();
      location.href = `${API}oauth?redirect=${encodeURIComponent(location.href)}`;
    });
    devButton.addEventListener('click', async () => {
      const data = await api('dev/scan', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticket })
      });
      if (!data.ok) fail(data.error || '模拟失败');
    });
    start();
  }).finally(() => { pending = null; });
  return pending;
}

// ---------- 首次完善资料 ----------
export function openProfile(initial = {}) {
  return new Promise(resolve => {
    const base = { ...loadProfile(), ...initial };
    let model = PRESETS.some(p => p.id === base.model) ? base.model : 'man-casual';
    const box = mount(`
      <div class="wx-card wx-profile" role="dialog" aria-modal="true" aria-label="完善资料">
        <button type="button" class="wx-x" aria-label="关闭">×</button>
        <header class="wx-head"><b>新生报到</b><span>第一次进在线模式，给自己做张学生证</span></header>
        <div class="wx-form-body">
          <div class="wx-avatar">
            <canvas></canvas>
            <small>点下面换人</small>
          </div>
          <div class="wx-fields">
            <label>昵称<input name="name" maxlength="10" value="${esc(base.name || '')}" placeholder="别人看到的名字"></label>
            <label>学院<input name="college" maxlength="12" value="${esc(base.college || '水利水电学院')}"></label>
            <label>专业<input name="major" maxlength="14" value="${esc(base.major || '智慧水利')}"></label>
            <label>签名<input name="quote" maxlength="24" value="${esc(base.quote || '今天也要加油')}"></label>
          </div>
        </div>
        <div class="wx-models" role="radiogroup" aria-label="选择形象">
          ${PRESETS.map(p => `<button type="button" class="wx-model${p.id === model ? ' on' : ''}" data-model="${p.id}">${esc(p.label || p.id)}</button>`).join('')}
        </div>
        <p class="wx-state" role="status">昵称和学院会显示在别人点开的学生证上</p>
        <div class="wx-actions"><button type="button" class="wx-primary" data-act="save">进入校园</button></div>
      </div>`);

    const preview = createPreview(box.querySelector('canvas'));
    preview.show(model);
    const stateNode = box.querySelector('.wx-state');

    box.querySelectorAll('.wx-model').forEach(button => button.addEventListener('click', () => {
      model = button.dataset.model;
      box.querySelectorAll('.wx-model').forEach(node => node.classList.toggle('on', node === button));
      preview.show(model);
    }));

    box.querySelector('[data-act="save"]').addEventListener('click', async () => {
      const field = name => box.querySelector(`input[name="${name}"]`).value.trim();
      const name = field('name');
      if (!name) { stateNode.textContent = '昵称不能为空'; stateNode.dataset.tone = 'bad'; return; }
      stateNode.textContent = '保存中…';
      try {
        const data = await api('profile', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ session, name, college: field('college'), major: field('major'), quote: field('quote'), model })
        });
        if (!data.ok) { stateNode.textContent = data.error || '保存失败'; stateNode.dataset.tone = 'bad'; return; }
        const saved = saveProfile({ name, college: field('college'), major: field('major'), quote: field('quote'), model });
        user = data.user;
        preview.dispose();
        close();
        onLogin(user, saved);
        resolve(saved);
      } catch {
        stateNode.textContent = '连不上服务器，再试一次';
        stateNode.dataset.tone = 'bad';
      }
    });
  });
}

// ---------- 对外入口 ----------
export async function ensure() {
  if (session) {
    const me = user || await refresh();
    if (me) {
      if (!me.profileDone) await openProfile(me);
      return true;
    }
  }
  const ok = await openLogin();
  if (!ok) return false;
  if (user && !user.profileDone) {
    const saved = await openProfile(user);
    if (!saved) return false;
  }
  return true;
}

export function logout() {
  session = ''; user = null; write(SESSION_KEY, '');
  liveRef?.setSession?.('');
}

// 登录成功后把身份递给联机层，并把资料写进本地
export function attach(live, applyAppearance = () => {}) {
  liveRef = live;
  live.setSession?.(session);
  onLogin = (next, saved) => {
    user = next || user;
    live.setSession?.(session);
    const profile = saved || { name: next.name, model: next.model, college: next.college, major: next.major, quote: next.quote };
    saveProfile(profile);
    applyAppearance(profile.model);
    live.setProfile?.(profile);
    // 第一次登录还没填资料：先别连，等“新生报到”保存后再进在线
    if (!saved && next && !next.profileDone) return;
    live.connect?.();
  };
  refresh();
}
