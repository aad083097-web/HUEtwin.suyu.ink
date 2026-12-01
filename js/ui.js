const $ = id => document.getElementById(id);

export class UI {
  stage(text) { $('loading-sub').textContent = text; }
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

  worldTime(calendar, label, weather) {
    const day = $('echo-day');
    if (!day) return;
    const dayLabel = calendar.drill ? '夜骑演练' : `第 ${calendar.day} 天`;
    const snapshot = `${dayLabel}|${label}|${weather}`;
    if (snapshot === this.lastClock) return;
    this.lastClock = snapshot;
    day.textContent = dayLabel;
    $('echo-clock').textContent = label;
    $('echo-weather').textContent = weather;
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
