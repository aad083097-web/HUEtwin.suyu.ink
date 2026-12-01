// 材质效果：给模型所有标准材质注入同一组 uniform，用来做积雪覆盖、地面湿润、植被季节染色、饱和度调节。
// 所有材质共享同一个 uniform 对象，天气/季节模块只改这里的数值，就能平滑地影响整个场景，不需要逐个改材质。
import * as THREE from 'three';

export const fx = {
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
  uBuildingSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uNight: { value: 0 },         // 夜晚程度 0~1：窗户亮灯
  uIce: { value: 0 },           // 湖面结冰 0~1
  uGround: { value: 0 },        // 校园地面的世界高度（污渍、墙脚渍从这里往上算）
  uDetail: { value: 1 },        // 材质写实化（底色压回真实范围、表面颗粒、墙脚污渍）0~1
  // 雾的朝日染色（fog.js 替换的 three 内置 fog chunk 用）：所有带雾材质自动生效，不需要逐个挂
  uFogSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uFogSunColor: { value: new THREE.Color(1, 1, 1) },
  uFogSunK: { value: 0 },
};

// 植被专用：季节颜色
export const vegFx = {
  uVegColor: { value: new THREE.Color(0.4, 0.7, 0.3) },
  uVegMix: { value: 0 },        // 树冠：0 = 保持模型原色（夏季），1 = 完全替换成季节色
  uGrassColor: { value: new THREE.Color(0.4, 0.7, 0.3) },
  uGrassMix: { value: 0 },      // 草地 / 航拍地表：单独控制，避免整片地面颜色过重
};

const COMMON_GLSL = /* glsl */ `
uniform float uSnow, uWinterCover, uGrassCure, uBloom;
uniform float uWet;
uniform float uDesat;
uniform float uEmissive;
uniform vec3 uTint, uLightTint, uBuildingSunDir;
uniform float uDay, uNight, uIce, uGround, uDetail;
#ifdef IS_VEG
uniform vec3 uVegColor, uGrassColor;
uniform float uVegMix, uGrassMix;
#endif
// 便宜的 hash 噪声，用于积雪边缘的斑驳感
float fxHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
#ifdef IS_LIBRARY_GLASS
// The library model is authored in campus coordinates with +Z facing the south plaza.
float libraryBand(float height, float bottom, float top) {
  float edge = clamp(fwidth(height), .08, .32);
  return smoothstep(bottom - edge, bottom + edge, height)
       * (1.0 - smoothstep(top - edge, top + edge, height));
}

vec3 libraryWindows(vec3 p, vec3 face) {
  if (abs(face.y) > .5) return vec3(0.0);
  float wing = 1.0 - step(-2.1, p.x) * step(p.x, 25.0);
  vec3 tone = vec3(.53, .73, .96);
  float light = 0.0;

  if (abs(face.z) > abs(face.x)) {
    if (p.z > 243.0) {
      // South: three reading-room strips and a warmer, stacked central entrance.
      float readingRooms = libraryBand(p.y, 13.2, 17.0)
                         + libraryBand(p.y, 19.7, 23.7)
                         + libraryBand(p.y, 26.1, 30.2);
      float lowRooms = max(libraryBand(p.x, -58.0, -39.0), libraryBand(p.x, 53.0, 77.0));
      float lowWindows = libraryBand(p.y, 3.0, 11.4) * mix(.26, .78, lowRooms);
      float topSlits = libraryBand(p.y, 33.8, 36.2) * .38;
      float floorPosition = fract((p.y - 7.0) / 5.45);
      float floorLights = smoothstep(.16, .27, floorPosition) * (1.0 - smoothstep(.66, .81, floorPosition));
      float atrium = libraryBand(p.y, 7.0, 39.8) * mix(.36, 1.14, floorLights);
      light = mix(atrium, readingRooms + lowWindows + topSlits, wing);
      tone = mix(mix(vec3(.60, .70, .83), vec3(.90, .86, .74), floorLights), tone, wing);
    } else if (p.z < 140.0) {
      // North: separate reading rooms beside the atrium, with tall slits at both ends.
      float outer = max(1.0 - step(-43.0, p.x), step(66.0, p.x));
      float sideReadingRoom = max(libraryBand(p.x, -43.0, -25.0), libraryBand(p.x, 47.0, 66.0));
      float wingRooms = sideReadingRoom * (libraryBand(p.y, 14.4, 17.8) + libraryBand(p.y, 20.5, 24.1));
      float upperSlits = outer * (libraryBand(p.y, 10.9, 14.5)
                       + libraryBand(p.y, 16.5, 20.2) + libraryBand(p.y, 22.1, 26.3)) * .86;
      float lobby = (1.0 - wing) * (libraryBand(p.y, 1.8, 6.5) + libraryBand(p.y, 8.0, 12.1)
                  + libraryBand(p.y, 15.0, 17.1) + libraryBand(p.y, 20.3, 23.8)
                  + libraryBand(p.y, 26.1, 28.0) * .72);
      float lowerWings = wing * (1.0 - libraryBand(p.x, -34.0, 51.0)) * libraryBand(p.y, 4.8, 9.2);
      light = wingRooms + upperSlits + lobby + lowerWings;
    } else if (p.z < 142.5) {
      light = (1.0 - wing) * (libraryBand(p.y, .65, 3.45) + libraryBand(p.y, 4.05, 7.45));
    }
  } else if (p.x < -69.0 || p.x > 92.0) {
    // East and west: the first two levels stay dark; only upper reading floors emit.
    light = .65 * (libraryBand(p.y, 13.2, 17.0) + libraryBand(p.y, 19.7, 23.7)
         + libraryBand(p.y, 26.1, 30.2) + libraryBand(p.y, 34.0, 39.5));
  }

  float along = abs(face.z) > abs(face.x) ? p.x : p.z;
  vec2 pane = vec2(along / 1.95, p.y / 1.35);
  float detail = 1.0 - smoothstep(.29, .9, max(fwidth(pane.x), fwidth(pane.y)));
  float paneLevel = mix(.39, 1.12, fxHash(floor(pane) + sign(face.x + face.z) * 8.3));
  return tone * light * mix(.76, paneLevel, detail);
}
#endif
float fxNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(fxHash(i), fxHash(i + vec2(1, 0)), u.x), mix(fxHash(i + vec2(0, 1)), fxHash(i + vec2(1, 1)), u.x), u.y);
}
vec3 fxGrassTint(vec3 live) {
  float luminance = dot(live, vec3(.21,.72,.07));
  vec3 straw = vec3(.41,.337,.128) * clamp(.56 + luminance * 2.0,.57,1.25);
  return mix(live, straw, uGrassCure);
}
float fxTurfPattern(vec2 ground) {
  float clumps = fxNoise(ground * .34);
  float mottling = fxNoise(ground * .092);
  float fade = 1.0 - smoothstep(.22, .88, length(fwidth(ground * .34)));
  return mix(.89, 1.11, mottling) * (1.0 + (clumps - .5) * .39 * fade);
}
`;

const APPLY_GLSL = /* glsl */ `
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

#if defined(IS_LAWN) && !defined(PN_GROUND)
  // 草坪底面本身保留细密的草纹，离开草叶实例绘制半径仍有连续草面。
  diffuseColor.rgb *= fxTurfPattern(vWorldPosFx.xz);
  float lawnDistance = distance(vWorldPosFx, cameraPosition);
  if (uDetail > 0.0 && lawnDistance < 135.0) {
    float lawnGrain = fxNoise(vWorldPosFx.xz * 6.8);
    diffuseColor.rgb *= mix(1.0, mix(0.73, 1.30, lawnGrain), 1.0 - smoothstep(25.0, 135.0, lawnDistance));
  }
#endif
#if (defined(IS_GRASS) || defined(IS_LAWN)) && !defined(PN_GROUND)
  #ifdef IS_LAWN
    float dryArea = 1.0;
  #else
    float dryArea = smoothstep(.007,.050,diffuseColor.g - max(diffuseColor.r,diffuseColor.b));
  #endif
  diffuseColor.rgb = mix(diffuseColor.rgb, fxGrassTint(diffuseColor.rgb), dryArea);
#endif

#ifdef IS_PLAZA
  // Preserve the larger stone pattern after fine joints fall below a pixel.
  vec2 pavingXZ = vWorldPosFx.xz;
  vec2 slab = pavingXZ / vec2(1.40, 1.02);
  vec2 footprint = fwidth(slab);
  vec2 seam = abs(fract(slab + .5) - .5);
  vec2 edge = smoothstep(vec2(.026) - footprint*.54, vec2(.026) + footprint*.54, seam);
  float detail = 1.0 - smoothstep(.19,.85,length(footprint));
  float slabs = mix(.82,1.13,fxHash(floor(slab))) * (.74 + .26 * edge.x * edge.y);
  vec2 courses = pavingXZ / vec2(5.60, 4.08);
  vec2 coursePixel = clamp(fwidth(courses),vec2(.001),vec2(.4));
  vec2 courseEdge = smoothstep(vec2(.050)-coursePixel*.65,vec2(.050)+coursePixel*.65,
    abs(fract(courses+.5)-.5));
  float courseBlend = 1.0 - smoothstep(.12,.68,length(coursePixel));
  float largeSlabs = mix(.75,1.22,fxHash(floor(courses))) * (.85 + .15*courseEdge.x*courseEdge.y);
  float bands = mix(.80,1.18,fxNoise(pavingXZ * .16)) * mix(1.0,largeSlabs,courseBlend*.81);
  float aggregate = 1.0 + (fxNoise(pavingXZ * 19.0) - .5) * .24 * (1.0 - smoothstep(.023,.17,length(fwidth(pavingXZ))));
  diffuseColor.rgb *= mix(1.0, bands * mix(1.0, slabs, detail) * aggregate, smoothstep(.22,.74,upness));
#endif

#if defined(IS_ASPHALT) || defined(IS_PAVING)
  vec2 roadXZ = vWorldPosFx.xz;
  float pavement = mix(.89, 1.12, fxNoise(roadXZ * .24));
  float aggregateFade = 1.0 - smoothstep(.04, .32, length(fwidth(roadXZ)));
  pavement *= 1.0 + (fxNoise(roadXZ * 17.0) - .5) * .30 * aggregateFade;
  #ifdef IS_PAVING
    vec2 tile = roadXZ / vec2(.84, .65);
    tile.x += mod(floor(tile.y), 2.0) * .5;
    vec2 edge = abs(fract(tile + .5) - .5);
    vec2 pixel = clamp(fwidth(tile), vec2(.002), vec2(.4));
    vec2 interior = smoothstep(vec2(.022) - pixel, vec2(.022) + pixel, edge);
    float tileFade = 1.0 - smoothstep(.14, .6, length(pixel));
    pavement *= mix(1.0, mix(.88, 1.12, fxHash(floor(tile))) * (.76 + .24 * interior.x * interior.y), tileFade);
  #endif
  diffuseColor.rgb *= mix(1.0, pavement, smoothstep(.25, .8, upness));
#endif
  diffuseColor.rgb *= uTint;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum), uDesat);

#ifndef IS_VEG
  {
    // ---- 写实化 ----
    // 1) 模型里的铺装、墙面偏“白”（亮度 0.75 以上），真实混凝土、砖石的反照率多在 0.2~0.5：软膝盖把过亮的底色压回去
    float lumA = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb *= 1.0 - 0.46 * smoothstep(0.18, 0.78, lumA);
    // 细颗粒只在近处有可见收益，远处保留材质底色和贴图。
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
  }
#endif

#ifdef IS_WATER
  // 水面：不积雪、不变湿；冬天按 uIce 结冰（发白、带裂纹明暗、变粗糙）
  float crack = fxNoise(vWorldPosFx.xz * 0.35) * 0.6 + fxNoise(vWorldPosFx.xz * 1.7) * 0.4;
  vec3 iceCol = mix(vec3(0.62, 0.74, 0.82), vec3(0.86, 0.92, 0.96), smoothstep(0.3, 0.75, crack));
  diffuseColor.rgb = mix(diffuseColor.rgb, iceCol, uIce * 0.92);
  roughnessFactor = mix(roughnessFactor * 0.35, 0.3, uIce);
  float snow = uWinterCover * uIce;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.97), snow);
  roughnessFactor = mix(roughnessFactor, 0.85, snow);
#else
  // 湿润：朝上的面更暗、更光滑，在环境贴图下产生反光
  float wet = uWet * smoothstep(0.3, 0.9, upness);
  diffuseColor.rgb *= 1.0 - 0.45 * wet;
  roughnessFactor = mix(roughnessFactor, 0.12, wet);

  #ifdef IS_BARK
    if (uDetail > 0.0 && distance(vWorldPosFx, cameraPosition) < 60.0) {
      vec2 ridgesPos = vec2(vWorldPosFx.x + vWorldPosFx.z * 0.7, vWorldPosFx.y);
      diffuseColor.rgb *= mix(0.65, 1.24, fxNoise(ridgesPos * vec2(34.0, 2.2)));
    }
  #endif
  // 积雪：平滑噪声做阈值，uSnow 越大覆盖越多；阈值整体下移 0.12，保证 uSnow = 0 时一点雪都不剩
  float snow = 0.0;
  if (uSnow > 0.001 || uWinterCover > 0.001) {
  float n = fxNoise(vWorldPosFx.xz * 0.06) * 0.65 + fxNoise(vWorldPosFx.xz * 0.25) * 0.35;
  n = clamp((n - 0.5) * 1.6 + 0.5, 0.02, 0.98);
  n = mix(n, 0.45, smoothstep(400.0, 2500.0, distance(vWorldPosFx, cameraPosition)));   // 远处斑点会闪成雪花噪点，渐变成均匀覆盖
  snow = smoothstep(0.45, 0.85, upness) * smoothstep(n - 0.12, n + 0.12, uSnow * 1.24 - 0.12);
  #ifdef IS_BARK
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
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.97), snow);
  roughnessFactor = mix(roughnessFactor, 0.85, snow);
#endif
  totalEmissiveRadiance *= uEmissive * uLightTint * (1.0 - snow);

#ifdef IS_FOLIAGE
  // 叶片透射和树冠内部的天空散射，沿用同一季节色。
  float leafSky = 0.5 + 0.5 * dot(normal, upV);
  totalEmissiveRadiance += diffuseColor.rgb * mix(.028, .27 + .13 * leafSky, uDay) * (1.0 - snow);
#elif !defined(IS_VEG) && !defined(IS_WATER) && !defined(IS_BARK)
  if (uDay > .01) {
    vec3 wallNormal = inverseTransformDirection(normal, viewMatrix);
    float upright = 1.0 - smoothstep(.22, .78, abs(wallNormal.y));
    float facing = smoothstep(-.18, .55, dot(wallNormal, uBuildingSunDir));
    totalEmissiveRadiance += diffuseColor.rgb * uDay * upright * mix(.30, .049, facing) * (1.0 - snow);
  }
#endif

#ifdef IS_LIBRARY_GLASS
  vec3 libraryFace = inverseTransformDirection(normal, viewMatrix);
  totalEmissiveRadiance += libraryWindows(vLibraryPosition, libraryFace) * uNight;
  float libraryDistance = smoothstep(65.0, 320.0, distance(vWorldPosFx, cameraPosition));
  totalEmissiveRadiance += vec3(.07,.12,.16) * uDay * libraryDistance * step(abs(libraryFace.y), .5);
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

#ifdef IS_FACADE
  // 夜晚亮灯的窗户：在竖直墙面上按楼层高（约 3.5 米）和开间切格子，随机一部分亮暖光
  if (uNight > 0.01) {
    vec3 wn = inverseTransformDirection(normal, viewMatrix);
    if (abs(wn.y) < 0.3) {
      vec2 t = normalize(vec2(-wn.z, wn.x));
      vec2 uv = vec2(dot(vWorldPosFx.xz, t) / 1.9, (vWorldPosFx.y - 1.85) / 2.0);
      vec2 cell = floor(uv), f = fract(uv);
      vec2 aa = fwidth(uv) + 1e-4;
      float win = smoothstep(0.22 - aa.x, 0.22 + aa.x, f.x) * (1.0 - smoothstep(0.78 - aa.x, 0.78 + aa.x, f.x))
                * smoothstep(0.32 - aa.y, 0.32 + aa.y, f.y) * (1.0 - smoothstep(0.8 - aa.y, 0.8 + aa.y, f.y));
      float face = floor(dot(vWorldPosFx.xz, vec2(-t.y, t.x)) / 2.0);   // 不同朝向/位置的墙面各自随机
      float on = step(0.6, fxHash(cell + face * 17.13));
      vec3 lamp = mix(vec3(0.90, 0.92, 1.0), vec3(0.72, 0.84, 1.0), step(0.8, fxHash(cell.yx + face + 3.1)));
      totalEmissiveRadiance += lamp * (win * on * uNight * 1.8 * step(0.0, uv.y));
    }
  }
#endif
}
`;

// Rebalance the fully lit surfaces before tone mapping, including lake reflections.
const NIGHT_SURFACE_GLSL = /* glsl */ `
#if defined(IS_WATER)
  outgoingLight *= mix(1.0, .57, smoothstep(.24, 1.0, uNight));
#elif defined(IS_NIGHT_GROUND) || defined(IS_GRASS) || defined(PN_GROUND)
  float facingSky = inverseTransformDirection(normal, viewMatrix).y;
  outgoingLight *= 1.0 - .27 * smoothstep(.24, 1.0, uNight) * smoothstep(.21, .80, facingSky);
#endif
`;

const DEFINES = {
  plaza: ['IS_PLAZA'], asphalt: ['IS_ASPHALT'], paving: ['IS_PAVING'], treeImpostor: ['IS_VEG', 'IS_FOLIAGE', 'IS_TREE_IMPOSTOR'], meadow: ['IS_VEG', 'IS_GRASS', 'IS_LAWN'], lawn: ['IS_VEG', 'IS_GRASS', 'IS_LAWN'], civicGlass: ['IS_CIVIC_GLASS'], libraryGlass: ['IS_LIBRARY_GLASS'], foliage: ['IS_VEG', 'IS_FOLIAGE'], bark: ['IS_BARK'], veg: ['IS_VEG'], grass: ['IS_VEG', 'IS_GRASS'], water: ['IS_WATER'], facade: ['IS_FACADE'] };

/** 给一个材质挂上效果补丁。kind：base 普通 / bark 树皮 / veg 树冠 / grass 草地 / water 水面 / facade 有窗户的外墙 */
export function patchMaterial(material, kind = 'base') {
  if (material.userData.fxPatched) return;
  material.userData.fxPatched = true;
  const isVeg = kind === 'veg' || kind === 'grass' || kind === 'foliage' || kind === 'lawn' || kind === 'meadow' || kind === 'treeImpostor';
  material.defines = { ...(material.defines || {}) };
  for (const d of DEFINES[kind] || []) material.defines[d] = '';

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fx, isVeg ? vegFx : {});
    const libraryVarying = kind === 'libraryGlass' ? '\nvarying vec3 vLibraryPosition;' : '';
    const libraryVertex = kind === 'libraryGlass' ? 'vLibraryPosition = position;' : '';
    const treeVarying = kind === 'treeImpostor' ? '\nvarying float vTreeFace;\nvarying vec3 vTreeView;' : '';
    const treeVertex = kind === 'treeImpostor' ? `
      vTreeFace = aTreeFace;
      // 摄像机方向用各树的局部东西/南北方向，选择侧面或顶面。
      mat4 treeMatrix = modelMatrix * instanceMatrix;
      vec3 eye = cameraPosition - treeMatrix[3].xyz;
      vTreeView = vec3(dot(eye, normalize(treeMatrix[0].xyz)), eye.y, dot(eye, normalize(treeMatrix[2].xyz)));
    ` : '';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosFx;' + libraryVarying + treeVarying + (treeVertex ? '\nattribute float aTreeFace;' : ''))
      .replace('#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vWorldPosFx = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vWorldPosFx = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif
        ${libraryVertex}
        ${treeVertex}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosFx;' + libraryVarying + treeVarying + '\n' + COMMON_GLSL)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        #ifdef IS_TREE_IMPOSTOR
          vec3 facing = abs(normalize(vTreeView));
          float top = smoothstep(0.55, 0.83, facing.y);
          float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          if (vTreeFace > 1.5) {
            if (noise >= top) discard;
          } else {
            if (noise < top || ((vTreeFace < .5) != (facing.z >= facing.x))) discard;
          }
        #endif`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        #if defined(IS_FOLIAGE) && defined(DOUBLE_SIDED)
          // 叶片两侧共享树冠法线，避免转动相机时叶冠突然变暗。
          normal *= faceDirection;
        #endif`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + APPLY_GLSL)
      .replace('#include <opaque_fragment>', NIGHT_SURFACE_GLSL + '\n#include <opaque_fragment>');
  };
  // 让 three 区分打过补丁的程序缓存（每种 kind 一份）
  material.customProgramCacheKey = () => 'fx-' + kind;
  material.needsUpdate = true;
}
