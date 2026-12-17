import * as T from 'three';

// 轻量后处理：场景 → 离屏 RT（线性、已 tonemap）→ 亮度提取 → 可分离模糊 → 合成（bloom + 锐化 + FXAA）
// 为什么不用 three 的 EffectComposer：本项目只发布了 build 版，没带 examples/jsm/postprocessing，
// 这里手写四个 pass，全部走 WebGL2 基础能力，任何手机浏览器都能跑。
//
// 颜色链路：材质里已经做了 ACES tonemap（renderer.toneMapping），值域 [0,1]；
// 普通档 RT 按 8bit 线性存 + 合成抖动；电影画质用半浮点 RT 保住天空渐变，
// 合成时再一次 IGN 抖动压住最终 8bit 帧缓冲量化。MSAA 打在场景 RT 上，
// three 会在 render 结束、非空 currentRenderTarget 时 resolve，后面的 bloom/合成
// 采样的是已 resolve 的 texture。

const VERT = `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const BRIGHT = `
uniform sampler2D tBase; uniform vec2 uTexel; uniform float uThreshold; uniform float uKnee;
varying vec2 vUv;
void main(){
  // 4 点下采样，顺便做软阈值：亮度超过 threshold 的部分才进辉光
  vec3 c = texture2D(tBase, vUv + vec2(-0.5,-0.5)*uTexel).rgb
         + texture2D(tBase, vUv + vec2( 0.5,-0.5)*uTexel).rgb
         + texture2D(tBase, vUv + vec2(-0.5, 0.5)*uTexel).rgb
         + texture2D(tBase, vUv + vec2( 0.5, 0.5)*uTexel).rgb;
  c *= 0.25;
  float l = max(max(c.r, c.g), c.b);
  float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float w = max(soft, l - uThreshold) / max(l, 1e-4);
  gl_FragColor = vec4(c * w, 1.0);
}
`;

const BLUR = `
uniform sampler2D tBase; uniform vec2 uDir;
varying vec2 vUv;
void main(){
  vec3 s = texture2D(tBase, vUv).rgb * 0.2270270270;
  s += texture2D(tBase, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
  s += texture2D(tBase, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
  s += texture2D(tBase, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
  s += texture2D(tBase, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(s, 1.0);
}
`;

// 太阳洒射（god rays）：从亮部提取后的图上，沿“像素→太阳”的方向做径向模糊。
// 只在电影画质开：天空入射光穿过建筑缝隙时能看见光柱，光感立刻立体起来。
// 太阳洒射：朝太阳方向做径向模糊。
// 以前只有 10 个采样，而且把沿途的暗部（建筑、树冠、地面）一起累加了 —— 太阳附近就压出一圈黑边、
// 外圈还有明显的同心断层。现在：24 个采样 + 每个采样只取亮部（减去基础亮度），
// 再叠一小份蓝噪声抖动打散环状条纹。
const SHAFT = `
uniform sampler2D tBase; uniform vec2 uSun; uniform float uDensity; uniform float uDecay;
varying vec2 vUv;
float noise(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  const int STEPS = 24;
  float jitter = noise(vUv * 1024.0);
  // 径向平滑高斯衰减：彻底消除夕阳外缘的圆弧断层与大黑边
  vec2 fromSun = (vUv - uSun) * vec2(1.45, 1.0);
  float r2 = dot(fromSun, fromSun);
  float radialFade = exp(-r2 * 5.8) * (1.0 - smoothstep(0.28, 0.58, sqrt(r2)));
  if (radialFade < 0.002) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec2 delta = (vUv - uSun) * (uDensity / float(STEPS));
  vec2 uv = vUv - delta * jitter;
  vec3 sum = vec3(0.0);
  float w = 1.0;
  for (int i = 0; i < STEPS; i++) {
    uv -= delta;
    vec3 s = texture2D(tBase, uv).rgb;
    float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
    // 平滑软阈值代替硬截断 0.42，避免天空渐变处产生硬轮廓环
    float bright = smoothstep(0.50, 0.98, lum);
    sum += s * (bright * bright) * w;
    w *= uDecay;
  }
  gl_FragColor = vec4(sum * (1.6 / float(STEPS)) * radialFade, 1.0);
}
`;

const COMPOSITE = `
uniform sampler2D tBase; uniform sampler2D tBloom; uniform sampler2D tShaft;
uniform vec3 uShaftTint; uniform float uShafts;
uniform vec2 uTexel; uniform float uBloom; uniform float uSharpen; uniform float uFxaa; uniform float uDither; uniform float uDitherIgn;
varying vec2 vUv;

float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// 线性值 → sRGB：只在最后编码一次（之前每个采样点都 pow 一遍，手机上白白多花十几毫秒）
vec3 encode(vec3 c){
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
uniform float uArt;
uniform bool uAnimeInk;
uniform sampler2D tDepth;
uniform vec2 uClip;
uniform float uDaylight;
float metersAt(vec2 uv) {
  float z = texture2D(tDepth, uv).r;
  return uClip.x*uClip.y / max(.00001, uClip.x+(1.-z)*(uClip.y-uClip.x));
}
float inkOrContact(vec2 uv, float d, float radius) {
  vec2 x = vec2(radius*uTexel.x,0.);
  vec2 y = vec2(0.,radius*uTexel.y);
  vec4 adjacent = vec4(metersAt(uv-x),metersAt(uv+x),metersAt(uv-y),metersAt(uv+y));
  // Opposite pairs cancel the gradient of a smooth slope.
  vec4 delta = (d-adjacent) / max(.1,d);
  if (uArt>1.5 && uArt<2.5) {
    vec2 edge = abs(delta.xz+delta.yw);
    return smoothstep(.027,.14,max(edge.x,edge.y));
  }
  vec4 contact = smoothstep(vec4(.0015),vec4(.018),delta) *
                 (1.-smoothstep(vec4(.04),vec4(.16),delta));
  return dot(contact,vec4(.25))*smoothstep(.001,.022,max(delta.x+delta.y,delta.z+delta.w));
}
vec3 artGrade(vec3 light,vec2 uv) {
  float d = metersAt(uv);
  float foreground = 1.-smoothstep(.85*uClip.y,.99*uClip.y,d);
  float haze = smoothstep(13.,320.,d)*foreground*uDaylight;
  vec3 color = max(light,vec3(0.));
  if (uArt>2.5) {
    float night = smoothstep(.0,.9,1.-uDaylight);
    float contact = inkOrContact(uv,d,2.5)*foreground;
    color *= 1.-.58*contact;
    color *= mix(1.03,.69+.43*smoothstep(.045,.48,luma(color)),night);
    color = color / (1.+max(color-.52,0.)*.88);
    color = encode(color);
    color = mix(color,vec3(.14,.17,.27),night*foreground*smoothstep(60.,520.,d)*.16);
    color *= 1.-.17*smoothstep(.05,.56,dot(uv-.5,uv-.5));
  } else if (uArt<1.5) {
    float contact = inkOrContact(uv,d,2.4);
    color *= 1.-.49*contact*foreground;
    // Soft photographic shoulder. Scale all channels by the same luminance
    // before compressing residual specular peaks to avoid clipped sunsets.
    float l = luma(color);
    color *= (1.16+.16*l)/(1.+.52*l);
    color = min(color,.78+.22*(1.-exp(-max(color-.78,0.)*4.55)));
    color = mix(color,vec3(.35,.55,.70),.055*haze);
    color = encode(color);
    float tone = luma(color);
    color = mix(vec3(tone),color,1.085);
    // Preserve deep shadows at night. Increase daylight contrast around mid grey.
    color += (smoothstep(.16,.76,tone)-.46)*.111*uDaylight;
    color += vec3(-.013,.008,.023)*(1.-smoothstep(.0,.6,tone));
    color += vec3(.038,.020,-.012)*smoothstep(.33,.9,tone);
    color *= 1.-.145*smoothstep(.08,.55,dot(uv-.5,uv-.5));
  } else {
    float ink = uAnimeInk ? inkOrContact(uv,d,.94) * foreground : 0.;
    // Soft ink on depth breaks, pastel reflected sky in the shade.
    vec3 s = encode(color);
    float l = luma(s);
    float quantized = floor(l*8.+.5)/8.;
    float shade = 1.-smoothstep(.15,.68,l);
    s += (quantized-l)*.46*foreground*smoothstep(.13,.33,l);
    s = mix(vec3(l),s,1.13);
    s = mix(s,vec3(.27,.42,.60),shade*.085*uDaylight*foreground*smoothstep(.07,.25,l));
    s *= 1.-.22*shade*foreground;
    s += vec3(.038,.031,.017)*uDaylight*foreground*smoothstep(.45,.80,l);
    s = mix(s,vec3(.66,.85,.99),haze*.16);
    // Keep shaded facades legible against indigo water after sunset.
    float blueHour = 1.-smoothstep(.0,.7,uDaylight);
    s += blueHour * mix(vec3(.006,.009,.018)*shade,vec3(.105,.055,.016),smoothstep(.25,.7,l));
    color = mix(s,s*vec3(.46,.57,.70)+vec3(.02,.044,.071),.79*ink);
  }
  return color;
}

vec3 tap(vec2 uv){ return texture2D(tBase, uv).rgb; }

void main(){
  vec3 base = tap(vUv);
  vec3 c = base;

  // FXAA 必须先在纯净的 tBase 上做（不能拿叠了 bloom/shaft 的 c 去和未叠辉光的邻域 tBase 比亮度，
  // 否则夕阳辉光区满足 lMax - lMin > 0.14*lMax 会把整片天空误判为锯齿边并回写未叠辉光的 tBase，形成大黑边与圆弧断层）
  if (uFxaa > 0.5) {
    vec3 nw = tap(vUv + vec2(-1.0, -1.0) * uTexel), ne = tap(vUv + vec2(1.0, -1.0) * uTexel);
    vec3 sw = tap(vUv + vec2(-1.0, 1.0) * uTexel), se = tap(vUv + vec2(1.0, 1.0) * uTexel);
    float lM = luma(base), lNW = luma(nw), lNE = luma(ne), lSW = luma(sw), lSE = luma(se);
    float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
    float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
    if (lMax - lMin > max(0.012, lMax * 0.14)) {
      vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
      float reduce = max((lNW + lNE + lSW + lSE) * 0.0625, 1.0 / 256.0);
      float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);
      dir = clamp(dir * rcp, -8.0, 8.0) * uTexel;
      vec3 a = 0.5 * (tap(vUv + dir * (1.0 / 3.0 - 0.5)) + tap(vUv + dir * (2.0 / 3.0 - 0.5)));
      vec3 b = a * 0.5 + 0.25 * (tap(vUv - dir * 0.5) + tap(vUv + dir * 0.5));
      float lB = luma(b);
      c = (lB < lMin || lB > lMax) ? a : b;
    }
  }

  // 锐化：4 邻域反锐化，同样在叠辉光之前对主画面做，只在中间调加强，避免高光爆掉
  if (uSharpen > 0.001) {
    vec3 n = tap(vUv + vec2(0.0, 1.0) * uTexel);
    vec3 s = tap(vUv + vec2(0.0, -1.0) * uTexel);
    vec3 w = tap(vUv + vec2(-1.0, 0.0) * uTexel);
    vec3 e = tap(vUv + vec2(1.0, 0.0) * uTexel);
    vec3 soft = (n + s + w + e) * 0.25;
    float mask = clamp(1.0 - abs(luma(c) - 0.35) * 1.2, 0.0, 1.0);
    c += (base - soft) * uSharpen * mask;
  }

  // 辉光与太阳洒射叠在抗锯齿/锐化之后，保持夕阳渐变丝滑连续
  c += texture2D(tBloom, vUv).rgb * uBloom;
  if (uShafts > 0.001) c += texture2D(tShaft, vUv).rgb * uShaftTint * uShafts;

  // 轻微的胶片对比度和边缘压光，保持 HUD 与暗部细节。
  if (uArt > .5) {
    c = artGrade(c,vUv);
  } else {
  c = encode(c);
  vec2 center = vUv - .5;
  float luminance = dot(c, vec3(.2126,.7152,.0722));
  c += (c - luminance) * .075;
  c += .19 * c * (1. - c) * (2. * c - 1.);
  c *= 1. - .10 * smoothstep(.06, .52, dot(center,center));
  }
  if (uDither > 0.0) {
    // 电影画质：交错梯度噪声（IGN），比 sin hash 更不容易出条纹；普通档保留旧噪声以免观感漂移
    float n = uDitherIgn > 0.5
      ? fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))
      : fract(sin(dot(vUv * 1000.0, vec2(12.9898, 78.233))) * 43758.5453);
    c += (n - 0.5) * uDither;
  }
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

/** 电影画质：半浮点场景 RT（MSAA 全档关闭，靠 FXAA/锐化与分辨率保画质），合成用 IGN 压 8bit 量化。 */
const CINEMATIC_PRESET = {
  enabled: true,
  bloom: 0.5,
  threshold: 1.02,
  sharpen: 0.06,
  fxaa: 1,
  dither: 3 / 255,
  ditherIgn: true,
  samples: 0,
  halfFloat: true,
  shafts: 0.22,        // 克制的太阳洒射，保留夕阳渐变层次不发白、不出光环断层
  shaftDensity: 0.34,
};

const STANDARD = { dither: 0.004, ditherIgn: false, samples: 0, halfFloat: false, shafts: 0, shaftDensity: 0.55 };

export const MODES = {
  off: { enabled: false, ...STANDARD, bloom: 0, threshold: 0.95, sharpen: 0, fxaa: 0 },
  light: { enabled: true, bloom: 0, threshold: 0.95, sharpen: 0.45, fxaa: 1, ...STANDARD },
  full: { enabled: true, bloom: 0.35, threshold: 0.95, sharpen: 0.45, fxaa: 1, ...STANDARD },
  // strong 保留旧版 MSAA。新风格用单采样深度纹理和 FXAA，共用一次合成。
  strong: { ...CINEMATIC_PRESET },
  cinematic: { ...CINEMATIC_PRESET, samples: 0, bloom: .20, shafts: .16, sharpen: .09, art: 1 },
  'cinematic-lite': { ...STANDARD, enabled: true, bloom: .10, threshold: .86, fxaa: 1, sharpen: .08, art: 1 },
  rainnight: { ...STANDARD, enabled:true, halfFloat:true, bloom:.46, threshold:.8, sharpen:.07, fxaa:1, art:3 },
  'rainnight-lite': { ...STANDARD, enabled:true, bloom:.30, threshold:.82, sharpen:.05, fxaa:1, art:3 },
  anime: { ...STANDARD, enabled: true, bloom: .14, threshold: .84, fxaa: 1, sharpen: 0, art: 2 },
  'anime-lite': { ...STANDARD, enabled: true, bloom: 0, threshold: .84, fxaa: 1, sharpen: 0, art: 2 },
};

/** 纯逻辑：某后处理档位期望的场景 RT 与合成参数（不依赖 WebGL，方便单测）。 */
export function postfxTargetPlan(mode) {
  const preset = MODES[mode] || MODES.full;
  return {
    enabled: !!preset.enabled,
    bloom: preset.bloom ?? 0,
    threshold: preset.threshold ?? 0.95,
    sharpen: preset.sharpen ?? 0,
    fxaa: preset.fxaa ?? 1,
    dither: preset.dither ?? 0.004,
    ditherIgn: !!preset.ditherIgn,
    samples: preset.samples ?? 0,
    halfFloat: !!preset.halfFloat,
    shafts: preset.shafts ?? 0,
  };
}

/**
 * 场景 RT 创建尝试顺序：先要半浮点+MSAA，失败再退半浮点、再退 MSAA、最后 8bit。
 * 去重后保持「画质优先、仍能出图」的顺序。
 */
export function sceneTargetFallbackChain({ samples = 0, halfFloat = false } = {}) {
  const wanted = Math.max(0, samples | 0);
  const chain = [];
  const push = (s, h) => {
    if (chain.some(c => c.samples === s && c.halfFloat === h)) return;
    chain.push({ samples: s, halfFloat: h });
  };
  push(wanted, halfFloat);
  if (halfFloat) push(0, true);
  if (wanted > 0) push(wanted, false);
  push(0, false);
  return chain;
}

export class PostFX {
  constructor(renderer, { mode = 'full' } = {}) {
    this.renderer = renderer;
    this.gl = renderer.getContext();
    this.scene = new T.Scene();
    this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new T.BufferGeometry();
    quad.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    quad.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = quad;
    const make = (fragment, uniforms) => new T.ShaderMaterial({
      vertexShader: VERT, fragmentShader: fragment, uniforms,
      depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.brightMat = make(BRIGHT, {
      tBase: { value: null }, uTexel: { value: new T.Vector2() },
      uThreshold: { value: 0.95 }, uKnee: { value: 0.15 },
    });
    this.blurMat = make(BLUR, { tBase: { value: null }, uDir: { value: new T.Vector2() } });
    this.shaftMat = make(SHAFT, {
      tBase: { value: null }, uSun: { value: new T.Vector2(0.5, 1.2) },
      uDensity: { value: 0.55 }, uDecay: { value: 0.96 },
    });
    this.compositeMat = make(COMPOSITE, {
      tDepth:{value:null}, uArt:{value:0}, uAnimeInk:{value:true}, uDaylight:{value:1}, uClip:{value:new T.Vector2()},
      tBase: { value: null }, tBloom: { value: null }, uTexel: { value: new T.Vector2() },
      uBloom: { value: 0.55 }, uSharpen: { value: 0.32 }, uFxaa: { value: 1 },
      uDither: { value: 0.004 }, uDitherIgn: { value: 0 },
      tShaft: { value: null }, uShafts: { value: 0 }, uShaftTint: { value: new T.Color(1.0, 0.94, 0.82) },
    });
    this.quadMesh = new T.Mesh(quad, this.brightMat);
    this.quadMesh.frustumCulled = false;
    this.scene.add(this.quadMesh);
    this.sceneRT = null;
    this.bloomRT = [null, null];
    this.shaftRT = null;
    // 由 main.js 每帧写入：太阳方向 + 光柱强度上限（夜间/背对太阳自动归零）
    this.sunDir = new T.Vector3(0, 1, 0);
    this.shaftLevel = 0;
    this.shaftStrength = 0;
    this.size = { w: 0, h: 0 };
    this.downsample = 4;
    this.targetSamples = 0;
    this.targetHalfFloat = false;
    this.plannedSamples = null;
    this.plannedHalfFloat = null;
    this.activeSamples = 0;
    this.activeHalfFloat = false;
    this.setMode(mode);
  }

  setMode(mode) {
    const preset = MODES[mode] || MODES.full;
    const samples = preset.samples ?? 0;
    const packedHDR = !!preset.packedHDR;
    const halfFloat = !!preset.halfFloat;
    if (
      this.mode === mode
      && this.enabled === !!preset.enabled
      && this.packedHDR === packedHDR
      && this.targetSamples === samples
      && this.targetHalfFloat === halfFloat
    ) return;
    this.mode = mode;
    this.art = preset.art ?? 0;
    if (!preset.enabled && this.sceneRT) {
      this.#disposeSceneRT();
      this.bloomRT.forEach(rt=>rt?.dispose());
      this.bloomRT = [null,null];
      this.shaftRT?.dispose();
      this.shaftRT = null;
      for (const name of ['tBase','tBloom','tDepth','tShaft']) this.compositeMat.uniforms[name].value=null;
    }
    this.enabled = !!preset.enabled;
    this.packedHDR = packedHDR;
    this.targetSamples = samples;
    this.targetHalfFloat = halfFloat;
    if (this.brightMat) this.brightMat.uniforms.uThreshold.value = preset.threshold ?? 0.95;
    this.compositeMat.uniforms.uBloom.value = preset.bloom ?? 0;
    this.compositeMat.uniforms.uSharpen.value = preset.sharpen ?? 0;
    this.compositeMat.uniforms.uFxaa.value = preset.fxaa ?? 1;
    this.compositeMat.uniforms.uDither.value = preset.dither ?? 0.004;
    this.compositeMat.uniforms.uDitherIgn.value = preset.ditherIgn ? 1 : 0;
    this.shaftLevel = preset.shafts ?? 0;
    if (this.shaftMat) this.shaftMat.uniforms.uDensity.value = preset.shaftDensity ?? 0.55;
    // samples / type 变了必须重建 RT；把尺寸清掉让 #ensureTargets 重跑
    this.size = { w: 0, h: 0 };
  }

  #disposeSceneRT() {
    this.sceneRT?.dispose();
    this.sceneRT = null;
  }

  #tryAllocateSceneRT(w, h, { samples, halfFloat, packed = false }) {
    const type = packed ? T.UnsignedInt101111Type : halfFloat ? T.HalfFloatType : T.UnsignedByteType;
    const rt = new T.WebGLRenderTarget(w, h, {
      minFilter: T.LinearFilter, magFilter: T.LinearFilter,
      depthBuffer: true, stencilBuffer: false, generateMipmaps: false,
      type, samples,
      format: packed ? T.RGBFormat : T.RGBAFormat,
    });
    rt.texture.colorSpace = T.NoColorSpace;
    if (this.art) rt.depthTexture = new T.DepthTexture(w,h,T.UnsignedIntType);
    const previous = this.renderer.getRenderTarget();
    try {
      this.renderer.setRenderTarget(rt);
      // 触发 three 分配 FBO / MSAA renderbuffer，再查完整性
      this.renderer.clear(true, true, true);
      const status = this.gl.checkFramebufferStatus(this.gl.FRAMEBUFFER);
      if (status !== this.gl.FRAMEBUFFER_COMPLETE) {
        this.renderer.setRenderTarget(previous);
        rt.dispose();
        return null;
      }
      this.renderer.setRenderTarget(previous);
      return rt;
    } catch {
      try { this.renderer.setRenderTarget(previous); } catch { /* ignore */ }
      rt.dispose();
      return null;
    }
  }

  #ensureTargets(w, h) {
    // Compare against the *requested* plan, not the active fallback result —
    // otherwise a GPU that cannot do half-float MSAA would rebuild every frame.
    if (
      this.size.w === w && this.size.h === h && this.sceneRT
      && this.plannedSamples === this.targetSamples
      && this.plannedPackedHDR === this.packedHDR
      && this.plannedHalfFloat === this.targetHalfFloat
    ) return;

    this.size = { w, h };
    this.plannedSamples = this.targetSamples;
    this.plannedHalfFloat = this.targetHalfFloat;
    this.plannedPackedHDR = this.packedHDR;
    this.#disposeSceneRT();
    this.bloomRT.forEach(rt => rt?.dispose());

    const chain = sceneTargetFallbackChain({
      samples: this.targetSamples,
      halfFloat: this.targetHalfFloat,
    });
    let allocated = null;
    let chosen = chain[chain.length - 1];
    if (this.packedHDR && this.gl.getExtension('EXT_color_buffer_float')) {
      const attempt = { samples:0, halfFloat:true, packed:true };
      allocated = this.#tryAllocateSceneRT(w, h, attempt);
      if (allocated) chosen = attempt;
    }
    for (const attempt of allocated ? [] : chain) {
      allocated = this.#tryAllocateSceneRT(w, h, attempt);
      if (allocated) {
        chosen = attempt;
        break;
      }
    }
    if (!allocated) {
      // 极端兜底：不再查完整性，直接按 8bit 无 MSAA 建一个，保证还能出画
      allocated = new T.WebGLRenderTarget(w, h, {
        minFilter: T.LinearFilter, magFilter: T.LinearFilter,
        depthBuffer: true, stencilBuffer: false, generateMipmaps: false,
      });
      allocated.texture.colorSpace = T.NoColorSpace;
      chosen = { samples: 0, halfFloat: false };
    }
    this.sceneRT = allocated;
    this.activeSamples = chosen.samples;
    this.activeHalfFloat = chosen.halfFloat;

    const div = Math.max(this.downsample || 4, this.packedHDR ? 8 : 1);
    const bw = Math.max(1, Math.floor(w / div)), bh = Math.max(1, Math.floor(h / div));
    this.bloomRT = [0, 1].map(() => {
      const rt = new T.WebGLRenderTarget(bw, bh, {
        minFilter: T.LinearFilter, magFilter: T.LinearFilter,
        depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
      });
      rt.texture.colorSpace = T.NoColorSpace;
      return rt;
    });
    this.shaftRT?.dispose();
    this.shaftRT = new T.WebGLRenderTarget(bw, bh, {
      minFilter: T.LinearFilter, magFilter: T.LinearFilter,
      depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
    });
    this.shaftRT.texture.colorSpace = T.NoColorSpace;
    this.compositeMat.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  #pass(material, target) {
    this.quadMesh.material = material;
    this.renderer.setRenderTarget(target ?? null);
    this.renderer.render(this.scene, this.camera);
  }

  render(scene, camera) {
    const renderer = this.renderer;
    if (!this.enabled) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }
    if (this.art === 3) this.rainReflections?.render(renderer,camera);
    const size = renderer.getDrawingBufferSize(new T.Vector2());
    this.#ensureTargets(size.x, size.y);
    const grade = this.compositeMat.uniforms;
    grade.tDepth.value = this.sceneRT.depthTexture ?? this.sceneRT.texture;
    grade.uClip.value.set(camera.near,camera.far);
    grade.uDaylight.value = this.daylight ?? 1;
    grade.uArt.value = this.sceneRT.depthTexture ? this.art : 0;
    renderer.setRenderTarget(this.sceneRT);
    renderer.render(scene, camera);
    // three 在 render() 末尾对非空 currentRenderTarget 调用 updateMultisampleRenderTarget，
    // 所以这里 sceneRT.texture 已经是 resolve 后的单采样纹理。

    const blooms = this.compositeMat.uniforms.uBloom.value > 0.001;
    if (blooms) {
      const bright = this.brightMat.uniforms;
      bright.tBase.value = this.sceneRT.texture;
      bright.uTexel.value.copy(this.compositeMat.uniforms.uTexel.value);
      this.#pass(this.brightMat, this.bloomRT[0]);

      const blur = this.blurMat.uniforms;
      const texel = 1 / this.bloomRT[0].width;
      blur.tBase.value = this.bloomRT[0].texture;
      blur.uDir.value.set(texel, 0);
      this.#pass(this.blurMat, this.bloomRT[1]);
      blur.tBase.value = this.bloomRT[1].texture;
      blur.uDir.value.set(0, 1 / this.bloomRT[0].height);
      this.#pass(this.blurMat, this.bloomRT[0]);
    }
    // 太阳洒射：先算太阳在屏幕上的位置，再沿该方向做径向模糊（只在这两档、且太阳在前方时）
    let shafts = 0;
    if (this.shaftLevel > 0.001 && this.shaftRT) {
      const d = this.sunDir;
      const p = this.renderer.domElement && camera
        ? camera.position.clone().addScaledVector(d, 6000).project(camera)
        : null;
      const onScreen = p && p.z < 1 && Math.abs(p.x) < 1.5 && Math.abs(p.y) < 1.5;
      const above = Math.max(0, Math.min(1, d.y * 6));          // 太阳贴地平线时淡出
      shafts = onScreen ? this.shaftLevel * above : 0;
      if (shafts > 0.001) {
        const u = this.shaftMat.uniforms;
        u.uSun.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
        u.tBase.value = blooms ? this.bloomRT[0].texture : this.sceneRT.texture;
        this.#pass(this.shaftMat, this.shaftRT);
        this.compositeMat.uniforms.tShaft.value = this.shaftRT.texture;
      }
    }
    if (shafts <= .001) this.compositeMat.uniforms.tShaft.value = this.sceneRT.texture;
    this.compositeMat.uniforms.uShafts.value = shafts;
    this.compositeMat.uniforms.tBase.value = this.sceneRT.texture;
    this.compositeMat.uniforms.tBloom.value = blooms ? this.bloomRT[0].texture : this.sceneRT.texture;
    this.#pass(this.compositeMat, null);
    renderer.setRenderTarget(null);
  }

  dispose() {
    this.sceneRT?.dispose();
    this.bloomRT.forEach(rt => rt?.dispose());
    this.shaftRT?.dispose();
    this.quad.dispose();
    [this.brightMat, this.blurMat, this.shaftMat, this.compositeMat].forEach(m => m.dispose());
  }
}
