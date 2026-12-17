// 校园回声 · 在线模式客户端
// 只负责：连上、报位置、把别人画出来、做动作。断线不影响单机剧情。
import * as T from 'three';
import { makePackCharacter } from './packCharacter.js';
import { nameTag } from './scene.js?v=20261217-jlu16';
import { setWorldLabelText, setWorldLabelColor, releaseWorldLabel } from './screen-labels.js';
import { bikeModel } from './bicycle-model.js';
import { makeElectricScooter } from './electric-scooter.js';
import { createPeerBoat, BOAT_DECK, BOAT_SEAT } from './lake-boats.js?v=20261217-jlu16';
import { AVATAR_MODES, localVehicleMode, resolveAvatarAction, computeAvatarPositionY, buildAnimateOptions } from './avatar-pose.mjs';
import { createFishingGear } from './fishing-gear.js';
import { SCOOTER_RIG } from '../ride-tuning.mjs';

// 在线同步的载具码：客户端上行 v，服务端原样广播，别人的车上就能看见
const VEHICLES = AVATAR_MODES;
// 钓鱼阶段：上行 f 是阶段码（0 = 没钓），对方照这个码还原抬竿/抛竿/收线的动作
const FISH_PHASES = ['', 'ready', 'cast', 'wait', 'reel', 'catch', 'retrieve'];
// 名字颜色：队友青绿、好友暖金，普通路人保持原来的米白
const TEAM_COLOR = '#5cf0c0';
const FRIEND_COLOR = '#ffd479';
const EMPTY_TEAM = { id: '', owner: '', members: [] };
// 下线的人不当场蒸发：留在原地 5 分钟，名牌写「离线」，方便刚约好的人找到位置
const OFFLINE_KEEP = 5 * 60 * 1000;
const OFFLINE_COLOR = '#cdd3dc';
// 一次跳跃的滞空时间：初速 4.5 m/s、重力 9.81 → 2×4.5/9.81 ≈ 0.92 秒。
// 对方一跳就把「跳跃」这个动作锁这么久，落地那一包到达时不会把动作后半截掐掉。
const JUMP_LATCH = 950;
import { icon } from './interface.js?v=20261212-dorm17';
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
  sprite.scale.set(Math.min(1.8,width / canvas.height * .38), .38, 1);
  sprite.position.y = 2.48;
  return sprite;
}

export function createLive({ announceBike, scene, walk, world = null, requestRender, playInstance, offline=false, onReplaced, onNotice = toast, onAppearance = null, beforeOnline = null, confirmSwitch = null, onNeedLogin = null, worldHost = document.body }) {
  const group = new T.Group();
  group.name = '在线玩家';
  group.position.copy(walk.model.position);
  group.scale.copy(walk.model.scale);
  scene.add(group);

  let profile = loadProfile();
  // 当前佩戴的称号：跟着 profile 一起报给服务器，别人头顶才是「昵称 · 称号」
  let profileTitle = '';
  const me = { id: playInstance };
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
    friends: new Set(load(FRIEND_KEY, [])), friendUids: new Set(), lastSend: 0, lastPose: null,
    noticeAt: 0, retry: 0, latency: 0, authFails: 0,
    team: { ...EMPTY_TEAM }, teamPos: new Map()
  };

  const characters = new Map();

  function url() {
    const prefix=location.pathname.startsWith('/rotate-preview/')?'/model-v2/':'';
    const base = new URL(prefix+'echo-api/live', location.href);
    base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
    base.searchParams.set('id', me.id);
    if (state.retry) base.searchParams.set('retry','1');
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
    // 同一个人重连：服务端会给他一个新 id，旧 id 还留着「离线」5 分钟。
    // 不清理就会出现两个模型站在同一个点上、两块名字叠在一起。
    clearOfflineTwin(peer);
    const existing = characters.get(peer.id);
    if (existing) {
      // id 没变（服务端把旧连接换成新的）：把「离线」状态复活，别一直顶着灰名牌
      if (existing.offline) revive(existing, peer);
      return existing;
    }
    const model = isPreset(peer.model) ? peer.model : DEFAULT_MODEL;
    const preset = presetOf(model);
    const avatar = makePackCharacter(model, {
      colors: { color: preset.color, skin: 0xdca683, hair: 0x30312d },
      style: 1, backpack: true
    }, requestRender);
    avatar.root.name = `在线-${peer.name || peer.id}`;
    avatar.root.userData.peerId = peer.id;
    avatar.root.traverse(node => { if (node.isMesh) node.castShadow = false; });
    const label = peerLabel(peer.name,peer.title,labelColor(peer.uid));
    avatar.root.add(label);
    const record = {
      id: peer.id, root: avatar.root, animate: avatar.animate, label, handPosition: avatar.handPosition,
      bubble: null, bubbleUntil: 0, seenAt: performance.now(),
      x: peer.x || 0, z: peer.z || 0, b: peer.b || 0,
      tx: peer.x || 0, tz: peer.z || 0, tb: peer.b || 0, speed: 0, phase: 0,
      emoteUntil: 0, emote: '', model, air: 0, airTarget: 0, pedal: 0, back: 0, backTarget: 0, lastY: 0,
      vx: 0, vz: 0, lastPacketAt: 0, prevAir: 0, jumping: false, jumpUntil: 0,
      fishCode: 0, fishPhase: '', rod: null, crouch: 0, crouchTarget: 0,
      yaw: Number.isFinite(peer.b) ? peer.b : 0, yawTarget: Number.isFinite(peer.b) ? peer.b : 0,
      swim: 0, swimTarget: 0, sink: 0, sinkTarget: 0, fishTarget: 0, stroke: 0, fishElapsed: 0,
      labelColor: labelColor(peer.uid),
      separation: separationAngle(peer.id || peer.uid)
    };
    group.add(avatar.root);
    characters.set(peer.id, record);
    if (peer.v) applyVehicle(record, peer.v);   // 进来时就在骑车/坐船的人，一出现就该带着车
    return record;
  }

  // 名牌：屏幕空间文字（浏览器直接渲染矢量字），字号按距离自适应，不再有贴图模糊
  function peerLabel(name,title,color='') {
    const label=nameTag(name||'路过的同学',{compact:true,textOnly:true,sub:title||'',color,className:'is-head',sizeScale:.72,lines:true});
    label.position.y=1.82;
    label.visible=false;
    label.userData.color=color;
    return label;
  }

  // 两个人站在同一个坐标（刚进公共世界时都是出生点）模型会完全重叠，
  // 身体和头顶名字一起落进相机近裁剪面 —— 看起来就是「看不见对方」。
  // 给每个 peer 一个固定方向，靠近到 1.2m 以内就把对方往那个方向让开，走开自然回位。
  function separationAngle(key) {
    const text = String(key || 'peer');
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
    return (Math.abs(hash) % 360) / 180 * Math.PI;
  }

  // 名牌该用什么颜色：队友优先于好友，其余保持默认
  function labelColor(uid) {
    if (!uid) return '';
    if (state.team.members.some(member => member.uid === uid)) return TEAM_COLOR;
    if (state.friendUids.has(uid)) return FRIEND_COLOR;
    return '';
  }

  // 好友 / 队伍变了就重画名牌（贴图里的字是烤进去的，换色只能重画）
  function retint() {
    let painted=false;
    for (const [id, record] of characters) {
      const peer = state.peers.get(id);
      const color = labelColor(peer?.uid);
      if (record.labelColor === color) continue;
      record.labelColor = color;
      const visible = record.label.visible;
      const label = record.label;
      setWorldLabelText(label, [record.offline ? (peer?.name || '路过的同学') + '（离线）' : (peer?.name || '路过的同学'), record.offline ? '' : peer?.title]
        .filter(Boolean).join(' · '));
      setWorldLabelColor(label, record.offline ? OFFLINE_COLOR : color);
      label.visible = visible;
      painted = true;
    }
    if (painted) requestRender();
  }

  // 牌子和气泡都可能是屏幕文字（Object3D）或旧贴图（Sprite），两种都要能收干净
  function removeSprite(sprite) {
    if(!sprite) return;
    sprite.removeFromParent();
    releaseWorldLabel(sprite);
    sprite.material?.map?.dispose?.();
    sprite.material?.dispose?.();
  }

  // 同一个 uid 的离线残影全部清掉（重连后 id 会变，人其实是同一个）
  function clearOfflineTwin(peer) {
    const uid = peer?.uid;
    if (!uid) return;
    for (const [id, record] of [...characters]) {
      if (id === peer.id || !record.offline) continue;
      if (state.peers.get(id)?.uid !== uid) continue;
      remove(id);
    }
    if (state.peers.get(peer.id)?.offline) state.peers.get(peer.id).offline = false;
  }

  function revive(record, peer) {
    record.offline = false;
    record.offlineAt = 0;
    record.seenAt = performance.now();
    record.labelColor = '__stale__';       // 让 retint() 重算文案和颜色
    retint();
    if (peer) Object.assign(peer, { offline: false });
  }

  function remove(id, { keepPeer = false } = {}) {
    const record = characters.get(id);
    if (record) {
      // 骑着车离开同步范围：车留在原地，别跟着人一起消失
      if (record.v === 'bike' || record.v === 'ebike') parkBike(record);
      record.root.removeFromParent();
      removeSprite(record.label);
      removeSprite(record.bubble);
      dropRod(record);
      characters.delete(id);
    }
    if (!keepPeer) state.peers.delete(id);
    requestRender();
  }

  // 断线的人：留在原地当「离线 NPC」，名牌写（离线），5 分钟后才清掉。
  // 服务端只发一条 {t:'l'}，所以这里的保留完全是客户端行为，不需要改协议。
  function markOffline(id) {
    const record = characters.get(id);
    const peer = state.peers.get(id);
    if (!record) { state.peers.delete(id); return; }
    if (record.v === 'bike' || record.v === 'ebike') { parkBike(record); record.v = ''; }
    record.offline = true;
    record.offlineAt = performance.now();
    record.speed = 0;
    record.tx = record.x;
    record.tz = record.z;
    record.airTarget = 0;
    record.backTarget = 0;
    const visible = record.label.visible;
    setWorldLabelText(record.label, (peer?.name || '路过的同学') + '（离线）');
    setWorldLabelColor(record.label, OFFLINE_COLOR);
    record.labelColor = OFFLINE_COLOR;
    record.label.visible = visible;
    if (peer) peer.offline = true;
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
    if (offline) return;
    if (state.socket && state.socket.readyState <= 1) return;
    state.on = true;
    setStatus('connecting');
    let socket, openedOnce = false;
    try { socket = new WebSocket(url()); } catch { state.on = false; setStatus('offline'); onNotice('公共世界暂时连不上'); return; }
    state.socket = socket;
    socket.onopen = () => {
      if (state.socket !== socket) return;
      openedOnce = true;
      // A WebSocket can open before the server accepts the room/session.
      // Only the welcome message confirms entry.
      try {
        socket.send(JSON.stringify({
          t: 'profile', name: profile.name, model: profile.model,
          college: profile.college, major: profile.major, quote: profile.quote,
          title: profileTitle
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
        onReplaced();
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
      // 握手阶段就被拒（服务端把 LIVE_REQUIRE_LOGIN 打开时，游客会返回 401）：
      // 重试多少次都没用，停下来把原因说清楚，并引导登录（游客正常时不会走到这里）。
      if (!openedOnce) {
        state.authFails += 1;
        if (state.authFails >= 2) {
          state.on = false;
          state.authFails = 0;
          state.retry = 0;
          setStatus('offline');
          onNotice('公共世界暂时连不上，登录账号后会自动恢复');
          onNeedLogin?.();
          return;
        }
      } else {
        state.authFails = 0;
      }
      for (const id of [...characters.keys()]) remove(id);
      setStatus('reconnecting');
      if(!state.retry) onNotice('公共世界暂未连上，正在重试。也可切回个人世界继续游玩。');
      state.retry = Math.min(state.retry + 1, 6);
      retryTimer = setTimeout(() => { if (state.on) connect(); }, 1200 * state.retry);
    };
    socket.onerror = () => { /* onclose handles retry and server close codes */ };
  }

  function disconnect() {
    clearTimeout(retryTimer);
    state.on = false;
    state.connected = false;
    state.retry = 0;
    try { state.socket?.close(); } catch { /* ignore */ }
    state.socket = null;
    for (const id of [...characters.keys()]) remove(id);
    state.peers.clear();
    state.team = { ...EMPTY_TEAM };
    state.teamPos.clear();
    setStatus(offline?'displaced':'offline');
  }

  function disableOnline() {
    offline=true;
    disconnect();
  }

  function handle(msg) {
    if (msg.t === 'session-replaced') {
      onReplaced();
      return;
    }
    if (msg.t === 'w') {
      state.connected = true;
      state.retry = 0;
      state.authFails = 0;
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
      markOffline(msg.id);
    } else if (msg.t === 'p') {
      for (const [id, x, z, b, s, e, v, h, k, y, w, f, u, c] of msg.l || []) {
        let peer = state.peers.get(id);
        if (!peer) { peer = { id, name: '路过的', model: DEFAULT_MODEL, x, z, b, s, e }; state.peers.set(id, peer); spawn(peer); }
        peer.x = x; peer.z = z; peer.b = b; peer.s = s; peer.e = e;
        const record = characters.get(id);
        if (!record) continue;
        // 两个包之间的位移除以间隔 = 他当前速度，用来在下一个包到之前往前推一点（不外推就没有预测）
        const nowMs = performance.now();
        const knownVehicle=Boolean(record.lastPacketAt);
        if (record.lastPacketAt) {
          const gapSeconds = Math.max(.05, (nowMs - record.lastPacketAt) / 1000);
          const vx = (x - record.tx) / gapSeconds, vz = (z - record.tz) / gapSeconds;
          // 这两包之间到底动了多少：他说在走、位置却没变，就是已经停住了
          record.moved = Math.hypot(x - record.tx, z - record.tz);
          // 跳转/传送会算出离谱的速度，直接不要预测
          const tooFar = Math.hypot(vx, vz) > 12;
          record.vx = tooFar ? 0 : vx;
          record.vz = tooFar ? 0 : vz;
        }
        record.lastPacketAt = nowMs;
        record.tx = x; record.tz = z; record.tb = b; record.speed = s; record.seenAt = nowMs;
        record.airTarget = Math.max(0, Math.min(3, Number(h) || 0));
        record.backTarget = Number(k) ? 1 : 0;
        record.yawTarget = Number.isFinite(Number(y)) && y !== null ? Number(y) : b;
        record.swimTarget = Math.max(0, Math.min(1, (Number(w) || 0) / 100));
        const fishCode = Math.max(0, Math.min(FISH_PHASES.length - 1, Number(f) || 0));
        if (fishCode !== record.fishCode) { record.fishCode = fishCode; record.fishElapsed = 0; }
        record.fishPhase = FISH_PHASES[fishCode] || '';
        record.fishTarget = fishCode ? 1 : 0;
        record.sinkTarget = Math.max(0, Math.min(2, (Number(u) || 0) / 100));
        record.crouchTarget = Number(c) ? 1 : 0;
        const before=record.v;
        applyVehicle(record, v);
        if (knownVehicle && before!==record.v) {
          const bike=record.v==='bike'||record.v==='ebike' ? record.bike
            : before==='bike'||before==='ebike' ? parkedBikes.get(id) : null;
          if (bike) announceBike?.('peer:'+id,()=>bike.parent===record.root ? record.root.position : bike.position);
        }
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
          record.label=peerLabel(msg.name,msg.title,labelColor(peer?.uid));
          record.root.add(record.label);
        }
        requestRender();
      }
    } else if (msg.t === 'friends') {
      state.friendUids = new Set((msg.list || []).map(item => item.uid).filter(Boolean));
      retint();
    } else if (msg.t === 'team') {
      state.team = msg.id ? { id: msg.id, owner: msg.owner || '', members: msg.members || [] } : { ...EMPTY_TEAM };
      if (!state.team.id) state.teamPos.clear();
      retint();
    } else if (msg.t === 'tp') {
      // 队友 / 好友的位置：全图每 2 秒一次，给小地图画点用
      const now = performance.now();
      for (const [uid, x, z, mate, name] of msg.l || []) {
        state.teamPos.set(uid, { x, z, mate: Boolean(mate), name: String(name || ''), at: now });
      }
    } else if (msg.t === 'you') {
      state.you = msg.you || state.you;
    } else if (msg.t === 'pong') {
      state.latency = Math.max(0, performance.now() - Number(msg.at || 0));
    }
    for (const fn of listeners) { try { fn(msg); } catch { /* 单个订阅出错不影响主循环 */ } }
  }

  // ---------- 每帧 ----------
  // 与本机共用同一套模式提取函数（avatar-pose.mjs）
  const currentVehicle = () => localVehicleMode(walk);

  // 别人的载具：骑车就给他挂一辆自行车。
  // 下车后车不消失 —— 停在原地当公共物体（最多留 8 辆，先停的先清）。
  const parkedBikes = new Map();
  const PARKED_LIMIT = 8;

  function parkBike(record) {
    const bike = record.bike;
    if (!bike) return;
    if (bike.parent !== group) group.add(bike);
    // 车头用他自己发来的 yaw（车头角），不要拿视线角 b 凑 —— 骑车时可以回头看侧面
    const yaw = -T.MathUtils.degToRad(Number.isFinite(record.yawTarget) ? record.yawTarget : record.b);
    bike.position.set(record.x, record.lastY || 0, record.z);
    bike.rotation.set(0, yaw, 0, 'YXZ');
    bike.visible = true;
    parkedBikes.set(record.id, bike);
    while (parkedBikes.size > PARKED_LIMIT) {
      const oldest = parkedBikes.keys().next().value;
      const gone = parkedBikes.get(oldest);
      parkedBikes.delete(oldest);
      gone?.removeFromParent();
    }
  }

  function applyVehicle(record, v) {
    const next = VEHICLES[v] ? v : '';
    if (record.v === next) return;
    const wasRidden = record.v === 'bike' || record.v === 'ebike';
    record.v = next;
    if (next === 'bike' || next === 'ebike') {
      // 先看停在原地的那辆车是不是同一种：换车型（自行车 ↔ 电单车）就换一辆，别硬套
      let bike = record.bike;
      if (!bike || bike.userData.kind !== next) {
        const parked = parkedBikes.get(record.id);
        parkedBikes.delete(record.id);
        if (parked && parked.userData.kind === next) bike = parked;
        else {
          bike?.removeFromParent();
          bike = next === 'ebike' ? makeElectricScooter({ parked: true }) : bikeModel({ parked: true });
          bike.userData.kind = next;
        }
      }
      // 车头是 -Z（FRONT_AXLE_Z<0），人物正面也是 -Z，直接挂上去就齐了
      bike.position.set(0, 0, 0);
      bike.rotation.set(0, 0, 0, 'YXZ');
      bike.visible = true;
      if (bike.parent !== record.root) record.root.add(bike);
      record.bike = bike;
    } else if (wasRidden) {
      parkBike(record);
    }
    if (next === 'boat') {
      if (!record.boatRig) {
        record.boatRig = createPeerBoat();
        record.boatRig.boat.position.set(0, -BOAT_DECK, -BOAT_SEAT.z);
        record.root.add(record.boatRig.boat);
      }
      record.boatRig.boat.visible = true;
    } else if (record.boatRig) {
      record.boatRig.boat.visible = false;
    }
  }

  // 自己身上的动作参数。对方照着这份参数渲染，就等于「本机怎么渲染自己，对方也怎么渲染」。
  // yaw 用 bearing 口径（0 = 朝 -Z，顺时针为正），对方 rotation.y = -yaw 即可。
  let sharedYaw = 0;
  function localAction(pose, backing, moving) {
    // 第一帧还没有位移可算，先按视线方向，避免刚进世界的人一律朝 -Z
    let yaw = state.lastPose ? sharedYaw : pose.bearing;
    if (walk.riding && Number.isFinite(walk.bikeYaw)) yaw = -T.MathUtils.radToDeg(walk.bikeYaw);       // 车头，不是视角
    else if (walk.boating && Number.isFinite(walk.boatYaw)) yaw = -T.MathUtils.radToDeg(walk.boatYaw);
    else if (walk.sitting && Number.isFinite(walk.seatYaw)) yaw = -T.MathUtils.radToDeg(walk.seatYaw);
    else if (walk.actorFishing) {
      // 钓鱼时本机的人是朝浮漂的（actors.js：facing = atan2(cam.x-target.x, cam.z-target.z)），
      // 不是跟着视线转 —— 用视线角的话，对方看到的是「人没动却在原地转身」
      const target = world?.fishingPoint?.();
      const cam = walk.camera?.position;
      yaw = target && cam
        ? -T.MathUtils.radToDeg(Math.atan2(cam.x - target.x, cam.z - target.z))
        : pose.bearing;
    }
    else {
      // 移动方向用「200ms 一段」的位移来算：逐包（66ms）算出来的方向会被转向抖得乱跳，
      // 对方看到的就是身体老跟移动方向错开一个角度（像侧着走）。
      if (!backing && Number.isFinite(state.dir)) {
        yaw = T.MathUtils.radToDeg(state.dir);
      } else {
        const past = state.lastPose;
        if (past && !backing) {
          const dx = pose.x - past.x, dz = pose.z - past.z;
          // 本机自己走路时用的是 player.root.rotation.y = atan2(-dx,-dz)（three 的 +Z 朝后），
          // 换成 bearing 口径（对方 rotation.y = -yaw）就是 atan2(dx,-dz)。
          // 之前写成 atan2(dx,dz)，dz 的符号反了 —— 沿 Z 轴走的人会被镜像。
          if (Math.hypot(dx, dz) > .03) yaw = T.MathUtils.radToDeg(Math.atan2(dx, -dz));
        }
      }
    }
    sharedYaw = ((yaw % 360) + 360) % 360;
    // 钓鱼阶段码：对方照这个码还原抛竿/抬竿/收线，光发「在钓」的话他永远在等鱼那一帧
    const phase = walk.actorFishing ? (world?.fishingPose?.(performance.now())?.phase || 'ready') : '';
    const fishCode = FISH_PHASES.indexOf(phase);
    return {
      yaw: sharedYaw,
      swim: walk.swimming ? 1 : 0,
      fish: walk.actorFishing ? Math.max(1, fishCode) : 0,
      // 站着踩水时身体沉进水里约 1 米，游起来时身体是横的、贴着水面
      sink: walk.swimming ? (moving ? .22 : 1.02) : 0,
    };
  }

  function tick(now, dt) {
    refreshOnlineCount(now);
    const pose=walk.pose();
    if (state.on && state.socket?.readyState === 1) {
      const moving = Math.abs(pose.x - (state.lastPose?.x ?? 0)) + Math.abs(pose.z - (state.lastPose?.z ?? 0)) > .04;
      // 后退：位移方向和视线方向相反。对方那边要把人转过来，否则看着像"面朝前却在倒滑"
      let backing = 0;
      if (state.lastPose) {
        const dx = pose.x - state.lastPose.x, dz = pose.z - state.lastPose.z;
        const len = Math.hypot(dx, dz);
        if (len > .03) {
          const rad = pose.bearing * Math.PI / 180;
          backing = (dx * Math.sin(rad) - dz * Math.cos(rad)) / len < -.45 ? 1 : 0;
        }
      }
      // 稳定的移动方向：每 200ms 用这两次采样之间的净位移定一次方向
      if (!state.dirPose) { state.dirPose = pose; state.dirAt = now; }
      else if (now - state.dirAt >= 200) {
        const past = state.dirPose;
        const dx = pose.x - past.x, dz = pose.z - past.z;
        if (Math.hypot(dx, dz) > .12) {
          state.dir = Math.atan2(dx, -dz);
          state.dirPose = pose;
          state.dirAt = now;
        } else if (now - state.dirAt > 700) {
          state.dir = NaN;                       // 站着不动：清掉方向，交给逐包/视线兜底
          state.dirPose = pose;
          state.dirAt = now;
        }
      }
      // 走 → 停、停 → 走、上下车这些「状态翻转」必须立刻发一包。
      // 原来停下后要等 900ms 才发下一包（s=0），对方那边整整一秒还在原地踏步。
      const flipped = state.moving !== moving;
      state.moving = moving;
      if (flipped || now - state.lastSend > (moving ? 66 : 300)) {
        state.lastSend = now;
        state.lastPose = pose;
        const action = localAction(pose, backing, moving);
        try {
          state.socket.send(JSON.stringify({
            t: 'm', x: pose.x, z: pose.z, b: pose.bearing,
            s: walk.bikeSpeed || (moving ? 3 : 0),
            v: currentVehicle(),
            h: Math.max(0, Math.min(3, walk.lift || 0)),  // 跳跃/坠落离地高度（本地单位，米）
            k: backing,
            // 动作状态：对方拿这几个参数按同一套骨骼还原，不用再逐项打补丁
            y: action.yaw, w: action.swim, f: action.fish, u: action.sink,
            c: walk.crouching ? 1 : 0      // 蹲下：对方也要蹲，不然他站着看你蹲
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
      if (record.offline) {
        // 离线的人不再收位置包，5 分钟后安静消失
        if (now - record.offlineAt > OFFLINE_KEEP) { remove(id); painted = true; continue; }
      } else if (now - record.seenAt > 8000) {
        remove(id, { keepPeer: true }); painted = true; continue;
      }
      // 跟手一点：原来是 -9，包快了一倍之后可以更紧跟，否则永远落后半拍
      const k = 1 - Math.exp(-13 * Math.max(.001, Math.min(dt, .1)));
      // 他上报的速度 + 实际位移一起看：上报还在走但位置没动（包延迟/漏包），就按停住还原，
      // 否则人会站在那儿一直原地踏步
      const claimed = Math.max(0, Math.min(7, record.speed || 0));
      const speed = record.offline || (record.moved !== undefined && record.moved < .02) ? 0 : claimed;
      // 预测：在他上包的速度方向上往前推「已经过去的时间」，最多 0.16 秒。
      // 只在明确在走/跑/骑的时候推 —— 站着不动的人被外推就是「原地飘」。
      const lead = speed > 1.2 ? Math.min(.16, Math.max(0, (now - record.seenAt) / 1000)) : 0;
      record.x += (record.tx + (record.vx || 0) * lead - record.x) * k;
      record.z += (record.tz + (record.vz || 0) * lead - record.z) * k;
      const delta = ((record.tb - record.b + 540) % 360) - 180;
      record.b += delta * k;
      const worldX=group.position.x+record.x*walk.scale;
      const worldZ=group.position.z+record.z*walk.scale;
      const ground=walk.surfaceAt(worldX,worldZ);
      const localY=Number.isFinite(ground)?(ground-group.position.y)/walk.scale:.24;
      const gap=Math.hypot(record.x-pose.x,record.z-pose.z);
      const near=gap<=PEER_NAME_RANGE;
      // 只有两个人几乎完全站在同一个点上（模型互相吞掉、看不见人）才让开一点，
      // 让位最多 0.29 米。原来 1.2 米就推，靠近对方时对方的模型会自己滑走。
      const shift=gap<.36?(.36-gap)*.8:0;
      const offX=shift?Math.cos(record.separation)*shift:0;
      const offZ=shift?Math.sin(record.separation)*shift:0;
      // ---- 统一姿态还原（与本机 actors.js 共用 avatar-pose.mjs） ----
      record.air += ((record.airTarget || 0) - record.air) * Math.min(1, dt * 14);
      if (Math.abs(record.air) < .002) record.air = record.airTarget || 0;
      record.swim += ((record.swimTarget || 0) - record.swim) * Math.min(1, dt * 8);
      record.sink += ((record.sinkTarget || 0) - record.sink) * Math.min(1, dt * 8);
      record.crouch += ((record.crouchTarget || 0) - record.crouch) * Math.min(1, dt * 10);
      const airTarget = record.airTarget || 0;
      if (airTarget > .13 && (record.prevAir || 0) <= .13) record.jumpUntil = now + JUMP_LATCH;
      record.prevAir = airTarget;
      record.jumping = now < record.jumpUntil || airTarget > .13 || record.air > .12;
      // 对方蹲着起跳：他本机已经先站起来再跳。这里按离地高度把渐变的蹲下量直接归零，
      // 不等渐变慢慢退；用离地高度而不是跳跃动作锁，落地后再蹲不受影响。
      if (airTarget > .05 || record.air > .05) record.crouch = 0;

      const resolved = resolveAvatarAction({
        offline: record.offline,
        mode: record.v,
        speed,
        fishing: Boolean(record.fishTarget),
        swimming: record.swim > .02,
        jumping: record.jumping,
      });
      const { action: act, seated, onBoat, quickTurn } = resolved;

      const yawTurn = ((record.yawTarget - record.yaw + 540) % 360) - 180;
      const turnK = quickTurn || Math.abs(yawTurn) > 70 ? 1 : 1 - Math.exp(-18 * Math.min(dt, .1));
      record.yaw = (record.yaw + yawTurn * turnK + 360) % 360;

      // 统一高度计算：岸上 / 船甲板 / 水中 / 跳跃 与本机严格一致
      let waterLocalY = null;
      if (act === 'swim' || onBoat) {
        const wy = walk.physics?.water?.(worldX, worldZ, group.position.y + 8 * walk.scale, 16 * walk.scale);
        if (Number.isFinite(wy)) waterLocalY = (wy - group.position.y) / walk.scale;
      }
      const posY = computeAvatarPositionY({
        onBoat,
        swimming: act === 'swim',
        groundY: localY,
        waterY: waterLocalY,
        boatDeck: BOAT_DECK,
        air: record.air,
        sink: record.sink,
      });
      record.root.position.set(record.x + offX, posY, record.z + offZ);
      record.lastY = localY;
      record.label.visible = true;
      if (record.bubble) record.bubble.visible = near;

      record.back += ((speed > .2 ? record.backTarget : record.back) - record.back) * Math.min(1, dt * 9);
      const flip = seated ? 0 : Math.PI * record.back;
      record.root.rotation.set(0, -T.MathUtils.degToRad(record.yaw) + flip, 0, 'YXZ');

      if (onBoat && record.boatRig) {
        record.boatPhase = (record.boatPhase || 0) + (speed > .15 ? (1.8 + speed * .8) * dt : 0);
        const sweep = speed > .15 ? Math.sin(record.boatPhase) * .42 : 0;
        const dip = speed > .15 ? Math.cos(record.boatPhase) * .18 : 0;
        for (const p of record.boatRig.paddles) {
          p.pivot.rotation.y = p.side * sweep;
          p.pivot.rotation.z = p.side * dip;
        }
        record.root.updateMatrixWorld(true);
        for (const { oar, grip } of record.boatRig.paddles) oar.localToWorld(grip.set(0, -.44, 0));
      }
      record.phase += (seated ? 0 : speed * 1.9 + .6) * dt;
      record.stroke += (1.1 + speed * .7) * dt;
      if (act === 'ride') record.pedal = (record.pedal + speed * dt * 2) % (Math.PI * 2);
      record.fishElapsed = act === 'fish' ? record.fishElapsed + dt : 0;

      const { moveSpeed, options: animOpts } = buildAnimateOptions({
        mode: record.v,
        speed,
        offline: record.offline,
        fishing: act === 'fish'
          ? { phase: record.fishPhase || 'ready', elapsed: record.fishElapsed, target: fishingTarget(record) }
          : null,
        swim: act === 'swim'
          ? { blend: Math.min(1, record.swim), phase: record.stroke, tread: speed < .4 ? 1 : 0 }
          : null,
        jumping: record.jumping,
        airborne: act === 'jump',
        jump: Math.min(1, (record.air || 0) / .58),
        crouch: record.crouch,
        boatSeat: record.boatRig?.seat || null,
        bike: act === 'ride' ? record.pedal : undefined,
        scooterRig: SCOOTER_RIG,
        bikeSpeed: speed,
        bikeGrounded: true,
      });
      record.animate(record.phase, moveSpeed, dt, animOpts);
      updateRod(record, act === 'fish', now);
      applyEmote(record, now);
      if (record.bubble && now > record.bubbleUntil) { removeSprite(record.bubble); record.bubble = null; }
      painted = true;
    }
    if (painted) requestRender();
  }

  // 钓鱼时鱼竿要指向水里的浮漂：按对方朝向推 7 米，落到地面/水面高度
  const fishingAim = new T.Vector3();
  function fishingTarget(record) {
    const rad = T.MathUtils.degToRad(record.yaw);
    const worldX = group.position.x + (record.x + Math.sin(rad) * 7) * walk.scale;
    const worldZ = group.position.z + (record.z - Math.cos(rad) * 7) * walk.scale;
    const ground = walk.surfaceAt(worldX, worldZ);
    fishingAim.set(
      worldX,
      Number.isFinite(ground) ? ground : group.position.y + (record.lastY || 0) * walk.scale,
      worldZ);
    return fishingAim;
  }

  // 别人的鱼竿：本机的鱼竿是 scene 里单独一件（连浮标和鱼线），
  // 对方钓鱼时给他现建一副，手的位置用他自己骨骼算出来的世界坐标。
  const rodHand = new T.Vector3();
  function updateRod(record, fishing, now) {
    if (!fishing) {
      if (record.rod?.gear.visible) record.rod.update({ now, hand: null, target: null, phase: '', elapsed: 0, active: false });
      return;
    }
    if (!record.rod) record.rod = createFishingGear(scene, walk.scale);
    if (!record.handPosition) return;
    record.handPosition(rodHand);
    record.rod.update({
      now,
      hand: rodHand,
      target: fishingTarget(record),
      phase: record.fishPhase || 'ready',
      elapsed: record.fishElapsed,
      species: null,
      active: true,
    });
  }
  function dropRod(record) {
    const gear = record.rod?.gear;
    if (!gear) return;
    gear.removeFromParent();
    gear.traverse(node => {
      node.geometry?.dispose?.();
      if (Array.isArray(node.material)) node.material.forEach(item => item.dispose());
      else node.material?.dispose?.();
    });
    record.rod = null;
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
  // 换称号：本地先记下来，已经连上就直接更新，别人头顶立刻跟着变
  function setTitle(text) {
    const next = String(text || '').trim().slice(0, 12);
    if (next === profileTitle) return;
    profileTitle = next;
    if (state.on && state.socket?.readyState === 1) {
      try { state.socket.send(JSON.stringify({ t: 'profile', title: profileTitle })); } catch { /* ignore */ }
    }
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
    if(offline) {
      worldLabel.textContent='离线模式';
      toggle.setAttribute('aria-label','离线模式，进度不会保存');
    } else if(waiting) {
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
    if(offline||document.hidden||now-lastCountFetch<30000||state.socket?.readyState===1) return;
    lastCountFetch=now;
    fetch(new URL('echo-api/online',location.href),{cache:'no-store',signal:AbortSignal.timeout(4000)})
      .then(response=>response.ok?response.json():null)
      .then(result=>{
        if(state.socket?.readyState!==1&&Number.isInteger(result?.count)) updateOnlineCount(result.count);
      }).catch(()=>{});
  }
  setStatus(offline?'displaced':'offline');
  toggle.addEventListener('click',async()=>{
    if (offline) {onReplaced();return;}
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
  // 联机里别人的脚印 / 车辙：给主循环的雪地印记系统喂世界坐标
  function tracks() {
    const out = [];
    for (const record of characters.values()) {
      out.push({
        id: record.id,
        x: group.position.x + record.x * walk.scale,
        y: group.position.y + (record.lastY || 0) * walk.scale,
        z: group.position.z + record.z * walk.scale,
        tire: record.v === 'bike' || record.v === 'ebike',
        speed: record.speed,
      });
    }
    return out;
  }

  // 附近玩家发出的声音：脚步 / 车链 / 发动机 / 水声。
  // 只算距离和左右，具体的合成交给 audio.remoteMoves。
  const soundVector = new T.Vector3();
  function moves() {
    const out = [];
    if (!characters.size) return out;
    const camera = walk.camera;
    if (!camera) return out;
    const inv = camera.matrixWorldInverse;
    for (const record of characters.values()) {
      if (record.offline) continue;                 // 离线的人不再有动静
      const speed = Math.max(0, Math.min(7, record.speed || 0));
      const kind = record.v === 'bike' || record.v === 'ebike' ? 'bike'
        : record.v === 'car' ? 'car'
        : record.v === 'boat' || record.v === 'swim' ? 'water'
        : 'foot';
      if (kind === 'foot' && speed < .15) continue; // 站着的人不发声
      const local = record.root.position;
      const worldX = group.position.x + local.x * walk.scale;
      const worldY = group.position.y + local.y * walk.scale + 1;
      const worldZ = group.position.z + local.z * walk.scale;
      const distance = Math.hypot(worldX - camera.position.x, worldY - camera.position.y, worldZ - camera.position.z);
      if (!(distance <= 30)) continue;
      soundVector.set(worldX, worldY, worldZ).applyMatrix4(inv);
      // 左右声道：正前方 servoz 越大越居中，贴脸时也不至于全塞一个耳朵
      const side = Math.abs(soundVector.z) < .6 ? 2.4 : Math.max(.6, Math.abs(soundVector.z));
      out.push({
        key: record.id, kind, speed, distance,
        pan: Math.max(-1, Math.min(1, soundVector.x / side)),
      });
    }
    return out;
  }

  // 小地图用：队友 / 好友的当前位置（30 秒没更新的自动丢掉）
  function teamName(uid) {
    const member = state.team.members.find(item => item.uid === uid);
    return (member && member.name) || '';
  }
  function teamMarkers() {
    const now = performance.now();
    const out = [];
    for (const [uid, entry] of state.teamPos) {
      if (now - entry.at > 30000) { state.teamPos.delete(uid); continue; }
      out.push({ uid, x: entry.x, z: entry.z, mate: entry.mate, name: entry.name || teamName(uid) });
    }
    return out;
  }

  function sendRaw(obj) {
    if (!state.connected || state.socket?.readyState !== 1) return false;
    try { state.socket.send(JSON.stringify(obj)); return true; } catch { return false; }
  }
  function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function setSession(value) { session = String(value || ''); }

  return {
    state, me, group, token, on, send: sendRaw, pick, setSession,
    connect, disconnect, disableOnline, tick, emote, say, editProfile, setProfile: applyProfile, setTitle, nearbyPeers,
    teamMarkers, tracks, moves,
    records: () => characters,   // 调试用：?debug=1 时可以从控制台看每个人的动作状态
    get profile() { return profile; },
    get team() { return state.team; },
    get online() { return state.connected && state.socket?.readyState === 1; },
    get count() { return characters.size; }
  };
}
