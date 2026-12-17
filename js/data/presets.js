// 天气与季节参数表。场景单位：模型被归一化到最大边长 ≈ 1000（1 单位 ≈ 1.74 米）。
// 天空现在是自写渐变 + 云层（sky.js / skyPalette.js），阳光颜色也由太阳高度角算出（skyPalette.sunTint），
// 所以这里不再按季节单独写 sunColor。天气字段：
// cloud 低层积云覆盖、cloudHigh 高层条状云（火烧云靠它）、cloudDensity 低云厚度、overcast 阴天整片铺满层云；
// burn 火烧云强度（日出日落前后天边烧红）、deep 大晴天的天空更深蓝、flash 闷雷闪电强度、fogSunK 雾霭朝日染色强度。
// 最终画面 = 季节基础值 × 天气系数，两者都在 environment.js 里平滑插值到目标值。

export const SEASONS = {
  spring: {
    dormancy: 0, grassCure: 0, bloom: 1, fireflies: 0, crickets: 0,
    label: '春', hint: '嫩绿植被 · 暖色温',
    declination: 0,                             // 太阳赤纬（度）：春分前后约 0°，决定正午太阳高度与昼长
    sunIntensity: 3.0,
    tint: '#fff8ef',                            // 全局色温
    vegColor: '#8fd35a', vegMix: 0.55, grassColor: '#9ad468', grassMix: 0.4,          // 植被颜色与替换强度
    groundSnow: 0, leaves: 0, snowFall: 0, ice: 0,
  },
  summer: {
    dormancy: 0, grassCure: 0, bloom: 1, fireflies: 1, crickets: 1,
    label: '夏', hint: '深绿植被 · 高照度 · 阴影锐利',
    declination: 23.44,                         // 夏至
    sunIntensity: 3.3,
    tint: '#ffffff',
    vegColor: '#3f8a2e', vegMix: 0.0, grassColor: '#5d9a3e', grassMix: 0.0,          // 模型本身就是夏季配色，不替换
    groundSnow: 0, leaves: 0, snowFall: 0, ice: 0,
  },
  autumn: {
    dormancy: 0, grassCure: .84, bloom: 0, fireflies: 0, crickets: 0,
    label: '秋', hint: '金黄橙红 · 暖金斜射光 · 落叶飘落',
    declination: -4,                            // 秋分后（10 月中）
    sunIntensity: 2.9,
    tint: '#fff1dc',
    vegColor: '#e0902c', vegMix: 0.78, grassColor: '#b9a45a', grassMix: 0.45,
    groundSnow: 0, leaves: 1, snowFall: 0, ice: 0,
  },
  winter: {
    dormancy: 1, grassCure: 1, bloom: 0, fireflies: 0, crickets: 0,
    label: '冬', hint: '地面积雪 · 湖水流动 · 光影柔和',
    declination: -23.44,                        // 冬至
    sunIntensity: 2.0,
    tint: '#eef3ff',
    vegColor: '#9a8462', vegMix: 0.9, grassColor: '#b79b53', grassMix: 0.92,
    groundSnow: .75, leaves: 0, snowFall: 0, ice: 0,   // 与漫游物理一致，冬季湖水仍流动
  },
};

export const WEATHERS = {
  sunny: {
    label: '晴', sunMul: 1.0, hemiMul: 1.0, envMul: 1.0, shadow: 1.0,
    exposure: 0.9, fogColor: '#d8e5ed', fogDensity: 0.00066, fogSunK: 0.5,
    cloud: 0.465, cloudHigh: 0.31, towerClouds: 0, cloudDensity: 0.77, overcast: 0, burn: 0.7, deep: 0, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0, emissive: 1.0, coolTint: false,
  },
  clear: {
    label: '大晴天', sunMul: 1.08, hemiMul: 0.95, envMul: 1.0, shadow: 1.05,
    exposure: 0.84, fogColor: '#aec6e0', fogDensity: 0.00049, fogSunK: 0.45,
    cloud: 0.05, cloudHigh: 0.03, towerClouds: 0, cloudDensity: 0.4, overcast: 0, burn: 0.55, deep: 0.85, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0, emissive: 1.0, coolTint: false,
  },
  clouds: {
    label: '大白云', sunMul: 0.92, hemiMul: 1.0, envMul: 1.0, shadow: 0.85,
    exposure: 0.88, fogColor: '#b9cbdd', fogDensity: 0.000072, fogSunK: 0.4,
    cloud: 0.50, cloudHigh: 0.09, towerClouds: 1, cloudDensity: 0.98, overcast: 0, burn: 0.4, deep: 0.5, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0, emissive: 1.0, coolTint: false,
  },
  sunset: {
    label: '火烧云', sunMul: 0.85, hemiMul: 0.85, envMul: 0.95, shadow: 0.75,
    exposure: 1.1, fogColor: '#c98f78', fogDensity: 0.00011, fogSunK: 0.6,
    cloud: 0.2, cloudHigh: 0.5, towerClouds: 0, cloudDensity: 0.6, overcast: 0, burn: 1.0, deep: 0, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0, emissive: 1.0, coolTint: false,
    forceHour: 19.4,                            // 这个天气按下去直接跳到这个时刻（火烧云只在日落前后好看）
  },
  blue: {
    label: '蓝调', sunMul: 0.3, hemiMul: 0.75, envMul: 0.8, shadow: 0.35,
    exposure: 1.35, fogColor: '#334c82', fogDensity: 0.00028, fogSunK: 0.6,
    cloud: 0.3, cloudHigh: 0.42, towerClouds: 0, cloudDensity: 0.7, overcast: 0, burn: 0.7, deep: 0, flash: 0,
    wet: 0.15, snowCover: 0, rain: 0, snow: 0, desat: 0, emissive: 1.0, coolTint: true,
    forceHour: 20.05,
  },
  cloudy: {
    label: '多云', sunMul: 0.35, hemiMul: 1.15, envMul: 1.1, shadow: 0.45,
    exposure: 0.95, fogColor: '#8f9aa8', fogDensity: 0.00026, fogSunK: 0.15,
    cloud: 0.72, cloudHigh: 0.15, towerClouds: 0, cloudDensity: 0.8, overcast: 0.25, burn: 0.1, deep: 0, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0.1, emissive: 0.9, coolTint: false,
  },
  overcast: {
    label: '阴', sunMul: 0.19, hemiMul: 0.86, envMul: 0.86, shadow: 0.23,
    exposure: 0.92, fogColor: '#9da6af', fogDensity: 0.00033, fogSunK: 0.06,
    cloud: 0.86, cloudHigh: 0.22, towerClouds: 0, cloudDensity: 0.9, overcast: 0.76, burn: 0.03, deep: 0, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0.13, emissive: 0.78, coolTint: true,
  },
  foggy: {
    label: '雾', sunMul: 0.32, hemiMul: 1.0, envMul: 0.92, shadow: 0.3,
    exposure: 0.94, fogColor: '#c4d0d9', fogDensity: 0.00135, fogSunK: 0.04,
    cloud: 0.58, cloudHigh: 0.12, towerClouds: 0, cloudDensity: 0.65, overcast: 0.22, burn: 0.12, deep: 0, flash: 0,
    wet: 0, snowCover: 0, rain: 0, snow: 0, desat: 0.16, emissive: 0.9, coolTint: false,
  },
  rainy: {
    label: '阵雨', sunMul: 0.08, hemiMul: 0.65, envMul: 0.78, shadow: 0.16,
    exposure: 0.86, fogColor: '#596573', fogDensity: 0.00055, fogSunK: 0,
    cloud: 0.9, cloudHigh: 0.2, towerClouds: 0, cloudDensity: 0.88, overcast: 0.72, burn: 0, deep: 0, flash: 0.3,
    wet: 1, snowCover: 0, rain: 1, snow: 0, desat: 0.25, emissive: 0.6, coolTint: false,
  },
  snowy: {
    label: '雪', sunMul: 0.22, hemiMul: 1.0, envMul: 1.0, shadow: 0.3,
    exposure: 0.92, fogColor: '#b7c2cf', fogDensity: 0.0008, fogSunK: 0.1,
    cloud: 0.95, cloudHigh: 0.2, towerClouds: 0, cloudDensity: 1, overcast: 0.7, burn: 0, deep: 0, flash: 0,
    wet: 0, snowCover: 0.95, rain: 0, snow: 1, desat: 0.2, emissive: 0.75,
    coolTint: true,
  },
};

export const DEFAULT_SEASON = 'summer';
export const DEFAULT_WEATHER = 'sunny';
