// 界面：控制面板按钮、信息面板、状态栏、加载进度
import { SEASONS, WEATHERS } from './data/presets.js';
import { dayLength } from './daytime.js';

const $ = (id) => document.getElementById(id);

function buttonGroup(container, items, onClick) {
  const buttons = new Map();
  for (const it of items) {
    const b = document.createElement('button');
    b.textContent = it.label;
    b.dataset.key = it.key;
    if (it.disabled) b.disabled = true;
    b.addEventListener('click', () => onClick(it));
    container.appendChild(b);
    buttons.set(it.key, b);
  }
  return {
    setActive(key) { buttons.forEach((b, k) => b.classList.toggle('active', k === key)); },
    get(key) { return buttons.get(key); },
  };
}

export class UI {
  constructor() {
    this.loadingBar = $('loading-bar');
    this.loadingText = $('loading-text');
  }

  progress(p, text) {
    this.loadingBar.style.width = `${Math.round(p * 100)}%`;
    this.loadingText.textContent = text ?? `${Math.round(p * 100)}%`;
  }

  error(msg) {
    this.loadingText.textContent = msg;
    this.loadingText.style.color = '#ff7b7b';
  }

  hideLoading() { $('loading').classList.add('done'); }

  /** 绑定所有控制；handlers 由 main.js 提供 */
  bind({ weather, season, time, views, animation, onWeather, onSeason, onTime, onView, onAnim, onFocus }) {
    const w = buttonGroup($('weather-btns'), Object.entries(WEATHERS).map(([key, v]) => ({ key, label: v.label })),
      (it) => { onWeather(it.key); w.setActive(it.key); this.status(); });
    const s = buttonGroup($('season-btns'), Object.entries(SEASONS).map(([key, v]) => ({ key, label: v.label })),
      (it) => { onSeason(it.key); s.setActive(it.key); this.status(); });
    w.setActive(weather.key);
    s.setActive(season.key);

    // 时间：拖动滑块直接跳到该时刻；播放让时间流动（一天约一分半）；实时 = 跟电脑当前的北京时间
    const range = $('time-range');
    range.addEventListener('input', () => { time.playing = false; time.set(Number(range.value)); t.setActive(null); this.clock(); onTime(); });
    const t = buttonGroup($('time-btns'), [{ key: 'play', label: '▶ 播放' }, { key: 'now', label: '实时' }], (it) => {
      if (it.key === 'play') {
        time.playing = !time.playing;
        t.get('play').textContent = time.playing ? '❚❚ 暂停' : '▶ 播放';
      } else {
        time.now();
      }
      onTime();
    });

    buttonGroup($('view-btns'), views, (it) => onView(it));

    // 动画控制：模型没有动画片段时按钮置灰
    const hasClips = animation.clips.length > 0;
    const a = buttonGroup($('anim-btns'), [
      { key: 'toggle', label: hasClips ? '播放' : '模型无动画片段', disabled: !hasClips },
    ], () => { const playing = onAnim(); a.get('toggle').textContent = playing ? '暂停' : '播放'; });

    $('info-close').addEventListener('click', () => onFocus(null));
    $('info-focus').addEventListener('click', () => this.currentId && onFocus(this.currentId, true));

    this.weather = weather;
    this.season = season;
    this.time = time;
    this.timeRange = range;
    this.status();
    this.clock();
  }

  status() {
    $('st-season').textContent = `${this.season.label}季`;
    $('st-weather').textContent = this.weather.label;
    const len = dayLength(SEASONS[this.season.key].declination);
    $('season-hint').textContent = `${this.season.hint} · 昼长约 ${Math.floor(len)} 小时 ${Math.round((len % 1) * 60)} 分`;
  }

  clock() {
    const label = this.time.label;
    $('st-time').textContent = label;
    $('time-label').textContent = label;
    if (document.activeElement !== this.timeRange) this.timeRange.value = this.time.hours;
  }

  fps(v) { $('st-fps').textContent = v == null ? '空闲' : `${v} fps`; }

  showInfo(item, path) {
    const panel = $('info');
    if (!item) { panel.classList.add('hidden'); this.currentId = null; return; }
    this.currentId = item.id;
    $('info-cat').textContent = item.category;
    $('info-name').textContent = item.name;
    $('info-intro').textContent = item.intro;
    $('info-id').textContent = item.id;
    $('info-path').textContent = path;
    panel.classList.remove('hidden');
  }
}
