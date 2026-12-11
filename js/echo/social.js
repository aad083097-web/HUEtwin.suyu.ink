import { WINDOW_CLOSE_HINT } from './window-close.js';
// 校园回声 · 社交层（学生证 / 公屏 / 好友 / 私聊 / 留言板 / 公告）
// 参考像素校园的交互骨架，界面按本项目纸张风重画；不复制其代码。
import { icon } from './interface.js?v=20261212-grass2';
import { EMOTES, WORDS } from './live.js';
import { createPreview } from './appearance.js';
import { loadProfile, saveProfile } from './appearance.js';
import { AFFINITY_RULES, getAffinityTier, readAffinityMap, writeAffinityMap, applyAffinityGain } from './friend-affinity.mjs';
import { SHOP_ITEMS } from './campus-bag.mjs';
import { uiIcon } from './ui-icons.mjs';
import { checkSensitiveText } from './sensitive-words.mjs';

const GIFT_ITEMS = SHOP_ITEMS.filter(item => item.category === 'gift');

const NOTICE_KEY = 'campus-live-notice-seen';
const CHAT_LIMIT = 100;
const CHAT_PREVIEW_MS = 4000;
const WORLD_CHAT_TTL_MS = 24 * 3600 * 1000;

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const hhmm = at => new Date(at || Date.now()).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
const dayText = at => new Date(at || Date.now()).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
function formatLastSeen(online, lastSeen) {
  if (online) return '<span class="s-seen is-on"><i></i>在线</span>';
  if (!lastSeen) return '<span class="s-seen"><i></i>离线</span>';
  const diffMin = Math.max(1, Math.floor((Date.now() - lastSeen) / 60000));
  const label = diffMin < 60 ? `${diffMin}分钟前在线`
    : diffMin < 1440 ? `${Math.floor(diffMin / 60)}小时前在线`
    : `${Math.floor(diffMin / 1440)}天前在线`;
  return `<span class="s-seen"><i></i>${label}</span>`;
}

function toast(text) {
  let line = document.querySelector('.social-toast');
  if (!line) { line = document.createElement('div'); line.className = 'social-toast'; document.body.appendChild(line); }
  line.textContent = text;
  line.classList.add('on');
  clearTimeout(line._timer);
  line._timer = setTimeout(() => line.classList.remove('on'), 2600);
}

export function createSocial({
  live, onMe, canInteract = () => true,
  touchMode = matchMedia('(pointer:coarse)').matches, mobileRail, onChatNotice = () => {},
}) {
  const state = {
    you: null,
    online: 0,
    ch: 'world',
    chats: { world: [], near: [], team: [], sys: [] },
    friends: { list: [], in: [], out: [], bl: [] },
    team: { id: '', owner: '', members: [] },
    board: [],
    notices: [],
    dms: new Map(),
    unread: new Map(),
    dmWith: null,
    dmTarget: null,      // 聊天面板「个人」频道里正在看的那个人
    giftTarget: null,
    sheet: '',
    card: null,
    scenePeer: false
  };
  let bagRef = null;
  const affinityMap = readAffinityMap();
  function bumpAffinity(uid, delta, kind, friendDisplay) {
    if (!uid || !(delta > 0)) return null;
    const res = applyAffinityGain(affinityMap, uid, delta, kind);
    if (res.added > 0) {
      writeAffinityMap(affinityMap);
      if (res.upgraded) {
        toast(`🎉 与「${friendDisplay || friendName(uid)}」友情升级为「${res.upgraded.to}」！`);
      }
      if (state.sheet === 'friends') paintFriends();
    }
    return res;
  }
  const profile = () => live.profile || loadProfile();

  // ---------------- 骨架 ----------------
  const root = document.createElement('div');
  root.id = 'social-ui';
  root.dataset.world = 'personal';
  root.innerHTML = `
    <section class="social-chat" data-open="0" aria-label="聊天">
      <button type="button" class="social-fold" data-act="fold" aria-controls="social-chat-body">
        ${icon('chat')}<strong>聊天</strong><span class="social-fold-arrow" aria-hidden="true">▾</span>
        <span class="social-online"><i></i><b data-online>0</b> 人在线</span>
      </button>
      <button type="button" class="social-mobile-fold" data-act="fold" aria-controls="social-chat-body">
        <span class="social-mobile-icon">${icon('chat')}</span><span>聊天</span><em class="social-chat-dot" data-badge="summary" aria-hidden="true" hidden></em>
        <span class="social-chat-preview" aria-hidden="true">
          <strong data-preview-source></strong><span data-preview-text></span>
        </span>
      </button>
      <div class="social-chat-body" id="social-chat-body">
        <div class="social-tabs">
          <button type="button" data-ch="world" class="on">世界</button>
          <button type="button" data-ch="near">附近</button>
          <button type="button" data-ch="team">队伍</button>
          <button type="button" data-ch="dm">个人<em data-badge="dm" hidden></em></button>
          <button type="button" data-ch="sys">系统</button>
          <button type="button" data-panel="notice" class="social-tab-notice" aria-keyshortcuts="9" title="公告（9）">公告<em data-badge="notice" hidden></em></button>
          <span class="social-online social-mobile-online"><i></i><b data-online>0</b> 人在线</span>
        </div>
        <div class="social-log" data-log></div>
        <form class="social-say" data-say>
          <input maxlength="80" placeholder="对世界说点什么…（/w 世界 /n 附近）" autocomplete="off" />
          <button type="submit">发送</button>
        </form>
      </div>
    </section>
    <div class="social-sheet" hidden><div class="social-card" role="dialog" aria-modal="true"></div></div>`;
  if (mobileRail) {
    mobileRail.before(root);
    root.append(mobileRail);
    mobileRail.insertBefore(root.querySelector('.social-chat'),mobileRail.querySelector('.story-tools'));
  } else document.body.appendChild(root);

  // 左上角个人信息：塞进现有的校名牌子
  const mark = document.querySelector('.echo-mark');
  let chip = null;
  if (mark) {
    chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'social-me';
    chip.title = onMe ? '我的校园（0）' : '我的学生证（0）';
    chip.setAttribute('aria-keyshortcuts','0');
    mark.appendChild(chip);
  }
  function paintChip() {
    if (!chip) return;
    const p = profile();
    const you = state.you || {};
    const portrait=p.name&&p.name!=='路过的'?esc(p.name.slice(0,1)):icon('avatar');
    chip.innerHTML = `<i aria-hidden="true">${portrait}</i>
      <span><b>${esc(p.name || '路过的')}</b><small>${esc(p.college || '未填写')} · ${esc(p.major || '未填写')}</small></span>`;
    chip.dataset.no = you.no || '';
  }
  paintChip();

  const $ = selector => root.querySelector(selector);
  const log = $('[data-log]');
  const say = $('[data-say]');
  const input = say.querySelector('input');
  const chat = $('.social-chat');
  const desktopFold = $('.social-fold');
  const mobileFold = $('.social-mobile-fold');
  desktopFold.addEventListener('keydown', event => {
    if (event.code === 'Space') event.stopPropagation();
  });
  let chatTimer;
  let previewChannel;

  function hideChatPreview() {
    clearTimeout(chatTimer);
    delete mobileFold.dataset.preview;
    mobileFold.setAttribute('aria-label',chat.dataset.open==='1'?'收起聊天':'展开聊天');
  }

  function setChatOpen(open) {
    hideChatPreview();
    chat.dataset.open = open ? '1' : '0';
    const label = open ? '收起聊天' : '展开聊天';
    desktopFold.querySelector('.social-fold-arrow').textContent = open ? '▾' : '▴';
    desktopFold.title = label;
    for (const button of [desktopFold, mobileFold]) {
      button.setAttribute('aria-expanded', String(open));
      button.setAttribute('aria-label', label);
    }
    if (open && previewChannel) setChannel(previewChannel);
    previewChannel = undefined;
  }

  function showChatPreview(ch, entry) {
    if (!touchMode || entry.self || document.hidden || state.sheet || chat.dataset.open === '1') return;
    previewChannel = ch;
    $('[data-preview-source]').textContent = chNames[ch] + ' · ' + entry.name;
    $('[data-preview-text]').textContent = entry.text;
    mobileFold.dataset.preview = '1';
    mobileFold.setAttribute('aria-label','展开聊天，'+entry.name+'：'+entry.text);
    clearTimeout(chatTimer);
    chatTimer = setTimeout(hideChatPreview, CHAT_PREVIEW_MS);
    onChatNotice();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hideChatPreview();
  });

  function setOnline(count) {
    state.online = Math.max(0, count);
    for (const node of root.querySelectorAll('[data-online]')) node.textContent = state.online;
  }

  // ---------------- 聊天 ----------------
  function push(ch, entry) {
    const list = state.chats[ch];
    list.push(entry);
    if (list.length > CHAT_LIMIT) list.splice(0, list.length - CHAT_LIMIT);
    if (ch === state.ch) paintChat();
  }

  function friendName(uid) {
    const item = [...state.friends.list, ...state.friends.in, ...state.friends.out].find(f => f.uid === uid);
    return (item && item.name) || '好友';
  }

  function paintChat() {
    if (state.ch === 'dm') { paintDmChannel(); return; }
    if (state.ch === 'world') {
      const cutoff = Date.now() - WORLD_CHAT_TTL_MS;
      state.chats.world = state.chats.world.filter(line => (line.at || 0) >= cutoff);
    }
    const list = state.chats[state.ch];
    log.innerHTML = list.length
      ? list.map(line => `<p class="social-line${line.self ? ' self' : ''}">
          <time>${hhmm(line.at)}</time>
          <button type="button" class="who" data-uid="${esc(line.uid || '')}" data-name="${esc(line.name)}">${esc(line.name)}</button>
          <span>${esc(line.text)}</span></p>`).join('')
      : `<p class="social-empty">${state.ch === 'near' ? '附近还没有人说话'
        : state.ch === 'team' ? (state.team.id ? '队伍里还没人说话' : '还没有组队。在「个人」好友列表里拉人组队')
        : state.ch === 'sys' ? '系统消息会出现在这里' : '24 小时内还没有人说话，你先来一句'}</p>`;
    log.scrollTop = log.scrollHeight;
  }

  // 「个人」频道：默认显示好友列表（含在线状态/几分钟前在线），点击直接私聊，也可随时返回列表
  function paintDmChannel() {
    const target = state.dmTarget;
    const friendByUid = new Map(state.friends.list.map(f => [f.uid, f]));
    if (!target) {
      const allUids = [...new Set([
        ...state.friends.list.map(f => f.uid),
        ...state.dms.keys(),
        ...state.unread.keys(),
      ])];
      const rows = allUids.map(uid => {
        const f = friendByUid.get(uid);
        const list = state.dms.get(uid) || [];
        const last = list.at(-1);
        const unread = state.unread.get(uid) || 0;
        const aff = getAffinityTier((affinityMap[uid]?.score) || 0);
        return {
          uid,
          name: f?.name || friendName(uid),
          online: Boolean(f?.online),
          lastSeen: f?.lastSeen || 0,
          unread,
          last,
          tier: aff.name,
        };
      }).sort((a, b) =>
        (b.online ? 1 : 0) - (a.online ? 1 : 0)
        || b.unread - a.unread
        || (b.last?.at || 0) - (a.last?.at || 0)
        || (b.lastSeen || 0) - (a.lastSeen || 0)
      );
      const onlineCount = rows.filter(r => r.online).length;
      const reqCount = state.friends.in.length;
      log.innerHTML = `
        <div class="social-dm-bar">
          <span>好友 ${onlineCount}/${rows.length} 在线</span>
          <button type="button" data-panel="friends">${reqCount ? `好友申请 (${reqCount})` : '+ 加好友 / 管理'}</button>
        </div>
        ${rows.length ? `<ul class="social-dm-list">${rows.map(r => `
          <li><button type="button" data-dm-target="${esc(r.uid)}">
            <div class="sdm-top">
              <b>${esc(r.name)}</b>
              <i class="sdm-tier">${esc(r.tier)}</i>
              ${r.unread ? `<em>${r.unread > 99 ? '99+' : r.unread}</em>` : ''}
              ${formatLastSeen(r.online, r.lastSeen)}
            </div>
            ${r.last ? `<div class="sdm-sub"><span>${esc(r.last.text)}</span><time>${hhmm(r.last.at)}</time></div>` : ''}
          </button></li>`).join('')}</ul>`
          : '<p class="social-empty">还没有好友，点右上角「+ 加好友」或点击路过同学添加吧</p>'}`;
      return;
    }
    const f = friendByUid.get(target);
    const rows = state.dms.get(target) || [];
    log.innerHTML = `
      <div class="social-dm-head">
        <button type="button" data-dm-back aria-label="返回好友列表">‹ 返回列表</button>
        <b>${esc(f?.name || friendName(target))}</b>
        ${formatLastSeen(Boolean(f?.online), f?.lastSeen || 0)}
      </div>
      ${rows.length ? rows.map(line => `<p class="social-line${line.f === (state.you?.uid || '') ? ' self' : ''}">
        <time>${hhmm(line.at)}</time><span>${esc(line.text)}</span></p>`).join('')
        : '<p class="social-empty">还没有聊天记录，说句话打个招呼吧</p>'}`;
    log.scrollTop = log.scrollHeight;
  }

  function openDmChannel(uid) {
    if (!uid) return;
    state.dmTarget = uid;
    state.unread.delete(uid);
    paintBadges();
    live.send({ t: 'dm_hist', with: uid });
    setChannel('dm');
    input.focus({ preventScroll: true });
  }

  const chNames = { world: '世界', near: '附近', team: '队伍', dm: '个人', sys: '系统' };
  function setChannel(ch) {
    state.ch = ch;
    root.querySelectorAll('[data-ch]').forEach(button => button.classList.toggle('on', button.dataset.ch === ch));
    const noTeam = !state.team.id;
    input.placeholder = ch === 'sys' ? '系统频道只读'
      : ch === 'team' ? (noTeam ? '组队后才能用队伍频道' : '对队伍说点什么…（队友都能看到）')
      : ch === 'dm' ? (state.dmTarget ? `私聊 ${friendName(state.dmTarget)}…` : '在列表里点一位好友开始私聊')
      : `对${chNames[ch]}说点什么…（/w 世界 /n 附近）`;
    input.disabled = ch === 'sys' || (ch === 'team' && noTeam) || (ch === 'dm' && !state.dmTarget);
    say.querySelector('button').disabled = input.disabled;
    paintChat();
  }

  say.addEventListener('submit', event => {
    event.preventDefault();
    let text = input.value.trim();
    if (!text) return;
    if (state.ch === 'dm') {
      if (!state.dmTarget) { toast('先在列表里点一位好友'); return; }
      const mod = checkSensitiveText(text);
      if (!mod.ok) { toast(mod.reason); return; }
      if (!live.send({ t: 'dm', to: state.dmTarget, text })) { toast('先切到公共世界'); return; }
      bumpAffinity(state.dmTarget, AFFINITY_RULES.chatDelta, 'chat');
      input.value = '';
      return;
    }
    let ch = state.ch;
    if (text.startsWith('/w ')) { ch = 'world'; text = text.slice(3).trim(); }
    else if (text.startsWith('/n ')) { ch = 'near'; text = text.slice(3).trim(); }
    if (!text) return;
    const mod = checkSensitiveText(text);
    if (!mod.ok) { toast(mod.reason); return; }
    if (!live.send({ t: 'chat', ch, text })) { toast('先在地图下方切到公共世界'); return; }
    input.value = '';
  });

  // ---------------- 红点 ----------------
  const badges = { friends: 0, board: 0, notice: 0 };
  function bump(kind) {
    badges[kind] = (badges[kind] || 0) + 1;
    paintBadges();
  }
  function paintBadges() {
    const unread = [...state.unread.values()].reduce((a, b) => a + b, 0);
    const map = { friends: state.friends.in.length + unread, dm: unread, notice: badges.notice, board: badges.board };
    root.querySelectorAll('[data-badge]').forEach(node => {
      const key=node.dataset.badge;
      const value=key==='summary'?map.friends+map.notice+map.board:map[key]||0;
      node.hidden=!value;
      if(key!=='summary') node.textContent=value?(value>99?'99+':value):'';   // 0 就清空，别留下一个隐藏的「0」被读屏念出来
    });
  }

  // ---------------- 面板骨架 ----------------
  const sheet = $('.social-sheet');
  const card = $('.social-card');
  let preview = null;
  function closeSheet() {
    sheet.hidden = true;
    state.sheet = '';
    card.innerHTML = '';
    preview?.dispose?.();
    preview = null;
  }
  function openSheet(name) {
    hideChatPreview();
    state.sheet = name;
    sheet.hidden = false;
    if (name === 'friends') paintFriends();
    if (name === 'gift') paintGift();
    else if (name === 'board') { live.send({ t: 'board', op: 'get' }); paintBoard(); }
    else if (name === 'notice') { live.send({ t: 'notice', op: 'get' }); paintNotices(); }
    else if (name === 'me') paintMe();
    else if (name === 'dm') paintDm();
    else if (name === 'player') paintPlayer();
  }
  sheet.addEventListener('click', event => { if (event.target === sheet) closeSheet(); });
  card.addEventListener('click', event => {
    const close = event.target.closest('[data-close]');
    if (close) { closeSheet(); return; }
    const tab = event.target.closest('[data-ftab]');
    if (tab) { card.dataset.tab = tab.dataset.ftab; paintFriends(); return; }
    const act = event.target.closest('[data-act]');
    if (act) handleAction(act);
  });

  function header(title, extra = '') {
    return `<header class="social-card-head"><h2>${esc(title)}</h2>${extra}<button type="button" class="social-x" data-close aria-label="关闭" aria-keyshortcuts="Space Escape">×${WINDOW_CLOSE_HINT}</button></header>`;
  }

  // ---------------- 学生证 ----------------
  function paintMe() {
    const p = profile();
    const you = state.you || {};
    const ach = document.querySelector('#echo-task-action') ? '' : '';
    card.className = 'social-card student';
    card.dataset.tab = 'card';
    card.innerHTML = `
      <div class="sc-band"><span>河北工程大学</span><strong>学生证</strong><em>${esc(you.title || '新生')}</em></div>
      <div class="sc-main">
        <div class="sc-photo"><canvas></canvas></div>
        <dl>
          <dt>姓名</dt><dd>${esc(p.name)}</dd>
          <dt>学院</dt><dd>${esc(p.college || '未填写')}</dd>
          <dt>专业</dt><dd>${esc(p.major || '未填写')}</dd>
          <dt>校园号</dt><dd>${esc(you.no || '未同步')}</dd>
        </dl>
      </div>
      <p class="sc-quote">“${esc(p.quote || '今天也要加油')}”</p>
      <footer class="sc-foot"><span>${root.dataset.world==='public'?`在线 ${state.online} 人`:'个人世界'}</span><span>入学 ${new Date().getFullYear()}</span></footer>
      <div class="sc-actions">
        <button type="button" data-act="edit">修改资料</button>
        <button type="button" data-act="skin">换个形象</button>
        <button type="button" class="primary" data-close>关闭</button>
      </div>`;
    const canvasNode = card.querySelector('.sc-photo canvas');
    preview?.dispose?.();
    preview = createPreview(canvasNode);
    preview.show(p.model);
  }

  function paintEdit() {
    const p = profile();
    card.className = 'social-card';
    card.dataset.tab = 'edit';
    card.innerHTML = `${header('修改资料')}
      <div class="social-form">
        <label>姓名<input name="name" maxlength="10" value="${esc(p.name)}"></label>
        <label>学院<input name="college" maxlength="12" value="${esc(p.college || '')}"></label>
        <label>专业<input name="major" maxlength="14" value="${esc(p.major || '')}"></label>
        <label>签名<input name="quote" maxlength="24" value="${esc(p.quote || '')}" placeholder="一句话介绍自己"></label>
      </div>
      <div class="sc-actions"><button type="button" data-act="save">保存</button><button type="button" data-close>取消</button></div>`;
  }

  // ---------------- 队伍 ----------------
  const TEAM_LIMIT = 4;
  const inTeam = uid => Boolean(uid) && state.team.members.some(member => member.uid === uid);
  function teamBar() {
    const team = state.team;
    if (!team.id) {
      return `<div class="social-team quiet"><b>队伍</b><span>点好友右侧「组队」拉人，最多 ${TEAM_LIMIT} 人。队友位置会画在小地图上</span></div>`;
    }
    const avatars = team.members.map(member =>
      `<i class="${member.online ? 'on' : ''}" aria-hidden="true">${esc((member.name || '?').slice(0, 1))}</i>`).join('');
    const mixer = state.you?.uid === team.owner ? '队长是你' : '队长 ' + esc((team.members.find(m => m.uid === team.owner) || {}).name || '');
    return `<div class="social-team">
      <b>队伍 ${team.members.length}/${TEAM_LIMIT}</b>
      <span class="members">${avatars}</span>
      <span class="names">${team.members.map(m => esc(m.name)).join('、')}<small>${mixer}</small></span>
      <button type="button" class="ghost" data-act="team-leave">退出</button>
    </div>`;
  }

  // ---------------- 好友 ----------------
  function paintFriends() {
    const tab = ['list', 'in', 'out', 'bl'].includes(card.dataset.tab) ? card.dataset.tab : 'list';
    card.className = 'social-card wide';
    card.dataset.tab = tab;
    const f = state.friends;
    const rows = (list, kind) => list.length ? list.map(item => {
      const aff = kind === 'list' ? getAffinityTier(affinityMap[item.uid]?.points || 0) : null;
      const affHtml = aff
        ? `<span class="friend-affinity" style="--aff:${aff.color}"><b>${aff.name}</b> ${aff.points}${aff.nextMin ? '/' + aff.nextMin : ' MAX'}</span>`
        : '';
      return `
      <li class="friend-row">
        <i class="dot${item.online ? ' on' : ''}"></i>
        <button type="button" class="friend-name" data-act="player" data-uid="${esc(item.uid)}" data-name="${esc(item.name)}">
          ${esc(item.name)}${affHtml}<small>${esc(item.no ? `校园号 ${item.no}` : '')}${item.title ? ` · ${esc(item.title)}` : ''}</small>
        </button>
        ${kind === 'list' ? `${inTeam(item.uid)
          ? '<span class="wait">同队</span>'
          : `<button type="button" data-act="team" data-uid="${esc(item.uid)}">组队</button>`}<button type="button" data-act="gift" data-uid="${esc(item.uid)}">送礼</button><button type="button" data-act="dm" data-uid="${esc(item.uid)}">私聊</button><button type="button" class="ghost" data-act="del" data-uid="${esc(item.uid)}">删除</button>` : ''}
        ${kind === 'in' ? `<button type="button" data-act="accept" data-uid="${esc(item.uid)}">同意</button><button type="button" class="ghost" data-act="reject" data-uid="${esc(item.uid)}">拒绝</button>` : ''}
        ${kind === 'out' ? '<span class="wait">等对方确认</span>' : ''}
        ${kind === 'bl' ? `<button type="button" data-act="unblock" data-uid="${esc(item.uid)}">解除屏蔽</button>` : ''}
      </li>`;
    }).join('') : `<li class="social-empty">${kind === 'list' ? '还没有好友。点场景里的人，或输入校园号加一个' : '空'}</li>`;
    card.innerHTML = `${header('好友')}
      ${teamBar()}
      <div class="social-tabs in-card">
        <button type="button" data-ftab="list" class="${tab === 'list' ? 'on' : ''}">好友 ${f.list.length}</button>
        <button type="button" data-ftab="in" class="${tab === 'in' ? 'on' : ''}">申请 ${f.in.length}</button>
        <button type="button" data-ftab="bl" class="${tab === 'bl' ? 'on' : ''}">屏蔽 ${f.bl.length}</button>
      </div>
      <ul class="friend-list">${rows(tab === 'in' ? f.in : tab === 'bl' ? f.bl : tab === 'out' ? f.out : f.list, tab)}</ul>
      <form class="social-add" data-add>
        <input name="no" inputmode="numeric" maxlength="8" placeholder="输入对方的校园号">
        <button type="submit">加好友</button>
      </form>`;
    card.querySelector('[data-add]')?.addEventListener('submit', event => {
      event.preventDefault();
      const no = event.target.no.value.trim();
      if (!no) return;
      if (!live.send({ t: 'friend', op: 'ask', no })) { toast('先切到公共世界'); return; }
      event.target.no.value = '';
    });
  }

  // ---------------- 好友送礼 ----------------
  function paintGift() {
    const uid = state.giftTarget;
    const friend = state.friends.list.find(f => f.uid === uid) || { uid, name: friendName(uid) };
    const aff = getAffinityTier(affinityMap[uid]?.points || 0);
    card.className = 'social-card wide';
    card.innerHTML = `${header(`送礼物给 ${friend.name}`)}
      <div class="gift-aff-summary">
        <span class="friend-affinity" style="--aff:${aff.color}"><b>${aff.name}</b> ${aff.points}${aff.nextMin ? '/' + aff.nextMin : ' MAX'}</span>
        <small>${aff.nextName ? `距离「${aff.nextName}」还差 ${aff.nextMin - aff.points} 好感度` : '已达成最高友情称号「管鲍之交」！'}</small>
      </div>
      <div class="gift-picker-list">${GIFT_ITEMS.map(g => {
        const own = bagRef?.getItemCount?.(g.id) || 0;
        return `<div class="gift-picker-row">
          <span class="gp-ico">${uiIcon(g.icon, 'ui-ico md')}</span>
          <div class="gp-info"><strong>${g.name}</strong><small>+${g.affinity} 好感度 · ${own > 0 ? `背包现有 ×${own}` : `${g.price} 校园币直购`}</small></div>
          <button type="button" data-send-gift="${g.id}">${own > 0 ? `${uiIcon('gift')} 送出` : `${uiIcon('coin')} ${g.price}币送出`}</button>
        </div>`;
      }).join('')}</div>
      <div style="margin-top:10px;display:flex;justify-content:flex-end">
        <button type="button" class="ghost" data-back-friends>返回好友列表</button>
      </div>`;
    card.querySelector('[data-back-friends]')?.addEventListener('click', () => openSheet('friends'));
    card.querySelectorAll('[data-send-gift]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!bagRef) return;
        const res = bagRef.consumeOrBuyGift(btn.dataset.sendGift);
        if (!res.ok) { toast(res.error || '赠送失败'); return; }
        const gain = bumpAffinity(uid, res.item.affinity, 'gift', friend.name);
        live.send({ t: 'dm', to: uid, text: `送了你一份「${res.item.name}」（好感度 +${res.item.affinity}）` });
        toast(`已向「${friend.name}」送出「${res.item.name}」，好感度 +${gain?.added || res.item.affinity}`);
        paintGift();
      });
    });
  }

  // ---------------- 私聊 ----------------
  function paintDm() {
    const uid = state.dmWith;
    const friend = [...state.friends.list, ...state.friends.in].find(item => item.uid === uid) || { name: '好友', uid };
    const list = state.dms.get(uid) || [];
    card.className = 'social-card wide dm';
    card.innerHTML = `${header(`和 ${friend.name} 私聊`)}
      <div class="dm-log">${list.length ? list.map(line => `
        <p class="${line.f === (state.you?.uid || '') ? 'self' : ''}"><time>${hhmm(line.at)}</time><span>${esc(line.text)}</span></p>`).join('')
        : '<p class="social-empty">还没有聊天记录。私聊只对好友开放。</p>'}</div>
      <form class="social-say dm-say" data-dm>
        <input maxlength="300" placeholder="说点什么…" autocomplete="off">
        <button type="submit">发送</button>
      </form>`;
    const box = card.querySelector('.dm-log');
    box.scrollTop = box.scrollHeight;
    card.querySelector('[data-dm]').addEventListener('submit', event => {
      event.preventDefault();
      const text = event.target.querySelector('input').value.trim();
      if (!text) return;
      if (!live.send({ t: 'dm', to: uid, text })) { toast('先切到公共世界'); return; }
      bumpAffinity(uid, AFFINITY_RULES.chatDelta, 'chat', friend.name);
      event.target.querySelector('input').value = '';
    });
    live.send({ t: 'dm_hist', with: uid });
  }

  // ---------------- 别人资料卡 ----------------
  function paintPlayer() {
    const peer = state.card;
    if (!peer) return;
    const friend = state.friends.list.some(item => item.uid === peer.uid);
    card.className = 'social-card wide social-player';
    const details=[peer.college,peer.major,peer.no&&'校园号 '+peer.no]
      .filter(value=>value&&value!=='未填写').map(esc).join(' · ');
    card.innerHTML = `
      ${header(peer.name || '路过的同学')}
      <div class="social-player-info">
        ${details ? `<p>${details}</p>` : ''}
        ${peer.quote ? `<p>${esc(peer.quote)}</p>` : ''}
        <div class="sc-actions">
          ${state.scenePeer ? '<button type="button" class="primary" data-act="greet">打招呼</button>' : ''}
          ${friend && !inTeam(peer.uid) ? `<button type="button" data-act="team" data-uid="${esc(peer.uid)}">组队</button>` : ''}
          ${friend ? `<button type="button" data-act="dm" data-uid="${esc(peer.uid)}">私聊</button>`
            : `<button type="button" data-act="ask" data-uid="${esc(peer.uid)}">加好友</button>`}
        </div>
        <details class="social-player-more">
          <summary>更多</summary>
          <div class="sc-actions">
            ${state.scenePeer ? EMOTES.filter(({id})=>id!=='wave').map(({id,label})=>
              `<button type="button" data-act="emote" data-emote="${id}">${label}</button>`).join('') : ''}
            ${state.scenePeer ? WORDS.slice(0,3).map(text=>
              `<button type="button" data-act="phrase" data-text="${text}">${text}</button>`).join('') : ''}
            ${friend ? `<button type="button" data-act="del" data-uid="${esc(peer.uid)}">删除好友</button>` : ''}
            <button type="button" data-act="block" data-uid="${esc(peer.uid)}">屏蔽</button>
          </div>
        </details>
      </div>`;
  }

  // ---------------- 留言板 ----------------
  function paintBoard() {
    card.className = 'social-card wide';
    card.innerHTML = `${header('留言板')}
      <form class="social-say" data-board><input maxlength="100" placeholder="留一句话给路过的人…"><button type="submit">贴上</button></form>
      <ul class="board-list">${state.board.length ? [...state.board].reverse().map(item => `
        <li><div><b>${esc(item.name)}</b><time>${dayText(item.at)} ${hhmm(item.at)}</time></div><p>${esc(item.text)}</p></li>`).join('')
        : '<li class="social-empty">留言板还是空的</li>'}</ul>`;
    card.querySelector('[data-board]').addEventListener('submit', event => {
      event.preventDefault();
      const text = event.target.querySelector('input').value.trim();
      if (!text) return;
      if (!live.send({ t: 'board', op: 'post', text })) { toast('先切到公共世界'); return; }
      event.target.querySelector('input').value = '';
    });
  }

  // ---------------- 公告 ----------------
  function updateNoticeBadge() {
    const latest=state.notices.at(-1);
    let seen='';
    try {seen=localStorage.getItem(NOTICE_KEY)||'';} catch { /* 隐私模式 */ }
    badges.notice=latest&&String(latest.id)!==seen?1:0;
    paintBadges();
  }

  function paintNotices() {
    const latest=state.notices.at(-1);
    if(latest) {
      try {localStorage.setItem(NOTICE_KEY,String(latest.id));} catch { /* 隐私模式 */ }
    }
    badges.notice = 0;
    paintBadges();
    const list = [...state.notices].reverse();
    card.className = 'social-card wide';
    card.innerHTML = `${header('公告')}
      <ul class="notice-list">${list.length ? list.map(item => `
        <li><div><b>${esc(item.title)}</b><time>${dayText(item.at)}</time></div><p>${esc(item.text)}</p></li>`).join('')
        : '<li class="social-empty">还没有公告</li>'}</ul>`;
  }

  // ---------------- 动作分发 ----------------
  function handleAction(button) {
    const act = button.dataset.act;
    const uid = button.dataset.uid;
    if (act==='greet'||act==='emote'||act==='phrase') {
      if(!state.scenePeer||!live.online||!live.state.peers.has(state.card?.id)) {
        toast('这位同学已经离开');
        return;
      }
      if(act==='phrase') live.say(button.dataset.text);
      else live.emote(act==='greet'?'wave':button.dataset.emote);
      closeSheet();
      return;
    }
    if (act === 'edit') { paintEdit(); return; }
    if (act === 'skin') { closeSheet(); live.editProfile(); return; }
    if (act === 'save') {
      const field = name => card.querySelector(`input[name="${name}"]`)?.value.trim() || '';
      const next = {
        ...profile(),
        name: field('name') || profile().name,
        college: field('college'),
        major: field('major'),
        quote: field('quote')
      };
      const saved = saveProfile(next);
      live.setProfile(saved);
      state.you = { ...(state.you || {}), name: saved.name, college: saved.college, major: saved.major, quote: saved.quote };
      paintChip();
      closeSheet();
      toast('资料已保存');
      return;
    }
    if (act === 'ask') { live.send({ t: 'friend', op: 'ask', uid }); toast('好友申请已发出'); return; }
    if (act === 'accept') { live.send({ t: 'friend', op: 'answer', uid, accept: true }); return; }
    if (act === 'reject') { live.send({ t: 'friend', op: 'answer', uid, accept: false }); return; }
    if (act === 'del') { live.send({ t: 'friend', op: 'del', uid }); toast('已删除好友'); return; }
    if (act === 'block') { live.send({ t: 'friend', op: 'block', uid }); closeSheet(); toast('已屏蔽'); return; }
    if (act === 'unblock') { live.send({ t: 'friend', op: 'unblock', uid }); return; }
    if (act === 'team') {
      if (live.send({ t: 'team', op: 'invite', uid })) {
        bumpAffinity(uid, AFFINITY_RULES.teamDelta, 'team');
      }
      return;
    }
    if (act === 'gift') { state.giftTarget = uid; openSheet('gift'); return; }
    if (act === 'team-leave') { live.send({ t: 'team', op: 'leave' }); return; }
    if (act === 'dm') { state.dmWith = uid; state.unread.delete(uid); paintBadges(); openSheet('dm'); return; }
    if (act === 'player') {
      const friend = [...state.friends.list, ...state.friends.in, ...state.friends.bl].find(item => item.uid === uid);
      if (friend) openPlayer(friend);
      return;
    }
  }

  // ---------------- 服务器消息 ----------------
  live.on(msg => {
    if (msg.t === 'world-status') {
      root.dataset.world = msg.connected ? 'public' : 'personal';
      if (!msg.connected) {
        setOnline(0);
        hideChatPreview();
        if (state.sheet==='player'&&state.scenePeer) closeSheet();
      }
      return;
    }
    if (msg.t === 'w') {
      state.you = msg.you || null;
      setOnline(msg.online || 1);
      const cutoff = Date.now() - WORLD_CHAT_TTL_MS;
      state.chats.world = (msg.chat || [])
        .filter(line => (line.at || 0) >= cutoff)
        .map(line => ({ id: line.id || '', name: line.name, text: line.text, at: line.at, uid: '' }));
      state.notices = msg.notices || [];
      state.blog = undefined;
      paintChat(); paintChip();
      updateNoticeBadge();
      return;
    }
    if (msg.t === 'j') { setOnline(state.online + 1); return; }
    if (msg.t === 'l') { setOnline(state.online - 1); return; }
    if (msg.t === 'chat') {
      if (msg.ch !== 'world' && msg.ch !== 'near' && msg.ch !== 'team') return;
      const entry = { id: msg.id || '', name: msg.from?.name || '路过的', text: msg.text, at: msg.at, uid: msg.from?.uid, self: msg.from?.uid === state.you?.uid };
      push(msg.ch, entry);
      showChatPreview(msg.ch, entry);
      return;
    }
    if (msg.t === 'chat_delete') {
      const dead = new Set(Array.isArray(msg.ids) ? msg.ids : []);
      if (dead.size) {
        state.chats.world = state.chats.world.filter(line => !line.id || !dead.has(line.id));
        if (state.ch === 'world') paintChat();
      }
      return;
    }
    if (msg.t === 'friends') {
      state.friends = { list: msg.list || [], in: msg.in || [], out: msg.out || [], bl: msg.bl || [] };
      paintBadges();
      if (state.sheet === 'friends') paintFriends();
      if (state.ch === 'dm') paintChat();
      return;
    }
    if (msg.t === 'team') {
      state.team = msg.id
        ? { id: msg.id, owner: msg.owner || '', members: msg.members || [] }
        : { id: '', owner: '', members: [] };
      if (state.sheet === 'friends') paintFriends();
      if (state.ch === 'team') setChannel('team');   // 队伍解散/变动后占位符和可用状态要跟着变
      return;
    }
    if (msg.t === 'dm') {
      const other = msg.with;
      const list = state.dms.get(other) || [];
      list.push({ f: msg.from?.uid || '', text: msg.text, at: msg.at });
      state.dms.set(other, list);
      if (state.sheet === 'dm' && state.dmWith === other) paintDm();
      if (state.ch === 'dm' && state.dmTarget === other) { paintChat(); return; }
      if (state.ch === 'dm' && !state.dmTarget) { paintChat(); if (!msg.self) toast(`${msg.from?.name || '好友'}：${msg.text}`); return; }
      if (!msg.self) { state.unread.set(other, (state.unread.get(other) || 0) + 1); paintBadges(); toast(`${msg.from?.name || '好友'}：${msg.text}`); }
      return;
    }
    if (msg.t === 'dm_hist') {
      state.dms.set(msg.with, msg.list || []);
      if (state.sheet === 'dm' && state.dmWith === msg.with) paintDm();
      if (state.ch === 'dm' && (state.dmTarget === msg.with || !state.dmTarget)) paintChat();
      return;
    }
    if (msg.t === 'board') { state.board = msg.list || []; if (state.sheet === 'board') paintBoard(); return; }
    if (msg.t === 'notice') { state.notices = msg.list || []; if (state.sheet === 'notice') paintNotices(); else updateNoticeBadge(); return; }
    if (msg.t === 'you') { state.you = msg.you || state.you; paintChip(); return; }
    if (msg.t === 'social') { toast(msg.msg || '完成'); if (msg.badge === 'friends') bump('friends'); return; }
    if (msg.t === 'slow') { toast(msg.what === 'dm' ? '说得太快了' : msg.what === 'board' ? '留言板一分钟一条' : '慢一点，一句一句说'); }
  });

  function openPlayer(peer, scenePeer = false) {
    state.card = peer;
    state.scenePeer = scenePeer;
    openSheet('player');
    card.querySelector('[data-close]')?.focus({preventScroll:true});
  }
  function interactWithPeer(ray) {
    if (state.sheet || !canInteract()) return false;
    const peer = live.pick(ray);
    if (!peer) return false;
    openPlayer(peer,true);
    return true;
  }
  function nearbyInteractions(pose) {
    if(state.sheet||!canInteract()) return [];
    return live.nearbyPeers(pose).map(({peer,position})=>({
      id:'online-peer-'+peer.id,label:'与 '+(peer.name||'同学')+' 交流',position,
      run:()=>openPlayer(peer,true),
    }));
  }


  // ---------------- 入口 ----------------
  root.addEventListener('click', event => {
    const dmTarget = event.target.closest('[data-dm-target]');
    if (dmTarget) { openDmChannel(dmTarget.dataset.dmTarget); return; }
    if (event.target.closest('[data-dm-back]')) { state.dmTarget = null; setChannel('dm'); return; }
    const rail = event.target.closest('[data-panel]');
    if (rail) {
      const name = rail.dataset.panel;
      if (state.sheet === name && !sheet.hidden) closeSheet();
      else { badges[name] = 0; paintBadges(); openSheet(name); }
      return;
    }
    const tab = event.target.closest('[data-ch]');
    if (tab) { setChannel(tab.dataset.ch); return; }
    if (event.target.closest('[data-act="fold"]')) {
      setChatOpen(chat.dataset.open !== '1');
      return;
    }
    const who = event.target.closest('.who[data-uid]');
    if (who && who.dataset.uid) {
      const peer = live.state.peers.get([...live.state.peers.keys()].find(id => live.state.peers.get(id).uid === who.dataset.uid));
      if (peer) openPlayer(peer);
    }
  });
  const showMe=onMe||(()=>openSheet('me'));
  chip?.addEventListener('click', showMe);

  addEventListener('keydown', event => {
    if (event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||
        document.body.matches('.echo-filming,.echo-camera-photo')) return;
    if (event.target.matches?.('input,textarea')) {
      if (event.key === 'Escape') event.target.blur();
      return;
    }
    const panel={Digit7:'friends',Digit8:'board',Digit9:'notice'}[event.code];
    if((panel||event.code==='Digit0')&&!event.shiftKey&&!event.repeat&&canInteract()) {
      event.preventDefault();
      if(panel) openSheet(panel);
      else showMe();
    } else if (event.key === 'Enter' && !event.target.closest?.('button,a')) {
      event.preventDefault();
      if (chat.dataset.open !== '1') setChatOpen(true);
      input.focus();
    }
    else if (event.key === 'Escape') { if (!sheet.hidden) closeSheet(); }
  });
  sheet.addEventListener('keydown', event => { if (event.key === 'Escape') closeSheet(); });

  // 初始状态
  setChannel('world');
  paintBadges();
  setChatOpen(false);

  return {
    state,
    open: openSheet,
    close: closeSheet,
    toast,
    interactWithPeer,
    nearbyInteractions,
    attachBag(bag) { bagRef = bag; },
    pushSystem(text) { push('sys', { name: '系统', text, at: Date.now() }); }
  };
}
