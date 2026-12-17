// 昼夜系统：按邯郸的纬度和季节（太阳赤纬）算出任意时刻的太阳位置
// 坐标约定（由模型节点核实）：+x = 东，-z = 北，+z = 南（图书馆南广场、南门都在 +z 一侧，精工湖在图书馆北侧）
import * as THREE from 'three';

const LAT = THREE.MathUtils.degToRad(36.6);   // 河北工程大学（邯郸）北纬约 36.6°
const LON = 114.5;                            // 东经，用来把北京时间换算成当地太阳时
const SOLAR_OFFSET = (LON - 120) / 15;        // 太阳时 = 北京时间 - 约 22 分钟

/** 日出时刻（北京时间，小时）：太阳高度角为 0 的早晨。与 sunPosition 用同一套纬度、经度和太阳赤纬，
 *  所以各季日出约为：春 06:22、夏 05:07、秋 06:34、冬 07:37。晨雾在日出后一小时内散尽，以它为准。 */
export function sunriseHours(declDeg) {
  const d = THREE.MathUtils.degToRad(declDeg);
  const cosH = THREE.MathUtils.clamp(-Math.tan(LAT) * Math.tan(d), -1, 1);
  return 12 - SOLAR_OFFSET - THREE.MathUtils.radToDeg(Math.acos(cosH)) / 15;
}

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

export class DayTime {
  constructor(hours = 10.5) { this.hours = hours; }

  set(hours) { this.hours = hours >= 0 && hours < 24 ? hours : ((hours % 24) + 24) % 24; }

  get label() {
    const minute = Math.floor(this.hours * 60 + 1e-6) % 1440;
    return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  }
}
