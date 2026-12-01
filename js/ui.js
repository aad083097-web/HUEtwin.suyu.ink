import { WORLD_EPOCH } from './campus-clock.mjs';

const dateFormat = new Intl.DateTimeFormat('zh-CN', { year:'numeric',month:'long',day:'numeric',timeZone:'Asia/Shanghai' });
const $ = id => document.getElementById(id);

export class UI {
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
  hideLoading() { $('loading').hidden = true; }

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
      $('echo-date').textContent = dateFormat.format(WORLD_EPOCH+(day-1)*86400000);
      this.lastWorldDay = day;
    }
    $('echo-season').textContent = season + '季';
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
