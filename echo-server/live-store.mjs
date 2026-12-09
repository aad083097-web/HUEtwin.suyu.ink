// 校园回声 · 在线模式的"身份与社交"存储
// 一个 JSON 文件，防抖 + 原子写；不存明文 token，只存 sha256。
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { pickRandomNickname } from '../js/echo/random-names.mjs';

const FILE = process.env.LIVE_STORE || './state/live.json';
const MAX_BOARD = 200;
const MAX_DM = 200;
const MAX_CHAT = 100;
export const CHAT_TTL_MS = 24 * 3600 * 1000; // 世界频道仅保留 24 小时内消息

const blank = () => ({ seq: 10000, users: {}, friends: {}, dms: {}, board: [], notices: [], chat: [], updated: Date.now() });
let db = null;
let timer = null;

export function loadStore() {
  if (db) return db;
  try {
    const raw = JSON.parse(readFileSync(FILE, 'utf8'));
    db = { ...blank(), ...raw };
  } catch {
    db = blank();
  }
  if (!db.notices.length) {
    db.notices.push({
      id: 'n1',
      title: '欢迎来到校园回声',
      text: '在线模式已经打开。\n按 F 看好友，按 B 去留言板，按 N 看公告。\n世界里说的话所有人可见，附近频道只有身边的人能听到。',
      at: Date.now(),
      by: '系统'
    });
  }
  return db;
}

export function saveStore() {
  if (!db) return;
  clearTimeout(timer);
  timer = setTimeout(flush, 400);
}

export function flush() {
  if (!db) return;
  try {
    mkdirSync(dirname(FILE), { recursive: true, mode: 0o700 });
    const tmp = `${FILE}.tmp`;
    writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
    renameSync(tmp, FILE);
  } catch (error) {
    console.warn('[live-store] 写入失败', error.message);
  }
}

process.on('exit', flush);

const sha = value => createHash('sha256').update(String(value)).digest('hex');

export function userByToken(token) {
  loadStore();
  if (!token) return null;
  const hash = sha(token);
  return Object.values(db.users).find(user => user.token === hash) || null;
}

export function createUser(token) {
  loadStore();
  const hash = sha(token);
  const found = Object.values(db.users).find(user => user.token === hash);
  if (found) return found;
  db.seq += 1;
  const uid = `u${db.seq}`;
  const usedNames = new Set(Object.values(db.users).map(u => u?.name).filter(Boolean));
  const user = {
    uid,
    no: String(db.seq),
    token: hash,
    name: pickRandomNickname(usedNames),
    model: 'man-casual',
    college: '水利水电学院',
    major: '智慧水利',
    quote: '今天也要加油',
    title: '新生',
    at: Date.now()
  };
  db.users[uid] = user;
  db.friends[uid] = { list: [], in: [], out: [], bl: [] };
  saveStore();
  return user;
}

export function userByOpenid(openid) {
  loadStore();
  const key = String(openid || '').trim();
  if (!key) return null;
  return Object.values(db.users).find(user => user.openid === key) || null;
}

export function createWxUser(openid) {
  loadStore();
  const key = String(openid || '').trim();
  if (!key) return null;
  const found = Object.values(db.users).find(user => user.openid === key);
  if (found) return found;
  db.seq += 1;
  const uid = `u${db.seq}`;
  const user = {
    uid, no: String(db.seq), openid: key, token: '',
    name: '微信用户', model: 'man-casual',
    college: '', major: '', quote: '',
    title: '', profileDone: false, at: Date.now()
  };
  db.users[uid] = user;
  db.friends[uid] = { list: [], in: [], out: [], bl: [] };
  saveStore();
  return user;
}

export function userByNo(no) {
  loadStore();
  const key = String(no || '').trim();
  if (!key) return null;
  return Object.values(db.users).find(user => user.no === key) || null;
}

export function getUser(uid) {
  loadStore();
  return db.users[uid] || null;
}

export function rel(uid) {
  loadStore();
  if (!db.friends[uid]) db.friends[uid] = { list: [], in: [], out: [], bl: [] };
  return db.friends[uid];
}

export function saveUser(user) {
  loadStore();
  db.users[user.uid] = user;
  saveStore();
}

export function chatLog() {
  loadStore();
  const cutoff = Date.now() - CHAT_TTL_MS;
  const fresh = db.chat.filter(item => (item?.at || 0) >= cutoff);
  if (fresh.length !== db.chat.length) {
    db.chat = fresh;
    saveStore();
  }
  return db.chat;
}

export function pushChat(entry) {
  loadStore();
  const cutoff = Date.now() - CHAT_TTL_MS;
  db.chat = db.chat.filter(item => (item?.at || 0) >= cutoff);
  if (!entry.id) entry.id = `c${entry.at || Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  db.chat.push(entry);
  if (db.chat.length > MAX_CHAT) db.chat.splice(0, db.chat.length - MAX_CHAT);
  saveStore();
}

export function boardList() {
  loadStore();
  return db.board;
}

export function pushBoard(entry) {
  loadStore();
  db.board.push(entry);
  if (db.board.length > MAX_BOARD) db.board.splice(0, db.board.length - MAX_BOARD);
  saveStore();
}

export function noticeList() {
  loadStore();
  return db.notices;
}

export function pushNotice(notice) {
  loadStore();
  db.notices.push(notice);
  if (db.notices.length > 30) db.notices.splice(0, db.notices.length - 30);
  saveStore();
}

export const dmKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function dmList(a, b) {
  loadStore();
  return db.dms[dmKey(a, b)] || [];
}

export function pushDm(a, b, entry) {
  loadStore();
  const key = dmKey(a, b);
  if (!db.dms[key]) db.dms[key] = [];
  db.dms[key].push(entry);
  if (db.dms[key].length > MAX_DM) db.dms[key].splice(0, db.dms[key].length - MAX_DM);
  saveStore();
}

export function stats() {
  loadStore();
  return { users: Object.keys(db.users).length, board: db.board.length, notices: db.notices.length };
}
