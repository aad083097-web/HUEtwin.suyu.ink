// 微信内置浏览器的标题栏与工具栏是客户端原生 UI，网页没有权限关掉；
// 这里只在第一次进来时提示一条出路：用系统浏览器打开，画面就是满屏。
import { localStore } from '../preview-storage.js';
const HINT_KEY = 'echo-wechat-hint';

export function installWeChatHint() {
  if (!/MicroMessenger/i.test(navigator.userAgent || '')) return;
  let last = 0;
  try { last = Number(localStore.getItem(HINT_KEY) || 0); } catch { /* storage may be blocked */ }
  if (Number.isFinite(last) && Date.now() - last < 7 * 864e5) return;

  const box = document.createElement('div');
  box.className = 'wechat-hint';
  box.setAttribute('role', 'status');
  box.innerHTML = `
    <b>微信的上下栏去不掉</b>
    <span>那是微信自己的界面。点右上角「···」→「在浏览器打开」，画面就是满的。</span>
    <button type="button">知道了</button>`;
  document.body.appendChild(box);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try { localStore.setItem(HINT_KEY, String(Date.now())); } catch { /* storage may be blocked */ }
    box.classList.add('out');
    setTimeout(() => box.remove(), 340);
  };
  box.querySelector('button').addEventListener('click', close);
  setTimeout(close, 12000);
}
