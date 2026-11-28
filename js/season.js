// 季节系统：春 / 夏 / 秋 / 冬。负责植被颜色、太阳角度与色温、地面积雪、落叶/小雪粒子
import { SEASONS, DEFAULT_SEASON } from './data/presets.js';
import { Blender } from './blend.js';

export class SeasonSystem {
  constructor() {
    this.key = DEFAULT_SEASON;
    this.blend = new Blender(SEASONS[this.key], 1.2);   // 季节过渡比天气稍慢一点
  }

  set(key) {
    if (!SEASONS[key] || key === this.key) return;
    this.key = key;
    this.blend.set(SEASONS[key]);
  }

  get label() { return SEASONS[this.key].label; }
  get hint() { return SEASONS[this.key].hint; }
  get values() { return this.blend.current; }
  update(dt) { return this.blend.update(dt); }
}
