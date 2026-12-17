const sleep = ms => new Promise(r => setTimeout(r, ms));
const f = document.getElementById('game');
const seen = [];
const t0 = performance.now();
while (performance.now() - t0 < 25000) {
  await sleep(1000);
  const doc = f?.contentDocument;
  const load = doc?.getElementById('loading');
  seen.push([
    Math.round(performance.now() / 1000),
    doc?.readyState ?? '-',
    load ? (load.hidden ? 'hidden' : 'shown') : 'no-loading',
    load?.getAttribute('data-ready') ?? '',
    doc?.querySelector('.fatal') ? 'FATAL:' + doc.querySelector('.fatal').textContent.trim().slice(0, 40) : '',
    document.getElementById('screen-loading').hidden ? 'outer-hidden' : 'outer-shown',
  ].join(' '));
}
return {
  href: location.href,
  iframeSrc: f?.src,
  iframeHref: f?.contentWindow?.location.href,
  outerMsg: document.getElementById('screen-message').textContent,
  helpHidden: document.getElementById('screen-help').hidden,
  helpText: document.getElementById('screen-help-text').textContent,
  timeline: seen,
  entries: performance.getEntriesByType('resource').filter(e => /main\.js|index-game|landscape|quality/.test(e.name)).map(e => Math.round(e.duration) + 'ms ' + e.name.split('/').slice(-1)[0].slice(0, 60)),
};
