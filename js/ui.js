import { WORLD_EPOCH, seasonProgress } from './campus-clock.mjs';

const yearFormat = new Intl.DateTimeFormat('zh-CN', { year:'numeric', timeZone:'Asia/Shanghai' });
const $ = id => document.getElementById(id);

const loadingTips = [
  '跟着黄色标记走，就能找到当前的任务人物。',
  '任务卡里的「快速跳转」可以带你到当前目的地附近。',
  '想去别处逛逛？打开地图，点选地点就能导航。',
  '手机横屏时，左半屏拖动走路，右半屏拖动转视角。',
  '摇杆往任意方向拖出外圈，都能冲刺。',
  '想快一点穿过校园，可以借一辆共享单车。',
  '累了就到站台等一辆接驳车，坐着看看沿途风景。',
  '白天走进树林，偶尔能听见几声鸟鸣。',
  '夏夜靠近草地，也许能听见一两声蟋蟀叫。',
  '傍晚的精工湖，适合停下来拍一张倒影。',
  '带麦芽一起逛校园，或者从头像里叫它转个圈。',
  '想换个时间看校园？点右上角的时钟就能调整。',
];

export class UI {
  showLoading() {
    const tip = $('loading-tip');
    let remaining = [], previous;
    const nextTip = () => {
      if (!remaining.length) {
        remaining = [...loadingTips];
        const lastIndex = remaining.indexOf(previous);
        if (lastIndex !== -1) remaining.push(...remaining.splice(lastIndex, 1));
      }
      const choices = remaining.length - (remaining.at(-1) === previous ? 1 : 0);
      const index = Math.floor(Math.random() * choices);
      [previous] = remaining.splice(index, 1);
      tip.textContent = previous;
    };
    nextTip();
    $('loading').hidden = false;
    clearInterval(this.loadingTipTimer);
    this.loadingTipTimer = setInterval(nextTip, 3000);
  }
  stage(text) { $('loading-sub').textContent = text; }
  sceneBusy(text) {
    const status=$('scene-busy');
    if (!status) return;
    if (text) status.textContent=text;
    status.hidden=!text;
  }
  progress(fraction, text) {
    $('loading-bar').style.width = `${Math.round(fraction * 100)}%`;
    $('loading-text').textContent = text ?? `${Math.round(fraction * 100)}%`;
  }
  error(msg) {
    $('loading-text').textContent = msg;
    $('loading-text').classList.add('error');
  }
  hideLoading() {
    clearInterval(this.loadingTipTimer);
    $('loading').hidden = true;
  }

  bindGallery({ views, onView, onFocus }) {
    const preset = $('gallery-preset');
    const settings = $('view-settings');
    for (const view of views) preset.add(new Option(view.label.replace('特写 · ', ''), view.key));
    preset.addEventListener('change', () => {
      onView(views.find(view => view.key === preset.value));
      settings.close();
    });
    $('gallery-options').addEventListener('click', () => settings.showModal());
    $('gallery-settings-close').addEventListener('click', () => settings.close());
    $('gallery-reset').addEventListener('click', () => {
      preset.value = 'overview';
      onView(views[0]);
    });
    $('info-close').addEventListener('click', () => onFocus(null));
    $('info-focus').addEventListener('click', () => {
      if (this.currentId) {
        onFocus(this.currentId, true);
        $('info').hidden = true;
      }
    });
  }

  worldTime(label, season, drill, day) {
    const clock = $('echo-clock');
    if (!clock) return;
    const snapshot = `${label}|${season}|${drill}|${day}`;
    if (snapshot === this.lastClock) return;
    this.lastClock = snapshot;
    clock.textContent = label;
    if (this.lastWorldDay !== day) {
      const year = yearFormat.format(WORLD_EPOCH+(day-1)*86400000);
      const progress = seasonProgress(day);
      const { daysLeft, nextLabel } = progress;
      const shown = season && season !== progress.label ? season : progress.label;   // 手动改季时以画面为准
      $('echo-date').textContent = `${year}${shown}季`;
      $('echo-season').textContent = daysLeft === 0 ? `今夜入${nextLabel}`
        : daysLeft === 1 ? `明天入${nextLabel}` : `${daysLeft}天后入${nextLabel}`;
      $('echo-season').title = `本季第 ${progress.dayInSeason} 天，每季 10 天`;
      this.lastWorldDay = day;
    }
    $('echo-clock-mode').hidden = !drill;
  }

  seasonNotice(season) {
    const notice = $('echo-season-note');
    if (!notice) return;
    notice.textContent = `校园迎来了${season}季`;
    notice.hidden = false;
    clearTimeout(this.seasonTimer);
    this.seasonTimer = setTimeout(() => { notice.hidden = true; }, 5500);
  }
  fps(value) { $('st-fps').textContent = value == null ? '空闲' : `${value} fps`; }

  showInfo(item, path) {
    const panel = $('info');
    panel.hidden = !item;
    this.currentId = item?.id;
    if (!item) return;
    $('info-cat').textContent = item.category;
    $('info-name').textContent = item.name;
    $('info-intro').textContent = item.intro;
    $('info-id').textContent = item.id;
    $('info-path').textContent = path;
  }
}
