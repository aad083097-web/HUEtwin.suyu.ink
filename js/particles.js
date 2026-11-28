// 粒子系统：雨 / 雪 / 落叶共用一套“对象池”思路
// - 每种粒子一次性分配固定容量的缓冲区，运行中不再创建/销毁对象
// - 粒子掉出体积底部就回到顶部复用（环绕），强度只改 drawRange（实际绘制数量）
// - 粒子坐标存在 [0,1) 单位立方体里。轨道相机：体积放在相机与观察点之间，边长随距离缩放。
//   第一人称漫游：观察点仍停在进入前的轨道目标上，沿用那套距离会把人留在盒子边缘，
//   雪花也会按几百米的体积放大。漫游改为以眼睛为中心的小体积，点精灵按眼高缩放。
import * as THREE from 'three';

// 校园归一化后 1 单位约 1.74 m。漫游体积边长约 48 单位（约 80 m），包住眼前的街道和树。
const WALK_VOLUME = 48;
// 屏幕上的点大小 ≈ size / 距离。轨道总览雪花约 2.5、距离上百，漫游里要在几米到十几米外看成同样的小雪点。
const WALK_SNOW_SIZE = 0.16;    // 约 28 cm 的软边雪花，亮核更小，近处不会铺满画面
const WALK_LEAF_SIZE = 0.22;    // 约 38 cm，落叶比雪花更大、也更有颜色
// 单位速度是按轨道大体积调的；漫游体积小得多，同样的单位速度会变成暴风。按体积比例放慢。
const WALK_MOTION = 0.42;

function spriteTexture(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const SNOW_TEX = () => spriteTexture((g) => {
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
});

const LEAF_TEX = () => spriteTexture((g) => {
  g.translate(32, 32); g.rotate(0.6);
  g.fillStyle = '#ffffff';
  g.beginPath(); g.ellipse(0, 0, 26, 12, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(-24, 0); g.lineTo(24, 0); g.stroke();
});

class Pool {
  constructor({ capacity, kind }) {
    this.capacity = capacity;
    this.kind = kind;
    this.intensity = 0;
    this.pos = new Float32Array(capacity * 3);          // 单位立方体内的位置
    this.vel = new Float32Array(capacity * 3);
    this.phase = new Float32Array(capacity);
    for (let i = 0; i < capacity; i++) {
      this.pos.set([Math.random(), Math.random(), Math.random()], i * 3);
      this.phase[i] = Math.random() * Math.PI * 2;
      const v = kind === 'rain' ? [0, -(0.9 + Math.random() * 0.4), 0]
        : kind === 'snow' ? [0, -(0.06 + Math.random() * 0.06), 0]
          : [0, -(0.05 + Math.random() * 0.05), 0];
      this.vel.set(v, i * 3);
    }

    const geo = new THREE.BufferGeometry();
    if (kind === 'rain') {
      this.verts = new Float32Array(capacity * 6);       // 每滴雨 = 一条线段（2 个顶点）
      geo.setAttribute('position', new THREE.BufferAttribute(this.verts, 3).setUsage(THREE.DynamicDrawUsage));
      this.material = new THREE.LineBasicMaterial({ color: '#b4c3d4', transparent: true, opacity: 0, depthWrite: false });
      this.object = new THREE.LineSegments(geo, this.material);
    } else {
      this.verts = new Float32Array(capacity * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(this.verts, 3).setUsage(THREE.DynamicDrawUsage));
      const opts = { size: 1, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true };
      if (kind === 'snow') {
        this.material = new THREE.PointsMaterial({ ...opts, map: SNOW_TEX(), color: '#ffffff' });
      } else {
        // 落叶：金黄 / 橙 / 红随机颜色
        const colors = new Float32Array(capacity * 3);
        const palette = ['#e0a02a', '#d9661f', '#b8401c', '#e8c24a'].map((c) => new THREE.Color(c));
        for (let i = 0; i < capacity; i++) palette[i % palette.length].toArray(colors, i * 3);
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        this.material = new THREE.PointsMaterial({ ...opts, map: LEAF_TEX(), vertexColors: true, alphaTest: 0.3 });
      }
      this.object = new THREE.Points(geo, this.material);
    }
    this.object.frustumCulled = false;
    this.object.visible = false;
    this.object.renderOrder = 2;
  }

  /** 体积跟着相机平移时，把局部坐标反向挪回去，粒子才留在世界里而不是粘在镜头上 */
  nudge(dx, dy, dz) {
    const { pos, capacity } = this;
    for (let i = 0; i < capacity; i++) {
      const k = i * 3;
      const x = pos[k] + dx, y = pos[k + 1] + dy, z = pos[k + 2] + dz;
      pos[k] = x - Math.floor(x);
      pos[k + 1] = y - Math.floor(y);
      pos[k + 2] = z - Math.floor(z);
    }
  }

  /** 更新：dt 秒，size = 体积边长（世界单位），wind = 单位立方体内的水平风速 */
  update(dt, t, size, wind, pointScale = 1, motion = 1) {
    const active = Math.floor(this.capacity * this.intensity);
    this.object.visible = active > 0;
    if (!active) return;
    const { pos, vel, phase, verts, kind } = this;
    const len = 0.025;                                   // 雨丝长度（单位立方体内）
    const step = dt * motion;
    for (let i = 0; i < active; i++) {
      const k = i * 3;
      let x = pos[k], y = pos[k + 1], z = pos[k + 2];
      let vx = wind.x, vz = wind.z;
      if (kind !== 'rain') {                               // 雪花 / 落叶左右摇摆
        const sway = kind === 'leaf' ? 0.05 : 0.02;
        vx += Math.sin(t * 1.3 + phase[i]) * sway;
        vz += Math.cos(t * 1.1 + phase[i] * 1.7) * sway;
      }
      x += vx * step; y += vel[k + 1] * step; z += vz * step;
      // 环绕复用：出界就从另一侧回来，不新建对象
      if (y < 0) y += 1;
      x -= Math.floor(x); z -= Math.floor(z);
      pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      if (kind === 'rain') {
        const j = i * 6;
        verts[j] = x; verts[j + 1] = y; verts[j + 2] = z;
        verts[j + 3] = x - wind.x * len; verts[j + 4] = y + len; verts[j + 5] = z - wind.z * len;
      } else {
        verts[k] = x; verts[k + 1] = y; verts[k + 2] = z;
      }
    }
    const geo = this.object.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.setDrawRange(0, kind === 'rain' ? active * 2 : active);
    const base = kind === 'rain' ? 0.32 : kind === 'snow' ? 0.9 : 1;
    this.material.opacity = base * Math.min(1, this.intensity * 2);
    if (kind === 'snow') this.material.size = size * 0.004 * pointScale;
    if (kind === 'leaf') this.material.size = size * 0.0045 * pointScale;
  }
}

export class Particles {
  constructor(scene, { mobile = false } = {}) {
    const f = mobile ? 0.5 : 1;
    this.group = new THREE.Group();
    this.rain = new Pool({ capacity: Math.round(9000 * f), kind: 'rain' });
    this.snow = new Pool({ capacity: Math.round(7000 * f), kind: 'snow' });
    this.leaf = new Pool({ capacity: Math.round(900 * f), kind: 'leaf' });
    this.group.add(this.rain.object, this.snow.object, this.leaf.object);
    scene.add(this.group);
    this.t = 0;
    this.wind = new THREE.Vector3(0.08, 0, 0.03);
    this.anchor = new THREE.Vector3();
    this.anchored = false;
  }

  /** 强度 0~1，由过渡系统平滑地给出 */
  setIntensity({ rain, snow, leaves, particleLight = 1 }) {
    // 粒子材质不受光照，夜里按天色压暗，否则黑夜里雨雪会白得发亮
    this.rain.material.color.set('#b4c3d4').multiplyScalar(particleLight);
    this.snow.material.color.setScalar(particleLight);
    this.leaf.material.color.setScalar(particleLight);
    this.rain.intensity = rain;
    this.snow.intensity = snow;
    this.leaf.intensity = leaves;
  }

  get active() { return this.rain.intensity + this.snow.intensity + this.leaf.intensity > 0.001; }

  update(dt, camera, target, walking = false) {
    this.t += dt;
    let size, x, y, z, snowScale = 1, leafScale = 1, motion = 1;
    if (walking) {
      // 体积中心略高于眼睛：多留一些雪花在头顶，人仍在盒子内部
      size = WALK_VOLUME;
      x = camera.position.x - size / 2;
      y = camera.position.y + size * 0.12 - size / 2;
      z = camera.position.z - size / 2;
      snowScale = WALK_SNOW_SIZE / (size * 0.004);
      leafScale = WALK_LEAF_SIZE / (size * 0.0045);
      motion = WALK_MOTION;
    } else {
      // 粒子体积放在相机与观察点之间，边长随观察距离变化
      const dist = camera.position.distanceTo(target);
      size = THREE.MathUtils.clamp(dist * 0.9, 60, 650);
      const center = camera.position.clone().lerp(target, 0.45);
      x = center.x - size / 2;
      y = Math.max(center.y - size / 2, -size * 0.05);
      z = center.z - size / 2;
      this.anchored = false;
    }
    if (walking && this.anchored) {
      const dx = (this.anchor.x - x) / size;
      const dy = (this.anchor.y - y) / size;
      const dz = (this.anchor.z - z) / size;
      if (dx || dy || dz) {
        this.rain.nudge(dx, dy, dz);
        this.snow.nudge(dx, dy, dz);
        this.leaf.nudge(dx, dy, dz);
      }
    }
    this.group.scale.setScalar(size);
    this.group.position.set(x, y, z);
    if (walking) {
      this.anchor.set(x, y, z);
      this.anchored = true;
    }
    this.rain.update(dt, this.t, size, this.wind, 1, motion);
    this.snow.update(dt, this.t, size, this.wind, snowScale, motion);
    this.leaf.update(dt, this.t, size, this.wind, leafScale, motion);
  }
}
