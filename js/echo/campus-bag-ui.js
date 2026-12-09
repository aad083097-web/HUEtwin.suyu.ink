// 河工大校园背包 & 小卖部交互界面（支持装备/美食/活动装备/漂流瓶/渔获管理、物品详情查看与购买）
import {
  BAG_CATEGORIES, SHOP_ITEMS, ITEM_BY_ID, fishSellPrice,
  readBagState, writeBagState, bagTotalCount,
} from './campus-bag.mjs';
import { fishTypes } from './fish-catalog.mjs';
import { uiIcon } from './ui-icons.mjs';

const catLabel = id => BAG_CATEGORIES.find(c => c.id === id)?.label || '其他';

export function createCampusBag({ wallet, life, activities, say, persist, onChange, isNearShopStall, navigateToShopStall, jumpToShopStall }) {
  let state = readBagState();
  let tab = 'items';      // 'items' | 'fish' | 'bottles' | 'shop'
  let shopCat = 'all';    // 'all' | 'gear' | 'food' | 'activity' | 'bottle'
  let selected = null;    // { kind: 'item' | 'fish', id: string }

  const save = () => {
    writeBagState(state);
    onChange?.();
  };

  function count() {
    return bagTotalCount(state, life?.data?.fish);
  }

  function buyItem(itemId) {
    if (typeof isNearShopStall === 'function' && !isNearShopStall()) {
      say('请先前往南门或操场的小吃车小卖部摊位前再购买商品！');
      return false;
    }
    const item = ITEM_BY_ID[itemId];
    if (!item) return false;
    if (item.permanent && state.items[itemId] > 0) {
      say(`你已经拥有永久装备「${item.name}」啦！`);
      return false;
    }
    const coins = wallet?.data?.coins ?? 0;
    if (coins < item.price) {
      say(`校园币不足（需要 ${item.price} 币，当前 ${coins} 币；可以去钓鱼卖鱼、打卡或参加操场活动赚取！）`);
      return false;
    }
    wallet.data.coins -= item.price;
    state.items[itemId] = (state.items[itemId] || 0) + 1;
    if (item.permanent && !state.equipped.includes(itemId)) {
      state.equipped.push(itemId);
    }
    save();
    persist?.();
    say(`购买成功！「${item.name}」已放入背包${item.permanent ? '并自动装备' : ''}`);
    return true;
  }

  function toggleEquip(itemId) {
    const item = ITEM_BY_ID[itemId];
    if (!item?.permanent || !(state.items[itemId] > 0)) return false;
    const idx = state.equipped.indexOf(itemId);
    if (idx >= 0) {
      state.equipped.splice(idx, 1);
      save();
      say(`已卸下「${item.name}」`);
    } else {
      state.equipped.push(itemId);
      save();
      say(`已装备「${item.name}」`);
    }
    return true;
  }

  function useItem(itemId, { closeDialog } = {}) {
    const item = ITEM_BY_ID[itemId];
    if (!item || !(state.items[itemId] > 0)) return false;
    if (item.permanent) return toggleEquip(itemId);

    if (item.effect === 'use-bottle') {
      // 漂流瓶需要在输入留言后消耗
      return 'open-bottle-composer';
    }

    state.items[itemId] -= 1;
    if (state.items[itemId] <= 0) delete state.items[itemId];
    save();

    if (item.buff) {
      activities?.activateBuff?.(item.buff);
      say(`享用了「${item.name}」· ${item.summary}`);
    } else if (item.effect === 'use-confetti') {
      closeDialog?.();
      activities?.celebrateHere?.(false);
      say('挥动舞美荧光应援棒，多巴胺彩纸礼花已绽放！');
    } else if (item.effect === 'use-balloon') {
      closeDialog?.();
      activities?.celebrateHere?.(true);
      say('放飞青春彩色气球束，现场氛围拉满！');
    } else {
      activities?.celebrateHere?.(false);
      say(`使用了「${item.name}」，心情值 UP！`);
    }
    return true;
  }

  function sellFish(fishType, sellAll = false) {
    const rec = life?.data?.fish?.[fishType.id];
    if (!rec || !(rec.count > 0)) return false;
    const qty = sellAll ? rec.count : 1;
    const earn = fishSellPrice(fishType) * qty;
    rec.count -= qty;
    if (wallet?.data) wallet.data.coins = (wallet.data.coins || 0) + earn;
    save();
    persist?.();
    say(`出售 ${qty} 条「${fishType.name}」，获得 +${earn} 校园币`);
    return true;
  }

  function renderDetail(detailBox, ctx, rerender) {
    if (!selected) {
      detailBox.innerHTML = `<div class="ebag-detail-empty">
        <p>点击左侧任意物品或鱼类，查看详细属性与操作</p>
        <small>在「校园小卖部」可购买装备、美食、好友礼物、活动道具和漂流瓶；在「钓到的鱼」可将渔获出售换校园币。</small>
      </div>`;
      return;
    }

    if (selected.kind === 'fish') {
      const ft = fishTypes.find(f => f.id === selected.id);
      const rec = life?.data?.fish?.[selected.id];
      if (!ft || !rec || !(rec.count > 0)) {
        selected = null;
        renderDetail(detailBox, ctx, rerender);
        return;
      }
      const price = fishSellPrice(ft);
      const colorHex = '#' + ft.color.toString(16).padStart(6, '0');
      detailBox.innerHTML = `
        <div class="ebag-detail-card">
          <div class="ebd-head">
            <span class="ebd-icon" style="background:${colorHex}26;border-color:${colorHex}">${uiIcon('fish', 'ui-ico lg')}</span>
            <div><strong>${ft.name}</strong><small>精工湖渔获 · 背包 ×${rec.count}</small></div>
          </div>
          <p class="ebd-meta">栖息地：${ft.habitat || '精工湖水域'} · 历史累计钓获 ${rec.caught || rec.count} 条</p>
          <p class="ebd-desc">${ft.detail || '在精工湖畔亲手钓上来的鲜活校园鱼类。'}</p>
          <p class="ebd-price">${uiIcon('coin')} 收购参考价：<b>${price} 校园币 / 条</b></p>
          <div class="ebd-actions">
            <button type="button" class="echo-primary" data-sell-one>出售 1 条 (+${price} 币)</button>
            ${rec.count > 1 ? `<button type="button" data-sell-all>全部出售 (+${price * rec.count} 币)</button>` : ''}
          </div>
        </div>`;
      detailBox.querySelector('[data-sell-one]').onclick = () => { sellFish(ft, false); rerender(); };
      detailBox.querySelector('[data-sell-all]')?.addEventListener('click', () => { sellFish(ft, true); rerender(); });
      return;
    }

    const item = ITEM_BY_ID[selected.id];
    if (!item) return;
    const owned = state.items[item.id] || 0;
    const equipped = state.equipped.includes(item.id);
    const inShop = tab === 'shop';
    const atShop = typeof isNearShopStall === 'function' ? Boolean(isNearShopStall()) : true;

    detailBox.innerHTML = `
      <div class="ebag-detail-card">
        <div class="ebd-head">
          <span class="ebd-icon">${uiIcon(item.icon, 'ui-ico lg')}</span>
          <div>
            <strong>${item.name}</strong>
            <small>${catLabel(item.category)} · ${item.rarity}${item.permanent ? ' · 永久装备' : ' · 消耗品'}</small>
          </div>
        </div>
        <p class="ebd-meta">背包持有：<b>${owned}</b>${equipped ? ' · <span class="ebd-eq">已装备</span>' : ''} · 售价：<b>${item.price} 币</b></p>
        <p class="ebd-desc">${item.detail}</p>
        <div class="ebd-composer" data-composer hidden>
          <input type="text" maxlength="80" placeholder="写下想投入精工湖的青春留言（最多 80 字）…" data-btext>
          <button type="button" class="echo-primary" data-bsend>投入精工湖</button>
        </div>
        <div class="ebd-actions">
          ${inShop
            ? (item.permanent && owned > 0
              ? `<button type="button" class="echo-primary" disabled>已拥有该装备</button>`
              : atShop
                ? `<button type="button" class="echo-primary" data-buy>${uiIcon('shop')} 购买（${item.price} 币）</button>`
                : `<button type="button" class="echo-primary" data-jump-shop>${uiIcon('pin')} 前往摊位购买</button>`)
            : owned > 0
              ? (item.permanent
                ? `<button type="button" class="echo-primary" data-equip>${equipped ? '卸下装备' : `${uiIcon('sparkles')} 立即装备`}</button>`
                : item.category === 'gift'
                  ? `<button type="button" class="echo-primary" data-gift-hint>${uiIcon('gift')} 去好友列表送礼（+${item.affinity} 好感）</button>`
                  : `<button type="button" class="echo-primary" data-use>${item.effect === 'use-bottle' ? `${uiIcon('pen')} 写信投入精工湖` : `${uiIcon('zap')} 立即使用`}</button>`)
              : `<button type="button" data-goto-shop>去小卖部补货</button>`
          }
        </div>
      </div>`;

    detailBox.querySelector('[data-buy]')?.addEventListener('click', () => { buyItem(item.id); rerender(); });
    detailBox.querySelector('[data-jump-shop]')?.addEventListener('click', () => {
      ctx.closeDialog?.();
      jumpToShopStall?.();
    });
    detailBox.querySelector('[data-equip]')?.addEventListener('click', () => { toggleEquip(item.id); rerender(); });
    detailBox.querySelector('[data-gift-hint]')?.addEventListener('click', () => {
      ctx.closeDialog?.();
      say(`打开「好友」面板，点击任意好友右侧「送礼」即可送出「${item.name}」（+${item.affinity} 好感度）`);
    });
    detailBox.querySelector('[data-goto-shop]')?.addEventListener('click', () => { tab = 'shop'; shopCat = item.category; rerender(); });
    detailBox.querySelector('[data-use]')?.addEventListener('click', () => {
      const res = useItem(item.id, ctx);
      if (res === 'open-bottle-composer') {
        const comp = detailBox.querySelector('[data-composer]');
        comp.hidden = false;
        comp.querySelector('[data-btext]').focus();
      } else {
        rerender();
      }
    });
    detailBox.querySelector('[data-bsend]')?.addEventListener('click', () => {
      const text = detailBox.querySelector('[data-btext]').value.trim();
      if (!text) return say('先写下一句想说的话吧~');
      if (activities?.throwBottle?.(text, item.bottleTag || '青春')) {
        state.items[item.id] -= 1;
        if (state.items[item.id] <= 0) delete state.items[item.id];
        save();
        rerender();
      }
    });
  }

  function render(container, ctx = {}) {
    const coins = wallet?.data?.coins ?? 0;
    const stockFish = fishTypes.filter(f => (life?.data?.fish?.[f.id]?.count || 0) > 0);
    const fishCount = stockFish.reduce((sum, f) => sum + life.data.fish[f.id].count, 0);
    const ownedItems = SHOP_ITEMS.filter(it => (state.items[it.id] || 0) > 0);
    const bottles = activities?.getBottles?.() || { mine: [], found: [] };

    const topBar = document.createElement('div');
    topBar.className = 'ebag-topbar';
    topBar.innerHTML = `
      <div class="ebag-wallet-pill">${uiIcon('coin')} 校园币 <b>${coins}</b></div>
      <div class="ebag-tabs">
        <button type="button" data-tab="items" class="${tab === 'items' ? 'is-on' : ''}">${uiIcon('bag')} 物品 (${ownedItems.length})</button>
        <button type="button" data-tab="fish" class="${tab === 'fish' ? 'is-on' : ''}">${uiIcon('fish')} 渔获 (${fishCount})</button>
        <button type="button" data-tab="bottles" class="${tab === 'bottles' ? 'is-on' : ''}">${uiIcon('bottle')} 漂流瓶 (${bottles.mine.length + bottles.found.length})</button>
        <button type="button" data-tab="shop" class="${tab === 'shop' ? 'is-on' : ''}">${uiIcon('shop')} 小卖部</button>
      </div>`;
    topBar.querySelectorAll('[data-tab]').forEach(btn => {
      btn.onclick = () => { tab = btn.dataset.tab; selected = null; render(container, ctx); };
    });

    const split = document.createElement('div');
    split.className = 'ebag-layout';
    const left = document.createElement('div');
    left.className = 'ebag-list-pane';
    const right = document.createElement('aside');
    right.className = 'ebag-detail-pane';

    const rerender = () => render(container, ctx);

    if (tab === 'items') {
      if (!ownedItems.length) {
        left.innerHTML = `<div class="ebag-empty"><p>背包还是空的~</p><button type="button" class="echo-primary" data-go-shop>去校园小卖部逛逛</button></div>`;
        left.querySelector('[data-go-shop]').onclick = () => { tab = 'shop'; rerender(); };
      } else {
        const grid = document.createElement('div');
        grid.className = 'ebag-grid';
        for (const it of ownedItems) {
          const n = state.items[it.id];
          const eq = state.equipped.includes(it.id);
          const card = document.createElement('button');
          card.type = 'button';
          card.className = `ebag-slot ${selected?.kind === 'item' && selected?.id === it.id ? 'is-selected' : ''} ${eq ? 'is-equipped' : ''}`;
          card.innerHTML = `<span class="ebs-ico">${uiIcon(it.icon, 'ui-ico md')}</span><strong>${it.name}</strong><em>${eq ? '已装备' : `×${n}`}</em>`;
          card.onclick = () => { selected = { kind: 'item', id: it.id }; rerender(); };
          grid.append(card);
        }
        left.append(grid);
      }
    } else if (tab === 'fish') {
      const bar = document.createElement('div');
      bar.className = 'ebag-subbar';
      bar.innerHTML = `<span>精工湖渔获共 <b>${fishCount}</b> 条</span><div><button type="button" data-dex>鱼类图鉴</button><button type="button" data-fish>去垂钓</button></div>`;
      bar.querySelector('[data-dex]').onclick = () => ctx.openFishDex?.();
      bar.querySelector('[data-fish]').onclick = () => ctx.goFish?.();
      left.append(bar);
      if (!stockFish.length) {
        left.insertAdjacentHTML('beforeend', `<div class="ebag-empty"><p>还没有钓到鱼哦，去精工湖南岸抛一竿吧！</p></div>`);
      } else {
        const grid = document.createElement('div');
        grid.className = 'ebag-grid';
        for (const f of stockFish) {
          const rec = life.data.fish[f.id];
          const card = document.createElement('button');
          card.type = 'button';
          card.className = `ebag-slot ${selected?.kind === 'fish' && selected?.id === f.id ? 'is-selected' : ''}`;
          card.innerHTML = `<span class="ebs-ico">${uiIcon('fish', 'ui-ico md')}</span><strong>${f.name}</strong><em>×${rec.count} · ${fishSellPrice(f)}币</em>`;
          card.onclick = () => { selected = { kind: 'fish', id: f.id }; rerender(); };
          grid.append(card);
        }
        left.append(grid);
      }
    } else if (tab === 'bottles') {
      const bar = document.createElement('div');
      bar.className = 'ebag-subbar';
      bar.innerHTML = `<span>已投出 ${bottles.mine.length} 只 · 已捞起 ${bottles.found.length} 只</span><div><button type="button" class="echo-primary" data-pick>捞一只漂流瓶</button><button type="button" data-buy-b>买空白瓶</button></div>`;
      bar.querySelector('[data-pick]').onclick = () => { ctx.closeDialog?.(); activities?.fishUpBottle?.(false); };
      bar.querySelector('[data-buy-b]').onclick = () => { tab = 'shop'; shopCat = 'bottle'; rerender(); };
      left.append(bar);
      const allB = [
        ...bottles.mine.map(b => ({ ...b, _mine: true })),
        ...bottles.found.map(b => ({ ...b, _mine: false })),
      ];
      if (!allB.length) {
        left.insertAdjacentHTML('beforeend', `<div class="ebag-empty"><p>还没有收集到漂流瓶，去精工湖边投递或钓鱼捞一只吧！</p></div>`);
      } else {
        const list = document.createElement('div');
        list.className = 'ebag-bottle-list';
        for (const b of allB) {
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'ebag-bottle-row';
          row.innerHTML = `<span>${b._mine ? '我投出的' : '捞到的'} · #${b.tag || '青春'}</span><p>${b.text}</p><small>来自：${b.author}</small>`;
          row.onclick = () => { ctx.closeDialog?.(); activities?.showBottlePopup?.(b, false); };
          list.append(row);
        }
        left.append(list);
      }
    } else if (tab === 'shop') {
      const atShop = typeof isNearShopStall === 'function' ? Boolean(isNearShopStall()) : true;
      const gate = document.createElement('div');
      gate.className = `echo-flea-gate ${atShop ? 'is-here' : 'is-away'}`;
      gate.innerHTML = atShop
        ? `<div class="efg-text">${uiIcon('shop')} <span><strong>已在小卖部摊位前</strong> · 可直接选购装备、美食、好友礼物与漂流瓶。</span></div>`
        : `<div class="efg-text">${uiIcon('pin')} <span><strong>须前往南门或操场小吃车摊位前才能购买</strong> · 当前为商品预览模式。</span></div>
           <div class="efg-actions">
             <button type="button" class="echo-primary" data-shop-jump>${uiIcon('zap')} 快捷跳转至小卖部</button>
             <button type="button" data-shop-nav>${uiIcon('compass')} 导航前往</button>
           </div>`;
      gate.querySelector('[data-shop-jump]')?.addEventListener('click', () => { ctx.closeDialog?.(); jumpToShopStall?.(); });
      gate.querySelector('[data-shop-nav]')?.addEventListener('click', () => { ctx.closeDialog?.(); navigateToShopStall?.(); });
      left.append(gate);

      const filters = document.createElement('div');
      filters.className = 'ebag-filters';
      for (const [id, label, ico] of [['all', '全部', 'sparkles'], ...BAG_CATEGORIES.map(c => [c.id, c.label, c.icon])]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.innerHTML = `${uiIcon(ico)} <span>${label}</span>`;
        b.className = shopCat === id ? 'is-on' : '';
        b.onclick = () => { shopCat = id; rerender(); };
        filters.append(b);
      }
      left.append(filters);
      const grid = document.createElement('div');
      grid.className = 'ebag-grid';
      const list = shopCat === 'all' ? SHOP_ITEMS : SHOP_ITEMS.filter(i => i.category === shopCat);
      for (const it of list) {
        const owned = state.items[it.id] || 0;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `ebag-slot ${selected?.kind === 'item' && selected?.id === it.id ? 'is-selected' : ''}`;
        card.innerHTML = `<span class="ebs-ico">${uiIcon(it.icon, 'ui-ico md')}</span><strong>${it.name}</strong><em>${it.permanent && owned > 0 ? '已拥有' : `${it.price} 币`}</em>`;
        card.onclick = () => { selected = { kind: 'item', id: it.id }; rerender(); };
        grid.append(card);
      }
      left.append(grid);
    }

    renderDetail(right, ctx, rerender);
    split.append(left, right);
    container.replaceChildren(topBar, split);
  }

  return {
    count,
    render,
    hasEquipped: id => state.equipped.includes(id),
    openShop(category = 'all') { tab = 'shop'; shopCat = category; selected = null; },
    getItemCount: id => state.items[id] || 0,
    addItem(id, qty = 1) {
      if (!ITEM_BY_ID[id] || !(qty > 0)) return false;
      state.items[id] = (state.items[id] || 0) + Math.floor(qty);
      save();
      return true;
    },
    removeItem(id, qty = 1) {
      if (!(state.items[id] >= qty)) return false;
      state.items[id] -= Math.floor(qty);
      if (state.items[id] <= 0) delete state.items[id];
      save();
      return true;
    },
    consumeOrBuyGift(itemId) {
      const item = ITEM_BY_ID[itemId];
      if (!item || item.category !== 'gift') return { ok: false, error: '无效礼物' };
      if ((state.items[itemId] || 0) > 0) {
        state.items[itemId] -= 1;
        if (state.items[itemId] <= 0) delete state.items[itemId];
        save();
        return { ok: true, item, fromBag: true };
      }
      const coins = wallet?.data?.coins ?? 0;
      if (coins < item.price) return { ok: false, error: `校园币不足（需要 ${item.price} 币）` };
      wallet.data.coins -= item.price;
      save();
      persist?.();
      return { ok: true, item, fromBag: false };
    },
  };
}
