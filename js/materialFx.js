// 材质效果：给模型所有标准材质注入同一组 uniform，用来做积雪覆盖、地面湿润、植被季节染色、饱和度调节。
// 所有材质共享同一个 uniform 对象，天气/季节模块只改这里的数值，就能平滑地影响整个场景，不需要逐个改材质。
import * as THREE from 'three';
import { FACADE_FLOORS, civicFloorLights, facadeFloorShader } from './facadeFloors.js?v=20261217-jlu17';
import { WINDOW_GLASS_GLSL, APPLY_WINDOW_GLASS_GLSL } from './windowGlass.js?v=20261217-jlu17';

import { rainUniforms, rainDecl, rainFinish, isReflector } from './rain-finish.js';
import { artMode } from './campus-art.js';
import { surfaceLook } from './campus-look.glsl.js?v=20261217-winter1';
export const fx = {
  ...rainUniforms,
  uCampusArt: artMode,
  uSnow: { value: 0 },          // 积雪覆盖程度 0~1（只盖朝上的面）
  uGrassCure: { value: 0 },
  uBloom: { value: 0 },
  uWinterCover: { value: 0 },   // 冬季的连续积雪层，独立于降雪天气
  uWet: { value: 0 },           // 湿润程度 0~1（压暗 + 变光滑 = 反光）
  uDesat: { value: 0 },         // 去饱和 0~1（雾天）
  uEmissive: { value: 1 },      // 自发光材质（橙砖墙）亮度系数，阴雨天压暗
  uTint: { value: new THREE.Color(1, 1, 1) }, // 季节整体色调（色温）
  uLightTint: { value: new THREE.Color(1, 1, 1) }, // 自发光的昼夜色调（橙砖墙在夜里变暗变冷）
  uDay: { value: 1 },
  uCanopyMap: { value: null },
  uCanopyRect: { value: new THREE.Vector4() },
  uWaterSeconds: { value: 0 },
  uBuildingSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uWindowSky: { value: new THREE.Color() },
  uWindowHorizon: { value: new THREE.Color() },
  // JLU Campus 移植贴图 / 天空全景（js/jlu-materials.js 装载后把 uJluMaps 置 1）
  uJluMaps: { value: 0 },
  uJluAsphalt: { value: null }, uJluAsphaltN: { value: null },
  uJluPaving: { value: null }, uJluPavingN: { value: null },
  uJluGrass: { value: null }, uJluGrassN: { value: null },
  uJluGranite: { value: null }, uJluGraniteN: { value: null },
  uJluSky: { value: null },
  uNight: { value: 0 },         // 夜晚程度 0~1：窗户亮灯
  uIce: { value: 0 },           // 湖面结冰 0~1
  uGround: { value: 0 },        // 校园地面的世界高度（污渍、墙脚渍从这里往上算）
  uDetail: { value: 1 },        // 材质写实化（底色压回真实范围、表面颗粒、墙脚污渍）0~1
  // 雾的朝日染色（fog.js 替换的 three 内置 fog chunk 用）：所有带雾材质自动生效，不需要逐个挂
  uFogSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uFogSunColor: { value: new THREE.Color(1, 1, 1) },
  uFogSunK: { value: 0 },
  // 圆形软边阴影淡出：xy = 阴影框中心(世界 XZ)，z = 开始淡出半径，w = 完全淡出半径
  uShadowFade: { value: new THREE.Vector4(0, 0, 1e5, 2e5) },
  // 太阳是否未被山体遮挡（0 = 已落入山后，湖面不再产生太阳高光柱）
  uSunVisible: { value: 1 },
};

// 植被专用：季节颜色
export const vegFx = {
  uVegColor: { value: new THREE.Color(0.4, 0.7, 0.3) },
  uVegMix: { value: 0 },        // 树冠：0 = 保持模型原色（夏季），1 = 完全替换成季节色
  uGrassColor: { value: new THREE.Color(0.4, 0.7, 0.3) },
  uGrassMix: { value: 0 },      // 草地 / 航拍地表：单独控制，避免整片地面颜色过重
};

export const GRASS_TINT_GLSL = /* glsl */ `
vec3 fxGrassTint(vec3 live) {
  float luminance = dot(live, vec3(.21,.72,.07));
  vec3 straw = vec3(.31,.263,.126) * clamp(.80 + luminance * .65,.80,1.14);
  return mix(live, straw, uGrassCure);
}
`;

const COMMON_GLSL = /* glsl */ `
uniform float uSnow, uWinterCover, uGrassCure, uBloom;
#if defined(PN_GROUND) || defined(IS_LAWN) || defined(IS_NIGHT_GROUND)
  uniform sampler2D uCanopyMap;
  uniform vec4 uCanopyRect;
#endif
#ifdef IS_WATER
  uniform float uWaterSeconds, uSunVisible;
  uniform vec3 uWindowSky, uWindowHorizon;
  vec2 lakeSlope = vec2(0.);
  float bankShade = 0.;
#endif
uniform float uWet;
uniform float uDesat;
uniform float uEmissive;
uniform float uCampusArt;
uniform vec3 uTint, uLightTint, uBuildingSunDir;
uniform float uDay, uNight, uIce, uGround, uDetail;
#ifdef IS_VEG
uniform vec3 uVegColor, uGrassColor;
uniform float uVegMix, uGrassMix;
#endif
// JLU 真实路面 / 铺装贴图（只在对应材质变体里声明采样器，避免占满纹理单元）
uniform float uJluMaps;
#if defined(IS_ASPHALT)
  uniform sampler2D uJluAsphalt, uJluAsphaltN;
#elif defined(IS_PAVING)
  uniform sampler2D uJluPaving, uJluPavingN;
#elif defined(IS_PLAZA)
  uniform sampler2D uJluGranite, uJluGraniteN, uJluPaving, uJluPavingN;
#endif
// 便宜的 hash 噪声，用于积雪边缘的斑驳感
float fxHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fxNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(fxHash(i), fxHash(i + vec2(1, 0)), u.x), mix(fxHash(i + vec2(0, 1)), fxHash(i + vec2(1, 1)), u.x), u.y);
}
#ifdef IS_PLAZA
// Average the periodic grout strips over each pixel footprint, one axis at a time.
vec2 plazaJointCoverage(vec2 coord, float width) {
  vec2 span = max(fwidth(coord), vec2(.001));
  vec2 low = coord + width*.5 - span*.5;
  vec2 high = low + span;
  vec2 coverage = (floor(high)-floor(low))*width
    + min(fract(high), vec2(width)) - min(fract(low), vec2(width));
  return clamp(coverage/span, 0.0, 1.0);
}
#endif
${GRASS_TINT_GLSL}
float fxTurfPattern(vec2 ground) {
  float clumps = fxNoise(ground * .34);
  float mottling = fxNoise(ground * .092);
  float fade = 1.0 - smoothstep(.22, .88, length(fwidth(ground * .34)));
  // 远景草点固定在草坪坐标上，像素覆盖不足时淡出，避免飞行时闪烁。
  vec2 cell = ground * 1.18;
  float seed = fxHash(floor(cell));
  vec2 offset = fract(cell) - .5 - .58 * (fract(seed * vec2(13.1, 31.7)) - .5);
  float footprint = length(fwidth(cell));
  float aa = max(.015, footprint * .36);
  float dots = 1.0 - smoothstep(.21-aa, .21+aa, length(offset));
  float farGrass = smoothstep(22., 50., distance(ground, cameraPosition.xz) + abs(cameraPosition.y-vWorldPosFx.y)*.65)
    * (1.0 - smoothstep(.52, 1.18, footprint));
  return (1.0 + farGrass * dots * mix(-.64, .22, seed)) * mix(.89, 1.11, mottling) * (1.0 + (clumps - .5) * .39 * fade);
}
`;

const APPLY_GLSL = /* glsl */ `
float fxSnowMask = 0.;
{
  // 视空间里的“世界向上”方向，用来判断表面朝向
  vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float upness = clamp(dot(normal, upV), 0.0, 1.0);
  float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));

#if defined(IS_VEG) && !defined(IS_FOLIAGE)
  // 植被：只处理“偏绿”的像素（航拍地表里的道路、屋顶不受影响），保留明暗层次，把色相换成季节色
  float green = smoothstep(0.01, 0.08, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
  #ifdef IS_GRASS
    diffuseColor.rgb = mix(diffuseColor.rgb, uGrassColor * (lum * 2.2 + 0.06), uGrassMix * green);
  #else
    diffuseColor.rgb = mix(diffuseColor.rgb, uVegColor * (lum * 2.4 + 0.08), uVegMix * green);
  #endif
#endif

#if defined(IS_LAWN) || defined(IS_GRASS)
  // 草面在任何距离都不能是一块光板。用世界坐标叠多尺度颗粒（0.3m 草簇 / 1.6m 小斑 / 7m 大斑），
  // 每层的可见度按像素世界足迹（fwidth）衰减，所以拉远不会摩尔纹，近处也不会糊成噪点。
  {
    vec2 wp = vWorldPosFx.xz;
    float foot = max(fwidth(wp.x), fwidth(wp.y));            // 一个像素盖住多少米
    float fine   = fxNoise(wp * 3.2);
    float mid    = fxNoise(wp * 0.62 + 7.3);
    float coarse = fxNoise(wp * 0.14 + 3.1);
    float kFine   = 1.0 - smoothstep(0.05, 0.30, foot);
    float kMid    = 1.0 - smoothstep(0.25, 1.10, foot);
    float kCoarse = 1.0 - smoothstep(0.90, 4.50, foot);
    float grain = (mix(0.5, fine, kFine) + 0.55 * mix(0.5, mid, kMid) + 0.70 * mix(0.5, coarse, kCoarse)) / 2.25;
    diffuseColor.rgb *= mix(1.0, 0.74 + 0.52 * grain, 0.9);
    // 冷暖小幅偏移：远看是深浅不一的草皮，不是一块纯色
    diffuseColor.rgb *= vec3(1.0, 1.0 + (grain - 0.5) * 0.12, 1.0 - (grain - 0.5) * 0.16);
  }
#endif
#if defined(IS_LAWN)
  // 近处的草坪底纹（草叶实例覆盖不到的地方仍连续）
  diffuseColor.rgb *= fxTurfPattern(vWorldPosFx.xz);
#endif
#if (defined(IS_GRASS) || defined(IS_LAWN)) && !defined(PN_GROUND)
  diffuseColor.rgb = fxGrassTint(diffuseColor.rgb);
#endif

#ifdef IS_PLAZA
  vec2 pavingXZ = vWorldPosFx.xz;
  vec2 slab = pavingXZ / vec2(1.40, 1.02);
  vec2 joint = plazaJointCoverage(slab, .042);
  vec2 course = plazaJointCoverage(slab / 4.0, .031);
  float stoneTone = mix(.94, 1.07, fxNoise(pavingXZ * .18));
  float jointTone = (1.0 - .20*joint.x) * (1.0 - .20*joint.y);
  float courseTone = (1.0 - .14*course.x) * (1.0 - .14*course.y);
  diffuseColor.rgb *= mix(1.0, stoneTone * jointTone * courseTone, smoothstep(.22,.74,upness));
#endif

#if defined(IS_COBBLESTONE)
  {
    // 图书馆北侧石子/鹅卵石铺装路面：多尺度不规则碎石块 + 深色嵌缝 + 立体圆顶法线起伏
    vec2 cobXZ = vWorldPosFx.xz;
    float cobFw = length(fwidth(cobXZ));
    float cobFade = 1.0 - smoothstep(.05, .42, cobFw);
    float fineFade = 1.0 - smoothstep(.02, .16, cobFw);
    // 粗石子层（约 0.24m 一颗不规则石子，3×3 邻域 Voronoi 求石心距与边界缝）
    vec2 gUV = cobXZ * 4.2;
    vec2 gId = floor(gUV);
    vec2 gFr = fract(gUV);
    float d1 = 8.0, d2 = 8.0;
    vec2 bestVec = vec2(0.0);
    float stoneSeed = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 nb = vec2(float(i), float(j));
        vec2 cid = gId + nb;
        vec2 jitter = vec2(fxHash(cid), fxHash(cid + vec2(37.2, 17.9)));
        vec2 r = nb + (.16 + .68 * jitter) - gFr;
        float d = dot(r, r);
        if (d < d1) {
          d2 = d1; d1 = d;
          bestVec = r;
          stoneSeed = fxHash(cid + vec2(11.3, 53.7));
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    float edgeGap = sqrt(d2) - sqrt(d1);
    float stoneMask = smoothstep(.045, .135, edgeGap);
    // 细碎石子叠加层（约 0.11m 颗粒质感）
    vec2 sUV = cobXZ * 9.5 + vec2(4.7, -2.3);
    vec2 sId = floor(sUV);
    vec2 sFr = fract(sUV);
    vec2 sJit = vec2(fxHash(sId), fxHash(sId + vec2(19.1, 41.3)));
    float sDist = length(sFr - (.22 + .56 * sJit));
    float fineSpeck = (1.0 - smoothstep(.24, .44, sDist)) * (fxHash(sId + 7.1) - .45) * .26 * fineFade;
    // 自然花岗岩/河卵石色差：青灰、暖灰、浅米灰、深玄武岩交错
    vec3 colA = vec3(.52, .50, .47);
    vec3 colB = vec3(.38, .40, .43);
    vec3 colC = vec3(.61, .58, .53);
    vec3 stoneCol = stoneSeed < .45
      ? mix(colB, colA, stoneSeed / .45)
      : mix(colA, colC, (stoneSeed - .45) / .55);
    // 偶尔夹杂深色碎石颗粒
    stoneCol = mix(stoneCol, vec3(.25, .26, .28), step(.86, stoneSeed) * .55);
    stoneCol *= .92 + .16 * fxNoise(cobXZ * .32);
    stoneCol += fineSpeck;
    // 石块圆顶高光与深色嵌缝
    float dome = clamp(1.0 - d1 * 1.45, 0.0, 1.0);
    vec3 groutCol = vec3(.24, .23, .21);
    vec3 cobCol = mix(groutCol, stoneCol * (.84 + .26 * dome), stoneMask);
    vec3 farCobCol = vec3(.45, .44, .42) * (.90 + .20 * fxNoise(cobXZ * .45));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(farCobCol, cobCol, cobFade), smoothstep(.25, .8, upness));
    // 石子凸起法线扰动：阳光与路灯下能看到石粒起伏立体感
    vec2 bumpN = -bestVec * (1.8 * stoneMask * cobFade);
    normal = normalize(normal + mat3(viewMatrix) * vec3(bumpN.x, 0.0, bumpN.y) * smoothstep(.25, .8, upness));
    #ifndef FX_LAMBERT
      roughnessFactor = mix(roughnessFactor, mix(.94, .76, stoneMask), cobFade * smoothstep(.25, .8, upness));
    #endif
  }
#elif defined(IS_ASPHALT) || defined(IS_PAVING)
  vec2 roadXZ = vWorldPosFx.xz;
  #ifdef IS_ASPHALT
    diffuseColor.rgb *= mix(vec3(1.), vec3(.69,.62,.52), uDay);
    if (uJluMaps > .5) {
      vec2 jluUv = roadXZ * .062;
      vec3 jluTex = texture2D(uJluAsphalt, jluUv).rgb;
      float jluLum = max(dot(diffuseColor.rgb, vec3(.299, .587, .114)), .03);
      diffuseColor.rgb = jluTex * (.56 + jluLum * .62);
      vec2 jluN = texture2D(uJluAsphaltN, jluUv).rg * 2. - 1.;
      normal = normalize(normal + mat3(viewMatrix) * vec3(jluN.x, 0.0, jluN.y) * .26 * smoothstep(.25, .8, upness));
    }
  #endif
  float pavement = mix(.93, 1.07, fxNoise(roadXZ * .24));
  float aggregateFade = 1.0 - smoothstep(.04, .32, length(fwidth(roadXZ)));
  pavement *= 1.0 + (fxNoise(roadXZ * 17.0) - .5) * .30 * aggregateFade;
  #ifdef IS_PAVING
    vec2 tile = roadXZ / vec2(.84, .65);
    tile.x += mod(floor(tile.y), 2.0) * .5;
    vec2 edge = abs(fract(tile + .5) - .5);
    vec2 pixel = clamp(fwidth(tile), vec2(.002), vec2(.4));
    vec2 interior = smoothstep(vec2(.022) - pixel, vec2(.022) + pixel, edge);
    float tileFade = 1.0 - smoothstep(.22, .85, length(pixel));
    pavement *= mix(1.0, mix(.86, 1.14, fxHash(floor(tile))) * (.72 + .28 * interior.x * interior.y), tileFade);
  #endif
  diffuseColor.rgb *= mix(1.0, pavement, smoothstep(.25, .8, upness));
  #ifdef IS_PAVING
    if (uJluMaps > .5) {
      vec2 jluUv = roadXZ * .17;
      vec3 jluTex = texture2D(uJluPaving, jluUv).rgb;
      float jluLum = max(dot(diffuseColor.rgb, vec3(.299, .587, .114)), .03);
      diffuseColor.rgb = jluTex * (.58 + jluLum * .60);
      vec2 jluN = texture2D(uJluPavingN, jluUv).rg * 2. - 1.;
      normal = normalize(normal + mat3(viewMatrix) * vec3(jluN.x, 0.0, jluN.y) * .22 * smoothstep(.25, .8, upness));
    }
  #endif
#endif
#ifdef IS_PLAZA
  if (uJluMaps > .5) {
    vec2 jluUv = vWorldPosFx.xz * .24;
    vec3 jluStone = texture2D(uJluGranite, jluUv).rgb;
    vec3 jluWalk = texture2D(uJluPaving, vWorldPosFx.xz * .175).rgb;
    float jluLum = dot(diffuseColor.rgb, vec3(.299, .587, .114));
    diffuseColor.rgb = mix(jluWalk, jluStone, smoothstep(.35, .62, jluLum)) * (.64 + jluLum * .46);
    vec2 jluN = texture2D(uJluGraniteN, jluUv).rg * 2. - 1.;
    normal = normalize(normal + mat3(viewMatrix) * vec3(jluN.x, 0.0, jluN.y) * .16);
  }
#endif
  diffuseColor.rgb *= uTint;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum), uDesat);

#ifndef IS_VEG
  {
    // ---- 写实化 ----
    // 1) 模型里的铺装、墙面偏“白”（亮度 0.75 以上），真实混凝土、砖石的反照率多在 0.2~0.5：软膝盖把过亮的底色压回去
    float lumA = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb *= 1.0 - 0.46 * smoothstep(0.18, 0.78, lumA);
    #ifndef IS_DIRT
    // 细颗粒只在近处有可见收益，远处保留材质底色和贴图。泥土不走颗粒噪声，保持干净的泥色。
    float dist = distance(vWorldPosFx, cameraPosition);
    if (uDetail > 0.0 && dist < 120.0) {
      vec3 wnG = inverseTransformDirection(normal, viewMatrix);
      vec2 gp = abs(wnG.y) > 0.6 ? vWorldPosFx.xz : (abs(wnG.x) > abs(wnG.z) ? vWorldPosFx.zy : vWorldPosFx.xy);
      float fade = 1.0 - smoothstep(45.0, 120.0, dist);
      float grain = (fxNoise(gp * 0.55) - 0.5) * 0.23;
      if (uDetail > 1.0 && dist < 70.0) grain += (fxNoise(gp * 17.0) - 0.5) * 0.22;
      float heightAbove = max(vWorldPosFx.y - uGround, 0.0);
      float dirt = (1.0 - smoothstep(0.0, 3.2, heightAbove)) * (1.0 - smoothstep(0.35, 0.8, abs(wnG.y)));
      diffuseColor.rgb *= 1.0 + (grain - dirt * 0.33) * fade;
    }
    #endif
  }
#endif

#ifdef IS_WATER
  // 水面：不积雪、不变湿；冬天按 uIce 结冰（发白、带裂纹明暗、变粗糙）
  float crack = fxNoise(vWorldPosFx.xz * 0.35) * 0.6 + fxNoise(vWorldPosFx.xz * 1.7) * 0.4;
  // 冰不是雪：原来冰色最高到 0.96（近白），冬天整片湖像被雪铺平。
  // 现在压到钢蓝，明暗差主要来自裂纹噪声，远看是有层次的冰面而不是一块白板。
  vec3 iceCol = mix(vec3(0.30, 0.42, 0.50), vec3(0.55, 0.68, 0.76), smoothstep(0.25, 0.80, crack));
  diffuseColor.rgb = mix(diffuseColor.rgb, iceCol, uIce * 0.90);
  #ifndef FX_LAMBERT
    roughnessFactor = mix(roughnessFactor * 0.35, 0.24, uIce);
  #endif
  // 湖面不铺雪：结冰就让冰本身发白，再盖一层雪会把整片湖变成白地
  float snow = 0.0;
#else
  // 湿润：朝上的面更暗、更光滑，在环境贴图下产生反光
  float wet = uWet * smoothstep(0.3, 0.9, upness);
  diffuseColor.rgb *= 1.0 - 0.34 * wet;
  // 湿面要反光，但不能镜面到把路灯、月光反成一块比光源还亮的白斑；夜里再哑一点
  #ifndef IS_DRY_FINISH
    #ifndef FX_LAMBERT
      roughnessFactor = mix(roughnessFactor, mix(0.38, 0.24, uDay), wet);
    #endif
  #endif

  #ifdef IS_BARK
    if (uDetail > 0.0 && distance(vWorldPosFx, cameraPosition) < 60.0) {
      vec2 ridgesPos = vec2(vWorldPosFx.x + vWorldPosFx.z * 0.7, vWorldPosFx.y);
      diffuseColor.rgb *= mix(0.65, 1.24, fxNoise(ridgesPos * vec2(34.0, 2.2)));
    }
  #endif
  // 积雪：平滑噪声做阈值，uSnow 越大覆盖越多；阈值整体下移 0.12，保证 uSnow = 0 时一点雪都不剩
  float snow = 0.0;
  #ifndef IS_LAKE_BED
  if (uSnow > 0.001 || uWinterCover > 0.001) {
  float n = fxNoise(vWorldPosFx.xz * 0.06) * 0.65 + fxNoise(vWorldPosFx.xz * 0.25) * 0.35;
  n = clamp((n - 0.5) * 1.6 + 0.5, 0.02, 0.98);
  n = mix(n, 0.45, smoothstep(400.0, 2500.0, distance(vWorldPosFx, cameraPosition)));   // 远处斑点会闪成雪花噪点，渐变成均匀覆盖
  snow = smoothstep(0.45, 0.85, upness) * smoothstep(n - 0.12, n + 0.12, uSnow * 1.24 - 0.12);
  #ifdef IS_BLOCK_SOIL
    // 同一列裸露侧土沿用顶面的积雪阈值，垂直面也能显出雪层。
    snow = max(uWinterCover, smoothstep(n - .12, n + .12, uSnow * 1.24 - .12));
  #elif defined(IS_BLOCK_CROWN) && defined(USE_MAP)
    float rim = (1. - abs(dot(normal, upV))) * smoothstep(.74,.80,vMapUv.y);
    snow = max(snow, rim * max(uWinterCover,uSnow));
  #elif defined(IS_BARK)
    // 枝条上侧堆雪，竖直树皮保留斑驳的附着雪。
    vec2 barkPos = vec2(vWorldPosFx.x + vWorldPosFx.z * 0.7, vWorldPosFx.y);

    float barkSnow = smoothstep(0.35, 0.75, fxNoise(barkPos * 2.5));
    snow = max(snow, uSnow * max(0.70 * barkSnow, smoothstep(0.05, 0.65, upness)));
  #elif defined(IS_GRASS)
    snow = max(snow, uWinterCover);
  #else
    snow = max(snow, uWinterCover * smoothstep(0.05, 0.45, upness));
  #endif
  }
  #endif
  fxSnowMask = snow;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.97), snow);
  #ifndef FX_LAMBERT
    roughnessFactor = mix(roughnessFactor, 0.85, snow);
  #endif
#endif
  totalEmissiveRadiance *= uEmissive * uLightTint * (1.0 - snow);

#ifdef IS_FOLIAGE
  // 叶片透射和树冠内部的天空散射，沿用同一季节色。
  float leafSky = 0.5 + 0.5 * dot(normal, upV);
  float summerLeaf = (1.0 - uGrassCure) * (1.0 - snow) * uDay;
  diffuseColor.rgb *= mix(vec3(1.), vec3(1.25,1.09,.84), summerLeaf);
  vec3 shadeLift = diffuseColor.rgb * vec3(.98, 1.0, .89);
  totalEmissiveRadiance += shadeLift * mix(.032, .32 + .15 * leafSky, uDay) * (1.0 - snow);
#elif defined(IS_LAWN)
  // 让远景/背阴地面草坪与近处 3D 草叶保持一致的明度与暖绿基调，消除草叶淡出边界色差
  totalEmissiveRadiance += diffuseColor.rgb * mix(.02, .16, uDay) * (1.0 - snow);
#elif !defined(IS_VEG) && !defined(IS_WATER) && !defined(IS_BARK)
  if (uDay > .01) {
    vec3 wallNormal = inverseTransformDirection(normal, viewMatrix);
    float upright = 1.0 - smoothstep(.22, .78, abs(wallNormal.y));
    float facing = smoothstep(-.18, .55, dot(wallNormal, uBuildingSunDir));
    float fill = (uCampusArt > 1.5 && uCampusArt < 2.5) ? .035 : mix(.30, .049, facing);
    totalEmissiveRadiance += diffuseColor.rgb * uDay * upright * fill * (1.0 - snow);
  }
#endif

#ifdef IS_CIVIC_GLASS
  vec3 paneNormal = inverseTransformDirection(normal, viewMatrix);
  if (abs(paneNormal.y) < .50) {
    vec2 tangent = normalize(vec2(-paneNormal.z, paneNormal.x));
    vec2 pane = vec2(dot(vWorldPosFx.xz, tangent) / 1.75, vWorldPosFx.y / 1.85);
    vec2 cell = floor(pane);
    float on = step(.70, fxHash(cell + floor(dot(vWorldPosFx.xz, paneNormal.xz)) * 3.7));
    vec3 lamp = mix(vec3(.55,.68,.89),vec3(.94,.89,.78),fxHash(cell.yx + 2.7));
    float footprint = max(fwidth(pane.x),fwidth(pane.y));
    totalEmissiveRadiance += mix(lamp * on,vec3(.22,.235,.25),smoothstep(.25,.95,footprint)) * uNight;
    float distanceTint = smoothstep(65.0, 320.0, distance(vWorldPosFx, cameraPosition));
    totalEmissiveRadiance += vec3(.07,.12,.16) * uDay * distanceTint;
  }
#endif

}
`;

// Rebalance the fully lit surfaces before tone mapping, including lake reflections.
const NIGHT_SURFACE_GLSL = /* glsl */ `
#if defined(IS_WATER)
  // 使用当前视线和世界坐标计算天光与风纹，不读取屏幕或上一帧的颜色。
  vec3 waterEye = normalize(cameraPosition - vWorldPosFx);
  vec2 lakeXZ = vWorldPosFx.xz;
  float footprint = max(length(dFdx(lakeXZ)), length(dFdy(lakeXZ)));
  float waveFade = 1. - smoothstep(.14, 1.25, footprint);
  if (waterEye.y > 0. && uIce < .99) {
    vec2 wind = lakeXZ + uWaterSeconds * vec2(.11, -.19);
    float drift = fxNoise(wind * vec2(.60,1.14));
    float gust = fxNoise((lakeXZ - uWaterSeconds * vec2(.13,.17)) * .23);
    float wave = sin(dot(wind, vec2(.74, 3.25)) + drift * 5. + gust * 6.);
    float chop = sin(dot(lakeXZ, vec2(-2.1, 7.6)) + uWaterSeconds * 1.31 + drift * 8.);
    lakeSlope += vec2(.011 * wave - .010 * chop, .015 * wave + .018 * chop) * waveFade * (.5 + gust);
    vec3 ray = reflect(-waterEye, normalize(vec3(lakeSlope.x, 1., lakeSlope.y)));
    float up = clamp(ray.y, 0., 1.);
    float rim = pow(1. - clamp(mix(waterEye.y, up, .58), 0., 1.), 4.);
    vec3 sky = mix(uWindowHorizon, uWindowSky, smoothstep(.015,.47,up));
    #ifdef ENVMAP_TYPE_CUBE_UV
      // 复用全场已有的模糊天空，波纹只改变采样方向。
      sky = mix(sky, textureCubeUV(envMap, envMapRotation * ray, .32).rgb, .38);
    #endif
    float glint = pow(max(dot(ray,uBuildingSunDir),0.), 310.);
    vec3 depthColor = vec3(.017,.076,.086) * uLightTint * (.24 + .76*uDay);
    vec3 lake = mix(depthColor, sky * vec3(.67,.82,.86), .10 + .51 * rim);
    lake *= mix(vec3(1.),vec3(.58,.72,.63),bankShade);
    lake += uLightTint * glint * (1.12 * uDay * uSunVisible);
    // 留下直接光和夜景灯光，水下视角与冰面使用各自原本的材质。
    outgoingLight = mix(outgoingLight, lake, (.42 + .44 * uDay) * (1. - uIce));
  }
  outgoingLight *= mix(1.0, .57, smoothstep(.24, 1.0, uNight));
#elif defined(IS_NIGHT_GROUND) || defined(IS_GRASS) || defined(PN_GROUND)
  float facingSky = inverseTransformDirection(normal, viewMatrix).y;
  outgoingLight *= 1.0 - .27 * smoothstep(.24, 1.0, uNight) * smoothstep(.21, .80, facingSky);
#endif
#if defined(PN_GROUND) || defined(IS_LAWN) || defined(IS_NIGHT_GROUND)
  if (uCanopyRect.z > .0) {
    vec2 uvShade = (vWorldPosFx.xz - uCanopyRect.xy) / uCanopyRect.zw;
    float canopy = 1. - texture2D(uCanopyMap, uvShade).r;
    vec2 sunShift = uBuildingSunDir.xz * 3. / max(.45,uBuildingSunDir.y);
    float distant = 1. - texture2D(uCanopyMap, uvShade + sunShift / uCanopyRect.zw).r;
    float warmth = uDay * (1.-uWinterCover) * (1.-uGrassCure*.52);
    outgoingLight *= 1. - (canopy*.46 + distant*.38) * warmth;
  }
#endif
`;

const DEFINES = {
  matteCurb: ['IS_DRY_FINISH'], hedge: ['IS_VEG', 'IS_DRY_FINISH'], verge: ['IS_VEG', 'IS_GRASS', 'IS_LAWN', 'IS_DRY_FINISH'],
  dirt: ['IS_DIRT'], plaza: ['IS_PLAZA'], asphalt: ['IS_ASPHALT'], paving: ['IS_PAVING'], cobblestone: ['IS_COBBLESTONE'], graySidewalk: ['IS_PAVING'], treeImpostor: ['IS_VEG', 'IS_FOLIAGE', 'IS_TREE_IMPOSTOR'], meadow: ['IS_VEG', 'IS_GRASS', 'IS_LAWN'], lawn: ['IS_VEG', 'IS_GRASS', 'IS_LAWN'], glass: ['IS_WINDOW_GLASS'], residentialGlass: ['IS_WINDOW_GLASS', 'IS_RESIDENTIAL_GLASS'], civicGlass: ['IS_CIVIC_GLASS', 'IS_WINDOW_GLASS'], libraryGlass: ['IS_FLOOR_GLASS', 'IS_WINDOW_GLASS'], administrationGlass: ['IS_FLOOR_GLASS', 'IS_WINDOW_GLASS'], conferenceGlass: ['IS_FLOOR_GLASS', 'IS_WINDOW_GLASS'], teachingGlass: ['IS_FLOOR_GLASS', 'IS_WINDOW_GLASS'], foliage: ['IS_VEG', 'IS_FOLIAGE'], bark: ['IS_BARK'], veg: ['IS_VEG'], grass: ['IS_VEG', 'IS_GRASS'], water: ['IS_WATER'] };

/** 给一个材质挂上效果补丁。kind：base 普通 / bark 树皮 / veg 树冠 / grass 草地 / water 水面 / glass 建筑玻璃 */
export function patchMaterial(material, kind = 'base') {
  if (material.userData.fxPatched) return;
  material.userData.fxPatched = true;
  if (/^方块 · (侧土|泥土)$/.test(material.name)) material.defines = {...material.defines, IS_BLOCK_SOIL:''};
  if (isReflector(material.name)) material.defines = {...material.defines, IS_RAIN_GLASS:''};
  const isVeg = kind === 'veg' || kind === 'grass' || kind === 'foliage' || kind === 'lawn' || kind === 'meadow' || kind === 'treeImpostor' || kind === 'hedge' || kind === 'verge';
  material.defines = { ...(material.defines || {}) };
  for (const d of DEFINES[kind] || []) material.defines[d] = '';
  if (isVeg && material.isMeshStandardMaterial) {
    // 全部草地与植被强制哑光，杜绝任何塑料高光或太阳/环境反射
    material.roughness = 1.0;
    material.metalness = 0.0;
    material.envMapIntensity = 0.0;
  }

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fx, isVeg ? vegFx : {});
    const floorGlass = Object.hasOwn(FACADE_FLOORS, kind);
    const floorVarying = floorGlass ? '\nvarying vec3 vFloorPosition;' : '';
    const civicLights=civicFloorLights[kind];
    if(civicLights) shader.uniforms.uCivicFloorLight=civicLights;
    const civicUniform=civicLights?'\nuniform float uCivicFloorLight[5];':'';
    const floorVertex = floorGlass ? 'vFloorPosition = position;' : '';
    const floorShader = floorGlass ? facadeFloorShader(kind) : '';
    const windowVertexDecl = material.defines.IS_WINDOW_GLASS !== undefined
      ? '\nattribute vec4 aWindowChart; attribute float aWindowSeed; attribute vec3 aWindowTangent; varying vec4 vWindowChart; varying float vWindowSeed; varying vec3 vWindowTangent;' : '';
    const windowVertex = windowVertexDecl ? `
      vWindowChart = aWindowChart; vWindowSeed = aWindowSeed;
      #ifdef USE_INSTANCING
        vWindowTangent = mat3(modelMatrix * instanceMatrix) * aWindowTangent;
      #else
        vWindowTangent = mat3(modelMatrix) * aWindowTangent;
      #endif
    ` : '';
    const treeVarying = kind === 'treeImpostor' ? '\nvarying float vTreeFace;\nvarying vec3 vTreeView;' : '';
    const treeVertex = kind === 'treeImpostor' ? `
      vTreeFace = aTreeFace;
      // 摄像机方向用各树的局部东西/南北方向，选择侧面或顶面。
      mat4 treeMatrix = modelMatrix * instanceMatrix;
      vec3 eye = cameraPosition - treeMatrix[3].xyz;
      vTreeView = vec3(dot(eye, normalize(treeMatrix[0].xyz)), eye.y, dot(eye, normalize(treeMatrix[2].xyz)));
    ` : '';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosFx;' + floorVarying + windowVertexDecl + treeVarying + (treeVertex ? '\nattribute float aTreeFace;' : ''))
      .replace('#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vWorldPosFx = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vWorldPosFx = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif
        ${floorVertex}
        ${windowVertex}
        ${treeVertex}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosFx;' + floorVarying + civicUniform + treeVarying + '\n' + COMMON_GLSL + rainDecl + WINDOW_GLASS_GLSL)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>
        #ifdef USE_SHADOWMAP
          uniform vec4 uShadowFade;
          #if defined( SHADOWMAP_TYPE_PCF )
          float getSoftCircularShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
          #else
          float getSoftCircularShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
          #endif
            float s = getShadow( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord );
            float d = length( vWorldPosFx.xz - uShadowFade.xy );
            float fade = smoothstep( uShadowFade.z, uShadowFade.w, d );
            return mix( s, 1.0, fade );
          }
          #define getShadow getSoftCircularShadow
        #endif`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        #ifdef IS_TREE_IMPOSTOR
          vec3 facing = abs(normalize(vTreeView));
          bool top = facing.y >= .70;
          if (vTreeFace > 1.5) {
            if (!top) discard;
          } else {
            if (top || ((vTreeFace < .5) != (facing.z >= facing.x))) discard;
          }
        #endif`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        #if defined(IS_FOLIAGE) && defined(DOUBLE_SIDED)
          // 叶片两侧共享树冠法线，避免转动相机时叶冠突然变暗。
          normal *= faceDirection;
          #ifdef IS_TREE_IMPOSTOR
            normal = normalize(mix(normal, mat3(viewMatrix) * vec3(0.,1.,0.), .29));
          #endif
        #endif`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + APPLY_GLSL)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if defined(IS_WATER)
          reflectedLight.directSpecular *= uSunVisible;
        #elif defined(IS_GRASS) || defined(IS_LAWN)
          reflectedLight.directSpecular = vec3(0.0);
          reflectedLight.indirectSpecular = vec3(0.0);
        #endif`)
      .replace('#include <opaque_fragment>', NIGHT_SURFACE_GLSL + APPLY_WINDOW_GLASS_GLSL + floorShader + surfaceLook + rainFinish + '\n#include <opaque_fragment>');
  };
  // 让 three 区分打过补丁的程序缓存（每种 kind 一份）
  material.customProgramCacheKey = () => 'fx-' + kind;
  material.needsUpdate = true;
}

// 流畅档的材质降级：手机上最贵的是每像素的 IBL/环境反射采样和凹凸贴图求导，
// 这两项在 1080p 下实测能吃掉一半以上的帧时间（iPhone 1080p：37ms → 17ms）。
// 颜色、贴图、雾、季节染色都保留，只关掉「看不出差别但很贵」的那几层。
const LOW_COST_SAVED = 'lowCostSaved';
export function setLowCostMaterials(root, on) {
  const seen = new Set();
  root.traverse(object => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const m of materials) {
      if (!m || seen.has(m) || !m.isMeshStandardMaterial) continue;
      seen.add(m);
      if (!m.userData[LOW_COST_SAVED]) {
        m.userData[LOW_COST_SAVED] = {
          bumpMap: m.bumpMap, normalMap: m.normalMap, aoMap: m.aoMap,
          envMapIntensity: m.envMapIntensity, roughness: m.roughness, metalness: m.metalness,
        };
      }
      const saved = m.userData[LOW_COST_SAVED];
      if (on) {
        m.bumpMap = null; m.normalMap = null; m.aoMap = null;
        m.envMapIntensity = 0; m.metalness = 0;
        m.roughness = Math.max(m.roughness ?? 1, 0.9);
      } else {
        m.bumpMap = saved.bumpMap; m.normalMap = saved.normalMap; m.aoMap = saved.aoMap;
        m.envMapIntensity = saved.envMapIntensity; m.metalness = saved.metalness;
        m.roughness = saved.roughness;
      }
      m.needsUpdate = true;
    }
  });
}
