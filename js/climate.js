// 合成：季节基础值 × 天气系数 × 一天中的时刻 → 环境参数 + 粒子强度
// 阳光颜色不再按季节写死，改用 skyPalette.sunTint(el)：同一个函数给天空的太阳圆盘、雾的朝日染色、这里的直射光用，三处保证一致。
import * as THREE from 'three';
import { sunPosition, sunriseHours } from './daytime.js';
import { sunTint } from './skyPalette.js';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const WHITE = new THREE.Color('#ffffff');
const COOL = new THREE.Color('#dde7ff');
const MOON = new THREE.Color('#9db4ff');        // 月光
const NIGHT_FOG = new THREE.Color('#04070e');
const DUSK_FOG = new THREE.Color('#70504a');
const MORNING_FOG = new THREE.Color('#c4d0d9');
const NIGHT_TINT = new THREE.Color('#5a6d9a');  // 夜里自发光砖墙（模型橙砖是自发光材质）的色调
const DUSK_TINT = new THREE.Color('#ffc59a');

const MORNING_MIST_START = 4.75;   // 晨雾开始聚起
const MORNING_MIST_FULL = 6;       // 晨雾最浓（不晚于日出）

/** 晨雾浓度 0~1：日出前聚起，日出后一个小时内缓慢散开，日出 + 1 小时为 0 */
export function morningMist(hours, declination, morningFog = false) {
  if (!morningFog) return 0;
  const sunrise = sunriseHours(declination);
  const fullAt = Math.min(MORNING_MIST_FULL, sunrise);
  const gather = fullAt > MORNING_MIST_START ? smoothstep(hours, MORNING_MIST_START, fullAt) : (hours >= sunrise ? 1 : 0);
  return gather * (1 - smoothstep(hours, sunrise, sunrise + 1));
}

export function composeClimate(s, w, hours, morningFog = false, worldUnitsPerMeter = 1) {
  const sun = sunPosition(hours, s.declination);
  const el = sun.elevation;
  const day = smoothstep(el, -11, 10);                    // 0 = 夜，1 = 白天，民用晨昏蒙影内平滑过渡
  const low = 1 - smoothstep(el, 2, 28);                // 太阳越低越偏橙
  const clear = 1 - w.overcast;
  const warm = low * day * clear;

  // 日光和月光先后淡出淡入，在直射光最弱时换向，避免黄昏或黎明阴影翻转。
  const plane = Math.hypot(sun.dir.x, sun.dir.z);
  const solarAltitude = Math.atan2(Math.max(sun.dir.y,.035), plane);
  const lunarAltitude = Math.atan2(Math.max(.20,-sun.dir.y), plane);
  const solarDirection = smoothstep(el, -9, -3);
  const arc = lerp(Math.PI - lunarAltitude, solarAltitude, solarDirection);
  const horizontal = Math.cos(arc) / Math.max(plane, 1e-6);
  const lightDir = new THREE.Vector3(sun.dir.x * horizontal, Math.sin(arc), sun.dir.z * horizontal).normalize();
  const tint = sunTint(el);
  const sunColor = tint.color.clone().lerp(WHITE, 1 - w.sunMul).lerp(COOL, w.coolTint * .5);
  const sunIntensity = s.sunIntensity * tint.scale * w.sunMul * smoothstep(el, -3, 10) *
    lerp(.75, 1, smoothstep(el, 5, 40));
  const moonIntensity = .55 * (1 - smoothstep(el, -17, -9)) * Math.pow(1 - w.overcast, 1.8);
  const lightColor = MOON.clone().lerp(sunColor, solarDirection);
  const dayShadow = w.shadow * lerp(.68, 1, smoothstep(el, 10, 60));
  const shadow = lerp(.45 * (1 - w.overcast), dayShadow, solarDirection);

  // 晨雾：凌晨 4:45 起逐渐聚起，6:00 最浓（夏天日出早，改为日出时最浓）；
  // 日出后的一个小时里按 smoothstep 缓慢散开，日出 + 1 小时完全散尽。
  const mist = morningMist(hours, s.declination, morningFog);
  const denseFog = Math.max(mist, w.denseFog);
  // The remaining contrast at 200 campus meters in dense fog is 1%.
  const denseFogDensity = Math.sqrt(-Math.log(0.01)) / (200 * worldUnitsPerMeter);
  const fogDensity = lerp(w.fogDensity, denseFogDensity, denseFog);
  const fogColor = w.fogColor.clone().lerp(MORNING_FOG, mist * 0.8)
    .lerp(DUSK_FOG, warm * 0.50 * (1 - denseFog)).lerp(NIGHT_FOG, Math.pow(1 - day, 0.72) * 0.96);
  const lightTint = WHITE.clone().lerp(DUSK_TINT, warm * 0.6).lerp(NIGHT_TINT, 1 - day);

  return {
    sunDir: sun.dir.clone(),
    sunElevation: el,
    lightDir,
    lightColor,
    lightIntensity: moonIntensity + sunIntensity,
    // 太阳越低阴影越淡（天空散射光占比更大）
    shadow,
    day,
    hemi: 0.4 * w.hemiMul * lerp(0.12, 1, day),
    hemiColor: new THREE.Color('#cfe1ff').lerp(DUSK_TINT, warm * 0.5).lerp(new THREE.Color('#33466e'), 1 - day),
    env: 0.22 * w.envMul,
    exposure: w.exposure * lerp(1.9, 1, day),
    fogColor,
    fogDensity, denseFog,
    fogSunK: w.fogSunK * day * (1 - denseFog),                            // 雾的朝日染色只在白天有意义
    cloud: w.cloud, cloudHigh: w.cloudHigh, cloudDensity: w.cloudDensity, towerClouds: w.towerClouds, overcast: w.overcast,
    burn: w.burn, deep: w.deep, flash: w.flash,
    wet: w.wet,
    snowCover: Math.max(s.groundSnow, w.snowCover),
    winterCover: s.groundSnow,
    grassCure: s.grassCure,
    bloom: s.bloom,
    ice: s.ice,
    desat: w.desat,
    emissive: w.emissive * lerp(0.1, 1, day),
    lightTint,
    night: 1 - day,
    tint: new THREE.Color(s.tint).lerp(COOL, w.coolTint * 0.6),
    sunTint: tint,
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
