// 昼夜系统：按邯郸的纬度和季节（太阳赤纬）算出任意时刻的太阳位置
// 坐标约定（由模型节点核实）：+x = 东，-z = 北，+z = 南（图书馆南广场、南门都在 +z 一侧，精工湖在图书馆北侧）
import * as THREE from 'three';

const LAT = THREE.MathUtils.degToRad(36.6);   // 河北工程大学（邯郸）北纬约 36.6°
const LON = 114.5;                            // 东经，用来把北京时间换算成当地太阳时
const SOLAR_OFFSET = (LON - 120) / 15;        // 太阳时 = 北京时间 - 约 22 分钟

/** 太阳方位：hours 为北京时间（0~24），declDeg 为太阳赤纬（夏至 +23.44，冬至 -23.44）*/
export function sunPosition(hours, declDeg, out = new THREE.Vector3()) {
  const H = THREE.MathUtils.degToRad((hours + SOLAR_OFFSET - 12) * 15);   // 时角，正午为 0
  const d = THREE.MathUtils.degToRad(declDeg);
  const sinEl = Math.sin(LAT) * Math.sin(d) + Math.cos(LAT) * Math.cos(d) * Math.cos(H);
  const el = Math.asin(sinEl);
  // 方位角从正北顺时针量：90° = 东，180° = 南
  const az = Math.atan2(-Math.sin(H), Math.tan(d) * Math.cos(LAT) - Math.sin(LAT) * Math.cos(H));
  out.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
  return { dir: out, elevation: THREE.MathUtils.radToDeg(el), azimuth: (THREE.MathUtils.radToDeg(az) + 360) % 360 };
}

/** 昼长（小时），用于季节提示 */
export function dayLength(declDeg) {
  const c = -Math.tan(LAT) * Math.tan(THREE.MathUtils.degToRad(declDeg));
  return (2 * THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(c, -1, 1)))) / 15;
}

export class DayTime {
  constructor(hours = 10.5) {
    this.hours = hours;
    this.playing = false;
    this.speed = 0.25;       // 播放时每秒走多少小时（一天约 96 秒）
    this.target = null;      // 点击“实时”等跳转时平滑过去
  }

  set(hours, smooth = false) {
    hours = ((hours % 24) + 24) % 24;
    if (smooth) this.target = hours;
    else { this.hours = hours; this.target = null; }
  }

  /** 跟随电脑当前时间（按北京时间） */
  now() {
    const d = new Date();
    const utc = d.getUTCHours() + d.getUTCMinutes() / 60;
    this.set(utc + 8, true);
  }

  get label() {
    const h = Math.floor(this.hours), m = Math.floor((this.hours - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  /** 返回时间是否在变化 */
  update(dt) {
    if (this.target != null) {
      let diff = this.target - this.hours;
      if (diff > 12) diff -= 24; else if (diff < -12) diff += 24;   // 走近路，跨午夜也不绕一圈
      if (Math.abs(diff) < 0.01) { this.hours = this.target; this.target = null; return true; }
      this.hours = (this.hours + diff * (1 - Math.exp(-dt * 3)) + 24) % 24;
      return true;
    }
    if (!this.playing) return false;
    this.hours = (this.hours + dt * this.speed) % 24;
    return true;
  }
}
