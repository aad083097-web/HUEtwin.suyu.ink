import { WINDOW_CLOSE_HINT } from './window-close.js';
import { fillDormOptions } from './account-profile.js';
// 校园回声 · 微信登录（只挡在线功能，不影响单机）
import { PRESETS, hasProfile, loadProfile, saveProfile, createPreview } from './appearance.js';

const SESSION_KEY = 'campus-wx-session';
const LOGOUT_KEY = 'campus-wx-logged-out';
const apiPrefix=location.pathname.startsWith('/rotate-preview/')?'/model-v2/':'';
const API = new URL(apiPrefix+'echo-api/wx/', location.href).toString();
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
let handoff='';
let usePortalSession=false;
let refreshing;
let handoffMessage='';

// 从微信授权回跳的地址里接住 session
(function capture() {
  try {
    const url = new URL(location.href);
    handoff=new URLSearchParams(url.hash.slice(1)).get('handoff')||'';
    usePortalSession=url.searchParams.get('account')==='1';
    const value=url.searchParams.get('wx_session');
    if(value) {session=value;write(SESSION_KEY,value);write(LOGOUT_KEY,'');}
    if(handoff) url.hash='';
    url.searchParams.delete('account');
    url.searchParams.delete('wx_session');
    if(url.href!==location.href) history.replaceState(null,'',url.href);
  } catch { /* ignore */ }
})();

async function api(path, options = {}) {
  const res = await fetch(API + path, { cache: 'no-store', signal:AbortSignal.timeout(8000), ...options });
  return res.json();
}

export function getSession() { return session; }
export function getUser() { return user; }
export function getHandoffMessage() { return handoffMessage; }
export function isLogged() { return !!session && !!user; }

export function refresh() {
  return refreshing??=(loadSession().then(recoverProfile).finally(()=>{refreshing=undefined;}));
}
async function loadSession() {
  try {
    if(handoff) {
      const code=handoff;
      handoff='';
      const grant=await api('handoff/redeem',{
        method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code}),
      });
      if(grant.ok) {session=grant.session;write(SESSION_KEY,session);write(LOGOUT_KEY,'');user=grant.user;return user;}
      handoffMessage=grant.error||'继续链接已失效，请重新登录';
      if(!session) return null;
    }
    if(!session&&!usePortalSession&&read(LOGOUT_KEY)) return null;
    const data=await api('session',{
      signal:AbortSignal.timeout(4500),
      headers:session&&!usePortalSession?{authorization:'Bearer '+session}:{},
    });
    usePortalSession=false;
    if(data.ok) {session=data.session;write(SESSION_KEY,session);write(LOGOUT_KEY,'');user=data.user;return user;}
    session='';user=null;write(SESSION_KEY,'');
  } catch { /* Keep the verified session in memory during a network interruption. */ }
  return user;
}

// A profile created before WeChat authorization belongs to the local player.
async function recoverProfile(account) {
  if(!account||account.profileDone) return account;
  const saved=loadProfile();
  if(!hasProfile()||saved.name==='微信用户'||(saved.owner&&saved.owner!=='guest'&&saved.owner!==account.uid)) return account;
  try {
    const data=await api('profile',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({...saved,session,initialize:true}),
      signal:AbortSignal.timeout(4500),
    });
    if(data.ok) user=data.user;
  } catch { /* Keep the local profile and retry at the next session refresh. */ }
  return user;
}

export async function accountProgress(payload,keepalive=false,playInstance) {
  const response=await fetch(API+'progress',{
    cache:'no-store',keepalive,
    headers:{authorization:'Bearer '+session,'x-campus-play-instance':playInstance,...(payload?{'content-type':'application/json'}:{})},
    ...(payload?{method:'PUT',body:JSON.stringify(payload)}:{}),
    ...(!keepalive?{signal:AbortSignal.timeout(4500)}:{}),
  });
  const data=await response.json();
  if(!response.ok&&response.status!==409) throw Error(data.error||'云存档连接失败');
  return {...data,conflict:response.status===409};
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
const WX_JUMP_KEY = 'campus-wx-jumps-v1';
// 微信静默授权回跳很快，万一登录态没接住就会自己跳成死循环。这里限制次数。
function allowWechatJump() {
  const now = Date.now();
  let list = [];
  try {
    const saved = JSON.parse(sessionStorage.getItem(WX_JUMP_KEY) || '[]');
    if (Array.isArray(saved)) list = saved.filter(t => typeof t === 'number' && now - t < 60000);
  } catch { /* 隐私模式 */ }
  if (list.length >= 2) return false;
  list.push(now);
  try { sessionStorage.setItem(WX_JUMP_KEY, JSON.stringify(list)); } catch { /* 隐私模式 */ }
  return true;
}
function clearWechatJumps() {
  try { sessionStorage.removeItem(WX_JUMP_KEY); } catch { /* 隐私模式 */ }
}
export function openLogin({online=false, resumePublic=false, panel, autoWechat=false}={}) {
  if (pending) return pending;
  pending = new Promise(resolve => {
    let alive = true;
    let ticket = '';
    const wechat = /MicroMessenger/i.test(navigator.userAgent);
    const entry=new URL(window.parent===window||location.pathname.startsWith('/rotate-preview/')?'./':'./landscape.html',location.href);
    for(const key of ['debug','quality','style']) {
      const value=new URLSearchParams(location.search).get(key);
      if(value) entry.searchParams.set(key,value);
    }
    entry.searchParams.set('echo','1');
    if(online) entry.searchParams.set('online','1');
    else if(resumePublic) entry.searchParams.set('resume-public','1');
    else if(panel==='mine') entry.searchParams.set('world','personal');
    if(panel==='mine') entry.searchParams.set('panel','mine');
    const next=encodeURIComponent(entry.pathname+entry.search);
    const oauthUrl=API+'oauth?next='+next;
    const box = mount(`
      <div class="wx-card" role="dialog" aria-modal="true" aria-label="微信登录">
        <button type="button" class="wx-x" aria-label="关闭" aria-keyshortcuts="Space Escape">×${WINDOW_CLOSE_HINT}</button>
        <div class="wx-brand">
          <i class="wx-logo" aria-hidden="true">微</i>
          <div><b>微信登录</b><span>校园回声 · 在线模式</span></div>
        </div>
        <div class="wx-body" ${wechat?'hidden':''}>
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
        <p class="wx-state" role="status">${wechat?'完成微信授权后会回到校园。':'等待扫码…'}</p>
        <div class="wx-actions">
          <button type="button" class="wx-refresh" ${wechat?'hidden':''}>刷新二维码</button>
          ${wechat ? '<a class="wx-wechat" target="_top">继续微信授权</a>' : ''}
          <button type="button" class="wx-dev" hidden>模拟扫码（开发）</button>
          ${online?'<button type="button" class="wx-personal">先玩个人世界</button>':''}
        </div>
        <p class="wx-note">登录状态只存在这台设备上；换设备需要重新扫码。</p>
      </div>`);

    const stateNode = box.querySelector('.wx-state');
    const qrBox = box.querySelector('.wx-qr');
    const empty = box.querySelector('.wx-qr-empty');
    const devButton = box.querySelector('.wx-dev');

    const fail = text => { stateNode.textContent = text; stateNode.dataset.tone = 'bad'; };
    const done = async data => {
      if(!alive) return;
      clearWechatJumps();
      session = data.session;
      user = data.user;
      write(SESSION_KEY, session);
      write(LOGOUT_KEY,'');
      try {
        await recoverProfile(user);
        if(!alive) return;
        await onLogin(user,undefined,{panel});
      } catch {
        if(alive) fail('登录已验证，资料暂未同步。可以重试或先继续游玩。');
        return;
      }
      if(!alive) return;
      alive=false;
      close();
      resolve(true);
    };

    async function poll(expected=ticket) {
      if (!alive||expected!==ticket) return;
      try {
        const data = await api(`poll?ticket=${encodeURIComponent(expected)}`);
        if(!alive||expected!==ticket) return;
        if (data.status === 'ok' && data.session) return done(data);
        if (data.status === 'expired') { fail('二维码过期了，点下面刷新'); return; }
      } catch { /* 抖动继续 */ }
      setTimeout(()=>poll(expected), 1600);
    }

    async function start() {
      stateNode.textContent = '正在获取二维码…';
      delete stateNode.dataset.tone;
      qrBox.querySelectorAll('canvas, img').forEach(node => node.remove());
      empty.hidden = false;
      empty.textContent = '正在获取二维码…';
      try {
        const data = await api('start');
        if(!alive) return;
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
        if(alive) fail('微信登录暂时无法连接，可以刷新二维码。');
      }
    }

    const cancel=()=>{alive=false;close();resolve(false);};
    box.querySelector('.wx-x').addEventListener('click',cancel);
    box.querySelector('.wx-personal')?.addEventListener('click',cancel);
    box.querySelector('.wx-refresh').addEventListener('click', start);
    if (wechat) {
      const link=box.querySelector('.wx-wechat');
      link.href=oauthUrl;
      // WeChat can present script-opened blank windows as an empty webview.
      // Enter its OAuth flow via the current top-level webview instead.
      if(autoWechat&&allowWechatJump()) {
        try {window.top.location.assign(oauthUrl);}
        catch {link.focus();}
      } else {
        if(autoWechat) fail('微信授权没有完成，点下面“继续微信授权”再试一次。');
        link.focus();
      }
      return;
    }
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
export function openProfile(initial = {}, {required=false} = {}) {
  return new Promise(resolve => {
    const base = required ? {model:initial.model,dorm:initial.dorm,year:initial.year} : { ...loadProfile(), ...initial };
    let model = PRESETS.some(p => p.id === base.model) ? base.model : 'man-casual';
    const box = mount(`
      <div class="wx-card wx-profile" role="dialog" aria-modal="true" aria-label="完善资料">
        <button type="button" class="wx-x" aria-label="关闭" aria-keyshortcuts="Space Escape">×${WINDOW_CLOSE_HINT}</button>
        <header class="wx-head"><b>我的资料</b><span>昵称、游戏形象与宿舍</span></header>
        <div class="wx-form-body">
          <div class="wx-avatar">
            <canvas></canvas>
            <small>点下面换人</small>
          </div>
          <div class="wx-fields">
            <label>昵称<input name="name" maxlength="10" value="${esc(base.name || '')}" placeholder="别人看到的名字"></label>
            <label>学院<input name="college" maxlength="12" value="${esc(base.college || '')}"></label>
            <label>专业<input name="major" maxlength="14" value="${esc(base.major || '')}"></label>
            <label>年级<input name="year" inputmode="numeric" maxlength="4" value="${esc(base.year || '')}" placeholder="如 2026"></label>
            <label>签名<input name="quote" maxlength="24" value="${esc(base.quote || '')}"></label>
            <label>我的宿舍<select name="dorm"></select></label>
          </div>
        </div>
        <div class="wx-models" role="radiogroup" aria-label="选择形象">
          ${PRESETS.map(p => `<button type="button" class="wx-model${p.id === model ? ' on' : ''}" data-model="${p.id}">${esc(p.label || p.id)}</button>`).join('')}
        </div>
        <p class="wx-state" role="status">昵称和学院会显示在别人点开的学生证上</p>
        <div class="wx-actions"><button type="button" class="wx-primary" data-act="save">保存资料</button></div>
      </div>`);

    fillDormOptions(box.querySelector('select[name=dorm]'),base.dorm||'');
    const preview = createPreview(box.querySelector('canvas'));
    preview.show(model);
    const stateNode = box.querySelector('.wx-state');
    box.querySelector('.wx-x')?.addEventListener('click',()=>{preview.dispose();close();resolve(false);});

    box.querySelectorAll('.wx-model').forEach(button => button.addEventListener('click', () => {
      model = button.dataset.model;
      box.querySelectorAll('.wx-model').forEach(node => node.classList.toggle('on', node === button));
      preview.show(model);
    }));

    box.querySelector('[data-act="save"]').addEventListener('click', async () => {
      const field = name => box.querySelector(`[name="${name}"]`).value.trim();
      const name = field('name');
      if (!name) { stateNode.textContent = '昵称不能为空'; stateNode.dataset.tone = 'bad'; return; }
      stateNode.textContent = '保存中…';
      try {
        const data = await api('profile', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ session, name, college: field('college'), major: field('major'), quote: field('quote'), dorm: field('dorm'), year:field('year'), model })
        });
        if (!data.ok) { stateNode.textContent = data.error || '保存失败'; stateNode.dataset.tone = 'bad'; return; }
        const saved = saveProfile({...data.user,owner:data.user.uid});
        user = data.user;
        await onLogin(user, saved);
        preview.dispose();
        close();
        resolve(saved);
      } catch {
        stateNode.textContent = '连不上服务器，再试一次';
        stateNode.dataset.tone = 'bad';
      }
    });
  });
}

// ---------- 对外入口 ----------
export async function ensure(options) {
  if (session) {
    const me = user || await refresh();
    if (me) {
      if (!options?.panel&&!me.profileDone&&!await openProfile(me,{required:true})) return false;
      return true;
    }
  }
  const ok = await openLogin(options);
  if (!ok) return false;
  if (!options?.panel && user && !user.profileDone) {
    const saved = await openProfile(user,{required:true});
    if (!saved) return false;
  }
  return true;
}

export async function logout() {
  session = ''; user = null; write(SESSION_KEY, '');
  write(LOGOUT_KEY,'1');
  liveRef?.setSession?.('');
  await fetch(API+'session',{method:'DELETE',keepalive:true,signal:AbortSignal.timeout(2500)}).catch(()=>{});
}

// 登录成功后把身份递给联机层，并把资料写进本地
export function attach(live, applyAppearance = () => {}, onAccount = () => {}) {
  liveRef = live;
  live.setSession?.(session);
  onLogin = async (next, saved, restore) => {
    user = next || user;
    live.setSession?.(session);
    if(user.profileDone) {
      const profile=saved||saveProfile({...user,owner:user.uid});
      applyAppearance(profile.model);
      live.setProfile?.(profile);
    }
    await onAccount(user,restore);
  };
}
