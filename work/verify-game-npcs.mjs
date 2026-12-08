// 游戏端验证：管理端投放的单车/电车/NPC 在校园里真的出现、真的在走
import { chromium } from '/Users/suyu/.npm-global/lib/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

const PORT = 8769;
const DB = `/tmp/echo-game-${process.pid}.sqlite`;
for (const suffix of ['', '-shm', '-wal']) rmSync(DB + suffix, { force: true });
const server = spawn('node', ['serve.mjs', String(PORT)], {
  cwd: '/Users/suyu/Desktop/网站源码/01-网站/twin.suyu.ink',
  env: { ...process.env, ECHO_STORY_TOKEN: '2ba5e80a7890046424', ECHO_DB: DB },
  stdio: 'ignore',
});
const stop = () => { try { server.kill(); } catch {} };
process.on('exit', stop);
for (let i = 0; i < 60; i++) {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/model-v2/index.html`, { signal: AbortSignal.timeout(1000) });
    if (response.ok) break;
  } catch { /* 等它起来 */ }
  await new Promise(resolve => setTimeout(resolve, 200));
}

const uuid = () => crypto.randomUUID();
const placements = [
  { id: `placement-${uuid()}`, kind: 'bicycle', x: 30, z: 500, bearing: 90, name: '单车 1' },
  { id: `placement-${uuid()}`, kind: 'bicycle', x: 30, z: 500.75, bearing: 90, name: '单车 2' },
  { id: `placement-${uuid()}`, kind: 'scooter', x: 32, z: 500, bearing: 90, name: '电车 1' },
  {
    id: `placement-${uuid()}`, kind: 'npc', x: 24, z: 480, bearing: 180, name: '巡逻的保安',
    speed: 1.6, loop: 'loop',
    path: [{ x: 40, z: 480 }, { x: 40, z: 460 }, { x: 24, z: 460 }],
  },
];
const response = await fetch(`http://127.0.0.1:${PORT}/model-v2/echo-api/content/admin`, {
  method: 'PUT',
  headers: { 'x-admin-token': '2ba5e80a7890046424', 'content-type': 'application/json' },
  body: JSON.stringify({ revision: 0, placements, animals: [], story: [], types: [] }),
});
const seeded = await response.json();
console.log('[seed]', response.status, seeded?.placements?.length, seeded?.error ?? '');

const fails = [];
const check = (condition, message) => {
  console.log(condition ? '[game] PASS' : '[game] FAIL', message);
  if (!condition) fails.push(message);
};

const browser = await chromium.launch({
  executablePath: '/Users/suyu/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell',
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', error => errors.push(String(error).slice(0, 300)));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text().slice(0, 300)); });
page.on('response', res => { if (res.status() === 404) console.log('[404]', res.url()); });

await page.goto(`http://127.0.0.1:${PORT}/model-v2/index.html?echo=1&debug=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.twin?.echo?.actors?.placedNpcs, null, { timeout: 240000 });
await page.waitForTimeout(4000);

const first = await page.evaluate(() => ({
  npcs: window.twin.echo.actors.placedNpcs.debug(),
  scooters: (() => {
    let found = 0;
    window.twin.scene.traverse(node => { if (node.name === '校园电单车') found = node.children.length; });
    return found;
  })(),
  walkActive: window.twin.walk.active,
  pose: window.twin.walk.pose?.(),
  started: Boolean(document.querySelector('#landing') === null),
  vehiclesLayer: (() => {
    let names = [];
    window.twin.scene.traverse(node => { if (node.name === '校园电单车') names = node.children.map(child => child.name); });
    return names;
  })(),
}));
console.log('[game] 初始', JSON.stringify(first));
check(first.npcs.length === 1, `投放的 NPC 已进场景（${first.npcs.length} 个）`);
check(first.npcs[0]?.points === 4, `路线点带进游戏（${first.npcs[0]?.points} 个点）`);
check(first.vehiclesLayer.filter(name => /单车|电车/.test(name)).length >= 3, `车模进场景（${first.vehiclesLayer.filter(name => /单车|电车/.test(name)).length} 台）`);

await page.waitForTimeout(2500);
const second = await page.evaluate(() => window.twin.echo.actors.placedNpcs.debug());
const before = first.npcs[0];
const after = second[0];
const moved = Math.hypot(after.pos[0] - before.pos[0], after.pos[1] - before.pos[1]);
console.log('[game] 移动', JSON.stringify({ before: before.pos, after: after.pos, moved }));
check(moved > 0.5, `NPC 沿路线走了 ${moved.toFixed(2)} 米`);

console.log('[game] errors', errors.slice(0, 5));
if (errors.length) fails.push('游戏端控制台报错: ' + errors[0]);

await browser.close();
stop();
for (const suffix of ['', '-shm', '-wal']) rmSync(DB + suffix, { force: true });
console.log(fails.length ? `FAILED ${fails.length}` : 'GAME ALL PASS');
process.exit(fails.length ? 1 : 0);
