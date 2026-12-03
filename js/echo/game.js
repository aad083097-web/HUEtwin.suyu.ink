import { jumpStyle, steppedJumpFrame, STEP_JUMP_SECONDS } from './jump-transition.mjs';
import { assignInteractionKeys, INTERACTION_KEYS } from './interaction-keys.mjs';
import { createAccountProgress } from './account-progress.js';
import * as THREE from 'three';
import { PLACES, PLACE, KINDS, CHALLENGE, STORY_SITES } from './world.mjs';
import { createWorld } from './scene.js';
import { createLakeBoats } from './lake-boats.js';
import { createActors } from './actors.js';
import { createMinimap } from './minimap.js';
import { createMenus } from './menus.js';
import { createLife, lakeBank } from './life.js';
import { createCampusVitals } from './campus-vitals.js';
import { createCampusAnimals } from './campus-animals.js';
import { createStory } from './story.js';
import { SPEAKERS } from './story-data.js';
import { mountInterface, menuShortcuts, pages } from './interface.js';
import { renderPhoto, writePhoto, readPhoto, removePhoto, downloadPhoto } from './photo.js';
import { createStoryPoints } from './story-points.js';
import { POINTER_LOCK_FAILURE } from './wechat.js';
import { createFreeCamera } from './free-camera.js';
import { bindTouchControls } from './touch-controls.js';
import { createServices } from './services.js';
import { createLive } from './live.js';
import { confirmWorldSwitch, entryWorldMode } from './world-mode.mjs';
import { ensureProfile, saveProfile } from './appearance.js';
import { createSocial } from './social.js';
import * as auth from './wxlogin.js';
import { HUBS } from './service-routes.mjs';
import { BIKE_POWER, CHALLENGES, FORKS, challengeResult, crossFork, runChallenge } from './challenge.mjs';

const navigationArrows=['↑','↗','→','↘','↓','↙','←','↖'];
const directions=['北','东北','东','东南','南','西南','西','西北'];
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const timed=(seconds)=>[Math.floor(seconds/60),Math.floor(seconds%60)].map(n=>String(n).padStart(2,'0')).join(':');
const installed=(new URL(location.href)).searchParams;
const initialWorld=entryWorldMode(installed);
const loginEntry=installed.get('login')==='1';
const seed={id:'intro',place:'lake',kind:'clue',...STORY_SITES.lakeBoard,angle:180,title:'试游路标',text:'找见倒映在水里的那一小片天空。下一站去有红砖步桥的教学楼。',author:'校园回声 · 试玩',type:'board'};
const byId=id=>document.getElementById(id);
const mapCategories=new Set(['图书馆','教学科研','学生宿舍','综合服务','食堂','浴室','校门']);
const mapFacilities=new Set(['08_gym','sizheng_pavilion','zhixin_pavilion','wetland_service_building']);
const mapNames={wetland_service_building:'湿地服务用房'};
const landmarkModels=new Set(['01_library','j01','sports_center']);
function mapPlaces(twin) {
  const landmarks=PLACES.map(place=>({...place,landmark:true}));
  const model=twin.walk.model;
  const box=new THREE.Box3(),center=new THREE.Vector3();
  const buildings=[];
  for (const item of twin.interaction.pick.byId.values()) {
    if (landmarkModels.has(item.id) || (!mapCategories.has(item.category) && !mapFacilities.has(item.id))) continue;
    box.setFromObject(item.root);
    if (box.isEmpty()) continue;
    const {x,z}=model.worldToLocal(box.getCenter(center));
    const lo=model.worldToLocal(box.min.clone()), hi=model.worldToLocal(box.max.clone());
    buildings.push({id:item.id,name:mapNames[item.id]||item.name,x,z,category:item.category,
      footprint:{left:lo.x,right:hi.x,top:lo.z,bottom:hi.z}});
  }
  return [...landmarks,...buildings];
}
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
export async function startEcho(twin, { beginStory: startOnEntry = true } = {}) {
  const {walk,camera,scene,weather,time,clock,audio,updateWorld,requestRender}=twin;
  document.body.classList.add('echo-play');
  document.title='校园回声 · 河北工程大学';
  const {closeMenu}=mountInterface(twin.touchMode);
  let onlineIntent=false;
  let worldFlight;
  let isPublicWorld=()=>false, wantsPublic=()=>false;
  if(['online','resume-public','login','world','panel'].some(key=>installed.has(key))) {
    const url=new URL(location.href);
    url.searchParams.delete('online');
    url.searchParams.delete('resume-public');
    url.searchParams.delete('login');
    url.searchParams.delete('world');
    url.searchParams.delete('panel');
    history.replaceState(history.state,'',url);
  }
  const transferNotice=document.createElement('div');
  transferNotice.className='echo-world-transfer';
  transferNotice.setAttribute('role','status');
  transferNotice.setAttribute('aria-live','polite');
  transferNotice.hidden=true;
  document.body.append(transferNotice);
  function restoreAccount({panel}={}) {
    const url=new URL(location.href);
    if(onlineIntent) url.searchParams.set('online','1');
    else if(wantsPublic()) url.searchParams.set('resume-public','1');
    else url.searchParams.set('world','personal');
    if(panel==='mine') url.searchParams.set('panel','mine');
    location.replace(url.href);
  }
  const progress=createAccountProgress(auth.accountProgress,restoreAccount);
  const firstUser=await auth.refresh();
  await progress.open(firstUser);
  let adopting;
  function adoptAccount(user) {
    if(adopting) return adopting;
    if(!user||user.uid===progress.uid) return Promise.resolve(true);
    adopting=progress.open(user,{inGame:true}).then(reload=>{
      if(reload) applyAccountSave();
      return true;
    }).catch(error=>{say(error.message);return false;}).finally(()=>{adopting=undefined;});
    return adopting;
  }
  const state={visitor:null,boards:[seed],routes:[],journal:[],quest:null,route:null,ai:false,
    bike:null,closest:PLACE.gate,resources:{wood:0,parts:0},collected:new Set(),visited:new Set(),
    best:0,challengeRecords:{},photos:[],routeDraft:null,conversation:[],life:{},fieldwork:{},utility:false};
  function loadPlay() {
    const saved=progress.get('play')||{};
    state.collected=new Set(saved.collected||[]);state.visited=new Set(saved.visited||[]);
    state.best=saved.best||0;
    state.challengeRecords=saved.challengeRecords||{};
    if(state.best>0&&!state.challengeRecords.race?.course) state.challengeRecords.race={course:state.best};
    state.resources={wood:0,parts:0,...saved.resources};
    state.fieldwork=saved.fieldwork||{};state.photos=progress.photos;state.routeDraft=saved.routeDraft||null;return saved.life||{};
  }
  state.life=loadPlay();
  function applyAccountSave() {
    menus.endFishing();
    const savedLife=loadPlay();
    const nextLife=createLife({...savedLife}).data;
    const nextVitals=createCampusVitals(nextLife).data;
    for(const key of Object.keys(state.life)) delete state.life[key];
    Object.assign(state.life,nextLife,{vitals:vitals.data});
    Object.assign(vitals.data,nextVitals);
    animals.restore();
    actors.setCatTitle(animals.title()?.name);
    stopMission();
    dismount(true);
    leaveCart({forced:true});
    destination=null;
    story.reload();
    restorePosition();
    story.restore();
    progress.resumeWrites();
    requestRender();
  }
  const persist=()=>{
    progress.setPhotos(state.photos);
    return progress.set('play',{collected:[...state.collected],visited:[...state.visited],
      resources:state.resources,best:state.best,challengeRecords:state.challengeRecords,
      routeDraft:state.routeDraft,life:state.life,fieldwork:state.fieldwork,
      publicVisited:progress.get('play')?.publicVisited===true});
  };
  function savePosition() {
    if(!walk.active||walk.flying||walk.boating||state.quest||state.route||worldFlight) return;
    const {x,z,bearing,pitch}=walk.pose();
    if(![x,z,bearing,pitch].every(Number.isFinite)) return;
    const position={x:Math.round(x*10)/10,z:Math.round(z*10)/10,bearing:Math.round(bearing),pitch:Math.round(pitch)};
    if(!walk.grounded&&!walk.passenger||!walk.canLandAt(position)) return;
    progress.set('position',position);
  }
  function restorePosition() {
    if(['board','trail','place','pose'].some(key=>installed.has(key))) return false;
    const position=progress.get('position');
    if(!position||!['x','z','bearing','pitch'].every(key=>Number.isFinite(position[key]))||!walk.canLandAt(position)) return false;
    walk.landAt(position);
    return true;
  }
  function saveOnExit() {
    persist();
    savePosition();
    void progress.flush(true);
  }
  addEventListener('pagehide',saveOnExit);
  document.addEventListener('visibilitychange',()=>{if(document.hidden) saveOnExit();});
  window.addEventListener('online',()=>void progress.flush());
  const vitals=createCampusVitals(state.life,persist);
  function reward(label,coins,key) {
    const granted=vitals.reward(label,coins,key);
    if(granted) audio.cue('reward');
    return granted;
  }
  const life=createLife(state.life,persist,(action,day)=>{
    const item={pet:['照料麦芽',3],fish:['水边垂钓',5],bike:['校园骑行',2]}[action];
    if(item) reward(...item,'daily:'+day+':'+action);
  });
  const world=createWorld(twin);
  const boats=createLakeBoats(twin,message=>say(message));
  const actors=createActors(twin,world,{
    petData:life.data,
    onBike(ray,player) {
      if (paused()||inMission()||state.bike||state.utility||boats.active) return false;
      const bike=world.pickRoadside(ray,player);
      return bike ? mount(bike) : false;
    },
    onPeer(ray) {return social.interactWithPeer(ray);},
    onAnimal(ray) {
      if(paused()||walk.riding||walk.swimming) return false;
      const animal=animals.pick(ray,walk.pose());
      if(!animal) return false;
      menus.animal(animal);
      return true;
    },
    onNpc(npc) {if(!paused()&&!state.bike&&!state.utility) menus.npc(npc);},
    onSelf() {if(!paused()&&!state.bike&&!state.utility) menus.open('mine');},
    onPet() {if(!paused()&&!inMission()&&!state.bike&&!state.utility) menus.pet();},
  });
  const minimap=createMinimap(()=>menus.open('explore'),byId('echo-mobile-left'));
  minimap.element.insertAdjacentHTML('beforeend',`
    <section class="echo-vitals" aria-label="角色状态">
      <p id="echo-vitals-warning" role="status" hidden></p>
      <label>生命 <progress id="echo-health" max="100" value="100"></progress><span id="echo-health-value">100</span></label>
      <label>饱腹 <progress id="echo-hunger" max="100" value="100"></progress><span id="echo-hunger-value">100</span></label>
      <button type="button" id="echo-wallet">钱包 <b>24</b></button>
    </section>`);
  const worldHost=byId('echo-mobile-social')||minimap.element;
  async function authorizePublicEntry({automatic=false}={}) {
    if(!automatic) audio.unlock();
    const previousPause=walk.inputPaused;
    walk.inputPaused=true;
    onlineIntent=true;
    try {return await auth.ensure({online:true,autoWechat:!automatic})&&await adoptAccount(auth.getUser());}
    finally {
      onlineIntent=false;
      if(!dialog.open) walk.inputPaused=previousPause;
    }
  }
  const live=createLive({scene,walk,requestRender,worldHost,onAppearance:model=>actors.setAppearance(model),
    beforeOnline:async()=>await authorizePublicEntry()&&await preparePublicEntry(),
    confirmSwitch:async target=>{
      if(paused()||worldFlight||filming.active||filming.photoActive||services.passenger||inMission()) {
        say('请先结束当前活动，再切换世界');
        return false;
      }
      walk.releaseLock();
      walk.keys.clear();
      touch?.reset();
      walk.inputPaused=true;
      try {
        const approved=await confirmWorldSwitch(target,{
          signedIn:auth.isLogged(),firstPublic:progress.get('play')?.publicVisited!==true,
        });
        if(approved) {
          persist();
          savePosition();
          void progress.flush();
        }
        return approved;
      } finally {
        if(!dialog.open) walk.inputPaused=false;
      }
    }});
  wantsPublic=()=>live.state.on;
  isPublicWorld=()=>live.online;
  const worldControls=worldHost.querySelector('.echo-world-controls');
  const storyPoints=createStoryPoints(twin,worldControls,minimap.setStoryPoints);
  auth.attach(live,model=>actors.setAppearance(model),adoptAccount);
  let entryProfilePending=false;
  if(firstUser?.profileDone) {
    const saved=saveProfile({...firstUser,owner:firstUser.uid});
    actors.setAppearance(saved.model);
    live.setProfile(saved);
  }
  const social=createSocial({live,touchMode:twin.touchMode,mobileRail:twin.touchMode?worldControls:null,
    onMe:twin.touchMode?null:()=>{if(!paused()&&!social.state.sheet) menus.open('mine');},
    onChatNotice:audio.notifyChat,canInteract:()=>!paused()&&!walk.passenger});
  let announcedPublic=false;
  live.on(message=>{
    if(message.t==='world-status'&&!live.state.on) announcedPublic=false;
    if(message.t!=='w') return;
    if(!announcedPublic) {
      announcedPublic=true;
      say('已进入公共世界 · 联机已开启，沿用当前账号进度');
    }
    if(progress.uid&&!progress.get('play')?.publicVisited) {
      progress.set('play',{...progress.get('play'),publicVisited:true});
    }
  });
  if(new URLSearchParams(location.search).has('debug')){window.__live=live;window.__social=social;}
  const atlasPlaces=mapPlaces(twin);
  const animals=createCampusAnimals(twin,minimap,{
    life:state.life,vitals,persist,reward,
    dormAt:()=>atlasPlaces.find(item=>item.category==='学生宿舍'&&item.name===auth.getUser()?.dorm),
  });
  actors.setCatTitle(animals.title()?.name);
  let destination=null;
  function mapLanding(place) {
    const [x,z]=place.approach||[place.x,place.z];
    const point={x,z};
    const bounds=place.footprint;
    if (!bounds && walk.canLandAt(point)) return {...place,...point};
    const radius=bounds?Math.max(75,Math.hypot(bounds.right-bounds.left,bounds.bottom-bounds.top)/2+26):28;
    const result=minimap.walkableNear(point,radius).find(spot=>{
      if (bounds && spot.x>=bounds.left-1 && spot.x<=bounds.right+1 && spot.z>=bounds.top-1 && spot.z<=bounds.bottom+1) return false;
      return walk.canLandAt(spot);
    });
    return result?{...place,...result,approach:undefined}:null;
  }
  function jumpLanding(place) {
    const [x,z]=place.approach||[place.x,place.z];
    if(walk.jumpSurfaceAt({x,z})) return {...place,x,z,approach:undefined};
    return mapLanding(place);
  }
  world.updateBoards(state.boards);
  const dialog=byId('echo-dialog');
  const prompt=byId('echo-interaction-prompt');
  const interactionButtons=[byId('echo-interact')];
  let actions=[],interactionChoices=[],lastTick=0,noticeTimer=0,lastRefresh=0,unmounted=null;
  async function capturePhoto(camera,preview,landscape,subject) {
    savePosition();
    const position=walk.model.worldToLocal(camera.position.clone());
    const {pick}=twin.interaction;
    const ray=new THREE.Raycaster();
    ray.far=225*walk.scale;
    let framedPlace;
    for (const y of [0,.35]) {
      if (subject||framedPlace) break;
      ray.setFromCamera(new THREE.Vector2(0,y),camera);
      const hit=ray.intersectObjects(pick.meshes,false).find(item=>pick.byId.has(item.object.userData.pickId));
      framedPlace=hit&&pick.byId.get(hit.object.userData.pickId).name;
    }
    const place=subject||framedPlace||atlasPlaces.reduce((a,b)=>dist(position,a)<dist(position,b)?a:b).name;
    const timeLabel=twin.time.label, season=twin.season.label, weatherLabel=twin.weather.label;
    const calendar=twin.clock?.sample?.()??{};
    const pose=walk.pose();
    const filename='校园回声 · '+place+' · '+new Date().toISOString().replace(/[:.]/g,'-')+'.jpg';
    const id=crypto.randomUUID?.()??Date.now().toString(36);
    const result=renderPhoto(twin.renderer,twin.scene,camera,preview,landscape,place);
    const blob=await result.original;
    if (!twin.touchMode) downloadPhoto(blob,filename);
    const mobileReview=message=>({review:()=>menus.photoPreview(blob,filename,{message})});
    try {
      await writePhoto(id,blob);
    } catch {
      return twin.touchMode?mobileReview('本机相册暂时无法写入，请在此页分享或保存。'):'4K 照片已下载，原图相册暂时无法写入。';
    }
    const original=state.photos;
    state.photos=[{id,filename,name:place+' · '+season,place,
      meta:`${season}季 · ${weatherLabel} · ${timeLabel}`,data:result.preview,
      pose:{x:pose.x,z:pose.z,bearing:pose.bearing},
      day:calendar.day,seasonKey:calendar.season,weatherKey:calendar.weather,hours:calendar.hours},...original].slice(0,8);
    if (!persist()) {
      state.photos=original;
      removePhoto(id).catch(()=>{});
      return twin.touchMode?mobileReview('本机相册空间不足，请在此页分享或保存。'):'4K 照片已下载，校园相册空间不足。';
    }
    for (const shot of original.slice(7)) if (shot.id) removePhoto(shot.id).catch(()=>{});
    return twin.touchMode?mobileReview('已保存到校园相册。'):null;
  }
  const filming=createFreeCamera(twin,byId('echo-camera-hud'),capturePhoto,actors);
  const modalOpen=()=>dialog.open&&dialog.dataset.view!=='animal';
  const paused=()=>entryProfilePending||modalOpen()||walk.inputPaused||filming.active||filming.photoActive||document.hidden||twin.orientationBlocked();
  function toggleFilm() {
    if(filming.active) {filming.close();return;}
    if(worldFlight||walk.actorFishing||social.state.sheet||filming.photoActive||entryProfilePending||twin.orientationBlocked()) return;
    if(dialog.open) {dialog.close();walk.inputPaused=false;}
    if(paused()) return;
    touch?.reset();
    filming.open(actors.viewCamera());
  }
  const touch=twin.touchMode?bindTouchControls(walk,filming,()=>say(actors.cycleView()),actors.inspectTap):null;
  const clickTone=event=>{
    const button=event.target.closest?.('button, a, [role="button"], summary');
    if(button&&!button.disabled&&button.getAttribute('aria-disabled')!=='true'&&!prompt.contains(button)&&button.id!=='echo-bell') audio.cue();
    else if(event.target===walk.canvas) audio.unlock();
  };
  document.addEventListener('click',clickTone,true);
  let lastHud=0, storyTime=0;
  const say=(note,duration=3300)=>{
    const el=byId('echo-toast');el.textContent=note;el.hidden=false;
    clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{el.hidden=true;},duration);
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
      const started=performance.now();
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
      clock.synchronize(data.serverTime,performance.now()-started);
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
    campusReward:reward,
    close:()=>dialog.close(),
    dispatch:()=>menus.dispatch(),
    mountCart(pose) {
      if(!walk.canLandAt(pose)) {say('请等巡检车停在地面上。');return false;}
      walk.landAt(pose);
      state.utility=true;walk.riding=true;walk.bikeYaw=walk.rotation.y;walk.vehicleSpeed=7.6;walk.driveSpeed=walk.bikeSpeed=0;
      byId('echo-speed').hidden=false;
      byId('echo-bell').hidden=false;
      document.body.classList.add('echo-riding');
      return true;
    },
  });
  function leaveCart({returning=false,forced=false}={}) {
    if(!state.utility) return;
    const pose=services.cartPose();
    const angle=pose.bearing*Math.PI/180;
    const exit=[1.8,-1.8,2.4,-2.4].map(side=>({
      x:pose.x+Math.cos(angle)*side,z:pose.z+Math.sin(angle)*side,bearing:pose.bearing,
    })).find(point=>walk.canLandAt(point));
    if(!exit&&!forced) {say('这里没有安全的下车位置，请换个地方停车。');return;}
    state.utility=false;walk.riding=false;walk.vehicleSpeed=undefined;walk.driveSpeed=walk.bikeSpeed=0;
    document.body.classList.remove('echo-riding');
    byId('echo-speed').hidden=byId('echo-bell').hidden=true;
    services.parkCart(returning);
    if(exit&&!forced) walk.landAt(exit);
    if(returning) say('巡检车已归还工坊');
  }
  const coastSpeed=()=>{
    const drive=walk.driveSpeed||0;
    const speed=Math.min(Math.abs(drive),walk.bikeSpeed||0);
    return speed>.34?Math.sign(drive)*speed:0;
  };
  let brakeSoundActive=false;
  const mount=(place,parking=null)=>{
    if(!world.bicycleReady(place.id)) {say('自行车落水后正在刷新');return false;}
    if (place.id.startsWith('roadside:')) {
      const pose=walk.pose();
      const {bearing,pitch}=pose;
      if (!world.nearbyRoadside(pose).includes(place)||!walk.canLandAt(place)) {
        say('请靠近自行车，在平坦处上车。');
        return false;
      }
      walk.landAt({x:place.x,z:place.z,bearing,pitch});
    } else if(parking) {
      const {bearing,pitch}=walk.pose();
      if(!walk.canLandAt(parking)) return false;
      walk.landAt({...parking,bearing,pitch});
    }
    life.record('bike');
    if(unmounted) world.cancelBikeDrop(unmounted.phase);
    unmounted=null;state.bike=place.id;walk.riding=true;walk.bikeYaw=walk.rotation.y;walk.driveSpeed=walk.bikeSpeed=0;walk.bikeReversing=false;walk.bikeSteer=walk.bikeLean=0;walk.bikeBoosting=false;walk.bikeBlockedFor=0;walk.lift=walk.velocity=0;
    walk.bikeBrakeSpeed=0;
    if (place.yaw!==undefined) walk.bikeYaw=place.yaw;
    world.rider(true,place.id);
    document.body.classList.add('echo-riding');
    byId('echo-speed').hidden=true;
    byId('echo-bell').hidden=false;
    say(twin.touchMode?'摇杆向前踩踏，向后刹停后倒车。也可以按住刹车按钮。':'W / ↑ 踏车 · 空格刹车 · S / ↓ 刹停后倒车 · F 下车 · B 车铃');
    return true;
  };
  const dismount=(returnBike=false,silent=false)=>{
    if(!state.bike) {
      if(returnBike&&unmounted) {
        world.cancelBikeDrop(unmounted.phase);
        unmounted=null;
        world.rider(false);
      }
      return;
    }
    let stepOff=null;
    if(!returnBike) {
      const p=walk.pose();
      const bearing=walk.bicycleBearing;
      const parking={phase:state.bike,x:p.x,z:p.z,bearing};
      const roadside=state.bike.startsWith('roadside:');
      const speed=coastSpeed();
      if(speed) world.dropBike(parking,speed);
      else if(roadside) world.parkRoadside(p,bearing);
      unmounted=roadside?null:parking;
      const direction=THREE.MathUtils.degToRad(bearing);
      for (const sign of [1,-1]) {
        const point={x:p.x+sign*.95*Math.cos(direction),z:p.z+sign*.95*Math.sin(direction)};
        if (walk.canLandAt(point)) {stepOff={...point,bearing:p.bearing,pitch:p.pitch};break;}
      }
    } else unmounted=null;
    state.bike=null;walk.riding=false;walk.bikeReversing=false;walk.driveSpeed=walk.bikeSpeed=0;
    brakeSoundActive=false;
    walk.keys.clear();
    if (stepOff) walk.landAt(stepOff);
    world.rider(false,null,unmounted);
    document.body.classList.remove('echo-riding');
    byId('echo-speed').hidden=byId('echo-bell').hidden=true;
    if(returnBike&&!silent) say('自行车已归还');
  };
  const go=(place,{continuing=false,jump=false}={})=>{
    if(services.passenger) {say('请到站下车后再前往其他地点。');return;}
    boats.release();
    if(!continuing) {dismount(true);leaveCart({forced:true});destination=null;}
    walk.keys.clear();walk.flying=false;
    const [x,z]=(PLACE[place.id]===place&&place.approach)||[place.x,place.z];
    const pose={x,z,bearing:place.bearing||0,pitch:place.pitch||0};
    if(!jump||place.groundOnly||!walk.landFromJump(pose)) walk.landAt(pose);
    dialog.close();requestRender();
  };

  function startJump(place,name) {
    if(worldFlight||filming.active||filming.photoActive||walk.actorFishing||services.passenger||inMission()) return false;
    worldFlight={deadline:performance.now()+180,arrival:place,jump:true,name,style:jumpStyle()};
    audio.setTransferActive(true);
    walk.releaseLock();
    walk.keys.clear();
    touch?.reset();
    walk.inputPaused=true;
    dialog.close();
    document.body.classList.add('echo-transferring');
    transferNotice.hidden=false;
    transferNotice.dataset.flight='loading';
    transferNotice.textContent='正在准备跳转…';
    requestRender();
    return true;
  }

  function preparePublicEntry() {
    if(worldFlight||filming.active||filming.photoActive||services.passenger||inMission()) {
      say('请先结束当前活动，再进入公共世界');
      return false;
    }
    const visited=progress.get('play')?.publicVisited===true;
    const plaza={...PLACE.library,x:0,z:285,bearing:0};
    const arrival=visited?null:(walk.canLandAt(plaza)?plaza:mapLanding(PLACE.library));
    walk.releaseLock();
    walk.keys.clear();
    touch?.reset();
    walk.inputPaused=true;
    transferNotice.hidden=false;
    transferNotice.dataset.flight='countdown';
    transferNotice.textContent='即将进入公共世界 · 3 秒';
    audio.setTransferActive(true);
    document.body.classList.add('echo-transferring');
    return new Promise(resolve=>{
      worldFlight={deadline:performance.now()+3000,arrival,resolve};
    });
  }

  function tickWorldFlight(now) {
    if(!worldFlight||twin.orientationBlocked()||document.hidden) return;
    const flight=worldFlight;
    if(!flight.camera) {
      const remaining=Math.ceil((flight.deadline-now)/1000);
      if(remaining>0) {
        if(flight.jump) return;
        const label='即将进入公共世界 · '+remaining+' 秒';
        if(transferNotice.textContent!==label) transferNotice.textContent=label;
        return;
      }
      const source=actors.viewCamera();
      flight.origin=source.clone();
      flight.camera=source.clone();
      flight.started=now;
      const stepped=flight.style==='stepped';
      flight.duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:
        stepped?STEP_JUMP_SECONDS:flight.jump?3.1:4.2;
      if(flight.jump) {
        flight.departure=walk.camera.position.clone();
        const destination=walk.jumpSurfaceAt(flight.arrival);
        const {x,y,z}=destination??flight.departure;
        flight.destination=new THREE.Vector3(x,y+(destination?1.7*walk.scale:0),z);
        flight.flyTo=flight.destination.clone().add(flight.origin.position).sub(flight.departure);
        flight.departure.y=flight.origin.position.y;
      } else if(flight.arrival) go(flight.arrival);
      if(stepped) {
        const height=165*walk.scale;
        flight.apex=Math.max(walk.box.max.y+45*walk.scale,flight.departure.y+height,flight.destination.y+height);
        flight.overhead=new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI/2,0,0,'YXZ'));
        flight.lastBeat=-1;
        flight.elapsed=0;
        flight.lastFrame=now;
      }
      flight.resolve?.(true);
      if(flight.jump) {
        transferNotice.dataset.flight='flying';
        transferNotice.textContent=flight.name?'前往 '+flight.name:'前往任务地点';
        missionDisplay();
      } else {
        transferNotice.dataset.flight='flying';
        transferNotice.textContent=flight.arrival?'前往图书馆广场':'正在切换世界';
      }
      audio.cue('world-flight-start');
    }
    let elapsed=(now-flight.started)/1000;
    if(flight.style==='stepped') {
      // Keep the cuts and impacts in sequence even if the renderer drops frames.
      flight.elapsed+=Math.min(.20,(now-flight.lastFrame)/1000);
      flight.lastFrame=now;
      elapsed=flight.elapsed;
    }
    const t=flight.duration?Math.min(1,elapsed/flight.duration):1;
    const step=flight.style==='stepped'?steppedJumpFrame(elapsed):null;
    const travel=step?.travel??THREE.MathUtils.smootherstep(t,0,1);
    if(flight.jump&&!flight.relocated&&(travel>.035||t===1)) {
      go(flight.arrival,{jump:true});
      flight.relocated=true;
    }
    const destinationCamera=actors.viewCamera();
    if(flight.jump&&flight.relocated&&travel<.92) actors.player.visible=false;
    if(t===1) {
      if(flight.jump&&!flight.ready) {
        flight.camera.copy(destinationCamera);
        if(!flight.loading) {
          flight.loading=true;
          transferNotice.dataset.flight='loading';
          transferNotice.textContent='正在加载目的地…';
          void twin.prepareArrival().then(()=>{flight.ready=true;});
        }
        return;
      }
      worldFlight=null;
      audio.cue('world-flight-end');
      audio.setTransferActive(false);
      walk.inputPaused=false;
      transferNotice.hidden=true;
      delete transferNotice.dataset.flight;
      document.body.classList.remove('echo-transferring');
      savePosition();
      if(flight.jump) say(flight.name?'已跳转到 '+flight.name+' 附近':'已跳转到任务地点');
      requestRender();
      return;
    }
    const view=flight.camera;
    if(step) {
      if(step.beat>flight.lastBeat) {
        flight.lastBeat=step.beat;
        audio.cue('world-flight-beat',step.beat);
      }
      view.position.lerpVectors(flight.departure,flight.destination,step.travel);
      view.position.y=THREE.MathUtils.lerp(view.position.y,flight.apex,step.height);
      if(step.overhead<1) view.position.lerp(flight.origin.position,1-step.overhead);
      view.quaternion.copy(flight.origin.quaternion).slerp(flight.overhead,step.overhead);
      view.position.lerp(destinationCamera.position,step.handoff);
      view.quaternion.slerp(destinationCamera.quaternion,step.handoff);
      if(step.overhead>.24) walk.clearJumpCamera(view.position);
    } else {
      const rise=Math.sin(Math.PI*travel)**1.4;
      const targetCamera=flight.flyTo??destinationCamera.position;
      view.position.lerpVectors(flight.origin.position,targetCamera,travel);
      view.position.y+=rise*((flight.jump?128:95)*walk.scale+flight.origin.position.distanceTo(targetCamera)*.28);
      if(flight.flyTo) view.position.lerp(destinationCamera.position,THREE.MathUtils.smootherstep(t,.86,1));
      const overhead=new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI*.46,0,0,'YXZ'));
      view.quaternion.copy(flight.origin.quaternion).slerp(destinationCamera.quaternion,travel)
        .slerp(overhead,Math.min(1,rise*1.14));
      if(flight.jump&&rise>.025) walk.clearJumpCamera(view.position);
    }
    view.aspect=destinationCamera.aspect;
    view.updateProjectionMatrix();
    requestRender();
  }
  // 剧情引擎：主线、支线、随机事件、属性都归它管
  const story=createStory({state,say,persist,progress,lakeBank,reward,touchMode:twin.touchMode,isDialogOpen:modalOpen});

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
  const jumpLink=byId('echo-task-jump');
  jumpLink.addEventListener('click',quickJump);
  byId('echo-mobile-task')?.addEventListener('click',()=>menus.open('story'));
  const missionDisplay=()=>{
    const q=state.quest, route=state.route, hud=story.hud();
    const tracked=story.goal();
    const inProgress=q||route;
    byId('echo-current-mode').textContent=q?'骑行挑战':route?'寻宝路线':tracked?.side?'支线追踪':'主线追踪';
    const speaker=tracked?.step?.who||tracked?.step?.npc;
    actors.setStoryActor(!inProgress&&speaker?tracked:null,speaker,speaker?SPEAKERS[speaker]:null);
    const panel=byId('echo-mission');
    panel.hidden=Boolean(hud.finished&&!tracked&&!inProgress&&!destination);
    taskButton.hidden=Boolean(inProgress);
    jumpLink.hidden=Boolean(inProgress)||!(tracked||destination);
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
      world.target(actors.storySpot(tracked)?null:tracked);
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
    say(twin.touchMode?'读线索找下一站，到达后点按「找到线索」。':'读线索找下一站。到达后按 F，或点击「找到线索」。');
  }
  const inMission=()=>Boolean(state.quest||state.route);
  function canWaitForStars(here = walk.pose()) {
    const goal=story.goal();
    return !inMission()&&goal?.side&&goal.step.t==='condition'&&goal.place==='hill'&&!here.flying&&dist(here,goal)<=goal.r;
  }
  function waitForStars() {
    if(!canWaitForStars()) return;
    if(!clock.waitForStars()) {say('暂时没有等到晴夜。');return;}
    twin.environmentControls.reset();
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
    if(storyGoal) return {...storyGoal,...actors.storySpot(storyGoal),objective:story.hud().objective};
    return null;
  }
  function quickJump() {
    if(inMission()||services.passenger) {
      say('请结束当前挑战或到站下车后再快速跳转。');
      return;
    }
    const goal=destination||target();
    if(!goal) {menus.open('explore');return;}
    const actor=destination?null:actors.storySpot(story.goal());
    const subject=destination?.mapPoint||goal;
    const landing=actor?nearSpeaker(actor):destination?.mapPoint&&walk.canLandAt(goal)?goal:jumpLanding(goal);
    if(!landing) {say('目标附近没有可站立的位置。');return;}
    const bearing=dist(landing,subject)>.1
      ? Math.atan2(subject.x-landing.x,landing.z-subject.z)*180/Math.PI
      : goal.bearing??walk.pose().bearing;
    const name=actor?SPEAKERS[goal.step.who||goal.step.npc]:goal.name||PLACE[goal.place]?.name;
    startJump({...landing,bearing,pitch:0,groundOnly:Boolean(actor)},name);
  }

  function nearSpeaker(actor) {
    const {scale,model}=walk;
    const current=walk.pose();
    const angle=Math.atan2(current.z-actor.z,current.x-actor.x);
    const floorAt=(x,z)=>walk.walkableGround(model.position.x+x*scale,model.position.z+z*scale);
    const floor=floorAt(actor.x,actor.z);
    if(floor===undefined) return null;
    for(const radius of [4.2, 2.8, 1.8]) {
      for(const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
        const direction=angle+turn*Math.PI/4;
        const dx=Math.cos(direction)*radius, dz=Math.sin(direction)*radius;
        let previous=floor, clear=true;
        for(let part=1;part<=4;part++) {
          const next=floorAt(actor.x+dx*part/4,actor.z+dz*part/4);
          if(next===undefined||Math.abs(next-previous)>.3*scale) {clear=false;break;}
          previous=next;
        }
        if(clear) return {x:actor.x+dx,z:actor.z+dz};
      }
    }
    return null;
  }

  function advance(arrived) {
    const q=state.quest;
    if(!q && state.route) {
      const g=state.route;
      if(++g.index>=g.stops.length) {
        if(!g.unpublished) reward('校园寻宝',8,'route:'+(g.id||g.title));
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
      if(result.first) {state.resources.wood++;state.resources.parts++;reward('骑行挑战',10,'challenge:'+q.kind);}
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
    progress,vitals,isPublicWorld,
    async editGuestProfile() {
      entryProfilePending=true;
      walk.inputPaused=true;
      try { await live.editProfile(); }
      finally {
        entryProfilePending=false;
        if(!dialog.open) walk.inputPaused=false;
      }
    },
    animals,
    wearCatTitle(id) {
      if(animals.wearTitle(id)) actors.setCatTitle(animals.title()?.name);
    },
    saveProgress(){savePosition();return progress.flush();},
    confirmLogout:()=>!wantsPublic()||confirmWorldSwitch('personal',{signingOut:true}),
    focusSpeaker:actors.focusSpeaker,
    suspendInteraction() {
      touch?.reset();
      actions=[];
      paintActions();
    },
    audio,services,markHub,atlasPlaces,
    mapAction(place,jump) {
      if (inMission()||services.passenger) return '请结束当前挑战或到站下车后再使用。';
      const target=jump?jumpLanding(place):mapLanding(place);
      if (!target) return '标点附近没有安全落点，请另选位置。';
      if (jump) {
        if(!startJump(target,place.name)) return '请结束当前活动后再跳转。';
      }
      else {
        destination={...target,mapPoint:place};
        dialog.close();
        missionDisplay();
        say('已规划前往 '+place.name);
      }
    },
    film:toggleFilm,
    playerProfile:()=>({...live.profile, ...social.state.you, online:social.state.online}),
    taskGoal:story.goal,
    beginStory,
    travelToTask() {
      const goal=story.goal();
      if(!goal||state.quest||state.route) return;
      const place=PLACE[goal.place];
      if(place&&dist(walk.pose(),place)>70) {
        const landing=jumpLanding(place);
        if(landing) startJump(landing,place.name);
        else say('任务地点附近没有安全落点。');
      }
      else dialog.close();
    },
    canWaitForStars,waitForStars,
    savePosition,
    readOriginal:shot=>readPhoto(shot.id),
    async downloadOriginal(shot) {
      const blob=await readPhoto(shot.id);
      if (!blob) throw Error('本机相册找不到这张 4K 原图。');
      downloadPhoto(blob,shot.filename);
    },
    openPhoto() {
      dialog.close();
      walk.inputPaused=false;
      byId('echo-photo-shortcut').focus();
      filming.togglePhone();
    },
    playPet:actors.playWithPet,
    renamePet(name) {life.namePet(name);actors.updatePetName();},
    canPet:actors.canPet,
    petMode(mode) {
      const point=mode==='stay'?actors.petSpot():null;
      if (mode==='stay'&&!point) return false;
      life.setPetMode(mode,point);
      requestRender();
      return true;
    },
    navigate(place) {
      destination=place?.approach?{...place,x:place.approach[0],z:place.approach[1],mapPoint:place}:place||null;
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
  function restoreConversationMouse() {
    if(dialog.open||worldFlight||!dialog.dataset.relock) return;
    delete dialog.dataset.relock;
    if (twin.touchMode||filming.active||document.body.classList.contains('echo-camera-photo')) return;
    walk.inputPaused=false;
    walk.canvas.focus();
    walk.requestLock();
  }
  dialog.addEventListener('close',()=>{
    if(dialog.open||walk.actorFishing) return;
    const takingPhoto=document.body.classList.contains('echo-camera-photo');
    if (dialog.dataset.view!=='animal'&&!takingPhoto&&!entryProfilePending&&!worldFlight) walk.inputPaused=false;
    walk.actorFishing=false;
    walk.actorReading=false;
    actors.focusSpeaker(null);
    world.preview(null);world.fishingCast(false);
    if (!takingPhoto) walk.canvas.focus();
    requestRender();
    if (navigator.userActivation?.isActive) restoreConversationMouse();
    else delete dialog.dataset.relock;
  });
  dialog.addEventListener('click',restoreConversationMouse);
  dialog.addEventListener('cancel',event=>{
    event.preventDefault();
    dialog.close();
    restoreConversationMouse();
  });
  function nearbyActions(p) {
    const angle=THREE.MathUtils.degToRad(p.bearing);
    const x=Math.sin(angle),z=-Math.cos(angle);
    return actions.flatMap(action=>{
      if(!action.target) return [{action,score:2}];
      const dx=action.target.x-p.x,dz=action.target.z-p.z;
      const range=Math.hypot(dx,dz);
      if(range>action.reach) return [];
      const forward=range<.28?1:(dx*x+dz*z)/range;
      return [{action,score:(1-forward)*4+range*.3}];
    }).sort((a,b)=>a.score-b.score).map(({action})=>action);
  }
  function activate(action) {
    if(paused()||!action) return;
    actions=[];
    paintActions();
    audio.cue('interact');
    actors.faceInteraction(action.target);
    action.run();
    restoreConversationMouse();
  }
  function paintActions(p=walk.pose()) {
    interactionChoices=paused()?[]:assignInteractionKeys(nearbyActions(p));
    for(const [index,{key,action}] of interactionChoices.entries()) {
      let button=interactionButtons[index];
      if(!button) {
        button=interactionButtons[0].cloneNode(true);
        button.removeAttribute('id');
        interactionButtons.push(button);
        prompt.append(button);
      }
      button.dataset.choice=index;
      const badge=button.querySelector('kbd'), label=button.querySelector('span');
      badge.hidden=!key;
      if(badge.textContent!==key) badge.textContent=key??'';
      if(label.textContent!==action.label) label.textContent=action.label;
      if(key) button.setAttribute('aria-keyshortcuts',key);
      else button.removeAttribute('aria-keyshortcuts');
    }
    for(const [index,button] of interactionButtons.entries()) button.hidden=index>=interactionChoices.length;
    prompt.hidden=!interactionChoices.length;
  }
  const openTasks=()=>menus.open(state.route?'explore':state.quest?'survival':'story');
  taskButton.addEventListener('click',()=>{
    if(!story.state.started) beginStory();
    else openTasks();
  });
  prompt.addEventListener('click',event=>{
    const button=event.target.closest('button[data-choice]');
    if(button) activate(interactionChoices[Number(button.dataset.choice)]?.action);
  });
  byId('echo-bell').addEventListener('click',ringBell);
  const walletButton=byId('echo-wallet');
  walletButton.addEventListener('click',()=>menus.open('status'));
  const canFish=()=>!paused()&&!inMission()&&!walk.riding&&!walk.passenger&&!walk.flying&&!walk.swimming&&walk.grounded
    &&(world.fishingIceNearby()||Boolean(world.fishingTarget()));
  byId('echo-share').addEventListener('click',()=>menus.open('share'));
  byId('echo-calendar').addEventListener('click',()=>{if(!paused()) menus.open('time');});
  byId('echo-profile')?.addEventListener('click',menus.pet);
  byId('echo-film-shortcut')?.addEventListener('click',toggleFilm);
  const restoreHud=byId('echo-hud-restore');
  let restoreHudTimer;
  const showRestoreHud=()=>{
    restoreHud.hidden=false;
    clearTimeout(restoreHudTimer);
    restoreHudTimer=setTimeout(()=>{restoreHud.hidden=true;},2000);
  };
  const toggleHud=()=>{
    const hidden=document.body.classList.toggle('echo-hud-hidden');
    touch?.reset();
    if(hidden) {
      showRestoreHud();
      walk.canvas.focus();
    } else {
      clearTimeout(restoreHudTimer);
      restoreHud.hidden=true;
      byId('echo-mobile-menu').focus();
    }
  };
  restoreHud.addEventListener('click',toggleHud);
  if(twin.touchMode) walk.canvas.addEventListener('pointerdown',()=>{
    if(restoreHud.hidden&&document.body.classList.contains('echo-hud-hidden')) showRestoreHud();
  });
  const openPhone=()=>{touch?.reset();filming.togglePhone();};
  const menuActions={story:openTasks,phone:openPhone,hide:toggleHud};
  const openMenuItem=id=>{
    closeMenu();
    if(menuActions[id]) menuActions[id]();
    else menus.open(id);
  };
  const menuKeys=new Map([...pages,...menuShortcuts].map(([id,,,key])=>[/^\d$/.test(key)?'Digit'+key:'Key'+key,id]));
  byId('echo-photo-shortcut')?.addEventListener('click',openPhone);
  byId('echo-menu').querySelectorAll('[data-tab]').forEach(button=>{
    button.addEventListener('click',()=>openMenuItem(button.dataset.tab));
  });
  const hint=byId('echo-control-tip');
  const controlHint=locked=>locked?'WASD 移动 · E/F/G/H 互动 · 右键释放鼠标':'WASD 移动 · E/F/G/H 互动 · 右键锁定视角';
  let lastTaskHint,controlHintTimer;
  function showTaskHint(guidance, selectedDestination) {
    const text=selectedDestination
      ? '前往 '+(selectedDestination.name||selectedDestination.label)
      : guidance?.objective || '';
    if (text===lastTaskHint) return;
    lastTaskHint=text;
    hint.hidden=!text;
    if (!text) return;
    const step=guidance?.step;
    const focus=[selectedDestination?.name, selectedDestination?.label,
      SPEAKERS[step?.who||step?.npc], step?.item, step?.label,
      PLACE[guidance?.place]?.name, guidance?.name, '门卫室', '图书馆', '精工湖', 'J01', '南门']
      .find(word=>typeof word==='string'&&word&&text.includes(word))||text;
    const start=text.indexOf(focus);
    const emphasis=document.createElement('mark');
    emphasis.textContent=focus;
    hint.replaceChildren(text.slice(0,start),emphasis,text.slice(start+focus.length));
  }
  walk.addEventListener('lock',event=>{
    if(twin.touchMode) return;
    hint.textContent=controlHint(event.locked);
    hint.classList.add('is-visible');
    clearTimeout(controlHintTimer);
    controlHintTimer=setTimeout(()=>hint.classList.remove('is-visible'),2180);
  });
  walk.addEventListener('lockfailed',()=>{
    if(!walk.actorFishing) say(POINTER_LOCK_FAILURE,6500);
  });
  walk.addEventListener('notice',event=>say(event.text));
  walk.addEventListener('movement-sound',event=>audio.movementSound(event.kind,event.surface,event.strength));
  document.addEventListener('keydown',event=>{
    if(walk.actorFishing||worldFlight||onlineIntent||entryProfilePending||event.defaultPrevented||!walk.active||event.repeat||event.ctrlKey||event.metaKey||event.altKey||
      event.target.closest?.('.echo-world-confirm, input, textarea, select, [contenteditable]')) return;
    audio.unlock();
    if(filming.active||filming.photoActive||twin.orientationBlocked()) return;
    const menuId=event.shiftKey?undefined:menuKeys.get(event.code);
    if(dialog.open&&dialog.dataset.view==='animal'&&event.code==='Escape') {
      event.preventDefault();
      dialog.close();
      return;
    }
    if(modalOpen()) {
      if(menus.handleDialogueKey(event.code)) {
        event.preventDefault();
        restoreConversationMouse();
        return;
      }
      const closeKey=menus.closeKey();
      if(!event.shiftKey&&event.code===closeKey) {event.preventDefault();dialog.close();return;}
      if(menuId==='explore' && ['place','life','photos','pet','fish','quiz'].includes(dialog.dataset.view)) {
        event.preventDefault();dialog.close();return;
      }
      if(dialog.querySelector('.echo-tabs').hidden) return;
      const tab=pages.find(([id])=>id===menuId);
      if(tab) {event.preventDefault();menus.open(tab[0]);}
      return;
    }
    if(social.state.sheet) return;
    if(document.body.classList.contains('echo-hud-hidden')) {
      if(event.code==='KeyU'||event.code==='Escape') {event.preventDefault();toggleHud();}
      return;
    }
    const interactionKey=event.code.startsWith('Key')?event.code.slice(3):'';
    if(INTERACTION_KEYS.includes(interactionKey)) {
      const choice=interactionChoices.find(({key})=>key===interactionKey);
      if(choice&&!paused()) {
        event.preventDefault();
        activate(choice.action);
      }
      return;
    }
    const handlers={
      Escape:()=>{if(!walk.locked) byId('echo-mobile-menu').click();},
      KeyI:toggleFilm,KeyV:()=>say(actors.cycleView()),
      KeyB:ringBell,
      KeyL:menus.toggleLamp,
    };
    const handler=handlers[event.code]||(menuId?()=>openMenuItem(menuId):null);
    if(handler) {
      event.preventDefault();
      handler();
      if(dialog.open&&menuId) menus.setCloseKey(event.code);
    }
  });
  walk.flightDisabled=true;
  walk.start({lock:false});
  go(PLACE.gate);
  if(!restorePosition()&&story.state.started&&!story.hud().finished) {
    const savedPlace=PLACE[story.goal()?.place];
    if(savedPlace) go(savedPlace);
  }
  function openEntryPanel() {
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
    } else if(!shared && !story.state.started && startOnEntry && installed.get('panel')!=='pause') beginStory();

    if(installed.get('panel')==='pause'&&!dialog.open) menus.open('pause');
  }
  // Starting the game targets the public world; choosing personal here is an
  // explicit fallback (e.g. a player who signs out or cancels WeChat access).
  entryProfilePending=true;
  walk.inputPaused=true;
  void (async()=>{
    let showMine=false;
    try {
      if(loginEntry&&!firstUser) showMine=await auth.ensure({panel:'mine',resumePublic:initialWorld==='public'});
      let joined=false;
      if(initialWorld==='public') {
        try {
          if((!loginEntry||auth.isLogged())&&await authorizePublicEntry({automatic:true})) {
            live.connect();
            joined=true;
          }
        } catch(error) {reportError(error);}
        if(!joined) say('未进入公共世界 · 你可以先在个人世界游玩，或从地图旁重试登录。');
      }
      if(!joined&&!auth.getUser()) {
        await ensureProfile({onSave:profile=>{actors.setAppearance(profile.model);live.setProfile(profile);}});
      }
    } finally {
      entryProfilePending=false;
      if(!dialog.open) walk.inputPaused=false;
      openEntryPanel();
      if(showMine) menus.open('mine');
    }
  })().catch(reportError);
  if(auth.getHandoffMessage()) say(auth.getHandoffMessage());
  let nextPositionSave=0;
  let nextVitalsSave=0;
  let lastVitalsAt, nextHeartbeat=0, nextHungerSound=0;
  document.addEventListener('visibilitychange',()=>{lastVitalsAt=undefined;});
  function tick(now,dt) {
    filming.tick(dt);
    touch?.update();
    services.tick(dt,(paused()&&dialog.dataset.view!=='dispatch')||filming.active);
    boats.tick(dt,paused()||filming.active||filming.photoActive);
    world.updateDroppedBikes(now,dt);
    world.updateIceBikes(now);
    if(unmounted?.sunk) unmounted=null;
    world.updateSubmergedBikes(now);
    if (state.bike) {
      const ridingPaused=paused()&&!filming.photoActive;
      world.updateRide(walk.pose(),ridingPaused?0:dt);
      const water=walk.bicycleWater();
      if(water!==undefined) {
        world.sinkBike(state.bike,water,now);
        dismount(true,true);
        touch?.reset();
        walk.enterWater();
        if(state.quest) stopMission();
        say('自行车落水，30 秒后在原处刷新');
      } else if (!ridingPaused) {
        const braking=walk.bikeBrakeSpeed>.22;
        if(braking&&!brakeSoundActive) audio.bicycleBrake(walk.bikeBrakeSpeed);
        brakeSoundActive=braking;
        if(!braking) audio.bicycle(walk.bikeSpeed||0,(walk.bikeSpeed||0)>.16&&walk.axes().f>0&&!walk.keys.has('Space')&&!walk.bikeReversing,walk.bikeBoosting);
      }
    }
    actors.tick(now,dt,{hours:time.hours,weather:weather.key},worldFlight?.camera||(filming.active||filming.photoActive?filming.camera:null));
    tickWorldFlight(now);
    live.tick(now,dt);
    storyPoints.tick(dt);
    const q=state.quest;
    const isPaused=paused();
    const pose=walk.pose();
    animals.tick(now,dt,pose,isPaused);
    const animal=menus.activeAnimal();
    if(animal&&(dist(pose,animal)>6.5||walk.riding||walk.passenger||walk.boating||walk.swimming||walk.flying)) dialog.close();
    const activeVitals=!isPaused&&dt>0;
    const vitalsElapsed=activeVitals&&lastVitalsAt!==undefined?Math.max(0,(now-lastVitalsAt)/1000):0;
    lastVitalsAt=activeVitals?now:undefined;
    if(activeVitals) {
      const axes=walk.axes();
      if(vitals.tick(vitalsElapsed,Boolean(axes.f||axes.r),walk.swimming)&&!inMission()&&!walk.passenger) {
        go(PLACE.gate);vitals.recover();say('体力耗尽，已在南门恢复。');
      }
    }
    if(vitals.data.health>=20) nextHeartbeat=0;
    else if(activeVitals&&now>=nextHeartbeat) {
      nextHeartbeat=now+1120;
      audio.vitalsSound('heartbeat');
    }
    if(vitals.data.hunger>=20) nextHungerSound=0;
    else if(activeVitals&&now>=nextHungerSound) {
      nextHungerSound=now+12500;
      audio.vitalsSound('hunger');
    }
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
    if (now>=nextPositionSave) {
      nextPositionSave=now+3000;
      savePosition();
    }
    if(activeVitals&&!inMission()&&!adopting&&vitals.grantAllowance(clock.worldSeason())) {
      audio.cue('reward');
      say('生活费到账 · +1000 校园币',6500);
    }
    if(now>=nextVitalsSave) {nextVitalsSave=now+15000;persist();}
    const lowHealth=vitals.data.health<20, lowHunger=vitals.data.hunger<20;
    const warning=byId('echo-vitals-warning');
    const warningText=lowHealth&&lowHunger?'生命和饱腹偏低，请补充食物'
      :lowHealth?'生命偏低，请及时恢复':lowHunger?'饱腹偏低，请及时进食':'';
    if(warning.textContent!==warningText) warning.textContent=warningText;
    warning.hidden=!warningText;
    for(const key of ['health','hunger']) {
      const value=Math.ceil(vitals.data[key]);
      const bar=byId('echo-'+key), text=byId('echo-'+key+'-value');
      if(bar.value!==value) {bar.value=value;text.textContent=value;}
      bar.toggleAttribute('data-low',vitals.data[key]<20);
    }
    const balance=walletButton.querySelector('b');
    if(balance.textContent!==String(vitals.data.coins)) balance.textContent=vitals.data.coins;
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
      story.tick(storyTime,now,current,{hours:time.hours,weather:weather.key,placeId:state.closest.id,day:clock?.sample?.().day,
        sprinting:!walk.storySprintDisabled&&axes.sprint&&Boolean(axes.f||axes.r),riding:Boolean(state.bike),visited:state.visited.size,paused:isPaused});
      storyTime=0;
    }
    byId('echo-place').textContent=nearest.name;
    byId('echo-bearing').textContent=directions[Math.round(current.bearing/45)%8]+
      ' · '+String(Math.round(current.bearing)%360).padStart(3,'0')+'°';
    world.detail(current);
    if(state.quest) byId('echo-resources').textContent=challengeStatus(state.quest);
    else if(now-lastHud>300) {lastHud=now;missionDisplay();}
    if(state.utility) byId('echo-speed').textContent=Math.round((walk.bikeSpeed||0)*3.6)+' km/h';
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
      const heading=Math.atan2(hop.x-current.x,current.z-hop.z)*180/Math.PI-current.bearing;
      const sector=Math.round(heading/45);
      const arrow=navigationArrows[(sector%8+8)%8];
      const atGoal=dist(current,guidance)<=(guidance.r??(q?.race?20:13));
      const distanceLabel=[arrow,Number.isFinite(range)?`${range} m`:null].filter(Boolean).join(' ');
      const hintLabel=atGoal?'已到附近':distanceLabel;
      byId('echo-objective').textContent=guidance.objective+((!state.route||state.route.hint)&&hintLabel?` · ${hintLabel}`:'');
    }
    if (twin.touchMode) showTaskHint(guidance,!inMission()?destination:null);
    else hint.classList.toggle('is-ride-hint',Boolean(services.passenger&&!isPaused));
    actions=[];
    const offer=(id,label,run,target=null,reach=5.8,kind='other')=>actions.push({id,label,run,target,reach,kind});
    if(canFish()) offer('fish',world.fishingIceNearby()?'冰钓':'水边垂钓',()=>{if(canFish()) menus.fish();});
    if(boats.active&&!isPaused) {
      boats.check(current,offer);
      if(!twin.touchMode) {
        hint.classList.add('is-ride-hint');
        hint.textContent='W / S 划桨 · A / D 转向 · F 下船 · H 钓鱼';
      }
    } else if(services.passenger&&!isPaused) {
      services.check(current,offer);
      if (!twin.touchMode) hint.textContent=services.info()+' · A / D 左右移动 · 鼠标转视角 · F 下车';
    } else if(!current.flying&&!isPaused) {
      const station=PLACES.find(p=>p.bike&&Math.hypot(p.bike[0]-current.x,p.bike[1]-current.z)<6.5);
      if (state.bike) {
        const returning=!q&&station?.id===state.bike&&!coastSpeed();
        offer('dismount','下车',()=>dismount(),null,0,'exit-vehicle');
        if(returning) offer('return-bike','归还自行车',()=>dismount(!coastSpeed()),null,0,'vehicle-service');
      } else if (state.utility) {
        const returning=services.atWorkshop(current);
        offer('leave-utility','下巡检车',()=>leaveCart(),null,0,'exit-vehicle');
        if(returning) offer('return-cart','归还巡检车',()=>leaveCart({returning:true}),HUBS.workshop,7.5,'vehicle-service');
      } else if (unmounted&&world.bicycleReady(unmounted.phase)&&dist(current,unmounted)<6) {
        const parking=unmounted;
        offer('parked','骑上自行车',()=>mount(PLACE[parking.phase],parking),parking,5.8,'board');
      }
      if(inMission()) {
        if(q?.index===0&&station?.id==='gate'&&!state.bike&&world.bicycleReady(station.id)&&unmounted?.phase!==station.id) {
          offer('departure','借车出发',()=>{if(mount(station))advance(station);},{x:station.bike[0],z:station.bike[1]},6.5,'board');
        } else if(goal&&dist(current,goal)<(q?.race?20:13)&&(!q||state.bike)) {
          const label=q?.race?'打卡':state.route?'找到线索':q.index===1?'读路标，选路线':
            q.index===3?'交付包裹':q.checkpoint?'拾取包裹':'通过检查点';
          offer('checkpoint',label,()=>advance(goal),goal,q?.race?20:13,'story');
        }
      } else {
        const storyAction=state.bike||state.utility?null:story.actionAt(current,goal);
        const questSpeaker=storyAction&&['talk','npc'].includes(goal?.step?.t)?goal.step.who||goal.step.npc:null;
        if(storyAction) offer('story',storyAction.label,storyAction.run,goal,Math.min(goal?.r??6,9),questSpeaker?'npc':'story');
        if(canWaitForStars(current)) offer('wait','在坡上等到晴夜',waitForStars,story.goal(),9,'story');
        if(station&&world.bicycleReady(station.id)&&unmounted?.phase!==station.id&&!state.bike&&!state.utility) offer('bike','借自行车',()=>mount(station),{x:station.bike[0],z:station.bike[1]},6.5,'board');
        if(!state.bike&&!state.utility) {
          boats.check(current,offer);
          for (const bike of world.nearbyRoadside(current)) {
            offer(bike.id,bike.red?'骑上小红车':'骑上小黄车',()=>mount(bike),bike,4.5,'board');
          }
          for(const {npc,pos} of actors.nearby(current)) {
            if(npc.id!==questSpeaker) offer(npc.id,'与 '+npc.name+' 交谈',()=>menus.npc(npc),pos,5.5,'npc');
          }
          if(!walk.swimming) {
            for(const animal of animals.nearby(current)) {
              if(animal.kind==='cat') offer('campus-'+animal.id,'与猫互动',()=>menus.animal(animal),animal,5,'animal');
              else offer('campus-'+animal.id,'互动 · '+animal.name,()=>menus.animal(animal),animal,5,'animal');
            }
            if(actors.canPet()) offer('companion','与'+life.data.petName+'互动',menus.pet,actors.petSpot(),4.5,'animal');
            for(const peer of social.nearbyInteractions(current)) {
              offer(peer.id,peer.label,peer.run,peer.position,7,'npc');
            }
          }
        }
        services.check(current,offer);
        const boards=state.boards.filter(board=>dist(current,board)<9).sort((a,b)=>dist(current,a)-dist(current,b));
        for(const board of boards.slice(0,3)) offer(board.id,'查看 '+board.title,()=>menus.board(board),board);
        for(const point of storyPoints.nearby(current)) {
          const name=(point.label||point.title||'一张照片').slice(0,10);
          offer('story-'+point.id,'读「'+name+'」',()=>storyPoints.open(point),point,Math.max(7,point.gap+2),'story');
        }
      }
    }
    paintActions(current);
  }
  missionDisplay();
  return {tick,paused,state,viewCamera:()=>worldFlight?.camera||filming.camera||actors.viewCamera(),actors,minimap,story,services,audio,storyPoints,animals,boats};
}
