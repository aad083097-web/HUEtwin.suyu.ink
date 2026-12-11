import { WINDOW_CLOSE_HINT } from './window-close.js';
// 校园回声 · 故事点
// 玩家在某处放一张照片和一段话，地上就长出一个会呼吸的金色菱形光点；
// 别人走近能看见提示，点开读到这段故事。图片与文字走后端，AI 初审 + 管理端复核。
import * as T from 'three';
import { icon } from './interface.js?v=20261212-grass2';
import { compressPhoto, blobToDataUrl } from './image-compress.js';

const API = new URL('./echo-api/story/', document.baseURI);
const MEDIA_BASE = new URL('./', document.baseURI);

const call = async (path, options = {}) => {
  const url = new URL(path, API);
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
  });
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok) throw Error(data?.error || '校园服务暂时没回应');
  return data;
};

// 上传前在本地压一遍：手机原图动辄 4MB，压到 200KB 左右上传快、也省钱
// 上传前压成 1080P、100 KB 以内：手机原图动辄 4 MB，压完再传省钱也快。
async function shrink(file) {
  if (!file) throw Error('先选一张照片');
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error('只支持 JPG / PNG / WebP');
  let blob;
  // 服务端收的是 base64，72 KB 二进制编码后正好压在 100 KB 以内。
  try { blob = await compressPhoto(file, { maxBytes: 72 * 1024 }); }
  catch { throw Error('这张照片读不出来，换一张试试'); }
  return { data: await blobToDataUrl(blob), bytes: blob.size };
}

const timeText = value => {
  const diff = Date.now() - value;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.round(diff / 60000) + ' 分钟前';
  if (diff < 86400000) return Math.round(diff / 3600000) + ' 小时前';
  if (diff < 604800000) return Math.round(diff / 86400000) + ' 天前';
  return new Date(value).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
};

export function createStoryPoints(twin, controls, setMapPoints, {offline=false}={}) {
  const { walk, scene, requestRender } = twin;
  const group = new T.Group();
  group.name = 'story-points';
  group.position.copy(walk.model.position);
  group.scale.copy(walk.model.scale);
  scene.add(group);

  const markerHeight = .56;
  const shellGeo = new T.OctahedronGeometry(.20, 0);
  const shellMat = new T.MeshBasicMaterial({ color: 0xf6a733, transparent: true, opacity: 1, depthWrite: false });
  const coreMat = new T.MeshBasicMaterial({ color: 0xffe3a3, transparent: true, opacity: .92, depthWrite: false });
  const haloGeo = new T.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2);

  // 给远处一个能认出来的光团：径向渐变贴图的 Sprite，加法混合
  const glowTex = (() => {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,206,126,.9)');
    grad.addColorStop(.3, 'rgba(250,176,80,.38)');
    grad.addColorStop(.65, 'rgba(240,164,66,.11)');
    grad.addColorStop(1, 'rgba(240,170,80,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new T.CanvasTexture(canvas);
    tex.colorSpace = T.SRGBColorSpace;
    return tex;
  })();
  const haloMat = new T.MeshBasicMaterial({
    map: glowTex, transparent: true, opacity: .22, depthWrite: false, blending: T.AdditiveBlending,
  });
  const glowSpriteMat = new T.SpriteMaterial({
    map: glowTex, color: 0xffffff, transparent: true, opacity: .85,
    depthWrite: false, blending: T.AdditiveBlending,
  });

  let config = { enabled: true, reach: 6.5, breatheSpeed: 1, glowScale: 1, maxTitle: 28, maxBody: 600, minDistance: 14, dailyLimit: 6, reviewNote: '' };
  let points = [];
  const nodes = new Map();
  let clock = 0;
  let ui = null;
  let busy = false;
  let refreshTimer;
  const connection=new AbortController();
  const request=(path,options)=>call(path,{...options,signal:connection.signal});

  function node(point) {
    const holder = new T.Group();
    const {x,z}=point;
    const scale=walk.scale;
    const surfaceAt=(dx,dz)=>walk.surfaceAt(group.position.x+(x+dx)*scale,group.position.z+(z+dz)*scale);
    const surface=surfaceAt(0,0);
    const elevation=(surface??group.position.y)-group.position.y;
    holder.position.set(x,elevation/scale+.05,z);
    const shell = new T.Mesh(shellGeo, shellMat);
    shell.position.y = markerHeight;
    const core = new T.Mesh(shellGeo, coreMat);
    core.position.y = markerHeight; core.scale.setScalar(.42);
    const glow = new T.Sprite(glowSpriteMat.clone());
    glow.position.y = markerHeight;
    glow.scale.setScalar(1.15);
    const halo = new T.Mesh(haloGeo, haloMat.clone());
    halo.position.y = .015;
    if(surface!==undefined&&surface!==null) {
      const slopeX=((surfaceAt(.5,0)??surface)-(surfaceAt(-.5,0)??surface))/scale;
      const slopeZ=((surfaceAt(0,.5)??surface)-(surfaceAt(0,-.5)??surface))/scale;
      if(Math.hypot(slopeX,slopeZ)<1) {
        halo.quaternion.setFromUnitVectors(halo.up,new T.Vector3(-slopeX,1,-slopeZ).normalize());
      }
    }
    halo.renderOrder = 1;
    holder.add(shell, core, glow, halo);
    holder.userData = { point, shell, core, glow, halo, phase: Math.random() * Math.PI * 2 };
    group.add(holder);
    return holder;
  }

  function rebuild() {
    for (const [, item] of nodes) {
      group.remove(item);
      item.userData.glow.material.dispose();
      item.userData.halo.material.dispose();
    }
    nodes.clear();
    for (const point of points) nodes.set(point.id, node(point));
    requestRender?.(2);
  }

  function tick(dt) {
    if (!nodes.size) return;
    clock += dt || 0;
    const speed = Math.max(.4, Math.min(2, config.breatheSpeed || 1));
    const glow = Math.max(.6, Math.min(2, config.glowScale || 1));
    for (const [, item] of nodes) {
      const { shell, core, glow: sprite, halo, phase } = item.userData;
      const wave = Math.sin(clock * 1.9 * speed + phase);
      const breath = .5 + .5 * wave;
      shell.rotation.y += (dt || 0) * .9;
      shell.position.y = markerHeight + wave * .055;
      shell.scale.setScalar(1 + breath * .16);
      core.rotation.y -= (dt || 0) * 1.4;
      core.position.y = shell.position.y;
      core.scale.setScalar(.44 + breath * .12);
      sprite.position.y = shell.position.y;
      sprite.scale.setScalar((.85 + breath * .35) * glow);
      sprite.material.opacity = (.36 + breath * .24) * Math.min(1, glow);
      halo.scale.setScalar((.86 + breath * .14) * Math.min(1.35, glow));
      halo.material.opacity = .16 + breath * .08;
    }
    requestRender?.(1);
  }

  function nearby(pose = walk.pose()) {
    if (offline || !config.enabled || !group.visible || !points.length) return [];
    const reach = config.reach || 6.5;
    const out = [];
    for (const point of points) {
      const gap = Math.hypot(point.x - pose.x, point.z - pose.z);
      if (gap > reach) continue;
      out.push({ ...point, gap, target: { x: point.x, z: point.z } });
    }
    return out.sort((a, b) => a.gap - b.gap).slice(0, 3);
  }

  // ---------- 界面 ----------
  function ensureUi() {
    if (ui) return ui;
    const root = document.createElement('div');
    root.id = 'story-ui';
    root.hidden = true;
    root.innerHTML = `
      <div class="story-scrim" data-close></div>
      <section class="story-sheet" role="dialog" aria-modal="true" aria-labelledby="story-sheet-heading">
        <header class="story-head">
          <p class="story-kicker" id="story-sheet-heading">校园故事点</p>
          <button type="button" class="story-x" data-close aria-label="关闭" aria-keyshortcuts="Space Escape">关闭 ${WINDOW_CLOSE_HINT}</button>
        </header>
        <div class="story-pane" data-pane="read"></div>
        <div class="story-pane" data-pane="write" hidden></div>
      </section>`;
    document.body.appendChild(root);

    const fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'story-fab';
    fab.innerHTML = '<i aria-hidden="true"></i><span>留个故事</span><span aria-hidden="true">▾</span>';
    fab.setAttribute('popovertarget', 'story-actions');
    const menu=document.createElement('div');
    menu.id='story-actions';
    menu.setAttribute('popover','auto');
    const writeButton=document.createElement('button');
    writeButton.type='button';
    writeButton.textContent='写故事';
    writeButton.addEventListener('click',()=>{menu.hidePopover();compose();});
    const visibility = document.createElement('button');
    visibility.type = 'button';
    visibility.className = 'story-visibility';
    function paintVisibility() {
      visibility.innerHTML = icon('eye')+(group.visible?'隐藏故事点':'显示故事点');
      visibility.setAttribute('aria-pressed', String(group.visible));
      visibility.title = group.visible ? '隐藏故事点' : '显示故事点';
    }
    visibility.addEventListener('click', () => {
      group.visible = !group.visible;
      paintVisibility();
      setMapPoints(group.visible ? points : []);
      twin.requestRender();
      menu.hidePopover();
    });
    paintVisibility();
    const tools = document.createElement('div');
    tools.className = 'story-tools';
    menu.append(writeButton,visibility);
    tools.append(fab,menu);
    controls.append(tools);

    root.addEventListener('click', event => {
      if (event.target.closest('[data-close]')) close();
    });
    document.addEventListener('keydown', event => {
      if(root.hidden||event.altKey||event.ctrlKey||event.metaKey) return;
      const reading=root.dataset.pane==='read';
      const selector=reading&&({KeyF:'[data-like]',KeyH:'[data-flag]'})[event.code];
      if(!selector) return;
      event.preventDefault();
      event.stopPropagation();
      if(event.repeat) return;
      root.querySelector(selector)?.click();
    }, true);

    ui = { root, fab, tools, read: root.querySelector('[data-pane="read"]'), write: root.querySelector('[data-pane="write"]') };
    return ui;
  }

  function show(pane = 'read') {
    const { root, read, write, fab } = ensureUi();
    root.dataset.pane = pane;
    walk.releaseLock();
    walk.keys.clear();
    walk.inputPaused = true;
    read.hidden = pane !== 'read';
    write.hidden = pane !== 'write';
    root.hidden = false;
    fab.hidden = true;
    requestAnimationFrame(() => root.dataset.open = '1');
  }

  function close() {
    if (!ui) return;
    ui.root.dataset.open = '';
    ui.root.hidden = true;
    ui.fab.hidden = false;
    walk.inputPaused = false;
    if (twin.walk?.canvas) twin.walk.canvas.focus?.();
  }

  async function open(point) {
    if(offline) return;
    show('read');
    const { read } = ensureUi();
    read.innerHTML = `
      <figure class="story-figure"><img alt="" src="${point.media}"></figure>
      <h2 class="story-title" id="story-heading">${point.title}</h2>
      <p class="story-meta">${timeText(point.created)} 放在这里</p>
      <div class="story-text story-loading">正在取回这段故事…</div>`;
    fitStoryFigure(read);
    try {
      const data = await request(`points/${point.id}`);
      const detail = data.point;
      const body = detail.body?.trim() || '';
      const photoOnly = !detail.title?.trim() && !body;
      read.innerHTML = `
        <figure class="story-figure${photoOnly ? ' story-figure--only' : ''}"><img alt="校园故事照片" src="${detail.media}" data-shape></figure>
        ${detail.title ? `<h2 class="story-title" id="story-heading">${detail.title}</h2>` : ''}
        ${photoOnly ? '' : `<p class="story-meta">${timeText(detail.created)} · 看过 ${detail.views} 次</p>`}
        ${body ? '<div class="story-text"></div>' : ''}
        <footer class="story-foot">
          <button type="button" class="story-like" aria-keyshortcuts="F" data-like="${detail.id}">留个赞 <b>${detail.likes}</b> <kbd>F</kbd></button>
          <button type="button" class="story-flag" aria-keyshortcuts="H" data-flag="${detail.id}">举报 <kbd>H</kbd></button>
        </footer>`;
      if (body) read.querySelector('.story-text').textContent = body;
      fitStoryFigure(read);
      read.querySelector('[data-like]')?.addEventListener('click', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          const res = await request(`points/${detail.id}/like`, { method: 'POST', body: '{}' });
          button.querySelector('b').textContent = res.likes;
          button.dataset.done = '1';
        } catch { button.disabled = false; }
      });
      read.querySelector('[data-flag]')?.addEventListener('click', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          await request(`points/${detail.id}/flag`, { method: 'POST', body: JSON.stringify({ note: '读者举报' }) });
          button.textContent = '已报告，等管理员复核';
          refresh();
        } catch { button.disabled = false; }
      });
    } catch (error) {
      const message = read.querySelector('.story-loading');
      if (message) message.textContent = error.message;
    }
  }

  function fitStoryFigure(pane) {
    const shot = pane.querySelector('.story-figure img');
    function fit() {
      if (!shot.naturalWidth || !shot.naturalHeight) return;
      const ratio = shot.naturalWidth / shot.naturalHeight;
      shot.parentElement.dataset.shape = ratio < 1 / 1.15 ? 'tall' : 'wide';
      // 画框跟着照片比例走，但比例必须夹住：超长图和超宽图都不能把画框拉成一条
      shot.parentElement.style.setProperty('--story-photo-ratio', Math.max(.72, Math.min(1.9, ratio)));
    }
    shot.addEventListener('load', fit, {once:true});
    if (shot.complete) fit();
  }

  function compose() {
    if (offline || !config.enabled) return;
    const { write } = ensureUi();
    const pose = walk.pose();
    show('write');
    write.innerHTML = `
      <h2 class="story-title" id="story-heading">在这里留个故事</h2>
      <p class="story-meta">就在你脚下这一块 · 放下后别人走近就能读到</p>
      <label class="story-pick">
        <input type="file" accept="image/jpeg,image/png,image/webp" data-photo>
        <span class="story-pick-empty">点这里选一张照片</span>
        <img alt="" data-preview hidden>
      </label>
      <label class="story-field">
        <span>想说的话（可以不写）</span>
        <textarea data-body rows="4" maxlength="${config.maxBody || 600}" placeholder="那天在这儿发生了什么"></textarea>
        <em data-body-count>0 / ${config.maxBody || 600}</em>
      </label>
      <p class="story-hint" data-hint>一张照片就够。文字可写可不写，提交后先过一遍自动审核。</p>
      <button type="button" class="story-submit" data-send>放在这里</button>`;

    const fileInput = write.querySelector('[data-photo]');
    const preview = write.querySelector('[data-preview]');
    const empty = write.querySelector('.story-pick-empty');
    const bodyInput = write.querySelector('[data-body]');
    const counter = write.querySelector('[data-body-count]');
    const hint = write.querySelector('[data-hint]');
    const send = write.querySelector('[data-send]');
    let image = null;

    bodyInput.addEventListener('input', () => { counter.textContent = `${bodyInput.value.length} / ${config.maxBody || 600}`; });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        hint.textContent = '正在压缩照片…';
        const shot = await shrink(file);
        image = shot.data;
        preview.src = image;
        preview.hidden = false;
        empty.hidden = true;
        fileInput.closest('.story-pick')?.setAttribute('data-filled', '1');
        hint.textContent = '照片准备好了 · 1080P · ' + Math.max(1, Math.round(shot.bytes / 1024)) + ' KB';
      } catch (error) {
        hint.textContent = error.message;
      }
    });

    send.addEventListener('click', async () => {
      if (busy) return;
      if (!image) { hint.textContent = '先选一张照片'; fileInput.click(); return; }
      busy = true;
      send.disabled = true;
      hint.textContent = '正在交给审核…';
      try {
        const res = await request('points', {
          method: 'POST',
          body: JSON.stringify({ body: bodyInput.value.trim(), image, x: pose.x, z: pose.z, bearing: pose.bearing }),
        });
        write.innerHTML = `
          <div class="story-done">
            <p class="story-done-mark" aria-hidden="true"></p>
            <h2 class="story-title" id="story-heading">${res.status === 'approved' ? '已经长在地上了' : res.status === 'pending' ? '交上去了，等一会儿复核' : '这次没通过'}</h2>
            <p class="story-text">${res.review || ''}</p>
            <p class="story-hint">${
              res.status === 'approved' ? '往前走开几步再回头，就能看到它在呼吸。'
              : res.status === 'pending' ? '复核通过后，它会亮在你脚下的位置。'
              : '换张照片或换个说法，再放一次试试。'
            }</p>
            <button type="button" class="story-submit" data-close>知道了</button>
          </div>`;
        write.querySelector('[data-close]').addEventListener('click', () => { close(); refresh(); });
        if (res.status === 'approved') refresh();
      } catch (error) {
        hint.textContent = error.message;
        send.disabled = false;
      } finally {
        busy = false;
      }
    });
  }

  async function refresh() {
    if(offline) return;
    try {
      const data = await request('points');
      if(offline) return;
      points = Array.isArray(data.points) ? data.points : [];
      rebuild();
      setMapPoints(config.enabled && group.visible ? points : []);
    } catch { /* 离线时保持已有点位，不打断游戏 */ }
  }

  async function start() {
    if(offline) return;
    try {
      const conf = await request('config');
      config = { ...config, ...conf };
    } catch { /* 用默认参数 */ }
    if(offline) return;
    ensureUi().tools.hidden = !config.enabled;
    await refresh();
    // 别人的故事隔一会儿刷新一次，避免一直停在旧列表
    if(!offline) refreshTimer=setInterval(refresh, 90000);
  }

  start();

  return {
    tick, nearby, open, compose, refresh,
    disableOnline() {
      offline=true;
      connection.abort();
      clearInterval(refreshTimer);
      if(ui&&!ui.root.hidden) close();
      if(ui) ui.tools.hidden=true;
      points=[];
      rebuild();
      setMapPoints([]);
    },
    get points() { return points; },
    get config() { return config; },
    get enabled() { return config.enabled; },
  };
}
