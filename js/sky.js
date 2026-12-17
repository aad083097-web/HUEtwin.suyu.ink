// 天空穹顶：自己写的着色器，替换 three 自带的 Sky.js（Preetham 模型）。
// 目标是“好看且可控”：天空颜色由 skyPalette.js 按太阳高度给出（天顶 / 半空 / 天边 / 太阳光晕），
// 云分两层——低层积云（有自阴影和边缘亮边）、高层条状云（日落后仍被照亮 = 火烧云）；阴天时低层云铺满成层云。
// 另外有闪电、星空和月亮。输出前和场景一起过色调映射，所以雾色 = 天边色时，远山能和天空无缝接上。
import * as THREE from 'three';
import { artMode } from './campus-art.js';
import { skyLook } from './campus-look.glsl.js';

const VERT = /* glsl */ `
varying vec3 vWorldPosition;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPosition = wp.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w;     // 永远在最远处
}`;

const FRAG = /* glsl */ `
varying vec3 vWorldPosition;
uniform float uCampusArt, uWinterSky, uSnowfall;
uniform vec3 uSunDir, uMoonDir, uSunColor;
uniform vec3 uZenith, uMid, uHorizon, uGlow, uFogColor;
uniform vec3 uCloudLit, uCloudLitHigh, uCloudShade;
uniform float uGlowK, uCover, uHigh, uDensity, uTowers, uOvercast, uNight, uGain, uFlash, uFog, uBurn;
uniform float uDenseFog;
uniform float showSunDisc, time, uDetail;
uniform sampler2D uNoise;
uniform sampler2D uSkyPano;
uniform float uSkyPanoMix;

// ---------- 噪声 ----------
float vnoise(vec2 p) {
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return texture2D(uNoise, (floor(p) + f + .5) / 128.0).r;
}
// px：当前像素在云平面上的跨度。某一层频率高到一个像素盖住好几个格子时，这一层退回平均值，远处的云就不会闪成噪点
float fbmL(vec2 p, float px, int oct, float ridged) {
  float v = 0.0, a = 0.5, sum = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= oct || i >= int(clamp(3.0 + uDetail * 1.5, 2.0, 6.0))) break;
    float fade = 1.0 - smoothstep(0.3, 0.85, px);
    float n = vnoise(p);
    n = mix(n, 1.0 - abs(2.0 * n - 1.0), ridged);
    v += a * mix(0.5, n, fade);
    sum += a;
    p = p * 2.03 + vec2(17.1, -9.4);
    px *= 2.03; a *= 0.5;
  }
  return v / sum;
}

float cloudNoise(vec3 p) {
  float level = floor(p.y);
  float t = fract(p.y);
  return mix(vnoise(p.xz + level * vec2(19.1, 38.7)),
    vnoise(p.xz + (level + 1.0) * vec2(19.1, 38.7)), t*t*(3.0-2.0*t));
}

float cloudLobe(vec3 p, vec3 center, vec3 size) {
  vec3 local = (p - center) / size;
  return 1.0 - dot(local,local);
}

float towerDensity(vec3 p, float kind) {
  float base = cloudLobe(p,vec3(-.02,.19,.05),vec3(.28,.101,.76));
  float left = cloudLobe(p,vec3(-.17,.24,.03),vec3(.142,.133,.67));
  float middle = cloudLobe(p,vec3(-.049,.30,-.08),vec3(.156,.186,.76));
  float crown = cloudLobe(p,vec3(.033+kind*.044,.327+kind*.083,.16),vec3(.116,.139+kind*.034,.68));
  float right = cloudLobe(p,vec3(.155+kind*.023,.225+kind*.052,.06),vec3(.139,.115+kind*.031,.72));
  float outer = cloudLobe(p,vec3(.224,.182,-.05),vec3(.095,.072,.48));
  float shape = max(max(base,left),max(max(middle,crown),max(right,outer)));
  if (shape < -.26) return 0.0;
  float billows = cloudNoise(p * vec3(15.0,18.0,2.6) + vec3(kind*29.0,7.0,14.0));
  float detail = cloudNoise(p * vec3(39.0,45.0,6.4) + vec3(16.0,3.0,26.0));
  float edge = shape + (billows - .5)*.36 + (detail - .5)*.14;
  return smoothstep(-.05,.25,edge);
}

vec4 towerClouds(vec3 dir, vec2 wind, float sunward, float fade) {
  // Sculpt separate stacks of lobes around the horizon, sampling into each cloud front to back.
  float azimuth = atan(dir.z,dir.x) + wind.x*.13;
  float sectors = azimuth * (9.0/6.2831853);
  float sector = floor(sectors + .5);
  float kind = fract(sin(mod(sector,9.0)*39.13 + 7.32)*1273.88);
  float x = (sectors-sector)*.6981317;
  float stretch = fract(sin(mod(sector,9.0)*71.77+21.4)*831.54);
  float height = atan(dir.y,length(dir.xz));
  height = (height + (stretch-.5)*.15 - wind.y*.025) * mix(1.08,1.59,stretch);
  float flip = kind < .5 ? -1.0 : 1.0;
  x *= mix(1.00,1.63,kind) * flip;
  if (abs(x) > .344 || height < .066 || height > .64) return vec4(0.0);

  int steps = uDetail < 1.5 ? 10 : 12;
  float stepDepth = 1.78/float(steps);
  float offset = (vnoise(vec2(x,height)*131.0)-.5)*.54;
  vec2 tangent = normalize(vec2(-dir.z,dir.x));
  float across = dot(uSunDir.xz,tangent)*flip;
  vec3 sunStep = vec3(across*.043,.047+.045*max(0.0,uSunDir.y),-sunward*.22);
  vec3 color = vec3(0.0);
  float opacity = 0.0;
  for (int i = 0; i < 12; i++) {
    if (i >= steps || opacity > .986) break;
    float depth = -.87 + (float(i)+.5+offset)*stepDepth;
    vec3 p = vec3(x*(1.0+depth*.088),height*(1.0+depth*.042),depth);
    float density = towerDensity(p,kind);
    if (density < .007) continue;
    float occlusion = towerDensity(p + sunStep,kind);
    float top = smoothstep(.10,.48,height);
    float light = clamp(.20 + top*.60 + (density-occlusion)*.76 - opacity*.16,0.0,1.0);
    vec3 reflected = mix(uCloudShade * .88, uCloudLit * 1.09, light);
    float rim = (1.0 - density) * pow(max(sunward,0.0),7.0);
    reflected += uCloudLit * rim * .38;
    float alpha = (1.0 - exp(-density * stepDepth * 5.4)) * (1.0 - opacity);
    color += reflected * alpha;
    opacity += alpha;
  }
  return vec4(color,opacity)*fade;
}

float starHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }

void main() {
  vec3 dir = normalize(vWorldPosition - cameraPosition);
  float y = dir.y, up = max(y, 0.0);
  float cs = dot(dir, uSunDir);

  // ---------- 天空底色：天边 → 半空 → 天顶 ----------
  // 参数用屏幕纵向的 dir.y。三点单调三次 Hermite（与 js/sky-gradient.mjs 一致）：
  // 天边、天顶两端斜率 0（只留两端一小段平顶）；半空结点用 Fritsch–Carlson 斜率，
  // 两段在结点处斜率连续且不为 0，避免两段 smoothstep 在 18° 相接时导数归零、中空坐在半空色上。
  // 旧的重叠 smoothstep 会让日落深蓝天顶过早掺进半空，形成上中部暗边。
  const float SKY_MID_UP = 0.32;
  vec3 skyD0 = (uMid - uHorizon) / SKY_MID_UP;
  vec3 skyD1 = (uZenith - uMid) / (1.0 - SKY_MID_UP);
  float skyW1 = 2.0 * (1.0 - SKY_MID_UP) + SKY_MID_UP;
  float skyW2 = (1.0 - SKY_MID_UP) + 2.0 * SKY_MID_UP;
  vec3 skyDenom = skyW1 * skyD1 + skyW2 * skyD0;
  vec3 skyHarm = (skyW1 + skyW2) * skyD0 * skyD1 / (skyDenom + vec3(1e-5));
  vec3 skyM = mix(vec3(0.0), skyHarm, vec3(greaterThan(skyD0 * skyD1, vec3(0.0))));
  vec3 col;
  if (up <= SKY_MID_UP) {
    float t = clamp(up / SKY_MID_UP, 0.0, 1.0);
    float t2 = t * t;
    float t3 = t2 * t;
    float h00 =  2.0 * t3 - 3.0 * t2 + 1.0;
    float h01 = -2.0 * t3 + 3.0 * t2;
    float h11 =  t3 - t2;
    col = h00 * uHorizon + h01 * uMid + h11 * SKY_MID_UP * skyM;
  } else {
    float span = 1.0 - SKY_MID_UP;
    float t = clamp((up - SKY_MID_UP) / span, 0.0, 1.0);
    float t2 = t * t;
    float t3 = t2 * t;
    float h00 =  2.0 * t3 - 3.0 * t2 + 1.0;
    float h10 =  t3 - 2.0 * t2 + t;
    float h01 = -2.0 * t3 + 3.0 * t2;
    col = h00 * uMid + h10 * span * skyM + h01 * uZenith;
  }

  // JLU Campus 天空全景素材（sunset.hdr → sky-sunset.webp）：在晴/少云的白天叠进真实晚霞底色，
  // 保留原有程序化云层、太阳光晕与昼夜/天气过渡；阴天和夜里自动让回程序化天空。
  if (uSkyPanoMix > 0.001 && y > -0.03) {
    vec2 panoUv = vec2(atan(dir.z, dir.x) / 6.2831853 + 0.5, asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265 + 0.5);
    vec3 pano = pow(max(texture2D(uSkyPano, panoUv).rgb, vec3(0.0)), vec3(2.2));
    float panoMask = uSkyPanoMix * (1.0 - smoothstep(0.25, 0.78, uOvercast)) * (1.0 - uNight) * smoothstep(-0.03, 0.08, y);
    col = mix(col, pano * vec3(1.06, 1.02, 1.0), panoMask);
  }

  // 太阳光晕：宽的一层铺开，窄的一层聚在太阳旁边；低太阳时贴着地平线更浓
  float lowSun = 1.0 - smoothstep(0.0, 0.5, uSunDir.y);
  float wide = pow(max(cs, 0.0), 7.0) * mix(0.5, 1.0, lowSun * (1.0 - smoothstep(0.0, 0.7, up)));
  float tight = pow(max(cs, 0.0), 40.0);
  col += uGlow * (wide * 0.5 + tight * 1.1) * uGlowK;

  // ---------- 夜空：星星、月亮（在云的后面）----------
  if (uNight > 0.001) {
    col += uNight * mix(vec3(0.010, 0.016, 0.034), vec3(0.002, 0.004, 0.012), sqrt(up)) * 0.6;
    vec3 sp = dir * 260.0;
    vec3 cell = floor(sp);
    float h = starHash(cell);
    if (h > 0.985) {
      vec3 c = cell + 0.5 + (vec3(starHash(cell + 7.1), starHash(cell + 3.3), starHash(cell + 1.7)) - 0.5) * 0.6;
      float d = length(sp - c);
      float twinkle = 0.7 + 0.3 * sin(time * (1.5 + h * 3.0) + h * 40.0);
      col += uNight * smoothstep(0.0, 0.06, up) * vec3(0.85, 0.9, 1.0) * (1.0 - smoothstep(0.0, 0.32, d)) * (h - 0.985) * 90.0 * twinkle;
    }
    float mc = dot(dir, uMoonDir);
    float moonUp = smoothstep(-0.02, 0.06, uMoonDir.y);
    col += uNight * moonUp * (vec3(1.0, 0.97, 0.9) * smoothstep(0.99985, 0.99992, mc) * 3.0
                              + vec3(0.25, 0.32, 0.5) * pow(max(mc, 0.0), 300.0) * 0.12) * showSunDisc;
  }

  // ---------- 太阳圆盘（在云的后面，薄云遮不住）----------
  col += uSunColor * (smoothstep(0.99972, 0.99986, cs) * 22.0 + pow(max(cs, 0.0), 900.0) * 3.0) * showSunDisc * smoothstep(-0.04, 0.02, uSunDir.y);

  // ---------- 云 ----------
  // 云放在一个平面上：dir.xz / dir.y 就是透视，越靠地平线云越小越密。风向固定，慢慢飘
  float fadeH = smoothstep(0.012, 0.11, y);
  float cloudAmount = 0.0;
  bool paintedDay = (uCampusArt>1.5 && uCampusArt<2.5) && uSunDir.y > .36 && uNight+uOvercast+uDenseFog+uWinterSky+uSnowfall < .01;
  if (!paintedDay && y > 0.004 && (uCover > 0.01 || uHigh > 0.01 || uOvercast > 0.05)) {
    vec2 pl = dir.xz / max(y, 0.03);
    vec2 wind = vec2(time * 0.0030, time * 0.0011);
    float px = length(fwidth(pl));
    vec2 sdir = normalize(uSunDir.xz + vec2(1e-4));
    float shadowStep = 0.085 * (1.0 + 1.6 * lowSun);

    // 高层：被拉长的条状云（高积云 / 卷积云）。太阳落到地平线以下后，它们还被阳光从下面照亮
    if (uHigh > 0.01) {
      mat2 R = mat2(0.80, -0.60, 0.60, 0.80);                         // 旋转一个角度，条纹斜着走
      vec2 sc = vec2(0.34, 1.05) * 1.25;
      vec2 ph = (R * pl) * sc + wind * 0.6 + vec2(31.0, 7.0);
      float pxh = px * 1.25;
      float warp = fbmL(ph * 0.45 + 3.0, pxh * 0.45, 3, 0.0);
      float nh = fbmL(ph + warp * 1.6, pxh, 5, 0.55);
      float dh = smoothstep(1.0 - uHigh, 1.0 - uHigh + 0.28, nh);
      vec2 shv = (R * sdir) * sc * shadowStep * 2.0;
      float nl = uDetail >= 1.0 ? fbmL(ph + shv + warp * 1.6, pxh, 5, 0.55) : vnoise(ph + shv + warp * 1.6);
      float lit = clamp(0.5 + (nh - nl) * 3.2, 0.0, 1.0);
      float side = smoothstep(-0.7, 0.9, cs);
      vec3 litCol = mix(uCloudLitHigh * vec3(0.7, 0.5, 0.85), uCloudLitHigh, side);        // 背着太阳那一侧偏粉紫
      vec3 shadeCol = mix(uCloudShade, litCol, 0.35 + 0.15 * uBurn);
      vec3 cc = mix(shadeCol, litCol, lit);
      cc += uCloudLitHigh * (1.0 - dh) * pow(max(cs, 0.0), 5.0) * 0.5;                     // 迎光的薄边发亮
      float a = dh * (0.88 + 0.1 * uBurn) * fadeH * (1.0 - 0.45 * uOvercast);
      col = mix(col, cc, a);
      cloudAmount = max(cloudAmount, a);
    }

    // 低层：积云。云体有厚薄，靠太阳一侧的边缘亮、云底暗。cover 小的时候是一朵一朵的棉花云，边缘清晰；cover 大了连成片
    float cover = uCover + uOvercast * 0.5;
    if (cover > 0.01) {
      float cumulus = 1.0 - smoothstep(0.55, 0.95, uOvercast);          // 阴天才用平铺的层云，其它天气是团状积云
      vec2 pc = pl * 0.62 + wind + vec2(5.0, 12.0);
      float warp = fbmL(pc * 0.5 + 9.0, px * 0.5, 3, 0.0);
      float wmul = mix(1.2, 0.55, cumulus);
      float n = fbmL(pc + warp * wmul, px, 6, mix(0.35, 0.0, cumulus));
      float edge = mix(0.36, 0.17, cumulus);                              // 积云边缘更利落
      float d = smoothstep(1.0 - cover, 1.0 - cover + edge, n);
      float nl = uDetail >= 1.0 ? fbmL(pc + sdir * shadowStep * 0.8 + warp * wmul, px, 6, mix(0.35, 0.0, cumulus)) : vnoise(pc + sdir * shadowStep * 0.8 + warp * wmul);
      float dl = smoothstep(1.0 - cover, 1.0 - cover + edge, nl);
      float lit = clamp(0.5 + (d - dl) * 2.8, 0.0, 1.0);
      float body = smoothstep(0.35, 1.0, d);                       // 越厚越暗（云心看不到阳光）
      vec3 cc = mix(uCloudShade, uCloudLit, lit);
      cc = mix(cc, uCloudShade, body * 0.5 * (1.0 - 0.6 * lit));
      cc += uCloudLit * (1.0 - smoothstep(0.0, 0.55, d)) * pow(max(cs, 0.0), 7.0) * 1.1;   // 逆光时云边镶金/银边
      // 阴天的云底：大块的鼓包和缝隙（亮暗反差大），再叠一层细碎的絮状纹理，雷雨时更黑更厚
      if (uOvercast > 0.01) {
        float under = fbmL(pl * 0.7 + 40.0 + wind * 2.0, px * 0.7, 5, 0.0);
        float flake = fbmL(pl * 2.4 + 80.0 - wind * 3.0, px * 2.4, 4, 0.0);
        cc *= mix(1.0, 0.42 + 1.05 * under * (0.75 + 0.5 * flake), uOvercast);
      }
      cc = mix(cc, uCloudShade * 0.55, smoothstep(0.6, 1.0, uDensity) * uOvercast * 0.35);
      float a = clamp(d * uDensity, 0.0, 1.0) * fadeH;
      float towers = (uDetail < 0.0 || uCampusArt > .5) ? 0.0 : uTowers;
      vec3 sheet = mix(col,cc,a);
      if (towers > .001) {
        vec4 volume = towerClouds(dir,wind,cs,smoothstep(.018,.12,y));
        col = mix(sheet,col*(1.0-volume.a)+volume.rgb,towers);
        cloudAmount = max(cloudAmount,mix(a,volume.a,towers));
      } else {
        col = sheet;
        cloudAmount = max(cloudAmount,a);
      }
    }
  }

  // 闪电：整片天空被照亮一下，云里更亮
  col += uFlash * vec3(0.62, 0.68, 0.95) * (0.35 + 0.65 * cloudAmount);

  // ---------- 地平线雾：天边和远处雾色融合；地平线以下全是雾色 ----------
  float haze = 1.0 - smoothstep(0.0, 0.10 + uFog * 0.5, y);
  col = mix(col, uFogColor, clamp(haze * 0.85 + uFog * 0.55, 0.0, 1.0));
  col = mix(col, uFogColor, 1.0 - smoothstep(-0.06, 0.0, y));

  ${skyLook}
  if (uCampusArt > 1.5 && uCampusArt < 2.5) {
    float winter = max(uWinterSky,uSnowfall)*smoothstep(.0,.21,uSunDir.y)*(1.-uDenseFog);
    vec3 frost = mix(vec3(.63,.77,.93),vec3(.19,.43,.78),smoothstep(.0,.55,y));
    frost = mix(frost,vec3(.61,.71,.84),uOvercast);
    col = mix(col,frost,winter*.38*smoothstep(.0,.08,y)*(1.-smoothstep(.93,1.,cs)));
  }
  if (uCampusArt > 2.5) {
    vec3 violet = mix(vec3(.158,.095,.173),vec3(.017,.028,.093),smoothstep(.0,.39,up));
    col += .43*violet*(1.-smoothstep(-.14,.02,uSunDir.y))*(1.-uDenseFog*.84);
  }
  gl_FragColor = vec4(col * uGain, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Match the scene fog in output space so distant geometry fades into the sky.
  vec3 fogOutput = linearToOutputTexel(vec4(uFogColor, 1.0)).rgb;
  float skyFog = uDenseFog * mix(1.0, 0.88, smoothstep(0.0, 0.86, y));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogOutput, skyFog);
}`;

export function createSky() {
  const v3 = () => ({ value: new THREE.Vector3() });
  const col = () => ({ value: new THREE.Color() });
  const pixels = new Uint8Array(128 * 128);
  let seed = 4719;
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  const noise = new THREE.DataTexture(pixels, 128, 128, THREE.RedFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = noise.minFilter = THREE.LinearFilter;
  noise.needsUpdate = true;
  // 先给一个 1×1 空贴图占位，异步加载 JLU 天空全景后再替换
  const emptyPano = new THREE.DataTexture(new Uint8Array([60, 90, 130, 255]), 1, 1);
  emptyPano.needsUpdate = true;
  const uniforms = {
    uCampusArt: artMode, uWinterSky:{value:0}, uSnowfall:{value:0},
    uNoise: { value: noise }, uDetail: { value: 1 },
    uSkyPano: { value: emptyPano }, uSkyPanoMix: { value: 0 },
    uSunDir: v3(), uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uSunColor: col(),
    uZenith: col(), uMid: col(), uHorizon: col(), uGlow: col(), uFogColor: col(),
    uCloudLit: col(), uCloudLitHigh: col(), uCloudShade: col(),
    uGlowK: { value: 0.3 }, uCover: { value: 0.3 }, uHigh: { value: 0.2 }, uDensity: { value: 1 }, uTowers: { value: 0 }, uOvercast: { value: 0 },
    uNight: { value: 0 }, uGain: { value: 1 }, uFlash: { value: 0 }, uFog: { value: 0 }, uDenseFog: { value: 0 }, uBurn: { value: 0 },
    showSunDisc: { value: 1 }, time: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false });
  const sky = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  sky.isSky = true;
  // 全景素材（与黑天鹅/材质同一份 assets/jlu 素材包）
  if (typeof window !== 'undefined') {
    new THREE.TextureLoader().load(new URL('../assets/jlu/sky-sunset.webp', import.meta.url).href, tex => {
      tex.colorSpace = THREE.NoColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      uniforms.uSkyPano.value = tex;
      uniforms.uSkyPanoMix.value = .68;
      sky.userData.panoReady = true;
    }, undefined, () => {});
  }
  return sky;
}
