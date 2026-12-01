// 平滑过渡工具：把一组“数值 + 颜色”参数按指数衰减逼近目标值，切换时不跳变
import * as THREE from 'three';

export class Blender {
  /** preset：初始参数对象（数值 / 颜色字符串 / 布尔），speed：越大越快，约 1.6 ≈ 2 秒走完 */
  constructor(preset, speed = 1.6, rates = {}) {
    this.speed = speed;
    this.rates = rates;
    this.current = {};
    this.target = {};
    this.range = {};      // 每个参数见过的最大量级，用来判断“已经足够接近”
    this.set(preset, true);
  }

  set(preset, immediate = false) {
    for (const [k, v] of Object.entries(preset)) {
      if (typeof v === 'number') this.target[k] = v;
      else if (typeof v === 'boolean') this.target[k] = v ? 1 : 0;
      else if (typeof v === 'string' && v.startsWith('#')) this.target[k] = new THREE.Color(v);
      else continue;
      if (typeof this.target[k] === 'number') this.range[k] = Math.max(this.range[k] || 1e-9, Math.abs(this.target[k]));
      if (immediate || !(k in this.current)) {
        this.current[k] = this.target[k]?.isColor ? this.target[k].clone() : this.target[k];
      }
    }
    this.moving = !immediate;
  }

  /** 跳过过渡，直接到目标值（URL 参数初始化时用）*/
  jump() {
    for (const k in this.target) this.current[k] = this.target[k].isColor ? this.target[k].clone() : this.target[k];
    this.moving = false;
  }

  /** 返回是否仍在过渡中 */
  update(dt) {
    if (!this.moving) return false;
    const a = 1 - Math.exp(-dt * this.speed * 2);
    let maxDiff = 0;
    for (const k in this.target) {
      const t = this.target[k];
      const weight = this.rates[k] ? 1 - Math.exp(-dt * this.rates[k] * 2) : a;
      if (t.isColor) {
        const c = this.current[k];
        maxDiff = Math.max(maxDiff, Math.abs(c.r - t.r) + Math.abs(c.g - t.g) + Math.abs(c.b - t.b));
        c.lerp(t, weight);
      } else {
        const d = t - this.current[k];
        maxDiff = Math.max(maxDiff, Math.abs(d) / this.range[k]);
        this.current[k] += d * weight;
      }
    }
    if (maxDiff < 1e-3) {
      for (const k in this.target) this.current[k] = this.target[k].isColor ? this.target[k].clone() : this.target[k];
      this.moving = false;
    }
    return true;
  }
}
