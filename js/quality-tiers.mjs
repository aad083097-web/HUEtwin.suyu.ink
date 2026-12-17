// 四档画质（流畅 / 均衡 / 高画质 / 电影画质）的唯一参数表。
// 纯数据、不依赖 three，方便单测；各模块从这张表取自己的参数，避免数字散落在各处。
// 标「现状」的是实测基线，其余是按报告设计的预算值。
export const QUALITY = {
  low: {
    key: 'low', name: '流畅',
    shortSide: 400,          // 目标短边（内部像素预算）
    maxLong: 866,            // 长边上限
    minScale: 0.55,          // 自适应分辨率下限
    fpsCap: 60,
    // 连续 10 秒低于 40 帧且分辨率已到下限 → 锁 30 帧兜底
    lowFpsFallback: { below: 40, seconds: 10, fpsCap: 30 },
    fogMul: 0.0004 / 0.00012,   // 雾密度 0.0004（相对气候基准 0.00012）
    far: 3000,
    shadow: { size: 0, radius: 0, interval: 200, mapType: 'PCF' },
    reflection: { enabled: false, width: 0, every: 0, trees: 'none' },
    postfx: 'off',
    envMap: false,
    materials: 'lambert-all',      // 全 Lambert（水面与特效 Shader 除外）
    texMax: 512,
    anisotropy: 1,
    treeLod: 0.5,
    visibility: 0.5,          // sceneVisibility 射程系数
    grassDensity: 0.4,
    particles: 0.25,
    zone: { resident: 2, prefetch: 70, release: 120, releaseDelay: 1000 },
    npc: { skipRadius: 50, skipEvery: 3, visibleCap: 15 },
    animalTick: 200,
  },
  balanced: {
    key: 'balanced', name: '均衡',
    shortSide: 480,
    maxLong: 1040,
    minScale: 0.65,
    fpsCap: 60,
    lowFpsFallback: null,
    fogMul: 0.0002 / 0.00012,   // 雾密度 0.0002
    far: 6000,
    shadow: { size: 512, radius: 30, interval: 200, mapType: 'PCF' },
    reflection: { enabled: true, width: 256, every: 2, trees: 'none' },
    postfx: 'off',
    envMap: false,
    materials: 'lambert-veg',      // 树、草、远景、路面换 Lambert，近处建筑保留 Standard
    texMax: 1024,
    anisotropy: 2,
    treeLod: 0.7,
    visibility: 0.7,
    grassDensity: 0.7,
    particles: 0.5,
    zone: { resident: 3, prefetch: 80, release: 135, releaseDelay: 1500 },
    npc: { skipRadius: 80, skipEvery: 2, visibleCap: 30 },
    animalTick: 150,
  },
  high: {
    key: 'high', name: '高画质',
    shortSide: 576,
    maxLong: 1248,
    minScale: 0.65,
    fpsCap: 60,
    lowFpsFallback: null,
    fogMul: 1,
    far: 12000,
    shadow: { size: 1024, radius: 46, interval: 100, mapType: 'PCF' },
    reflection: { enabled: true, width: 512, every: 2, trees: 'half' },
    postfx: 'high',                // 默认关；自适应分辨率吃紧时退 FXAA+锐化（light）
    envMap: true,
    materials: 'standard',
    texMax: 1024,
    anisotropy: 4,
    treeLod: 1,
    visibility: 1,
    grassDensity: 1,
    particles: 1,
    zone: { resident: 4, prefetch: 95, release: 155, releaseDelay: 1500 },
    npc: { skipRadius: 120, skipEvery: 2, visibleCap: 0 },
    animalTick: 100,
  },
  cinematic: {
    key: 'cinematic', name: '电影画质',
    shortSide: 720,
    maxLong: 1560,
    minScale: 0.8,
    fpsCap: 30,
    lowFpsFallback: null,
    fogMul: 1,
    far: 30000,
    shadow: { size: 2048, radius: 55, interval: 100, mapType: 'PCFSoft' },
    reflection: { enabled: true, width: 640, every: 1, trees: 'full' },
    postfx: 'cinematic',
    envMap: true,
    materials: 'standard',
    texMax: 2048,
    anisotropy: 4,
    treeLod: 1.2,
    visibility: 1.2,
    grassDensity: 1,
    particles: 1,
    zone: { resident: 5, prefetch: 110, release: 180, releaseDelay: 1500 },
    npc: { skipRadius: Infinity, skipEvery: 1, visibleCap: 0 },
    animalTick: 100,
  },
};

QUALITY.anime = {
  ...QUALITY.high,
  key: 'anime', name: '动漫画质 · 日漫',
  shortSide: 720, maxLong: 1560, minScale: .70, postfx: 'anime',
  reflection: {enabled:true,width:384,every:2,trees:'half'},
  envMap: false, grassDensity: .85, treeLod: .93,
};
QUALITY.rainnight = {
  ...QUALITY.high,
  key: 'rainnight', name: '雨夜映光',
  shortSide: 720, maxLong: 1560, minScale: .7, postfx: 'rainnight',
  shadow: {...QUALITY.high.shadow, size: 1536},
  reflection: {enabled:true,width:448,every:2,trees:'half'},
  envMap:false, grassDensity:.9,
};
export function tierOf(mode) {
  return QUALITY[mode] || QUALITY.balanced;
}

/** 角色更新降频：距离超过 skipRadius 时每 skipEvery 帧才更新一次（1 = 每帧）。 */
export function npcSkipEvery(tier, distance) {
  if (!tier || tier.npc.skipEvery <= 1) return 1;
  return distance > tier.npc.skipRadius ? tier.npc.skipEvery : 1;
}
