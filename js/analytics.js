// 轻量埋点：只记五个关键节点，不带任何身份信息，失败也不影响页面。
// 服务端只接受白名单事件名，见 echo-server.mjs 的 event 分支。
import { localStore } from './preview-storage.js';
const ENDPOINT = new URL('./echo-api/event', location.href);
const sent = new Set();

export function track(kind, meta = '') {
  if (sent.has(kind)) return;
  sent.add(kind);
  try {
    const body = JSON.stringify({ kind, meta: String(meta).slice(0, 120) });
    if (navigator.sendBeacon) {
      navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }));
      return;
    }
    fetch(ENDPOINT, { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true, cache: 'no-store' }).catch(() => {});
  } catch { /* 埋点不是主流程 */ }
}

// 回访判断：只在本机留一个日期，不上传
export function trackVisit() {
  const today = new Date().toISOString().slice(0, 10);
  let last = '';
  try { last = localStore.getItem('campus-echo-day') || ''; } catch { /* 无痕模式 */ }
  if (last && last !== today) track('return_visit', last);
  try { localStore.setItem('campus-echo-day', today); } catch { /* 无痕模式 */ }
}
