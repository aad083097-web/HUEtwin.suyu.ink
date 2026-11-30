// 天气与季节参数表。场景单位：模型被归一化到最大边长 ≈ 1000（1 单位 ≈ 1.74 米）。
// 天空现在是自写渐变 + 云层（sky.js / skyPalette.js），阳光颜色也由太阳高度角算出（skyPalette.sunTint），
// 所以这里不再按季节单独写 sunColor。天气字段：
// cloud 低层积云覆盖、cloudHigh 高层条状云（火烧云靠它）、cloudDensity 低云厚度、overcast 阴天整片铺满层云；
// burn 火烧云强度（日出日落前后天边烧红）、deep 大晴天的天空更深蓝、rainbow 彩虹、flash 闷雷闪电强度、fogSunK 雾霭朝日染色强度。
// 最终画面 = 季节基础值 × 天气系数，两者都在 environment.js 里平滑插值到目标值。

export const SEASONS = {
  spring: {
    label: '春', hint: '嫩绿植被 · 暖色温',
    declination: 0,                             // 太阳赤纬（度）：春分前后约 0°，决定正午太阳高度与昼长
    sunIntensity: 3.0,
    tint: '#fff8ef',                            // 全局色温
    vegColor: '#8fd35a', vegMix: 0.55, grassColor: '#9ad468', grassMix: 0.4,          // 植被颜色与替换强度
    groundSnow: 0, leaves: 0, snowFall: 0, ice: 0,
  },
  summer: {
    label: '夏', hint: '深绿植被 · 高照度 · 阴影锐利',
    declination: 23.44,                         // 夏至
    sunIntensity: 3.3,
    tint: '#ffffff',
    vegColor: '#3f8a2e', vegMix: 0.0, grassColor: '#5d9a3e', grassMix: 0.0,          // 模型本身就是夏季配色，不替换
    groundSnow: 0, leaves: 0, snowFall: 0, ice: 0,
  },
  autumn: {
    label: '秋', hint: '金黄橙红 · 暖金斜射光 · 落叶飘落',
    declination: -4,                            // 秋分后（10 月中）
    sunIntensity: 2.9,
    tint: '#fff1dc',
    vegColor: '#e0902c', vegMix: 0.78, grassColor: '#b9a45a', grassMix: 0.45,
    groundSnow: 0, leaves: 1, snowFall: 0, ice: 0,
  },
  winter: {
    label: '冬', hint: '枯黄植被 · 积雪 · 湖面结冰 · 光影柔和',
    declination: -23.44,                        // 冬至
    sunIntensity: 2.0,
    tint: '#eef3ff',
    vegColor: '#9a8462', vegMix: 0.9, grassColor: '#a39674', grassMix: 0.65,
    groundSnow: 1, leaves: 0, snowFall: 0.25, ice: 1,   // ice：湖面结冰程度
  },
};

export const WEATHERS = {
  sunny: {
    label: '晴', sunMul: 1.0, hemiMul: 1.0, envMul: 1.0, shadow: 1.0,
    exposure: 0.9, fogColor: '#b4c8dc', fogDensity: 0.00008, fogSunK: 0.5,
    cloud: 0.2, cloudHigh: 0.08, cloudDensity: 0.45, overcast: 0, burn: 0.7, deep: 0, rainbow: 0, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0, emissive: 1.0, coolTint: false,
  },
  clear: {
    label: '大晴天', sunMul: 1.08, hemiMul: 0.95, envMul: 1.0, shadow: 1.05,
    exposure: 0.84, fogColor: '#aec6e0', fogDensity: 0.00006, fogSunK: 0.45,
    cloud: 0.05, cloudHigh: 0.03, cloudDensity: 0.4, overcast: 0, burn: 0.55, deep: 0.85, rainbow: 0, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0, emissive: 1.0, coolTint: false,
  },
  clouds: {
    label: '大白云', sunMul: 0.92, hemiMul: 1.0, envMul: 1.0, shadow: 0.85,
    exposure: 0.88, fogColor: '#b9cbdd', fogDensity: 0.00009, fogSunK: 0.4,
    cloud: 0.44, cloudHigh: 0.06, cloudDensity: 0.95, overcast: 0, burn: 0.4, deep: 0.5, rainbow: 0, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0, emissive: 1.0, coolTint: false,
  },
  sunset: {
    label: '火烧云', sunMul: 0.85, hemiMul: 0.85, envMul: 0.95, shadow: 0.75,
    exposure: 1.1, fogColor: '#c98f78', fogDensity: 0.00011, fogSunK: 0.6,
    cloud: 0.2, cloudHigh: 0.5, cloudDensity: 0.6, overcast: 0, burn: 1.0, deep: 0, rainbow: 0, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0, emissive: 1.0, coolTint: false,
    forceHour: 19.4,                            // 这个天气按下去直接跳到这个时刻（火烧云只在日落前后好看）
  },
  blue: {
    label: '蓝调', sunMul: 0.3, hemiMul: 0.75, envMul: 0.8, shadow: 0.35,
    exposure: 1.35, fogColor: '#334c82', fogDensity: 0.00028, fogSunK: 0.6,
    cloud: 0.3, cloudHigh: 0.42, cloudDensity: 0.7, overcast: 0, burn: 0.7, deep: 0, rainbow: 0, flash: 0,
    wet: 0.15, snowCover: 0, rain: 0, snow: 0, desat: 0, emissive: 1.0, coolTint: true,
    forceHour: 20.05,
  },
  cloudy: {
    label: '多云', sunMul: 0.35, hemiMul: 1.15, envMul: 1.1, shadow: 0.45,
    exposure: 0.95, fogColor: '#8f9aa8', fogDensity: 0.00026, fogSunK: 0.15,
    cloud: 0.72, cloudHigh: 0.15, cloudDensity: 0.8, overcast: 0.25, burn: 0.1, deep: 0, rainbow: 0, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0.1, emissive: 0.9, coolTint: false,
  },
  rainy: {
    label: '雷雨', sunMul: 0.06, hemiMul: 0.6, envMul: 0.75, shadow: 0.12,
    exposure: 0.82, fogColor: '#4d5865', fogDensity: 0.0007, fogSunK: 0,
    cloud: 1, cloudHigh: 0.2, cloudDensity: 1, overcast: 0.85, burn: 0, deep: 0, rainbow: 0, flash: 1,
    wet: 1, snowCover: 0, rain: 1, snow: 0, desat: 0.25, emissive: 0.6, coolTint: false,
  },
  rainbow: {
    label: '雨后彩虹', sunMul: 0.65, hemiMul: 0.95, envMul: 0.95, shadow: 0.55,
    exposure: 0.92, fogColor: '#8aa0ad', fogDensity: 0.00032, fogSunK: 0.2,
    cloud: 0.55, cloudHigh: 0.1, cloudDensity: 0.6, overcast: 0.2, burn: 0, deep: 0, rainbow: 1, flash: 0,
    wet: 0.7, snowCover: 0, rain: 0, snow: 0, desat: 0.05, emissive: 0.85, coolTint: false,
  },
  snowy: {
    label: '雪', sunMul: 0.22, hemiMul: 1.0, envMul: 1.0, shadow: 0.3,
    exposure: 0.92, fogColor: '#b7c2cf', fogDensity: 0.0008, fogSunK: 0.1,
    cloud: 0.95, cloudHigh: 0.2, cloudDensity: 1, overcast: 0.7, burn: 0, deep: 0, rainbow: 0, flash: 0,
    wet: 0, snowCover: 0.95, rain: 0, snow: 1, desat: 0.2, emissive: 0.75,
    coolTint: true,
  },
  foggy: {
    label: '雾', sunMul: 0.12, hemiMul: 0.85, envMul: 0.8, shadow: 0.15,
    exposure: 0.9, fogColor: '#9aa3a9', fogDensity: 0.0014, fogSunK: 0,
    cloud: 0.6, cloudHigh: 0.1, cloudDensity: 0.6, overcast: 0.9, burn: 0, deep: 0, rainbow: 0, flash: 0,
    wet: 0.25, snowCover: 0, rain: 0, snow: 0, desat: 0.5, emissive: 0.75, coolTint: false,
  },
};

export const DEFAULT_SEASON = 'summer';
export const DEFAULT_WEATHER = 'sunny';
