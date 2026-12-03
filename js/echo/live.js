// 校园回声 · 在线模式客户端
// 只负责：连上、报位置、把别人画出来、做动作。断线不影响单机剧情。
import * as T from 'three';
import { makePackCharacter } from './packCharacter.js';
import { nameTag } from './scene.js';
import { icon } from './interface.js';
import { PRESETS, loadProfile, saveProfile, openChooser, isPreset } from './appearance.js';

const FRIEND_KEY = 'campus-live-friends';
const TOKEN_KEY = 'campus-live-token';
const DEFAULT_MODEL = 'man-casual';
const PEER_NAME_RANGE = 24;
export const WORDS = ['一起走？', '这边', '谢谢', '等一下', '看上面', '再见'];
export const EMOTES = [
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

export function createLive({ scene, walk, requestRender, onNotice = toast, onAppearance = null, beforeOnline = null, confirmSwitch = null, worldHost = document.body }) {
  const group = new T.Group();
  group.name = '在线玩家';
  group.position.copy(walk.model.position);
  group.scale.copy(walk.model.scale);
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
    on: false, connected: false, socket: null, peers: new Map(),
    friends: new Set(load(FRIEND_KEY, [])), lastSend: 0, lastPose: null,
    noticeAt: 0, retry: 0, latency: 0
  };

  const characters = new Map();

  function url() {
    const prefix=location.pathname.startsWith('/rotate-preview/')?'/model-v2/':'';
    const base = new URL(prefix+'echo-api/live', location.href);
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
    const label = peerLabel(peer.name);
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

  function peerLabel(name) {
    const label=nameTag(name||'路过的同学',{compact:true,textOnly:true});
    label.position.y=2.02;
    label.visible=false;
    return label;
  }

  function removeSprite(sprite) {
    if(!sprite) return;
    sprite.removeFromParent();
    sprite.material.map.dispose();
    sprite.material.dispose();
  }

  function remove(id, { keepPeer = false } = {}) {
    const record = characters.get(id);
    if (record) {
      record.root.removeFromParent();
      removeSprite(record.label);
      removeSprite(record.bubble);
      characters.delete(id);
    }
    if (!keepPeer) state.peers.delete(id);
    requestRender();
  }

  function bubbleFor(record, text, big = false) {
    removeSprite(record.bubble);
    const sprite = bubble(text, big);
    record.root.add(sprite);
    record.bubble = sprite;
    record.bubbleUntil = performance.now() + 3200;
  }

  // ---------- 服务器 ----------
  let retryTimer;
  function connect() {
    clearTimeout(retryTimer);
    if (state.socket && state.socket.readyState <= 1) return;
    state.on = true;
    setStatus('connecting');
    let socket;
    try { socket = new WebSocket(url()); } catch { state.on = false; setStatus('offline'); onNotice('公共世界暂时连不上'); return; }
    state.socket = socket;
    socket.onopen = () => {
      if (state.socket !== socket) return;
      // A WebSocket can open before the server accepts the room/session.
      // Only the welcome message confirms entry.
      try {
        socket.send(JSON.stringify({
          t: 'profile', name: profile.name, model: profile.model,
          college: profile.college, major: profile.major, quote: profile.quote
        }));
      } catch { /* ignore */ }
    };
    socket.onmessage = event => {
      if (state.socket !== socket) return;
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      handle(msg);
    };
    socket.onclose = event => {
      if (state.socket !== socket) return;
      state.socket = null;
      state.connected = false;
      if (event?.code === 4001) {
        state.on = false;
        setStatus('offline');
        onNotice('公共世界已在另一窗口打开');
        for (const id of [...characters.keys()]) remove(id);
        return;
      }
      // 4003：被管理台限制，别再重连
      if (event?.code === 4003) {
        disconnect();
        onNotice('你已被限制进入公共世界');
        for (const listener of listeners) listener({ t: 'banned' });
        return;
      }
      if (!state.on) return;
      for (const id of [...characters.keys()]) remove(id);
      setStatus('reconnecting');
      if(!state.retry) onNotice('公共世界暂未连上，正在重试。也可切回个人世界继续游玩。');
      state.retry = Math.min(state.retry + 1, 6);
      retryTimer = setTimeout(() => { if (state.on) connect(); }, 1200 * state.retry);
    };
    socket.onerror = () => { try { socket.close(); } catch { /* ignore */ } };
  }

  function disconnect() {
    clearTimeout(retryTimer);
    state.on = false;
    state.connected = false;
    state.retry = 0;
    try { state.socket?.close(); } catch { /* ignore */ }
    state.socket = null;
    for (const id of [...characters.keys()]) remove(id);
    setStatus('offline');
  }

  function handle(msg) {
    if (msg.t === 'w') {
      state.connected = true;
      state.retry = 0;
      setStatus('public');
      state.you = msg.you || null;
      state.online = msg.online || 0;
      updateOnlineCount(state.online);
      for (const peer of msg.peers || []) {
        state.peers.set(peer.id, peer);
        spawn(peer);
        if (state.friends.has(peer.id)) onNotice(`${peer.name} 也在这里`);
      }
      requestRender();
    } else if (msg.t === 'j') {
      updateOnlineCount(++state.online);
      state.peers.set(msg.p.id, msg.p);
      spawn(msg.p);
      if (state.friends.has(msg.p.id)) onNotice(`${msg.p.name} 来了`);
      requestRender();
    } else if (msg.t === 'l') {
      state.online=Math.max(0,(state.online||0)-1);
      updateOnlineCount(state.online);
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
        if(EMOTE_ICON[msg.e]) bubbleFor(record, EMOTE_ICON[msg.e], true);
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
          removeSprite(record.label);
          record.label=peerLabel(msg.name);
          record.root.add(record.label);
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
    refreshOnlineCount(now);
    const pose=walk.pose();
    if (state.on && state.socket?.readyState === 1) {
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
      const worldX=group.position.x+record.x*walk.scale;
      const worldZ=group.position.z+record.z*walk.scale;
      const ground=walk.surfaceAt(worldX,worldZ);
      const localY=Number.isFinite(ground)?(ground-group.position.y)/walk.scale:.24;
      record.root.position.set(record.x,localY,record.z);
      const near=Math.hypot(record.x-pose.x,record.z-pose.z)<=PEER_NAME_RANGE;
      record.label.visible=near;
      if(record.bubble) record.bubble.visible=near;
      record.root.rotation.y = -T.MathUtils.degToRad(record.b);
      record.root.rotation.x = 0;
      record.root.rotation.z = 0;
      const speed = Math.max(0, Math.min(7, record.speed));
      record.phase += (speed * 1.9 + .6) * dt;
      record.animate(record.phase, speed, dt);
      applyEmote(record, now);
      if (record.bubble && now > record.bubbleUntil) { removeSprite(record.bubble); record.bubble = null; }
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
  function applyProfile(next) {
    profile = saveProfile({
      name: next.name, model: next.model,
      college: next.college, major: next.major, quote: next.quote
    });
    if (state.on) { disconnect(); connect(); } else setStatus('offline');
  }
  function editProfile() {
    return openChooser({
      profile,
      onSave: saved => {
        applyProfile(saved);
        onAppearance?.(saved.model);
      }
    });
  }

  // 世界入口只负责连接切换，动作从人物卡发起。
  const toggle=document.createElement('button');
  toggle.id='live-toggle';
  toggle.type='button';
  toggle.innerHTML=`<span class="live-world-icon"></span><span data-world-label>个人世界</span>`;
  const worldIcon=toggle.querySelector('.live-world-icon');
  const controls=document.createElement('div');
  controls.className='echo-world-controls';
  controls.append(toggle);
  worldHost.append(controls);
  let onlineCount=null,lastCountFetch=-Infinity;
  const worldLabel=toggle.querySelector('[data-world-label]');
  function setStatus(status) {
    toggle.dataset.status=status;
    updateOnlineCount();
    toggle.setAttribute('aria-pressed',String(state.on));
    toggle.title=toggle.getAttribute('aria-label');
    for(const listener of listeners) listener({t:'world-status',connected:status==='public'});
  }
  function updateOnlineCount(next=onlineCount) {
    onlineCount=next;
    const waiting=toggle.dataset.status==='connecting'||toggle.dataset.status==='reconnecting';
    const isPublic=state.connected;
    const count=Number.isInteger(next)?next:null;
    toggle.dataset.world=isPublic?'public':'personal';
    if(waiting) {
      const reconnecting=toggle.dataset.status==='reconnecting';
      worldLabel.textContent=reconnecting?'重连中…':'连接中…';
      toggle.setAttribute('aria-label',(reconnecting?'公共世界正在重连':'正在进入公共世界')+'，可点这里切回个人世界');
    } else if(!state.on) {
      // 个人世界：只有你自己，不显示在线人数
      worldLabel.textContent='个人世界';
      toggle.setAttribute('aria-label','当前在个人世界（没有其他人，也不统计人数），点这里进公共世界');
    } else {
      worldLabel.textContent=count===null?'公共世界':'公共世界 '+count;
      toggle.setAttribute('aria-label','当前在公共世界'+(count===null?'，人数暂未知':('，'+count+' 人在线'))+'，点这里回个人世界');
    }
    worldIcon.innerHTML=icon(state.on?'world':'avatar');
    toggle.title=toggle.getAttribute('aria-label');
  }
  function refreshOnlineCount(now) {
    if(document.hidden||now-lastCountFetch<30000||state.socket?.readyState===1) return;
    lastCountFetch=now;
    fetch(new URL('echo-api/online',location.href),{cache:'no-store',signal:AbortSignal.timeout(4000)})
      .then(response=>response.ok?response.json():null)
      .then(result=>{
        if(state.socket?.readyState!==1&&Number.isInteger(result?.count)) updateOnlineCount(result.count);
      }).catch(()=>{});
  }
  setStatus('offline');
  toggle.addEventListener('click',async()=>{
    const joining=!state.on;
    toggle.disabled=true;
    try {
      if(confirmSwitch&&!await confirmSwitch(joining?'public':'personal')) return;
      if(joining) {
        if(beforeOnline&&!await beforeOnline()) return;
        connect();
      } else {
        disconnect();
        onNotice('已切到个人世界 · 联机已关闭，进度保留');
      }
    } catch {
      onNotice('暂时无法切换世界，请重试');
    } finally {
      toggle.disabled=false;
      toggle.focus({preventScroll:true});
    }
  });

  function nearbyPeers(pose) {
    if(!state.on) return [];
    const nearby=[];
    for(const [id,record] of characters) {
      const peer=state.peers.get(id);
      if(peer&&Math.hypot(record.x-pose.x,record.z-pose.z)<=7) nearby.push({peer,position:record});
    }
    return nearby;
  }

  // 点人：从射线里认出是哪个在线玩家
  function pick(raycaster) {
    if (!state.on) return null;
    const pose=walk.pose();
    const roots=[...characters.values()]
      .filter(record=>Math.hypot(record.x-pose.x,record.z-pose.z)<=7)
      .map(record=>record.root);
    const hits = raycaster.intersectObjects(roots, true);
    if (!hits.length) return null;
    let node = hits[0].object;
    while (node && !node.userData.peerId) node = node.parent;
    return node ? state.peers.get(node.userData.peerId) || null : null;
  }
  function sendRaw(obj) {
    if (!state.connected || state.socket?.readyState !== 1) return false;
    try { state.socket.send(JSON.stringify(obj)); return true; } catch { return false; }
  }
  function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function setSession(value) { session = String(value || ''); }

  return {
    state, me, group, token, on, send: sendRaw, pick, setSession,
    connect, disconnect, tick, emote, say, editProfile, setProfile: applyProfile, nearbyPeers,
    get profile() { return profile; },
    get online() { return state.connected && state.socket?.readyState === 1; },
    get count() { return characters.size; }
  };
}
