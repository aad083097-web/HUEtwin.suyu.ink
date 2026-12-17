const w = ms => new Promise(r => setTimeout(r, ms));
const seen = [];
const box = () => document.getElementById('loading');
const t0 = performance.now();
for (let i = 0; i < 40; i++) {
  const b = box();
  const nav = performance.getEntriesByType('navigation')[0];
  const big = performance.getEntriesByType('resource')
    .filter(e => /glb|bin|json\.gz|\.js$/.test(e.name))
    .sort((a, c) => c.duration - a.duration).slice(0, 4)
    .map(e => Math.round(e.duration) + 'ms ' + e.name.split('/').pop().slice(0, 44) + ' ' + Math.round(e.transferSize / 1024) + 'k');
  seen.push(`${Math.round((performance.now() - t0) / 1000)}s ready=${document.readyState} hidden=${b?.hidden} text="${document.getElementById('loading-text')?.textContent}" twin=${typeof globalThis.__twin} steps=${document.querySelectorAll('.opening-checklist li[data-state="active"]').length} big=[${big.join(' | ')}] load=${Math.round(nav?.duration || 0)}ms`);
  if (globalThis.__twin) break;
  await w(3000);
}
return { timeline: seen, fatal: document.querySelector('.fatal')?.textContent?.trim() || null };
