// 天气系统：晴 / 多云 / 雨 / 雪 / 雾。只负责“天气这一层”的参数与粒子，最终与季节在 climate.js 合成
import { WEATHERS, DEFAULT_WEATHER } from './data/presets.js';
import { Blender } from './blend.js';

export class WeatherSystem {
  constructor() {
    this.key = DEFAULT_WEATHER;
    this.blend = new Blender(WEATHERS[this.key]);
  }

  set(key) {
    if (!WEATHERS[key] || key === this.key) return;
    this.key = key;
    this.blend.set(WEATHERS[key]);           // 光照、雾、粒子强度、湿润/积雪都走同一套渐变
  }

  get label() { return WEATHERS[this.key].label; }
  get values() { return this.blend.current; }
  update(dt) { return this.blend.update(dt); }
}
