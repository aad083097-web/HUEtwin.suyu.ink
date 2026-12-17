// 天气系统：晴 / 多云 / 阵雨 / 雪。只负责“天气这一层”的参数与粒子，最终与季节在 climate.js 合成
import { WEATHERS, DEFAULT_WEATHER } from './data/presets.js';
import { Blender } from './blend.js';

// 地面状态（湿润 / 积雪 / 雾）比天气本身慢得多，单独按真实时间推进：
// 雨停后地面还要湿一小时、雾散要半小时、积雪和化雪各三小时。
const SURFACE = {
  wetSoak: 420,       // 雨里约 7 分钟湿透
  wetHold: 3600,      // 雨停后保持湿润 1 小时
  wetDry: 1500,       // 之后 25 分钟慢慢干回去
  snowBuild: 10800,   // 积雪成形 3 小时
  snowMelt: 10800,    // 化雪 3 小时
  fogRise: 90,        // 起雾 1.5 分钟：雾天切进来要马上有雾，不然像没反应
  // 雾散以前是 30 分钟。手动切晴天时观感就是「点了没反应」——光照一秒变亮，
  // 但 HUD 还写着雾、远处一片白，得等半小时。改成 1 分钟散尽（约 2 个游戏小时）。
  fogClear: 60,
};

const approach = (value, goal, step) => {
  if (goal > value) return Math.min(goal, value + step);
  if (goal < value) return Math.max(goal, value - step);
  return goal;
};

export class WeatherSystem {
  constructor() {
    this.key = DEFAULT_WEATHER;
    this.blend = new Blender({...WEATHERS[this.key], denseFog: 0}, 1, {
      rain: 1.8, snow: 1.3, cloud: .66, cloudHigh: .66, cloudDensity: .66, towerClouds: .66, overcast: .72,
    });
    // 慢变量：地面湿润、积雪、雾的浓淡
    this.surface = { wet: 0, snowCover: 0, fog: 0, wetHold: 0 };
    this.surfaceMoving = false;
    // 外部经常直接调 weather.blend.jump()（URL 参数、强制刷新），这里包一层让地面状态一起到位
    const blend = this.blend;
    const jump = blend.jump.bind(blend);
    blend.jump = () => { jump(); this.snapSurface(); };
  }

  set(key) {
    if (!WEATHERS[key] || key === this.key) return;
    this.key = key;
    this.blend.set({...WEATHERS[key], denseFog: 0});   // 光照、雾色、粒子走快速渐变，地面状态在 update 里按真实时间推进
  }

  snapSurface() {
    const target = WEATHERS[this.key] ?? {};
    const wet = target.wet ?? 0;
    this.surface.wet = wet;
    this.surface.snowCover = target.snowCover ?? 0;
    this.surface.fog = this.key === 'foggy' ? 1 : 0;
    this.surface.wetHold = wet > .02 ? SURFACE.wetHold : 0;
  }

  /** 地面状态：只按真实时间走，不受天气切换的快速渐变影响 */
  updateSurface(dt) {
    const target = WEATHERS[this.key] ?? {};
    const state = this.surface;
    const before = state.wet + state.snowCover + state.fog;

    const wetTarget = target.wet ?? 0;
    if (wetTarget > .02) {
      state.wet = approach(state.wet, wetTarget, dt / SURFACE.wetSoak);
      state.wetHold = SURFACE.wetHold;                    // 只要还在下，就重新计满这一小时
    } else if (state.wetHold > 0) {
      state.wetHold = Math.max(0, state.wetHold - dt);    // 雨停后先保持，不立刻变干
    } else {
      state.wet = approach(state.wet, 0, dt / SURFACE.wetDry);
    }

    const snowTarget = target.snowCover ?? 0;
    state.snowCover = approach(state.snowCover, snowTarget,
      dt / (snowTarget > state.snowCover ? SURFACE.snowBuild : SURFACE.snowMelt));

    const fogTarget = this.key === 'foggy' ? 1 : 0;   // denseFog 只在切天气时临时塞进 blend，预设里没有这个键
    state.fog = approach(state.fog, fogTarget,
      dt / (fogTarget > state.fog ? SURFACE.fogRise : SURFACE.fogClear));

    return Math.abs(before - (state.wet + state.snowCover + state.fog)) > 1e-6;
  }

  get label() { return WEATHERS[this.key].label; }

  get values() {
    return {
      ...this.blend.current,
      wet: this.surface.wet,
      snowCover: this.surface.snowCover,
      denseFog: this.surface.fog,
    };
  }

  update(dt) {
    const blending = this.blend.update(dt);
    this.surfaceMoving = dt > 0 ? this.updateSurface(dt) : false;
    return blending || this.surfaceMoving;
  }
}
