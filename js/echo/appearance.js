// 校园回声 · 角色形象与昵称
// 首次进入时选一次，之后随时能换。存在本机，不上传。
import * as T from 'three';
import { makePackCharacter } from './packCharacter.js';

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
const DEFAULT_MODEL = 'man-casual';

export function isPreset(id) {
  return PRESETS.some(p => p.id === id);
}

export function loadProfile() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* 隐私模式 */ }
  const name = typeof saved?.name === 'string' && saved.name.trim() ? saved.name.trim().slice(0, 10) : randomName();
  const model = isPreset(saved?.model) ? saved.model : DEFAULT_MODEL;
  return {
    name, model,
    college: String(saved?.college || '水利水电学院').slice(0, 12),
    major: String(saved?.major || '智慧水利').slice(0, 14),
    quote: String(saved?.quote || '').slice(0, 24)
  };
}

export function saveProfile(profile) {
  const prev = loadProfile();
  const clean = {
    name: String(profile.name || '').trim().slice(0, 10) || prev.name || randomName(),
    model: isPreset(profile.model) ? profile.model : prev.model,
    college: String(profile.college ?? prev.college).slice(0, 12),
    major: String(profile.major ?? prev.major).slice(0, 14),
    quote: String(profile.quote ?? prev.quote).slice(0, 24)
  };
  try { localStorage.setItem(KEY, JSON.stringify(clean)); } catch { /* 隐私模式 */ }
  return clean;
}

export function hasProfile() {
  try { return Boolean(JSON.parse(localStorage.getItem(KEY) || 'null')?.name); } catch { return false; }
}

function randomName() {
  return `路过的${Math.floor(Math.random() * 90 + 10)}`;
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
        <h2>${first ? '先给自己起个名字' : '换个样子'}</h2>
        <p class="appearance-note">昵称和形象会显示给同一时间在线的人。随时能改。</p>
        <div class="appearance-main">
          <canvas class="appearance-preview"></canvas>
          <div class="appearance-side">
            <label class="appearance-field">昵称
              <input maxlength="10" autocomplete="off" spellcheck="false" value="">
            </label>
            <div class="appearance-grid">
              ${PRESETS.map(p => `<button type="button" class="appearance-item" data-model="${p.id}">
                <span class="appearance-dot" style="--tone:#${p.color.toString(16).padStart(6, '0')}"></span>
                <span>${p.label}</span>
              </button>`).join('')}
            </div>
          </div>
        </div>
        <footer class="appearance-actions">
          <button type="button" class="ghost" data-act="random">换个名字</button>
          ${first ? '' : '<button type="button" class="ghost" data-act="cancel">取消</button>'}
          <button type="button" class="primary" data-act="ok">就这个</button>
        </footer>
      </div>`;
    document.body.appendChild(gate);
    const style = document.getElementById('appearance-style') || document.createElement('style');
    style.id = 'appearance-style';
    style.textContent = `
      .appearance-gate{position:fixed;inset:0;z-index:90;display:grid;place-items:center;padding:18px;background:rgba(12,18,24,.62);backdrop-filter:blur(6px);font:14px/1.5 system-ui,"PingFang SC",sans-serif;color:#eef3f6}
      .appearance-card{width:min(760px,100%);max-height:92vh;overflow:auto;background:linear-gradient(160deg,rgba(30,42,52,.97),rgba(20,28,36,.97));border:1px solid rgba(255,255,255,.14);border-radius:20px;padding:22px 22px 16px;box-shadow:0 24px 60px rgba(0,0,0,.45)}
      .appearance-card h2{margin:0 0 4px;font-size:19px;font-weight:600}
      .appearance-note{margin:0 0 16px;color:#a9b7c2;font-size:12.5px}
      .appearance-main{display:flex;gap:18px;align-items:stretch}
      .appearance-preview{width:220px;height:260px;flex:0 0 220px;border-radius:16px;background:radial-gradient(60% 60% at 50% 35%,rgba(120,150,170,.28),rgba(20,28,36,.1));border:1px solid rgba(255,255,255,.08)}
      .appearance-side{flex:1;min-width:0;display:flex;flex-direction:column;gap:12px}
      .appearance-field{display:flex;flex-direction:column;gap:6px;font-size:12.5px;color:#a9b7c2}
      .appearance-field input{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);border-radius:10px;color:#f2f6f8;padding:9px 11px;font:inherit;outline:none}
      .appearance-field input:focus{border-color:rgba(150,200,220,.7)}
      .appearance-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
      .appearance-item{display:flex;align-items:center;gap:7px;padding:8px 9px;border-radius:10px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);color:#dde7ec;font:12.5px/1.2 system-ui,sans-serif;cursor:pointer;text-align:left}
      .appearance-item[aria-pressed="true"]{border-color:#9ec8d8;background:rgba(158,200,216,.18);color:#fff}
      .appearance-dot{width:9px;height:9px;border-radius:50%;background:var(--tone);flex:0 0 9px}
      .appearance-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
      .appearance-actions button{border-radius:10px;padding:9px 18px;font:13px system-ui,sans-serif;cursor:pointer;border:1px solid transparent}
      .appearance-actions .ghost{background:transparent;border-color:rgba(255,255,255,.18);color:#c6d2da}
      .appearance-actions .primary{background:#dfe9ee;color:#1b2830;font-weight:600}
      @media (max-width:620px){
        .appearance-main{flex-direction:column}
        .appearance-preview{width:100%;height:190px;flex:none}
        .appearance-grid{grid-template-columns:repeat(2,1fr)}
      }`;
    if (!style.parentNode) document.head.appendChild(style);

    const input = gate.querySelector('input');
    const preview = createPreview(gate.querySelector('.appearance-preview'));
    input.value = profile.name;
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
      if (act === 'random') { input.value = randomName(); input.focus(); return; }
      if (act === 'cancel') { close(null); return; }
      if (act === 'ok') {
        const saved = saveProfile({ name: input.value, model: picked });
        onSave?.(saved);
        close(saved);
      }
    });
    gate.addEventListener('keydown', event => {
      if (event.key === 'Enter' && document.activeElement === input) gate.querySelector('[data-act="ok"]').click();
    });
    setTimeout(() => input.focus(), 80);
  });
}

export function ensureProfile({ onSave } = {}) {
  if (hasProfile()) return Promise.resolve(loadProfile());
  return openChooser({ first: true, onSave });
}
