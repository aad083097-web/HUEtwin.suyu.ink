import { WINDOW_CLOSE_HINT } from './window-close.js';
// 校园回声 · 角色形象与昵称
// 首次进入时选一次，之后随时能换。存在本机，不上传。
import * as T from 'three';
import { makePackCharacter } from './packCharacter.js';
import { pickRandomNickname } from './random-names.mjs';

export const PRESETS = [
  { id: 'man-casual', label: '男生 · 休闲', color: 0x7d8f83 },
  { id: 'man-basketball-player', label: '男生 · 球场', color: 0xb0704f },
  { id: 'man-cyclist', label: '男生 · 骑行', color: 0x4f6f8a },
  { id: 'man-lumberjack', label: '男生 · 工装', color: 0x8a6a45 },
  { id: 'man-skate', label: '男生 · 滑板', color: 0x5d5f6b },
  { id: 'woman-casual', label: '女生 · 休闲', color: 0xb07a86 },
  { id: 'woman-business', label: '女生 · 通勤', color: 0x6b6f8a },
  { id: 'woman-cyclist', label: '女生 · 骑行', color: 0x4f8a8a },
  { id: 'woman-skate', label: '女生 · 滑板', color: 0x8a6b8a }
];

const KEY = 'campus-live-profile';
const SKIPPED_KEY = 'campus-echo-profile-skipped';
const DEFAULT_MODEL = 'man-casual';
const COLLEGES = ['建筑与艺术学院','土木工程学院','能源与环境工程学院','机械与装备工程学院',
  '信息与电气工程学院','矿业与测绘工程学院','地球科学与工程学院','材料科学与工程学院',
  '管理工程与商学院','文法学院','数理科学与工程学院','水利水电学院','医学院',
  '园林与生态工程学院','生命科学与食品工程学院','体育与健康工程学院','马克思主义学院','科信学院'];
const randomName = () => pickRandomNickname();

export function isPreset(id) {
  return PRESETS.some(p => p.id === id);
}

export function loadProfile() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* 隐私模式 */ }
  let name = typeof saved?.name === 'string' ? saved.name.trim().slice(0, 12) : '';
  if (!name || name === '路过的') {
    name = randomName();
    try { localStorage.setItem(KEY, JSON.stringify({ ...(saved || {}), name })); } catch { /* 隐私模式 */ }
  }
  const model = isPreset(saved?.model) ? saved.model : DEFAULT_MODEL;
  return {
    name, model, owner: saved?.owner||'',
    college: String(saved?.college || '').slice(0, 12),
    major: String(saved?.major || '').slice(0, 14),
    year: /^\d{4}$/.test(saved?.year) ? saved.year : '',
    quote: String(saved?.quote || '').slice(0, 24)
  };
}

export function saveProfile(profile) {
  const prev = loadProfile();
  const clean = {
    owner: profile.owner ?? prev.owner,
    name: String(profile.name || '').trim().slice(0, 12) || prev.name,
    model: isPreset(profile.model) ? profile.model : prev.model,
    college: String(profile.college ?? prev.college).slice(0, 12),
    major: String(profile.major ?? prev.major).slice(0, 14),
    year: /^\d{4}$/.test(profile.year ?? prev.year) ? profile.year ?? prev.year : '',
    quote: String(profile.quote ?? prev.quote).slice(0, 24)
  };
  try { localStorage.setItem(KEY, JSON.stringify(clean)); } catch { /* 隐私模式 */ }
  return clean;
}

export function hasProfile() {
  const {name,college,major,owner}=loadProfile();
  return Boolean(name&&(owner||!(/^路过的\d*$/.test(name)&&college==='水利水电学院'&&major==='智慧水利')));
}

function colorsFor(preset) {
  return { color: preset?.color || 0x63798c, skin: 0xdca683, hair: 0x30312d };
}

// 小预览窗口：用独立渲染器，关掉就释放；设备不支持 WebGL 时安静降级
export function createPreview(canvas) {
  try { return buildPreview(canvas); }
  catch { return { show() {}, dispose() {} }; }
}

function buildPreview(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = T.SRGBColorSpace;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(30, 1, .1, 30);
  camera.position.set(0, 1.42, 3.4);
  camera.lookAt(0, .92, 0);
  scene.add(new T.HemisphereLight(0xffffff, 0x3a4652, 2.4));
  const key = new T.DirectionalLight(0xffffff, 2.2);
  key.position.set(2.4, 4, 3);
  scene.add(key);
  let current = null;
  let frame = 0;
  let last = performance.now();
  function resize() {
    const width = canvas.clientWidth || 220, height = canvas.clientHeight || 250;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  function show(model) {
    if (current) { current.root.removeFromParent(); current = null; }
    const preset = PRESETS.find(p => p.id === model) || PRESETS[0];
    const avatar = makePackCharacter(model, { colors: colorsFor(preset), style: 1, backpack: true }, () => {});
    avatar.root.rotation.y = Math.PI; // 素材正面朝 -Z，转过来看镜头
    scene.add(avatar.root);
    current = avatar;
  }
  function loop(now) {
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    frame = requestAnimationFrame(loop);
    if (current) {
      current.animate(now / 1000, 0, dt);
      current.root.rotation.y += dt * .35;
    }
    renderer.render(scene, camera);
  }
  resize();
  window.addEventListener('resize', resize);
  frame = requestAnimationFrame(loop);
  return {
    show,
    dispose() {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      if (current) current.root.removeFromParent();
      renderer.dispose();
      renderer.forceContextLoss?.();
    }
  };
}

export function openChooser({ profile = loadProfile(), onSave, first = false } = {}) {
  if (document.querySelector('.appearance-gate')) return Promise.resolve(null);
  return new Promise(resolve => {
    let picked = profile.model;
    const gate = document.createElement('div');
    gate.className = 'appearance-gate';
    gate.innerHTML = `
      <div class="appearance-card" role="dialog" aria-modal="true">
        <h2>${first ? '创建校园角色' : '角色资料'}</h2>
        <div class="appearance-main">
          <canvas class="appearance-preview"></canvas>
          <div class="appearance-side">
            <div class="appearance-name"><label class="appearance-field">昵称
              <input name="name" maxlength="10" autocomplete="off" spellcheck="false" required>
            </label><button type="button" data-act="random">随机昵称</button></div>
            <div class="appearance-field appearance-college">
              <label for="appearance-college">学院（选填）</label>
              <input id="appearance-college" name="college" maxlength="12" autocomplete="off" placeholder="输入学院关键词">
              <button type="button" data-act="college" hidden></button>
            </div>
            <div class="appearance-details">
              <label class="appearance-field">专业（选填）<input name="major" maxlength="14"></label>
              <label class="appearance-field">入学年级<select name="year"><option value="">未选择</option>${Array.from({length:16},(_,i)=>new Date().getFullYear()-i).map(year=>`<option value="${year}">${year} 级</option>`).join('')}</select></label>
            </div>
            <p class="appearance-note" role="status" hidden>请填写或随机生成昵称。</p>
            <div class="appearance-grid">
              ${PRESETS.map(p => `<button type="button" class="appearance-item" data-model="${p.id}">
                <span class="appearance-dot" style="--tone:#${p.color.toString(16).padStart(6, '0')}"></span>
                <span>${p.label}</span>
              </button>`).join('')}
            </div>
          </div>
        </div>
        <footer class="appearance-actions">
          <button type="button" class="ghost" data-act="${first?'skip':'cancel'}" aria-label="${first?'暂不填写':'取消'}" aria-keyshortcuts="Space Escape">${first?'暂不填写':'取消'} ${WINDOW_CLOSE_HINT}</button>
          <button type="button" class="primary" data-act="ok">${first?'进入校园':'保存资料'}</button>
        </footer>
      </div>`;
    document.body.appendChild(gate);
    const style = document.getElementById('appearance-style') || document.createElement('style');
    style.id = 'appearance-style';
    style.textContent = `
      .appearance-gate{position:fixed;inset:0;z-index:90;display:grid;place-items:center;padding:10px;background:#202d364d;backdrop-filter:blur(3px);font:14px/1.35 system-ui,sans-serif;color:#25382e}
      .appearance-card{box-sizing:border-box;width:min(500px,100%);max-height:calc(100dvh - 20px);overflow:auto;overscroll-behavior:contain;background:#fffdf6;border:1px solid #c8d4c9;border-radius:15px;padding:14px;box-shadow:0 16px 50px #16271e42;color-scheme:light}
      .appearance-card h2{margin:0 0 10px;font-size:18px}
      .appearance-note{margin:0;color:#9a3543;font-size:.8rem}
      .appearance-main{display:grid;grid-template-columns:100px minmax(0,1fr);gap:10px}
      .appearance-preview{width:100%;height:158px;border-radius:9px;background:#e9efe4}
      .appearance-side{min-width:0;display:grid;gap:6px}
      .appearance-name,.appearance-details{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;align-items:end}
      .appearance-field{display:grid;gap:3px;min-width:0;font-size:.76rem;color:#465a4d}
      .appearance-card :is(input,select,button){border:1px solid #bccbbf;border-radius:7px;background:#fff;color:#25382e}
      .appearance-card :is(input,select){box-sizing:border-box;width:100%;min-width:0;min-height:36px;padding:4px 7px;font:16px/1.2 system-ui,sans-serif}
      .appearance-card button{min-height:34px;padding:4px 8px;font:inherit;font-size:.76rem;cursor:pointer}
      .appearance-card :focus-visible{outline:2px solid #356649;outline-offset:1px}
      .appearance-college button{justify-self:start;background:#edf4e9;color:#28563d}
      .appearance-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
      .appearance-card .appearance-item{display:flex;align-items:center;gap:4px;padding:4px;font-size:.71rem;text-align:left}
      .appearance-card .appearance-item[aria-pressed="true"]{border-color:#42795a;background:#e2efe1;color:#254d35}
      .appearance-dot{width:9px;height:9px;border-radius:50%;background:var(--tone);flex:0 0 9px}
      .appearance-actions{display:flex;justify-content:flex-end;gap:6px;margin-top:8px}
      .appearance-actions .primary{background:#28553b;color:#fff;font-weight:700;padding-inline:13px}
      @media (max-width:420px){
        .appearance-card{padding:10px}
        .appearance-main{grid-template-columns:64px minmax(0,1fr);gap:6px}
        .appearance-preview{height:122px}
        .appearance-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
      }
      @media (pointer:coarse) and (max-height:500px){
        .appearance-card h2{margin-bottom:5px}
        .appearance-card{padding:9px}
        .appearance-preview{height:125px}
      }`;
    if (!style.parentNode) document.head.appendChild(style);

    const input = gate.querySelector('input');
    const preview = createPreview(gate.querySelector('.appearance-preview'));
    input.value = first ? '' : profile.name;
    const college=gate.querySelector('[name=college]');
    const major=gate.querySelector('[name=major]');
    const year=gate.querySelector('[name=year]');
    if(!first) {
      college.value=profile.college||'';
      major.value=profile.major||'';
      year.value=profile.year||'';
    }
    const suggestion=gate.querySelector('[data-act=college]');
    function collegeMatches() {
      const value=college.value.trim();
      return value ? COLLEGES.filter(name=>name.includes(value)) : [];
    }
    function suggest() {
      const [match]=collegeMatches();
      suggestion.textContent=match||'';
      suggestion.hidden=!match||match===college.value.trim();
    }
    college.addEventListener('input',event=>{if(!event.isComposing) suggest();});
    college.addEventListener('compositionend',suggest);
    college.addEventListener('change',()=>{
      const matches=collegeMatches();
      if(matches.length===1) college.value=matches[0];
      suggest();
    });
    preview.show(picked);

    const paint = () => {
      for (const item of gate.querySelectorAll('.appearance-item')) {
        item.setAttribute('aria-pressed', String(item.dataset.model === picked));
      }
    };
    paint();

    const close = value => {
      preview.dispose();
      gate.remove();
      resolve(value);
    };

    gate.addEventListener('click', event => {
      const item = event.target.closest('.appearance-item');
      if (item) { picked = item.dataset.model; preview.show(picked); paint(); return; }
      const act = event.target.closest('[data-act]')?.dataset.act;
      if (act === 'random') {input.value=randomName();return;}
      if (act === 'college') {college.value=suggestion.textContent;suggest();college.focus();return;}
      if (act === 'skip' && first) {
        try { localStorage.setItem(SKIPPED_KEY, '1'); } catch { /* 当前访问仍可进入 */ }
        close(null);
        return;
      }
      if (act === 'cancel') { close(null); return; }
      if (act === 'ok') {
        if(!input.value.trim()) {gate.querySelector('[role=status]').hidden=false;input.focus();return;}
        const matches=collegeMatches();
        const saved = saveProfile({owner:'guest',name:input.value,college:matches.length===1?matches[0]:college.value.trim(),
          major:major.value.trim(),year:year.value,model:picked});
        onSave?.(saved);
        close(saved);
      }
    });
    gate.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing || !event.target.matches('input')) return;
      event.preventDefault();
      if(event.target===college&&!suggestion.hidden) suggestion.click();
      else gate.querySelector('[data-act="ok"]').click();
    });
    if (matchMedia('(pointer: fine)').matches) input.focus({preventScroll:true});
  });
}

export function ensureProfile({ onSave } = {}) {
  if (hasProfile()) return Promise.resolve(loadProfile());
  try {
    if (localStorage.getItem(SKIPPED_KEY) === '1') return Promise.resolve(null);
  } catch { /* 本地存储不可用时仍可跳过 */ }
  return openChooser({ first: true, onSave });
}
