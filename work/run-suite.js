const sleep = ms => new Promise(r => setTimeout(r, ms));
const fr = document.getElementById('game'), fw = fr.contentWindow;
const host = fw.document.getElementById('campus-monitor');
const root = host && host.shadowRoot;
if (!root) return { error: 'no panel' };
const q = s => root.querySelector(s);
const btn = q('#suite');
if (!btn || btn.disabled) return { error: 'suite disabled', state: q('#state')?.textContent };
btn.click();
const t0 = performance.now();
const mem = [];
let lastMem = 0, lastSize = '';
const done = /完成|已停止|中断|采样不足|画质变化|尺寸变化|未启用|不可用/;
while (performance.now() - t0 < 190000) {
  await sleep(400);
  const now = performance.now();
  if (now - lastMem > 4000) {
    lastMem = now;
    const TT = fw.__twin;
    mem.push({
      t: +((now - t0) / 1000).toFixed(1),
      geo: TT.renderer.info.memory.geometries, tex: TT.renderer.info.memory.textures, prog: TT.renderer.info.programs?.length,
      state: q('#state').textContent.slice(0, 40),
      heap: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576),
    });
  }
  const st = q('#state').textContent;
  if (done.test(st) && now - t0 > 3000) break;
}
await sleep(1500);
return {
  state: q('#state').textContent,
  resultsText: q('#results').textContent,
  info: q('#info').textContent,
  cost: q('#cost').textContent,
  mem,
};
