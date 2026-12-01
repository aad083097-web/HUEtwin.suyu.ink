import * as THREE from 'three';
import { PLACES, PLACE, KINDS, CHALLENGE } from './world.mjs';
import { createWorld } from './scene.js';
import { createActors } from './actors.js';
import { createMinimap } from './minimap.js';
import { createMenus } from './menus.js';
import { createLife, lakeBank } from './life.js';
import { createStory } from './story.js';

const labels={explore:'自由探索',survival:'轻生存',create:'创造'};
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const timed=(seconds)=>[Math.floor(seconds/60),Math.floor(seconds%60)].map(n=>String(n).padStart(2,'0')).join(':');
const installed=(new URL(location.href)).searchParams;
const seed={id:'intro',place:'lake',kind:'clue',x:-37,z:-35,angle:0,title:'试游路标',text:'找见倒映在水里的那一小片天空。下一站去有红砖步桥的教学楼。',author:'校园回声 · 试玩',type:'board'};
const byId=id=>document.getElementById(id);
export async function api(path,options={}) {
  const {method='GET',data}=options;
  const response=await fetch(new URL('echo-api/'+path,location.href), {method,cache:'no-store',
    ...(method==='GET'?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(data||{})})});
  if(!response.ok) {
    const failure=await response.json().catch(()=>null);
    throw Error(failure?.error||'校园服务暂时不可用');
  }
  return response.json();
}
export function startEcho(twin, ui, previewPose = null) {
  const {walk,camera,renderer,scene,weather,time,season,applyClimate,requestRender}=twin;
  document.body.classList.add('echo-play');
  document.title='校园回声 · 河北工程大学';
  document.body.insertAdjacentHTML('beforeend', `
  <header class="echo-top">
    <div class="echo-mark"><span aria-hidden="true">↟</span><div><strong>校园回声</strong><small id="echo-place">南门</small></div></div>
    <div class="echo-mode" id="echo-current-mode">自由探索</div>
    <div class="echo-top-actions"><button id="echo-view" type="button" aria-label="切换第一和第三人称" title="切换第一 / 第三人称（V）">视角</button><button id="echo-map" type="button" title="校园地图（M）">地图</button><button id="echo-env" type="button" title="环境与画质（E）">环境</button><button id="echo-help" type="button" title="快捷键（H）" aria-controls="echo-keys">按键</button><a id="echo-library" href="?echo=1&amp;view=library-preview" aria-label="回到图书馆预览">回图书馆</a><a id="echo-exit" href="?view=overview" aria-label="退出游戏，只看建筑">只看建筑</a></div>
  </header>
  <aside id="echo-mission" class="echo-mission" aria-label="当前任务" hidden>
    <button type="button" class="echo-quest-menu" id="echo-quest-menu" aria-label="当前任务详情">↗</button>
    <h2 id="echo-mission-title"></h2><p id="echo-objective"></p>
    <div class="echo-progress"><span id="echo-track"></span><output id="echo-resources"></output></div>
  </aside>
  <div class="echo-aim" aria-hidden="true"></div>
  <div class="echo-prompt">
    <button type="button" id="echo-interact" hidden></button>
    <output id="echo-speed" hidden></output>
    <button type="button" id="echo-bell" aria-label="响车铃" hidden>车铃</button>
  </div>
  <nav class="echo-dock" aria-label="游戏菜单">
    <button type="button" data-tab="explore">探索</button><button type="button" data-tab="story">剧情</button>
    <button type="button" data-tab="create">创造</button><button type="button" data-tab="journal">日记</button>
    <button type="button" data-tab="partner">搭档</button>
  </nav>
  <p class="echo-toast" id="echo-toast" role="status" hidden></p>
  <section class="echo-keys" id="echo-keys" aria-label="快捷键" hidden>
    <header><h2>快捷键</h2><button type="button" id="echo-keys-close" aria-label="关闭快捷键">关闭</button></header>
    <dl id="echo-keys-list"></dl>
    <p class="echo-keys-note">按 H 开关这张表 · Esc 也能关</p>
  </section>
  <dialog class="echo-dialog" id="echo-dialog">
    <header><h2 id="echo-dialog-title"></h2><button type="button" id="echo-close">关闭</button></header>
    <div class="echo-content" id="echo-content"></div>
  </dialog>`);
  const state={mode:'explore',visitor:null,boards:[seed],routes:[],journal:[],quest:null,route:null,ai:false,
    bike:null,closest:PLACE.gate,resources:{wood:0,parts:0},collected:new Set(),visited:new Set(),
    best:0,photos:[],routeDraft:null,conversation:[],life:{}};
  try {
    const saved=JSON.parse(localStorage.getItem('campus-echo-play')||'{}');
    state.collected=new Set(saved.collected||[]);state.visited=new Set(saved.visited||[]);
    state.best=saved.best||0;state.resources={...state.resources,...saved.resources};
    state.photos=saved.photos||[];state.routeDraft=saved.routeDraft||null;state.life=saved.life||{};
  } catch { /* Sandbox storage may be unavailable. */ }
  const persist=()=>{
    try {localStorage.setItem('campus-echo-play',JSON.stringify({collected:[...state.collected],visited:[...state.visited],
      resources:state.resources,best:state.best,photos:state.photos,routeDraft:state.routeDraft,life:state.life}));} catch { /* Current session can continue. */ }
  };
  const life=createLife(state.life,persist);
  const world=createWorld(twin);
  const actors=createActors(twin,world,{onTalk:npc=>menus.npc(npc),onPet:()=>menus.pet()});
  const minimap=createMinimap(()=>menus.open('explore'));
  let destination=null;
  world.updateBoards(state.boards);
  const dialog=byId('echo-dialog');
  const interact=byId('echo-interact');
  let action=null,lastTick=0,noticeTimer=0,lastRefresh=0,unmounted=null;
  let storyPrev=null,lastHud=0;
  const say=(note)=>{
    const el=byId('echo-toast');el.textContent=note;el.hidden=false;
    clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{el.hidden=true;},3300);
  };
  const reportError=error=>say(error?.message||'操作暂未完成');
  let syncing=null, syncedAt=0;
  const merge=(list,incoming)=>{
    const map=new Map(list.filter(Boolean).map(item=>[item.id,item]));
    for(const item of incoming||[]) map.set(item.id,item);
    return [...map.values()].sort((a,b)=>b.date-a.date);
  };
  const sync=async()=>{
    syncing ||= (async()=>{
      // 第一次全量，之后只问「这次之后有什么新的」，别再每 24 秒拉一遍全站
      const data=await api('bootstrap'+(syncedAt?`?since=${syncedAt}`:''));
      if(data.partial) {
        state.boards=merge(state.boards,data.boards);
        state.routes=merge(state.routes,data.routes);
        state.journal=merge(state.journal,data.journal);
      } else {
        state.boards=data.boards||[];
        state.routes=data.routes||[];
        state.journal=data.journal||[];
        state.ai=data.ai;
        state.provider=data.provider;
      }
      state.visitor=data.visitor;
      syncedAt=data.serverTime||Date.now();
      state.boards=[seed,...state.boards.filter(board=>board.id!==seed.id)];
      world.updateBoards(state.boards);
      return state;
    })().finally(()=>{syncing=null;});
    return syncing;
  };
  // 认领了新身份之后要整份重来
  const resync=async()=>{syncedAt=0;state.boards=[];state.routes=[];state.journal=[];return sync();};
  const updateClimate=(changes)=>{
    if(changes.weather) {weather.set(changes.weather);weather.blend.jump();}
    if(changes.season) {season.set(changes.season);season.blend.jump();}
    if(Number.isFinite(changes.hours)) {time.playing=false;time.set(changes.hours);time.update(0);}
    ui.status();ui.clock();applyClimate();requestRender();
  };
  const mount=(place)=>{
    life.record('bike');
    unmounted=null;state.bike=place.id;walk.riding=true;walk.bikeSpeed=0;walk.lift=walk.velocity=0;
    world.rider(true,place.id);
    document.body.classList.add('echo-riding');
    byId('echo-speed').hidden=byId('echo-bell').hidden=false;
    say(walk.coarse?'按住前进踏板，左右转向，后退键刹车。':'W 踏车 · S 刹车 · A / D 转向 · B 车铃');
  };
  const dismount=(returnBike=false)=>{
    if(!state.bike) {if(returnBike&&unmounted){unmounted=null;world.rider(false);}return;}
    if(!returnBike) {
      const p=walk.pose();
      unmounted={phase:state.bike,x:p.x+1.35*Math.cos(THREE.MathUtils.degToRad(p.bearing)),z:p.z+1.35*Math.sin(THREE.MathUtils.degToRad(p.bearing)),bearing:p.bearing};
    } else unmounted=null;
    state.bike=null;walk.riding=false;walk.bikeSpeed=0;world.rider(false,null,unmounted);
    document.body.classList.remove('echo-riding');
    byId('echo-speed').hidden=byId('echo-bell').hidden=true;
    if(returnBike) say('自行车已归还');
  };
  const go=(place,{continuing=false}={})=>{
    if(!continuing) {dismount(true);destination=null;}
    walk.keys.clear();walk.flying=false;
    walk.landAt({x:place.x,z:place.z,bearing:place.bearing||0,pitch:place.pitch||0});
    dialog.close();requestRender();
  };
  // 剧情引擎：主线、支线、随机事件、属性都归它管
  const story=createStory({
    state, twin, say, go, persist, lakeBank,
    isDialogOpen:()=>dialog.open,
    setWeather:(key)=>updateClimate({weather:key}),
  });

  const selectMode=mode=>{
    state.mode=mode;
    byId('echo-current-mode').textContent=labels[mode];
    document.querySelectorAll('.echo-dock [data-tab]').forEach(button=>{
      const active=button.dataset.tab===mode;
      button.setAttribute('aria-pressed',String(active));
    });
  };
  const setQuest=(q)=>{
    state.quest=q;
    walk.flightDisabled=Boolean(q||state.route);
    document.body.classList.toggle('echo-timed',Boolean(q||state.route));
    missionDisplay();
  };
  const statsText=(stats)=>`体力 ${Math.round(stats.stamina)} · 心情 ${Math.round(stats.mood)} · 声望 ${stats.rep} · 回声 ${stats.echoes}`;
  const missionDisplay=()=>{
    const panel=byId('echo-mission');
    const timed=state.quest||state.route;
    const hud=story.hud();
    panel.hidden=!(timed||hud.started);
    if(!timed&&!hud.started) {world.target(null);return;}
    if(!timed) {
      byId('echo-mission-title').textContent=hud.chapterNo+' · '+(hud.finished?(hud.chapterTitle||'回声之后'):(hud.questTitle||'自由探索'));
      byId('echo-objective').textContent=hud.objective;
      byId('echo-track').textContent=hud.steps?Math.min(hud.step+1,hud.steps)+' / '+hud.steps:'';
      byId('echo-resources').textContent=statsText(hud.stats);
      const storyGoal=story.goal();
      world.target(storyGoal?{x:storyGoal.x,z:storyGoal.z}:null);
      return;
    }
    const goal=target();
    byId('echo-mission-title').textContent=state.quest?.name||state.route.title;
    byId('echo-objective').textContent=goal?.objective||'已到达终点';
    byId('echo-track').textContent=state.quest?.race?(timed.index+1)+' / 3':state.quest?(timed.index+1)+' / 4':(timed.index+1)+' / 3';
    byId('echo-resources').textContent=statsText(story.hud().stats);
    world.target(!state.route||state.route.hint?goal:null);
  };
  function startMission(kind) {
    if(state.quest?.before) stopMission();
    state.route=null;
    const isRace=kind==='race';
    const before={weather:weather.key,season:season.key,hours:time.hours};
    const useSnow=kind==='snow';
    const name=isRace?'校园计时骑行':useSnow?'雪夜送件':'雨夜送件';
    const initial=isRace?330:420;
    setQuest({name,index:0,seconds:initial,total:initial,battery:100,energy:100,before,useSnow,race:isRace,choice:null,lit:true,checkpoint:false});
    selectMode('survival');go(PLACE.gate);
    if(!isRace) updateClimate({weather:useSnow?'snowy':'rainy',season:useSnow?'winter':'autumn',hours:18.45});
    say('到南门自行车架，借一辆车出发。');
  }
  function stopMission(message) {
    const before=state.quest?.before;
    state.route=null;setQuest(null);selectMode('explore');
    if(before) updateClimate(before);
    if(message) say(message);
  }
  function startRoute(item) {
    if(state.quest) stopMission();
    state.route={...item,index:0,hint:false};
    setQuest(null);selectMode('explore');
    go(PLACE[item.stops[0]]);
    say('读线索找下一站。到达后按 Q 或点「找到了」。');
  }
  function target() {
    const q=state.quest;
    if(q) {
      if(q.index===0) return {...PLACE.gate,x:PLACE.gate.bike[0],z:PLACE.gate.bike[1],objective:'在南门借车'};
      if(q.race) {
        const list=[PLACE.library,PLACE.lake,PLACE.j01];
        return {...list[q.index-1],objective:'骑到'+list[q.index-1].name+'打卡'};
      }
      if(q.index===1) return {...PLACE.lake,x:seed.x,z:seed.z,objective:'到精工湖读路标，选择下一段路线'};
      if(q.index===2&&!q.checkpoint) return q.choice==='shortcut'
        ? {x:-110,z:99,objective:'经过樱花大道岔口'}
        : {x:7,z:113,objective:'沿有路灯的南北路领补给'};
      return {...PLACE[CHALLENGE[q.index]],objective:q.index===2?'到 J01 取件':'到图书馆交付包裹'};
    }
    if(state.route) {
      const g=state.route;
      return {...PLACE[g.stops[g.index]],objective:g.clues[g.index]};
    }
    const storyGoal=story.goal();
    if(storyGoal) return {...storyGoal,objective:(storyGoal.side?'支线：':'')+(storyGoal.text||storyGoal.label||'继续剧情')};
    return null;
  }
  function advance(arrived) {
    const q=state.quest;
    if(!q && state.route) {
      const g=state.route;
      if(++g.index>=g.stops.length) {
        stopMission();
        menus.completed('寻宝完成',g.ending||'你找完了三站。',arrived,g.unpublished===true);
        return;
      }
      g.hint=false;missionDisplay();say('找到了。看看下一站线索。');return;
    }
    if(!q) return;
    if(!q.race&&q.index===1) {menus.fork();return;}
    if(!q.race&&q.index===2&&!q.checkpoint) {
      q.checkpoint=true;
      if(q.choice==='lit') {q.energy=100;q.battery=Math.min(100,q.battery+35);say('在亮灯的路口补充了体力和手电电量。');}
      else say('已通过近路检查点，前往 J01。');
      missionDisplay();return;
    }
    if(++q.index>3) {
      const used=Math.round(q.total-q.seconds);
      if(q.race&&(!state.best||used<state.best)) state.best=used;
      state.resources.wood+=1;state.resources.parts+=1;
      persist();stopMission();menus.completed(q.race?'骑行完成':'送件成功',`用时 ${timed(used)}。获得木料和零件各一份。`,arrived);
      story.notify('mission',q.race?'race':'rain');
      return;
    }
    if(q.index===3&&!q.race) say('已取件，下一站去图书馆交付。');
    missionDisplay();
  }
  function ringBell() {
    if(!state.bike) return;
    try {
      const Audio=window.AudioContext||window.webkitAudioContext;
      const ctx=ringBell.context ||= new Audio();
      ctx.resume();
      for(const [freq,after] of [[1330,0],[1703,.07]]) {
        const source=ctx.createOscillator(),gain=ctx.createGain(),start=ctx.currentTime+after;
        source.frequency.value=freq;gain.gain.setValueAtTime(.13,start);
        gain.gain.exponentialRampToValueAtTime(.0001,start+.38);
        source.connect(gain).connect(ctx.destination);source.start(start);source.stop(start+.4);
      }
    } catch { say('叮铃'); }
  }
  const menus=createMenus({
    state,dialog,world,api,sync,resync,say,reportError,go,selectMode,startMission,startRoute,stopMission,updateClimate,persist,twin,minimap,life,story,
    overview:actors.overview,
    changeOverview() {
      actors.setOverview(!actors.overview());
      byId('echo-view').setAttribute('aria-pressed','true');
      dialog.close();
      say(actors.overview()?'俯视漫游 · 方向键沿地图移动':'已回到第三人称');
    },
    fishingRange:()=>dist(walk.pose(),lakeBank),
    playPet:actors.playWithPet,
    navigate(place) {
      destination=place||null;
      if(place) {dialog.close();say('已规划前往 '+place.name);}
      else say('已结束自由导航');
    },
    destination:()=>destination,
    fork(choice) {state.quest.choice=choice;state.quest.index=2;dialog.close();missionDisplay();},
    routeHint() {if(state.route){state.route.hint=true;dialog.close();missionDisplay();}},
    lamp() {
      if(!state.quest||state.quest.race) return;
      state.quest.lit=!state.quest.lit;
      flashlight.visible=state.quest.lit;
      requestRender();
    }
  });
  story.attach(menus);
  if(story.state.started) story.restore();
  const flashlight=new THREE.SpotLight(0xffe7ba,29,36,.49,.78,1.25);
  const nightFill=new THREE.HemisphereLight(0xbed0f3,0x655646,.56);
  nightFill.visible=false;scene.add(nightFill);
  flashlight.position.set(0,-.12,-.10);
  flashlight.target.position.set(0,-.18,-5);
  flashlight.visible=false;
  camera.add(flashlight,flashlight.target);
  dialog.addEventListener('close',()=>{
    walk.inputPaused=false;walk.actorPreview=false;world.preview(null);walk.canvas.focus();requestRender();
  });
  const activate=()=>{if(action) action();};
  interact.addEventListener('click',activate);
  byId('echo-view').setAttribute('aria-pressed',String(actors.third()));
  byId('echo-env').addEventListener('click',()=>byId('walk-env').click());
  byId('echo-map').addEventListener('click',()=>menus.open('explore'));
  byId('echo-bell').addEventListener('click',ringBell);
  byId('echo-quest-menu').addEventListener('click',()=>menus.open(state.quest?'survival':'story'));
  document.querySelectorAll('.echo-dock [data-tab]').forEach(b=>b.addEventListener('click',()=>menus.open(b.dataset.tab)));

  // ---------- 快捷键 ----------
  const toggleView=()=>{
    const third=actors.viewToggle();
    byId('echo-view').setAttribute('aria-pressed',String(third));
    say(third?'已切换到第三人称':'已切换到第一人称');
  };
  byId('echo-view').addEventListener('click',toggleView);
  const toggleOverview=()=>{
    const next=!actors.overview();
    actors.setOverview(next);
    byId('echo-view').setAttribute('aria-pressed','true');
    say(next?'俯视漫游 · 方向键沿地图移动':'已回到第三人称');
  };
  const KEYS_GUIDE=[
    ['W A S D / 方向键','走动，按 A、D 会转身再走'],
    ['Shift','奔跑；骑车时加速'],
    ['空格','跳跃；飞行时上升'],
    ['F','起飞 / 降落'],
    ['C','飞行时下降'],
    ['鼠标拖动','转视角；点一下画面锁定鼠标'],
    ['V','第一 / 第三人称'],
    ['O','俯视漫游'],
    ['M','校园地图'],
    ['E','环境、天气与画质'],
    ['T','任务详情 / 剧情档案'],
    ['1 – 5','探索 / 剧情 / 创造 / 日记 / 搭档'],
    ['Q','交互：剧情对话 · 借车 · 查看 · 打卡'],
    ['B','车铃（骑车时）'],
    ['L','手电（夜间任务）'],
    ['X','下车'],
    ['H','显示 / 关闭这张快捷键表'],
    ['Esc','关闭面板、结束对话、释放鼠标'],
  ];
  const keysPanel=byId('echo-keys');
  byId('echo-keys-list').innerHTML=KEYS_GUIDE.map(([key,what])=>`<div><dt>${key}</dt><dd>${what}</dd></div>`).join('');
  const showKeys=(show)=>{
    keysPanel.hidden=!(show??keysPanel.hidden);
    byId('echo-help').setAttribute('aria-pressed',String(!keysPanel.hidden));
    walk.inputPaused=!keysPanel.hidden;
  };
  byId('echo-help').addEventListener('click',()=>showKeys());
  byId('echo-keys-close').addEventListener('click',()=>showKeys(false));
  const TABS=['explore','survival','create','journal','partner'];
  document.addEventListener('keydown',e=>{
    if(!walk.active||e.repeat||e.ctrlKey||e.metaKey||e.altKey) return;
    if(e.code==='Escape'&&!keysPanel.hidden) {showKeys(false);return;}
    if(dialog.open) return;
    if(e.code==='KeyH') {e.preventDefault();showKeys();return;}
    if(e.code==='KeyQ') {e.preventDefault();activate();}
    if(e.code==='KeyB') ringBell();
    if(e.code==='KeyM') {e.preventDefault();menus.open('explore');}
    if(e.code==='KeyL') menus.toggleLamp();
    if(e.code==='KeyX'&&!state.quest) dismount();
    if(e.code==='KeyV') {e.preventDefault();toggleView();}
    if(e.code==='KeyO') {e.preventDefault();toggleOverview();}
    if(e.code==='KeyE') {e.preventDefault();byId('walk-env').click();}
    if(e.code==='KeyT') {e.preventDefault();menus.open(state.quest?'survival':'story');}
    if(/^Digit[1-5]$/.test(e.code)) {
      const tab=TABS[Number(e.code.slice(5))-1];
      if(tab) {e.preventDefault();menus.open(tab);}
    }
  });
  walk.start({lock:false});walk.flightDisabled=true;
  dialog.addEventListener('close',()=>{
    walk.flightDisabled=Boolean(state.quest||state.route);
    walk.actorFishing=false;world.fishingCast(false);
  });
  selectMode('explore');
  if (previewPose) {
    go(PLACE.library);
    walk.flightDisabled=false;
    // 图书馆预览机位原本是 91 米高空俯拍（用来看建筑体量）。进游戏还停在那儿就是“一进来就悬在半空”，
    // 所以落在同一地点的地面上，只是把视线放平：既保留朝图书馆的方向，也从站在校园里开始。
    walk.setPose({...previewPose, height: walk.eyeHeight ?? 1.68, pitch: -2});
  } else go(PLACE.gate);
  const shared=installed.get('board')||installed.get('trail');
  sync().then(async()=>{
    if(!shared||!/^[a-f0-9]{20}$/.test(shared)) return;
    const data=await api('item/'+shared);
    if(data.item.type==='route') menus.route(data.item);
    else if(data.item.type==='board') {
      go({...PLACE[data.item.place],x:data.item.x,z:data.item.z+4});
      menus.board(data.item);
    }
  }).catch(reportError);
  const sharedPlace=PLACES.find(place=>place.id===installed.get('place'));
  if(!shared && sharedPlace) {
    go(sharedPlace);
    menus.placeDetails(sharedPlace);
  } else if(!shared && !previewPose) menus.open('welcome');

  function tick(now,dt) {
    actors.tick(now,dt);
    const q=state.quest;
    if(q&&!dialog.open) {
      q.seconds=Math.max(0,q.seconds-dt);
      if(!q.race) {
        const speed=walk.bikeSpeed||0;
        q.energy=Math.max(0,q.energy-(speed>.4?.28:.038)*dt);
        q.battery=Math.max(0,q.battery-(q.lit?.24:.035)*dt);
        if(q.battery<=0) q.lit=false;
      }
      if(q.seconds<=0||q.energy<=0) {
        stopMission();
        menus.completed('挑战结束','可以重新出发，或者回校园自由探索。',null);
      }
    }
    const night=Boolean(q&&!q.race);
    if(nightFill.visible!==night) {nightFill.visible=night;requestRender();}
    const light=night&&q.lit;
    if(flashlight.visible!==light) {flashlight.visible=light;requestRender();}
    if(now<lastTick) return;
    lastTick=now+100;
    if(!document.hidden&&now-lastRefresh>60000) {lastRefresh=now;sync().catch(()=>{});}
    const current=walk.pose();
    const speed=storyPrev?Math.hypot(current.x-storyPrev.x,current.z-storyPrev.z)/Math.max(dt,1e-3):0;
    storyPrev={x:current.x,z:current.z};
    const nearest=PLACES.reduce((a,b)=>dist(current,a)<dist(current,b)?a:b);
    state.closest=nearest;
    if(dist(current,nearest)<35&&!state.visited.has(nearest.id)) {
      state.visited.add(nearest.id);persist();
    }
    byId('echo-place').textContent=nearest.name;
    world.detail(current);
    story.tick(dt,now,current,{hours:time.hours,weather:weather.key,placeId:nearest.id,speed,riding:Boolean(state.bike),visited:state.visited.size});
    if(q) byId('echo-resources').textContent=q.race?timed(q.seconds):`${timed(q.seconds)} · 电量 ${Math.ceil(q.battery)}% · 体力 ${Math.ceil(q.energy)}%`;
    else if(story.hud().started&&now-lastHud>400) {lastHud=now;missionDisplay();}
    if(state.bike) byId('echo-speed').textContent=Math.round((walk.bikeSpeed||0)*3.6)+' km/h';
    const goal=target();
    if(destination&&!goal&&dist(current,destination)<11) {
      say('已到达 '+destination.name);destination=null;
    }
    minimap.update(current,goal&&(!state.route||state.route.hint)?goal:goal?null:destination,Boolean(state.bike),now);
    if(goal) {
      const hop=minimap.turn(current)||goal;
      const range=minimap.routeDistance()??Math.round(dist(current,goal));
      const heading=(Math.atan2(hop.x-current.x,current.z-hop.z)*180/Math.PI-current.bearing+360)%360;
      const arrow=['↑','↗','→','↘','↓','↙','←','↖'][Math.round(heading/45)%8];
      byId('echo-objective').textContent=goal.objective+(!state.route||state.route.hint?` · ${arrow} ${range} m`:'');
    }
    let label='', next=null;
    const station=PLACES.find(p=>p.bike&&Math.hypot(p.bike[0]-current.x,p.bike[1]-current.z)<8);
    const parked=unmounted&&dist(current,unmounted)<6;
    const npc=actors.nearest(current);
    const nearby=state.boards.filter(b=>dist(current,b)<9).sort((a,b)=>dist(current,a)-dist(current,b))[0];
    if(!current.flying) {
      const storyAction=story.actionAt(current)||story.sideActionAt(current);
      if(storyAction) {label=storyAction.label;next=storyAction.run;}
      else if(q?.index===0&&station?.id==='gate') {
        label='借车出发';next=()=>{mount(station);advance(station);};
      } else if(goal&&(q||state.route)&&dist(current,goal)<(q?.race?20:13)&&(!q?.race||state.bike)) {
        label=q?.race?'打卡':state.route?'找到了':q.index===1?'看留言和路况':q.index===3?'交付包裹':q.checkpoint?'拾取包裹':'通过检查点';
        next=()=>advance(goal);
      } else if(station) {
        label=state.bike?'归还自行车':'借自行车';
        next=()=>state.bike?dismount(true):mount(station);
      } else if(npc&&!state.bike) {
        label='和 '+npc.name+' 对话';next=()=>menus.npc(npc);
      } else if(nearby&&!q) {
        label='查看 '+nearby.title;next=()=>menus.board(nearby);
      } else if(!goal&&!state.bike&&dist(current,lakeBank)<19) {
        label='在精工湖垂钓';next=()=>menus.fish();
      } else if(parked&&!state.bike) {
        label='骑上自行车';next=()=>{const previous=unmounted.phase;unmounted=null;mount(PLACE[previous]);};
      } else if(state.bike&&!q) {
        label='下车';next=()=>dismount();
      }
    }
    action=next;interact.hidden=!next||dialog.open;
    if(label) interact.textContent=label+(walk.coarse?'':'  Q');
  }
  return {tick,state,viewCamera:actors.viewCamera,actors,minimap,story};
}
