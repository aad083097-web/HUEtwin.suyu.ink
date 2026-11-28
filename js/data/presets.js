// 天气与季节参数表。场景单位：模型被归一化到最大边长 ≈ 1000（1 单位 ≈ 1.74 米）。
// 天空用物理散射模型：turbidity 浑浊度、rayleigh 瑞利散射（越大越蓝）、mie 米氏散射（太阳周围光晕）；
// cloud 云量、cloudDensity 云的厚度、overcast 阴天把天空整体压成雾色的程度。
// 最终画面 = 季节基础值 × 天气系数，两者都在 environment.js 里平滑插值到目标值。

export const SEASONS = {
  spring: {
    label: '春', hint: '嫩绿植被 · 暖色温',
    declination: 0,                             // 太阳赤纬（度）：春分前后约 0°，决定正午太阳高度与昼长
    sunColor: '#fff0d8', sunIntensity: 3.0,
    tint: '#fff8ef',                            // 全局色温
    vegColor: '#8fd35a', vegMix: 0.55, grassColor: '#9ad468', grassMix: 0.4,          // 植被颜色与替换强度
    groundSnow: 0, leaves: 0, snowFall: 0, ice: 0,
  },
  summer: {
    label: '夏', hint: '深绿植被 · 高照度 · 阴影锐利',
    declination: 23.44,                         // 夏至
    sunColor: '#fffaf2', sunIntensity: 3.8,
    tint: '#ffffff',
    vegColor: '#3f8a2e', vegMix: 0.0, grassColor: '#5d9a3e', grassMix: 0.0,          // 模型本身就是夏季配色，不替换
    groundSnow: 0, leaves: 0, snowFall: 0, ice: 0,
  },
  autumn: {
    label: '秋', hint: '金黄橙红 · 暖金斜射光 · 落叶飘落',
    declination: -4,                            // 秋分后（10 月中）
    sunColor: '#ffcf8a', sunIntensity: 2.9,
    tint: '#fff1dc',
    vegColor: '#e0902c', vegMix: 0.78, grassColor: '#b9a45a', grassMix: 0.45,
    groundSnow: 0, leaves: 1, snowFall: 0, ice: 0,
  },
  winter: {
    label: '冬', hint: '枯黄植被 · 积雪 · 湖面结冰 · 光影柔和',
    declination: -23.44,                        // 冬至
    sunColor: '#e4ecff', sunIntensity: 2.0,
    tint: '#eef3ff',
    vegColor: '#9a8462', vegMix: 0.9, grassColor: '#a39674', grassMix: 0.65,
    groundSnow: 0.35, leaves: 0, snowFall: 0.25, ice: 1,   // ice：湖面结冰程度
  },
};

export const WEATHERS = {
  sunny: {
    label: '晴', sunMul: 1.0, hemiMul: 1.0, envMul: 1.0, shadow: 1.0,
    exposure: 1.0, fogColor: '#b4c8dc', fogDensity: 0.00011,
    turbidity: 1.6, rayleigh: 1.4, mie: 0.004, cloud: 0.22, cloudDensity: 0.45, overcast: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0, emissive: 1.0, coolTint: false,
  },
  cloudy: {
    label: '多云', sunMul: 0.35, hemiMul: 1.15, envMul: 1.1, shadow: 0.45,
    exposure: 0.92, fogColor: '#8f9aa8', fogDensity: 0.00026,
    turbidity: 4, rayleigh: 1.2, mie: 0.006, cloud: 0.72, cloudDensity: 0.8, overcast: 0.25,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0.1, emissive: 0.9, coolTint: false,
  },
  rainy: {
    label: '雨', sunMul: 0.06, hemiMul: 0.6, envMul: 0.75, shadow: 0.12,
    exposure: 0.78, fogColor: '#4d5865', fogDensity: 0.0007,
    turbidity: 8, rayleigh: 0.8, mie: 0.01, cloud: 1, cloudDensity: 1, overcast: 0.85,
    wet: 1, snowCover: 0, rain: 1, snow: 0, desat: 0.25, emissive: 0.6, coolTint: false,
  },
  snowy: {
    label: '雪', sunMul: 0.22, hemiMul: 1.0, envMul: 1.0, shadow: 0.3,
    exposure: 0.9, fogColor: '#b7c2cf', fogDensity: 0.0008,
    turbidity: 8, rayleigh: 0.8, mie: 0.01, cloud: 0.95, cloudDensity: 1, overcast: 0.7,
    wet: 0, snowCover: 0.95, rain: 0, snow: 1, desat: 0.2, emissive: 0.75,
    coolTint: true,
  },
  foggy: {
    label: '雾', sunMul: 0.12, hemiMul: 0.85, envMul: 0.8, shadow: 0.15,
    exposure: 0.88, fogColor: '#9aa3a9', fogDensity: 0.0014,
    turbidity: 10, rayleigh: 0.6, mie: 0.012, cloud: 0.6, cloudDensity: 0.6, overcast: 0.9,
    wet: 0.25, snowCover: 0, rain: 0, snow: 0, desat: 0.5, emissive: 0.75, coolTint: false,
  },
};

export const DEFAULT_SEASON = 'summer';
export const DEFAULT_WEATHER = 'sunny';
