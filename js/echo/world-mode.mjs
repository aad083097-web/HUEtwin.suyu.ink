import { WINDOW_CLOSE_HINT } from './window-close.js';
// World mode is independent from the local/WeChat account that owns the save.
export function entryWorldMode(params) {
  if (params.get('online') === '1' || params.get('resume-public') === '1') return 'public';
  return params.get('world') === 'personal' ? 'personal' : 'public';
}

export function worldSwitchCopy(target, { signedIn = false, firstPublic = false, signingOut = false } = {}) {
  const publicWorld = target === 'public';
  const world = publicWorld ? '公共世界' : '个人世界';
  const load = signingOut
    ? '退出后会使用本机游客存档；微信账号进度仍归该账号，下次登录会重新载入。'
    : signedIn
    ? '继续使用当前微信账号的剧情、任务和物品进度。网络正常时，账号存档会同步；进度不会公开给其他玩家。'
    : publicWorld
      ? '首次登录可带入本机游客进度；如果该账号已有云存档，会载入已有的账号进度。'
      : '继续使用当前浏览器的游客存档，剧情、任务和物品不会因切换而清空。';
  return {
    title: signingOut ? '退出登录并切回个人世界' : '切换到'+world,
    online: publicWorld
      ? '联机开启：其他玩家可以看到你的角色、昵称和位置，可以聊天和互动。'
      : '联机关闭：不会看到其他玩家，其他玩家也看不到你。公屏、私聊等联机功能暂停。',
    progress: load,
    next: publicWorld && !signedIn ? '游客也可以进入，进度只存在这台设备；登录后同步，账号已有云存档时以云端为准。'
      : publicWorld && firstPublic ? '首次手动进入时会前往图书馆广场。' : '',
    confirm: signingOut ? '退出并进入个人世界' : '进入'+world,
  };
}

// A game-native dialog instead of a browser confirm, usable with keyboard and touch.
export function confirmWorldSwitch(target, options) {
  const copy = worldSwitchCopy(target, options);
  const dialog = document.createElement('dialog');
  dialog.className = 'echo-dialog echo-world-confirm';
  dialog.setAttribute('aria-labelledby','echo-world-title');
  dialog.setAttribute('aria-describedby','echo-world-online echo-world-progress');
  const content = document.createElement('form');
  content.method = 'dialog';
  const el = (tag, value) => {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  };
  const title = el('h2',copy.title), online = el('p',copy.online), progress = el('p',copy.progress);
  title.id='echo-world-title';online.id='echo-world-online';progress.id='echo-world-progress';
  content.append(title,online,progress);
  if(copy.next) content.append(el('p',copy.next));
  const actions = document.createElement('footer');
  const cancel = el('button','取消'), enter = el('button',copy.confirm);
  cancel.value='cancel';cancel.autofocus=true;
  cancel.setAttribute('aria-label','取消');
  cancel.setAttribute('aria-keyshortcuts','Space Escape');
  cancel.insertAdjacentHTML('beforeend',WINDOW_CLOSE_HINT);
  enter.value='confirm';enter.className='echo-primary';
  actions.append(cancel,enter);content.append(actions);
  dialog.append(content);
  document.body.append(dialog);
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>{
      const approved=dialog.returnValue==='confirm';
      dialog.remove();
      resolve(approved);
    },{once:true});
    dialog.showModal();
  });
}
