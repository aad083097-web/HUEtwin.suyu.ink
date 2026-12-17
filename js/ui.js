import { WORLD_EPOCH, seasonProgress } from './campus-clock.mjs';
import { startOpeningTips, stopOpeningTips } from './opening.js?v=20261216-lakefix1';

const yearFormat = new Intl.DateTimeFormat('zh-CN', { year:'numeric', timeZone:'Asia/Shanghai' });
const $ = id => document.getElementById(id);

const openingStatus = ['正在启动游戏引擎','读取并解码校园模型','布置校园环境','准备画面与材质','准备入校'];

export class UI {
  showLoading(mode) {
    const loading=$('loading');
    loading.hidden=false;
    startOpeningTips();
    if (mode) loading.querySelector('li:last-child [data-step-label]').textContent=mode==='play'?'角色、任务与首帧':'地图与首帧';
  }
  stage(index, parallelRow) {
    const loading=$('loading');
    if (Number(loading.dataset.stage??0)>index) return;
    loading.dataset.stage=index;
    $('loading-text').textContent=openingStatus[index]||'加载完成';
    [...loading.querySelectorAll('.opening-checklist li')].forEach((item,row)=>{
      const active=row===index||row===parallelRow;
      const state=row<index?'done':active?'active':'pending';
      if(row===index) item.setAttribute('aria-current','step');
      else item.removeAttribute('aria-current');
      if(item.dataset.state===state) return;
      item.dataset.state=state;
      item.querySelector('[data-step-status]').textContent=state==='done'?'，已完成':state==='active'?'，加载中':'，待加载';
    });
  }
  modelProgress({ loaded,total,cached=0 }) {
    const mb=value=>(value/1048576).toFixed(1);
    $('loading-text').textContent=cached===total
      ? '已读取本机模型缓存'
      : mb(loaded)+' / '+mb(total)+' MB'+(cached?' · 已复用 '+mb(cached)+' MB':'');
  }
  finishLoading() {
    const loading=$('loading');
    this.stage(openingStatus.length);
    loading.dataset.ready='';
    $('loading-sub').textContent='校园已就绪';
    if(matchMedia('(prefers-reduced-motion: reduce)').matches) {this.hideLoading();return;}
    setTimeout(()=>{
      loading.dataset.leaving='';
      setTimeout(()=>this.hideLoading(),240);
    },280);
  }
  sceneBusy(text) {
    const status=$('scene-busy');
    if (!status) return;
    if (text) status.textContent=text;
    status.hidden=!text;
  }
  hideLoading() {
    stopOpeningTips();
    $('loading').hidden=true;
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

  worldTime(label, season, weather, drill, day, storyDate) {
    const clock = $('echo-clock');
    if (!clock) return;
    const snapshot = `${label}|${season}|${weather}|${drill}|${day}|${storyDate}`;
    if (snapshot === this.lastClock) return;
    this.lastClock = snapshot;
    clock.textContent = label;
    $('echo-season').hidden=Boolean(storyDate);
    if(storyDate) {
      $('echo-date').textContent=`${storyDate} · ${weather}`;
      $('echo-clock-mode').hidden=true;
      this.lastCalendarLabel=null;
      return;
    }
    const calendarLabel = `${day}|${season}|${weather}`;
    if (this.lastCalendarLabel !== calendarLabel) {
      const year = yearFormat.format(WORLD_EPOCH+(day-1)*86400000);
      const progress = seasonProgress(day);
      const { daysLeft, nextLabel } = progress;
      $('echo-date').textContent = `${year}${season || progress.label} · ${weather}`;
      $('echo-season').textContent = daysLeft === 0 ? `今夜入${nextLabel}`
        : daysLeft === 1 ? `明天入${nextLabel}` : `${daysLeft}天后入${nextLabel}`;
      $('echo-season').title = `本季第 ${progress.dayInSeason} 天，每季 10 天`;
      this.lastCalendarLabel = calendarLabel;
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
