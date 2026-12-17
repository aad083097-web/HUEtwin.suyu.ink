// 校园回声 · 世界内文字（屏幕空间）
// 原来所有名字/牌子都是把文字画进 canvas 再当贴图贴到 3D 里：走近了就是一团糊字，
// 而且字号是「世界尺寸」，远近差别大、缩放还会再糊一次。这里改成真正的 DOM 文字：
// 每一帧把锚点投影到屏幕上，直接用浏览器字体渲染 —— 永远是矢量、永远不糊，字号按距离自动适配。
import * as T from 'three';

const labels = new Set();
let layer = null;
let camera = null;
let canvasEl = null;
let lineBlocked;
const anchor = new T.Vector3();
const projected = new T.Vector3();

function ensureLayer() {
  if (layer?.isConnected) return layer;
  layer = document.createElement('div');
  layer.className = 'echo-screen-labels';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  return layer;
}

/** 挂上相机后开始每帧投影。重复调用安全。 */
export function attachScreenLabels(cam, canvas, blocked) {
  lineBlocked = blocked;
  camera = cam;
  if (canvas) canvasEl = canvas;
  ensureLayer();
  return camera;
}

/**
 * 由渲染循环在每次 draw 之后调用。
 * 注意必须把「这一帧真正渲染用的相机」传进来：游戏里渲染用的常常不是主相机，
 * 而是 viewCamera()（对话镜头 dialogueCamera / 巡游镜头 / 自由镜头），
 * 用错相机投影出来的字就会整体偏出去（名字飘到草地上那种）。
 */
export function syncScreenLabels(renderCamera) {
  if (renderCamera) camera = renderCamera;
  paint();
}

/**
 * 把一个 3D 物体变成「屏幕上的一行字」。
 * object 仍然是个 Object3D：照常 add 到父节点、改 position，字会跟着走。
 */
export function trackWorldLabel(object, {
  text = '', sub = '', compact = false, textOnly = false, color = '',
  height = 0, className = '', sizeScale = 1, lines = false,
} = {}) {
  const el = document.createElement('span');
  el.className = 'echo-world-label'
    + (textOnly ? ' is-text' : '')
    + (compact ? ' is-compact' : '')
    + (className ? ' ' + className : '');
  // sub：第二行小字（头顶名牌把称号放在昵称下面），两行分别用 span 承载。
  // lines=true 表示即使一开始没有称号也先建好两行结构，之后戴称号能直接落到第二行。
  let nameEl = null, subEl = null;
  if (sub || lines) {
    nameEl = document.createElement('span');
    nameEl.className = 'echo-world-label__name';
    subEl = document.createElement('span');
    subEl.className = 'echo-world-label__sub';
    nameEl.textContent = text;
    subEl.textContent = sub;
    if (!sub) subEl.style.display = 'none';
    el.append(nameEl, subEl);
  } else {
    el.textContent = text;
  }
  if (color) el.style.setProperty('--label-color', color);
  ensureLayer().append(el);
  object.userData.worldLabel = {
    el, text, sub, nameEl, subEl, compact, textOnly, color, sizeScale,
    hidden: false, x: -999, y: -999, size: 0,
  };
  labels.add(object);
  if (height) object.position.y = height;
  return object;
}

export function setWorldLabelText(object, text) {
  const label = object?.userData?.worldLabel;
  if (!label || label.text === text) return;
  label.text = text;
  if (label.nameEl) {
    if (text) label.nameEl.textContent = text;
    // 名字没了就把第一行收掉（称号自己还在的话继续显示）
    if (label.subEl) label.nameEl.style.display = text ? '' : 'none';
  } else {
    label.el.textContent = text;
  }
}

/** 两行文字（第一行名字、第二行称号）。不支持副行的老牌子自动退化成「名字 · 称号」 */
export function setWorldLabelLines(object, text, sub) {
  const label = object?.userData?.worldLabel;
  if (!label) return;
  text = String(text ?? '');
  sub = String(sub ?? '');
  if (!label.nameEl) {
    setWorldLabelText(object, sub ? [text, sub].filter(Boolean).join(' · ') : text);
    return;
  }
  if (label.text !== text) {
    label.text = text;
    label.nameEl.textContent = text;
    label.nameEl.style.display = text ? '' : 'none';
  }
  if (label.sub !== sub) {
    label.sub = sub;
    label.subEl.textContent = sub;
    label.subEl.style.display = sub ? '' : 'none';
  }
}

/** 给副行（称号）单独上色；传空字符串恢复默认 */
export function setWorldLabelSubColor(object, color) {
  const label = object?.userData?.worldLabel;
  if (!label || !label.subEl) return;
  const next = color || '';
  if (label.subColor === next) return;
  label.subColor = next;
  if (next) label.subEl.style.color = next;
  else label.subEl.style.removeProperty('color');
}

export function setWorldLabelColor(object, color) {
  const label = object?.userData?.worldLabel;
  if (!label || label.color === color) return;
  label.color = color;
  if (color) label.el.style.setProperty('--label-color', color);
  else label.el.style.removeProperty('--label-color');
}

export function setWorldLabelVisible(object, visible) {
  const label = object?.userData?.worldLabel;
  if (!label) return;
  label.hidden = !visible;
}

/** 物体从场景里摘掉时把 DOM 一起收走，别留一堆隐形文字 */
export function releaseWorldLabel(object) {
  const label = object?.userData?.worldLabel;
  if (!label) return;
  labels.delete(object);
  label.el.remove();
  delete object.userData.worldLabel;
}

function visibleInScene(object) {
  for (let node = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

function paint() {
  if (!camera || !labels.size) return;
  const cam = camera;
  // 屏幕映射一律按画布的实际矩形来算：画布可能不是整窗（有留白、被容器裁切、
  // 或在高 DPI 下 CSS 尺寸与窗口不一致），按 innerWidth/innerHeight 算会整体偏出去。
  const rect = canvasEl?.getBoundingClientRect?.();
  const width = rect && rect.width ? rect.width : (window.innerWidth || 1200);
  const height = rect && rect.height ? rect.height : (window.innerHeight || 800);
  const left = rect ? rect.left : 0;
  const top = rect ? rect.top : 0;
  for (const object of labels) {
    const label = object.userData.worldLabel;
    if (!label) continue;
    if (label.hidden || !object.parent || !visibleInScene(object)) {
      if (label.el.style.display !== 'none') label.el.style.display = 'none';
      continue;
    }
    object.getWorldPosition(anchor);
    // 名牌离得远的直接不画，屏幕上也就不会堆一片字
    const distance = cam.position.distanceTo(anchor);
    if (distance > 34) {
      if (label.el.style.display !== 'none') label.el.style.display = 'none';
      continue;
    }
    projected.copy(anchor).project(cam);
    if (projected.z > 1 || projected.z < -1) {
      if (label.el.style.display !== 'none') label.el.style.display = 'none';
      continue;
    }
    const x = Math.round(left + (projected.x + 1) / 2 * width);
    const y = Math.round(top + (1 - projected.y) / 2 * height);
    // 跑到画面外的牌子直接不画：DOM 元素留在屏幕坐标外面会撑出滚动、也会拖慢合成
    if (x < left - 60 || y < top - 40 || x > left + width + 60 || y > top + height + 40) {
      if (label.el.style.display !== 'none') label.el.style.display = 'none';
      continue;
    }
    // 只给视野内的打卡柱检查视线，包含后台改名后重建的标签。
    if (object.parent.userData.stamp && lineBlocked?.(cam.position, anchor)) {
      if (label.el.style.display !== 'none') label.el.style.display = 'none';
      continue;
    }
    // 字号按距离适配：近了不糊一大片，远了也能看清，都落在 9~15.5px 这个可读区间
    const near = T.MathUtils.clamp(6.5 / Math.max(3, distance), .62, 1.2);
    const size = Math.round((label.compact ? 12.5 : 14) * near * (label.sizeScale || 1) * 10) / 10;
    if (label.el.style.display === 'none') label.el.style.display = '';
    if (Math.abs(label.x - x) > .4 || Math.abs(label.y - y) > .4) {
      label.x = x; label.y = y;
      label.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
    }
    if (label.size !== size) {
      label.size = size;
      label.el.style.fontSize = size + 'px';
      label.el.style.setProperty('--label-size', size + 'px');
    }
    // 远的淡一点，画面不吵
    const opacity = T.MathUtils.clamp(1.15 - distance / 32, .35, 1);
    if (label.el.style.opacity !== String(opacity)) label.el.style.opacity = String(opacity);
  }
}
