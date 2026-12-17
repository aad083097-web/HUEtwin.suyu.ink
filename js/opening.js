import {createGameAudio} from './echo/audio.js?v=20261216-lakefix1';

let sound;
let tipTimer;
const loadingTips = [
  '想去别处逛逛？打开地图，点选地点就能导航。',
  '想快一点穿过校园，可以借一辆共享单车。',
  '坐上校园接驳车，可以看看沿途的风景。',
  '傍晚的精工湖，适合停下来拍一张倒影。',
  '白天走进树林，偶尔能听见几声鸟鸣。',
  '想换个时间看校园？点右上角的时钟就能调整。',
];

export function startOpeningTips() {
  if (tipTimer) return;
  const tip = document.getElementById('loading-note');
  let next = 0;
  tip.textContent = loadingTips[next];
  tipTimer = setInterval(() => {
    next = (next + 1) % loadingTips.length;
    tip.textContent = loadingTips[next];
  }, 3000);
}

export function stopOpeningTips() {
  clearInterval(tipTimer);
  tipTimer = undefined;
}

export function openingAudio() {
  if (sound) return sound;
  sound = createGameAudio();
  const button = document.getElementById('opening-sound');
  const paint = () => {
    const playing = !sound.muted && sound.state === 'running';
    button.textContent = playing ? '关闭声音' : '开启声音';
    button.setAttribute('aria-pressed', String(playing));
  };
  sound.onPlaybackState(paint);
  button.hidden = false;
  button.addEventListener('click', () => {
    if (sound.muted || sound.state === 'running') sound.toggle();
    else sound.unlock();
    paint();
  });
  paint();
  if (!sound.muted) sound.unlock();
  return sound;
}

export function showOpeningError() {
  openingError('校园暂时没能打开', '请检查网络连接。');
}

export function openingError(title, detail) {
  const loading = document.getElementById('loading');
  loading.hidden = false;
  loading.dataset.error = '';
  stopOpeningTips();
  sound?.stopOpening();
  document.getElementById('opening-sound').hidden = true;
  document.getElementById('loading-sub').textContent = title;
  document.getElementById('loading-note').textContent = detail;
  for(const item of loading.querySelectorAll('[data-state="active"]')) {
    const failed=item.hasAttribute('aria-current');
    item.dataset.state=failed?'failed':'pending';
    item.removeAttribute('aria-current');
    item.querySelector('[data-step-status]').textContent=failed?'，加载失败':'，待加载';
  }
}
