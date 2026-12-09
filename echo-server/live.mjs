// 校园回声 · 在线模式（房间与位置同步）
// 无第三方依赖，Node 22 直接跑：node echo-server/live.mjs
// 只做"谁在哪儿、在做什么"，不写库、不管账号。掉线即消失，符合校园里"路过"的感觉。
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { verifySession, publicUser } from './wx-login.mjs';
import {
  loadStore, createUser, userByToken, userByNo, getUser, rel, saveUser, saveStore,
  chatLog, pushChat, boardList, pushBoard, noticeList, pushNotice,
  dmList, pushDm, stats
} from './live-store.mjs';
import { checkSensitiveText } from '../js/echo/sensitive-words.mjs';
import { startModerationScheduler } from './moderation.mjs';

const PORT = Number(process.env.LIVE_PORT || 9421);
const MAX = Number(process.env.LIVE_MAX || 24);      // 一个房间最多几个人
const RANGE = Number(process.env.LIVE_RANGE || 140); // 只同步这个半径内的人（米）
const TICK = 66;                                     // 15Hz：动作（跳跃/骑行）在对方那边更跟手
const IDLE = 45000;                                  // 45 秒没有任何消息就断
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const EMOTES = new Set(['wave', 'bow', 'sit', 'point', 'clap', 'jump']);
const MODELS = new Set(['man-casual','man-basketball-player','man-cyclist','man-lumberjack','man-skate',
  'woman-casual','woman-business','woman-cyclist','woman-skate']);
const PHRASES = new Set(['一起走？', '这边', '谢谢', '等一下', '看上面', '再见', '你也是', '坐下来', '别急', '天黑前回来']);
// 客户端能声明的载具码（新增载具时两边一起加）
const VEHICLES = new Set(['bike', 'ebike', 'car', 'boat', 'swim', 'fish', 'sit']);
const NEAR_RANGE = 60;              // 附近频道：60 米
const FRIEND_RANGE = Number(process.env.LIVE_FRIEND_RANGE || 600); // 好友/队友的同步半径（米）
const TEAM_MAX = 4;                  // 队伍最多几个人
const TEAM_PUSH = 2000;              // 队友 / 好友位置 2 秒推一次（全图可见，不受 140 米半径限制）
const CHAT_GAP = 900;               // 公屏两条之间至少 0.9 秒
const DM_GAP = 3000;                // 私聊 3 秒一条（外加每分钟 20 条）
const BOARD_GAP = 60000;

const clients = new Map();
const teams = new Map();             // teamId → { id, owner, members: [uid] }
const recentSessions = new Map();
const displacedSessions = new Map();
const SESSION_MEMORY = 60 * 60 * 1000;
let nextId = 1;

export function isLiveSessionReplaced(uid, id) {
  return typeof id === 'string' && (displacedSessions.get(uid+'|'+id) ?? 0) > Date.now();
}

// ---------- 帧编解码 ----------
function encode(text) {
  const payload = Buffer.from(text);
  const len = payload.length;
  let head;
  if (len < 126) {
    head = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x81; head[1] = 126; head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, payload]);
}

function encodeControl(opcode, payload = Buffer.alloc(0)) {
  return Buffer.concat([Buffer.from([0x80 | opcode, payload.length]), payload]);
}

function replaced(socket) {
  const code = Buffer.alloc(2);
  code.writeUInt16BE(4001);
  socket.end(Buffer.concat([encode(JSON.stringify({t:'session-replaced'})), encodeControl(8, code)]));
}

function decode(buf) {
  if (buf.length < 2) return null;
  const opcode = buf[0] & 0x0f;
  const masked = (buf[1] & 0x80) !== 0;
  let len = buf[1] & 0x7f;
  let off = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2); off = 4;
  } else if (len === 127) {
    if (buf.length < 10) return null;
    len = Number(buf.readBigUInt64BE(2)); off = 10;
  }
  if (len > 8192) return { opcode: -1, size: buf.length }; // 超大帧直接丢
  const maskOff = off;
  if (masked) off += 4;
  if (buf.length < off + len) return null;
  const payload = Buffer.from(buf.subarray(off, off + len));
  if (masked) for (let i = 0; i < len; i++) payload[i] ^= buf[maskOff + (i & 3)];
  return { opcode, payload, size: off + len };
}

// ---------- 工具 ----------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
const cleanId = v => String(v || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || `g${nextId++}`;
const cleanName = v => String(v || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 10) || '路过的';
const cleanColor = v => (Number(v) >>> 0) & 0xffffff;
const cleanModel = v => MODELS.has(String(v || '')) ? String(v) : 'man-casual';
const round = n => Math.round(n * 100) / 100;

// 文本清洗：去掉控制字符、零宽字符、双向覆盖符，按"字"截断
const cleanText = (v, limit) => String(v || '')
  .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064<>]/g, '')
  .trim()
  .slice(0, limit);
const cleanCollege = v => cleanText(v, 12) || '未填写';
const cleanMajor = v => cleanText(v, 14) || '未填写';
const cleanQuote = v => cleanText(v, 24);
// 称号：客户端选了哪枚称号就把它带在身上，别人头顶才看得到「昵称 · 称号」
const cleanTitle = v => cleanText(v, 12);

function send(c, obj) {
  if (c.socket.destroyed || !c.socket.writable) return;
  try { c.socket.write(encode(JSON.stringify(obj))); } catch { c.socket.destroy(); }
}

function broadcast(obj, exceptId) {
  const text = JSON.stringify(obj);
  for (const c of clients.values()) {
    if (c.id === exceptId) continue;
    if (c.socket.destroyed || !c.socket.writable) continue;
    try { c.socket.write(encode(text)); } catch { c.socket.destroy(); }
  }
}

function profile(c) {
  const u = c.user || {};
  return {
    id: c.id, uid: u.uid || '', no: u.no || '', name: c.name, color: c.color, model: c.model, wx: !!u.openid,
    college: u.college || '', major: u.major || '', quote: u.quote || '', title: u.title || '',
    x: round(c.x), z: round(c.z), b: round(c.b), s: round(c.s), e: c.e, v: c.v || ''
  };
}

function self(c) {
  const u = c.user || {};
  return {
    uid: u.uid || '', no: u.no || '', name: c.name, model: c.model,
    college: u.college || '', major: u.major || '', quote: u.quote || '', title: u.title || ''
  };
}

// 好友列表（带在线状态与最近在线时间）
function friendView(uid) {
  const r = rel(uid);
  const onlineUids = new Set([...clients.values()].map(c => c.uid));
  const brief = other => {
    const u = getUser(other) || {};
    const online = onlineUids.has(other);
    return {
      uid: other, no: u.no || '', name: u.name || '路过的', model: u.model || '',
      online, lastSeen: online ? Date.now() : (u.lastSeen || u.at || 0), title: u.title || ''
    };
  };
  return {
    list: r.list.map(brief),
    in: r.in.map(brief),
    out: r.out.map(brief),
    bl: r.bl.map(brief)
  };
}

// ---------- 组队 ----------
// 队伍只在内存里：退队 / 解散 / 掉线都不落盘，校园里临时结伴而已
function teamOf(c) { return c.team ? teams.get(c.team) || null : null; }

function teamView(t) {
  return {
    id: t.id, owner: t.owner,
    members: t.members.map(uid => {
      const oc = findClient(uid);
      const u = getUser(uid) || {};
      return { uid, name: (oc && oc.name) || u.name || '路过的', no: u.no || '', online: Boolean(oc) };
    }),
  };
}

function sendTeam(c) {
  const t = teamOf(c);
  send(c, t ? { t: 'team', ...teamView(t) } : { t: 'team', id: '', owner: '', members: [] });
}

function pushTeam(t) {
  for (const uid of t.members) { const oc = findClient(uid); if (oc) sendTeam(oc); }
}

function leaveTeam(c, quiet = false) {
  const t = teamOf(c);
  c.team = '';
  if (!t) return;
  t.members = t.members.filter(uid => uid !== c.uid);
  if (!t.members.length) { teams.delete(t.id); return; }
  if (t.owner === c.uid) t.owner = t.members[0];
  pushTeam(t);
  if (quiet) return;
  for (const uid of t.members) {
    const oc = findClient(uid);
    if (oc) send(oc, { t: 'social', ok: true, msg: `${c.name} 离开了队伍` });
  }
}

function sendFriends(uid) {
  const c = [...clients.values()].find(item => item.uid === uid);
  if (!c) return;
  send(c, { t: 'friends', ...friendView(uid) });
}

function findClient(uid) {
  return [...clients.values()].find(c => c.uid === uid) || null;
}

function broadcastAll(obj) {
  const text = JSON.stringify(obj);
  for (const c of clients.values()) {
    if (c.socket.destroyed || !c.socket.writable) continue;
    try { c.socket.write(encode(text)); } catch { c.socket.destroy(); }
  }
}

function broadcastTeam(t, obj) {
  const text = JSON.stringify(obj);
  for (const uid of t.members) {
    const oc = findClient(uid);
    if (!oc || oc.socket.destroyed || !oc.socket.writable) continue;
    try { oc.socket.write(encode(text)); } catch { oc.socket.destroy(); }
  }
}

function broadcastNear(c, obj, range = NEAR_RANGE) {
  const text = JSON.stringify(obj);
  for (const p of clients.values()) {
    if (p.socket.destroyed || !p.socket.writable) continue;
    if (Math.hypot(p.x - c.x, p.z - c.z) > range) continue;
    try { p.socket.write(encode(text)); } catch { p.socket.destroy(); }
  }
}

function snapshot() {
  return [...clients.values()].map(profile);
}

// ---------- 升级握手 ----------
export function attachLive(server) {
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || req.headers.upgrade?.toLowerCase() !== 'websocket') { socket.destroy(); return; }
  const url = new URL(req.url, 'http://localhost');
  const instance = cleanId(url.searchParams.get('id'));
  let id = instance;

  // 身份：优先微信登录的 session；没登录时退回浏览器本地 token（老模式）
  const session = String(url.searchParams.get('session') || '').slice(0, 200);
  let user = session ? verifySession(session) : null;
  if (!user) {
    const token = String(url.searchParams.get('token') || '').slice(0, 80);
    user = userByToken(token) || createUser(token || `guest-${id}-${Math.random().toString(36).slice(2)}`);
  }

  const previous = findClient(user.uid);
  const known = recentSessions.get(user.uid);
  const stale = isLiveSessionReplaced(user.uid, instance) ||
    (url.searchParams.get('retry')==='1' && known?.id && known.id!==instance);
  if (!stale && !previous && clients.size >= MAX) {
    socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    return;
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  socket.setNoDelay(true);
  socket.setTimeout(0);

  if (stale) {
    replaced(socket);
    return;
  }
  if (known?.id && known.id!==instance) {
    displacedSessions.set(user.uid+'|'+known.id, Date.now()+SESSION_MEMORY);
  }
  if (previous) {
    drop(previous);
    replaced(previous.socket);
  }
  while(clients.has(id)) id=`g${nextId++}`;
  recentSessions.set(user.uid,{id:instance,until:Date.now()+SESSION_MEMORY});

  const c = {
    id, uid: user.uid,
    name: cleanName(url.searchParams.get('name') || user.name),
    color: cleanColor(url.searchParams.get('color') || 0x8fa6b8),
    model: cleanModel(url.searchParams.get('model') || user.model),
    user,
    socket, buf: Buffer.alloc(0),
    x: 0, z: 553, b: 0, s: 0, e: '',
    born: Date.now(), last: Date.now(), msgs: 0, window: Date.now(), sent: 0,
    chatAt: 0, dmAt: 0, dmCount: 0, dmWindow: Date.now(), boardAt: 0
  };
  c.user = { ...user, name: c.name, model: c.model };
  saveUser(c.user);
  clients.set(id, c);
  socket.on('data', chunk => {
    if (clients.get(id)!==c) return;
    c.buf = Buffer.concat([c.buf, chunk]);
    let frame;
    while ((frame = decode(c.buf))) {
      c.buf = c.buf.subarray(frame.size);
      if (frame.opcode === 8) { socket.end(); return; }
      if (frame.opcode === 9) { socket.write(encodeControl(10, frame.payload)); continue; }
      if (frame.opcode !== 1) continue;
      c.last = Date.now();
      // 每连接每秒最多 150 条，防止有人写脚本刷
      c.msgs++;
      if (Date.now() - c.window > 1000) { c.window = Date.now(); c.msgs = 0; }
      if (c.msgs > 150) continue;
      let msg;
      try { msg = JSON.parse(frame.payload.toString('utf8')); } catch { continue; }
      handle(c, msg);
    }
  });
  socket.on('close', () => { drop(c); });
  socket.on('error', () => { drop(c); });

  if (c.user) { c.user.lastSeen = Date.now(); saveUser(c.user); }
  send(c, {
    t: 'w', you: self(c), peers: snapshot().filter(p => p.id !== id), max: MAX,
    online: clients.size, chat: chatLog(), notices: noticeList().slice(-10), stats: stats()
  });
  send(c, { t: 'friends', ...friendView(c.uid) });
  sendTeam(c);
  for (const friend of rel(c.uid).list) sendFriends(friend);
  broadcast({ t: 'j', p: profile(c) }, id);
});

function drop(gone) {
  if (clients.get(gone.id)!==gone) return;
  clients.delete(gone.id);
  if (gone.user) { gone.user.lastSeen = Date.now(); saveUser(gone.user); }
  const known=recentSessions.get(gone.uid);
  if (known) known.until=Date.now()+SESSION_MEMORY;
  leaveTeam(gone, true);
  broadcast({ t: 'l', id:gone.id });
  if (gone.uid) for (const friend of rel(gone.uid).list) sendFriends(friend);
}

function handle(c, msg) {
  switch (msg.t) {
    case 'm': {
      c.x = clamp(msg.x, -3000, 3000);
      c.z = clamp(msg.z, -3000, 3000);
      c.b = clamp(msg.b, 0, 360);
      c.s = clamp(msg.s, 0, 30);
      // 载具：骑车/坐车/划船/游泳/钓鱼。只认白名单
      if (msg.v !== undefined) c.v = VEHICLES.has(String(msg.v)) ? String(msg.v) : '';
      if (msg.h !== undefined) c.h = Math.max(0, Math.min(3, Number(msg.h) || 0));
      if (msg.k !== undefined) c.k = Number(msg.k) ? 1 : 0;
      // 动作状态：y=身体朝向(度) w=游泳混合 f=在钓鱼 u=入水深度(米)
      // 前端靠这几个字段把对方的动作按同一套骨骼姿态还原，不用再逐项打补丁
      if (msg.y !== undefined) c.y = clamp(Number(msg.y) || 0, 0, 360);
      if (msg.w !== undefined) c.w = clamp(Number(msg.w) || 0, 0, 1);
      // f = 钓鱼阶段码：0 没钓 / 1 ready / 2 cast / 3 wait / 4 reel / 5 catch / 6 retrieve
      if (msg.f !== undefined) c.f = Math.max(0, Math.min(6, Math.round(Number(msg.f) || 0)));
      if (msg.u !== undefined) c.u = clamp(Number(msg.u) || 0, 0, 2);
      // c = 蹲下 0/1（按 C 切换）
      if (msg.c !== undefined) c.c = Number(msg.c) ? 1 : 0;
      break;
    }
    case 'e': {
      const e = String(msg.e || '');
      if (!EMOTES.has(e)) return;
      c.e = e;
      broadcast({ t: 'e', id: c.id, e, at: Date.now() }, c.id);
      // 动作两秒后自然消失，别人那边不用再收一条"结束"
      setTimeout(() => { if (c.e === e) c.e = ''; }, 2000);
      break;
    }
    case 's': {
      const text = String(msg.text || '');
      if (!PHRASES.has(text)) return;
      broadcast({ t: 's', id: c.id, text }, c.id);
      break;
    }
    case 'profile': {
      const user = c.user;
      const name = cleanName(msg.name || user.name);
      c.name = name;
      c.user = {
        ...user, name,
        model: cleanModel(msg.model || user.model),
        college: cleanCollege(msg.college ?? user.college),
        major: cleanMajor(msg.major ?? user.major),
        quote: cleanQuote(msg.quote ?? user.quote),
        title: cleanTitle(msg.title ?? user.title)
      };
      c.model = c.user.model;
      saveUser(c.user);
      send(c, { t: 'you', you: self(c) });
      broadcast({ t: 'pu', id: c.id, uid: c.uid, name: c.name, college: c.user.college,
        major: c.user.major, quote: c.user.quote, title: c.user.title, model: c.model }, c.id);
      sendFriends(c.uid);
      break;
    }
    case 'chat': {
      const now = Date.now();
      const who = c.name;
      const text = cleanText(msg.text, 80);
      if (!text) return;
      const mod = checkSensitiveText(text);
      if (!mod.ok) { send(c, { t: 'social', ok: false, msg: mod.reason }); return; }
      if (now - c.chatAt < CHAT_GAP) { send(c, { t: 'slow', what: 'chat' }); return; }
      c.chatAt = now;
      // 频道：世界 / 附近 / 队伍（私聊走 dm 消息，不进这里，也不落盘）
      const ch = msg.ch === 'near' ? 'near' : msg.ch === 'team' ? 'team' : 'world';
      const id = `c${now}_${Math.random().toString(36).slice(2, 6)}`;
      const entry = { id, ch, from: { uid: c.uid, no: c.user.no, name: who }, text, at: now };
      if (ch === 'world') {
        pushChat({ id, name: who, text, at: now });
        broadcastAll({ t: 'chat', ...entry });
      } else if (ch === 'team') {
        const t = teamOf(c);
        if (!t) { send(c, { t: 'social', ok: false, msg: '先组队才能用队伍频道' }); return; }
        broadcastTeam(t, { t: 'chat', ...entry });
      } else {
        broadcastNear(c, { t: 'chat', ...entry });
      }
      break;
    }
    case 'friend': {
      const op = String(msg.op || '');
      const myRel = rel(c.uid);
      let other = msg.uid ? getUser(String(msg.uid)) : null;
      if (!other && msg.no) other = userByNo(String(msg.no));
      if (op === 'ask') {
        if (!other) { send(c, { t: 'social', ok: false, msg: '没找到这个校园号' }); return; }
        if (other.uid === c.uid) { send(c, { t: 'social', ok: false, msg: '那是你自己' }); return; }
        const theirRel = rel(other.uid);
        if (theirRel.bl.includes(c.uid)) { send(c, { t: 'social', ok: false, msg: '对方不接受你的申请' }); return; }
        if (myRel.bl.includes(other.uid)) { send(c, { t: 'social', ok: false, msg: '你已屏蔽对方，先解除屏蔽' }); return; }
        if (myRel.list.includes(other.uid)) { send(c, { t: 'social', ok: false, msg: '已经是好友了' }); return; }
        if (myRel.out.includes(other.uid)) { send(c, { t: 'social', ok: false, msg: '申请已经发出去了' }); return; }
        if (myRel.in.includes(other.uid)) {
          // 对方也申请过：直接成为好友
          myRel.in = myRel.in.filter(id => id !== other.uid);
          theirRel.out = theirRel.out.filter(id => id !== c.uid);
          myRel.list.push(other.uid);
          theirRel.list.push(c.uid);
          saveStore();
          send(c, { t: 'social', ok: true, msg: `你和 ${other.name} 已经是好友了` });
          sendFriends(c.uid); sendFriends(other.uid);
          const oc = findClient(other.uid);
          if (oc) send(oc, { t: 'social', ok: true, msg: `${c.name} 通过了你的好友申请` });
          return;
        }
        if (myRel.list.length >= 100 || theirRel.list.length >= 100) { send(c, { t: 'social', ok: false, msg: '好友满了' }); return; }
        if (myRel.out.length >= 20) { send(c, { t: 'social', ok: false, msg: '发出去的申请太多了，等一等' }); return; }
        myRel.out.push(other.uid);
        theirRel.in.push(c.uid);
        saveStore();
        send(c, { t: 'social', ok: true, msg: '申请已发出' });
        sendFriends(c.uid); sendFriends(other.uid);
        const oc = findClient(other.uid);
        if (oc) send(oc, { t: 'social', ok: true, msg: `${c.name} 想加你为好友`, badge: 'friends' });
        return;
      }
      if (op === 'answer') {
        const target = other;
        if (!target || !myRel.in.includes(target.uid)) return;
        myRel.in = myRel.in.filter(id => id !== target.uid);
        const theirRel = rel(target.uid);
        theirRel.out = theirRel.out.filter(id => id !== c.uid);
        if (msg.accept) {
          myRel.list.push(target.uid);
          theirRel.list.push(c.uid);
        }
        saveStore();
        sendFriends(c.uid); sendFriends(target.uid);
        const oc = findClient(target.uid);
        if (oc) send(oc, { t: 'social', ok: true, msg: msg.accept ? `${c.name} 通过了你的好友申请` : `${c.name} 拒绝了你的好友申请` });
        return;
      }
      if (op === 'del') {
        const target = other;
        if (!target) return;
        myRel.list = myRel.list.filter(id => id !== target.uid);
        const theirRel = rel(target.uid);
        theirRel.list = theirRel.list.filter(id => id !== c.uid);
        saveStore();
        sendFriends(c.uid); sendFriends(target.uid);
        return;
      }
      if (op === 'block' || op === 'unblock') {
        const target = other;
        if (!target) return;
        if (op === 'block') {
          myRel.list = myRel.list.filter(id => id !== target.uid);
          myRel.in = myRel.in.filter(id => id !== target.uid);
          myRel.out = myRel.out.filter(id => id !== target.uid);
          if (!myRel.bl.includes(target.uid)) myRel.bl.push(target.uid);
          const theirRel = rel(target.uid);
          theirRel.list = theirRel.list.filter(id => id !== c.uid);
        } else {
          myRel.bl = myRel.bl.filter(id => id !== target.uid);
        }
        saveStore();
        sendFriends(c.uid); sendFriends(target.uid);
        return;
      }
      return;
    }
    case 'team': {
      const op = String(msg.op || '');
      if (op === 'get') { sendTeam(c); return; }
      if (op === 'leave') {
        if (!teamOf(c)) { send(c, { t: 'social', ok: false, msg: '你还没组队' }); return; }
        leaveTeam(c);
        sendTeam(c);            // 退队的人自己也得收到「队伍已空」，否则界面还停在队里
        send(c, { t: 'social', ok: true, msg: '已退出队伍' });
        return;
      }
      if (op !== 'invite') return;
      if (!c.uid) { send(c, { t: 'social', ok: false, msg: '登录后才能组队' }); return; }
      const other = msg.uid ? getUser(String(msg.uid)) : (msg.no ? userByNo(String(msg.no)) : null);
      if (!other) { send(c, { t: 'social', ok: false, msg: '没找到这位同学' }); return; }
      if (other.uid === c.uid) { send(c, { t: 'social', ok: false, msg: '那是你自己' }); return; }
      // 只能拉好友：和「好友列表点组队」一致，也挡住陌生人乱拉
      if (!rel(c.uid).list.includes(other.uid)) { send(c, { t: 'social', ok: false, msg: '只能邀请好友组队' }); return; }
      const oc = findClient(other.uid);
      if (!oc) { send(c, { t: 'social', ok: false, msg: `${other.name || '对方'} 现在不在线` }); return; }
      if (oc.team) { send(c, { t: 'social', ok: false, msg: `${oc.name} 已经在队伍里` }); return; }
      let t = teamOf(c);
      if (!t) {
        t = { id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, owner: c.uid, members: [c.uid] };
        teams.set(t.id, t);
        c.team = t.id;
      }
      if (t.members.length >= TEAM_MAX) { send(c, { t: 'social', ok: false, msg: `队伍最多 ${TEAM_MAX} 人` }); return; }
      t.members.push(oc.uid);
      oc.team = t.id;
      pushTeam(t);
      send(oc, { t: 'social', ok: true, msg: `${c.name} 把你拉进了队伍` });
      send(c, { t: 'social', ok: true, msg: `${oc.name} 已加入队伍` });
      return;
    }
    case 'dm': {
      const u = c.user;
      const to = msg.to ? getUser(String(msg.to)) : null;
      const text = cleanText(msg.text, 300);
      if (!to || !text) return;
      const mod = checkSensitiveText(text);
      if (!mod.ok) { send(c, { t: 'social', ok: false, msg: mod.reason }); return; }
      if (!rel(c.uid).list.includes(to.uid)) { send(c, { t: 'social', ok: false, msg: '私聊只对好友开放' }); return; }
      const now = Date.now();
      if (now - c.dmAt < DM_GAP) { send(c, { t: 'slow', what: 'dm' }); return; }
      c.dmAt = now;
      if (now - c.dmWindow > 60000) { c.dmWindow = now; c.dmCount = 0; }
      if (++c.dmCount > 20) { send(c, { t: 'social', ok: false, msg: '说得太快了，歇一会儿' }); return; }
      const id = `d${now}_${Math.random().toString(36).slice(2, 6)}`;
      const entry = { id, f: c.uid, t: to.uid, text, at: now };
      pushDm(c.uid, to.uid, entry);
      const from = { uid: c.uid, no: u.no, name: c.name };
      send(c, { t: 'dm', id, with: to.uid, from, text, at: now, self: true });
      const oc = findClient(to.uid);
      if (oc) send(oc, { t: 'dm', id, with: c.uid, from, text, at: now, self: false });
      break;
    }
    case 'dm_hist': {
      const to = msg.with ? getUser(String(msg.with)) : null;
      if (!to) return;
      send(c, { t: 'dm_hist', with: to.uid, list: dmList(c.uid, to.uid).slice(-50) });
      break;
    }
    case 'board': {
      if (msg.op === 'post') {
        const text = cleanText(msg.text, 100);
        if (!text) return;
        const mod = checkSensitiveText(text);
        if (!mod.ok) { send(c, { t: 'social', ok: false, msg: mod.reason }); return; }
        if (Date.now() - c.boardAt < BOARD_GAP) { send(c, { t: 'slow', what: 'board' }); return; }
        c.boardAt = Date.now();
        pushBoard({ id: `b${Date.now()}`, uid: c.uid, name: c.name, text, at: Date.now() });
        broadcastAll({ t: 'board', list: boardList().slice(-60) });
        return;
      }
      send(c, { t: 'board', list: boardList().slice(-60) });
      break;
    }
    case 'notice': {
      if (msg.op === 'get') send(c, { t: 'notice', list: noticeList().slice(-30) });
      break;
    }
    case 'ping': send(c, { t: 'pong', at: msg.at || 0 }); break;
  }
}

// ---------- 广播循环 ----------
let lastTeamPush = 0;
const ticker = setInterval(() => {
  const now = Date.now();
  const list = [...clients.values()];
  // 队友 / 好友位置：2 秒一次，不受 140 米半径限制（小地图要看到全图的他们）
  if (now - lastTeamPush >= TEAM_PUSH) {
    lastTeamPush = now;
    for (const c of list) {
      if (!c.uid) continue;
      const t = teamOf(c);
      const mates = new Set(t ? t.members : []);
      const friends = new Set(rel(c.uid).list);
      if (!mates.size && !friends.size) continue;
      const rows = [];
      for (const p of list) {
        if (p === c || !p.uid) continue;
        const mate = Boolean(c.team) && c.team === p.team && mates.has(p.uid);
        if (!mate && !friends.has(p.uid)) continue;
        rows.push([p.uid, round(p.x), round(p.z), mate ? 1 : 0, String(p.name || '').slice(0, 10)]);
        if (rows.length >= 30) break;
      }
      if (rows.length) send(c, { t: 'tp', l: rows });
    }
  }
  for (const c of list) {
    if (now - c.last > IDLE) { c.socket.destroy(); drop(c); continue; }
    // 附近的人，按距离取最近的 12 个；好友和队友放宽到 FRIEND_RANGE
    const near = [];
    const friendSet = c.uid ? new Set(rel(c.uid).list) : null;
    const mateSet = c.team ? new Set((teams.get(c.team) || {}).members || []) : null;
    for (const p of list) {
      if (p === c) continue;
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      if (d <= RANGE) { near.push([d, p]); continue; }
      if (d > FRIEND_RANGE || !p.uid) continue;
      if (friendSet?.has(p.uid) || mateSet?.has(p.uid)) near.push([d, p]);
    }
    near.sort((a, b) => a[0] - b[0]);
    const slice = near.slice(0, 12).map(([, p]) => [p.id, round(p.x), round(p.z), round(p.b), round(p.s), p.e, p.v || '', round(p.h || 0), p.k ? 1 : 0, round(p.y ?? p.b), Math.round((p.w || 0) * 100), Math.round(p.f || 0), Math.round((p.u || 0) * 100), p.c ? 1 : 0]);
    // 没人的时候一秒发一次心跳，有人就 8Hz
    if (slice.length || now - c.sent > 1000) {
      send(c, { t: 'p', l: slice });
      c.sent = now;
    }
  }
}, TICK);

// 20 秒没动静的发个 ping，看看还活着没
const keeper = setInterval(() => {
  const now = Date.now();
  for (const [key,until] of displacedSessions) if (until<=now) displacedSessions.delete(key);
  for (const [uid,entry] of recentSessions) {
    if (entry.until<=now && !findClient(uid)) recentSessions.delete(uid);
  }
  for (const c of clients.values()) {
    if (now - c.last > 20000) { try { c.socket.write(encodeControl(9)); } catch { c.socket.destroy(); } }
  }
}, 10000);

  const moderator = startModerationScheduler({
    getStore: loadStore,
    saveStore,
    onDeleted(summary) {
      if (summary.deletedChatIds.length) {
        broadcastAll({ t: 'chat_delete', ids: summary.deletedChatIds });
      }
      if (summary.deletedBoardIds.length) {
        broadcastAll({ t: 'board', list: boardList().slice(-60) });
      }
    },
  });

  return { clients, close() { clearInterval(ticker); clearInterval(keeper); moderator.stop(); } };
}

// 单独跑：node echo-server/live.mjs
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const own = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, online: clients.size, max: MAX }));
      return;
    }
    res.writeHead(426, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('这里只接受 WebSocket');
  });
  attachLive(own);
  own.listen(PORT, '127.0.0.1', () => {
    console.log(`[live] ws://127.0.0.1:${PORT}  上限 ${MAX} 人，同步半径 ${RANGE} 米`);
  });
}
