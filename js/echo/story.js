// 校园回声 · 剧情引擎
// 只做三件事：推进步骤、算属性和目标、把该演的东西交给界面。
import { PLACE, NPC } from './world.mjs';
import { CHAPTERS, QUESTS, MAIN, SIDE, EVENTS, ENDINGS, ACHIEVEMENTS, SPEAKERS } from './story-data.js';

const SAVE_KEY = 'campus-echo-story-v1';
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const chapterOf = id => CHAPTERS.find(c => c.id === id);
const inWindow = (hours, win) => Array.isArray(win) && hours >= win[0] && hours < win[1];

export function createStory(ctx) {
  const { state, say, persist } = ctx;
  let menus = null;
  const attach = m => { menus = m; };

  const save = load();
  const s = {
    started: false, mainIndex: 0, step: 0, stepDone: 0, flags: {}, ending: null,
    stats: { stamina: 100, mood: 60, rep: 0, echoes: 0, credits: 0 },
    inventory: {}, side: {}, done: {}, achievements: [], log: [], hours: 12, weather: 'clear',
    sideDone: 0, visited: 0, seenChapters: [], eventTasks: [],
    ...save,
  };
  s.stats = { stamina: 100, mood: 60, rep: 0, echoes: 0, credits: 0, ...(save.stats || {}) };
  s.flags = save.flags || {};
  s.inventory = save.inventory || {};
  s.side = save.side || {};
  s.done = save.done || {};
  s.achievements = save.achievements || [];
  s.log = save.log || [];
  s.eventTasks = save.eventTasks || [];

  const saveNow = () => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        started: s.started, mainIndex: s.mainIndex, step: s.step, stepDone: s.stepDone,
        flags: s.flags, ending: s.ending, stats: s.stats, inventory: s.inventory,
        side: s.side, done: s.done, achievements: s.achievements, log: s.log.slice(0, 30),
        sideDone: s.sideDone, seenChapters: s.seenChapters, eventTasks: s.eventTasks,
        savedAt: Date.now(),
      }));
    } catch { /* 无痕模式下就只在内存里走 */ }
    persist?.();
  };
  function load() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'); } catch { return {}; }
  }

  const quest = () => QUESTS[MAIN[s.mainIndex]] || null;
  const step = () => quest()?.steps[s.step] || null;
  const isDialogOpen = () => Boolean(ctx.isDialogOpen?.());
  const chapter = () => {
    const q = quest();
    if (q) return chapterOf(q.chapter);
    return s.ending ? { id: 'done', no: '终章', title: '回声之后', sub: '故事讲完了，校园还在。' } : chapterOf('p0');
  };

  function spotOf(st, q = quest()) {
    if (!st) return null;
    if (Number.isFinite(st.x) && Number.isFinite(st.z)) return { x: st.x, z: st.z };
    const placeSpot = p => (p ? { x: p.spot?.[0] ?? p.x, z: p.spot?.[1] ?? p.z } : null);
    if (st.npc && NPC[st.npc]) return placeSpot(PLACE[NPC[st.npc].place]);
    return placeSpot(PLACE[st.at || q?.place || 'gate']);
  }

  // ---------- 属性 ----------
  function applyEffect(effect = {}) {
    const st = s.stats;
    if (effect.stamina) st.stamina = clamp(st.stamina + effect.stamina, 0, 100);
    if (effect.mood) st.mood = clamp(st.mood + effect.mood, 0, 100);
    if (effect.rep) st.rep = clamp(st.rep + effect.rep, 0, 100);
    if (effect.echo) st.echoes = clamp(st.echoes + effect.echo, 0, 12);
    if (effect.credits) st.credits += effect.credits;
    if (effect.item) s.inventory[effect.item] = (s.inventory[effect.item] || 0) + 1;
    if (effect.part) state.resources.parts = (state.resources.parts || 0) + effect.part;
    if (effect.wood) state.resources.wood = (state.resources.wood || 0) + effect.wood;
    checkAchievements();
  }
  const effectText = effect => Object.entries(effect || {})
    .filter(([k]) => ['stamina', 'mood', 'rep', 'echo', 'credits'].includes(k))
    .map(([k, v]) => ({ stamina: '体力', mood: '心情', rep: '声望', echo: '回声', credits: '学分' })[k] + (v > 0 ? '+' : '') + v)
    .join(' · ');

  function checkAchievements() {
    const view = { stats: s.stats, visited: s.visited, sideDone: s.sideDone, hours: s.hours, ending: s.ending };
    for (const a of ACHIEVEMENTS) {
      if (s.achievements.includes(a.id)) continue;
      if (a.test(view)) {
        s.achievements.push(a.id);
        say('成就解锁：' + a.title);
        log('成就 · ' + a.title);
      }
    }
  }
  function log(text) {
    s.log.unshift({ at: Date.now(), text });
    s.log = s.log.slice(0, 30);
  }

  // ---------- 章节卡 / 任务完成 ----------
  function chapterCard(ch) {
    if (!ch || s.seenChapters.includes(ch.id)) return;
    s.seenChapters.push(ch.id);
    document.querySelectorAll('.echo-chapter-card').forEach(node => node.remove());
    const card = document.createElement('div');
    card.className = 'echo-chapter-card';
    card.innerHTML = `<p class="no"></p><h2></h2><p class="sub"></p>`;
    card.querySelector('.no').textContent = ch.no;
    card.querySelector('h2').textContent = ch.title;
    card.querySelector('.sub').textContent = ch.sub;
    document.body.append(card);
    requestAnimationFrame(() => card.classList.add('in'));
    const close = () => { card.classList.remove('in'); setTimeout(() => card.remove(), 500); };
    card.addEventListener('click', close);
    setTimeout(close, 4200);
  }

  function startQuest(index = s.mainIndex, { silent = false } = {}) {
    s.mainIndex = index; s.step = 0; s.stepDone = 0;
    const q = quest();
    if (!q) return finishAll();
    s.started = true;
    const ch = chapterOf(q.chapter);
    if (!s.seenChapters.includes(ch.id)) chapterCard(ch);
    if (!silent) say(q.summary + (index === 0 ? ' 跟着左上角目标走，靠近后按 Q 或点交互。' : ''));
    saveNow();
    enterStep();
  }

  function enterStep() {
    const q = quest(), st = step();
    if (!q || !st) return;
    s.stepDone = 0;
    if (st.t === 'wait') st._left = st.seconds || 5;
    if (st.t === 'choose' && !isDialogOpen()) {
      setTimeout(() => { if (!isDialogOpen()) openChoice(st); }, 300);
    }
    saveNow();
  }

  function openChoice(st) {
    const options = st.options.filter(o => {
      if (!o.need) return true;
      if (o.need.rep && s.stats.rep < o.need.rep) return false;
      if (o.need.side && s.sideDone < o.need.side) return false;
      return true;
    });
    menus?.storyChoice(st.text, options, pick => {
      if (pick.flag !== undefined) s.flags[pick.flag] = true;
      s.flags['choice:' + (pick.key || '')] = true;
      if (pick.reply) say(pick.reply);
      if (quest()?.ending) return finishStory(pick.key);
      nextStep();
    });
  }

  function nextStep() {
    const q = quest();
    if (!q) return;
    if (s.step + 1 < q.steps.length) {
      s.step++; s.stepDone = 0; enterStep();
    } else {
      completeQuest();
    }
  }

  function completeQuest() {
    const q = quest();
    if (!q) return;
    if (q.reward) applyEffect(q.reward);
    const inChapter = MAIN.filter(id => QUESTS[id].chapter === q.chapter);
    const chapterBonus = inChapter[inChapter.length - 1] === q.id ? 1 : 0;
    if (chapterBonus) s.stats.credits += chapterBonus;
    s.done[q.id] = true;
    log('完成 · ' + q.title);
    const reward = [effectText(q.reward), chapterBonus ? '学分+1' : ''].filter(Boolean).join(' · ');
    say('任务完成：' + q.title + (reward ? ' · ' + reward : ''));
    const next = QUESTS[MAIN[s.mainIndex + 1]];
    if (!next) { s.mainIndex++; return finishAll(); }
    if (next.chapter !== q.chapter) chapterCard(chapterOf(next.chapter));
    s.mainIndex++; s.step = 0; s.stepDone = 0;
    saveNow();
    setTimeout(() => { if (!isDialogOpen()) enterStep(); }, 600);
  }

  function finishStory(key) {
    const ending = ENDINGS[key] || ENDINGS.new;
    const q = quest();
    if (q && !s.done[q.id]) {
      if (q.reward) applyEffect(q.reward);
      const inChapter = MAIN.filter(id => QUESTS[id].chapter === q.chapter);
      if (inChapter[inChapter.length - 1] === q.id) s.stats.credits += 1;
      s.done[q.id] = true;
    }
    s.mainIndex = MAIN.length;
    s.step = 0;
    s.ending = ending.id;
    s.stats.mood = clamp(s.stats.mood + 10, 0, 100);
    s.stats.rep = clamp(s.stats.rep + 10, 0, 100);
    checkAchievements();
    saveNow();
    menus?.storyEnding(ending, s);
  }

  function finishAll() {
    if (s.ending) return;
    finishStory('new');
  }

  // ---------- 交互 ----------
  function sideGoal() {
    const a = sideStep();
    if (!a) return null;
    const st = a.step;
    if (st.t === 'fish') return { x: ctx.lakeBank.x, z: ctx.lakeBank.z, r: 22, text: st.text, passive: true };
    if (st.t === 'mission') return { ...PLACE.gate, r: 16, text: st.text, passive: true };
    if (!['talk', 'npc', 'take', 'do', 'reach'].includes(st.t)) return null;
    const p = spotOf(st, { place: a.data.place });
    if (!p) return null;
    return { x: p.x, z: p.z, r: st.t === 'reach' ? 16 : 14, text: st.text, side: true };
  }

  function currentGoal() {
    if (!s.started) return null;
    const q = quest(), st = step();
    if (!q || !st) return sideGoal();
    if (['talk', 'npc', 'take', 'do'].includes(st.t)) {
      const p = spotOf(st, q);
      if (!p) return null;
      return { x: p.x, z: p.z, r: Math.max(st.r || 18, 12), label: actionLabel(st), text: st.text, step: st };
    }
    if (st.t === 'reach') {
      const p = spotOf(st, q);
      return p ? { x: p.x, z: p.z, r: Math.max(st.r || 18, 14), text: st.text, passive: true } : null;
    }
    if (st.t === 'fish') {
      return { x: ctx.lakeBank.x, z: ctx.lakeBank.z, r: 22, text: st.text, passive: true };
    }
    if (st.t === 'mission') {
      const p = PLACE.gate;
      return { x: p.x, z: p.z, r: 14, text: st.text, passive: true };
    }
    return null;
  }

  function actionLabel(st) {
    if (st.t === 'talk') return '和 ' + (SPEAKERS[st.who] || st.who) + ' 说话';
    if (st.t === 'npc') return '和 ' + (SPEAKERS[st.npc] || NPC[st.npc]?.name || '同学') + ' 说话';
    if (st.t === 'take') return '捡起 ' + st.item;
    if (st.t === 'do') return st.label + (st.repeat > 1 ? '（' + (s.stepDone + 1) + '/' + st.repeat + '）' : '');
    return '';
  }

  function actionAt(pose) {
    if (!s.started || state.quest || state.route) return null;
    const st = step();
    if (!st || !['talk', 'npc', 'take', 'do'].includes(st.t)) return null;
    const p = spotOf(st);
    if (!p || dist(pose, p) > Math.max(st.r || 18, 12)) return null;
    return { label: actionLabel(st), run: () => interact() };
  }

  function interact() {
    if (!s.started) return false;
    const st = step();
    if (!st) return false;
    const q = quest();
    if (st.t === 'talk' || st.t === 'npc') {
      const who = st.who || st.npc;
      menus?.storyScene(SPEAKERS[who] || NPC[who]?.name || '校园回声', st.lines || [], () => nextStep());
      return true;
    }
    if (st.t === 'take') {
      s.inventory[st.item] = (s.inventory[st.item] || 0) + 1;
      say('拿到了：' + st.item);
      log('获得 · ' + st.item);
      nextStep();
      return true;
    }
    if (st.t === 'do') {
      s.stepDone++;
      if (s.stepDone >= (st.repeat || 1)) {
        say(st.label + ' · 完成');
        nextStep();
      } else {
        say(st.label + ' ' + s.stepDone + '/' + st.repeat);
        saveNow();
      }
      return true;
    }
    return false;
  }

  // ---------- 支线 ----------
  function acceptSide(id) {
    if (!s.started || !SIDE[id] || s.side[id]) return false;
    if (sideQuest()) { say('先把手头这条支线做完，再接新的。'); return false; }
    s.side[id] = { step: 0, done: false };
    say('接下支线：' + SIDE[id].title);
    log('支线 · ' + SIDE[id].title);
    saveNow();
    return true;
  }
  function sideQuest() {
    for (const [id, prog] of Object.entries(s.side)) {
      if (!prog.done) return { id, progress: prog, data: SIDE[id] };
    }
    return null;
  }
  function sideStep() {
    const a = sideQuest();
    if (!a) return null;
    return { ...a, step: a.data.steps[a.progress.step] };
  }
  function sideActionAt(pose) {
    if (!s.started) return null;
    const a = sideStep();
    if (!a || a.step.t !== 'do') return null;
    const p = spotOf(a.step, { place: a.data.place });
    if (!p || dist(pose, p) > (a.step.r || 14)) return null;
    return {
      label: a.step.label + '（' + (s.side[a.id].stepDone || 0) + '/' + a.step.repeat + '）',
      run: () => sideInteract(),
    };
  }
  function sideInteract() {
    const a = sideStep();
    if (!a || a.step.t !== 'do') return false;
    const prog = s.side[a.id];
    prog.stepDone = (prog.stepDone || 0) + 1;
    if (prog.stepDone >= (a.step.repeat || 1)) { prog.stepDone = 0; sideAdvance(a.id); }
    else say(a.step.label + ' ' + prog.stepDone + '/' + a.step.repeat);
    saveNow();
    return true;
  }
  function sideAdvance(id, { silent = false } = {}) {
    const prog = s.side[id], data = SIDE[id];
    if (!prog || !data) return;
    if (prog.step + 1 >= data.steps.length) {
      prog.done = true; s.sideDone++;
      applyEffect(data.reward);
      say('支线完成：' + data.title + (effectText(data.reward) ? ' · ' + effectText(data.reward) : ''));
      log('支线完成 · ' + data.title);
      checkAchievements();
    } else {
      prog.step++;
      if (!silent) say('支线：' + data.steps[prog.step].text);
    }
    saveNow();
  }
  function tickSide(pose, hours) {
    const a = sideStep();
    if (!a) return;
    const st = a.step, prog = s.side[a.id];
    if (st.t === 'reach') {
      const p = spotOf(st, { place: a.data.place });
      if (p && dist(pose, p) <= Math.max(st.r || 18, 12)) sideAdvance(a.id);
    } else if (st.t === 'take') {
      const p = spotOf(st, { place: a.data.place });
      if (p && dist(pose, p) <= Math.max(st.r || 12, 12)) {
        s.inventory[st.item] = (s.inventory[st.item] || 0) + 1;
        say('拿到了：' + st.item);
        sideAdvance(a.id);
      }
    } else if (st.t === 'condition') {
      if ((!st.hours || inWindow(hours, st.hours)) && (!st.weather || st.weather.includes(s.weather))) sideAdvance(a.id);
    } else if (st.t === 'fish' || st.t === 'mission') {
      // 由钓鱼 / 任务完成回调推进
    }
  }

  // ---------- 随机事件 ----------
  let nextEvent = Date.now() + 70000 + Math.random() * 60000;
  const lastEvent = {};
  function fireEvent(pose, hours, placeId, riding) {
    const chapterIndex = s.ending ? CHAPTERS.length : CHAPTERS.findIndex(ch => ch.id === quest()?.chapter);
    const pool = EVENTS.filter(e => {
      const c = e.cond || {};
      if (c.minChapter && chapterIndex < c.minChapter) return false;
      if (c.place && !c.place.includes(placeId)) return false;
      if (c.weather && !c.weather.includes(s.weather)) return false;
      if (c.hours && !inWindow(hours, c.hours)) return false;
      if (c.riding && !riding) return false;
      if (lastEvent[e.id] && Date.now() - lastEvent[e.id] < (e.cooldown || 240) * 1000) return false;
      return true;
    });
    if (!pool.length) return;
    const total = pool.reduce((n, e) => n + (e.weight || 1), 0);
    let roll = Math.random() * total;
    const ev = pool.find(e => (roll -= (e.weight || 1)) <= 0) || pool[0];
    lastEvent[ev.id] = Date.now();
    s.log.unshift({ at: Date.now(), text: '事件 · ' + ev.title });
    s.log = s.log.slice(0, 30);
    if (ev.set?.weather) ctx.setWeather?.(ev.set.weather);
    if (ev.effect) applyEffect(ev.effect);
    const lines = ev.lines || [];
    if (ev.options) {
      menus?.storyChoice(lines.map(l => l.text).join('\n'), ev.options, pick => {
        if (pick.effect) applyEffect(pick.effect);
        if (pick.reply) say(pick.reply);
        saveNow();
      });
    } else {
      say(lines.map(l => l.text).join(' '));
    }
    if (ev.quest) {
      s.eventTasks.unshift({ ...ev.quest, until: Date.now() + ev.quest.seconds * 1000, done: false });
      s.eventTasks = s.eventTasks.slice(0, 3);
      setTimeout(() => say('临时任务：' + ev.quest.title + ' · ' + Math.round(ev.quest.seconds / 60) + ' 分钟内'), 1600);
    }
    saveNow();
  }
  function tickEvents(now, pose, hours, placeId, riding) {
    // 临时任务：到点给奖励，超时作废
    for (const task of s.eventTasks) {
      if (task.done) continue;
      if (Date.now() > task.until) { task.done = true; task.failed = true; continue; }
      const p = PLACE[task.place];
      if (p && dist(pose, p) < 16) {
        task.done = true;
        applyEffect({ mood: 3, rep: 2 });
        say('临时任务完成：' + task.title);
      }
    }
    s.eventTasks = s.eventTasks.filter(t => !t.done);
    if (isDialogOpen() || state.quest || state.route) return;
    if (now < nextEvent) return;
    nextEvent = now + 110000 + Math.random() * 110000;
    fireEvent(pose, hours, placeId, riding);
  }

  // ---------- 每帧 ----------
  let lastSave = 0;
  function tick(dt, now, pose, info) {
    s.hours = info.hours;
    s.weather = info.weather;
    if (info.visited && info.visited !== s.visited) { s.visited = info.visited; checkAchievements(); }
    if (!s.started) return;

    // 体力：动起来掉，站着回
    const moving = info.speed > 1.2;
    s.stats.stamina = clamp(s.stats.stamina + (moving ? -0.35 : 0.5) * dt, 0, 100);
    if (s.stats.stamina <= 0 && !s.tired) { s.tired = true; say('体力见底了，站一会儿再走。'); }
    if (s.stats.stamina > 15) s.tired = false;
    s.stats.mood = clamp(s.stats.mood - 0.01 * dt, 0, 100);

    if (state.quest || state.route) { tickEvents(now, pose, info.hours, info.placeId, info.riding); return; }
    if (isDialogOpen()) return;

    const st = step();
    if (!st) {
      tickSide(pose, info.hours);
      tickEvents(now, pose, info.hours, info.placeId, info.riding);
      return;
    }
    if (st.t === 'reach') {
      const p = spotOf(st);
      if (p && dist(pose, p) <= Math.max(st.r || 18, 14)) {
        if (!st.hours || inWindow(info.hours, st.hours) || st.loose) nextStep();
        else if (!st._warned) { st._warned = true; say(st.lateText || '现在还不是时候。'); }
      }
    } else if (st.t === 'wait') {
      st._left = Math.max(0, (st._left ?? st.seconds) - dt);
      if (st._left <= 0) nextStep();
    } else if (st.t === 'condition') {
      if ((!st.hours || inWindow(info.hours, st.hours)) && (!st.weather || st.weather.includes(s.weather))) nextStep();
    } else if (st.t === 'choose') {
      if (!isDialogOpen() && !st._opening) { st._opening = true; openChoice(st); }
    } else if (st.t === 'fish') {
      const p = ctx.lakeBank;
      if (dist(pose, p) <= 22) {
        // 站在钓点就提示，实际钓鱼从菜单里开
      }
    }
    tickSide(pose, info.hours);
    tickEvents(now, pose, info.hours, info.placeId, info.riding);
    if (now - lastSave > 15000) { lastSave = now; saveNow(); }
  }

  // ---------- 给界面的数据 ----------
  function objective() {
    if (!s.started) return '去南门找老周报到';
    if (s.ending) {
      const a = sideStep();
      return a ? '支线：' + a.step.text : '主线已通关 · 可以继续自由探索';
    }
    const st = step();
    if (!st) return '自由探索';
    if (st.t === 'wait') return st.text + '（' + Math.ceil(st._left ?? st.seconds) + 's）';
    if (st.t === 'do') return st.text + '（' + s.stepDone + '/' + st.repeat + '）';
    if (st.t === 'choose') return st.text;
    if (st.t === 'condition') return st.text;
    if (st.t === 'mission') return st.text;
    if (st.t === 'fish') return st.text;
    return st.text;
  }

  function hud() {
    const q = s.started ? quest() : null, ch = chapter();
    const idx = s.mainIndex;
    return {
      started: s.started, finished: Boolean(s.ending), chapterNo: ch.no, chapterTitle: ch.title,
      questTitle: q?.title || '', objective: objective(),
      step: s.step, steps: q?.steps.length || 0,
      percent: Math.round((idx / MAIN.length) * 100), stats: s.stats,
      eventTask: s.eventTasks.find(t => !t.done) || null,
      side: sideQuest(),
    };
  }

  function page() {
    const ch = chapter();
    const q = s.started ? quest() : null;
    const sideList = Object.values(SIDE).map(d => {
      const prog = s.side[d.id];
      const unlocked = Boolean(s.ending) || CHAPTERS.findIndex(c => c.id === d.chapter) <= CHAPTERS.findIndex(c => c.id === (q?.chapter || 'p0'));
      return { ...d, unlocked, state: prog ? (prog.done ? 'done' : 'doing') : (unlocked ? 'open' : 'locked'), step: prog?.step || 0 };
    });
    return {
      chapter: ch, quest: q, stepIndex: s.step, stats: s.stats, inventory: s.inventory,
      mainIndex: s.mainIndex, mainTotal: MAIN.length, side: sideList, flags: s.flags,
      achievements: ACHIEVEMENTS.map(a => ({ ...a, got: s.achievements.includes(a.id) })),
      ending: s.ending ? ENDINGS[s.ending] : null, badges: badges(), log: s.log,
      eventTasks: s.eventTasks.filter(t => !t.done), finished: Boolean(s.ending),
      progress: mainProgress(),
    };
  }

  function mainProgress() {
    return CHAPTERS.map(c => {
      const ids = MAIN.filter(id => QUESTS[id].chapter === c.id);
      const done = ids.filter(id => s.done[id]).length;
      return { ...c, done, total: ids.length, state: done === ids.length ? 'done' : (ids.includes(MAIN[s.mainIndex]) ? 'current' : (done > 0 ? 'doing' : 'locked')) };
    });
  }
  function badges() {
    const out = [];
    if (s.ending && ENDINGS[s.ending]) out.push(ENDINGS[s.ending].badge);
    for (const id of ['known','warm']) {
      const a = ACHIEVEMENTS.find(item => item.id === id);
      if (a && s.achievements.includes(id)) out.push(a.title);
    }
    return out;
  }

  // ---------- 对外 ----------
  function start() {
    if (s.started && s.ending) return false;
    if (!s.started) { nextEvent = Date.now() + 90000; startQuest(0); s.started = true; saveNow(); return true; }
    enterStep();
    return true;
  }
  function resume() {
    if (!s.started) return start();
    if (s.ending) return false;
    enterStep();
    say('继续：' + objective());
    return true;
  }
  function restore() {
    if (!s.started || s.ending) return false;
    enterStep();
    return true;
  }
  function reset() {
    try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
    location.reload();
  }
  function notify(kind, payload) {
    const st = step();
    if (!st) { checkSideNotify(kind, payload); return; }
    if (kind === 'mission' && st.t === 'mission' && st.kind === payload) nextStep();
    if (kind === 'fish' && st.t === 'fish') nextStep();
    checkSideNotify(kind, payload);
  }
  function checkSideNotify(kind, payload) {
    const a = sideStep();
    if (!a) return;
    if (kind === 'mission' && a.step.t === 'mission' && a.step.kind === payload) sideAdvance(a.id);
    if (kind === 'fish' && a.step.t === 'fish') {
      const prog = s.side[a.id];
      prog.fishCount = (prog.fishCount || 0) + 1;
      if (prog.fishCount >= (a.step.count || 1)) sideAdvance(a.id);
      else saveNow();
    }
  }

  // 仅调试模式下可用的跳步，用来跑通全流程验收
  function skip() {
    if (!new URLSearchParams(location.search).has('debug')) return false;
    if (!s.started || !step()) return false;
    nextStep();
    return true;
  }

  function eventNow() {
    if (!new URLSearchParams(location.search).has('debug')) return false;
    fireEvent(null, s.hours, state.closest?.id || 'gate', Boolean(state.bike));
    return true;
  }

  return {
    attach, start, resume, restore, reset, tick, notify, skip, eventNow,
    goal: currentGoal, actionAt, interact, sideActionAt,
    hud, page, acceptSide, save: saveNow,
    get state() { return s; },
    get current() { return { quest: quest(), step: step() }; },
  };
}
