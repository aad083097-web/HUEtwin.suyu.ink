// 河工大活力校园活动系统：运行时控制器 + 青春互动弹窗 UI
import {
  CHECKIN_STAMPS, CONCERT_STAGES, isRealEveningShow, ORIENTEERING_POINTS, ORIENTEERING_ROUTES, dailyOrienteeringRoute,
  PLAYGROUND_SPOTS, CAMPUS_RUN_GATES, CAMPUS_RUN_QUIPS, SNACK_BUFFS, SEED_DRIFT_BOTTLES,
  readActivitiesState, writeActivitiesState, pickDriftBottle,
} from './campus-activities-data.mjs';
import { createActivitiesWorld } from './campus-activities-world.js?v=20261217-jlu16';
import { createStageMusic } from './stage-music.js';
import { uiIcon } from './ui-icons.mjs';

const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const fmtSec = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const byPointId = Object.fromEntries(ORIENTEERING_POINTS.map(p => [p.id, p]));

export function createCampusActivities({ twin, say, go, navigateTo, wallet, audio, codex, stopMission, hasRunningShoes, openFoodShop, openNoticeBoard, openFleaMarket, getBag, jumpToShopStall, setThiefMarker, playerName }) {
  let data = readActivitiesState();
  const world = createActivitiesWorld({
    scene: twin.scene,
    walk: twin.walk,
    obstacles: twin.obstacles,
    requestRender: twin.requestRender,
  });
  world.syncStamps(data.stamps);
  const stageMusic = createStageMusic();
  let cachedRealEvening = isRealEveningShow();
  let lastEveningCheck = performance.now();
  const announcedStages = new Set();

  // 当前进行中的动态活动（互斥：定向越野 / 校园跑 / 抓外卖贼 / 早八赶课）
  let activeEvent = null;
  // 当前小吃 Buff：{ id, name, icon, effect, until }
  let activeBuff = null;

  const save = () => {
    writeActivitiesState(data);
    world.syncStamps(data.stamps);
  const stageMusic = createStageMusic();
  let cachedRealEvening = isRealEveningShow();
  let lastEveningCheck = performance.now();
  const announcedStages = new Set();
  };

  function hasBuff(effect) {
    if (!activeBuff) return false;
    if (performance.now() > activeBuff.until) {
      activeBuff = null;
      refreshBanner();
      return false;
    }
    if (activeBuff.effect === 'feast' && (effect === 'lucky' || effect === 'bottle')) return true;
    return activeBuff.effect === effect;
  }

  function grantCoins(baseAmount, reason) {
    const mult = hasBuff('lucky') ? 1.5 : 1;
    const total = Math.round(baseAmount * mult);
    if (wallet?.data && total > 0) {
      wallet.data.coins = (wallet.data.coins || 0) + total;
    }
    if (reason) say(`${reason}${total > 0 ? ` · +${total} 校园币` : ''}${mult > 1 ? '（烤冷面加成！）' : ''}`);
  }

  // 活动挑战状态卡（挂在小地图右侧，与任务窗口同尺寸）
  const banner = document.createElement('aside');
  banner.className = 'echo-activity-banner';
  banner.hidden = true;
  (document.getElementById('echo-mobile-left') || document.body).append(banner);

  function refreshBanner(pose) {
    const lines = [];
    if (activeEvent) {
      const elapsed = (performance.now() - activeEvent.startedAt) / 1000;
      if (activeEvent.kind === 'orienteering') {
        const pt = byPointId[activeEvent.route.points[activeEvent.step]];
        const d = pose && pt ? Math.round(dist2(pose, pt)) : '--';
        lines.push(`<div class="eab-main"><strong>🧭 ${activeEvent.route.name}</strong><span>${activeEvent.step + 1}/${activeEvent.route.points.length} · ${fmtSec(elapsed)}</span></div>`
          + `<div class="eab-sub">谜面「${pt.idiom}」：${pt.clue} · 距目标 <b>${d}m</b></div>`);
      } else if (activeEvent.kind === 'campus-run') {
        const gate = CAMPUS_RUN_GATES[activeEvent.step];
        const d = pose && gate ? Math.round(dist2(pose, gate)) : '--';
        const left = Math.max(0, 120 - elapsed);
        lines.push(`<div class="eab-main"><strong>🏃 青春校园跑</strong><span>${activeEvent.step + 1}/${CAMPUS_RUN_GATES.length} · 剩余 ${fmtSec(left)}</span></div>`
          + `<div class="eab-sub">前往「${gate.label}」· 距打卡门 <b>${d}m</b></div>`);
      } else if (activeEvent.kind === 'thief') {
        const ts = world.thiefState?.() || world.thiefPosition();
        const d = pose && ts ? Math.round(dist2(pose, ts)) : '--';
        const left = Math.max(0, 150 - elapsed);
        const statusText = ts?.mode === 'scooter' ? '骑电车逃窜中'
          : ts?.mode === 'hide' ? '藏起来了，靠近搜寻'
          : '疾跑逃窜中';
        lines.push(`<div class="eab-main"><strong>追缉：外卖大盗</strong><span>剩余 ${fmtSec(left)}</span></div>`
          + `<div class="eab-sub">${statusText} · 距你 <b>${d}m</b></div>`);
      } else if (activeEvent.kind === 'early-class') {
        const left = Math.max(0, 90 - elapsed);
        const d = pose ? Math.round(dist2(pose, { x: -194, z: 120 })) : '--';
        lines.push(`<div class="eab-main"><strong>⏰ 早八极限赶课 · 冲向 J01！</strong><span>铃响倒计时 ${fmtSec(left)}</span></div>`
          + `<div class="eab-sub">08:00 前冲进 J01 教学楼步桥！距教室 <b>${d}m</b></div>`);
      }
    }
    if (activeBuff) {
      const rem = Math.max(0, Math.ceil((activeBuff.until - performance.now()) / 1000));
      if (rem > 0) {
        lines.push(`<div class="eab-buff">${activeBuff.icon} ${activeBuff.name} 生效中 · ${fmtSec(rem)}</div>`);
      } else {
        activeBuff = null;
      }
    }
    if (!lines.length) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    banner.innerHTML = lines.join('') + (activeEvent ? `<button type="button" class="eab-cancel" data-eab-cancel>结束活动</button>` : '');
  }

  banner.addEventListener('click', e => {
    if (e.target.closest('[data-eab-cancel]')) {
      cancelEvent('已结束当前校园活动');
    }
  });

  function cancelEvent(msg) {
    if (!activeEvent) return;
    if (activeEvent.kind === 'thief') {
      world.stopThief(false);
      setThiefMarker?.(null);
    }
    activeEvent = null;
    world.setBeacon(null);
    refreshBanner();
    if (msg) say(msg);
  }

  // ---- 1. 地标打卡 ----
  function checkIn(stamp) {
    const cond = {
      hours: twin.time?.hours ?? 12,
      weather: twin.weather?.key ?? 'sunny',
      season: twin.clock?.sample?.()?.season ?? 'spring',
    };
    const prev = data.stamps[stamp.id] || {};
    const isFirst = !prev.firstAt;
    const goldNow = stamp.isGold(cond);
    const isNewGold = goldNow && !prev.goldAt;
    data.stamps[stamp.id] = {
      firstAt: prev.firstAt || Date.now(),
      goldAt: prev.goldAt || (goldNow ? Date.now() : null),
    };
    save();
    world.celebrateAt(stamp.x, stamp.z);
    audio?.cue?.('interact');
    if (isNewGold) {
      grantCoins(45, `✨ 打卡「${stamp.name}」并解锁限定「${stamp.goldName}」！`);
    } else if (isFirst) {
      grantCoins(25, `📍 打卡成功！已收集「${stamp.name}」印章`);
    } else {
      say(`📍 重游「${stamp.name}」打卡成功！${prev.goldAt ? `（已拥有${stamp.goldName}）` : `提示：${stamp.goldHint}`}`);
    }
  }

  // ---- 2. 定向越野 ----
  function startOrienteering(route) {
    stopMission?.();
    cancelEvent();
    activeEvent = { kind: 'orienteering', route, step: 0, startedAt: performance.now() };
    const first = byPointId[route.points[0]];
    world.setBeacon(first);
    navigateTo?.({ x: first.x, z: first.z, name: `越野点：${first.idiom}` });
    refreshBanner(twin.walk.pose());
    say(`🧭 定向越野「${route.name}」开始！第一站谜面「${first.idiom}」：${first.clue}`);
  }

  // ---- 3. 操场校园跑 ----
  function startCampusRun() {
    stopMission?.();
    cancelEvent();
    const pose = twin.walk.pose();
    if (dist2(pose, PLAYGROUND_SPOTS.runStart) > 45) {
      go?.({ x: -486, z: 454, bearing: 0 });
    }
    activeEvent = { kind: 'campus-run', step: 0, startedAt: performance.now() };
    world.setBeacon(CAMPUS_RUN_GATES[0]);
    refreshBanner(twin.walk.pose());
    say('🏃 青春校园跑发枪！沿操场跑过 6 个发光门完成打卡！');
  }

  // ---- 4. 捉住偷外卖的人 ----
  function startThiefChase() {
    stopMission?.();
    cancelEvent();
    const pose = twin.walk.pose();
    world.startThief(pose);
    world.setBeacon(null);
    activeEvent = { kind: 'thief', startedAt: performance.now() };
    const tp = world.thiefPosition();
    if (tp) setThiefMarker?.({ x: tp.x, z: tp.z, hidden: false });
    refreshBanner(pose);
    say('警报拉响：外卖大盗骑车沿大路逃窜，红点已标在地图上！');
  }

  function catchThief() {
    if (activeEvent?.kind !== 'thief') return;
    world.stopThief(true);
    setThiefMarker?.(null);
    activeEvent = null;
    data.thievesCaught += 1;
    save();
    refreshBanner();
    grantCoins(80, `完璧归赵！成功按住外卖大盗（累计抓获 ${data.thievesCaught} 次）！`);
  }

  // ---- 5. 早八极限赶课 ----
  function startEarlyClass() {
    stopMission?.();
    cancelEvent();
    go?.({ x: 8, z: 544, bearing: 325 });
    activeEvent = { kind: 'early-class', startedAt: performance.now() };
    world.setBeacon({ x: -194, z: 120 });
    navigateTo?.({ x: -194, z: 120, name: 'J01 早八教室' });
    refreshBanner(twin.walk.pose());
    say('⏰ 07:58:30！早八马上打铃！90 秒内冲进 J01 教学楼步桥打卡（可骑小黄车）！');
  }

  // ---- 6. 能量小吃 Buff ----
  function buySnack(snack) {
    if ((wallet?.data?.coins ?? 0) < snack.price) {
      say(`校园币不足（需要 ${snack.price} 枚，可打卡或参加操场活动赚取）`);
      return false;
    }
    wallet.data.coins -= snack.price;
    activeBuff = {
      id: snack.id,
      name: snack.name,
      icon: snack.icon,
      effect: snack.effect,
      until: performance.now() + snack.durationSec * 1000,
    };
    const pose = twin.walk.pose();
    world.celebrateAt(pose.x, pose.z);
    refreshBanner(pose);
    say(`${snack.icon} 享用了「${snack.name}」！${snack.desc}`);
    return true;
  }

  // ---- 7. 操场轻交互小游戏弹窗（点球大战 / 定点投篮） ----
  let miniModal = null;
  function closeMiniGame() {
    if (miniModal) {
      miniModal.cleanup?.();
      miniModal.el.remove();
      miniModal = null;
    }
  }

  function openPenaltyGame() {
    closeMiniGame();
    twin.walk.releaseLock?.();
    const wrap = document.createElement('div');
    wrap.className = 'echo-minigame-backdrop';
    let round = 1, score = 0, pos = 0.5, dir = 1, sweetCenter = 0.5, active = true;
    const maxRounds = 5;
    wrap.innerHTML = `
      <div class="echo-minigame-card">
        <header><h3>⚽ 操场青春点球大战</h3><button type="button" data-close>×</button></header>
        <p class="emg-desc">瞄准绿色甜区按下「射门」或空格键！共 ${maxRounds} 球，进得越多奖励越丰厚。</p>
        <div class="emg-stat"><span data-round>第 1 / ${maxRounds} 球</span><strong data-score>进球：0</strong></div>
        <div class="emg-track"><div class="emg-sweet" data-sweet></div><div class="emg-cursor" data-cursor>⚽</div></div>
        <p class="emg-feedback" data-feedback>准备助跑…看准时机！</p>
        <div class="emg-actions"><button type="button" class="echo-primary" data-shoot>⚡ 蓄力射门（Space）</button></div>
      </div>`;
    document.body.append(wrap);
    const sweetEl = wrap.querySelector('[data-sweet]');
    const cursorEl = wrap.querySelector('[data-cursor]');
    const roundEl = wrap.querySelector('[data-round]');
    const scoreEl = wrap.querySelector('[data-score]');
    const fbEl = wrap.querySelector('[data-feedback]');
    const shootBtn = wrap.querySelector('[data-shoot]');

    const resetSweet = () => {
      sweetCenter = 0.22 + Math.random() * 0.56;
      const w = Math.max(0.14, 0.24 - (round - 1) * 0.02);
      sweetEl.style.left = ((sweetCenter - w / 2) * 100) + '%';
      sweetEl.style.width = (w * 100) + '%';
      sweetEl.dataset.half = String(w / 2);
    };
    resetSweet();

    let raf = 0, last = performance.now();
    const loop = now => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (active) {
        const speed = 1.05 + round * 0.22;
        pos += dir * speed * dt;
        if (pos >= 0.96) { pos = 0.96; dir = -1; }
        if (pos <= 0.04) { pos = 0.04; dir = 1; }
        cursorEl.style.left = (pos * 100) + '%';
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const shoot = () => {
      if (!active) return;
      const half = Number(sweetEl.dataset.half || 0.1);
      const hit = Math.abs(pos - sweetCenter) <= half;
      world.triggerKick(hit);
      if (hit) {
        score++;
        fbEl.textContent = '🔥 漂亮！死角世界波破门！';
      } else {
        fbEl.textContent = '😅 差一点点！擦着横梁飞出去了~';
      }
      scoreEl.textContent = `进球：${score}`;
      if (round >= maxRounds) {
        active = false;
        shootBtn.textContent = '再来一轮';
        if (score > data.bestPenalty) data.bestPenalty = score;
        save();
        const reward = score * 12 + (score === maxRounds ? 25 : 0);
        grantCoins(reward, `⚽ 点球大战结束：${score}/${maxRounds} 球命中！`);
        shootBtn.onclick = () => openPenaltyGame();
      } else {
        round++;
        roundEl.textContent = `第 ${round} / ${maxRounds} 球`;
        resetSweet();
      }
    };

    shootBtn.onclick = shoot;
    const onKey = e => {
      if (e.code === 'Escape') closeMiniGame();
      else if (e.code === 'Space') { e.preventDefault(); shoot(); }
    };
    window.addEventListener('keydown', onKey);
    wrap.querySelector('[data-close]').onclick = closeMiniGame;
    wrap.addEventListener('click', e => { if (e.target === wrap) closeMiniGame(); });
    miniModal = { el: wrap, cleanup: () => { cancelAnimationFrame(raf); window.removeEventListener('keydown', onKey); } };
  }

  function openHoopGame() {
    closeMiniGame();
    twin.walk.releaseLock?.();
    const wrap = document.createElement('div');
    wrap.className = 'echo-minigame-backdrop';
    let timeLeft = 30, score = 0, streak = 0, pos = 0.5, dir = 1, active = true;
    wrap.innerHTML = `
      <div class="echo-minigame-card">
        <header><h3>🏀 街头定点投篮</h3><button type="button" data-close>×</button></header>
        <p class="emg-desc">30 秒计时！在亮橙色甜区出手命中得 2 分，连续命中触发「火热手感」+1 连击分！</p>
        <div class="emg-stat"><span data-time>剩余 30s</span><strong data-score>得分：0（连击 0）</strong></div>
        <div class="emg-track"><div class="emg-sweet emg-sweet--hoop" style="left:38%;width:24%"></div><div class="emg-cursor" data-cursor>🏀</div></div>
        <p class="emg-feedback" data-feedback>按空格或点击出手，投出青春三分线！</p>
        <div class="emg-actions"><button type="button" class="echo-primary" data-shoot>🏀 出手投篮（Space）</button></div>
      </div>`;
    document.body.append(wrap);
    const cursorEl = wrap.querySelector('[data-cursor]');
    const timeEl = wrap.querySelector('[data-time]');
    const scoreEl = wrap.querySelector('[data-score]');
    const fbEl = wrap.querySelector('[data-feedback]');
    const shootBtn = wrap.querySelector('[data-shoot]');

    let raf = 0, last = performance.now();
    const loop = now => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (active) {
        timeLeft = Math.max(0, timeLeft - dt);
        timeEl.textContent = `剩余 ${Math.ceil(timeLeft)}s`;
        const speed = 1.35 + Math.min(streak, 6) * 0.14;
        pos += dir * speed * dt;
        if (pos >= 0.96) { pos = 0.96; dir = -1; }
        if (pos <= 0.04) { pos = 0.04; dir = 1; }
        cursorEl.style.left = (pos * 100) + '%';
        if (timeLeft <= 0) {
          active = false;
          if (score > data.bestHoop) data.bestHoop = score;
          save();
          const reward = Math.min(90, score * 3);
          grantCoins(reward, `🏀 定点投篮结束！最终得分 ${score} 分`);
          fbEl.textContent = `⏱️ 时间到！最终 ${score} 分（个人最高 ${data.bestHoop} 分）`;
          shootBtn.textContent = '再来一局';
          shootBtn.onclick = () => openHoopGame();
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const shoot = () => {
      if (!active) return;
      const hit = pos >= 0.38 && pos <= 0.62;
      if (hit) {
        streak++;
        const pts = 2 + (streak >= 3 ? 1 : 0);
        score += pts;
        fbEl.textContent = streak >= 3 ? `🔥 火热手感 ×${streak}！空心入网 +${pts}` : '✨ 空心入网！+2 分';
        world.celebrateAt(PLAYGROUND_SPOTS.hoop.x, PLAYGROUND_SPOTS.hoop.z);
      } else {
        streak = 0;
        fbEl.textContent = '🧱 打铁了~ 稳住节奏再来！';
      }
      scoreEl.textContent = `得分：${score}（连击 ${streak}）`;
    };

    shootBtn.onclick = shoot;
    const onKey = e => {
      if (e.code === 'Escape') closeMiniGame();
      else if (e.code === 'Space') { e.preventDefault(); shoot(); }
    };
    window.addEventListener('keydown', onKey);
    wrap.querySelector('[data-close]').onclick = closeMiniGame;
    wrap.addEventListener('click', e => { if (e.target === wrap) closeMiniGame(); });
    miniModal = { el: wrap, cleanup: () => { cancelAnimationFrame(raf); window.removeEventListener('keydown', onKey); } };
  }

  // ---- 8. 精工湖漂流瓶 ----
  function throwBottle(text, tag = '青春') {
    const clean = String(text || '').trim().slice(0, 80);
    if (!clean) return false;
    const bottle = {
      id: 'my-' + Date.now(),
      author: playerName?.() || '河工大同学',
      text: clean,
      tag,
      createdAt: Date.now(),
      likes: 1,
    };
    data.myBottles.unshift(bottle);
    if (data.myBottles.length > 40) data.myBottles.length = 40;
    save();
    world.celebrateAt(PLAYGROUND_SPOTS.bottleBox.x, PLAYGROUND_SPOTS.bottleBox.z);
    grantCoins(10, '🍾 漂流瓶已投入精工湖！期待有缘人捞起它');
    return bottle;
  }

  function fishUpBottle(fromFishing = false) {
    const bottle = pickDriftBottle(data);
    if (!bottle) return null;
    if (!data.foundBottles.includes(bottle.id)) {
      data.foundBottles.push(bottle.id);
      save();
    }
    showBottlePopup(bottle, fromFishing);
    return bottle;
  }

  function showBottlePopup(bottle, fromFishing) {
    closeMiniGame();
    const liked = data.likedBottles.includes(bottle.id);
    const wrap = document.createElement('div');
    wrap.className = 'echo-minigame-backdrop';
    wrap.innerHTML = `
      <div class="echo-minigame-card echo-bottle-card">
        <header><h3>🍾 ${fromFishing ? '钓鱼顺手捞起一只精工湖漂流瓶！' : '精工湖漂流瓶'}</h3><button type="button" data-close>×</button></header>
        <div class="eb-meta"><span class="eb-tag">#${bottle.tag || '青春'}</span><span>来自：${bottle.author}</span></div>
        <blockquote class="eb-text">「${bottle.text}」</blockquote>
        <div class="emg-actions">
          <button type="button" data-like ${liked ? 'disabled' : ''}>${liked ? '💖 已点赞' : '❤️ 送个赞'} (${bottle.likes + (liked ? 1 : 0)})</button>
          <button type="button" class="echo-primary" data-close>收进漂流瓶册</button>
        </div>
      </div>`;
    document.body.append(wrap);
    wrap.querySelector('[data-like]')?.addEventListener('click', e => {
      if (!data.likedBottles.includes(bottle.id)) {
        data.likedBottles.push(bottle.id);
        save();
        e.currentTarget.disabled = true;
        e.currentTarget.textContent = `💖 已点赞 (${bottle.likes + 1})`;
        say('💖 已为这只精工湖漂流瓶点赞！');
      }
    });
    wrap.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeMiniGame));
    wrap.addEventListener('click', e => { if (e.target === wrap) closeMiniGame(); });
    miniModal = { el: wrap };
  }

  // 钓鱼成功时的漂流瓶联动钩子（默认 25% 概率，海棠轻乳茶 Buff 下 50%）
  function onFishCaught() {
    const chance = hasBuff('bottle') ? 0.5 : 0.25;
    if (Math.random() < chance) {
      setTimeout(() => fishUpBottle(true), 600);
    }
  }

  // ---- 9. 校园活动中心面板渲染（嵌入 menus.js 的「校园活动」页） ----
  let activeTab = 'checkin';
  function renderHub(container, closeDialog, renderChallenges) {
    const tabs = [
      ['checkin', '打卡护照', 'pin'],
      ['orienteering', '定向越野', 'compass'],
      ['playground', '操场趣玩', 'trophy'],
      ['events', '趣事漂流瓶', 'zap'],
      ['challenges', '骑行挑战', 'bike'],
    ];
    const stampCount = Object.values(data.stamps).filter(s => s?.firstAt).length;
    const goldCount = Object.values(data.stamps).filter(s => s?.goldAt).length;

    const head = document.createElement('div');
    head.className = 'echo-act-tabs';
    for (const [id, label, ico] of tabs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `${uiIcon(ico)} <span>${label}</span>`;
      b.className = activeTab === id ? 'is-on' : '';
      b.onclick = () => { activeTab = id; renderHub(container, closeDialog, renderChallenges); };
      head.append(b);
    }

    const body = document.createElement('div');
    body.className = 'echo-act-body';

    if (activeTab === 'checkin') {
      body.innerHTML = `<div class="echo-act-hero">
        <div><strong>河工大青春打卡护照</strong><p>已收集 <b>${stampCount}/${CHECKIN_STAMPS.length}</b> 枚地标印章 · 限定金章 <b>${goldCount}</b> 枚</p></div>
        <button type="button" class="echo-primary" data-postcard>${uiIcon('card')} 纪念明信片</button>
      </div>`;
      const grid = document.createElement('div');
      grid.className = 'echo-act-grid';
      for (const s of CHECKIN_STAMPS) {
        const rec = data.stamps[s.id];
        const card = document.createElement('article');
        card.className = `echo-act-card ${rec?.goldAt ? 'is-gold' : rec?.firstAt ? 'is-done' : ''}`;
        card.innerHTML = `
          <div class="eac-top"><span class="eac-dot" style="background:${s.color}"></span><strong>${s.name}</strong>
            <em class="eac-badge">${rec?.goldAt ? s.goldName : rec?.firstAt ? '已盖章' : '未打卡'}</em></div>
          <p>${s.desc}</p>
          <small>${uiIcon('star', 'ui-ico xs')} ${s.goldHint}</small>
          <div class="eac-actions"><button type="button" data-go>${uiIcon('pin', 'ui-ico xs')} 前往打卡</button></div>`;
        card.querySelector('[data-go]').onclick = () => {
          closeDialog?.();
          navigateTo?.({ x: s.x, z: s.z, name: s.name });
          say(`📍 已为你导航至「${s.name}」，走近打卡柱按 F 盖章！`);
        };
        grid.append(card);
      }
      body.append(grid);
      body.querySelector('[data-postcard]').onclick = () => openPostcardModal(stampCount, goldCount);
    } else if (activeTab === 'orienteering') {
      const allRoutes = [dailyOrienteeringRoute(), ...ORIENTEERING_ROUTES];
      body.innerHTML = `<p class="echo-act-lead">根据邯郸成语谜面与实时距离雷达寻找打卡点！步行、骑小黄车、坐校园环线公交都能自由组合。</p>`;
      const list = document.createElement('div');
      list.className = 'echo-act-grid';
      for (const r of allRoutes) {
        const rec = data.orienteering[r.id];
        const card = document.createElement('article');
        card.className = 'echo-act-card';
        card.innerHTML = `
          <div class="eac-top"><strong>${r.name}</strong><em class="eac-badge">${r.badge}</em></div>
          <p>${r.desc}</p>
          <small>${uiIcon('target', 'ui-ico xs')} 共 ${r.points.length} 站 · 金章 ≤${fmtSec(r.goldSec)} · 奖励 ${r.reward} 币${rec ? ` · 最佳 ${fmtSec(rec.bestSec)}` : ''}</small>
          <div class="eac-actions"><button type="button" class="echo-primary" data-start>出发越野</button></div>`;
        card.querySelector('[data-start]').onclick = () => { closeDialog?.(); startOrienteering(r); };
        list.append(card);
      }
      body.append(list);
    } else if (activeTab === 'playground') {
      body.innerHTML = `<p class="echo-act-lead">体育中心操场已搭好青春彩虹拱门、点球门、街头篮筐、草坪音乐舞台与能量小吃车，随时开玩！</p>`;
      const grid = document.createElement('div');
      grid.className = 'echo-act-grid';
      const items = [
        {
          ico: 'music', title: '西操场青春大舞台', badge: cachedRealEvening ? '晚会进行中' : '每晚 18:30 开演',
          desc: '位于西操场（第一操场）蓝跑道内场，配备 6 盏摇头光束灯、动态 EQ 屏与夏夜 City-Pop 现场音乐。',
          meta: '靠近操场即可听到音乐；白天也可一键试演',
          btn: '直达西操场舞台', fn: () => {
            closeDialog?.();
            go?.({ x: -730, z: 62, bearing: 180 });
            stageMusic.unlock();
            world.triggerFestivalStage('west-stage', 180);
            say('已抵达西操场青春大舞台，灯光舞美与夏夜音乐已开启');
          },
        },
        {
          ico: 'sparkles', title: '东操场星夜大舞台', badge: cachedRealEvening ? '晚会进行中' : '每晚 18:30 开演',
          desc: '位于东操场（第三操场）绿茵场北侧，霓虹珊瑚橙紫舞美 + 星夜活力 Synth-Pop 现场音乐。',
          meta: '靠近操场即可听到音乐；白天也可一键试演',
          btn: '直达东操场舞台', fn: () => {
            closeDialog?.();
            go?.({ x: 721, z: -396, bearing: 180 });
            stageMusic.unlock();
            world.triggerFestivalStage('east-stage', 180);
            say('已抵达东操场星夜大舞台，摇头光束灯与星夜电音已开启');
          },
        },
        {
          ico: 'runner', title: '青春校园跑', badge: `已完成 ${data.campusRuns} 次`,
          desc: '沿操场穿过 6 个发光冲刺门，限时 2 分钟完赛！还有体测老师搞笑播报。',
          meta: data.bestRunSec ? `最快纪录：${fmtSec(data.bestRunSec)}` : '完成奖励 55 校园币',
          btn: '立刻开跑', fn: () => { closeDialog?.(); startCampusRun(); },
        },
        {
          ico: 'target', title: '操场点球大战', badge: `最高 ${data.bestPenalty}/5 球`,
          desc: '5 球制蓄力射门小游戏，瞄准绿色甜区踢出死角世界波，球场足球同步飞跃！',
          meta: '每进 1 球 +12 币，全中额外 +25 币',
          btn: '直达点球点开踢', fn: () => { closeDialog?.(); go?.({ x: -471, z: 438, bearing: 320 }); setTimeout(openPenaltyGame, 220); },
        },
        {
          ico: 'trophy', title: '街头定点投篮', badge: `最高 ${data.bestHoop} 分`,
          desc: '30 秒节奏连击投篮，3 连中触发火热手感加分，测测你的操场三分准度！',
          meta: '得分越高奖励越丰厚（最高 90 币）',
          btn: '直达篮筐开投', fn: () => { closeDialog?.(); go?.({ x: -463, z: 454, bearing: 270 }); setTimeout(openHoopGame, 220); },
        },
      ];
      for (const it of items) {
        const card = document.createElement('article');
        card.className = 'echo-act-card';
        card.innerHTML = `
          <div class="eac-top">${uiIcon(it.ico)}<strong>${it.title}</strong><em class="eac-badge">${it.badge}</em></div>
          <p>${it.desc}</p><small>${it.meta}</small>
          <div class="eac-actions"><button type="button" class="echo-primary" data-go>${it.btn}</button></div>`;
        card.querySelector('[data-go]').onclick = it.fn;
        grid.append(card);
      }
      body.append(grid);
    } else if (activeTab === 'events') {
      const grid = document.createElement('div');
      grid.className = 'echo-act-grid';
      const evs = [
        {
          ico: 'bell', title: '捉住偷外卖的人', badge: `已抓获 ${data.thievesCaught} 次`,
          desc: '外卖大盗骑电车沿主干大路逃窜，还会急转掉头、钻路边灌木丛躲藏，跟着地图红点拦截他！',
          meta: '抓获奖励 80 校园币 · 河工大专属梗事件',
          btn: '接警抓贼', fn: () => { closeDialog?.(); startThiefChase(); },
        },
        {
          ico: 'clock', title: '早八极限赶课', badge: `准点 ${data.earlyClassWins} 次`,
          desc: '07:58:30 从南门出发，90 秒内冲进 J01 教学楼步桥打卡，决不迟到！',
          meta: data.bestEarlySec ? `最快冲刺：${fmtSec(data.bestEarlySec)}` : '准点奖励 65 校园币',
          btn: '冲刺早八', fn: () => { closeDialog?.(); startEarlyClass(); },
        },
      ];
      for (const ev of evs) {
        const card = document.createElement('article');
        card.className = 'echo-act-card';
        card.innerHTML = `
          <div class="eac-top">${uiIcon(ev.ico)}<strong>${ev.title}</strong><em class="eac-badge">${ev.badge}</em></div>
          <p>${ev.desc}</p><small>${ev.meta}</small>
          <div class="eac-actions"><button type="button" class="echo-primary" data-go>${ev.btn}</button></div>`;
        card.querySelector('[data-go]').onclick = ev.fn;
        grid.append(card);
      }
      body.append(grid);

      const snackTitle = document.createElement('h4');
      snackTitle.className = 'echo-act-sec-title';
      snackTitle.innerHTML = `${uiIcon('coffee')} 河工大能量小吃摊（限时趣味 Buff）`;
      body.append(snackTitle);
      const snackRow = document.createElement('div');
      snackRow.className = 'echo-act-grid';
      const bagApi = getBag?.();
      for (const sn of SNACK_BUFFS) {
        const owned = bagApi?.getItemCount?.(sn.id) || 0;
        const card = document.createElement('article');
        card.className = 'echo-act-card';
        card.innerHTML = `
          <div class="eac-top">${uiIcon(sn.effect === 'speed' ? 'coffee' : sn.effect === 'bottle' ? 'cup' : 'utensils')}<strong>${sn.name}</strong><em class="eac-badge is-pill">背包 ×${owned}</em></div>
          <p>${sn.desc}</p>
          <div class="eac-actions">
            <button type="button" class="echo-primary" data-eat>吃一份</button>
            <button type="button" data-goto-shop>${uiIcon('pin')} 前往购买</button>
          </div>`;
        card.querySelector('[data-eat]').onclick = () => {
          const curBag = getBag?.();
          if (!curBag || (curBag.getItemCount(sn.id) || 0) <= 0) {
            say(`背包里还没有「${sn.name}」，点「前往购买」去小吃摊买一份吧！`);
            return;
          }
          if (curBag.removeItem(sn.id, 1)) {
            activeBuff = {
              id: sn.id,
              name: sn.name,
              icon: sn.icon,
              effect: sn.effect,
              until: performance.now() + sn.durationSec * 1000,
            };
            audio?.cue?.('reward');
            say(`享用背包里的「${sn.name}」！${sn.desc}`);
            renderHub(container, closeDialog, renderChallenges);
          }
        };
        card.querySelector('[data-goto-shop]').onclick = () => {
          closeDialog?.();
          jumpToShopStall?.();
        };
        snackRow.append(card);
      }
      body.append(snackRow);

      const bottleBox = document.createElement('section');
      bottleBox.className = 'echo-act-bottle-box';
      bottleBox.innerHTML = `
        <h4>${uiIcon('bottle')} 精工湖青春漂流瓶（已捞起 ${data.foundBottles.length} 只 · 钓鱼也会随机捞到）</h4>
        <div class="eab-form">
          <input type="text" maxlength="80" placeholder="写下一句给河工大有缘人的话（最多 80 字）…" data-binput>
          <button type="button" class="echo-primary" data-throw>投进精工湖</button>
          <button type="button" data-fish-bottle>捞一只漂流瓶</button>
        </div>`;
      bottleBox.querySelector('[data-throw]').onclick = () => {
        const input = bottleBox.querySelector('[data-binput]');
        if (throwBottle(input.value)) {
          input.value = '';
          renderHub(container, closeDialog, renderChallenges);
        } else {
          say('先写一句想说的话再投进精工湖吧~');
        }
      };
      bottleBox.querySelector('[data-fish-bottle]').onclick = () => {
        closeDialog?.();
        fishUpBottle(false);
      };
      body.append(bottleBox);
    } else if (activeTab === 'challenges') {
      renderChallenges?.(body);
    }

    container.replaceChildren(head, body);
  }

  function openPostcardModal(stampCount, goldCount) {
    closeMiniGame();
    const name = playerName?.() || '河工大同学';
    const wrap = document.createElement('div');
    wrap.className = 'echo-minigame-backdrop';
    wrap.innerHTML = `
      <div class="echo-minigame-card echo-postcard">
        <header><h3>🎴 河工大青春打卡明信片</h3><button type="button" data-close>×</button></header>
        <div class="epc-frame">
          <div class="epc-top"><span>HEBEU · 校园回声</span><span>${new Date().toLocaleDateString('zh-CN')}</span></div>
          <h4>致在河北工程大学相遇的你</h4>
          <p>持卡人：<b>${name}</b></p>
          <div class="epc-stamps">${CHECKIN_STAMPS.map(s => {
            const r = data.stamps[s.id];
            return `<span class="epc-chip ${r?.goldAt ? 'gold' : r?.firstAt ? 'done' : ''}">${r?.goldAt ? '★ ' : r?.firstAt ? '✓ ' : ''}${s.short}</span>`;
          }).join('')}</div>
          <p class="epc-foot">已点亮 ${stampCount}/${CHECKIN_STAMPS.length} 处地标 · ${goldCount} 枚天象金章 · 跑过 ${data.campusRuns} 次校园跑 · 抓获 ${data.thievesCaught} 次外卖大盗</p>
        </div>
        <div class="emg-actions"><button type="button" class="echo-primary" data-close>珍藏收好</button></div>
      </div>`;
    document.body.append(wrap);
    wrap.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeMiniGame));
    wrap.addEventListener('click', e => { if (e.target === wrap) closeMiniGame(); });
    miniModal = { el: wrap };
  }

  // ---- 10. 每帧更新与附近互动注册 ----
  let lastBannerTick = 0;
  function tick(now, dt) {
    if (now - lastEveningCheck > 15000) {
      lastEveningCheck = now;
      cachedRealEvening = isRealEveningShow();
    }
    const pose = twin.walk.pose();
    world.tick(now, dt, twin.time?.hours ?? 12, { realEvening: cachedRealEvening, playerPos: pose });

    // 东/西操场灯光舞美音乐空间衰减（在操场或靠近操场 165m 内平滑听见）
    let bestStage = null;
    let bestDist = Infinity;
    for (const s of CONCERT_STAGES) {
      const live = cachedRealEvening || world.isFestivalStageManual(s.id, now);
      if (!live) continue;
      const d = dist2(pose, s);
      if (d < bestDist) {
        bestDist = d;
        bestStage = s;
      }
    }
    if (bestStage) {
      stageMusic.update(bestDist, bestStage.style, true);
      if (bestDist <= 125 && !announcedStages.has(bestStage.id)) {
        announcedStages.add(bestStage.id);
        say(`🎵 ${bestStage.fieldName}晚间音乐会进行中：正在播放「${bestStage.musicLabel}」，走近舞台看灯光舞美！`);
      }
    } else {
      stageMusic.update(Infinity, 'west', false);
    }

    // 青春跑鞋 (+10%) 与美食移速/弹跳 Buff（手抓饼/煎饼果子/柠檬水/冰美式）平滑叠加
    if (twin.walk) {
      const shoes = hasRunningShoes?.() ? 0.1 : 0;
      const aliveBuff = activeBuff && now <= activeBuff.until ? activeBuff : null;
      const foodSpeed = aliveBuff?.speedAdd ?? (aliveBuff?.effect === 'speed' ? 0.18 : 0);
      const foodJump = aliveBuff?.jumpMult ?? (aliveBuff?.effect === 'jump' ? 1.45 : 1);
      twin.walk.speedBoost = 1 + shoes + foodSpeed;
      twin.walk.jumpBoost = foodJump;
    }

    if (!activeEvent) {
      if (activeBuff && now - lastBannerTick > 1000) {
        lastBannerTick = now;
        refreshBanner();
      }
      return;
    }

    const elapsed = (now - activeEvent.startedAt) / 1000;

    // 判定进行中的实时活动目标达成或超时
    if (activeEvent.kind === 'orienteering') {
      const pt = byPointId[activeEvent.route.points[activeEvent.step]];
      if (pt && dist2(pose, pt) <= 9.5) {
        world.celebrateAt(pt.x, pt.z);
        audio?.cue?.('interact');
        activeEvent.step += 1;
        if (activeEvent.step >= activeEvent.route.points.length) {
          const sec = Math.round(elapsed);
          const r = activeEvent.route;
          const medal = sec <= r.goldSec ? '金章' : sec <= r.silverSec ? '银章' : '完赛章';
          const prev = data.orienteering[r.id];
          data.orienteering[r.id] = {
            bestSec: prev ? Math.min(prev.bestSec, sec) : sec,
            medal,
            count: (prev?.count || 0) + 1,
          };
          save();
          activeEvent = null;
          world.setBeacon(null);
          refreshBanner();
          grantCoins(r.reward, `🏆 定向越野「${r.name}」完赛！用时 ${fmtSec(sec)} · 获得${medal}`);
          return;
        }
        const nextPt = byPointId[activeEvent.route.points[activeEvent.step]];
        world.setBeacon(nextPt);
        navigateTo?.({ x: nextPt.x, z: nextPt.z, name: `越野点：${nextPt.idiom}` });
        say(`✅ 已抵达「${pt.name}」！下一站「${nextPt.idiom}」：${nextPt.clue}`);
      }
    } else if (activeEvent.kind === 'campus-run') {
      if (elapsed >= 120) {
        cancelEvent('⏰ 校园跑超时啦！别气馁，喝杯冰美式再来一圈！');
        return;
      }
      const gate = CAMPUS_RUN_GATES[activeEvent.step];
      if (gate && dist2(pose, gate) <= 8.5) {
        world.celebrateAt(gate.x, gate.z);
        audio?.cue?.('interact');
        activeEvent.step += 1;
        if (activeEvent.step >= CAMPUS_RUN_GATES.length) {
          const sec = Math.round(elapsed);
          data.campusRuns += 1;
          if (!data.bestRunSec || sec < data.bestRunSec) data.bestRunSec = sec;
          save();
          activeEvent = null;
          world.setBeacon(null);
          refreshBanner();
          const quip = CAMPUS_RUN_QUIPS[data.campusRuns % CAMPUS_RUN_QUIPS.length];
          grantCoins(55, `🏃 校园跑完赛（${fmtSec(sec)}）！${quip}`);
          return;
        }
        const nextGate = CAMPUS_RUN_GATES[activeEvent.step];
        world.setBeacon(nextGate);
        say(`🏃 穿过「${gate.label}」！冲向下一门：${nextGate.label}`);
      }
    } else if (activeEvent.kind === 'thief') {
      if (elapsed >= 150) {
        cancelEvent('外卖大盗溜出校门了！下次骑车堵他！');
        return;
      }
      const ts = world.thiefState?.();
      if (ts?.notice) say(ts.notice);
      world.setBeacon(null);
      if (ts) {
        setThiefMarker?.({ x: ts.x, z: ts.z, hidden: ts.mode === 'hide' });
      }
    } else if (activeEvent.kind === 'early-class') {
      if (elapsed >= 90) {
        cancelEvent('🔔 叮铃铃——迟到了！全班向你行注目礼，明天早起五分钟吧！');
        return;
      }
      if (dist2(pose, { x: -194, z: 120 }) <= 12) {
        const sec = Math.round(elapsed);
        data.earlyClassWins += 1;
        if (!data.bestEarlySec || sec < data.bestEarlySec) data.bestEarlySec = sec;
        save();
        world.celebrateAt(-194, 120);
        activeEvent = null;
        world.setBeacon(null);
        refreshBanner();
        grantCoins(65, `🎉 卡秒冲进 J01 教室（用时 ${fmtSec(sec)}）！老师刚好点到你的名字！`);
        return;
      }
    }

    if (now - lastBannerTick >= 250) {
      lastBannerTick = now;
      refreshBanner(pose);
    }
  }

  // 注册世界内靠近互动按钮（按 F 即可互动）
  function collectInteractions(current, offer) {
    if (world.isPropsVisible && !world.isPropsVisible()) return;
    // 1. 抓捕外卖大盗（高优先级）
    if (activeEvent?.kind === 'thief') {
      const tp = world.thiefPosition();
      if (tp && dist2(current, tp) <= 6.8) {
        offer('catch-thief', '抓住外卖大盗！', catchThief, tp, 6.8, 'story');
      }
    }
    // 2. 8 处青春地标打卡柱
    for (const stamp of CHECKIN_STAMPS) {
      if (dist2(current, stamp) <= 5.5) {
        const rec = data.stamps[stamp.id];
        offer('stamp-' + stamp.id, `打卡 · ${stamp.short}${rec?.firstAt ? '（重游）' : ''}`, () => checkIn(stamp), stamp, 5.5, 'story');
      }
    }
    // 3B. 东操场 & 西操场灯光舞美大舞台互动
    for (const s of CONCERT_STAGES) {
      if (dist2(current, s) <= 13) {
        const isLive = cachedRealEvening || world.isFestivalStageManual(s.id);
        if (!isLive) {
          offer('stage-show-' + s.id, `开启${s.name}灯光音乐`, () => {
            stageMusic.unlock();
            stageMusic.setMuted(false);
            data.partyCount++; save();
            world.triggerFestivalStage(s.id, 180);
            grantCoins(20, `「${s.name}」灯光舞美与 ${s.musicLabel} 已开启`);
          }, s, 13, 'story');
        } else {
          offer('stage-mute-' + s.id, stageMusic.isMuted() ? '开启舞台音乐' : '静音舞台音乐', () => {
            stageMusic.unlock();
            stageMusic.setMuted(!stageMusic.isMuted());
            say(stageMusic.isMuted() ? '已静音操场舞台音乐' : `已恢复「${s.name}」现场音乐`);
          }, s, 13, 'story');
        }
      }
    }
    // 3. 操场与校园活力设施
    if (dist2(current, PLAYGROUND_SPOTS.runStart) <= 6.2 && activeEvent?.kind !== 'campus-run') {
      offer('pg-run', '开始青春校园跑', startCampusRun, PLAYGROUND_SPOTS.runStart, 6.2, 'story');
    }
    if (dist2(current, PLAYGROUND_SPOTS.penalty) <= 6.5) {
      offer('pg-penalty', '玩点球大战', openPenaltyGame, PLAYGROUND_SPOTS.penalty, 6.5, 'story');
    }
    if (dist2(current, PLAYGROUND_SPOTS.hoop) <= 5.8) {
      offer('pg-hoop', '玩定点投篮', openHoopGame, PLAYGROUND_SPOTS.hoop, 5.8, 'story');
    }
    if (dist2(current, PLAYGROUND_SPOTS.stage) <= 7.0) {
      offer('pg-stage', '开启草坪音乐派对', () => {
        data.partyCount++; save();
        world.triggerParty(60);
        grantCoins(20, '草坪青春音乐派对开启，气球已升空');
      }, PLAYGROUND_SPOTS.stage, 7.0, 'story');
    }
    for (const spot of [PLAYGROUND_SPOTS.snackCart, PLAYGROUND_SPOTS.gateSnack]) {
      if (dist2(current, spot) <= 5.5) {
        offer(spot.id, '逛能量小吃车', () => {
          if (openFoodShop) openFoodShop();
          else { activeTab = 'events'; twin._openActivitiesHub?.(); }
        }, spot, 5.5, 'story');
      }
    }
    if (dist2(current, PLAYGROUND_SPOTS.noticeBoard) <= 6.0) {
      offer('notice-board', '查看校园公告板（签到+10币）', () => openNoticeBoard?.(), PLAYGROUND_SPOTS.noticeBoard, 6.0, 'story');
    }
    if (dist2(current, PLAYGROUND_SPOTS.fleaMarket) <= 7.5) {
      offer('flea-market', '逛跳蚤集市（游戏物品交易）', () => openFleaMarket?.(), PLAYGROUND_SPOTS.fleaMarket, 7.5, 'story');
    }
    if (dist2(current, PLAYGROUND_SPOTS.bottleBox) <= 5.5) {
      offer('lake-bottle', '精工湖漂流瓶', () => fishUpBottle(false), PLAYGROUND_SPOTS.bottleBox, 5.5, 'story');
    }
  }

  return {
    tick,
    collectInteractions,
    renderHub,
    onFishCaught,
    cancelEvent,
    // 设置里的「活动道具」开关：只切摊位显隐，已保存的位置和售卖/集市逻辑都不动
    setPropsVisible(visible) { world.setPropsVisible(visible); },
    openTab(tabId) { activeTab = tabId; },
    activateBuff(buff) {
      if (!buff) return;
      activeBuff = { ...buff, until: performance.now() + (buff.durationSec || 180) * 1000 };
      const pose = twin.walk.pose();
      world.celebrateAt(pose.x, pose.z);
      refreshBanner(pose);
    },
    celebrateHere(triggerStage = false) {
      const pose = twin.walk.pose();
      world.celebrateAt(pose.x, pose.z);
      if (triggerStage) world.triggerParty(45);
    },
    getBottles() {
      const all = [...data.myBottles, ...SEED_DRIFT_BOTTLES];
      const byId = Object.fromEntries(all.map(b => [b.id, b]));
      return {
        mine: data.myBottles,
        found: data.foundBottles.map(id => byId[id]).filter(Boolean),
      };
    },
    throwBottle,
    fishUpBottle,
    showBottlePopup,
    stats: () => ({
      stamps: Object.values(data.stamps).filter(s => s?.firstAt).length,
      goldStamps: Object.values(data.stamps).filter(s => s?.goldAt).length,
      campusRuns: data.campusRuns,
      thievesCaught: data.thievesCaught,
    }),
  };
}
