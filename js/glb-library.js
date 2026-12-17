// GLB 模型库（admin-glb.html 的控制层）
// 一件事：把 .glb 拖进来 → 浏览器里压一遍 → 传上去 → 能预览、能改名、能删。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ACTIVITY_PROP_DEFAULTS } from './echo/campus-activities-data.mjs';
import { compressGlb, parseGlb } from './glb-compress.js';

const TOKEN_KEY = 'echo-story-token';
const API = new URL('./echo-api/content/admin', location.href).href;
const MODEL_BASE = new URL('./echo-api/content/models/', location.href).href;

const $ = selector => document.querySelector(selector);
const on = (node, type, handler) => node?.addEventListener(type, handler);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const mb = bytes => `${(bytes / 1048576).toFixed(bytes >= 10485760 ? 0 : 1)} MB`;
const kb = bytes => (bytes >= 1048576 ? mb(bytes) : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const state = {
  token: localStorage.getItem(TOKEN_KEY) || '',
  models: [],
  limit: 32 * 1024 * 1024,
  thumbs: new Map(),   // id -> dataURL
  dirty: false,
};

let toastTimer = 0;
function toast(text) {
  const box = $('#toast');
  box.textContent = text;
  box.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('on'), 2600);
}
const setStatus = text => { $('#status').textContent = text; };

// ---------- 接口 ----------
async function call(path = '', method = 'GET', body) {
  const response = await fetch(API + path, {
    method,
    headers: { 'x-admin-token': state.token, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (response.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    state.token = '';
    $('#gate').hidden = false;
    throw new Error('口令不对或已失效');
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || '请求失败');
  return payload;
}

async function loadModels() {
  const data = await call('/models');
  state.limit = data.limit ?? state.limit;
  state.models = data.models ?? [];
  $('#limitHint').textContent = `单个文件上限 ${mb(state.limit)}`;
  renderGrid();
}

// ---------- 三维预览 / 缩略图 ----------
const viewer = {
  renderer: null, scene: null, camera: null, root: null, controls: null, raf: 0,
  ensure() {
    if (this.renderer) return this.renderer;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setClearAlpha(0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8f7c, 2.1));
    const key = new THREE.DirectionalLight(0xfff6e6, 2.4);
    key.position.set(3, 6, 4);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 1.1);
    fill.position.set(-5, 2, -4);
    this.scene.add(fill);
    this.camera = new THREE.PerspectiveCamera(38, 4 / 3, 0.01, 5000);
    return this.renderer;
  },
  async attach(buffer) {
    this.ensure();
    this.detach();
    const gltf = await new GLTFLoader().parseAsync(buffer, '');
    const root = gltf.scene;
    root.traverse(node => {
      if (!node.isMesh) return;
      node.castShadow = false;
      node.receiveShadow = false;
      if (node.material) {
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of materials) material.side = THREE.DoubleSide;
      }
    });
    this.scene.add(root);
    this.root = root;
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z) || 1;
    this.camera.near = span / 500;
    this.camera.far = span * 60;
    this.camera.updateProjectionMatrix();
    return { box, size, center, span };
  },
  frame(box, size, center, span, aspect = 4 / 3) {
    const vFov = Math.min(52, this.camera.fov) * Math.PI / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.2, aspect));
    const distance = Math.max((span * 0.5) / Math.tan(vFov / 2), (span * 0.5) / Math.tan(hFov / 2)) * 1.16;
    const direction = new THREE.Vector3(0.62, 0.5, 0.72).normalize();
    this.camera.aspect = aspect;
    this.camera.position.copy(center).addScaledVector(direction, distance);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(center);
  },
  aspect(ratio) {
    this.camera.aspect = ratio;
    this.camera.updateProjectionMatrix();
  },
  detach() {
    if (!this.root) return;
    this.scene.remove(this.root);
    this.root.traverse(node => {
      node.geometry?.dispose?.();
      const materials = node.material ? (Array.isArray(node.material) ? node.material : [node.material]) : [];
      for (const material of materials) {
        for (const value of Object.values(material)) value?.isTexture && value.dispose();
        material.dispose?.();
      }
    });
    this.root = null;
  },
};

const thumbQueue = [];
let thumbRunning = false;

function queueThumb(model) {
  if (state.thumbs.has(model.id) || thumbQueue.some(item => item.id === model.id)) return;
  thumbQueue.push(model);
  void runThumbQueue();
}

async function runThumbQueue() {
  if (thumbRunning) return;
  thumbRunning = true;
  try {
    while (thumbQueue.length) {
      const model = thumbQueue.shift();
      try {
        const response = await fetch(MODEL_BASE + model.id);
        if (!response.ok) throw new Error('模型取不回来');
        const buffer = await response.arrayBuffer();
        const { box, size, center, span } = await viewer.attach(buffer);
        const renderer = viewer.ensure();
        renderer.setSize(384, 288, false);
        viewer.frame(box, size, center, span, 4 / 3);
        renderer.render(viewer.scene, viewer.camera);
        state.thumbs.set(model.id, renderer.domElement.toDataURL('image/webp', 0.86));
        viewer.detach();
        paintThumb(model.id);
      } catch (error) {
        state.thumbs.set(model.id, '');
        paintThumb(model.id);
        console.warn('[GLB 库] 缩略图失败', model.id, error);
      }
    }
  } finally {
    thumbRunning = false;
  }
}

function paintThumb(id) {
  const host = document.querySelector(`.thumb[data-id="${id}"] .media`);
  if (!host) return;
  const data = state.thumbs.get(id);
  if (data === undefined) return;
  host.replaceChildren();
  if (!data) { host.append(el('span', 'waiting', '预览生成失败')); return; }
  const image = new Image();
  image.src = data;
  image.alt = '预览';
  host.append(image);
}

// ---------- 列表 ----------
function renderGrid() {
  const grid = $('#grid');
  const list = state.models;
  $('#empty').hidden = list.length > 0;
  const totalBytes = list.reduce((sum, model) => sum + (model.bytes || 0), 0);
  $('#total').textContent = list.length ? `${list.length} 个模型 · 共 ${mb(totalBytes)}` : '';
  $('#stat').textContent = list.length ? `${list.length} 个模型` : '模型库是空的';

  grid.replaceChildren(...list.map(model => {
    const card = el('div', 'card');
    const thumb = el('div', 'thumb');
    thumb.dataset.id = model.id;
    thumb.title = '点开看三维预览';
    const media = el('div', 'media');
    thumb.append(media);
    const cached = state.thumbs.get(model.id);
    if (cached) {
      const image = new Image();
      image.src = cached;
      media.append(image);
    } else {
      media.append(el('span', 'waiting', '生成预览…'));
      queueThumb(model);
    }
    on(thumb, 'click', () => openPreview(model));

    const badge = el('span', `badge${model.used ? ' saved' : ''}`, model.used ? '投放在用' : `${model.size ?? 2} m`);
    thumb.append(badge);

    const body = el('div', 'body');
    const name = el('div', 'name', model.name || '未命名');
    name.title = model.name || '';
    const meta = model.meta ?? {};
    const metaLine = el('div', 'meta',
      `${kb(model.bytes)}${model.original ? ` · 原 ${kb(model.original)}` : ''}`);
    const detail = el('div', 'meta',
      `${meta.triangles ? `${meta.triangles.toLocaleString()} 面` : '—'} · ${meta.images ?? 0} 贴图 · ${meta.materials ?? 0} 材质`);

    const row = el('div', 'row');
    const sizeInput = el('input');
    sizeInput.type = 'number';
    sizeInput.min = '0.1';
    sizeInput.max = '30';
    sizeInput.step = '0.1';
    sizeInput.value = String(model.size ?? 2);
    sizeInput.title = '实际尺寸（米）';
    on(sizeInput, 'change', () => changeSize(model, sizeInput));
    const rename = el('button', 'btn mini', '改名');
    on(rename, 'click', () => renameModel(model, name, card));
    row.append(sizeInput, rename);

    const actions = el('div', 'row');
    const preview = el('button', 'btn mini', '预览');
    on(preview, 'click', () => openPreview(model));
    const copy = el('button', 'btn mini', '复制 ID');
    on(copy, 'click', async () => {
      try { await navigator.clipboard.writeText(model.id); toast('模型 ID 已复制'); }
      catch { toast(model.id); }
    });
    const remove = el('button', 'btn mini danger', '删除');
    on(remove, 'click', () => deleteModel(model));
    actions.append(preview, copy, remove);

    body.append(name, metaLine, detail, row, actions);
    card.append(thumb, body);
    return card;
  }));
}

function renameModel(model, nameNode, card) {
  const input = el('input');
  input.value = model.name ?? '';
  input.maxLength = 48;
  nameNode.replaceWith(input);
  input.focus();
  input.select();
  const commit = async () => {
    const value = input.value.trim().slice(0, 48);
    if (!value || value === model.name) { finish(); return; }
    try {
      const updated = await call(`/models/${model.id}`, 'PATCH', { name: value });
      model.name = updated.name;
      const label = el('div', 'name', model.name);
      label.title = model.name;
      input.replaceWith(label);
      toast('名字改好了');
    } catch (error) {
      toast(error.message);
      finish();
    }
  };
  const finish = () => {
    if (!input.isConnected) return;
    const label = el('div', 'name', model.name || '未命名');
    label.title = model.name || '';
    input.replaceWith(label);
  };
  on(input, 'blur', commit);
  on(input, 'keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
    if (event.key === 'Escape') { input.value = model.name ?? ''; finish(); }
  });
  void card;
}

async function changeSize(model, input) {
  const value = Number(input.value);
  if (!(value >= 0.1 && value <= 30)) { input.value = String(model.size ?? 2); return; }
  if (value === model.size) return;
  try {
    const updated = await call(`/models/${model.id}`, 'PATCH', { size: value });
    model.size = updated.size;
    toast(`尺寸改成 ${updated.size} m`);
    const badge = document.querySelector(`.thumb[data-id="${model.id}"] .badge`);
    if (badge && !model.used) badge.textContent = `${updated.size} m`;
  } catch (error) {
    toast(error.message);
    input.value = String(model.size ?? 2);
  }
}

async function deleteModel(model) {
  if (model.used) { toast('这个模型还在投放清单里用着，先去地图上删掉'); return; }
  if (!confirm(`删掉「${model.name}」？删了就找不回来了。`)) return;
  try {
    await call(`/models/${model.id}`, 'DELETE');
    state.models = state.models.filter(item => item.id !== model.id);
    state.thumbs.delete(model.id);
    renderGrid();
    toast('已删除');
  } catch (error) {
    toast(error.message);
  }
}

// ---------- 大图预览 ----------
let previewControls = null;
let previewLoop = 0;
let previewResize = null;

async function openPreview(model) {
  $('#modal').hidden = false;
  $('#modalName').textContent = model.name || '预览';
  const meta = model.meta ?? {};
  $('#modalMeta').textContent = `${kb(model.bytes)} · ${meta.triangles?.toLocaleString() ?? '—'} 面 · ${meta.meshes ?? '—'} 网格`;
  $('#modalTip').textContent = meta.bounds
    ? `模型原始包围盒 ${meta.bounds.size.map(value => value.toFixed(2)).join(' × ')}（导出单位）`
    : '';
  try {
    const response = await fetch(MODEL_BASE + model.id);
    if (!response.ok) throw new Error('模型取不回来');
    const buffer = await response.arrayBuffer();
    const { box, size, center, span } = await viewer.attach(buffer);
    const renderer = viewer.ensure();
    const host = $('#viewer');
    if (previewResize) window.removeEventListener('resize', previewResize);
    host.querySelector('canvas')?.remove();
    host.append(renderer.domElement);
    const resize = () => {
      const rect = host.getBoundingClientRect();
      renderer.setSize(Math.max(120, rect.width), Math.max(120, rect.height), false);
      // 只改宽高比，别把用户拖好的视角拽回去
      viewer.aspect(rect.width / Math.max(1, rect.height));
    };
    previewResize = resize;
    resize();
    viewer.frame(box, size, center, span, $('#viewer').getBoundingClientRect().width / Math.max(1, $('#viewer').getBoundingClientRect().height));
    on(window, 'resize', resize);

    previewControls?.dispose();
    previewControls = new OrbitControls(viewer.camera, renderer.domElement);
    previewControls.enableDamping = true;
    previewControls.dampingFactor = 0.08;
    previewControls.target.copy(center);
    previewControls.update();

    cancelAnimationFrame(previewLoop);
    const tick = () => {
      previewLoop = requestAnimationFrame(tick);
      previewControls?.update();
      renderer.render(viewer.scene, viewer.camera);
    };
    tick();
  } catch (error) {
    $('#modalTip').textContent = error.message;
  }
}

function closePreview() {
  cancelAnimationFrame(previewLoop);
  previewLoop = 0;
  previewControls?.dispose();
  previewControls = null;
  if (previewResize) { window.removeEventListener('resize', previewResize); previewResize = null; }
  $('#modal').hidden = true;
  viewer.detach();
}

// ---------- 压缩 + 上传 ----------
let worker = null;
let workerSeq = 0;
const workerPending = new Map();

function ensureWorker() {
  if (worker) return worker;
  if (typeof Worker !== 'function') return null;
  try {
    worker = new Worker(new URL('./glb-compress-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = event => {
      const pending = workerPending.get(event.data?.id);
      if (!pending) return;
      workerPending.delete(event.data.id);
      if (event.data.ok) pending.resolve({ data: event.data.data, report: event.data.report });
      else pending.reject(new Error(event.data.error));
    };
    worker.onerror = event => {
      for (const pending of workerPending.values()) pending.reject(new Error(event.message || '压缩线程挂了'));
      workerPending.clear();
      worker?.terminate();
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

function compressInWorker(buffer, options) {
  const instance = ensureWorker();
  if (!instance) return compressGlb(buffer, options);
  const id = ++workerSeq;
  return new Promise((resolve, reject) => {
    workerPending.set(id, { resolve, reject });
    instance.postMessage({ id, buffer, options }, [buffer]);
  });
}

function compressionOptions() {
  return {
    maxTexture: Number($('#maxTexture').value) || 1024,
    quality: Number($('#quality').value) || 0.82,
    dropTangent: $('#dropTangent').checked,
    keepTextures: false,
  };
}

function queueRow(file) {
  const row = el('div', 'qi');
  row.innerHTML = '';
  const name = el('div', 'name', file.name);
  const stateLabel = el('div', 'state', '等待中');
  const sub = el('div', 'sub', kb(file.size));
  const line = el('div', 'bar-line');
  const fill = el('i');
  line.append(fill);
  row.append(name, stateLabel, sub, line);
  $('#queue').append(row);
  return {
    row,
    set(text, tone = '') { stateLabel.textContent = text; stateLabel.className = `state ${tone}`; },
    detail(text) { sub.textContent = text; },
    progress(ratio) { fill.style.width = `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`; },
    finish(tone) {
      stateLabel.className = `state ${tone}`;
      fill.style.background = tone === 'err' ? 'var(--down)' : tone === 'ok' ? 'var(--ok)' : 'var(--gold)';
    },
  };
}

function boundsSize(buffer) {
  try {
    const json = parseGlb(buffer).json;
    let max = 0;
    for (const mesh of json.meshes ?? []) {
      for (const primitive of mesh.primitives ?? []) {
        const accessor = json.accessors?.[primitive.attributes?.POSITION];
        if (!accessor?.min || !accessor?.max) continue;
        for (let axis = 0; axis < 3; axis++) {
          max = Math.max(max, accessor.max[axis] - accessor.min[axis]);
        }
      }
    }
    return max;
  } catch {
    return 0;
  }
}

async function handleFile(file, row) {
  if (!/\.glb$/i.test(file.name)) throw new Error('只收 .glb 文件');
  if (file.size > state.limit) {
    throw new Error(`文件 ${mb(file.size)}，超过上限 ${mb(state.limit)}，先在 Blender 里简化一下`);
  }
  row.set('读取中…');
  const original = await file.arrayBuffer();
  const originalBytes = original.byteLength;

  let payload = new Uint8Array(originalBytes);
  let note = '';
  if (!$('#skipCompress').checked) {
    row.set('压缩中…');
    try {
      const result = await compressInWorker(original, compressionOptions());
      payload = result.data;
      const saved = 1 - result.report.after / result.report.before;
      note = saved > 0.005
        ? `压掉 ${Math.round(saved * 100)}%（贴图 ${mb(result.report.images.before)} → ${mb(result.report.images.after)}）`
        : '已经挺小了，压不动';
    } catch (error) {
      throw new Error(`压缩失败：${error.message}`);
    }
  } else {
    note = '未压缩';
  }

  // 压完还超上限，就别传了
  if (payload.byteLength > state.limit) {
    throw new Error(`压完还有 ${mb(payload.byteLength)}，超过 ${mb(state.limit)} 上限`);
  }

  const span = boundsSize(payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength));
  const autoSize = $('#autoSize').checked && span >= 0.1 && span <= 30;
  const size = autoSize ? Math.round(span * 10) / 10 : 2;
  const name = file.name.replace(/\.glb$/i, '').slice(0, 48) || '模型';

  row.set('上传中…');
  row.detail(`${kb(originalBytes)} → ${kb(payload.byteLength)}${note ? ` · ${note}` : ''}`);

  const url = new URL(`${API}/model`);
  url.searchParams.set('name', name);
  url.searchParams.set('size', String(size));
  url.searchParams.set('source', file.name);
  url.searchParams.set('original', String(originalBytes));

  const blob = new Blob([payload], { type: 'model/gltf-binary' });
  const result = await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url.href);
    xhr.setRequestHeader('x-admin-token', state.token);
    xhr.setRequestHeader('content-type', 'model/gltf-binary');
    xhr.timeout = 300000;
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) row.progress(event.loaded / event.total);
    };
    xhr.onload = () => {
      let payloadJson = null;
      try { payloadJson = JSON.parse(xhr.responseText); } catch { /* 不是 JSON */ }
      if (xhr.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        state.token = '';
        $('#gate').hidden = false;
        reject(new Error('口令失效了'));
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(payloadJson ?? {});
      else if (xhr.status === 413) reject(new Error('服务器说文件太大（nginx 那一关就拒了）'));
      else reject(new Error(payloadJson?.error || `上传失败（HTTP ${xhr.status}）`));
    };
    xhr.onerror = () => reject(new Error('网络中断，检查一下连接'));
    xhr.ontimeout = () => reject(new Error('上传超时，网太慢或者文件太大'));
    xhr.send(blob);
  });

  row.progress(1);
  row.detail(`${kb(originalBytes)} → ${kb(payload.byteLength)}${note ? ` · ${note}` : ''}`);
  row.set('完成', 'ok');
  row.finish('ok');
  return result;
}

const queue = [];
let working = false;

async function runQueue() {
  if (working) return;
  working = true;
  try {
    while (queue.length) {
      const job = queue.shift();
      try {
        await handleFile(job.file, job.row);
        setStatus(`已入库：${job.file.name}`);
      } catch (error) {
        job.row.set(error.message, 'err');
        job.row.finish('err');
        setStatus(`${job.file.name} 失败：${error.message}`);
      }
    }
  } finally {
    working = false;
    await loadModels().catch(() => {});
    const rows = [...document.querySelectorAll('.qi')];
    // 成功的条目留一会儿再收，失败的留着让人看原因
    setTimeout(() => {
      for (const row of rows) if (row.querySelector('.state.ok')) row.remove();
    }, 4000);
  }
}

function enqueue(files) {
  const list = [...files].filter(file => file && file.size);
  if (!list.length) return;
  for (const file of list) {
    const row = queueRow(file);
    queue.push({ file, row });
  }
  setStatus(`排队 ${list.length} 个文件`);
  void runQueue();
}

// ---------- 启动 ----------
function wire() {
  on($('#pickBtn'), 'click', () => $('#fileInput').click());
  on($('#fileInput'), 'change', event => { enqueue(event.target.files); event.target.value = ''; });
  on($('#refreshBtn'), 'click', async () => {
    state.thumbs.clear();
    await loadModels().catch(error => toast(error.message));
    await loadActivityProps().catch(() => {});
    toast('已刷新');
  });

  const drop = $('#drop');
  const stop = event => { event.preventDefault(); event.stopPropagation(); };
  for (const type of ['dragenter', 'dragover']) on(drop, type, event => { stop(event); drop.classList.add('hot'); });
  for (const type of ['dragleave', 'drop']) on(drop, type, event => { stop(event); drop.classList.remove('hot'); });
  on(drop, 'drop', event => enqueue(event.dataTransfer?.files ?? []));
  on(window, 'dragover', stop);
  on(window, 'drop', stop);

  on($('#modalClose'), 'click', closePreview);
  on($('#modal'), 'click', event => { if (event.target === $('#modal')) closePreview(); });
  on(window, 'keydown', event => { if (event.key === 'Escape' && !$('#modal').hidden) closePreview(); });

  on($('#enterBtn'), 'click', async () => {
    const value = $('#tokenInput').value.trim();
    if (value.length < 4) { toast('口令看起来太短'); return; }
    state.token = value;
    localStorage.setItem(TOKEN_KEY, value);
    $('#gate').hidden = true;
    try { await loadModels(); await loadActivityProps().catch(() => {}); setStatus('就绪 · 拖几个 .glb 进来'); }
    catch (error) { toast(error.message); setStatus(error.message); }
  });
  on($('#tokenInput'), 'keydown', event => { if (event.key === 'Enter') $('#enterBtn').click(); });
}

// ---------- 内置校园活动与设施模型（位置 / 顶部介绍 / 名称颜色） ----------
let activityPropOverrides = {};

async function loadActivityProps() {
  const grid = $('#activityPropsGrid');
  if (!grid) return;
  try {
    const data = await call('/activity-props');
    activityPropOverrides = data?.props || {};
  } catch {
    activityPropOverrides = {};
  }
  renderActivityProps();
}

function renderActivityProps() {
  const grid = $('#activityPropsGrid');
  if (!grid) return;
  grid.innerHTML = '';
  for (const def of ACTIVITY_PROP_DEFAULTS) {
    const ov = activityPropOverrides[def.id] || {};
    const name = ov.name ?? def.name;
    const sub = ov.sub ?? def.sub;
    const color = ov.color ?? def.color;
    const x = Number.isFinite(ov.x) ? ov.x : def.x;
    const z = Number.isFinite(ov.z) ? ov.z : def.z;
    const yaw = Number.isFinite(ov.yaw) ? ov.yaw : def.yaw;
    const card = document.createElement('div');
    card.className = 'ap-card';
    card.innerHTML = `
      <div class="ap-card-head">
        <strong>${def.id}</strong>
        <em>${def.category}</em>
      </div>
      <div class="ap-row">
        <input type="text" data-ap-name maxlength="40" placeholder="顶部名称">
        <input type="color" data-ap-color title="顶部名称颜色">
      </div>
      <div class="ap-row" style="grid-template-columns:1fr">
        <input type="text" data-ap-sub maxlength="64" placeholder="顶部介绍文字">
      </div>
      <div class="ap-coords">
        <label>X 坐标<input type="number" step="0.5" data-ap-x></label>
        <label>Z 坐标<input type="number" step="0.5" data-ap-z></label>
        <label>朝向(弧度)<input type="number" step="0.1" data-ap-yaw></label>
      </div>
      <div class="ap-actions">
        <button type="button" class="btn mini" data-ap-reset>恢复默认</button>
        <button type="button" class="btn mini primary" data-ap-save>保存修改</button>
      </div>`;
    card.querySelector('[data-ap-name]').value = name;
    card.querySelector('[data-ap-sub]').value = sub;
    card.querySelector('[data-ap-color]').value = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#ffd43b';
    card.querySelector('[data-ap-x]').value = String(x);
    card.querySelector('[data-ap-z]').value = String(z);
    card.querySelector('[data-ap-yaw]').value = String(yaw);

    on(card.querySelector('[data-ap-save]'), 'click', async () => {
      const payload = {
        name: card.querySelector('[data-ap-name]').value.trim(),
        sub: card.querySelector('[data-ap-sub]').value.trim(),
        color: card.querySelector('[data-ap-color]').value,
        x: Number(card.querySelector('[data-ap-x]').value),
        z: Number(card.querySelector('[data-ap-z]').value),
        yaw: Number(card.querySelector('[data-ap-yaw]').value),
      };
      try {
        const saved = await call(`/activity-props/${def.id}`, 'PUT', payload);
        activityPropOverrides[def.id] = saved;
        toast(`已保存「${payload.name || def.name}」`);
      } catch (err) {
        toast(err.message);
      }
    });
    on(card.querySelector('[data-ap-reset]'), 'click', async () => {
      try {
        await call(`/activity-props/${def.id}`, 'DELETE');
        delete activityPropOverrides[def.id];
        renderActivityProps();
        toast(`已恢复「${def.name}」默认设置`);
      } catch (err) {
        toast(err.message);
      }
    });
    grid.append(card);
  }
}

wire();
// 支持 ?t=口令 直接进；方便从别处点链接过来
const urlToken = new URLSearchParams(location.search).get('t');
if (urlToken && urlToken.trim().length >= 4) {
  state.token = urlToken.trim();
  localStorage.setItem(TOKEN_KEY, state.token);
}
if (state.token) {
  loadModels().then(() => { loadActivityProps().catch(() => {}); setStatus('就绪 · 拖几个 .glb 进来'); }).catch(error => {
    setStatus(error.message);
    if (!state.token) return;
    toast(error.message);
  });
} else {
  $('#gate').hidden = false;
  renderActivityProps();
}
