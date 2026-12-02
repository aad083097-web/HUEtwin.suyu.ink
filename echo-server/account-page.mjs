const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);

export function accountPage(prefix,user,{desktop=false}={}) {
  const url=path=>esc(prefix+'/'+path);
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,maximum-scale=1,user-scalable=no">
<title>我的校园 · 校园回声</title><link rel="stylesheet" href="${url('css/account.css')}">
<style>html{touch-action:pan-x pan-y}</style><script src="${url('js/disable-zoom.js')}"></script>
<script type="module" src="${url('js/account-home.js')}"></script></head>
<body><main class="account">
  <header class="mast"><span>校园回声</span><span class="session-mark">微信已登录</span></header>
  <figure class="hero"><img src="${url('assets/shots/road.jpg')}" alt="游戏里的银杏路和红砖教学楼" width="1280" height="720" fetchpriority="high"><figcaption>银杏路 · 游戏实景</figcaption></figure>
  <div class="intro">
    <h1>欢迎回到校园</h1>
    <p><span id="account-name">${esc(user.name)}</span>，${desktop?'电脑上的游戏已取得登录授权。你也可以在这台设备继续。':'从上次离开的地方继续，或者先看看你的校园记录。'}</p>
    <div class="actions">
      <a class="primary" href="${url('?echo=1&account=1')}">进入校园 <span aria-hidden="true">→</span></a>
      <button class="secondary" type="button" id="browser-open">在浏览器继续</button>
    </div>
    <p class="status" id="browser-status" role="status" hidden></p>
  </div>
  <nav class="account-nav" aria-label="我的校园">
    <a href="#progress">进度与成就</a><a href="#profile">我的资料</a><a href="#settings">游戏设置</a>
  </nav>
  <section class="section" id="progress" aria-labelledby="progress-title">
    <h2 id="progress-title">进度与成就</h2>
    <p id="progress-state" role="status">正在读取账号存档…</p>
    <dl class="stats"><div><dt>主线任务</dt><dd id="quest-count">—</dd></div><div><dt>已解锁成就</dt><dd id="achievement-count">—</dd></div></dl>
    <details id="achievements" hidden><summary>查看已解锁成就</summary><ul></ul></details>
  </section>
  <section class="section" id="profile" aria-labelledby="profile-title">
    <h2 id="profile-title">我的资料</h2>
    <form id="profile-form">
      <div class="fields">
        <label>昵称<input name="name" value="${esc(user.name)}" maxlength="10" required></label>
        <label>我的宿舍<select name="dorm" data-current="${esc(user.dorm||'')}"><option value="">未设置</option></select></label>
        <label>学院<input name="college" value="${esc(user.college)}" maxlength="12"></label>
        <label>专业<input name="major" value="${esc(user.major)}" maxlength="14"></label>
        <label class="wide">签名<input name="quote" value="${esc(user.quote)}" maxlength="24"></label>
      </div>
      <button class="primary" type="submit">保存资料</button><p class="status" id="profile-status" role="status" hidden></p>
    </form>
  </section>
  <section class="section" id="settings" aria-labelledby="settings-title">
    <h2 id="settings-title">游戏设置</h2>
    <label class="settings-row">本机游戏声音<input id="game-sound" type="checkbox"></label>
    <a class="secondary" href="${url('?echo=1&account=1&panel=pause')}">打开游戏设置 <span aria-hidden="true">→</span></a>
  </section>
  <section class="section scenes" aria-labelledby="scenes-title">
    <h2 id="scenes-title">校园风景</h2>
    <div class="scenes-grid">
      <figure><img src="${url('assets/shots/gate.jpg')}" width="1280" height="720" loading="lazy" alt="游戏中的校园南门"><figcaption>南门</figcaption></figure>
      <figure><img src="${url('assets/shots/library.jpg')}" width="1280" height="720" loading="lazy" alt="游戏中的校园图书馆"><figcaption>图书馆</figcaption></figure>
    </div>
  </section>
</main></body></html>`;
}
