import * as THREE from 'three';
import { fx } from './materialFx.js?v=20261217-jlu17';

// 生成一次树下漫射遮蔽图。远景树和手机流畅档不投实时阴影，仍能留住树根的接触阴影。
// 数据来自当前存档筛选和移动后的树列，模型文件与碰撞体保持原样。
export function bakeCanopyShade(model, rows, mobile) {
  if (!rows.length) return;
  const size = mobile ? 1024 : 2048;
  const area = new THREE.Box2(), pos = new THREE.Vector2();
  for (const [x,z] of rows) area.expandByPoint(pos.set(x,z));
  area.expandByScalar(14);
  const span = area.getSize(new THREE.Vector2());
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,size,size);
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 64;
  const brush = stamp.getContext('2d');
  const gradient = brush.createRadialGradient(32,32,0,32,32,32);
  gradient.addColorStop(0,'rgba(0,0,0,.83)');
  gradient.addColorStop(.48,'rgba(0,0,0,.53)');
  gradient.addColorStop(1,'rgba(0,0,0,0)');
  brush.fillStyle = gradient;
  brush.fillRect(0,0,64,64);
  ctx.scale(size/span.x,size/span.y);
  ctx.translate(-area.min.x,-area.min.y);
  for (const [x,z,,w] of rows) {
    const r = THREE.MathUtils.clamp((w || 5) * .86, 1.6, 12);
    ctx.drawImage(stamp,x-r,z-r,2*r,2*r);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  fx.uCanopyMap.value?.dispose();
  fx.uCanopyMap.value = texture;
  fx.uCanopyRect.value.set(model.position.x + area.min.x * model.scale.x,
    model.position.z + area.min.y * model.scale.z, span.x * model.scale.x, span.y * model.scale.z);
}
