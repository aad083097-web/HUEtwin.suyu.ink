// 河工大校园广场 UI：公告板 + 每日签到(+10币) + 全服喊话(100币) + 5大排行榜 + 图书馆南侧跳蚤集市(仅游戏物品)
import {
  BROADCAST_COST, BOARD_CHECKIN_REWARD, FLEA_MARKET_SPOT, CAMPUS_NOTICES, ABOUT_CAMPUS_ECHO,
  LEADERBOARD_TABS, buildLeaderboard, SEED_FLEA_VIRTUAL,
  sanitizePublicText, readPlazaState, writePlazaState, claimBoardCheckIn,
} from './campus-hub-data.mjs';
import { dailyOrienteeringRoute, isRealEveningShow } from './campus-activities-data.mjs';
import { ITEM_BY_ID, SHOP_ITEMS } from './campus-bag.mjs';
import { uiIcon } from './ui-icons.mjs';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayKey = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format();

export function createCampusPlaza({
  wallet, bag, activities, codex, life, live, say, persist, playerName, playerTitle,
  isNearFleaMarket, navigateToFleaMarket, jumpToFleaMarket,
}) {
  let state = readPlazaState();
  let tab = 'notice';        // 'notice' | 'rank' | 'flea'
  let rankTab = 'stamps';
  let fleaTab = 'selling';   // 'selling' | 'sold' | 'bought'

  const save = () => writePlazaState(state);

  // 顶部尊贵全服喊话大喇叭横幅
  const megaBanner = document.createElement('div');
  megaBanner.className = 'echo-megaphone-banner';
  megaBanner.hidden = true;
  document.body.append(megaBanner);
  let megaTimer = 0;

  function showMegaphoneBanner(sender, title, text) {
    megaBanner.innerHTML = `<span class="emb-tag">${uiIcon('megaphone')} 全服喊话</span><strong>${esc(sender)}${title ? ` · ${esc(title)}` : ''}</strong><span class="emb-msg">「${esc(text)}」</span>`;
    megaBanner.hidden = false;
    megaBanner.classList.remove('in');
    void megaBanner.offsetWidth;
    megaBanner.classList.add('in');
    clearTimeout(megaTimer);
    megaTimer = setTimeout(() => {
      megaBanner.classList.remove('in');
      setTimeout(() => { megaBanner.hidden = true; }, 350);
    }, 7000);
  }

  function doBroadcast(rawText) {
    const trimmed = String(rawText || '').trim();
    if (trimmed.length >= 20) {
      say('全服喊话需少于 20 字（最多 19 字）');
      return false;
    }
    const check = sanitizePublicText(trimmed, 19);
    if (!check.ok) { say(check.error); return false; }
    const coins = wallet?.data?.coins ?? 0;
    if (coins < BROADCAST_COST) {
      say(`全服喊话需要 ${BROADCAST_COST} 校园币（当前 ${coins} 币），可以先去签到、打卡或卖鱼赚币！`);
      return false;
    }
    wallet.data.coins -= BROADCAST_COST;
    state.broadcastCount += 1;
    save();
    persist?.();
    const sender = playerName?.() || '河工大同学';
    const title = playerTitle?.() || '新生';
    showMegaphoneBanner(sender, title, check.text);
    // 同步通过公共世界聊天频道广播给在线同学
    live?.send?.({ t: 'chat', ch: 'world', text: `【全服喊话】${check.text}` });
    say(`全服喊话已发送（消耗 ${BROADCAST_COST} 校园币）`);
    return true;
  }

  function getSelfScore(tabId) {
    if (tabId === 'stamps') {
      const s = activities?.stats?.() || {};
      return (s.stamps || 0) + (s.goldStamps || 0);
    }
    if (tabId === 'runs') {
      const meters = Number(codex?.data?.stats?.distance || 0);
      return Math.round(meters * 1.45);
    }
    if (tabId === 'fish') {
      return Object.values(life?.data?.fish || {}).reduce((sum, r) => sum + (r?.caught || 0), 0);
    }
    if (tabId === 'coins') return wallet?.data?.coins || 0;
    if (tabId === 'idioms') return Object.keys(codex?.data?.titles || {}).length;
    return 0;
  }

  function render(container, ctx = {}) {
    const { closeDialog } = ctx;
    const coins = wallet?.data?.coins ?? 0;
    const checkedToday = state.lastCheckInDay === todayKey();
    const rerender = () => render(container, ctx);

    const head = document.createElement('div');
    head.className = 'echo-act-tabs';
    for (const [id, label, ico] of [
      ['notice', '公告板', 'calendar'],
      ['rank', '排行榜', 'trophy'],
      ['flea', '跳蚤市场', 'shop'],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `${uiIcon(ico)} <span>${label}</span>`;
      b.className = tab === id ? 'is-on' : '';
      b.onclick = () => { tab = id; rerender(); };
      head.append(b);
    }

    const body = document.createElement('div');
    body.className = 'echo-plaza-body';

    if (tab === 'notice') {
      const daily = dailyOrienteeringRoute();
      const eveningLive = isRealEveningShow();

      // 顶部紧凑双栏：左每日签到(+10币) / 右全服喊话(100币)，手机横屏不占高度！
      const topGrid = document.createElement('div');
      topGrid.className = 'echo-plaza-top-grid';

      const checkin = document.createElement('section');
      checkin.className = 'echo-plaza-compact-card is-checkin';
      checkin.innerHTML = `
        <div class="epc-head"><strong>${uiIcon('calendar')} 每日签到</strong><span>连签 ${state.streak} 天</span></div>
        <p>${checkedToday ? `今日已领 +${BOARD_CHECKIN_REWARD} 币（累计 ${state.totalCheckIns} 天）` : `每日来公告板签到领 +${BOARD_CHECKIN_REWARD} 校园币`}</p>
        <button type="button" class="echo-primary" data-checkin ${checkedToday ? 'disabled' : ''}>${checkedToday ? `${uiIcon('check')} 今日已领` : `${uiIcon('coin')} 签到领 +${BOARD_CHECKIN_REWARD} 币`}</button>`;
      checkin.querySelector('[data-checkin]').onclick = () => {
        const res = claimBoardCheckIn(state);
        if (!res.granted) return say('今天已经在公告板签过到啦，明天再来！');
        if (wallet?.data) wallet.data.coins = (wallet.data.coins || 0) + res.reward;
        save();
        persist?.();
        activities?.celebrateHere?.(false);
        say(`公告板签到成功，获得 +${res.reward} 校园币（连签 ${res.streak} 天）`);
        rerender();
      };

      const mega = document.createElement('section');
      mega.className = 'echo-plaza-compact-card is-mega';
      mega.innerHTML = `
        <div class="epc-head"><strong>${uiIcon('megaphone')} 全服喊话</strong><span>${BROADCAST_COST} 币 / 余额 ${coins}</span></div>
        <div class="epm-form">
          <input type="text" maxlength="19" placeholder="向全校广播（<20字）…" data-mega-input>
          <button type="button" class="echo-primary" data-mega-send>发送</button>
        </div>`;
      mega.querySelector('[data-mega-send]').onclick = () => {
        const inp = mega.querySelector('[data-mega-input]');
        if (doBroadcast(inp.value)) {
          inp.value = '';
          rerender();
        }
      };
      topGrid.append(checkin, mega);
      body.append(topGrid);

      const todayActs = document.createElement('section');
      todayActs.className = 'echo-plaza-today';
      todayActs.innerHTML = `
        <h4>${uiIcon('fire')} 今日活动</h4>
        <ul>
          <li><b>${esc(daily.name)}</b>：${esc(daily.desc)}</li>
          <li><b>东/西操场灯光音乐会</b>：${eveningLive ? '<span class="ep-live">正在演出中，靠近操场即可听到</span>' : '每晚 18:30–23:00 自动开演（白天舞台旁按 F 可试演）'}</li>
        </ul>`;
      body.append(todayActs);

      const nGrid = document.createElement('div');
      nGrid.className = 'echo-act-grid';
      for (const n of CAMPUS_NOTICES) {
        const card = document.createElement('article');
        card.className = 'echo-act-card';
        card.innerHTML = `
          <div class="eac-top"><span class="eac-dot" style="background:${n.color}"></span><strong>${esc(n.title)}</strong><em class="eac-badge is-pill" style="background:${n.color}22;color:${n.color};border-color:${n.color}55">${esc(n.tag)}</em></div>
          <p>${esc(n.body)}</p>`;
        nGrid.append(card);
      }
      body.append(nGrid);

      const about = document.createElement('section');
      about.className = 'echo-plaza-about';
      about.innerHTML = `<h4>${uiIcon('book')} ${esc(ABOUT_CAMPUS_ECHO.title)}</h4>${ABOUT_CAMPUS_ECHO.lines.map(l => `<p>${esc(l)}</p>`).join('')}`;
      body.append(about);
    } else if (tab === 'rank') {
      const filters = document.createElement('div');
      filters.className = 'ebag-filters';
      for (const rt of LEADERBOARD_TABS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.innerHTML = `${uiIcon(rt.icon)} <span>${rt.label}</span>`;
        b.className = rankTab === rt.id ? 'is-on' : '';
        b.onclick = () => { rankTab = rt.id; rerender(); };
        filters.append(b);
      }
      body.append(filters);

      const curMeta = LEADERBOARD_TABS.find(t => t.id === rankTab);
      const rows = buildLeaderboard(rankTab, {
        name: playerName?.() || '你',
        title: playerTitle?.() || '新生',
        score: getSelfScore(rankTab),
      });
      const lead = document.createElement('p');
      lead.className = 'echo-act-lead';
      lead.textContent = curMeta.desc;
      body.append(lead);

      const list = document.createElement('ol');
      list.className = 'echo-rank-list';
      for (const r of rows) {
        const li = document.createElement('li');
        li.className = `echo-rank-row ${r.isSelf ? 'is-self' : ''} ${r.rank <= 3 ? 'is-top' : ''}`;
        const medal = r.rank <= 3 ? `<span class="rank-medal rank-${r.rank}">${r.rank}</span>` : `#${r.rank}`;
        const isSport = rankTab === 'runs';
        const likeKey = `sport:${r.name}`;
        const liked = state.sportLiked.includes(likeKey);
        const likeCount = (r.likes || 0) + (liked ? 1 : 0);
        li.innerHTML = `
          <span class="err-rank">${medal}</span>
          <div class="err-who"><strong>${esc(r.name)}${r.isSelf ? '（你）' : ''}</strong><small>${esc(r.title)}</small></div>
          <b class="err-score">${r.score.toLocaleString()} ${curMeta.unit}</b>
          ${isSport ? `<button type="button" class="err-like ${liked ? 'is-liked' : ''}" data-like="${esc(likeKey)}" title="点赞">${uiIcon('heart', 'ui-ico xs')}<span>${likeCount}</span></button>` : ''}`;
        li.querySelector('[data-like]')?.addEventListener('click', () => {
          if (state.sportLiked.includes(likeKey)) state.sportLiked = state.sportLiked.filter(k => k !== likeKey);
          else state.sportLiked.push(likeKey);
          save();
          rerender();
        });
        list.append(li);
      }
      body.append(list);
    } else if (tab === 'flea') {
      const atMarket = typeof isNearFleaMarket === 'function' ? Boolean(isNearFleaMarket()) : true;

      // 集市位置门禁提示：必须前往图书馆南侧集市摊位才可买卖/上架
      const gateCard = document.createElement('div');
      gateCard.className = `echo-flea-gate ${atMarket ? 'is-here' : 'is-away'}`;
      gateCard.innerHTML = atMarket
        ? `<div class="efg-text">${uiIcon('shop')} <span><strong>已抵达${esc(FLEA_MARKET_SPOT.name)}</strong> · 当前仅支持游戏内物品与道具校园币交易，可直接拍下或上架寄售。</span></div>`
        : `<div class="efg-text">${uiIcon('pin')} <span><strong>须前往${esc(FLEA_MARKET_SPOT.name)}才能交易</strong> · 跳蚤市场仅支持游戏内物品交易，走到摊位旁即可买卖与摆摊。</span></div>
           <div class="efg-actions">
             <button type="button" class="echo-primary" data-flea-jump>${uiIcon('zap')} 快捷跳转至集市</button>
             <button type="button" data-flea-nav>${uiIcon('compass')} 导航前往</button>
           </div>`;
      gateCard.querySelector('[data-flea-jump]')?.addEventListener('click', () => {
        closeDialog?.();
        jumpToFleaMarket?.();
      });
      gateCard.querySelector('[data-flea-nav]')?.addEventListener('click', () => {
        closeDialog?.();
        navigateToFleaMarket?.();
      });
      body.append(gateCard);

      // 游戏内物品校园币寄售
      const sellable = SHOP_ITEMS.filter(it => !it.permanent && (bag?.getItemCount?.(it.id) || 0) > 0);
      const post = document.createElement('details');
      post.className = 'echo-flea-post';
      post.innerHTML = `
        <summary>${uiIcon('plus')} 上架我的背包物品换校园币（可上架 ${sellable.length} 种）</summary>
        ${sellable.length ? `
        <div class="efp-grid">
          <select data-vitem>${sellable.map(it => `<option value="${it.id}">${it.name}（背包×${bag.getItemCount(it.id)} · 原价${it.price}币）</option>`).join('')}</select>
          <input type="number" min="1" max="500" value="10" placeholder="出售价（校园币）" data-vprice>
        </div>
        <button type="button" class="echo-primary" data-vpost ${atMarket ? '' : 'disabled'}>${atMarket ? '上架寄售' : '前往图书馆南侧摊位后可上架'}</button>`
          : `<p style="margin:6px 0 0;font-size:12.5px;color:#425466">背包里暂无可上架的消耗品（美食/礼物/活动道具/漂流瓶），可以先去小卖部采购。</p>`}`;
      post.querySelector('[data-vpost]')?.addEventListener('click', () => {
        if (!atMarket) return say('请先前往图书馆南侧跳蚤集市摊位再上架物品！');
        const itemId = post.querySelector('[data-vitem]').value;
        const price = Math.max(1, Math.min(500, Math.floor(Number(post.querySelector('[data-vprice]').value) || 10)));
        const item = ITEM_BY_ID[itemId];
        if (!item || !bag?.removeItem?.(itemId, 1)) return say('背包数量不足');
        state.myVirtualListings.unshift({
          id: 'my-virt-' + Date.now(), kind: 'virtual', itemId, icon: item.icon,
          title: item.name, price, qty: 1, seller: playerName?.() || '你',
          desc: item.summary, mine: true,
        });
        save(); say(`已将「${item.name}」以 ${price} 校园币上架到图书馆南侧跳蚤集市！`); rerender();
      });
      body.append(post);

      // 跳蚤市场三栏：出售中 / 我的卖出 / 我的买入
      const subTabs = document.createElement('div');
      subTabs.className = 'ebag-filters';
      const sellingList = [
        ...state.myVirtualListings,
        ...SEED_FLEA_VIRTUAL.filter(it => !state.boughtVirtualIds.includes(it.id)),
      ];
      for (const [fid, flabel] of [
        ['selling', `出售中 (${sellingList.length})`],
        ['sold', `我的卖出 (${state.myVirtualListings.length})`],
        ['bought', `我的买入 (${state.myPurchases.length})`],
      ]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = flabel;
        b.className = fleaTab === fid ? 'is-on' : '';
        b.onclick = () => { fleaTab = fid; rerender(); };
        subTabs.append(b);
      }
      body.append(subTabs);

      const grid = document.createElement('div');
      grid.className = 'echo-act-grid';
      if (fleaTab === 'bought') {
        if (!state.myPurchases.length) {
          body.insertAdjacentHTML('beforeend', '<p class="echo-act-lead">还没有买入记录，去「出售中」逛逛吧~</p>');
        } else {
          for (const it of state.myPurchases) {
            const card = document.createElement('article');
            card.className = 'echo-act-card';
            card.innerHTML = `
              <div class="eac-top">${uiIcon(it.icon || 'bag')}<strong>${esc(it.title)}</strong><em class="eac-badge is-pill">-${it.price} 币</em></div>
              <p>${esc(it.desc || '已放入你的校园背包')}</p>
              <small>卖家：${esc(it.seller || '同学')} · 已买入</small>`;
            grid.append(card);
          }
          body.append(grid);
        }
      } else {
        const listData = fleaTab === 'sold' ? state.myVirtualListings : sellingList;
        if (!listData.length) {
          body.insertAdjacentHTML('beforeend', `<p class="echo-act-lead">${fleaTab === 'sold' ? '你还没有上架中的物品，点上方「上架我的背包物品」即可摆摊。' : '当前摊位暂无在售物品。'}</p>`);
        } else {
          for (const it of listData) {
            const card = document.createElement('article');
            card.className = 'echo-act-card';
            card.innerHTML = `
              <div class="eac-top">${uiIcon(it.icon)}<strong>${esc(it.title)}</strong><em class="eac-badge is-pill">${it.price} 币</em></div>
              <p>${esc(it.desc)}</p>
              <small>摊主：${esc(it.seller)} · 剩余 ${it.qty} 件</small>
              <div class="eac-actions">
                ${it.mine
                  ? (atMarket
                    ? `<button type="button" data-cancel-v>撤回进背包</button>`
                    : `<button type="button" data-goto-market>${uiIcon('pin')} 前往摊位管理</button>`)
                  : (atMarket
                    ? `<button type="button" class="echo-primary" data-buy-v>${uiIcon('shop')} ${it.price} 币拍下</button>`
                    : `<button type="button" data-goto-market>${uiIcon('pin')} 前往集市购买</button>`)}
              </div>`;
            card.querySelector('[data-cancel-v]')?.addEventListener('click', () => {
              if (!atMarket) return say('请先前往图书馆南侧跳蚤集市摊位操作');
              state.myVirtualListings = state.myVirtualListings.filter(x => x.id !== it.id);
              bag?.addItem?.(it.itemId, 1);
              save(); say(`已撤回「${it.title}」回到背包`); rerender();
            });
            card.querySelector('[data-buy-v]')?.addEventListener('click', () => {
              if (!atMarket) return say('请先前往图书馆南侧跳蚤集市摊位再交易！');
              if ((wallet?.data?.coins ?? 0) < it.price) return say(`校园币不足（需要 ${it.price} 币）`);
              wallet.data.coins -= it.price;
              bag?.addItem?.(it.itemId, 1);
              state.boughtVirtualIds.push(it.id);
              state.myPurchases.unshift({
                id: 'buy-' + Date.now(), itemId: it.itemId, icon: it.icon,
                title: it.title, price: it.price, seller: it.seller, desc: it.desc, at: Date.now(),
              });
              save(); persist?.();
              say(`淘货成功！已用 ${it.price} 校园币买下「${it.title}」并放入背包！`);
              rerender();
            });
            card.querySelector('[data-goto-market]')?.addEventListener('click', () => {
              closeDialog?.();
              jumpToFleaMarket?.();
            });
            grid.append(card);
          }
          body.append(grid);
        }
      }
    }

    container.replaceChildren(head, body);
  }

  return {
    render,
    openTab(t) { tab = t; },
    showMegaphoneBanner,
  };
}
