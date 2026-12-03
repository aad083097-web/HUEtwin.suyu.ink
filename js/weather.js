// 天气系统：晴 / 多云 / 阵雨 / 雪。只负责“天气这一层”的参数与粒子，最终与季节在 climate.js 合成
import { WEATHERS, DEFAULT_WEATHER } from './data/presets.js';
import { Blender } from './blend.js';

export class WeatherSystem {
  constructor() {
    this.key = DEFAULT_WEATHER;
    this.blend = new Blender({...WEATHERS[this.key], denseFog: 0}, 1, {
      rain: 1.8, snow: 1.3, wet: .55, snowCover: .52,
      cloud: .66, cloudHigh: .66, cloudDensity: .66, towerClouds: .66, overcast: .72,
    });
  }

  set(key) {
    if (!WEATHERS[key] || key === this.key) return;
    this.key = key;
    this.blend.set({...WEATHERS[key], denseFog: key === 'foggy' ? 1 : 0});           // 光照、雾、粒子强度、湿润/积雪都走同一套渐变
  }

  get label() { return WEATHERS[this.key].label; }
  get values() { return this.blend.current; }
  update(dt) { return this.blend.update(dt); }
}
