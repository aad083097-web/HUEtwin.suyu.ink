// 仿 JLU Campus《吉大漫游手册》的玩法移植（集章 / 照片寻迹 / 相册与记忆地图），
// 地标、旧照文案与坐标改成河北工程大学《校园回声》的地标。JLU 原玩法见
// game/ui/folio/{book,journal,sites,letters}.gd 与 game/ui/memories.gd。
// 这里只保留玩法结构、纸本手册的视觉语气与本地存档；不搬运原游戏的地标图片/文字。

const STORAGE_KEY = 'campus-echo-jlu-folio-v1';

// ── 12 个可盖章地标（坐标与 world.mjs / campus-activities-data 同一套米制坐标系）──
export const LANDMARKS = [
  { id: 'gate',      name: '南门',        x: 9,    z: 553, r: 40, glyph: '南门', quote: '从这四个字开始，往里走。' },
  { id: 'stone',     name: '南门文化石碑', x: 8,    z: 542, r: 22, glyph: '碑',   quote: '红字刻在背面，绕过石头才能看见。' },
  { id: 'library',   name: '图书馆',      x: 12,   z: 240, r: 66, glyph: '图书', quote: '数完台阶，刚好翻到下一页。' },
  { id: 'lake',      name: '精工湖',      x: 16,   z: -180, r: 78, glyph: '湖',   quote: '风把水纹一遍遍写在湖面上。' },
  { id: 'island',    name: '湖心岛远眺',   x: 112,  z: -174, r: 56, glyph: '岛',   quote: '从南岸望过去，岛上的树先绿。' },
  { id: 'j01',       name: 'J01 教学楼',  x: -196, z: 60,  r: 74, glyph: 'J01',  quote: '红砖立面下，上下课的脚步不停。' },
  { id: 'bridge',    name: 'J01 南入口步桥', x: -197, z: 145, r: 20, glyph: '桥',  quote: '两侧楼梯旁边，水从桥下过。' },
  { id: 'stadium',   name: '体育中心',    x: -626, z: 394, r: 78, glyph: '体育', quote: '椭圆看台把喊声拢在风里。' },
  { id: 'hill',      name: '情人坡',      x: -20,  z: -504, r: 40, glyph: '坡',   quote: '沿着草坡向北，能看见整片校园。' },
  { id: 'hilltop',   name: '情人坡顶',    x: 25,   z: -535, r: 34, glyph: '顶',   quote: '站得高一点，云也慢下来。' },
  { id: 'zhuxin',    name: '铸新碑',      x: 21,   z: -42, r: 22, glyph: '铸新', quote: '碑面朝南，字口里有风化的颗粒。' },
  { id: 'youqin',    name: '有琴亭',      x: 121,  z: -404, r: 28, glyph: '琴',  quote: '亭檐下的风铃偶尔响一声。' },
];

// ── 四封旧照来信：在对应地点、季节与时段重拍，才算「照片寻迹」成功 ──
export const CHAPTERS = [
  {
    id: 'winter-lake', title: '那年冬天的湖', icon: '雪',
    target: { x: 16, z: -150, r: 78 }, place: '精工湖',
    season: 'winter', seasonLabel: '冬季', hour: [15.5, 18.5], when: '冬季 · 15:30 – 18:30',
    art: 'linear-gradient(160deg,#5b7184,#a7bcc9 48%,#303f4d)',
    text: '那年冬天，湖面结了一层薄冰。\n我们在南岸站了很久，直到路灯亮起来。\n如果你还能找到当时的位置，替我再拍一张吧。',
    hint: '站在精工湖南岸，让湖面和远处的树一起入镜。',
    reply: '雪落在肩上，谁都没先开口。\n后来才明白，照片留下的不是风景，\n是当时站在身边的人。',
    cover: '湖',
  },
  {
    id: 'autumn-j01', title: '红砖楼的午后', icon: '楼',
    target: { x: -196, z: 70, r: 80 }, place: 'J01 教学楼',
    season: 'autumn', seasonLabel: '秋季', hour: [13, 17], when: '秋季 · 13:00 – 17:00',
    art: 'linear-gradient(160deg,#8a5a3c,#c99b6c 48%,#4b3022)',
    text: '秋天的下午，红砖被晒得发暖。\n下课的铃声从楼梯拐角传过来，\n我们在步桥边等一个人，等了很久。',
    hint: '在 J01 教学楼或南入口步桥附近，朝红砖立面拍。',
    reply: '其实那天谁也没迟到。\n只是阳光太好，\n大家都不急着走进教室。',
    cover: '楼',
  },
  {
    id: 'spring-track', title: '操场边的风', icon: '风',
    target: { x: -626, z: 394, r: 90 }, place: '体育中心',
    season: 'spring', seasonLabel: '春季', hour: [16, 19], when: '春季 · 16:00 – 19:00',
    art: 'linear-gradient(160deg,#5d7f67,#a8c4a0 48%,#35493c)',
    text: '春天的傍晚，操场上到处是跑步的人。\n我们把外套系在腰间，绕着内道慢慢走。\n风把看台上的旗子吹得笔直。',
    hint: '在体育中心跑道旁，让椭圆看台或跑道出现在画面里。',
    reply: '最后一圈总是没人想停。\n风从背后推着我们往前，\n像整个春天都在替我们使劲。',
    cover: '风',
  },
  {
    id: 'summer-gate', title: '南门的第一天', icon: '门',
    target: { x: 0, z: 540, r: 58 }, place: '南门',
    season: 'summer', seasonLabel: '夏季', hour: [6, 9], when: '夏季 · 06:00 – 09:00',
    art: 'linear-gradient(160deg,#53718c,#b9d1dd 48%,#2f4152)',
    text: '夏天的清晨，校门口还很安静。\n行李箱的轮子在地上滚过，停了一下又继续。\n我们就是从这里走进校园的。',
    hint: '在南门附近，朝校门或者校名石拍一张清晨照。',
    reply: '后来走过很多次这道门。\n每一次都想起第一天，\n阳光从背后照过来，路还很长。',
    cover: '门',
  },
];

function readSave() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    return data;
  } catch { return null; }
}
function writeSave(data) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); return true; } catch { return false; }
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hhmm = h => {
  const m = Math.round((h % 24) * 60);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const inHour = (h, range) => Number.isFinite(h) && h >= range[0] && h <= range[1];

export function createJluFolio({
  getPose, getEnv, onTeleport, onNotice, getExistingPhotos,
}) {
  const state = {
    stamps: {},             // landmark id -> timestamp
    unlocked: [],           // chapter indexes
    photos: [],             // 相册（含缩略图）
    selected: 0,            // 记忆地图当前选中照片
    tab: 'chapters',
    chapter: 0,             // 当前浏览的旧照章节
    hint: false,
    open: false,
  };
  const saved = readSave();
  if (saved) {
    if (saved.stamps && typeof saved.stamps === 'object') state.stamps = saved.stamps;
    if (Array.isArray(saved.unlocked)) state.unlocked = saved.unlocked.filter(i => Number.isInteger(i) && i >= 0 && i < CHAPTERS.length);
    if (Array.isArray(saved.photos)) state.photos = saved.photos.filter(p => p && typeof p === 'object').slice(0, 30);
    state.tab = ['chapters', 'stamps', 'album'].includes(saved.tab) ? saved.tab : 'chapters';
  }
  function persist() {
    return writeSave({
      stamps: state.stamps, unlocked: state.unlocked,
      photos: state.photos.map(({ id, place, name, meta, thumb, pose, season, weather, hours, day, timeLabel }) => ({
        id, place, name, meta, thumb, pose, season, weather, hours, day, timeLabel,
      })),
      tab: state.tab,
    });
  }

  function nearestLandmark(pose, maxFactor = 1) {
    let best = null, bd = Infinity;
    for (const mark of LANDMARKS) {
      const d = Math.hypot(pose.x - mark.x, pose.z - mark.z);
      if (d <= mark.r * maxFactor && d < bd) { bd = d; best = mark; }
    }
    return best ? { ...best, distance: bd } : null;
  }

  function awardStamp(mark) {
    if (!mark || state.stamps[mark.id]) return false;
    state.stamps[mark.id] = Date.now();
    persist();
    return true;
  }

  // ── 生成 DOM ──────────────────────────────────────────────────────────────
  const root = document.createElement('div');
  root.className = 'jlu-folio';
  root.id = 'jlu-folio';
  root.hidden = false;
  root.innerHTML = `
    <div class="jlu-folio-book" role="dialog" aria-modal="true" aria-label="校园回声手册">
      <header class="jlu-folio-head">
        <h2>校园回声 · 漫游手册</h2>
        <span class="jlu-folio-sub">河北工程大学 · 地标集章 / 照片寻迹 / 记忆相册</span>
        <nav class="jlu-folio-tabs">
          <button type="button" class="jlu-folio-tab" data-tab="chapters">照片寻迹</button>
          <button type="button" class="jlu-folio-tab" data-tab="stamps">地标集章</button>
          <button type="button" class="jlu-folio-tab" data-tab="album">相册 · 记忆地图</button>
        </nav>
        <button type="button" class="jlu-folio-close" aria-label="合上手册">×</button>
      </header>
      <div class="jlu-folio-body">
        <section class="jlu-folio-pane" data-pane="chapters"></section>
        <section class="jlu-folio-pane" data-pane="stamps"></section>
        <section class="jlu-folio-pane" data-pane="album"></section>
      </div>
      <div class="jlu-folio-toast" aria-live="polite"></div>
    </div>`;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'jlu-folio-btn';
  button.innerHTML = '<b>册</b><span>漫游手册</span>';
  button.title = '打开漫游手册（J）';
  document.body.append(button, root);
  const toastEl = root.querySelector('.jlu-folio-toast');
  let toastTimer = 0;
  function toast(text) {
    if (!text) return;
    toastEl.textContent = text;
    toastEl.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-show'), 2800);
  }

  const actives = () => state.unlocked.length >= CHAPTERS.length;
  function envNow() {
    const env = getEnv?.() ?? {};
    return {
      season: env.season ?? '',
      seasonLabel: env.seasonLabel ?? env.season ?? '',
      weather: env.weather ?? '',
      hours: Number.isFinite(env.hours) ? env.hours : NaN,
    };
  }
  function chapterProgressText(ch) {
    const done = state.unlocked.includes(CHAPTERS.indexOf(ch));
    if (done) return '旧照已重合';
    if (CHAPTERS.indexOf(ch) === state.unlocked.length) return '正在寻迹';
    return '尚未收到来信';
  }

  function renderChapters() {
    const pane = root.querySelector('[data-pane="chapters"]');
    const activeIndex = Math.min(state.chapter, CHAPTERS.length - 1);
    const ch = CHAPTERS[activeIndex];
    const done = state.unlocked.includes(activeIndex);
    const active = activeIndex === state.unlocked.length;
    const env = envNow();
    const pose = getPose?.();
    const near = pose ? Math.hypot(pose.x - ch.target.x, pose.z - ch.target.z) <= ch.target.r : false;
    const seasonOk = env.season === ch.season;
    const hourOk = inHour(env.hours, ch.hour);
    const chaptersHtml = CHAPTERS.map((c, i) => {
      const isDone = state.unlocked.includes(i);
      const isActive = i === state.unlocked.length;
      return `<button type="button" class="jlu-chap-item ${i === activeIndex ? 'is-active' : ''} ${isDone ? 'is-done' : ''} ${isActive ? '' : 'is-locked'}" data-chapter="${i}">
        <b>${i + 1}. ${c.title}</b><span>${isDone ? '已收到回信' : isActive ? c.when : '完成上一封后开启'}</span>
      </button>`;
    }).join('');
    pane.innerHTML = `
      <p class="jlu-folio-note">手册里夹着四张没有寄出的旧照。到对应地标、在差不多的季节与光线里，用相机重拍一张，就能收到下一封回信。完成后在任意一页可以翻到终章。</p>
      <div class="jlu-chapters">
        <div class="jlu-chap-list">${chaptersHtml}</div>
        <div class="jlu-letter-page">
          <div>
            <div class="jlu-oldphoto">
              <div class="jlu-oldphoto-art" style="background:${ch.art}">
                <b>${ch.cover}</b><span>${ch.place} · 旧照</span>
              </div>
              <div class="jlu-oldphoto-caption">「${ch.title}」</div>
            </div>
            <div class="jlu-letter-meta">
              <span class="jlu-chip ${near ? 'ok' : ''}">${near ? '位置已到' : `前往 ${ch.place}`}</span>
              <span class="jlu-chip ${seasonOk ? 'ok' : 'miss'}">${ch.seasonLabel}${seasonOk ? '' : ` · 当前${env.seasonLabel || '未知'}`}</span>
              <span class="jlu-chip ${hourOk ? 'ok' : 'miss'}">${hhmm(ch.hour[0])}–${hhmm(ch.hour[1])}${hourOk ? '' : ` · 当前${Number.isFinite(env.hours) ? hhmm(env.hours) : '未知'}`}</span>
            </div>
          </div>
          <div class="jlu-letter-copy">
            <h3>${ch.title}</h3>
            <div class="jlu-when">${ch.when} · ${ch.place}</div>
            <p>${ch.text}</p>
            ${done
              ? `<div class="jlu-reply">${ch.reply}</div>`
              : `<div class="jlu-hint">${state.hint ? ch.hint : '到旧照里的地方，对准景物按下快门。'}</div>
                 <button type="button" class="jlu-folio-tab" data-action="hint" style="margin-top:8px">${state.hint ? '收起线索' : '展开线索'}</button>`}
            ${active && !done ? `<p class="jlu-folio-note" style="margin-top:10px">提示：打开相机（手机「拍照」按钮 / 键盘 I 或 P）在目标位置拍照，季节与时段可用环境调节。</p>` : ''}
            ${done && state.unlocked.length >= CHAPTERS.length && activeIndex === CHAPTERS.length - 1 ? `<div class="jlu-reply"><b>终章 · 把照片留给你</b>\n四封信都回来了。手册最后一页一直空着，现在把你的照片放进去吧。</div>` : ''}
          </div>
        </div>
      </div>`;
  }

  function renderStamps() {
    const pane = root.querySelector('[data-pane="stamps"]');
    const pose = getPose?.();
    const count = LANDMARKS.filter(m => state.stamps[m.id]).length;
    pane.innerHTML = `
      <p class="jlu-folio-note">走近地标会自动盖上一枚纪念章（不用手动点）。集齐 ${LANDMARKS.length} 枚后，手册的最后一页会记下你的校园足迹。</p>
      <div class="jlu-stamp-progress">已集 ${count} / ${LANDMARKS.length} 枚</div>
      <div class="jlu-stamp-grid">
        ${LANDMARKS.map(m => {
          const stamped = Boolean(state.stamps[m.id]);
          const near = !stamped && pose && Math.hypot(pose.x - m.x, pose.z - m.z) <= m.r;
          const d = pose ? Math.round(Math.hypot(pose.x - m.x, pose.z - m.z)) : null;
          return `<div class="jlu-stamp-card ${stamped ? 'is-stamped' : ''} ${near ? 'is-near' : ''}">
            <div class="jlu-stamp-seal">${m.glyph}</div>
            <div class="jlu-stamp-info"><b>${m.name}</b>
              <span>${stamped ? '已盖章' : near ? '到了 · 正在盖章' : `距你约 ${d ?? '-'} 米`}</span>
              <span>${m.quote}</span>
              <span class="jlu-stamp-state">${stamped ? '已收录' : near ? '就在附近' : '未到访'}</span>
            </div>
          </div>`;
        }).join('')}
      </div>`;
  }

  function renderAlbum() {
    const pane = root.querySelector('[data-pane="album"]');
    if (state.selected >= state.photos.length) state.selected = Math.max(0, state.photos.length - 1);
    const selected = state.photos[state.selected];
    pane.innerHTML = `
      <p class="jlu-folio-note">每拍一张照片，就会收进相册，并在右侧记忆地图上留下一个机位标记。点开任意照片，可以「回到这个机位」。</p>
      <div class="jlu-album-wrap">
        <div class="jlu-photo-grid">
          ${state.photos.length ? state.photos.map((p, i) => `
            <button type="button" class="jlu-photo-card" data-photo="${i}" style="${i === state.selected ? 'outline:2px solid #a8793b;outline-offset:2px' : ''}">
              <img src="${p.thumb}" alt="${p.place || '校园照片'}" loading="lazy" />
              <b>${p.place || '校园一角'}</b>
              <span>${p.meta || ''}</span>
            </button>`).join('') : `<div class="jlu-album-empty">相册还是空的。<br>拍照（相机 / I 键）后，照片会自动收进这里。</div>`}
        </div>
        <div class="jlu-memory-side">
          <h3>记忆地图</h3>
          <p>小圆点是地标，朱红图钉是拍过的机位。点图钉或相册卡片查看。</p>
          <canvas class="jlu-memory-map" width="660" height="520" aria-label="校园记忆地图"></canvas>
          <div class="jlu-memory-detail">
            ${selected ? `
              <img src="${selected.thumb}" alt="${selected.place || '校园照片'}" />
              <b>${selected.place || '校园一角'}</b><br>
              ${selected.meta || ''}<br>
              <button type="button" data-action="teleport" ${(!selected.pose || !Number.isFinite(selected.pose.x)) ? 'disabled' : ''}>回到这个机位</button>
            ` : '还没有照片。去校园里拍一张吧。'}
          </div>
        </div>
      </div>`;
    drawMemoryMap();
  }

  function drawMemoryMap() {
    const canvas = root.querySelector('.jlu-memory-map');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const bounds = { x0: -710, x1: 300, z0: -620, z1: 640 };
    const pad = 34;
    const sx = v => pad + (v - bounds.x0) / (bounds.x1 - bounds.x0) * (W - pad * 2);
    const sz = v => pad + (v - bounds.z0) / (bounds.z1 - bounds.z0) * (H - pad * 2);
    ctx.clearRect(0, 0, W, H);
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#f4e9d2'); bg.addColorStop(1, '#e6d6b6');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // 淡网格
    ctx.strokeStyle = 'rgba(120, 90, 55, .13)'; ctx.lineWidth = 1;
    for (let i = 0; i <= 8; i++) {
      const gx = pad + i / 8 * (W - pad * 2), gz = pad + i / 8 * (H - pad * 2);
      ctx.beginPath(); ctx.moveTo(gx, pad); ctx.lineTo(gx, H - pad); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pad, gz); ctx.lineTo(W - pad, gz); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(90, 65, 35, .38)'; ctx.lineWidth = 2;
    ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
    // 地标
    for (const m of LANDMARKS) {
      const x = sx(m.x), z = sz(m.z);
      ctx.beginPath(); ctx.arc(x, z, 5, 0, Math.PI * 2);
      ctx.fillStyle = state.stamps[m.id] ? '#a83b2b' : 'rgba(95, 72, 45, .45)';
      ctx.fill();
      ctx.fillStyle = 'rgba(70, 50, 28, .72)'; ctx.font = '600 17px "PingFang SC", sans-serif';
      ctx.fillText(m.name, x + 9, z + 5);
    }
    // 照片图钉
    state.photos.forEach((p, i) => {
      if (!p.pose || !Number.isFinite(p.pose.x)) return;
      const x = sx(clamp(p.pose.x, bounds.x0, bounds.x1));
      const z = sz(clamp(p.pose.z, bounds.z0, bounds.z1));
      ctx.save(); ctx.translate(x, z);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-10, -12, -12, -28, 0, -30);
      ctx.bezierCurveTo(12, -28, 10, -12, 0, 0); ctx.closePath();
      ctx.fillStyle = i === state.selected ? '#c63d28' : '#9e5c3a'; ctx.fill();
      ctx.beginPath(); ctx.arc(0, -21, 4.3, 0, Math.PI * 2); ctx.fillStyle = '#fff4dd'; ctx.fill();
      ctx.restore();
    });
    // 图例
    ctx.fillStyle = 'rgba(80, 58, 34, .65)'; ctx.font = '500 15px "PingFang SC", sans-serif';
    ctx.fillText('南门在北侧 · 体育中心在西南', pad + 4, H - pad + 22);
  }

  function render() {
    root.classList.toggle('is-open', state.open);
    document.body.classList.toggle('jlu-folio-open', state.open);
    for (const tab of root.querySelectorAll('.jlu-folio-tab[data-tab]')) {
      tab.classList.toggle('is-active', tab.dataset.tab === state.tab);
    }
    for (const pane of root.querySelectorAll('.jlu-folio-pane')) {
      pane.classList.toggle('is-active', pane.dataset.pane === state.tab);
    }
    if (state.tab === 'chapters') renderChapters();
    else if (state.tab === 'stamps') renderStamps();
    else renderAlbum();
  }

  function open(tab) {
    if (tab) state.tab = tab;
    state.open = true;
    render();
  }
  function close() {
    state.open = false;
    root.classList.remove('is-open');
    document.body.classList.remove('jlu-folio-open');
    persist();
  }
  function toggle(tab) {
    if (state.open && (!tab || tab === state.tab)) close();
    else open(tab);
  }

  root.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.classList.contains('jlu-folio-close')) { close(); return; }
    const tab = target.dataset.tab;
    if (tab) { state.tab = tab; render(); return; }
    const chap = target.dataset.chapter;
    if (chap !== undefined) {
      state.chapter = clamp(Number(chap) || 0, 0, CHAPTERS.length - 1);
      state.hint = false;
      render(); return;
    }
    if (target.dataset.action === 'hint') { state.hint = !state.hint; render(); return; }
    const photo = target.dataset.photo;
    if (photo !== undefined) {
      state.selected = Number(photo) || 0;
      render(); return;
    }
    if (target.dataset.action === 'teleport') {
      const p = state.photos[state.selected];
      if (p?.pose && Number.isFinite(p.pose.x)) {
        const ok = onTeleport?.(p.pose);
        if (ok !== false) { close(); onNotice?.('已回到照片里的机位'); }
      }
    }
  });
  button.addEventListener('click', () => toggle());
  // 记忆地图点击选照片（canvas 坐标 → 地图坐标）
  root.addEventListener('click', event => {
    const canvas = event.target.closest?.('.jlu-memory-map');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = (event.clientX - rect.left) / rect.width * canvas.width;
    const cy = (event.clientY - rect.top) / rect.height * canvas.height;
    const bounds = { x0: -710, x1: 300, z0: -620, z1: 640 };
    const pad = 34;
    let best = -1, bd = 26;
    state.photos.forEach((p, i) => {
      if (!p.pose || !Number.isFinite(p.pose.x)) return;
      const x = pad + (clamp(p.pose.x, bounds.x0, bounds.x1) - bounds.x0) / (bounds.x1 - bounds.x0) * (canvas.width - pad * 2);
      const z = pad + (clamp(p.pose.z, bounds.z0, bounds.z1) - bounds.z0) / (bounds.z1 - bounds.z0) * (canvas.height - pad * 2);
      const d = Math.hypot(cx - x, cy - (z - 20));
      if (d < bd) { bd = d; best = i; }
    });
    if (best >= 0) { state.selected = best; render(); }
  });

  // 全局快捷键：J 开合手册；打开时锁住 Esc/Tab/方向键，避免穿透到游戏或页面
  window.addEventListener('keydown', event => {
    if (event.code === 'KeyJ' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat) {
      if (event.target.closest?.('input, textarea, select, [contenteditable]')) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      toggle();
      return;
    }
    if (!state.open) return;
    if (['Escape', 'KeyJ', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Enter'].includes(event.code)) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (event.code === 'Escape' || event.code === 'KeyJ') close();
      else if (event.code === 'Tab') {
        const tabs = ['chapters', 'stamps', 'album'];
        const dir = event.shiftKey ? -1 : 1;
        state.tab = tabs[(tabs.indexOf(state.tab) + dir + tabs.length) % tabs.length];
        render();
      } else if (state.tab === 'chapters' && (event.code === 'ArrowLeft' || event.code === 'ArrowRight')) {
        state.chapter = clamp(state.chapter + (event.code === 'ArrowRight' ? 1 : -1), 0, CHAPTERS.length - 1);
        state.hint = false;
        render();
      }
    }
  }, true);

  let lastTick = 0;
  function tick(now) {
    if (now - lastTick < 350) return;
    lastTick = now;
    const pose = getPose?.();
    if (!pose) return;
    const mark = nearestLandmark(pose);
    if (mark && awardStamp(mark)) {
      const message = `新地标 · ${mark.name}（盖章 ${LANDMARKS.filter(m => state.stamps[m.id]).length}/${LANDMARKS.length}）`;
      onNotice?.(message);
      toast(message);
      if (state.open) render();
    }
  }

  function initExistingPhotos() {
    try {
      const existing = getExistingPhotos?.() ?? [];
      if (!existing.length) return;
      const ids = new Set(state.photos.map(p => p.id));
      let changed = false;
      for (const item of existing) {
        if (!item?.id || ids.has(item.id) || !item.data) continue;
        state.photos.push({
          id: item.id, place: item.place, name: item.name, meta: item.meta,
          thumb: item.data, pose: item.pose || null,
          season: item.seasonKey, weather: item.weatherKey, hours: item.hours, day: item.day,
        });
        ids.add(item.id); changed = true;
      }
      if (changed) persist();
    } catch {}
  }
  initExistingPhotos();

  /** 拍照成功后调用：收进相册、自动盖附近地标章、检查照片寻迹 */
  function recordPhoto(photo) {
    if (!photo) return '';
    const pose = photo.pose && Number.isFinite(photo.pose.x) && Number.isFinite(photo.pose.z)
      ? photo.pose : (getPose?.() ?? null);
    const env = (() => {
      const now = envNow();
      return {
        season: photo.season ?? now.season,
        weather: photo.weather ?? now.weather,
        hours: Number.isFinite(photo.hours) ? photo.hours : now.hours,
        seasonLabel: now.seasonLabel,
      };
    })();
    if (photo.thumb) {
      const entry = {
        id: photo.id || `photo-${Date.now()}`,
        place: photo.place || '校园一角',
        name: photo.name || photo.place || '校园一角',
        meta: photo.meta || `${env.seasonLabel || ''} · ${Number.isFinite(env.hours) ? hhmm(env.hours) : ''}`.trim(),
        thumb: photo.thumb,
        pose: pose ? { x: pose.x, z: pose.z, bearing: pose.bearing ?? 0 } : null,
        season: env.season, weather: env.weather, hours: env.hours, day: photo.day,
        timeLabel: photo.timeLabel,
      };
      state.photos = [entry, ...state.photos.filter(p => p.id !== entry.id)].slice(0, 24);
      state.selected = 0;
    }
    let notice = '';
    if (pose) {
      const mark = nearestLandmark(pose, 1.15);
      if (mark && awardStamp(mark)) notice = `新地标 · ${mark.name}`;
    }
    // 照片寻迹：只推进当前那一封来信；位置 / 季节 / 时段都要对上
    const active = state.unlocked.length;
    if (active < CHAPTERS.length && pose) {
      const ch = CHAPTERS[active];
      const distance = Math.hypot(pose.x - ch.target.x, pose.z - ch.target.z);
      if (distance <= ch.target.r) {
        const seasonOk = env.season === ch.season;
        const hourOk = inHour(env.hours, ch.hour);
        if (seasonOk && hourOk) {
          state.unlocked.push(active);
          state.chapter = active;
          state.hint = false;
          notice = `旧照已重合 · 收到「${ch.title}」的回信`;
        } else {
          const need = [];
          if (!seasonOk) need.push(`${ch.seasonLabel}`);
          if (!hourOk) need.push(`${hhmm(ch.hour[0])}–${hhmm(ch.hour[1])}`);
          notice = `位置对了，但光线不对：试试${need.join('、')}再来一张`;
        }
      }
    }
    persist();
    if (notice) {
      onNotice?.(notice);
      toast(notice);
    }
    if (state.open) render();
    return notice;
  }

  const api = {
    open, close, toggle, tick, recordPhoto, toast,
    isOpen: () => state.open,
    state,
    get stampsCount() { return Object.keys(state.stamps).length; },
    get unlockedCount() { return state.unlocked.length; },
    get photosCount() { return state.photos.length; },
    render,
    debug: () => ({ ...state }),
  };
  return api;
}
