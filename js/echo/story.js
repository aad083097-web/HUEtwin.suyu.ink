// 校园回声 · 剧情引擎
// 只做三件事：推进步骤、算属性和目标、把该演的东西交给界面。
import { PLACES, PLACE, NPC, STORY_SITES } from './world.mjs';
import { CHAPTERS, QUESTS, MAIN, SIDE, EVENTS, ENDINGS, ACHIEVEMENTS, SPEAKERS, BROADCAST_STEPS } from './story-data.js';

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
  let waitStep = null, waitTime = 0, sideWaitStep = null, sideWaitTime = 0;
  let lastSave = 0, nextEvent = 90, playTime = 0;
  const lastEvent = {};
  const s = {
    started: false, mainIndex: 0, step: 0, stepDone: 0, flags: {}, ending: null,
    stats: { stamina: 100, mood: 60, rep: 0, echoes: 0, credits: 0 },
    inventory: {}, side: {}, done: {}, achievements: [], log: [], hours: 12, weather: 'clear',
    sideDone: 0, visited: 0, seenChapters: [], eventTasks: [], puzzles: [], activeSide: null, tracking: 'main',
    ...save,
  };
  s.stats = { stamina: 100, mood: 60, rep: 0, echoes: 0, credits: 0, ...(save.stats || {}) };
  s.flags = save.flags || {};
  s.inventory = save.inventory || {};
  s.side = save.side || {};
  s.done = save.done || {};
  s.achievements = save.achievements || [];
  s.log = save.log || [];
  s.eventTasks = Array.isArray(save.eventTasks) ? save.eventTasks : [];
  s.puzzles = Array.isArray(save.puzzles) ? save.puzzles : [];
  s.activeSide = Object.hasOwn(save, 'activeSide') ? save.activeSide :
    Object.keys(s.side).find(id => SIDE[id] && !s.side[id].done) || null;
  // The starwatch quest formerly began with the weather check.
  if (save.version !== 2) {
    if (s.side.s8 && !s.side.s8.done) s.side.s8.step = 0;
    if (s.side.s4 && !s.side.s4.done) s.side.s4.stepDone = Math.min(s.side.s4.stepDone || 0, SIDE.s4.steps[0].repeat - 1);
  }
  for (let i = 0; i <= Math.min(s.mainIndex, MAIN.length - 1); i++) {
    const steps = QUESTS[MAIN[i]].steps;
    const completed = i < s.mainIndex ? steps.length : s.step;
    for (const st of steps.slice(0, completed)) {
      if (st.t === 'puzzle' && !s.puzzles.includes(st.id)) s.puzzles.push(st.id);
    }
  }

  const saveNow = () => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        version: 2, started: s.started, mainIndex: s.mainIndex, step: s.step, stepDone: s.stepDone,
        flags: s.flags, ending: s.ending, stats: s.stats, inventory: s.inventory,
        side: s.side, done: s.done, achievements: s.achievements, log: s.log.slice(0, 30),
        sideDone: s.sideDone, seenChapters: s.seenChapters, eventTasks: s.eventTasks,
        activeSide: s.activeSide, tracking: s.tracking, puzzles: s.puzzles, savedAt: Date.now(),
      }));
    } catch { /* 无痕模式下就只在内存里走 */ }
    persist?.();
  };
  function load() {
    try {
      const value = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  }

  const quest = () => QUESTS[MAIN[s.mainIndex]] || null;
  const step = () => quest()?.steps[s.step] || null;
  const stepCount = q => q?.id === 'c4-1' && s.flags['broadcast:small'] ? BROADCAST_STEPS.small : q?.steps.length || 0;
  const isDialogOpen = () => Boolean(ctx.isDialogOpen?.());
  const chapter = () => {
    const q = quest();
    if (q) return chapterOf(q.chapter);
    return s.ending ? { id: 'done', no: '终章', title: '回声之后', sub: '故事讲完了，校园还在。' } : chapterOf('p0');
  };

  function spotOf(st, q = quest()) {
    if (!st) return null;
    if (Number.isFinite(st.x) && Number.isFinite(st.z)) return { x: st.x, z: st.z, bearing: st.bearing };
    const placeSpot = p => {
      if (!p) return null;
      const [x, z] = p.taskSpot || p.spot || [p.x, p.z];
      return { x, z };
    };
    if (st.who==='zhou'&&st.at==='gate') return STORY_SITES.gateGuard;
    if (st.npc && NPC[st.npc]) {
      const [x,z,bearing]=NPC[st.npc].anchor;
      return {x,z,bearing};
    }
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
    setTimeout(close, 2500);
  }

  function startQuest(index = s.mainIndex, { silent = false } = {}) {
    s.mainIndex = index; s.step = 0; s.stepDone = 0;
    const q = quest();
    if (!q) return finishAll();
    s.started = true;
    const ch = chapterOf(q.chapter);
    if (!s.seenChapters.includes(ch.id)) chapterCard(ch);
    if (!silent) say(q.summary + (index === 0 ? (ctx.touchMode?' 沿任务标记走，面向附近目标后点按互动提示。':' 沿着任务标记走，瞄准附近目标，按 F 互动。') : ''));
    saveNow();
    enterStep();
  }

  function enterStep() {
    waitStep = null;
    waitTime = 0;
  }

  function openChoice(st) {
    const options = st.options.map(o => ({
      ...o, locked: (o.need?.rep || 0) > s.stats.rep || (o.need?.side || 0) > s.sideDone,
      note: o.need ? o.note + ` 当前声望 ${s.stats.rep}，已完成 ${s.sideDone} 条支线。` : o.note,
    }));
    menus?.storyChoice(st.text, options, pick => {
      if (step() !== st || pick.locked) return;
      if (pick.flag !== undefined) s.flags[pick.flag] = true;
      s.flags['choice:' + pick.key] = true;
      if (pick.reply) say(pick.reply);
      if (quest()?.ending) return finishStory(pick.key);
      nextStep();
    });
  }

  function nextStep() {
    const q = quest();
    if (!q) return;
    if (s.step + 1 < stepCount(q)) {
      s.step++; s.stepDone = 0; enterStep(); saveNow();
    } else {
      completeQuest();
    }
  }

  function completeQuest() {
    const q = quest();
    if (!q) return;
    if (s.done[q.id]) return;
    if (q.reward) applyEffect(q.reward);
    const broadcastBonus = q.id === 'c4-1' && s.flags['broadcast:big'] ? 8 : 0;
    if (broadcastBonus) applyEffect({ rep: broadcastBonus });
    const inChapter = MAIN.filter(id => QUESTS[id].chapter === q.chapter);
    const chapterBonus = inChapter[inChapter.length - 1] === q.id ? 1 : 0;
    if (chapterBonus) s.stats.credits += chapterBonus;
    s.done[q.id] = true;
    log('完成 · ' + q.title);
    const reward = [effectText(q.reward), broadcastBonus ? '加场声望+8' : '', chapterBonus ? '学分+1' : ''].filter(Boolean).join(' · ');
    say('任务完成：' + q.title + (reward ? ' · ' + reward : ''));
    const next = QUESTS[MAIN[s.mainIndex + 1]];
    if (!next) { s.mainIndex++; return finishAll(); }
    if (next.chapter !== q.chapter) chapterCard(chapterOf(next.chapter));
    s.mainIndex++; s.step = 0; s.stepDone = 0;
    enterStep();
    saveNow();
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
  function taskGoal(st, q, side = false) {
    if (!st) return null;
    const passive = !['talk', 'npc', 'take', 'do', 'puzzle', 'listen', 'choose'].includes(st.t);
    const explicit = Number.isFinite(st.x) && Number.isFinite(st.z);
    const nearest = explicit ? PLACES.reduce((a,b) => dist(st,a) <= dist(st,b) ? a : b).id : null;
    const place = st.t === 'fish' ? 'lake' : st.t === 'mission' ? 'gate' : st.at || nearest || NPC[st.npc]?.place || q?.place;
    const position = st.t === 'fish' ? ctx.lakeBank : st.t === 'mission' ? PLACE.gate : spotOf(st, q);
    if (!position) return null;
    const range = st.t === 'fish' ? 22 : st.t === 'wait' || st.t === 'condition' ? 55 : Math.max(st.r || 18, 12);
    return { ...position, r: range, label: actionLabel(st), text: st.text, passive, side, place, step: st };
  }

  function currentGoal() {
    if (!s.started) return null;
    const side = sideStep();
    if ((s.tracking === 'side' || s.ending) && side) return taskGoal(side.step, side.data, true);
    return taskGoal(step(), quest());
  }

  function track(which) {
    s.tracking = which === 'side' && sideStep() ? 'side' : 'main';
    saveNow();
  }

  function actionLabel(st) {
    if (st.t === 'talk') return '和 ' + (SPEAKERS[st.who] || st.who) + ' 说话';
    if (st.t === 'npc') return '和 ' + (SPEAKERS[st.npc] || NPC[st.npc]?.name || '同学') + ' 说话';
    if (st.t === 'take') return '捡起 ' + st.item;
    if (st.t === 'puzzle' || st.t === 'listen') return st.label;
    if (st.t === 'choose') return '作出选择';
    if (st.t === 'fish') return '在精工湖垂钓';
    if (st.t === 'do') return st.label + (st.repeat > 1 ? '（' + (s.stepDone + 1) + '/' + st.repeat + '）' : '');
    return '';
  }

  function actionAt(pose,actorPosition) {
    if (!s.started || state.quest || state.route || isDialogOpen() || pose.flying) return null;
    const goal = currentGoal();
    if (!goal || dist(pose, actorPosition??goal) > goal.r) return null;
    if (goal.side) return sideActionAt(pose);
    if (goal.passive) return null;
    return { label: goal.label, run: () => {
      if (step() === goal.step && !isDialogOpen()) interact();
    } };
  }

  function interact() {
    if (!s.started) return false;
    const st = step();
    if (!st) return false;
    if (st.t === 'puzzle') {
      menus?.storyPuzzle(st, () => {
        if (step() !== st) return;
        if (!s.puzzles.includes(st.id)) s.puzzles.push(st.id);
        log('复原 · ' + st.label);
        nextStep();
      });
      return true;
    }
    if (st.t === 'listen') {
      const broadcast = st.recordedLine && s.flags['tape:record'] ?
        { ...st, segments: [...st.segments, st.recordedLine] } : st;
      menus?.storyBroadcast(broadcast, () => { if (step() === st) nextStep(); });
      return true;
    }
    if (st.t === 'choose') { openChoice(st); return true; }
    if (st.t === 'talk' || st.t === 'npc') {
      const who = st.who || st.npc;
      menus?.storyScene(SPEAKERS[who] || NPC[who]?.name || '校园回声', st.lines || [], () => { if (step() === st) nextStep(); });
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
  function sideUnlocked(data) {
    return s.started && (Boolean(s.ending) ||
      CHAPTERS.findIndex(c => c.id === data.chapter) <= CHAPTERS.findIndex(c => c.id === quest()?.chapter));
  }

  function acceptSide(id) {
    const data = SIDE[id];
    if (!data || !sideUnlocked(data) || s.side[id]?.done) return false;
    if (!s.side[id]) {
      s.side[id] = { step: 0, done: false };
      log('支线 · ' + data.title);
    }
    s.activeSide = id;
    sideWaitStep = null;
    track('side');
    return true;
  }
  function sideQuest() {
    const id = s.activeSide, progress = s.side[id], data = SIDE[id];
    return progress && data && !progress.done && data.steps[progress.step] ? { id, progress, data } : null;
  }
  function sideStep() {
    const a = sideQuest();
    if (!a) return null;
    return { ...a, step: a.data.steps[a.progress.step] };
  }
  function sideActionAt(pose) {
    if (!s.started) return null;
    const a = sideStep();
    if (!a || !['do', 'take'].includes(a.step.t)) return null;
    const p = taskGoal(a.step, a.data, true);
    if (!p || dist(pose, p) > p.r) return null;
    return {
      label: a.step.t === 'take' ? p.label : a.step.label + '（' + (a.progress.stepDone || 0) + '/' + a.step.repeat + '）',
      run: () => {
        if (isDialogOpen() || sideStep()?.step !== a.step) return;
        if (a.step.t === 'take') {
          s.inventory[a.step.item] = (s.inventory[a.step.item] || 0) + 1;
          say('拿到了：' + a.step.item);
          sideAdvance(a.id);
        } else sideInteract();
      },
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
    if (!prog || !data || prog.done) return;
    if (prog.step + 1 >= data.steps.length) {
      prog.done = true; s.sideDone++;
      s.activeSide = null; s.tracking = 'main';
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
  function tickSide(dt, pose, hours) {
    const a = sideStep();
    if (!a) return;
    const st = a.step, p = taskGoal(st, a.data, true);
    if (sideWaitStep !== st) { sideWaitStep = st; sideWaitTime = 0; }
    if (!p || pose.flying || dist(pose, p) > p.r) return;
    if (st.t === 'reach') sideAdvance(a.id);
    else if (st.t === 'condition' && (!st.hours || inWindow(hours, st.hours)) &&
      (!st.weather || st.weather.includes(s.weather))) sideAdvance(a.id);
    else if (st.t === 'wait') {
      sideWaitTime += dt;
      if (sideWaitTime >= st.seconds) sideAdvance(a.id);
    }
  }

  // ---------- 校园偶遇 ----------
  function fireEvent(hours, placeId, riding) {
    const chapterIndex = s.ending ? CHAPTERS.length : CHAPTERS.findIndex(ch => ch.id === quest()?.chapter);
    const pool = EVENTS.filter(e => {
      const c = e.cond || {};
      if (c.minChapter && chapterIndex < c.minChapter) return false;
      if (c.place && !c.place.includes(placeId)) return false;
      if (c.weather && !c.weather.includes(s.weather)) return false;
      if (c.hours && !inWindow(hours, c.hours)) return false;
      if (c.riding && !riding) return false;
      if (lastEvent[e.id] !== undefined && playTime - lastEvent[e.id] < (e.cooldown || 240)) return false;
      return true;
    });
    if (!pool.length) return;
    const total = pool.reduce((n, e) => n + (e.weight || 1), 0);
    let roll = Math.random() * total;
    const ev = pool.find(e => (roll -= (e.weight || 1)) <= 0) || pool[0];
    lastEvent[ev.id] = playTime;
    s.log.unshift({ at: Date.now(), text: '事件 · ' + ev.title });
    s.log = s.log.slice(0, 30);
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
  function tickEvents(pose, hours, placeId, riding, canTrigger) {
    // 临时任务：到点给奖励，超时作废
    for (const task of s.eventTasks) {
      if (task.done) continue;
      if (Date.now() > task.until) { task.done = true; task.failed = true; continue; }
      const p = PLACE[task.place];
      if (canTrigger && p && !pose.flying && dist(pose, p) < 16) {
        task.done = true;
        applyEffect({ mood: 3, rep: 2 });
        say('临时任务完成：' + task.title);
        log('完成 · ' + task.title);
      }
    }
    const activeTasks = s.eventTasks.filter(t => !t.done);
    if (activeTasks.length !== s.eventTasks.length) { s.eventTasks = activeTasks; saveNow(); }
    if (!canTrigger || playTime < nextEvent || actionAt(pose)) return;
    nextEvent = playTime + 110 + Math.random() * 110;
    fireEvent(hours, placeId, riding);
  }

  // ---------- 每帧 ----------
  function tick(dt, now, pose, info) {
    s.hours = info.hours;
    s.weather = info.weather;
    if (!s.started) return;
    if (info.visited !== s.visited) s.visited = info.visited;
    const canPlay = !state.quest && !state.route && !isDialogOpen() && !info.paused;
    if (canPlay) {
      playTime += dt;
      if (!info.riding && !pose.flying) {
        s.stats.stamina = clamp(s.stats.stamina + (info.sprinting ? -1.15 : 1.1) * dt, 0, 100);
        if (s.stats.stamina <= 0 && !s.tired) { s.tired = true; say('体力见底，步行或停下可恢复奔跑。'); }
        if (s.stats.stamina >= 15) s.tired = false;
      }
      const st = step(), goal = taskGoal(st, quest());
      const atGoal = goal && !pose.flying && dist(pose, goal) <= goal.r;
      if (st?.t === 'reach' && atGoal && (!st.hours || st.loose || inWindow(info.hours, st.hours))) nextStep();
      else if (st?.t === 'wait' && atGoal) {
        if (waitStep !== st) { waitStep = st; waitTime = 0; }
        waitTime += dt;
        if (waitTime >= st.seconds) nextStep();
      } else if (st?.t === 'condition' && atGoal &&
        (!st.hours || inWindow(info.hours, st.hours)) &&
        (!st.weather || st.weather.includes(s.weather))) nextStep();
      tickSide(dt, pose, info.hours);
      checkAchievements();
    }
    tickEvents(pose, info.hours, info.placeId, info.riding, canPlay && !pose.flying);
    if (now - lastSave > 15000) { lastSave = now; saveNow(); }
  }

  // ---------- 给界面的数据 ----------
  function objective() {
    if (!s.started) return '去南门找老周报到';
    const a = sideStep();
    if ((s.tracking === 'side' || s.ending) && a) {
      const t = a.step;
      return '支线：' + t.text + (t.t === 'wait' ? '（' + Math.ceil(t.seconds - sideWaitTime) + ' 秒）' : '');
    }
    if (s.ending) return '主线已通关 · 可以继续自由探索';
    const st = step();
    if (!st) return '自由探索';
    if (st.t === 'wait') return st.text + '（' + Math.ceil(st.seconds - waitTime) + ' 秒）';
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
      step: s.step, steps: stepCount(q), tracking: s.tracking,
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
      const unlocked = sideUnlocked(d);
      return { ...d, unlocked, state: prog ? (prog.done ? 'done' : s.activeSide === d.id ? 'doing' : 'paused') : (unlocked ? 'open' : 'locked'), step: prog?.step || 0 };
    });
    return {
      chapter: ch, quest: q && { ...q, steps: q.steps.slice(0, stepCount(q)) }, stepIndex: s.step,
      stats: s.stats, inventory: s.inventory, sideDone: s.sideDone, tracking: s.tracking,
      puzzles: Object.values(QUESTS).flatMap(quest => quest.steps.filter(st => st.id && s.puzzles.includes(st.id))),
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
    if (!s.started) startQuest(0);
    return true;
  }
  function resume() {
    if (!s.started) return start();
    if (s.ending) return false;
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
    fireEvent(s.hours, state.closest?.id || 'gate', Boolean(state.bike));
    return true;
  }

  return {
    attach, start, resume, restore, reset, tick, notify, skip, eventNow,
    goal: currentGoal, actionAt, interact, sideActionAt,
    hud, page, acceptSide, track, save: saveNow,
    get state() { return s; },
    get current() { return { quest: quest(), step: step() }; },
  };
}
