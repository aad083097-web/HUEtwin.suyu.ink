#!/usr/bin/env node
// 常驻 Chrome(9333) 的操控助手：
//   node work/cdp.mjs --nav "http://127.0.0.1:8765/model-v2/landscape.html?echo=1&debug=1&quality=high" --wait-ready
//   node work/cdp.mjs --file work/audit-basic.js
//   node work/cdp.mjs --expr "1+1"
import { readFileSync } from 'node:fs';
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const PORT = opt('port', '9333');

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find(t => t.type === 'page');
if (!page) { console.error('没有页面目标'); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let id = 1; const pending = new Map(); const logs = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; logs.push('EXC ' + (d.exception?.description || d.text).split('\n').slice(0, 3).join(' | ')); }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('ERR ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  if (m.method === 'Runtime.consoleAPICalled' && ['info','log'].includes(m.params.type)) logs.push('INFO ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 200));
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const i = id++; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })); });
const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('超时 ' + label)), ms))]);
const evaluate = async (expression, ms = Number(opt('evaltimeout', '120')) * 1000) => {
  const r = await withTimeout(send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }), ms, 'evaluate');
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
  return r.result?.value;
};

await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Network.clearBrowserCache');
const W = Number(opt('width', 892)), H = Number(opt('height', 412)), DPR = Number(opt('dpr', 2.63));
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36', platform: 'Linux armv8l' });

const nav = opt('nav', '');
if (nav) {
  console.log('[cdp] nav ' + nav);
  await send('Page.navigate', { url: nav });
}
if (args.includes('--wait-ready')) {
  const t0 = Date.now();
  while (Date.now() - t0 < Number(opt('readytimeout', '180')) * 1000) {
    await new Promise(r => setTimeout(r, 1500));
    try {
      const s = await evaluate(`(() => { const f = document.getElementById('game'); const W = f && f.contentWindow; if (W && W.__twin) return 'ready'; return ''; })()`, 8000);
      if (s === 'ready') { console.log('[cdp] ready ' + ((Date.now() - t0) / 1000).toFixed(1) + 's'); break; }
    } catch { /* 加载中 */ }
  }
}
const wait = Number(opt('wait', '0'));
if (wait) await new Promise(r => setTimeout(r, wait * 1000));

const file = opt('file', ''), expr = opt('expr', '');
if (file || expr) {
  const code = file ? readFileSync(file, 'utf8') : expr;
  const wrapped = file
    ? `(async () => { const f = document.getElementById('game'), W = f && f.contentWindow, T = W && W.__twin; ${code} })()`
    : code;
  try {
    const out = await evaluate(wrapped);
    console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 1));
  } catch (e) { console.error('[cdp] ' + e.message); process.exitCode = 1; }
}
if (logs.length) { console.log('[cdp logs]'); for (const l of logs.slice(-25)) console.log('  ' + l); }
ws.close();
