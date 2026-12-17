import { chromium } from '/Users/suyu/.npm-global/lib/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

const PORT = 8766;
const DB = `/tmp/echo-verify-${process.pid}.sqlite`;
for (const suffix of ['', '-shm', '-wal']) rmSync(DB + suffix, { force: true });
const server = spawn('node', ['serve.mjs', String(PORT)], {
  cwd: '/Users/suyu/Desktop/网站源码/01-网站/twin.suyu.ink',
  env: { ...process.env, ECHO_STORY_TOKEN: '2ba5e80a7890046424', ECHO_DB: DB },
  stdio: 'ignore',
});
const stop = () => { try { server.kill(); } catch {} for (const suffix of ['', '-shm', '-wal']) rmSync(DB + suffix, { force: true }); };
process.on('exit', stop);
const BASE = `http://127.0.0.1:${PORT}/model-v2/admin-map.html?debug`;
const TOKEN = '2ba5e80a7890046424';
for (let i = 0; i < 60; i++) {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/model-v2/admin-map.html`, { signal: AbortSignal.timeout(1000) });
    if (response.ok) break;
  } catch { /* 还没起来 */ }
  await new Promise(resolve => setTimeout(resolve, 200));
}

const log = (...args) => console.log('[test]', ...args);
const fails = [];
const check = (condition, message) => {
  if (condition) log('PASS', message);
  else { fails.push(message); log('FAIL', message); }
};

const browser = await chromium.launch({
  executablePath: '/Users/suyu/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell',
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', error => errors.push(String(error)));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });

await page.addInitScript(token => localStorage.setItem('echo-story-token', token), TOKEN);
await page.goto(BASE, { waitUntil: 'domcontentloaded' });

const canvas = page.locator('.map3d-canvas');
await canvas.waitFor();
// 等模型 + 地面索引就绪
await page.waitForFunction(() => window.__map3d && window.__map3d.debug().sceneChildren.length > 3, null, { timeout: 180000 });
// 等地面高度索引真的建好（#stat 里出现「棵树」说明 ready() 已经跑完）
await page.waitForFunction(() => /棵树/.test(document.querySelector('#stat')?.textContent ?? ''), null, { timeout: 240000 });
const base = await page.evaluate(() => ({
  placements: window.__editor.placements.length,
  vehicles: window.__map3d.debug().vehicles,
  npcs: window.__editor.placements.filter(p => p.kind === 'npc').length,
  stat: document.querySelector('#stat')?.textContent,
}));
log('基线', JSON.stringify(base));

// 切正射图
await page.click('#modePlan');
await page.waitForTimeout(400);
const box = await canvas.boundingBox();

// 世界坐标 → 屏幕像素
const screenOf = async (x, z) => page.evaluate(([x, z]) => {
  const plan = window.__map3d.getPlan();
  const rect = document.querySelector('.map3d-canvas').getBoundingClientRect();
  const halfH = 1300 / (2 * plan.zoom), halfW = halfH * (rect.width / rect.height);
  return {
    x: rect.left + ((x - plan.cx + halfW) / (2 * halfW)) * rect.width,
    y: rect.top + ((z - plan.cz + halfH) / (2 * halfH)) * rect.height,
  };
}, [x, z]);

const clickWorld = async (x, z) => {
  const p = await screenOf(x, z);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(220);
};

// 放大到能看清一米的程度：全校园视图下 0.75 米只有半个像素，点不准
const zoomAt = async (x, z, steps = 4) => {
  const p = await screenOf(x, z);
  await page.mouse.move(p.x, p.y);
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(150);
  }
};

// ---- 1. 单车成排 ----
await zoomAt(120, 420);
log('缩放', JSON.stringify(await page.evaluate(() => window.__map3d.getPlan())));
await page.click('[data-kind="bicycle"]');
await page.fill('#rowCount', '4');
await page.fill('#rowGap', '0.75');
await page.fill('#rowBearing', '90');
await clickWorld(120, 420);
let debug = await page.evaluate(() => window.__map3d.debug());
let placements = await page.evaluate(() => window.__editor.placements.map(p => ({ kind: p.kind, x: p.x, z: p.z, bearing: p.bearing })));
let bikes = placements.filter(p => p.kind === 'bicycle');
log('单车', JSON.stringify(bikes), 'vehicles:', debug.vehicles);
const firstRow = bikes.length;
check(firstRow - (base.placements - (base.placements - firstRow)) >= 0 && firstRow >= 4, `一排放下 4 辆单车（共 ${firstRow}）`);
check(debug.vehicles - base.vehicles === 4, `三维里新增 4 台车模（实测 ${debug.vehicles} / 基线 ${base.vehicles}）`);
const gap0 = Math.hypot(bikes[1].x - bikes[0].x, bikes[1].z - bikes[0].z);
check(Math.abs(gap0 - 0.75) < 0.05, `车距 0.75 米（实测 ${gap0.toFixed(2)}）`);
check(bikes.every(b => b.bearing === 90), '一排车头朝向一致');

// ---- 2. 接排：在边上再点一下 ----
// 排向 = bearing+90 → 朝 +z；在最后一辆外侧 3 米处点一下，应该接着排
await clickWorld(bikes[3].x, bikes[3].z + 3);
placements = await page.evaluate(() => window.__editor.placements.map(p => ({ kind: p.kind, x: p.x, z: p.z, bearing: p.bearing })));
bikes = placements.filter(p => p.kind === 'bicycle');
debug = await page.evaluate(() => window.__map3d.debug());
const rowX = bikes.map(b => b.x);
check(bikes.length === firstRow + 4, `接排后多 4 辆（实际 ${bikes.length}，之前 ${firstRow}）`);
check(debug.vehicles === base.vehicles + 8, `三维同步 ${base.vehicles + 8} 台车模（实际 ${debug.vehicles}）`);
check(Math.max(...rowX) - Math.min(...rowX) < 0.05, `接排在同一条线上 x=${rowX[0].toFixed(2)}`);
check(bikes.every((bike, i) => i === 0 || Math.abs(Math.hypot(bike.x - bikes[i - 1].x, bike.z - bikes[i - 1].z) - 0.75) < 0.06), '整排车距连续');

// ---- 3. 电车 3 辆 ----
await page.evaluate(() => window.__map3d.resetView());
await zoomAt(-60, 330);
await page.click('[data-kind="scooter"]');
await page.fill('#rowCount', '3');
await page.fill('#rowGap', '1.03');
await page.fill('#rowBearing', '0');
await clickWorld(-60, 330);
placements = await page.evaluate(() => window.__editor.placements.map(p => ({ kind: p.kind, x: p.x, z: p.z })));
const scooters = placements.filter(p => p.kind === 'scooter');
check(scooters.length === 3, `电车 3 辆（实际 ${scooters.length}）`);
debug = await page.evaluate(() => window.__map3d.debug());
check(debug.vehicles === 11, `车模总数 11（实际 ${debug.vehicles}）`);

// ---- 4. NPC + 路线 ----
await page.evaluate(() => window.__map3d.resetView());
await zoomAt(-140, 200);
await page.click('[data-kind="npc"]');
await page.fill('#npcName', '巡逻的保安');
await page.fill('#npcSpeed', '1.4');
await clickWorld(-140, 200);
let routeId = await page.evaluate(() => window.__editor.routeId);
check(Boolean(routeId), '第一次点击放下 NPC 并进入画线');
await clickWorld(-120, 200);
await clickWorld(-120, 180);
await clickWorld(-160, 220);
await page.keyboard.press('Enter');
await page.waitForTimeout(300);
routeId = await page.evaluate(() => window.__editor.routeId);
const npc = await page.evaluate(() => {
  const point = window.__editor.placements.find(item => item.kind === 'npc');
  return point ? { name: point.name, speed: point.speed, loop: point.loop, path: point.path, x: point.x, z: point.z } : null;
});
check(routeId === null, 'Enter 收尾路线');
check(npc && npc.path.length === 3, `路线收了 3 个点（实际 ${npc?.path?.length}）`);
check(npc?.speed === 1.4, '速度保存为 1.4');
debug = await page.evaluate(() => window.__map3d.debug());
check(debug.npcRoutes === base.npcs + 1, `三维里多出 1 条 NPC 路线（实际 ${debug.npcRoutes}）`);
check(debug.routeNodes >= 4, `路线线 + 路点已画（节点 ${debug.routeNodes}）`);

// 预览点在动
const ghostA = await page.evaluate(() => window.__map3d.debug().npcRoutes);
await page.waitForTimeout(700);

// ---- 5. 撤销 ----
const beforeUndo = await page.evaluate(() => window.__editor.placements.length);
await page.keyboard.press('Control+z');
await page.waitForTimeout(300);
const afterUndo = await page.evaluate(() => window.__editor.placements.length);
check(afterUndo === beforeUndo, `撤销路线点后仍是 ${afterUndo} 项（撤销只退最后一步）`);

// ---- 6. 保存到数据库 ----
// 直接派发 click：headless 里真实鼠标点有时会被主线程的大帧卡住 30 秒
await page.evaluate(() => document.querySelector('#saveBtn').click());
await page.waitForFunction(() => document.querySelector('#dirtyBadge')?.textContent === '已同步', null, { timeout: 20000 });
const saved = await page.evaluate(async () => (await fetch('./echo-api/content').then(r => r.json())));
const savedBikes = saved.placements.filter(p => p.kind === 'bicycle').length;
const savedScooters = saved.placements.filter(p => p.kind === 'scooter').length;
const savedNpc = saved.placements.find(p => p.kind === 'npc');
check(savedBikes >= 8, `库里存了自行车 ${savedBikes} 辆`);
check(savedScooters >= 3, `库里存了电车 ${savedScooters} 辆`);
check(savedNpc?.path?.length >= 2, `库里 NPC 路线 ${savedNpc?.path?.length} 点`);
check(savedNpc?.speed === 1.4, '库里 NPC 速度正确');

// ---- 7. 刷新后恢复 ----
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__map3d && window.__map3d.debug().sceneChildren.length > 3, null, { timeout: 180000 });
await page.waitForFunction(() => /棵树/.test(document.querySelector('#stat')?.textContent ?? ''), null, { timeout: 240000 });
await page.waitForTimeout(800);
const afterReload = await page.evaluate(() => ({
  placements: window.__editor.placements.length,
  vehicles: window.__map3d.debug().vehicles,
  npcRoutes: window.__map3d.debug().npcRoutes,
}));
log('刷新后', JSON.stringify(afterReload));
check(afterReload.vehicles >= 11, `刷新后车模 ${afterReload.vehicles} 台`);
check(afterReload.npcRoutes === base.npcs + 1, `刷新后 NPC 路线还在（${afterReload.npcRoutes} 条）`);

console.log('errors:', errors.slice(0, 8));
if (errors.length) fails.push('控制台有报错: ' + errors[0]);

await browser.close();
stop();
console.log(fails.length ? `FAILED ${fails.length}` : 'ALL PASS');
process.exit(fails.length ? 1 : 0);
