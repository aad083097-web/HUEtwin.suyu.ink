import * as T from 'three';

// 轻量后处理：场景 → 离屏 RT（线性、已 tonemap）→ 亮度提取 → 可分离模糊 → 合成（bloom + 锐化 + FXAA）
// 为什么不用 three 的 EffectComposer：本项目只发布了 build 版，没带 examples/jsm/postprocessing，
// 这里手写四个 pass，全部走 WebGL2 基础能力，任何手机浏览器都能跑。
//
// 颜色链路：材质里已经做了 ACES tonemap（renderer.toneMapping），值域 [0,1]；
// RT 按线性存（8bit + 抖动），合成时统一转 sRGB 再写屏，和原来直出画面对齐。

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

const COMPOSITE = `
uniform sampler2D tBase; uniform sampler2D tBloom;
uniform vec2 uTexel; uniform float uBloom; uniform float uSharpen; uniform float uFxaa; uniform float uDither;
varying vec2 vUv;

float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// 线性值 → sRGB：只在最后编码一次（之前每个采样点都 pow 一遍，手机上白白多花十几毫秒）
vec3 encode(vec3 c){
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 tap(vec2 uv){ return texture2D(tBase, uv).rgb; }

void main(){
  vec3 base = tap(vUv);
  vec3 c = base + texture2D(tBloom, vUv).rgb * uBloom;

  // 锐化：4 邻域反锐化，全部在线性空间做（省 pow），只在中间调加强，避免高光爆掉
  if (uSharpen > 0.001) {
    vec3 n = tap(vUv + vec2(0.0, 1.0) * uTexel);
    vec3 s = tap(vUv + vec2(0.0, -1.0) * uTexel);
    vec3 w = tap(vUv + vec2(-1.0, 0.0) * uTexel);
    vec3 e = tap(vUv + vec2(1.0, 0.0) * uTexel);
    vec3 soft = (n + s + w + e) * 0.25;
    float mask = clamp(1.0 - abs(luma(c) - 0.35) * 1.2, 0.0, 1.0);
    c += (base - soft) * uSharpen * mask;
  }

  // FXAA：同样在线性空间判断边缘，阈值按线性亮度调低
  if (uFxaa > 0.5) {
    vec3 nw = tap(vUv + vec2(-1.0, -1.0) * uTexel), ne = tap(vUv + vec2(1.0, -1.0) * uTexel);
    vec3 sw = tap(vUv + vec2(-1.0, 1.0) * uTexel), se = tap(vUv + vec2(1.0, 1.0) * uTexel);
    float lM = luma(c), lNW = luma(nw), lNE = luma(ne), lSW = luma(sw), lSE = luma(se);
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

  c = encode(c);
  if (uDither > 0.0) {
    float n = fract(sin(dot(vUv * 1000.0, vec2(12.9898, 78.233))) * 43758.5453);
    c += (n - 0.5) * uDither;
  }
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

const MODES = {
  off: { enabled: false },
  light: { enabled: true, bloom: 0, threshold: 0.95, sharpen: 0.45, fxaa: 1 },
  full: { enabled: true, bloom: 0.35, threshold: 0.95, sharpen: 0.45, fxaa: 1 },
  strong: { enabled: true, bloom: 0.7, threshold: 0.9, sharpen: 0.45, fxaa: 1 },
};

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
    this.compositeMat = make(COMPOSITE, {
      tBase: { value: null }, tBloom: { value: null }, uTexel: { value: new T.Vector2() },
      uBloom: { value: 0.55 }, uSharpen: { value: 0.32 }, uFxaa: { value: 1 }, uDither: { value: 0.004 },
    });
    this.quadMesh = new T.Mesh(quad, this.brightMat);
    this.quadMesh.frustumCulled = false;
    this.scene.add(this.quadMesh);
    this.sceneRT = null;
    this.bloomRT = [null, null];
    this.size = { w: 0, h: 0 };
    this.downsample = 4;
    this.setMode(mode);
  }

  setMode(mode) {
    const preset = MODES[mode] || MODES.full;
    if (this.mode === mode) return;
    this.mode = mode;
    this.enabled = preset.enabled;
    if (this.brightMat) this.brightMat.uniforms.uThreshold.value = preset.threshold ?? 0.95;
    this.compositeMat.uniforms.uBloom.value = preset.bloom ?? 0;
    this.compositeMat.uniforms.uSharpen.value = preset.sharpen ?? 0;
    this.compositeMat.uniforms.uFxaa.value = preset.fxaa ?? 1;
  }

  #ensureTargets(w, h) {
    if (this.size.w === w && this.size.h === h && this.sceneRT) return;
    this.size = { w, h };
    const dispose = rt => rt?.dispose();
    dispose(this.sceneRT);
    this.bloomRT.forEach(dispose);
    this.sceneRT = new T.WebGLRenderTarget(w, h, {
      minFilter: T.LinearFilter, magFilter: T.LinearFilter,
      depthBuffer: true, stencilBuffer: false, generateMipmaps: false,
    });
    this.sceneRT.texture.colorSpace = T.NoColorSpace;   // 存线性值，合成时统一编码
    const div = this.downsample || 4;
    const bw = Math.max(1, Math.floor(w / div)), bh = Math.max(1, Math.floor(h / div));
    this.bloomRT = [0, 1].map(() => {
      const rt = new T.WebGLRenderTarget(bw, bh, {
        minFilter: T.LinearFilter, magFilter: T.LinearFilter,
        depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
      });
      rt.texture.colorSpace = T.NoColorSpace;
      return rt;
    });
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
    const size = renderer.getDrawingBufferSize(new T.Vector2());
    this.#ensureTargets(size.x, size.y);
    renderer.setRenderTarget(this.sceneRT);
    renderer.render(scene, camera);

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
    this.compositeMat.uniforms.tBase.value = this.sceneRT.texture;
    this.compositeMat.uniforms.tBloom.value = blooms ? this.bloomRT[0].texture : this.sceneRT.texture;
    this.#pass(this.compositeMat, null);
    renderer.setRenderTarget(null);
  }

  dispose() {
    this.sceneRT?.dispose();
    this.bloomRT.forEach(rt => rt?.dispose());
    this.quad.dispose();
    [this.brightMat, this.blurMat, this.compositeMat].forEach(m => m.dispose());
  }
}
