import * as THREE from 'three';
import { PLACES, PLACE, KINDS, CHALLENGE } from './world.mjs';
import { createWorld } from './scene.js';
import { createActors } from './actors.js';
import { createMinimap } from './minimap.js';
import { createMenus } from './menus.js';
import { createLife, lakeBank } from './life.js';
import { createStory } from './story.js';
import { SPEAKERS } from './story-data.js';
import { mountInterface, pages } from './interface.js';
import { createFreeCamera } from './free-camera.js';
import { createServices } from './services.js';
import { HUBS } from './service-routes.mjs';
import { BIKE_POWER, CHALLENGES, FORKS, challengeResult, crossFork, runChallenge } from './challenge.mjs';

const directions=['北','东北','东','东南','南','西南','西','西北'];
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
export function startEcho(twin, { beginStory: startOnEntry = true } = {}) {
  const {walk,camera,scene,weather,time,clock,audio,updateWorld,requestRender}=twin;
  document.body.classList.add('echo-play');
  document.title='校园回声 · 河北工程大学';
  mountInterface();
  const state={visitor:null,boards:[seed],routes:[],journal:[],quest:null,route:null,ai:false,
    bike:null,closest:PLACE.gate,resources:{wood:0,parts:0},collected:new Set(),visited:new Set(),
    best:0,challengeRecords:{},photos:[],routeDraft:null,conversation:[],life:{},fieldwork:{},utility:false};
  try {
    const saved=JSON.parse(localStorage.getItem('campus-echo-play')||'{}');
    state.collected=new Set(saved.collected||[]);state.visited=new Set(saved.visited||[]);
    state.best=saved.best||0;
    state.challengeRecords=saved.challengeRecords||{};
    if(state.best>0&&!state.challengeRecords.race?.course) state.challengeRecords.race={course:state.best};
    state.resources={...state.resources,...saved.resources};
    state.fieldwork=saved.fieldwork||{};state.photos=saved.photos||[];state.routeDraft=saved.routeDraft||null;state.life=saved.life||{};
  } catch { /* Sandbox storage may be unavailable. */ }
  const persist=()=>{
    try {localStorage.setItem('campus-echo-play',JSON.stringify({collected:[...state.collected],visited:[...state.visited],
      resources:state.resources,best:state.best,challengeRecords:state.challengeRecords,photos:state.photos,routeDraft:state.routeDraft,life:state.life,fieldwork:state.fieldwork}));} catch { /* Current session can continue. */ }
  };
  const life=createLife(state.life,persist);
  const world=createWorld(twin);
  const actors=createActors(twin,world,{
    onTalk(npc) {
      if(paused()||inMission()||state.bike||state.utility||services.passenger) return;
      audio.cue('interact');
      const scripted=story.actionAt(walk.pose());
      if(npc.story) {scripted?.run();return;}
      menus.npc(npc);
    },
    onPet() {if(!paused()&&!inMission()&&!state.bike) menus.pet();},
  });
  const minimap=createMinimap(()=>menus.open('explore'));
  let destination=null;
  world.updateBoards(state.boards);
  const dialog=byId('echo-dialog');
  const interact=byId('echo-interact');
  let actions=[], selectedAction=null, manualAction=false, previousContext='',lastTick=0,noticeTimer=0,lastRefresh=0,unmounted=null;
  const nextActionButton=byId('echo-next-action');
  const filming=createFreeCamera(twin,byId('echo-camera-hud'));
  const paused=()=>dialog.open||walk.inputPaused||filming.active||document.hidden;
  const clickTone=event=>{
    const button=event.target.closest?.('button, a');
    if(button&&!button.disabled&&button!==interact&&button.id!=='echo-bell') audio.cue();
    else if(event.target===walk.canvas) audio.unlock();
  };
  document.addEventListener('click',clickTone,true);
  let lastHud=0, storyTime=0;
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
  const services=createServices(twin,state,{
    persist,say,reward:()=>audio.cue('reward'),
    close:()=>dialog.close(),
    dispatch:()=>menus.dispatch(),
    mountCart() {
      state.utility=true;walk.riding=true;walk.vehicleSpeed=7.6;walk.driveSpeed=walk.bikeSpeed=0;
      byId('echo-speed').hidden=false;
      byId('echo-bell').hidden=false;
      document.body.classList.add('echo-riding');
    },
    returnCart,
  });
  function returnCart() {
    if(!state.utility) return;
    state.utility=false;walk.riding=false;walk.vehicleSpeed=undefined;walk.driveSpeed=walk.bikeSpeed=0;
    document.body.classList.remove('echo-riding');
    byId('echo-speed').hidden=byId('echo-bell').hidden=true;
    services.parkCart();
    say('巡检车已归还工坊');
  }
  const mount=(place)=>{
    life.record('bike');
    unmounted=null;state.bike=place.id;walk.riding=true;walk.driveSpeed=walk.bikeSpeed=0;walk.lift=walk.velocity=0;
    world.rider(true,place.id);
    document.body.classList.add('echo-riding');
    byId('echo-speed').hidden=byId('echo-bell').hidden=false;
    say('W 踏车 · S 刹车 · A / D 转向 · B 车铃');
  };
  const dismount=(returnBike=false)=>{
    if(!state.bike) {if(returnBike&&unmounted){unmounted=null;world.rider(false);}return;}
    if(!returnBike) {
      const p=walk.pose();
      unmounted={phase:state.bike,x:p.x+1.35*Math.cos(THREE.MathUtils.degToRad(p.bearing)),z:p.z+1.35*Math.sin(THREE.MathUtils.degToRad(p.bearing)),bearing:p.bearing};
    } else unmounted=null;
    state.bike=null;walk.riding=false;walk.driveSpeed=walk.bikeSpeed=0;world.rider(false,null,unmounted);
    document.body.classList.remove('echo-riding');
    byId('echo-speed').hidden=byId('echo-bell').hidden=true;
    if(returnBike) say('自行车已归还');
  };
  const go=(place,{continuing=false}={})=>{
    if(services.passenger) {say('请到站下车后再前往其他地点。');return;}
    if(!continuing) {dismount(true);returnCart();destination=null;}
    walk.keys.clear();walk.flying=false;
    const [x,z]=(PLACE[place.id]===place&&place.approach)||[place.x,place.z];
    walk.landAt({x,z,bearing:place.bearing||0,pitch:place.pitch||0});
    dialog.close();requestRender();
  };
  // 剧情引擎：主线、支线、随机事件、属性都归它管
  const story=createStory({state,say,persist,lakeBank,isDialogOpen:()=>dialog.open});

  const beginStory=()=>{
    if(story.state.started) {dialog.close();story.resume();return;}
    go(PLACE.gate);
    story.start();
    missionDisplay();
  };

  const setQuest=(q)=>{
    state.quest=q;
    walk.flightDisabled=true;
    if(!q) walk.bikeBoostDisabled=false;
    document.body.classList.toggle('echo-timed',Boolean(q||state.route));
    missionDisplay();
  };
  const taskButton=byId('echo-task-action');
  const missionDisplay=()=>{
    const q=state.quest, route=state.route, hud=story.hud();
    const tracked=story.goal();
    const inProgress=q||route;
    const stage=story.current.quest?.id+':'+hud.step+':'+hud.tracking;
    if(stage!==previousContext) {previousContext=stage;manualAction=false;}
    byId('echo-current-mode').textContent=q?'骑行挑战':route?'寻宝路线':tracked?.side?'支线追踪':'主线追踪';
    const speaker=tracked?.step?.who||tracked?.step?.npc;
    actors.setStoryActor(!inProgress&&speaker?tracked:null,speaker,speaker?SPEAKERS[speaker]:null);
    const panel=byId('echo-mission');
    panel.hidden=Boolean(hud.finished&&!tracked&&!inProgress&&!destination);
    taskButton.hidden=Boolean(inProgress);
    if(!inProgress&&destination) {
      byId('echo-current-mode').textContent='地点导航';
      byId('echo-mission-title').textContent=destination.label||destination.name;
      byId('echo-objective').textContent='沿小地图路线前往';
      byId('echo-track').textContent='';
      byId('echo-resources').textContent='';
      taskButton.querySelector('span').textContent='查看任务';
      world.target(destination);
      return;
    }
    if(!inProgress) {
      byId('echo-mission-title').textContent=hud.tracking==='side'&&tracked
        ? '支线 · '+hud.side.data.title
        : hud.started?hud.chapterNo+' · '+(hud.questTitle||hud.chapterTitle):'主线 · 报到日';
      byId('echo-objective').textContent=hud.objective;
      byId('echo-track').textContent=hud.steps&&hud.tracking!=='side'?(hud.step+1)+' / '+hud.steps:'';
      byId('echo-resources').textContent=hud.started?'已完成 '+hud.percent+'%':'';
      taskButton.querySelector('span').textContent=hud.started?'查看任务':'开始报到';
      world.target(tracked);
      return;
    }
    const goal=target();
    byId('echo-mission-title').textContent=q?.name||route.title;
    byId('echo-objective').textContent=goal?.objective||'已到达终点';
    byId('echo-track').textContent=q?(q.index===0?'准备出发':q.index+' / 3'):(route.index+1)+' / '+route.stops.length;
    byId('echo-resources').textContent=q?challengeStatus(q):'';
    world.target(!route||route.hint?goal:null);
  };
  const challengeStatus=q=>q.race?timed(q.seconds):`${timed(q.seconds)} · 电量 ${Math.ceil(q.battery)}% · 体力 ${Math.ceil(q.energy)}%`;
  function startMission(kind) {
    if(services.passenger) {say('请到站下车后再开始挑战。');return;}
    const config=CHALLENGES[kind];
    if(!config) return;
    if(state.quest) stopMission();
    state.route=null;
    const race=kind==='race';
    go(PLACE.gate);
    setQuest({kind,name:config.name,index:0,seconds:config.seconds,battery:100,energy:100,race,
      choice:null,lit:!race,checkpoint:false});
    if(!race) {clock.startDrill(kind);updateWorld();}
    say('走到南门车架借车。上车后开始计时。');
  }
  function stopMission(message) {
    if(state.quest) {clock.endDrill();updateWorld();}
    state.route=null;setQuest(null);
    if(message) say(message);
  }
  function startRoute(item) {
    if(services.passenger) {say('请到站下车后再开始寻宝。');return;}
    if(state.quest) stopMission();
    state.route={...item,index:0,hint:false};
    setQuest(null);
    go(PLACE[item.stops[0]]);
    say('读线索找下一站。到达后按 E，或点击「找到线索」。');
  }
  const inMission=()=>Boolean(state.quest||state.route);
  function canWaitForStars(here = walk.pose()) {
    const goal=story.goal();
    return !inMission()&&goal?.side&&goal.step.t==='condition'&&goal.place==='hill'&&!here.flying&&dist(here,goal)<=goal.r;
  }
  function waitForStars() {
    if(!canWaitForStars()) return;
    if(!clock.waitForStars()) {say('暂时没有等到晴夜。');return;}
    updateWorld();
    dialog.close();
    say('坡上等到了可以观星的夜晚。');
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
      if(q.index===2&&!q.checkpoint) return {...FORKS[q.choice],
        objective:q.choice==='shortcut'?'经过樱花大道岔口':'到路灯大道补充体力和电量'};
      return {...PLACE[CHALLENGE[q.index]],objective:q.index===2?'到 J01 取件':'到图书馆交付包裹'};
    }
    if(state.route) {
      const g=state.route;
      return {...PLACE[g.stops[g.index]],objective:g.clues[g.index]};
    }
    const storyGoal=story.goal();
    if(storyGoal) return {...storyGoal,objective:story.hud().objective};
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
      say(crossFork(q));
      if(q.energy<=0) { finishChallenge(q,'体力用尽了'); return; }
      missionDisplay();return;
    }
    if(++q.index>3) {
      const result=challengeResult(q,state.challengeRecords);
      if(result.first) {state.resources.wood++;state.resources.parts++;}
      if(q.race) state.best=state.challengeRecords.race.course;
      persist();
      story.notify('mission',q.kind);
      finishChallenge(q,null,result);
      return;
    }
    if(q.index===3&&!q.race) say('已取件，下一站去图书馆交付。');
    missionDisplay();
  }
  function finishChallenge(q, failure, result) {
    stopMission();
    dismount(true);
    menus.challengeEnd(q,failure,result);
  }
  function ringBell() {
    if(state.bike||state.utility) audio.cue('bell');
  }
  let freeLamp=false;
  function markHub(id) {
    const hub=HUBS[id];
    destination=hub;
    dialog.close();
    say('已追踪 · '+hub.label);
  }
  const menus=createMenus({
    state,dialog,world,api,sync,resync,say,reportError,go,startMission,startRoute,stopMission,persist,twin,minimap,life,story,
    focusSpeaker:actors.focusSpeaker,
    suspendInteraction() {
      actions=[];
      interact.hidden=true;
      nextActionButton.hidden=true;
    },
    audio,services,markHub,
    film() {
      dialog.close();
      if(!filming.active) filming.open(actors.viewCamera());
    },
    fishingRange:()=>dist(walk.pose(),lakeBank),
    taskGoal:story.goal,
    beginStory,
    travelToTask() {
      const goal=story.goal();
      if(!goal||state.quest||state.route) return;
      const place=PLACE[goal.place];
      if(place&&dist(walk.pose(),place)>70) go(place);
      else dialog.close();
    },
    canWaitForStars,waitForStars,
    playPet:actors.playWithPet,
    navigate(place) {
      destination=place?.approach?{...place,x:place.approach[0],z:place.approach[1]}:place||null;
      if(place) {dialog.close();say('已规划前往 '+place.name);}
      else say('已结束自由导航');
    },
    destination:()=>destination,
    fork(choice) {
      const q=state.quest;
      if(!q||q.index!==1||!FORKS[choice]) return;
      q.choice=choice;q.index=2;dialog.close();missionDisplay();
    },
    routeHint() {if(state.route){state.route.hint=true;dialog.close();missionDisplay();}},
    lamp() {
      if(!state.quest) {
        freeLamp=!freeLamp;
        say(freeLamp?'便携手电已打开':'便携手电已关闭');
      } else if(!state.quest.race&&state.quest.battery>0) {
        state.quest.lit=!state.quest.lit;
      }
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
    if(dialog.open) return;
    walk.inputPaused=false;walk.actorFishing=false;
    actors.focusSpeaker(null);
    world.preview(null);world.fishingCast(false);
    walk.canvas.focus();requestRender();
  });
  function activate() {
    if(paused()) return;
    const current=actions.find(action=>action.id===selectedAction);
    if(!current) return;
    actions=[];manualAction=false;audio.cue('interact');current.run();
  }
  function paintActions() {
    if(!actions.some(action=>action.id===selectedAction)) manualAction=false;
    if(!manualAction) selectedAction=actions[0]?.id;
    const action=actions.find(item=>item.id===selectedAction);
    interact.hidden=!action||paused();
    nextActionButton.hidden=actions.length<2||paused();
    if(action) interact.querySelector('span').textContent=action.label;
    if(actions.length>1) {
      const position=actions.findIndex(item=>item.id===selectedAction)+1;
      nextActionButton.querySelector('span').textContent=`${position}/${actions.length}`;
    }
  }
  function cycleAction() {
    if(paused()||actions.length<2) return;
    const index=actions.findIndex(action=>action.id===selectedAction);
    manualAction=true;
    audio.cue();
    selectedAction=actions[(index+1)%actions.length].id;
    paintActions();
  }
  const openTasks=()=>menus.open(state.route?'explore':state.quest?'survival':'story');
  taskButton.addEventListener('click',()=>{
    if(!story.state.started) beginStory();
    else openTasks();
  });
  interact.addEventListener('click',activate);
  nextActionButton.addEventListener('click',cycleAction);
  byId('echo-bell').addEventListener('click',ringBell);
  byId('echo-pause').addEventListener('click',()=>menus.open('pause'));
  document.querySelectorAll('.echo-dock [data-tab]').forEach(button=>{
    button.addEventListener('click',()=>menus.open(button.dataset.tab));
  });
  const toggleView=()=>{
    if(filming.active) filming.close();
    else filming.open(actors.viewCamera());
  };
  byId('echo-view').addEventListener('click',toggleView);
  const hint=byId('echo-control-tip');
  walk.addEventListener('lock',event=>{
    hint.textContent=event.locked?'WASD 移动 · E 互动 · Esc 释放鼠标':'WASD 移动 · 点击场景控制视角';
  });
  walk.addEventListener('notice',event=>say(event.text));
  document.addEventListener('keydown',event=>{
    if(!walk.active||event.repeat||event.ctrlKey||event.metaKey||event.altKey||
      event.target.closest?.('input, textarea, select, [contenteditable]')) return;
    audio.unlock();
    if(filming.active) {
      if(event.code==='KeyV'||event.code==='Escape') {event.preventDefault();filming.close();}
      return;
    }
    if(services.passenger&&event.code==='KeyX') {
      if(!services.leave()) say('车辆行驶中，请到站下车。');
      return;
    }
    if(dialog.open) {
      if(dialog.querySelector('.echo-tabs').hidden) return;
      const tab=pages.find(([, , , key])=>key===event.key.toUpperCase());
      if(tab) {event.preventDefault();menus.open(tab[0]);}
      return;
    }
    const handlers={
      Escape:()=>{if(!walk.locked) menus.open('pause');},
      KeyP:()=>menus.open('pause'),
      KeyE:activate,KeyR:cycleAction,KeyB:ringBell,
      KeyM:()=>menus.open('explore'),KeyJ:openTasks,
      KeyL:menus.toggleLamp,KeyX:()=>{if(!state.quest) {dismount();returnCart();}},
      KeyV:toggleView,
    };
    const page=pages[Number(event.code.at(-1))-1];
    const handler=handlers[event.code]||(/^Digit[1-6]$/.test(event.code)&&page?()=>menus.open(page[0]):null);
    if(handler) {event.preventDefault();handler();}
  });
  walk.flightDisabled=true;
  walk.start({lock:false});
  go(PLACE.gate);
  if(story.state.started&&!story.hud().finished) {
    const savedPlace=PLACE[story.goal()?.place];
    if(savedPlace) go(savedPlace);
  }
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
  } else if(!shared && !story.state.started && startOnEntry) beginStory();

  function tick(now,dt) {
    filming.tick(dt);
    services.tick(dt,(paused()&&dialog.dataset.view!=='dispatch')||filming.active);
    if(state.bike) world.updateRide(walk.pose());
    actors.tick(now,dt);
    const q=state.quest;
    const isPaused=paused();
    const bikeSpeed=walk.bikeSpeed||0;
    walk.bikeBoostDisabled=Boolean(q&&!q.race&&q.energy<=BIKE_POWER.lowEnergy);
    walk.storySprintDisabled=Boolean(!q&&story.state.tired);
    if(q?.index>0&&!isPaused) {
      const moving=bikeSpeed>.4;
      const failure=runChallenge(q,dt,moving,moving&&bikeSpeed>9.6);
      if(failure) finishChallenge(q,failure);
    }
    storyTime=isPaused?0:storyTime+dt;
    const night=Boolean(q&&!q.race);
    if(nightFill.visible!==night) {nightFill.visible=night;requestRender();}
    const light=night?Boolean(q.lit):!q&&freeLamp;
    if(flashlight.visible!==light) {flashlight.visible=light;requestRender();}
    if(now<lastTick) return;
    lastTick=now+100;
    if(!document.hidden&&now-lastRefresh>60000) {lastRefresh=now;sync().catch(()=>{});}
    audio.setWeather(weather.key);
    const current=walk.pose();
    const nearest=PLACES.reduce((a,b)=>dist(current,a)<dist(current,b)?a:b);
    state.closest=nearest;
    if(dist(current,nearest)<35&&!state.visited.has(nearest.id)) {
      state.visited.add(nearest.id);persist();
    }
    if(storyTime>0) {
      const axes=walk.axes();
      story.tick(storyTime,now,current,{hours:time.hours,weather:weather.key,placeId:state.closest.id,
        sprinting:!walk.storySprintDisabled&&axes.sprint&&Boolean(axes.f||axes.r),riding:Boolean(state.bike),visited:state.visited.size,paused:isPaused});
      storyTime=0;
    }
    byId('echo-place').textContent=nearest.name;
    byId('echo-bearing').textContent=directions[Math.round(current.bearing/45)%8]+
      ' · '+String(Math.round(current.bearing)%360).padStart(3,'0')+'°';
    world.detail(current);
    if(state.quest) byId('echo-resources').textContent=challengeStatus(state.quest);
    else if(now-lastHud>300) {lastHud=now;missionDisplay();}
    if(state.bike||state.utility) byId('echo-speed').textContent=Math.round((walk.bikeSpeed||0)*3.6)+' km/h';
    const goal=target();
    const navigation=inMission()?goal:destination||goal;
    if(destination&&!inMission()&&dist(current,destination)<10) {
      say('已到达 '+(destination.name||destination.label));destination=null;
    }
    minimap.update(current,!state.route||state.route.hint?navigation:null,Boolean(state.bike||state.utility),now);
    const guidance=!inMission()&&destination?{...destination,objective:'沿小地图路线前往'}:goal;
    if(guidance) {
      const following=guidance===goal?navigation===goal:Boolean(destination);
      const hop=following?(minimap.turn(current)||guidance):guidance;
      const range=(following?minimap.routeDistance():null)??Math.round(dist(current,guidance));
      const heading=(Math.atan2(hop.x-current.x,current.z-hop.z)*180/Math.PI-current.bearing+360)%360;
      const arrow=['↑','↗','→','↘','↓','↙','←','↖'][Math.round(heading/45)%8];
      const atGoal=dist(current,guidance)<=(guidance.r??(q?.race?20:13));
      byId('echo-objective').textContent=guidance.objective+(!state.route||state.route.hint
        ?atGoal?' · 已到附近':` · ${arrow} ${range} m`:'');
    }
    actions=[];
    const offer=(id,label,run)=>actions.push({id,label,run});
    if(services.passenger&&!isPaused) {
      services.check(current,offer);
      byId('echo-control-tip').textContent=services.info()+' · 到站后按 E 或 X 下车';
    } else if(!current.flying&&!isPaused) {
      byId('echo-control-tip').textContent=walk.locked?'WASD 移动 · E 互动 · Esc 释放鼠标':'WASD 移动 · 点击场景控制镜头';
      const station=PLACES.find(p=>p.bike&&Math.hypot(p.bike[0]-current.x,p.bike[1]-current.z)<8);
      if(inMission()) {
        if(q?.index===0&&station?.id==='gate') {
          offer('departure','借车出发',()=>{mount(station);advance(station);});
        } else if(goal&&dist(current,goal)<(q?.race?20:13)&&(!q||state.bike)) {
          const label=q?.race?'打卡':state.route?'找到线索':q.index===1?'读路标，选路线':
            q.index===3?'交付包裹':q.checkpoint?'拾取包裹':'通过检查点';
          offer('checkpoint',label,()=>advance(goal));
        }
      } else {
        const storyAction=state.bike||state.utility?null:story.actionAt(current);
        if(storyAction) offer('story',storyAction.label,storyAction.run);
        if(canWaitForStars(current)) offer('wait','在坡上等到晴夜',waitForStars);
        if(station&&!state.utility) offer('bike',state.bike?'归还自行车':'借自行车',()=>state.bike?dismount(true):mount(station));
        if(state.bike&&!station) offer('dismount','下车',()=>dismount());
        if(!state.bike&&!state.utility) {
          if(unmounted&&dist(current,unmounted)<6) offer('parked','骑上自行车',()=>mount(PLACE[unmounted.phase]));
          for(const npc of actors.nearby(current)) offer(npc.id,'与 '+npc.name+' 交谈',()=>menus.npc(npc));
          if(dist(current,lakeBank)<(goal?.step?.t==='fish'?22:19)) offer('fish','在精工湖垂钓',menus.fish);
          if(actors.petNearby(current)) offer('pet','和麦芽玩',menus.pet);
        }
        services.check(current,offer);
        const boards=state.boards.filter(board=>dist(current,board)<9).sort((a,b)=>dist(current,a)-dist(current,b));
        for(const board of boards.slice(0,3)) offer(board.id,'查看 '+board.title,()=>menus.board(board));
      }
    }
    paintActions();
  }
  missionDisplay();
  return {tick,paused,state,viewCamera:()=>filming.camera||actors.viewCamera(),actors,minimap,story,services,audio};
}
