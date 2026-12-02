// 校园回声 · 在线模式客户端
// 只负责：连上、报位置、把别人画出来、做动作。断线不影响单机剧情。
import * as T from 'three';
import { makePackCharacter } from './packCharacter.js';
import { nameTag } from './scene.js';
import { PRESETS, loadProfile, saveProfile, openChooser, isPreset } from './appearance.js';

const FRIEND_KEY = 'campus-live-friends';
const TOKEN_KEY = 'campus-live-token';
const DEFAULT_MODEL = 'man-casual';
const WORDS = ['一起走？', '这边', '谢谢', '等一下', '看上面', '再见'];
const EMOTES = [
  { id: 'wave', label: '挥手', icon: '🙋' },
  { id: 'bow', label: '鞠躬', icon: '🙇' },
  { id: 'sit', label: '坐下', icon: '🪑' },
  { id: 'point', label: '指方向', icon: '👉' },
  { id: 'clap', label: '鼓掌', icon: '👏' },
  { id: 'jump', label: '跳一下', icon: '⤴️' }
];
const EMOTE_ICON = Object.fromEntries(EMOTES.map(e => [e.id, e.icon]));

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 隐私模式下不保存 */ }
}
function toast(text) {
  const line = document.createElement('div');
  line.className = 'live-toast';
  line.textContent = text;
  document.body.appendChild(line);
  setTimeout(() => line.classList.add('out'), 2400);
  setTimeout(() => line.remove(), 3000);
}
function bubble(text, big = false) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${big ? 64 : 40}px system-ui, "PingFang SC", sans-serif`;
  ctx.font = font;
  const width = Math.max(96, Math.ceil(ctx.measureText(text).width) + 44);
  canvas.width = width;
  canvas.height = big ? 110 : 88;
  ctx.font = font;
  ctx.fillStyle = 'rgba(255,253,248,.94)';
  ctx.beginPath();
  ctx.roundRect(4, 4, width - 8, canvas.height - 8, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,110,130,.55)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#28374c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, width / 2, canvas.height / 2 + 2, width - 24);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const sprite = new T.Sprite(new T.SpriteMaterial({ map: texture, toneMapped: false, transparent: true }));
  sprite.scale.set(width / canvas.height * .62, .62, 1);
  sprite.position.y = 2.18;
  return sprite;
}

export function createLive({ scene, walk, requestRender, onNotice = toast, onAppearance = null, beforeOnline = null }) {
  const group = new T.Group();
  group.name = '在线玩家';
  scene.add(group);

  let profile = loadProfile();
  const me = { id: load('campus-live-id', null) || `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}` };
  save('campus-live-id', me.id);
  // 身份 token：换设备/清缓存就变成新身份（和校园号绑定）
  let token = '';
  try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch { /* 隐私模式 */ }
  if (!token) {
    token = `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    try { localStorage.setItem(TOKEN_KEY, token); } catch { /* 隐私模式 */ }
  }
  let session = '';
  try { session = localStorage.getItem('campus-wx-session') || ''; } catch { /* 隐私模式 */ }
  const listeners = new Set();

  const state = {
    on: false, socket: null, peers: new Map(),
    friends: new Set(load(FRIEND_KEY, [])), lastSend: 0, lastPose: null,
    noticeAt: 0, retry: 0, latency: 0
  };

  const characters = new Map();

  const override = new URLSearchParams(location.search).get('live');
  function url() {
    const base = override ? new URL(override) : new URL('echo-api/live', location.href);
    base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
    base.searchParams.set('id', me.id);
    base.searchParams.set('name', profile.name);
    base.searchParams.set('model', profile.model);
    if (session) base.searchParams.set('session', session);
    else base.searchParams.set('token', token);
    base.searchParams.set('college', profile.college || '');
    base.searchParams.set('major', profile.major || '');
    base.searchParams.set('quote', profile.quote || '');
    return base.toString();
  }

  function presetOf(model) {
    return PRESETS.find(p => p.id === model) || PRESETS[0];
  }

  // ---------- 别人 ----------
  function spawn(peer) {
    if (characters.has(peer.id)) return characters.get(peer.id);
    const model = isPreset(peer.model) ? peer.model : DEFAULT_MODEL;
    const preset = presetOf(model);
    const avatar = makePackCharacter(model, {
      colors: { color: preset.color, skin: 0xdca683, hair: 0x30312d },
      style: 1, backpack: true
    }, requestRender);
    avatar.root.name = `在线-${peer.name || peer.id}`;
    avatar.root.userData.peerId = peer.id;
    avatar.root.traverse(node => { if (node.isMesh) node.castShadow = false; });
    const label = nameTag(peer.name || '路过的', { compact: true });
    label.position.y = 1.95;
    avatar.root.add(label);
    const record = {
      root: avatar.root, animate: avatar.animate, label,
      bubble: null, bubbleUntil: 0, seenAt: performance.now(),
      x: peer.x || 0, z: peer.z || 0, b: peer.b || 0,
      tx: peer.x || 0, tz: peer.z || 0, tb: peer.b || 0, speed: 0, phase: 0,
      emoteUntil: 0, emote: '', model
    };
    group.add(avatar.root);
    characters.set(peer.id, record);
    return record;
  }

  function remove(id, { keepPeer = false } = {}) {
    const record = characters.get(id);
    if (record) {
      record.root.removeFromParent();
      record.bubble?.removeFromParent();
      characters.delete(id);
    }
    if (!keepPeer) state.peers.delete(id);
    requestRender();
  }

  function bubbleFor(record, text, big = false) {
    record.bubble?.removeFromParent();
    const sprite = bubble(text, big);
    record.root.add(sprite);
    record.bubble = sprite;
    record.bubbleUntil = performance.now() + 3200;
  }

  // ---------- 服务器 ----------
  function connect() {
    if (state.socket && state.socket.readyState <= 1) return;
    state.on = true;
    setStatus('连接中…');
    let socket;
    try { socket = new WebSocket(url()); } catch { state.on = false; setStatus('连不上'); return; }
    state.socket = socket;
    socket.onopen = () => {
      state.retry = 0;
      setStatus('在线');
      onNotice('已进入在线模式，路上会遇到别人');
      try {
        socket.send(JSON.stringify({
          t: 'profile', name: profile.name, model: profile.model,
          college: profile.college, major: profile.major, quote: profile.quote
        }));
      } catch { /* ignore */ }
    };
    socket.onmessage = event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      handle(msg);
    };
    socket.onclose = event => {
      state.socket = null;
      if (event?.code === 4001) {
        state.on = false;
        setStatus('其他窗口已接管');
        for (const id of [...characters.keys()]) remove(id);
        return;
      }
      if (!state.on) return;
      for (const id of [...characters.keys()]) remove(id);
      setStatus('已断开，正在重连…');
      state.retry = Math.min(state.retry + 1, 6);
      setTimeout(() => { if (state.on) connect(); }, 1200 * state.retry);
    };
    socket.onerror = () => { try { socket.close(); } catch { /* ignore */ } };
  }

  function disconnect() {
    state.on = false;
    try { state.socket?.close(); } catch { /* ignore */ }
    state.socket = null;
    for (const id of [...characters.keys()]) remove(id);
    setStatus('个人模式');
  }

  function handle(msg) {
    if (msg.t === 'w') {
      state.you = msg.you || null;
      state.online = msg.online || 0;
      for (const peer of msg.peers || []) {
        state.peers.set(peer.id, peer);
        spawn(peer);
        if (state.friends.has(peer.id)) onNotice(`${peer.name} 也在这里`);
      }
      requestRender();
    } else if (msg.t === 'j') {
      state.peers.set(msg.p.id, msg.p);
      spawn(msg.p);
      if (state.friends.has(msg.p.id)) onNotice(`${msg.p.name} 来了`);
      requestRender();
    } else if (msg.t === 'l') {
      state.peers.delete(msg.id);
      remove(msg.id);
    } else if (msg.t === 'p') {
      for (const [id, x, z, b, s, e] of msg.l || []) {
        let peer = state.peers.get(id);
        if (!peer) { peer = { id, name: '路过的', model: DEFAULT_MODEL, x, z, b, s, e }; state.peers.set(id, peer); spawn(peer); }
        peer.x = x; peer.z = z; peer.b = b; peer.s = s; peer.e = e;
        const record = characters.get(id);
        if (!record) continue;
        record.tx = x; record.tz = z; record.tb = b; record.speed = s; record.seenAt = performance.now();
        if (e && record.emote !== e) {
          record.emote = e; record.emoteUntil = performance.now() + 1600;
          bubbleFor(record, EMOTE_ICON[e] || '·', true);
        }
        if (!e) record.emote = '';
      }
    } else if (msg.t === 'e') {
      const record = characters.get(msg.id);
      if (record) {
        record.emote = msg.e; record.emoteUntil = performance.now() + 1800;
        bubbleFor(record, EMOTE_ICON[msg.e] || '·', true);
      }
    } else if (msg.t === 's') {
      const record = characters.get(msg.id);
      if (record) bubbleFor(record, msg.text);
    } else if (msg.t === 'pu') {
      const peer = state.peers.get(msg.id);
      if (peer) Object.assign(peer, { name: msg.name, college: msg.college, major: msg.major, quote: msg.quote, title: msg.title, model: msg.model });
      const record = characters.get(msg.id);
      if (record && peer) {
        if (msg.model && msg.model !== record.model) {
          remove(msg.id, { keepPeer: true });
          spawn(peer);
        } else {
          record.label?.removeFromParent();
          const label = nameTag(msg.name || '路过的', { compact: true });
          label.position.y = 1.95;
          record.root.add(label);
          record.label = label;
        }
        requestRender();
      }
    } else if (msg.t === 'you') {
      state.you = msg.you || state.you;
    } else if (msg.t === 'pong') {
      state.latency = Math.max(0, performance.now() - Number(msg.at || 0));
    }
    for (const fn of listeners) { try { fn(msg); } catch { /* 单个订阅出错不影响主循环 */ } }
  }

  // ---------- 每帧 ----------
  function tick(now, dt) {
    if (state.on && state.socket?.readyState === 1) {
      const pose = walk.pose();
      const moving = Math.abs(pose.x - (state.lastPose?.x ?? 0)) + Math.abs(pose.z - (state.lastPose?.z ?? 0)) > .04;
      if (now - state.lastSend > (moving ? 120 : 900)) {
        state.lastSend = now;
        state.lastPose = pose;
        try {
          state.socket.send(JSON.stringify({
            t: 'm', x: pose.x, z: pose.z, b: pose.bearing,
            s: walk.bikeSpeed || (moving ? 3 : 0)
          }));
        } catch { /* ignore */ }
      }
      if (now - state.noticeAt > 15000) {
        state.noticeAt = now;
        try { state.socket.send(JSON.stringify({ t: 'ping', at: performance.now() })); } catch { /* ignore */ }
      }
    }

    let painted = false;
    for (const [id, record] of [...characters]) {
      if (now - record.seenAt > 8000) { remove(id, { keepPeer: true }); painted = true; continue; }
      const k = 1 - Math.exp(-9 * Math.max(.001, Math.min(dt, .1)));
      record.x += (record.tx - record.x) * k;
      record.z += (record.tz - record.z) * k;
      const delta = ((record.tb - record.b + 540) % 360) - 180;
      record.b += delta * k;
      const ground = walk.surfaceAt(record.x, record.z);
      record.root.position.set(record.x, Number.isFinite(ground) ? ground : .24, record.z);
      record.root.rotation.y = -T.MathUtils.degToRad(record.b);
      record.root.rotation.x = 0;
      record.root.rotation.z = 0;
      const speed = Math.max(0, Math.min(7, record.speed));
      record.phase += (speed * 1.9 + .6) * dt;
      record.animate(record.phase, speed, dt);
      applyEmote(record, now);
      if (record.bubble && now > record.bubbleUntil) { record.bubble.removeFromParent(); record.bubble = null; }
      painted = true;
    }
    if (painted) requestRender();
  }

  // 动作：GLB 只有 idle/walk/run/jump，所以用重心 + 气泡表达
  function applyEmote(record, now) {
    if (!record.emote || now > record.emoteUntil) return;
    const t = 1 - (record.emoteUntil - now) / 1800;
    const env = Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
    if (record.emote === 'wave') record.root.rotation.z = Math.sin(t * 20) * .05 * env;
    else if (record.emote === 'bow') record.root.rotation.x = .3 * env;
    else if (record.emote === 'sit') record.root.position.y -= .32 * env;
    else if (record.emote === 'point') record.root.rotation.y += .3 * env;
    else if (record.emote === 'clap') record.root.position.y += Math.abs(Math.sin(t * 22)) * .035 * env;
    else if (record.emote === 'jump') record.root.position.y += Math.abs(Math.sin(Math.PI * Math.min(1, t * 1.6))) * .3;
  }

  // ---------- 对外 ----------
  function emote(id) {
    if (state.on && state.socket?.readyState === 1) {
      try { state.socket.send(JSON.stringify({ t: 'e', e: id })); } catch { /* ignore */ }
    }
  }
  function say(text) {
    if (!WORDS.includes(text)) return;
    if (state.on && state.socket?.readyState === 1) {
      try { state.socket.send(JSON.stringify({ t: 's', text })); } catch { /* ignore */ }
    }
  }
  function nearest() {
    const pose = walk.pose();
    let best = null, bestD = 6;
    for (const [id, peer] of state.peers) {
      const d = Math.hypot(peer.x - pose.x, peer.z - pose.z);
      if (d < bestD) { bestD = d; best = id; }
    }
    return best;
  }
  function addFriend() {
    const id = nearest();
    if (!id) { onNotice('走近一点再加好友'); return; }
    state.friends.add(id);
    save(FRIEND_KEY, [...state.friends]);
    onNotice(`已记住 ${state.peers.get(id)?.name || '对方'}，下次遇到会告诉你`);
  }
  function applyProfile(next) {
    profile = saveProfile({
      name: next.name, model: next.model,
      college: next.college, major: next.major, quote: next.quote
    });
    if (state.on) { disconnect(); connect(); } else setStatus('个人模式');
  }
  function editProfile() {
    openChooser({
      profile,
      onSave: saved => {
        applyProfile(saved);
        onAppearance?.(saved.model);
      }
    });
  }

  // ---------- 小界面（自己注入，不动原有菜单） ----------
  const ui = document.createElement('div');
  ui.id = 'live-ui';
  ui.innerHTML = `
    <button id="live-toggle" type="button">个人模式</button>
    <div id="live-bar" hidden>
      ${EMOTES.map(e => `<button type="button" data-emote="${e.id}" title="${e.label}">${e.icon}</button>`).join('')}
      <span class="live-sep"></span>
      ${WORDS.slice(0, 3).map(w => `<button type="button" data-word="${w}">${w}</button>`).join('')}
      <span class="live-sep"></span>
      <button type="button" data-act="avatar">形象</button>
      <button type="button" data-act="friend">加好友<span class="live-key"> G</span></button>
    </div>`;
  const style = document.createElement('style');
  style.textContent = `
    .live-toast{position:fixed;left:50%;bottom:112px;transform:translateX(-50%);z-index:61;background:rgba(18,26,34,.82);color:#eef3f6;font:13px/1.4 system-ui,sans-serif;padding:8px 14px;border-radius:999px;pointer-events:none;transition:opacity .5s,transform .5s;max-width:min(86vw,440px);text-align:center}
    .live-toast.out{opacity:0;transform:translate(-50%,8px)}
    #live-ui{position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:60;font:13px/1.4 system-ui,sans-serif;display:flex;flex-direction:row;align-items:center;gap:8px}
    #live-toggle{border:1px solid rgba(255,255,255,.35);background:rgba(18,26,34,.72);color:#eef3f6;border-radius:999px;padding:7px 14px;backdrop-filter:blur(6px);cursor:pointer;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    #live-bar{display:flex;gap:6px;flex-wrap:nowrap;justify-content:flex-end;max-width:min(92vw,700px);overflow-x:auto;overflow-y:hidden;scrollbar-width:none;background:rgba(18,26,34,.72);border:1px solid rgba(255,255,255,.16);border-radius:14px;padding:8px;backdrop-filter:blur(6px);-webkit-mask-image:linear-gradient(90deg,#000 0,#000 calc(100% - 14px),transparent);mask-image:linear-gradient(90deg,#000 0,#000 calc(100% - 14px),transparent)}
    #live-bar[hidden]{display:none}
    #live-bar::-webkit-scrollbar{display:none}
    #live-bar button{flex:none;border:0;background:rgba(255,255,255,.12);color:#eef3f6;border-radius:9px;padding:6px 9px;cursor:pointer}
    #live-bar button:active{transform:scale(.95)}
    .live-sep{width:1px;background:rgba(255,255,255,.18);margin:2px 2px}
    /* 触屏：压成底部一条窄条，左侧让出摇杆、右侧让出视角与跳跃键，单行横滑不再折行 */
    @media (pointer:coarse){
      #live-ui{left:calc(env(safe-area-inset-left) + 132px);right:calc(env(safe-area-inset-right) + 88px);bottom:calc(env(safe-area-inset-bottom) + 8px);flex-direction:row;align-items:flex-end;gap:6px;max-width:none}
      #live-toggle{flex:none;max-width:84px;height:36px;padding:0 11px;font-size:12px;border-radius:999px}
      #live-bar{flex:1;min-width:0;max-width:none;flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;justify-content:flex-start;padding:4px;border-radius:12px;scrollbar-width:none;-webkit-overflow-scrolling:touch;-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 16px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 16px),transparent)}
      #live-bar::-webkit-scrollbar{display:none}
      #live-bar button{flex:none;min-width:40px;height:36px;padding:0 8px;border-radius:10px;font-size:15px}
      .live-sep{flex:none;height:18px;margin:0 1px}
      .live-key{display:none}
      .live-toast{top:calc(env(safe-area-inset-top) + 46px);bottom:auto;transform:translate(-50%,-6px);max-width:min(42vw,320px);font-size:12px;padding:7px 12px}
      .live-toast.out{transform:translate(-50%,-10px)}
    }`;
  document.head.appendChild(style);
  document.body.appendChild(ui);
  const toggle = ui.querySelector('#live-toggle');
  const bar = ui.querySelector('#live-bar');
  function setStatus(text) { toggle.textContent = text; }
  setStatus('个人模式');
  let turningOn = false;
  toggle.addEventListener('click', async () => {
    if (state.on) { disconnect(); bar.hidden = true; return; }
    if (turningOn) return;
    turningOn = true;
    try {
      if (beforeOnline) {
        const ok = await beforeOnline();
        if (!ok) return;
      }
      connect();
      bar.hidden = false;
    } finally { turningOn = false; }
  });
  ui.addEventListener('click', event => {
    const button = event.target.closest('button[data-emote],button[data-word],button[data-act]');
    if (!button) return;
    if (button.dataset.emote) emote(button.dataset.emote);
    else if (button.dataset.word) say(button.dataset.word);
    else if (button.dataset.act === 'avatar') editProfile();
    else if (button.dataset.act === 'friend') addFriend();
  });
  addEventListener('keydown', event => {
    if (!state.on || event.repeat) return;
    if (event.target.matches?.('input,textarea')) return;
    const index = Number(event.key) - 1;
    if (index >= 0 && index < EMOTES.length) { emote(EMOTES[index].id); return; }
    if (event.key.toLowerCase() === 'g') addFriend();
  });

  if (override) setTimeout(() => { connect(); bar.hidden = false; }, 600);

  // 点人：从射线里认出是哪个在线玩家
  function pick(raycaster) {
    const roots = [...characters.values()].map(record => record.root);
    const hits = raycaster.intersectObjects(roots, true);
    if (!hits.length) return null;
    let node = hits[0].object;
    while (node && !node.userData.peerId) node = node.parent;
    return node ? state.peers.get(node.userData.peerId) || null : null;
  }
  function sendRaw(obj) {
    if (!state.on || state.socket?.readyState !== 1) return false;
    try { state.socket.send(JSON.stringify(obj)); return true; } catch { return false; }
  }
  function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function setSession(value) { session = String(value || ''); }

  return {
    state, me, group, token, on, send: sendRaw, pick, setSession,
    connect, disconnect, tick, emote, say, addFriend, editProfile, setProfile: applyProfile,
    get profile() { return profile; },
    get online() { return state.on && state.socket?.readyState === 1; },
    get count() { return characters.size; }
  };
}
