// 天空配色：按太阳高度角在一串关键帧之间插值，再受天气（阴、火烧云、大晴天）修饰。
// 天空、云、雾、半球光、阳光颜色全部从这里取，所以彼此一定协调（天边是什么色，远山的雾就是什么色）。
// 所有颜色用 sRGB 十六进制书写（所见即所得），THREE.Color 内部会转成线性空间参与混合。
import * as THREE from 'three';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const c = (h) => new THREE.Color(h);

// 天空关键帧：太阳高度角（度）从高到低。zenith 天顶、mid 半空、horizon 天边、glow 太阳附近的光晕色、k 光晕强度
const SKY = [
  { el: 55,  zenith: c('#1b5aac'), mid: c('#4d90d8'), horizon: c('#a6cdec'), glow: c('#fff4dc'), k: 0.30 },
  { el: 28,  zenith: c('#235fb2'), mid: c('#5a98dc'), horizon: c('#b2d3ee'), glow: c('#ffefcf'), k: 0.38 },
  { el: 13,  zenith: c('#2b66b3'), mid: c('#6ea0d6'), horizon: c('#d4dcea'), glow: c('#ffdfae'), k: 0.55 },
  { el: 6,   zenith: c('#2c5fa6'), mid: c('#7fa2cc'), horizon: c('#f0cfa6'), glow: c('#ffc27c'), k: 0.78 },
  { el: 1.5, zenith: c('#274f93'), mid: c('#8698c4'), horizon: c('#ffb27a'), glow: c('#ff9448'), k: 1.0 },
  { el: -2,  zenith: c('#1e3674'), mid: c('#6d6ca4'), horizon: c('#f4958a'), glow: c('#ff7b5c'), k: 0.95 },
  { el: -5,  zenith: c('#13234f'), mid: c('#3a4a88'), horizon: c('#8d86b0'), glow: c('#ff8e6e'), k: 0.7 },
  { el: -8.5, zenith: c('#0a1334'), mid: c('#1a2a5c'), horizon: c('#3c4f84'), glow: c('#b2607e'), k: 0.3 },
  { el: -13, zenith: c('#040a1f'), mid: c('#0a1738'), horizon: c('#15264d'), glow: c('#2e3b78'), k: 0.08 },
  { el: -20, zenith: c('#01040e'), mid: c('#040b1c'), horizon: c('#0a1329'), glow: c('#10193c'), k: 0 },
];

// 阳光穿过大气后的颜色（hex）和亮度：太阳越低越红越暗。云被它照亮，雾朝日一侧也染上它
const TINT = [
  { el: 40,  color: c('#fffaf0'), s: 1.15 },
  { el: 20,  color: c('#fff1da'), s: 1.1 },
  { el: 10,  color: c('#ffe2b8'), s: 1.02 },
  { el: 5,   color: c('#ffc98c'), s: 0.95 },
  { el: 2,   color: c('#ffab62'), s: 0.88 },
  { el: 0,   color: c('#ff8d4a'), s: 0.8 },
  { el: -2,  color: c('#ff6a40'), s: 0.64 },
  { el: -4,  color: c('#e84a54'), s: 0.46 },
  { el: -6,  color: c('#a8406e'), s: 0.3 },
  { el: -9,  color: c('#4c3a7e'), s: 0.14 },
  { el: -14, color: c('#1d2347'), s: 0.05 },
];

function sample(table, el, key) {
  if (el >= table[0].el) return table[0];
  const last = table[table.length - 1];
  if (el <= last.el) return last;
  let i = 0;
  while (el < table[i + 1].el) i++;
  const a = table[i], b = table[i + 1];
  return { a, b, t: smoothstep(el, a.el, b.el) };
}

function lerpSky(el) {
  const s = sample(SKY, el);
  if (!s.a) return { zenith: s.zenith.clone(), mid: s.mid.clone(), horizon: s.horizon.clone(), glow: s.glow.clone(), k: s.k };
  const { a, b, t } = s;
  return {
    zenith: a.zenith.clone().lerp(b.zenith, t), mid: a.mid.clone().lerp(b.mid, t),
    horizon: a.horizon.clone().lerp(b.horizon, t), glow: a.glow.clone().lerp(b.glow, t), k: lerp(a.k, b.k, t),
  };
}

/** 阳光颜色（不含亮度，给 DirectionalLight 用）和亮度系数 */
export function sunTint(el) {
  const s = sample(TINT, el);
  if (!s.a) return { color: s.color.clone(), scale: s.s };
  const { a, b, t } = s;
  return { color: a.color.clone().lerp(b.color, t), scale: lerp(a.s, b.s, t) };
}

const GRAY = new THREE.Color('#8c97a6');
const LAND = new THREE.Color('#0b0d09');
const FIRE = new THREE.Color('#ff7a45');
const EMBER = new THREE.Color('#ff6a2a');
const PURPLE = new THREE.Color('#7a4f96');
const DUSKBLUE = new THREE.Color('#1b2f78');
const DEEPBLUE = new THREE.Color('#0b3f94');
const DEEPMID = new THREE.Color('#2f78cf');
const MOONLIT = new THREE.Color('#2b3a66');

/**
 * @param {number} el 太阳高度角（度）
 * @param {object} w 当前天气参数（已和其它天气渐变过）：overcast / burn / deep / high
 * @returns 天空配色 + 云的受光颜色
 */
export function skyPalette(el, w) {
  const p = lerpSky(el);
  const dayK = smoothstep(el, 4, 24);

  // 大晴天：天更蓝更深（只在白天）
  if (w.deep > 0) {
    p.zenith.lerp(DEEPBLUE, w.deep * 0.55 * dayK);
    p.mid.lerp(DEEPMID, w.deep * 0.4 * dayK);
  }

  // 火烧云 / 蓝调：日出日落前后，天边烧红，半空泛紫，天顶沉蓝
  const burn = w.burn * smoothstep(el, -9, -3) * (1 - smoothstep(el, 4, 13));
  if (burn > 0) {
    p.horizon.lerp(FIRE, burn * 0.5);
    p.mid.lerp(PURPLE, burn * 0.4);
    p.zenith.lerp(DUSKBLUE, burn * 0.45);
    p.k *= 1 + burn * 0.9;
  }

  // 阴天：整体拉向灰蓝，按亮度保留明暗
  if (w.overcast > 0) {
    const k = clamp(w.overcast * 0.88, 0, 1);
    for (const key of ['zenith', 'mid', 'horizon']) {
      const lum = p[key].r * 0.3 + p[key].g * 0.59 + p[key].b * 0.11;
      const gray = GRAY.clone().multiplyScalar(clamp(lum * 1.7 + 0.04, 0, 1.3));
      p[key].lerp(gray, k);
    }
    p.k *= 1 - k * 0.7;
  }

  // 云的受光：低云看当前太阳高度；高云（卷云、高积云）看得更远，太阳落下去后还被照着，这就是火烧云
  const lowT = sunTint(el), highEl = el + 6 + 3 * w.burn, highT = sunTint(highEl);
  const gray = clamp(w.overcast, 0, 1);
  const moon = clamp(smoothstep(-el, 6, 16), 0, 1);               // 夜里云只被月光和城市照亮一点
  p.cloudLit = lowT.color.clone().multiplyScalar(lowT.scale * lerp(1, 0.78, gray)).lerp(MOONLIT, moon);
  p.cloudLitHigh = highT.color.clone().multiplyScalar(highT.scale * (1 + 0.25 * burn)).lerp(MOONLIT, smoothstep(-highEl, 6, 16));
  // 火烧云：被夕阳从下往上照亮的云是饱和的橙红，背光的云底是紫，两者对比才有“烧”起来的感觉。
  // 先把颜色拉向橙红，再整体压暗一点：亮度太高经过色调映射会被冲成白色
  p.cloudLitHigh.lerp(EMBER, burn * 0.88).multiplyScalar(1 - burn * 0.12);
  // 太阳落下去之后，高云只剩最后一点余晖：越往地平线下面越暗，天色才会沉到蓝调
  p.cloudLitHigh.multiplyScalar(lerp(0.3, 1, smoothstep(el, -7, 0.5)));
  // 背光的云底：天空的颜色压暗，带一点紫（阴天更灰）
  p.cloudShade = p.mid.clone().lerp(p.zenith, 0.35).multiplyScalar(lerp(0.5, 0.78, dayK)).lerp(GRAY.clone().multiplyScalar(0.42), gray * 0.55);
  if (burn > 0) p.cloudShade.lerp(PURPLE.clone().multiplyScalar(0.5), burn * 0.7);
  p.burn = burn;
  p.tint = lowT;                                                  // 阳光色，给雾的朝日一侧、太阳圆盘用
  return p;
}
