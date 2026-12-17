// 雨、雪、落叶的种子一次上传；位置与循环落下在顶点着色器中计算。
import * as THREE from 'three';

// 校园归一化后 1 单位约 1.74 m。漫游体积边长约 48 单位（约 80 m），包住眼前的街道和树。
const WALK_VOLUME = 48;
// 屏幕上的点大小 ≈ size / 距离。轨道总览雪花约 2.5、距离上百，漫游里要在几米到十几米外看成同样的小雪点。
const WALK_SNOW_SIZE = 0.16;    // 约 28 cm 的软边雪花，亮核更小，近处不会铺满画面
const WALK_LEAF_SIZE = 0.22;    // 约 38 cm，落叶比雪花更大、也更有颜色
// 单位速度是按轨道大体积调的；漫游体积小得多，同样的单位速度会变成暴风。按体积比例放慢。
const WALK_MOTION = 0.42;
const CAMERA_VOLUME_OFFSET = new THREE.Vector3();
// 屋顶覆盖图分辨率，必须和 main.js 里的 SHELTER_GRID 一致
const SHELTER_GRID = 16;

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

const MOTION_GLSL = `
  attribute vec3 aMotion; // 落速、摆动相位、雨线尾端标记
  uniform float uParticleTime;
  uniform vec3 uParticleWind, uParticleOffset;
`;

const SHELTER_UNIFORM_GLSL = `
  uniform sampler2D uShelter;
  uniform vec4 uShelterRect;   // minX, minZ, spanX, spanZ
  uniform float uShelterOn;
`;

// 头顶有屋顶的那片雨点不画，窗外的雨照常落：用玩家周围的"屋顶覆盖图"在顶点里采样。
// 判定用雨滴自身的 position（不含头尾偏移），保证一条雨线的两个端点结果一致，不会被拉成斜线。
const SHELTER_GLSL = `
  vec3 shelterBase = fract(position + velocity + uParticleOffset);
  vec3 shelterWorld = (modelMatrix * vec4(shelterBase, 1.0)).xyz;
  vec2 shelterUv = (shelterWorld.xz - uShelterRect.xy) / uShelterRect.zw;
  vec2 shelterInside = step(vec2(0.0), shelterUv) * step(shelterUv, vec2(1.0));
  float shelterCover = texture2D(uShelter, clamp(shelterUv, vec2(0.0), vec2(1.0))).r;
  float shelterHide = uShelterOn * shelterInside.x * shelterInside.y * step(0.5, shelterCover);
`;

class Pool {
  constructor({ capacity, kind, motion, shelter }) {
    this.capacity = capacity;
    this.kind = kind;
    this.intensity = 0;
    const rain = kind === 'rain';
    const count = capacity * (rain ? 2 : 1);
    const positions = new Float32Array(count * 3), info = new Float32Array(count * 3);
    for (let i = 0; i < capacity; i++) {
      const x = Math.random(), y = Math.random(), z = Math.random();
      const phase = Math.random() * Math.PI * 2;
      const speed = kind === 'rain' ? 0.9 + Math.random() * 0.4
        : kind === 'snow' ? 0.06 + Math.random() * 0.06 : 0.05 + Math.random() * 0.05;
      const offset = i * (rain ? 6 : 3);
      positions.set([x, y, z], offset);
      info.set([speed, phase, 0], offset);
      if (rain) {
        positions.set([x, y, z], offset + 3);
        info.set([speed, phase, 1], offset + 3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aMotion', new THREE.BufferAttribute(info, 3));
    if (rain) {
      this.material = new THREE.LineBasicMaterial({ color: '#b4c3d4', transparent: true, opacity: 0, depthWrite: false });
      this.object = new THREE.LineSegments(geo, this.material);
    } else {
      const opts = { size: 1, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true };
      if (kind === 'snow') {
        this.material = new THREE.PointsMaterial({ ...opts, map: SNOW_TEX(), color: '#ffffff' });
      } else {
        const colors = new Float32Array(capacity * 3);
        const palette = ['#e0a02a', '#d9661f', '#b8401c', '#e8c24a'].map(c => new THREE.Color(c));
        for (let i = 0; i < capacity; i++) palette[i % palette.length].toArray(colors, i * 3);
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        this.material = new THREE.PointsMaterial({ ...opts, map: LEAF_TEX(), vertexColors: true, alphaTest: 0.3 });
      }
      this.object = new THREE.Points(geo, this.material);
    }
    const sway = kind === 'leaf' ? .036 : .017;
    this.material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, motion);
      if (rain) Object.assign(shader.uniforms, shelter);
      const drift = rain ? '' : `
        velocity.x += sin(uParticleTime * 1.3 + aMotion.y) * ${sway};
        velocity.z += cos(uParticleTime * 1.1 + aMotion.y * 1.7) * ${sway};
      `;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + MOTION_GLSL + (rain ? SHELTER_UNIFORM_GLSL : ''))
        .replace('#include <begin_vertex>', `
          vec3 velocity = vec3(uParticleWind.x * uParticleTime, -aMotion.x * uParticleTime, uParticleWind.z * uParticleTime);
          ${drift}
          vec3 transformed = fract(position + velocity + uParticleOffset);
          ${rain ? 'transformed += aMotion.z * .025 * vec3(-uParticleWind.x, 1.0, -uParticleWind.z);' : ''}
          ${rain ? SHELTER_GLSL + 'transformed.y -= shelterHide * 1000.0;' : ''}
        `);
    };
    this.material.customProgramCacheKey = () => 'weather-' + kind;
    this.object.frustumCulled = false;
    this.object.renderOrder = 2;
    this.setIntensity(0);
  }

  setIntensity(intensity) {
    if (intensity === this.intensity && this.object.geometry.drawRange.count !== Infinity) return;
    this.intensity = intensity;
    const active = Math.floor(this.capacity * intensity);
    this.object.visible = active > 0;
    this.object.geometry.setDrawRange(0, active * (this.kind === 'rain' ? 2 : 1));
    const base = this.kind === 'rain' ? .32 : this.kind === 'snow' ? .9 : 1;
    this.material.opacity = base * Math.min(1, intensity * 2);
  }
}

export class Particles {
  constructor(scene) {
    this.group = new THREE.Group();
    this.motion = {
      uParticleTime: { value: 0 },
      uParticleWind: { value: new THREE.Vector3(.08, 0, .03) },
      uParticleOffset: { value: new THREE.Vector3() },
    };
    // 屋顶覆盖图：主循环把"头顶有遮挡"的网格传进来，雨只在没遮挡的地方落
    this.shelterSize = SHELTER_GRID;
    this.shelterData = new Uint8Array(SHELTER_GRID * SHELTER_GRID * 4);
    const shelterTexture = new THREE.DataTexture(this.shelterData, SHELTER_GRID, SHELTER_GRID, THREE.RGBAFormat);
    shelterTexture.magFilter = THREE.NearestFilter;
    shelterTexture.minFilter = THREE.NearestFilter;
    shelterTexture.needsUpdate = true;
    this.shelter = {
      uShelter: { value: shelterTexture },
      uShelterRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      uShelterOn: { value: 0 },
    };
    this.rain = new Pool({ capacity: 9000, kind: 'rain', motion: this.motion, shelter: this.shelter });
    this.snow = new Pool({ capacity: 7000, kind: 'snow', motion: this.motion });
    this.leaf = new Pool({ capacity: 900, kind: 'leaf', motion: this.motion });
    this.group.add(this.rain.object, this.snow.object, this.leaf.object);
    scene.add(this.group);
    this.anchor = new THREE.Vector3();
    this.anchored = false;
    this.particleScale = 1;   // 粒子数量系数：流畅 25% / 均衡 50% / 高画质与电影 100%
  }

  /** 画质档切档：只改数量系数，下一次 setIntensity 生效 */
  setTier(tier) {
    this.particleScale = tier?.particles ?? 1;
  }

  /**
   * 屋顶覆盖图：GRID×GRID 的网格，每格 1 表示头顶有遮挡（那格不下雨）。
   * 传 active:false 就恢复成全场下雨。
   */
  setShelter({ data, minX, minZ, span, active = true } = {}) {
    if (active && data) {
      this.shelterData.set(data.subarray(0, this.shelterData.length));
      const texture = this.shelter.uShelter.value;
      texture.needsUpdate = true;
      this.shelter.uShelterRect.value.set(minX, minZ, span, span);
      this.shelter.uShelterOn.value = 1;
    } else {
      this.shelter.uShelterOn.value = 0;
    }
  }

  /** 强度 0~1，由过渡系统平滑地给出 */
  setIntensity({ rain, snow, leaves, particleLight = 1 }) {
    // 粒子材质不受光照，夜里按天色压暗，否则黑夜里雨雪会白得发亮
    this.rain.material.color.set('#b4c3d4').multiplyScalar(particleLight);
    this.snow.material.color.setScalar(particleLight);
    this.leaf.material.color.setScalar(particleLight);
    const scale = this.particleScale ?? 1;
    this.rain.setIntensity(rain * scale);
    this.snow.setIntensity(snow * scale);
    this.leaf.setIntensity(leaves * scale);
  }

  get active() { return this.rain.intensity + this.snow.intensity + this.leaf.intensity > 0.001; }

  update(dt, camera, target, walking = false) {
    this.motion.uParticleTime.value += dt * (walking ? WALK_MOTION : 1);
    let size, x, y, z;
    if (walking) {
      size = WALK_VOLUME;
      x = camera.position.x - size / 2;
      y = camera.position.y - size * .38;
      z = camera.position.z - size / 2;
    } else {
      const dist = camera.position.distanceTo(target);
      size = THREE.MathUtils.clamp(dist * .9, 60, 650);
      const center = CAMERA_VOLUME_OFFSET.copy(camera.position).lerp(target, .45);
      x = center.x - size / 2;
      y = Math.max(center.y - size / 2, -size * .05);
      z = center.z - size / 2;
    }
    const offset = this.motion.uParticleOffset.value;
    if (walking && this.anchored) {
      offset.x = THREE.MathUtils.euclideanModulo(offset.x + (this.anchor.x - x) / size, 1);
      offset.y = THREE.MathUtils.euclideanModulo(offset.y + (this.anchor.y - y) / size, 1);
      offset.z = THREE.MathUtils.euclideanModulo(offset.z + (this.anchor.z - z) / size, 1);
    } else offset.set(0, 0, 0);
    this.group.scale.setScalar(size);
    this.group.position.set(x, y, z);
    this.anchor.set(x, y, z);
    this.anchored = walking;
    this.snow.material.size = walking ? WALK_SNOW_SIZE : size * .004;
    this.leaf.material.size = walking ? WALK_LEAF_SIZE : size * .0045;
  }
}
