// 合成：季节基础值 × 天气系数 × 一天中的时刻 → 环境参数 + 粒子强度
import * as THREE from 'three';
import { sunPosition } from './daytime.js';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const COOL = new THREE.Color('#dde7ff');
const WHITE = new THREE.Color('#ffffff');
const DUSK = new THREE.Color('#ff9a52');        // 日出日落时的阳光
const MOON = new THREE.Color('#9db4ff');        // 月光
const NIGHT_FOG = new THREE.Color('#0d1626');
const DUSK_FOG = new THREE.Color('#d7a582');
const NIGHT_TINT = new THREE.Color('#5a6d9a');  // 夜里自发光砖墙（模型橙砖是自发光材质）的色调
const DUSK_TINT = new THREE.Color('#ffc59a');

export function composeClimate(s, w, hours) {
  const sun = sunPosition(hours, s.declination);
  const el = sun.elevation;
  const day = smoothstep(el, -7, 6);                    // 0 = 夜，1 = 白天，民用晨昏蒙影内平滑过渡
  const low = 1 - smoothstep(el, 2, 28);                // 太阳越低越偏橙
  const clear = 1 - w.overcast;
  const warm = low * day * clear;

  // 主光：白天是太阳；太阳落到 -3° 以下换成月亮（月亮放在太阳的对面，近似满月），两者在都很暗时交接，看不出跳变
  const moonUp = el < -3;
  const lightDir = moonUp
    ? new THREE.Vector3(-sun.dir.x, Math.max(0.35, -sun.dir.y), -sun.dir.z).normalize()
    : sun.dir.clone().setY(Math.max(sun.dir.y, 0.02)).normalize();
  const sunColor = s.sunColor.clone().lerp(DUSK, warm * 0.85).lerp(WHITE, 1 - w.sunMul).lerp(COOL, w.coolTint * 0.5);
  const sunIntensity = s.sunIntensity * w.sunMul * smoothstep(el, -2, 10) * lerp(0.75, 1, smoothstep(el, 5, 40));
  const moonIntensity = 0.55 * smoothstep(-el, 3, 12) * (1 - w.overcast * 0.75);

  const fogColor = w.fogColor.clone().lerp(DUSK_FOG, warm * 0.55).lerp(NIGHT_FOG, (1 - day) * 0.92);
  const lightTint = WHITE.clone().lerp(DUSK_TINT, warm * 0.6).lerp(NIGHT_TINT, 1 - day);

  return {
    sunDir: sun.dir.clone(),
    sunElevation: el,
    lightDir,
    lightColor: moonUp ? MOON.clone() : sunColor,
    lightIntensity: moonUp ? moonIntensity : sunIntensity,
    // 太阳越低阴影越淡（天空散射光占比更大）
    shadow: moonUp ? 0.45 * (1 - w.overcast) : w.shadow * lerp(0.7, 1, smoothstep(el, 10, 60)),
    day,
    hemi: 0.65 * w.hemiMul * lerp(0.12, 1, day),
    hemiColor: new THREE.Color('#cfe1ff').lerp(DUSK_TINT, warm * 0.5).lerp(new THREE.Color('#33466e'), 1 - day),
    env: 0.4 * w.envMul,
    exposure: w.exposure * lerp(1.9, 1, day),
    fogColor,
    fogDensity: w.fogDensity,
    turbidity: w.turbidity, rayleigh: w.rayleigh, mie: w.mie,
    cloud: w.cloud, cloudDensity: w.cloudDensity, overcast: w.overcast,
    wet: w.wet,
    snowCover: Math.max(s.groundSnow, w.snowCover),
    ice: s.ice,
    desat: w.desat,
    emissive: w.emissive * lerp(0.1, 1, day),
    lightTint,
    night: 1 - day,
    tint: s.tint.clone().lerp(COOL, w.coolTint * 0.6),
    vegColor: s.vegColor,
    vegMix: s.vegMix,
    grassColor: s.grassColor,
    grassMix: s.grassMix,
    // 粒子
    rain: w.rain,
    snow: Math.max(w.snow, s.snowFall * (1 - w.rain)),
    leaves: s.leaves * (1 - w.rain * 0.6) * (1 - w.snow),
    particleLight: clamp(lerp(0.12, 1, day), 0, 1),
  };
}
