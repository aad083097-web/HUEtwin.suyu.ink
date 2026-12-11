#!/usr/bin/env node
// 自测系统的跑批入口：起一个真 Chrome（真 GPU），打开 ?selftest=1，把页面里的自测结果读回来。
//
//   node tools/selftest.mjs                        # 跑本地 8765
//   node tools/selftest.mjs --url https://twin.suyu.ink/model-v2/index-game.html
//   node tools/selftest.mjs --chrome /path/to/Chrome --timeout 240
//
// 不依赖 puppeteer：Node 22 自带 WebSocket，直接用 CDP 说话。
// 退出码 0 = 全过，1 = 有失败，2 = 起不来。
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const URL_ = option('url', 'http://127.0.0.1:8765/model-v2/index-game.html');
const TIMEOUT = Number(option('timeout', 240)) * 1000;
const CHROME = option('chrome', process.env.CHROME_PATH
  || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');

if (!existsSync(CHROME)) {
  console.error(`找不到 Chrome：${CHROME}\n用 --chrome 指定，或设置 CHROME_PATH。`);
  process.exit(2);
}

const profile = mkdtempSync(join(tmpdir(), 'twin-selftest-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--window-size=1280,800',
  '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });

let cleaned = false;
const cleanup = code => {
  if (cleaned) return;
  cleaned = true;
  try { chrome.kill('SIGKILL'); } catch {}
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(code);
};
process.on('SIGINT', () => cleanup(2));

// Chrome 把调试端口打到 stderr：DevTools listening on ws://127.0.0.1:PORT/devtools/browser/…
const endpoint = await new Promise((resolve, reject) => {
  let buffer = '';
  const timer = setTimeout(() => reject(new Error('Chrome 60 秒内没起来')), 60000);
  chrome.stderr.on('data', chunk => {
    buffer += chunk.toString();
    const match = buffer.match(/ws:\/\/127\.0\.0\.1:(\d+)\/devtools\/browser/);
    if (match) { clearTimeout(timer); resolve(`http://127.0.0.1:${match[1]}`); }
  });
  chrome.on('exit', code => { clearTimeout(timer); reject(new Error(`Chrome 退出了（${code}）`)); });
}).catch(error => { console.error(error.message); return cleanup(2); });

const targets = await (await fetch(`${endpoint}/json/list`)).json();
const page = targets.find(target => target.type === 'page');
if (!page) { console.error('Chrome 里没有可用的页面'); cleanup(2); }

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let nextId = 1;
const pending = new Map();
const pageErrors = [];
const consoleErrors = [];

socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(new Error(message.error.message)) : resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') {
    const detail = message.params.exceptionDetails;
    pageErrors.push(detail.exception?.description || detail.text);
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    const text = message.params.args.map(arg => arg.value ?? arg.description ?? '').join(' ');
    if (text && !text.startsWith('[自测]')) consoleErrors.push(text);
  }
});

const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});

const evaluate = async expression => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result?.value;
};

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

const target = new URL(URL_);
for (const [key, value] of [['echo', '1'], ['selftest', '1'], ['debug', '1']]) target.searchParams.set(key, value);
console.log(`[跑批] ${target.href}`);
await send('Page.navigate', { url: target.href });

const deadline = Date.now() + TIMEOUT;
let report = null;
while (Date.now() < deadline) {
  await new Promise(resolve => setTimeout(resolve, 1500));
  try {
    const raw = await evaluate('JSON.stringify(globalThis.__selftest || null)');
    if (raw && raw !== 'null') { report = JSON.parse(raw); break; }
    const stuck = await evaluate('document.querySelector(".fatal")?.textContent || ""');
    if (stuck) { console.error(`[跑批] 页面报错：${stuck.trim()}`); break; }
  } catch {
    // 页面还在加载（执行上下文被换掉），下一轮再问
  }
}

if (!report) {
  console.error(`[跑批] ${TIMEOUT / 1000} 秒内没拿到自测结果`);
  for (const error of [...pageErrors, ...consoleErrors].slice(0, 10)) console.error('  · ' + error);
  cleanup(1);
}

for (const check of report.checks) {
  console.log(`${check.ok ? '✓' : '✗'} ${check.name} · ${check.detail}`);
}
if (pageErrors.length) {
  console.log(`\n页面异常 ${pageErrors.length} 条：`);
  for (const error of pageErrors.slice(0, 10)) console.log('  · ' + error.split('\n')[0]);
}
if (consoleErrors.length) {
  console.log(`\n控制台报错 ${consoleErrors.length} 条：`);
  for (const error of consoleErrors.slice(0, 10)) console.log('  · ' + error);
}

const failed = report.checks.filter(check => !check.ok).length;
console.log(`\n[结果] ${report.checks.length - failed} 项通过，${failed} 项失败，${pageErrors.length} 条页面异常`);
cleanup(report.pass && pageErrors.length === 0 ? 0 : 1);
