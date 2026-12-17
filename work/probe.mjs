#!/usr/bin/env node
// 临时探针：起真 Chrome（默认带窗口 = 真 GPU），打开本地游戏，跑一段 JS 并把结果打回来。
//   node work/probe.mjs --expr "1+1"
//   node work/probe.mjs --file work/probe-lamps.js --query "echo=1&debug=1"
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const BASE = option('url', 'http://127.0.0.1:8765/model-v2/index-game.html');
const QUERY = option('query', 'echo=1&debug=1');
const TIMEOUT = Number(option('timeout', 180)) * 1000;
const SETTLE = Number(option('settle', 9000));
const HEADFUL = !args.includes('--headless');
const UA = option('ua', '');
const CHROME = option('chrome', process.env.CHROME_PATH
  || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
const code = option('file', null) ? readFileSync(option('file', ''), 'utf8') : option('expr', '1');

if (!existsSync(CHROME)) { console.error(`找不到 Chrome：${CHROME}`); process.exit(2); }

const REUSE = option('profile', '');
// 复用同一个 user-data-dir：第二次起模型走磁盘缓存，冷启动那 60 秒不用再付一次
const profile = REUSE || mkdtempSync(join(tmpdir(), 'twin-probe-'));
const flags = [
  '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--window-size=1440,900',
  '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required',
  // 窗口被遮挡时 macOS 会给 Chrome 上 App Nap，主线程直接停摆 —— 探针必须关掉这些后台抑制
  '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--disable-background-timer-throttling', '--disable-features=CalculateNativeWinOcclusion',
  '--use-angle=metal', '--enable-gpu',
  'about:blank',
];
if (!HEADFUL) flags.unshift('--headless=new');
const chrome = spawn(CHROME, flags, { stdio: ['ignore', 'pipe', 'pipe'] });

let cleaned = false;
const cleanup = c => {
  if (cleaned) return;
  cleaned = true;
  try { chrome.kill('SIGKILL'); } catch {}
  if (!REUSE) try { rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(c);
};

const endpoint = await new Promise((resolve, reject) => {
  let buffer = '';
  const timer = setTimeout(() => reject(new Error('Chrome 没起来')), 60000);
  chrome.stderr.on('data', chunk => {
    buffer += chunk.toString();
    const match = buffer.match(/ws:\/\/127\.0\.0\.1:(\d+)\/devtools\/browser/);
    if (match) { clearTimeout(timer); resolve(`http://127.0.0.1:${match[1]}`); }
  });
  chrome.on('exit', c => { clearTimeout(timer); reject(new Error(`Chrome 退出（${c}）`)); });
}).catch(error => { console.error(error.message); cleanup(2); });

const targets = await (await fetch(`${endpoint}/json/list`)).json();
const page = targets.find(t => t.type === 'page');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  socket.addEventListener('open', res, { once: true });
  socket.addEventListener('error', rej, { once: true });
});

let nextId = 1;
const pending = new Map();
const errors = [];
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(new Error(message.error.message)) : resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') {
    const d = message.params.exceptionDetails;
    errors.push('EXC ' + (d.exception?.description || d.text).split('\n').slice(0, 2).join(' | '));
  }
  if (message.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(message.params.type)) {
    errors.push(message.params.type.toUpperCase() + ' ' + message.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async expression => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + ' ' + (result.exceptionDetails.exception?.description || ''));
  return result.result?.value;
};

await send('Runtime.enable');
await send('Page.enable');
// 关缓存：改过的模块 URL 带 ?v= 常量，开着磁盘缓存会一直跑旧代码
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
const MOBILE = args.includes('--mobile');
await send('Emulation.setDeviceMetricsOverride', MOBILE
  ? { width: 412, height: 892, deviceScaleFactor: 2.6, mobile: true }
  : { width: 1440, height: 749, deviceScaleFactor: Number(option('dpr', '1')), mobile: false });
if (MOBILE) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
if (UA) await send('Emulation.setUserAgentOverride', { userAgent: UA, platform: MOBILE ? 'Linux armv8l' : 'MacIntel' });

const url = new URL(BASE);
for (const [k, v] of new URLSearchParams(QUERY)) url.searchParams.set(k, v);
// 注入长任务观察器：手机上「卡死被系统杀掉」基本都能从长任务上看到
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  globalThis.__longTasks = [];
  try {
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) globalThis.__longTasks.push([Math.round(entry.startTime), Math.round(entry.duration)]);
    }).observe({ entryTypes: ['longtask'] });
  } catch {}
` });
console.log('[探针] ' + url.href);
const bootAt = Date.now();
await send('Page.navigate', { url: url.href });

// 等页面里出现 __twin（游戏装配完成）
const deadline = Date.now() + TIMEOUT;
let ready = false;
while (Date.now() < deadline) {
  await new Promise(r => setTimeout(r, 1000));
  try {
    if (await evaluate('Boolean(globalThis.__twin)')) { ready = true; console.log('[探针] 启动耗时 ' + ((Date.now() - bootAt) / 1000).toFixed(1) + 's'); break; }
    const fatal = await evaluate('document.querySelector(".fatal")?.textContent||""');
    if (fatal) { console.error('[探针] 页面报错：' + fatal.trim()); break; }
  } catch { /* 上下文切换中 */ }
}
console.log('[探针] __twin ' + (ready ? '就绪' : '未就绪'));
if (ready) await new Promise(r => setTimeout(r, SETTLE));

try {
  const out = await evaluate(`(async()=>{${code}})()`);
  console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 1));
} catch (error) {
  console.error('[探针] 执行失败：' + error.message);
}

const SHOT = option('shot', '');
if (SHOT) {
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(SHOT, Buffer.from(shot.data, 'base64'));
  console.log('[探针] 截图 → ' + SHOT);
}

if (errors.length) {
  console.log(`\n[页面异常/报错 ${errors.length} 条]`);
  for (const e of errors.slice(0, 25)) console.log('  · ' + e);
}
cleanup(0);
