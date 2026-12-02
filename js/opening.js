import {createGameAudio} from './echo/audio.js';

let sound;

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
  openingError('校园暂时没能打开', '请检查网络后重新加载。');
}

export function openingError(title, detail) {
  const loading = document.getElementById('loading');
  loading.hidden = false;
  loading.dataset.error = '';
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
  document.getElementById('loading-retry').hidden = false;
}
