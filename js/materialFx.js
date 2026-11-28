// 材质效果：给模型所有标准材质注入同一组 uniform，用来做积雪覆盖、地面湿润、植被季节染色、饱和度调节。
// 所有材质共享同一个 uniform 对象，天气/季节模块只改这里的数值，就能平滑地影响整个场景，不需要逐个改材质。
import * as THREE from 'three';

export const fx = {
  uSnow: { value: 0 },          // 积雪覆盖程度 0~1（只盖朝上的面）
  uWet: { value: 0 },           // 湿润程度 0~1（压暗 + 变光滑 = 反光）
  uDesat: { value: 0 },         // 去饱和 0~1（雾天）
  uEmissive: { value: 1 },      // 自发光材质（橙砖墙）亮度系数，阴雨天压暗
  uTint: { value: new THREE.Color(1, 1, 1) }, // 季节整体色调（色温）
  uLightTint: { value: new THREE.Color(1, 1, 1) }, // 自发光的昼夜色调（橙砖墙在夜里变暗变冷）
  uNight: { value: 0 },         // 夜晚程度 0~1：窗户亮灯
  uIce: { value: 0 },           // 湖面结冰 0~1
};

// 植被专用：季节颜色
export const vegFx = {
  uVegColor: { value: new THREE.Color(0.4, 0.7, 0.3) },
  uVegMix: { value: 0 },        // 树冠：0 = 保持模型原色（夏季），1 = 完全替换成季节色
  uGrassColor: { value: new THREE.Color(0.4, 0.7, 0.3) },
  uGrassMix: { value: 0 },      // 草地 / 航拍地表：单独控制，避免整片地面颜色过重
};

const COMMON_GLSL = /* glsl */ `
uniform float uSnow;
uniform float uWet;
uniform float uDesat;
uniform float uEmissive;
uniform vec3 uTint, uLightTint;
uniform float uNight, uIce;
#ifdef IS_VEG
uniform vec3 uVegColor, uGrassColor;
uniform float uVegMix, uGrassMix;
#endif
// 便宜的 hash 噪声，用于积雪边缘的斑驳感
float fxHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fxNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(fxHash(i), fxHash(i + vec2(1, 0)), u.x), mix(fxHash(i + vec2(0, 1)), fxHash(i + vec2(1, 1)), u.x), u.y);
}
`;

const APPLY_GLSL = /* glsl */ `
{
  // 视空间里的“世界向上”方向，用来判断表面朝向
  vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float upness = clamp(dot(normal, upV), 0.0, 1.0);
  float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));

#ifdef IS_VEG
  // 植被：只处理“偏绿”的像素（航拍地表里的道路、屋顶不受影响），保留明暗层次，把色相换成季节色
  float green = smoothstep(0.01, 0.08, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
  #ifdef IS_GRASS
    diffuseColor.rgb = mix(diffuseColor.rgb, uGrassColor * (lum * 2.2 + 0.06), uGrassMix * green);
  #else
    diffuseColor.rgb = mix(diffuseColor.rgb, uVegColor * (lum * 2.4 + 0.08), uVegMix * green);
  #endif
#endif

  diffuseColor.rgb *= uTint;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum), uDesat);

#ifdef IS_WATER
  // 水面：不积雪、不变湿；冬天按 uIce 结冰（发白、带裂纹明暗、变粗糙）
  float crack = fxNoise(vWorldPosFx.xz * 0.35) * 0.6 + fxNoise(vWorldPosFx.xz * 1.7) * 0.4;
  vec3 iceCol = mix(vec3(0.62, 0.74, 0.82), vec3(0.86, 0.92, 0.96), smoothstep(0.3, 0.75, crack));
  diffuseColor.rgb = mix(diffuseColor.rgb, iceCol, uIce * 0.92);
  roughnessFactor = mix(roughnessFactor * 0.35, 0.3, uIce);
  float snow = 0.0;
#else
  // 湿润：朝上的面更暗、更光滑，在环境贴图下产生反光
  float wet = uWet * smoothstep(0.3, 0.9, upness);
  diffuseColor.rgb *= 1.0 - 0.45 * wet;
  roughnessFactor = mix(roughnessFactor, 0.12, wet);

  // 积雪：平滑噪声做阈值，uSnow 越大覆盖越多；阈值整体下移 0.12，保证 uSnow = 0 时一点雪都不剩
  float n = fxNoise(vWorldPosFx.xz * 0.06) * 0.65 + fxNoise(vWorldPosFx.xz * 0.25) * 0.35;
  n = clamp((n - 0.5) * 1.6 + 0.5, 0.02, 0.98);
  n = mix(n, 0.45, smoothstep(400.0, 2500.0, distance(vWorldPosFx, cameraPosition)));   // 远处斑点会闪成雪花噪点，渐变成均匀覆盖
  float snow = smoothstep(0.45, 0.85, upness) * smoothstep(n - 0.12, n + 0.12, uSnow * 1.24 - 0.12);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.97), snow);
  roughnessFactor = mix(roughnessFactor, 0.85, snow);
#endif
  totalEmissiveRadiance *= uEmissive * uLightTint * (1.0 - snow);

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
      vec3 lamp = mix(vec3(1.0, 0.7, 0.4), vec3(0.85, 0.92, 1.0), step(0.8, fxHash(cell.yx + face + 3.1)));
      totalEmissiveRadiance += lamp * (win * on * uNight * 1.8 * step(0.0, uv.y));
    }
  }
#endif
}
`;

const DEFINES = { veg: ['IS_VEG'], grass: ['IS_VEG', 'IS_GRASS'], water: ['IS_WATER'], facade: ['IS_FACADE'] };

/** 给一个材质挂上效果补丁。kind：base 普通 / veg 树冠 / grass 草地 / water 水面 / facade 有窗户的外墙 */
export function patchMaterial(material, kind = 'base') {
  if (material.userData.fxPatched) return;
  material.userData.fxPatched = true;
  const isVeg = kind === 'veg' || kind === 'grass';
  material.defines = { ...(material.defines || {}) };
  for (const d of DEFINES[kind] || []) material.defines[d] = '';

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fx, isVeg ? vegFx : {});
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosFx;')
      .replace('#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vWorldPosFx = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vWorldPosFx = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosFx;\n' + COMMON_GLSL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + APPLY_GLSL);
  };
  // 让 three 区分打过补丁的程序缓存（每种 kind 一份）
  material.customProgramCacheKey = () => 'fx-' + kind;
  material.needsUpdate = true;
}
