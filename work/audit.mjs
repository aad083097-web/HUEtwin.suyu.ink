#!/usr/bin/env node
// 移动端横屏审计探针：真 Chrome（Metal），CDP 手机模拟，landscape.html 外壳 + iframe 游戏。
// 用法：node work/audit.mjs --file work/audit-xxx.js [--query "echo=1&debug=1"] [--profile /tmp/x] [--headless]
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const BASE = option('url', 'http://127.0.0.1:8765/model-v2/landscape.html');
const QUERY = option('query', 'echo=1&debug=1');
const TIMEOUT = Number(option('timeout', 240)) * 1000;
const SETTLE = Number(option('settle', 6000));
const HEADLESS = args.includes('--headless');
const WIDTH = Number(option('width', 892));
const HEIGHT = Number(option('height', 412));
const DPR = Number(option('dpr', 2.63));
const CHROME = option('chrome', process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
const REUSE = option('profile', '');
const code = readFileSync(option('file', ''), 'utf8');

if (!existsSync(CHROME)) { console.error(`找不到 Chrome：${CHROME}`); process.exit(2); }
const profile = REUSE || mkdtempSync(join(tmpdir(), 'twin-audit-'));
const flags = [
  '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--window-size=1200,800',
  '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required',
  '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--disable-background-timer-throttling', '--disable-features=CalculateNativeWinOcclusion',
  '--use-angle=metal', '--enable-gpu', 'about:blank',
];
if (HEADLESS) flags.unshift('--headless=new');
const chrome = spawn(CHROME, flags, { stdio: ['ignore', 'pipe', 'pipe'] });
let cleaned = false;
const cleanup = c => {
  if (cleaned) return; cleaned = true;
  try { chrome.kill('SIGKILL'); } catch {}
  if (!REUSE) try { rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(c);
};
process.on('SIGINT', () => cleanup(2));

const endpoint = await new Promise((resolve, reject) => {
  let buf = '';
  const timer = setTimeout(() => reject(new Error('Chrome 60 秒内没起来')), 60000);
  chrome.stderr.on('data', chunk => {
    buf += chunk.toString();
    const m = buf.match(/ws:\/\/127\.0\.0\.1:(\d+)\/devtools\/browser/);
    if (m) { clearTimeout(timer); resolve(`http://127.0.0.1:${m[1]}`); }
  });
  chrome.on('exit', c => { clearTimeout(timer); reject(new Error(`Chrome 退出（${c}）`)); });
}).catch(e => { console.error(e.message); cleanup(2); });

const targets = await (await fetch(`${endpoint}/json/list`)).json();
const page = targets.find(t => t.type === 'page');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { socket.addEventListener('open', res, { once: true }); socket.addEventListener('error', rej, { once: true }); });

let errTail = '';
chrome.stderr.on('data', chunk => { errTail = (errTail + chunk.toString()).slice(-2000); });
chrome.on('exit', (c, sig) => { if (!cleaned) { console.error(`[audit] Chrome 进程退出 code=${c} sig=${sig}\n${errTail}`); cleanup(2); } });
socket.addEventListener('close', () => { if (!cleaned) { console.error('[audit] CDP 连接关闭\n' + errTail); cleanup(2); } });
let nextId = 1;
const pending = new Map();
const errors = [];
socket.addEventListener('message', event => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    errors.push('EXC ' + (d.exception?.description || d.text).split('\n').slice(0, 3).join(' | '));
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    errors.push('ERR ' + msg.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++; pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});
const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('超时 ' + label)), ms))]);
const evaluate = async (expression, ms = 45000) => {
  const r = await withTimeout(send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }), ms, 'evaluate');
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
  return r.result?.value;
};

await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: DPR, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36', platform: 'Linux armv8l' });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  globalThis.__longTasks = [];
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) globalThis.__longTasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ entryTypes: ['longtask'] }); } catch {}
` });

const url = new URL(BASE);
for (const [k, v] of new URLSearchParams(QUERY)) url.searchParams.set(k, v);
console.log('[audit] ' + url.href);
const bootAt = Date.now();
await send('Page.navigate', { url: url.href });

const deadline = Date.now() + TIMEOUT;
let ready = false;
while (Date.now() < deadline) {
  await new Promise(r => setTimeout(r, 1000));
  try {
    const state = await evaluate(`(() => {
      const f = document.getElementById('game');
      if (!f || !f.contentWindow) return '';
      const W = f.contentWindow;
      if (W.__twin) return 'ready';
      const d = W.document;
      const fatal = d && d.querySelector('.fatal');
      if (fatal) return 'fatal:' + fatal.textContent.trim().slice(0, 120);
      return '';
    })()`);
    if (state === 'ready') { ready = true; console.log('[audit] 就绪 ' + ((Date.now() - bootAt) / 1000).toFixed(1) + 's'); break; }
    if (state.startsWith('fatal:')) { console.error('[audit] ' + state); break; }
    if ((Date.now() - bootAt) % 10000 < 1200) console.log('[audit] 等待中 ' + (Date.now() - bootAt) + 'ms');
  } catch { /* navigation */ }
}
if (!ready) {
  try {
    const diag = await evaluate(`JSON.stringify((() => { const f=document.getElementById('game'); let W=null; try{W=f?.contentWindow}catch(e){}; return { top: location.href, iframeSrc: f?.src, loading: document.getElementById('screen-loading')?.hidden, msg: document.getElementById('screen-message')?.textContent, W: !!W, twin: !!W?.__twin, Wdoc: W?.document?.readyState, Wurl: W?.location?.href, fatal: W?.document?.querySelector('.fatal')?.textContent||'', bodyText: W?.document?.body?.innerText?.slice(0,200)||'' }; })())`);
    console.log('[audit] 诊断 ' + diag);
  } catch (e) { console.log('[audit] 诊断失败 ' + e.message); }
}
if (ready) await new Promise(r => setTimeout(r, SETTLE));
if (ready) {
  try {
    const out = await evaluate(`(async () => {
      const f = document.getElementById('game'), W = f.contentWindow, T = W.__twin;
      const get = () => {
        const gl = T.renderer.getContext();
        const size = T.renderer.getDrawingBufferSize(new (T.camera.position.constructor)());
        return {
          dpr: W.devicePixelRatio, inner: [W.innerWidth, W.innerHeight], outer: [W.outerWidth, W.outerHeight],
          buffer: [Math.round(size.x), Math.round(size.y)], cssDark: W.document.documentElement.className,
          mode: T.performance.mode, resolution: +T.performance.resolution.toFixed(3),
          renderPixelRatio: +T.renderer.getPixelRatio().toFixed(3),
        };
      };
      const base = get();
      const env = (() => { try { const gl = T.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; } catch { return 'x'; } })();
      return { base, env };
    })()`);
    console.log('[audit] 执行脚本…');
    const body = await evaluate(`(async () => { const f = document.getElementById('game'), W = f.contentWindow, T = W.__twin; ${code} })()`, Number(option('evaltimeout', 180)) * 1000);
    console.log(typeof body === 'string' ? body : JSON.stringify(body, null, 1));
  } catch (e) { console.error('[audit] 执行失败：' + e.message); }
}
if (errors.length) { console.log(`\n[页面异常/报错 ${errors.length} 条]`); for (const e of errors.slice(0, 20)) console.log('  · ' + e); }
cleanup(ready ? 0 : 1);
