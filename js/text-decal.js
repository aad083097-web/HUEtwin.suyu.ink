// 3D 墙面/地面贴字网格（编辑端与游戏端共用，确保 1:1 一致）
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);

/** 根据贴字参数绘制透明背景画布，返回画布与米制尺寸 */
function drawTextDecal(point) {
  const raw = String(point.text || point.name || '校园回声').trim() || '校园回声';
  const dir = point.direction === 'v' ? 'v' : 'h';
  const color = /^#[0-9a-fA-F]{6}$/.test(point.color || '') ? point.color : '#ffffff';
  const bg = ['dark', 'light'].includes(point.bg) ? point.bg : 'none';
  const fontSizeM = Math.max(0.3, Math.min(15, Number(point.fontSize) || 1.6));
  const scale = Math.max(0.1, Math.min(10, Number(point.scale) || 1));
  const ax = Math.max(0.2, Math.min(5, Number(point.aspectX) || 1));
  const ay = Math.max(0.2, Math.min(5, Number(point.aspectY) || 1));

  const lines = dir === 'v'
    ? [...raw.replace(/\n+/g, '')]
    : raw.split(/\r?\n/);

  const px = 128;
  const padX = bg === 'none' ? 28 : 48;
  const padY = bg === 'none' ? 24 : 40;
  const lineH = Math.round(px * 1.18);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const fontStr = `700 ${px}px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif`;
  ctx.font = fontStr;
  let maxW = px;
  for (const line of lines) maxW = Math.max(maxW, ctx.measureText(line).width);
  const w = Math.min(2048, Math.max(128, Math.ceil(maxW + padX * 2)));
  const h = Math.min(2048, Math.max(128, Math.ceil(lines.length * lineH + padY * 2)));
  canvas.width = w;
  canvas.height = h;

  ctx.clearRect(0, 0, w, h);
  if (bg !== 'none') {
    const r = Math.min(36, Math.min(w, h) * 0.16);
    ctx.fillStyle = bg === 'dark' ? 'rgba(24, 22, 20, 0.78)' : 'rgba(255, 252, 245, 0.90)';
    ctx.beginPath();
    ctx.roundRect(4, 4, w - 8, h - 8, r);
    ctx.fill();
  }
  ctx.font = fontStr;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (bg === 'none') {
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
  }
  ctx.fillStyle = color;
  const startY = padY + lineH * 0.5;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], w / 2, startY + i * lineH);
  }

  const worldH = (h / px) * fontSizeM * 0.72;
  const worldW = worldH * (w / h);
  return { canvas, w, h, worldW, worldH, name: raw.slice(0, 12) };
}

/** 根据贴字参数生成带透明背景的 CanvasTexture 平面 */
export function createTextDecalMesh(point) {
  const { canvas, w, h, worldW, worldH, name } = drawTextDecal(point);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  const geo = new THREE.PlaneGeometry(worldW, worldH);
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;

  const group = new THREE.Group();
  group.name = `贴字 · ${name}`;
  group.add(mesh);
  applyTextDecalTransform(group, point);
  return group;
}

/**
 * 把一批投放贴字合成到 1~2 张图集里，共用一份透明材质和一次绘制；
 * 几何体坐标与 createTextDecalMesh 的 group 等价（直接加到 staticContent）。
 */
export function createTextDecalBatch(points, { pageWidth = 2048, pageHeight = 4096 } = {}) {
  if (!points?.length) return [];
  const items = points.map(point => {
    const info = drawTextDecal(point);
    const probe = new THREE.Group();
    applyTextDecalTransform(probe, point);
    probe.updateMatrix();
    return { ...info, matrix: probe.matrix.clone() };
  });
  const pages = [];
  const newPage = () => ({ items: [], x: 0, y: 0, rowH: 0, w: 0, h: 0 });
  for (const item of items) {
    let page = pages[pages.length - 1];
    if (!page) page = pages[pages.length] = newPage();
    if (page.x + item.w > pageWidth) {
      page.x = 0;
      page.y += page.rowH;
      page.rowH = 0;
    }
    if (page.y + item.h > pageHeight) {
      page = pages[pages.length] = newPage();
    }
    page.items.push({ ...item, ox: page.x, oy: page.y });
    page.x += item.w;
    page.rowH = Math.max(page.rowH, item.h);
    page.w = Math.max(page.w, page.x);
    page.h = Math.max(page.h, page.y + item.h);
  }
  const groups = [];
  for (const page of pages) {
    const width = Math.max(1, Math.ceil(page.w));
    const height = Math.max(1, Math.ceil(page.h));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const geometries = [];
    for (const item of page.items) {
      ctx.drawImage(item.canvas, item.ox, item.oy);
      const geometry = new THREE.PlaneGeometry(item.worldW, item.worldH);
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i), v = uv.getY(i);
        uv.setXY(i, (item.ox + u * item.w) / width, 1 - (item.oy + (1 - v) * item.h) / height);
      }
      uv.needsUpdate = true;
      geometry.applyMatrix4(item.matrix);
      geometries.push(geometry);
    }
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(merged, material);
    mesh.renderOrder = 5;
    const group = new THREE.Group();
    group.name = `贴字批量 · ${page.items.length}`;
    group.add(mesh);
    groups.push(group);
  }
  return groups;
}

export function applyTextDecalTransform(group, point, fallbackGround = 0) {
  const nx = Number.isFinite(point.nx) ? point.nx : 0;
  const ny = Number.isFinite(point.ny) ? point.ny : 1;
  const nz = Number.isFinite(point.nz) ? point.nz : 0;
  const normal = new THREE.Vector3(nx, ny, nz);
  if (normal.lengthSq() < 1e-4) normal.set(0, 1, 0);
  else normal.normalize();

  const y = Number.isFinite(point.y) ? point.y : fallbackGround;
  const yOff = Number.isFinite(point.yOffset) ? point.yOffset : 0;
  // 沿法线微抬 4cm，杜绝与墙面或地面穿模闪烁
  group.position.set(
    point.x + normal.x * 0.04,
    y + yOff + normal.y * 0.04,
    point.z + normal.z * 0.04,
  );

  // 对齐到贴附平面的法线，并叠加 bearing 平面内旋转
  const q = new THREE.Quaternion().setFromUnitVectors(FWD, normal);
  if (Math.abs(normal.y) > 0.92) {
    // 水平地面：默认让字朝北可正读，再按 bearing 旋转
    const flat = new THREE.Euler(-Math.PI / 2, 0, -THREE.MathUtils.degToRad(Number(point.bearing) || 0), 'YXZ');
    group.quaternion.setFromEuler(flat);
  } else {
    // 竖直/斜墙面：保持字竖直向上不歪斜，再叠加 bearing 绕法线微调
    const right = new THREE.Vector3().crossVectors(UP, normal).normalize();
    const trueUp = new THREE.Vector3().crossVectors(normal, right).normalize();
    const basis = new THREE.Matrix4().makeBasis(right, trueUp, normal);
    q.setFromRotationMatrix(basis);
    const spin = new THREE.Quaternion().setFromAxisAngle(FWD, -THREE.MathUtils.degToRad(Number(point.bearing) || 0));
    group.quaternion.copy(q).multiply(spin);
  }

  const sc = Math.max(0.1, Math.min(10, Number(point.scale) || 1));
  const ax = Math.max(0.2, Math.min(5, Number(point.aspectX) || 1));
  const ay = Math.max(0.2, Math.min(5, Number(point.aspectY) || 1));
  group.scale.set(sc * ax, sc * ay, sc);
}
