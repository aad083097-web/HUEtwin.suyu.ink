import { applyCampusStory } from './campus-content.mjs';
import { jumpStyle, steppedJumpFrame, STEP_JUMP_SECONDS } from './jump-transition.mjs';
import { assignInteractionKeys, INTERACTION_KEYS, rankNearbyInteractions } from './interaction-keys.mjs';
import { createAccountProgress } from './account-progress.js';
import * as THREE from 'three';
import { PLACES, PLACE, KINDS, CHALLENGE, STORY_SITES } from './world.mjs';
import { createWorld } from './scene.js';
import { createLakeBoats } from './lake-boats.js';
import { createActors } from './actors.js?v=20261217-jlu7';
import { registerExtraLight } from '../quality-lights.js?v=20261217-jlu7';
import { createJluSwans } from './jlu-swans.js?v=20261217-jlu7';
import { createJluCrowd } from './jlu-crowd.js?v=20261217-jlu7';
import { createJluFolio } from './jlu-folio.js?v=20261217-jlu7';
import { createJluRideUI } from './jlu-ride-ui.js?v=20261217-jlu7';
import { createMinimap } from './minimap.js?v=model-7d2b17d1';
import { createMenus } from './menus.js?v=20261216-midsummer1';
import { createLife, lakeBank } from './life.js';
import { createCampusWallet } from './campus-vitals.js';
import { createCampusAnimals } from './campus-animals.js';
import { createStory } from './story.js';
import { createDeveloping } from './developing.mjs';
import { DEVELOPING_CAST } from './developing-data.mjs';
import { createDevelopingSet } from './developing-set.js';
import { SPEAKERS } from './story-data.js';
import { mountInterface, menuShortcuts, pages } from './interface.js?v=20261216-drone1';
import { renderPhoto, renderStoryPhoto, writePhoto, readPhoto, removePhoto, downloadPhoto } from './photo.js?v=20261216-drone1';
import { compressPhoto, compressToDataUrl } from './image-compress.js';
import { createCodex } from './codex-store.js';
import { createStoryPoints } from './story-points.js';
import { POINTER_LOCK_FAILURE } from './wechat.js';
import { createFreeCamera } from './free-camera.js?v=20261216-drone1';
import { bindTouchControls } from './touch-controls.js';
import { createServices } from './services.js';
import { createLive } from './live.js?v=20261216-lakefix1';
import { confirmWorldSwitch, entryWorldMode } from './world-mode.mjs';
import { saveProfile, loadProfile } from './appearance.js';
import { createSocial } from './social.js';
import * as auth from './wxlogin.js';
import { HUBS } from './service-routes.mjs';
import { BIKE_POWER, CHALLENGES, FORKS, challengeResult, crossFork, runChallenge } from './challenge.mjs';
import { createCampusActivities } from './campus-activities.js';
import { createCampusBag } from './campus-bag-ui.js';
import { createCampusPlaza } from './campus-hub-ui.js';
import { FLEA_MARKET_SPOT } from './campus-hub-data.mjs';
import { PLAYGROUND_SPOTS } from './campus-activities-data.mjs';
import { uiIcon } from './ui-icons.mjs';

const navigationArrows=['↑','↗','→','↘','↓','↙','←','↖'];
const directions=['北','东北','东','东南','南','西南','西','西北'];
// 旧版多线剧情已清空下线，保持干净底座等待后续全新主线接入
const STORY_ENABLED = false;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const timed=(seconds)=>[Math.floor(seconds/60),Math.floor(seconds%60)].map(n=>String(n).padStart(2,'0')).join(':');
const installed=(new URL(location.href)).searchParams;
const initialWorld=entryWorldMode(installed);
const loginEntry=installed.get('login')==='1';
const OFFLINE_SESSION_KEY='campus-echo-replaced';
const OFFLINE_NOTICE='账号已在另一台设备或窗口进入公共世界。本页已切换到离线模式，离线进度不会保存，本页无法进入公共世界。';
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
  const seats = twin.seats ?? [];       // 管理端标了「可以坐」的摆件
  applyCampusStory(twin.content?.story);
  document.body.classList.add('echo-play');
  document.title='校园回声 · 河北工程大学';
  const {closeMenu}=mountInterface(twin.touchMode);
  let onlineIntent=false, readyForStory=false;
  let worldFlight, nextJumpAt=0;
  const JUMP_MIN_DISTANCE=10;
  const jumpCooldown=()=>Math.max(0,Math.ceil((nextJumpAt-performance.now())/1000));
  let isPublicWorld=()=>false, wantsPublic=()=>false;
  if(['online','resume-public','login','world','panel','story'].some(key=>installed.has(key))) {
    const url=new URL(location.href);
    url.searchParams.delete('online');
    url.searchParams.delete('resume-public');
    url.searchParams.delete('login');
    if(initialWorld==='public') url.searchParams.delete('world');
    url.searchParams.delete('panel');
    url.searchParams.delete('story');
    history.replaceState(history.state,'',url);
  }
  const transferNotice=document.createElement('div');
  transferNotice.className='echo-world-transfer';
  transferNotice.setAttribute('role','status');
  transferNotice.setAttribute('aria-live','polite');
  transferNotice.hidden=true;
  document.body.append(transferNotice);
  const playInstance=Array.from(crypto.getRandomValues(new Uint8Array(12)),byte=>byte.toString(16).padStart(2,'0')).join('');
  let showOffline, restorePending=false, accountSaveReady=false;
  function restoreAccount() {
    if(accountSaveReady) applyAccountSave();
    else restorePending=true;
  }
  function enterOffline() {
    const alreadyOffline=progress.offline;
    if(!alreadyOffline) {
      progress.goOffline();
      try {sessionStorage.setItem(OFFLINE_SESSION_KEY,progress.uid||auth.getUser()?.uid||'guest');} catch {}
    }
    showOffline?.(alreadyOffline);
  }
  const progress=createAccountProgress(
    (payload,keepalive)=>auth.accountProgress(payload,keepalive,playInstance),restoreAccount,enterOffline);
  let offlineUid;
  try {offlineUid=sessionStorage.getItem(OFFLINE_SESSION_KEY);} catch {}
  if(offlineUid) progress.goOffline(offlineUid==='guest'?'':offlineUid);
  const request=(path,options)=>{
    if(progress.offline) return Promise.reject(Error('离线模式下无法使用校园在线服务'));
    return api(path,options);
  };
  const firstUser=progress.offline?null:await auth.refresh();
  await progress.open(firstUser);
  let adopting;
  function adoptAccount(user) {
    if(adopting) return adopting;
    if(progress.offline) return Promise.resolve(false);
    if(!user||user.uid===progress.uid) return Promise.resolve(true);
    adopting=progress.open(user,{inGame:true}).then(reload=>{
      if(reload) applyAccountSave();
      return true;
    }).catch(error=>{say(error.message);return false;}).finally(()=>{adopting=undefined;});
    return adopting;
  }
  let folio=null, rideUI=null;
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
    const nextWallet=createCampusWallet(nextLife).data;
    for(const key of Object.keys(state.life)) delete state.life[key];
    Object.assign(state.life,nextLife,{vitals:wallet.data});
    Object.assign(wallet.data,nextWallet);
    animals.restore();
    codex.reload();
    actors.setCatTitle(codex.equippedTitleName(animals.title()?.name), codex.titleColor);
    stopMission();
    dismount(true);
    leaveCart({forced:true});
    destination=null;
    story.reload();
    if(startOnEntry) {
      restorePosition();
      developing.reload();
      if(trackingLegacy()) story.restore();
      developing.restore({travel:!onlineIntent});
    } else {
      developing.reload();
      go(PLACE.gate);
    }
    progress.resumeWrites();
    requestRender();
  }
  const persist=()=>{
    wallet.syncCheckIn(progress.guestWallet());
    progress.setPhotos(state.photos);
    return progress.set('play',{collected:[...state.collected],visited:[...state.visited],
      resources:state.resources,best:state.best,challengeRecords:state.challengeRecords,
      routeDraft:state.routeDraft,life:state.life,fieldwork:state.fieldwork,
      publicVisited:progress.get('play')?.publicVisited===true,
      storyTrack:progress.get('play')?.storyTrack??null,
      developing:progress.get('play')?.developing??null});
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
  const wallet=createCampusWallet(state.life,persist);
  function reward(label,coins,key) {
    const granted=wallet.reward(label,coins,key);
    if(granted) audio.cue('reward');
    return granted;
  }
  const life=createLife(state.life,persist,(action,day)=>{
    const item={pet:['照料麦芽',3],fish:['水边垂钓',5],bike:['校园骑行',2]}[action];
    if(item) reward(...item,'daily:'+day+':'+action);
  });
  const world=createWorld(twin);
  const developingSet=createDevelopingSet(twin);
  const boats=createLakeBoats(twin,message=>say(message),audio);
  const actors=createActors(twin,world,{
    petData:life.data,
    onBike(ray,player) {
      if (paused()||inMission()||state.bike||state.utility||boats.active) return false;
      const bike=world.pickRoadside(ray,player);
      return bike ? scanAndMount(bike) : false;
    },
    onPeer(ray) {return social.interactWithPeer(ray);},
    onAnimal(ray) {
      if(paused()||walk.riding||walk.swimming) return false;
      const animal=animals.pick(ray,walk.pose());
      if(!animal) return false;
      menus.animal(animal);
      return true;
    },
    onNpc(npc) {
      if(paused()||state.bike||state.utility) return;
      if(npc.developingRole) {
        const goal=developing.goal();
        if(goal?.step.who===npc.developingRole) developing.actionAt(walk.pose(),actors.storySpot(goal))?.run();
      } else {codex.track({interactions:1});menus.npc(npc);}
    },
    onPet() {if(!paused()&&!inMission()&&!state.bike&&!state.utility){codex.track({interactions:1});menus.pet();}},
  });

  // JLU Campus 风格黑天鹅：在精工湖里游水、定时上岸、靠近并面向时回应招呼
  const swans = createJluSwans({
    scene, model: walk.model, walk, requestRender, camera: twin.camera,
    audioUrl: new URL('../../assets/jlu/swan.mp3', import.meta.url).href,
  });
  twin.jluSwans = swans;
  // JLU 校园人流：步行上学 / 骑车 / 看手机 / 长椅读书 / 食堂人流 / 操场跑步
  const jluCrowd = createJluCrowd({
    scene, model: walk.model, walk, requestRender, seats: twin.seats, content: twin.content, time,
    mode: twin.performance?.mode,
  });
  twin.jluCrowd = jluCrowd;
  const minimap=createMinimap(()=>menus.open('explore'),byId('echo-mobile-left'));
  minimap.element.insertAdjacentHTML('beforeend',`
    <div class="echo-wallet-hud">
      <button type="button" id="echo-wallet" title="钱包" aria-label="钱包">${uiIcon('coin','echo-hud-ico')}<span>钱包</span></button>
      <button type="button" id="echo-bag-shortcut" title="背包" aria-label="背包">${uiIcon('bag','echo-hud-ico')}<span>背包</span></button>
    </div>`);
  const worldHost=byId('echo-mobile-social')||minimap.element;
  async function loginAccount() {
    if(progress.offline) return false;
    audio.unlock();
    const previousPause=walk.inputPaused;
    walk.inputPaused=true;
    onlineIntent=true;
    try {return await auth.ensure({panel:'mine',resumePublic:isPublicWorld()})&&await adoptAccount(auth.getUser());}
    finally {
      onlineIntent=false;
      walk.inputPaused=previousPause;
    }
  }
  function announceBike(key,position) {
    audio.bikeAlert(key,()=>{
      const p=position(), listener=walk.pose();
      const dx=p.x-listener.x, dz=p.z-listener.z;
      const distance=Math.hypot(dx,dz), angle=THREE.MathUtils.degToRad(listener.bearing);
      return {distance,side:(dx*Math.cos(angle)+dz*Math.sin(angle))/Math.max(2,distance)};
    });
  }
  const live=createLive({announceBike,scene,walk,world,requestRender,worldHost,playInstance,offline:progress.offline,onReplaced:enterOffline,
    onAppearance:model=>actors.setAppearance(model),
    // 公共世界握手被拒（多数是没登录）：直接给出登录入口，登录完成后自动重连
    onNeedLogin:async()=>{
      if(auth.isLogged()) { say('公共世界暂时连不上，稍后再试，或先切回个人世界。'); return; }
      const ok=await auth.ensure({online:true});
      if(ok) live.connect();
    },
    beforeOnline:()=>!progress.offline&&preparePublicEntry(),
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
        walk.inputPaused=false;
      }
    }});
  wantsPublic=()=>live.state.on;
  isPublicWorld=()=>live.online;
  const worldControls=worldHost.querySelector('.echo-world-controls');
  const storyPoints=createStoryPoints(twin,worldControls,minimap.setStoryPoints,{offline:progress.offline});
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
    if(message.t==='world-status') {
      if(!live.state.on) announcedPublic=false;
      if(readyForStory) {
        const url=new URL(location.href);
        if(live.state.on) url.searchParams.delete('world');
        else url.searchParams.set('world','personal');
        if(url.href!==location.href) history.replaceState(history.state,'',url);
        if(startOnEntry) developing.restore({travel:false});
      }
    }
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
  const showAchievementToast=item=>{
    if(!document.getElementById('echo-ach-style')) {
      const st=document.createElement('style');
      st.id='echo-ach-style';
      st.textContent=`
        .echo-ach-toast{position:fixed;top:calc(var(--safe-top, 0px) + 8px);left:50%;transform:translateX(-50%);z-index:60;
          display:flex;align-items:center;gap:10px;padding:8px 14px;border-radius:12px;cursor:pointer;
          background:linear-gradient(135deg,rgba(32,26,22,.94),rgba(54,36,24,.94));color:#fbf4e6;
          border:1px solid rgba(235,193,96,.55);box-shadow:0 10px 28px rgba(0,0,0,.32);
          backdrop-filter:blur(10px);animation:echoAchIn .38s cubic-bezier(.22,1,.36,1);}
        @keyframes echoAchIn{from{opacity:0;transform:translate(-50%,-14px) scale(.96)}to{opacity:1;transform:translate(-50%,0) scale(1)}}
        .echo-ach-badge{display:inline-flex;color:#f5d276;line-height:1;}
        .echo-ach-body{display:flex;flex-direction:column;gap:2px;}
        .echo-ach-body strong{font-size:13px;color:#f5d276;letter-spacing:.02em;}
        .echo-ach-body small{font-size:11.5px;color:#e4d9c8;}
      `;
      document.head.appendChild(st);
    }
    const toast=document.createElement('div');
    toast.className='echo-ach-toast';
    toast.innerHTML=`<span class="echo-ach-badge">${uiIcon('trophy','ui-ico md')}</span><div class="echo-ach-body"><strong>解锁称号 · 「${item.name}」</strong><small>${item.desc} · 点此进图鉴佩戴</small></div>`;
    toast.onclick=()=>{toast.remove();menus.open('codex');};
    document.body.appendChild(toast);
    audio.cue?.();
    setTimeout(()=>{toast.style.transition='opacity .35s ease';toast.style.opacity='0';setTimeout(()=>toast.remove(),380);},4200);
  };
  const codex=createCodex({places:()=>atlasPlaces,notify:text=>say(text),onUnlock:showAchievementToast});
  const animals=createCampusAnimals(twin,minimap,{
    life:state.life,vitals:wallet,persist,reward,
    dormAt:()=>atlasPlaces.find(item=>item.category==='学生宿舍'&&item.name===auth.getUser()?.dorm),
  });
  const equippedTitle=()=>codex.equippedTitleName(animals.title()?.name);
  // 头顶名牌 = 昵称 + 称号（称号可单独上色）；同时把称号报给服务器，别人看你头顶也对得上
  const syncEquippedTitle=()=>{
    const title=equippedTitle();
    actors.setCatTitle(title, codex.titleColor);
    live.setTitle(title);
  };
  syncEquippedTitle();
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
    // 找不到安全落点也允许跳：直接落在标点上，到达时会在附近找最近的可站立位置
    return mapLanding(place)||{...place,x,z,approach:undefined,direct:true};
  }
  world.updateBoards(state.boards);
  const dialog=byId('echo-dialog');
  const interactionButton=byId('echo-interact');
  const interactionPrompts=[
    {element:byId('echo-interaction-prompt'),buttons:[interactionButton],side:false},
    {element:byId('echo-side-prompt'),buttons:[],side:true},
  ];
  let actions=[],interactionChoices=[],lastTick=0,noticeTimer=0,lastRefresh=0,unmounted=null;
  const offlinePhotos=new Map();
  function writeGamePhoto(id,blob) {
    if(!progress.offline) return writePhoto(id,blob);
    offlinePhotos.set(id,blob);
  }
  function removeGamePhoto(id) {
    if(!progress.offline) return removePhoto(id).catch(()=>{});
    offlinePhotos.delete(id);
  }
  async function readGamePhoto(id) {
    return offlinePhotos.get(id) || readPhoto(id);
  }
  async function capturePhoto(camera,preview,landscape,subject,options) {
    const step=developing.photoStep(walk.pose());
    if(step) {
      const points=developingPhotoSubjects(step);
      const outside=points.some(point=>{
        const framing=point.clone().project(camera);
        return Math.abs(framing.x)>.85||Math.abs(framing.y)>.85||framing.z<-1||framing.z>1;
      });
      if(outside) {
        return step.with?'把两个人都留在框里再按快门。也可以回到任务，选备用机位。':'把目标移到取景框中间，再按一次快门。退出相机可用任务的备用机位。';
      }
      const id=await saveDevelopingPhoto(camera,preview);
      if(developing.photoStep(walk.pose())!==step) {
        removeGamePhoto(id);
        return '当前取景任务已切换。';
      }
      return {
        review:()=>{if(!developing.completePhoto(step,id)) removeGamePhoto(id);},
        discard:()=>removeGamePhoto(id),
      };
    }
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
      framedPlace=hit&&pick.byId.get(hit.object.userData.pickId);
    }
    const nearest=atlasPlaces.reduce((a,b)=>dist(position,a)<dist(position,b)?a:b);
    const place=subject||framedPlace?.name||nearest.name;
    const placeId=framedPlace?.id||nearest.id;
    const timeLabel=twin.time.label, season=twin.season.label, weatherLabel=twin.weather.label;
    const calendar=twin.clock?.sample?.()??{};
    const pose=walk.pose();
    const filename='校园回声 · '+place+' · '+new Date().toISOString().replace(/[:.]/g,'-')+'.jpg';
    const id=crypto.randomUUID?.()??Date.now().toString(36);
    const result=await renderPhoto(twin.renderer,twin.scene,camera,preview,landscape,place,options);
    if(!result) return undefined;
    // 4K 原图只在本机内存里存在一下：先压成 1080P、100 KB 以内再落地。
    const blob=await compressPhoto(await result.original);
    const thumb=await compressToDataUrl(result.preview,{longEdge:1280,shortEdge:720,maxBytes:60*1024}).catch(()=>result.preview);
    if (!twin.touchMode) downloadPhoto(blob,filename);
    const mobileReview=message=>({review:()=>menus.photoPreview(blob,filename,{message})});
    try {
      await writeGamePhoto(id,blob);
    } catch {
      return twin.touchMode?mobileReview('本机相册暂时无法写入，请在此页分享或保存。'):'1080P 照片已下载，相册暂时无法写入。';
    }
    const original=state.photos;
    state.photos=[{id,filename,name:place+' · '+season,place,
      meta:`${season}季 · ${weatherLabel} · ${timeLabel}`,data:thumb,
      pose:{x:pose.x,z:pose.z,bearing:pose.bearing},
      day:calendar.day,seasonKey:calendar.season,weatherKey:calendar.weather,hours:calendar.hours},...original].slice(0,8);
    if (!persist()) {
      state.photos=original;
      removeGamePhoto(id);
      return twin.touchMode?mobileReview('本机相册空间不足，请在此页分享或保存。'):'1080P 照片已下载，校园相册空间不足。';
    }
    for (const shot of original.slice(7)) if (shot.id) removeGamePhoto(shot.id);
    try {
      folio?.recordPhoto({
        id, place, placeId, pose, thumb, filename,
        meta:`${season}季 · ${weatherLabel} · ${timeLabel}`,
        season:calendar.season ?? folioEnv().season,
        weather:calendar.weather ?? folioEnv().weather,
        hours:Number.isFinite(calendar.hours)?calendar.hours:folioEnv().hours,
        day:calendar.day,
      });
    } catch(error) { console.warn('[手册] 记录照片失败',error); }
    // 图鉴只认「自己举相机拍到的楼」，剧情任务的取景不算收集。
    if(!subject&&placeId) codex.recordShot({id:placeId,name:place},
      {season:calendar.season,weather:calendar.weather,hours:calendar.hours,day:calendar.day},blob);
    return twin.touchMode?mobileReview(progress.offline?'照片暂存在本页，可分享或保存到设备。':'已保存到校园相册。'):null;
  }
  const filming=createFreeCamera(twin,byId('echo-camera-hud'),capturePhoto,actors);
  const movementPaused=()=>entryProfilePending||walk.inputPaused||filming.active||filming.photoActive||document.hidden||twin.orientationBlocked()||Boolean(folio?.isOpen?.())||Boolean(rideUI?.scanning?.());
  const paused=()=>dialog.open||movementPaused();
  function toggleFilm() {
    if(filming.active) {filming.close();return;}
    if(worldFlight||walk.actorFishing||social.state.sheet||filming.photoActive||entryProfilePending||twin.orientationBlocked()) return;
    if(dialog.open) dialog.close();
    if(paused()) return;
    touch?.reset();
    filming.open(actors.viewCamera());
  }
  // N 键：从走路状态直接放无人机（自由视角里由 free-camera 自己处理 N）
  function toggleDrone() {
    if(filming.active||filming.photoActive) return;
    if(worldFlight||walk.actorFishing||social.state.sheet||entryProfilePending||twin.orientationBlocked()) return;
    if(dialog.open) dialog.close();
    if(paused()) return;
    touch?.reset();
    filming.toggleDrone();
  }
  const touch=twin.touchMode?bindTouchControls(walk,filming,()=>say(actors.cycleView()),actors.inspectTap):null;
  const clickTone=event=>{
    const button=event.target.closest?.('button, a, [role="button"], summary');
    if(button&&!button.disabled&&button.getAttribute('aria-disabled')!=='true'&&!button.closest('.echo-prompt')&&button.id!=='echo-bell') audio.cue();
    else if(event.target===walk.canvas) audio.unlock();
  };
  document.addEventListener('click',clickTone,true);
  let lastHud=0, storyTime=0;
  const say=(note,duration=3300)=>{
    const el=byId('echo-toast');el.textContent=note;el.hidden=false;
    clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{el.hidden=true;},duration);
  };
  const reportError=error=>say(error?.message||'操作暂未完成');
  // JLU 风格漫游手册：照片寻迹 / 地标集章 / 相册与记忆地图
  const folioEnv=()=>{
    const sample=twin.clock?.sample?.()??{};
    const season=twin.season?.key??sample.season??'';
    return {
      season,
      seasonLabel:twin.season?.label??season,
      weather:twin.weather?.key??sample.weather??weather.key,
      hours:Number.isFinite(sample.hours)?sample.hours:time.hours,
    };
  };
  folio=createJluFolio({
    getPose:()=>walk.pose(),
    getEnv:folioEnv,
    getExistingPhotos:()=>state.photos??[],
    onNotice:text=>say(text,3600),
    onTeleport(pose){
      if(!pose||!Number.isFinite(pose.x)||!Number.isFinite(pose.z)) return false;
      walk.keys.clear();
      try{ walk.landAt({x:pose.x,z:pose.z,bearing:pose.bearing??0,pitch:0}); }catch(error){ console.warn('[手册] 回到机位失败',error); return false; }
      requestRender(); return true;
    },
  });
  twin.jluFolio=folio;
  rideUI=createJluRideUI({onNotice:text=>say(text)});
  twin.jluRideUI=rideUI;
  let syncing=null, syncedAt=0;
  const merge=(list,incoming)=>{
    const map=new Map(list.filter(Boolean).map(item=>[item.id,item]));
    for(const item of incoming||[]) map.set(item.id,item);
    return [...map.values()].sort((a,b)=>b.date-a.date);
  };
  const sync=async()=>{
    if(progress.offline) return state;
    syncing ||= (async()=>{
      // 第一次全量，之后只问「这次之后有什么新的」，别再每 24 秒拉一遍全站
      const started=performance.now();
      const data=await request('bootstrap'+(syncedAt?`?since=${syncedAt}`:''));
      if(progress.offline) return state;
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
  const findClearBikeSpot=(origin,prefer=null)=>{
    const refFloor = walk.floor;
    const ok = pt => walk.groundNear(pt, refFloor);
    const hit0 = ok(origin);
    if (hit0) return { x: origin.x, z: origin.z, hit: hit0 };
    const dirs=[];
    if (prefer) {
      const dx=prefer.x-origin.x, dz=prefer.z-origin.z, len=Math.hypot(dx,dz);
      if (len>.05) dirs.push([dx/len, dz/len]);
    }
    for (let i=0;i<8;i++) {
      const a=i*Math.PI/4;
      dirs.push([Math.cos(a), Math.sin(a)]);
    }
    for (const r of [.75, 1.35, 2.0, 2.75, 3.5]) {
      for (const [ux,uz] of dirs) {
        const candidate={x:origin.x+ux*r, z:origin.z+uz*r};
        const hit = ok(candidate);
        if (hit) return { ...candidate, hit };
      }
    }
    if (prefer) {
      const hitP = ok(prefer);
      if (hitP) return { x: prefer.x, z: prefer.z, hit: hitP };
    }
    return null;
  };
  const mount=(place,parking=null)=>{
    if(!world.bicycleReady(place.id)) {say('自行车落水后正在刷新');return false;}
    if (place.scooter||place.id.startsWith('roadside:')||place.id.startsWith('placement-')) {
      const pose=walk.pose();
      const {bearing,pitch}=pose;
      const nearby = world.nearbyRoadside(pose).includes(place) || Math.hypot(pose.x-place.x, pose.z-place.z) < 4.5;
      const spot = nearby ? findClearBikeSpot(place, pose) : null;
      if (!spot) {
        say('请靠近车，在平坦处上车。');
        return false;
      }
      if (spot.x !== place.x || spot.z !== place.z) {
        place.x = spot.x; place.z = spot.z;
        world.parkRoadside?.(spot, bearing);
      }
      walk.rotation.set(THREE.MathUtils.degToRad(pitch||0), -THREE.MathUtils.degToRad(bearing||0), 0, 'YXZ');
      walk.camera.rotation.copy(walk.rotation);
      walk.standAt(spot.hit.wx, spot.hit.wz, spot.hit.ground);
      walk.onChange();
    } else if(parking) {
      const pose=walk.pose();
      const {bearing,pitch}=pose;
      const spot = findClearBikeSpot(parking, pose);
      if(!spot) return false;
      walk.rotation.set(THREE.MathUtils.degToRad(pitch||0), -THREE.MathUtils.degToRad(bearing||0), 0, 'YXZ');
      walk.camera.rotation.copy(walk.rotation);
      walk.standAt(spot.hit.wx, spot.hit.wz, spot.hit.ground);
      walk.onChange();
    }
    life.record('bike');
    if(unmounted) world.cancelBikeDrop(unmounted.phase);
    unmounted=null;walk.crouching=false;state.bike=place.id;walk.riding=true;walk.electricBike=Boolean(place.scooter);walk.bikeCrash=null;walk.bikeYaw=walk.rotation.y;walk.driveSpeed=walk.bikeSpeed=0;walk.bikeReversing=false;walk.bikeSteer=walk.bikeLean=0;walk.bikeBoosting=false;walk.bikeBlockedFor=0;walk.lift=walk.velocity=0;
    walk.bikeBrakeSpeed=0;
    if (place.yaw!==undefined) walk.bikeYaw=place.yaw;
    world.rider(true,place.id);
    announceBike('self',()=>walk.pose());
    document.body.classList.add('echo-riding');
    byId('echo-speed').hidden=true;
    byId('echo-bell').hidden=false;
    say(place.scooter
      ? (twin.touchMode?'摇杆向前加速，向后刹停后倒车。也可以按住刹车按钮。':'W / ↑ 行驶 · Shift 加速 · 空格刹车 · S / ↓ 倒车 · F 下车')
      : (twin.touchMode?'摇杆向前踩踏，向后刹停后倒车。也可以按住刹车按钮。':'W / ↑ 踏车 · 空格刹车 · S / ↓ 刹停后倒车 · F 下车 · B 车铃'));
    return true;
  };
  const scanAndMount=(place,parking=null,{onMounted=null}={})=>{
    if(!place) return false;
    if(rideUI?.scanning?.()) return false;
    const finish=()=>{
      const ok=mount(place,parking);
      if(ok) { rideUI?.board(); onMounted?.(); }
      return ok;
    };
    // 每次都走扫码动作：角色掏手机对准车身扫码约 1.25 秒，完成后自动上车
    rideUI?.scan({
      hint:place.scooter?'掏出手机，对准车身二维码扫码开锁…':'掏出手机，对准车锁二维码扫码开锁…',
      onDone:finish,
    });
    return true;
  };
  const dismount=(returnBike=false,silent=false,crashSide=0)=>{
    if(state.bike) rideUI?.alight();
    if(!state.bike) {
      if(returnBike&&unmounted) {
        world.cancelBikeDrop(unmounted.phase);
        unmounted=null;
        world.rider(false);
      }
      return;
    }
    let stepOff=null, speaker=walk.pose();
    if(!returnBike) {
      const p=walk.pose();
      const bearing=walk.bicycleBearing;
      const direction=THREE.MathUtils.degToRad(bearing);
      const safePark = (crashSide || !walk.groundNear(p))
        ? (findClearBikeSpot(p, {x:p.x-Math.sin(direction)*1.6, z:p.z+Math.cos(direction)*1.6}) || p)
        : p;
      const parking={phase:state.bike,x:safePark.x,z:safePark.z,bearing};
      speaker=parking;
      const roadside=walk.electricBike||state.bike.startsWith('roadside:')||state.bike.startsWith('placement-');
      const speed=coastSpeed();
      if(speed||crashSide||!walk.grounded) world.dropBike(parking,crashSide?0:speed,crashSide);
      else if(roadside) world.parkRoadside(safePark,bearing);
      unmounted=roadside?null:parking;
      for (const sign of crashSide?[-crashSide,crashSide]:[1,-1]) {
        const point={x:p.x+sign*.95*Math.cos(direction),z:p.z+sign*.95*Math.sin(direction)};
        const s=walk.scale,m=walk.model.position;
        const wx=m.x+point.x*s,wz=m.z+point.z*s,top=walk.floor+.5*s;
        const support=walk.physics.support(wx,wz,top,1.1*s);
        if (walk.grounded&&support!==undefined&&!walk.waterAt(wx,wz,support)&&walk.physics.clearAt(wx,support,wz)) {
          stepOff={wx,wz,support};
          break;
        }
      }
    } else unmounted=null;
    announceBike('self',()=>speaker);
    state.bike=null;walk.riding=false;walk.electricBike=false;walk.bikeCrash=null;walk.bikeReversing=false;walk.driveSpeed=walk.bikeSpeed=0;
    brakeSoundActive=false;
    walk.keys.clear();
    if (stepOff) walk.standAt(stepOff.wx,stepOff.wz,stepOff.support);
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
    if(!jump||place.groundOnly||!walk.landFromJump(pose)) {
      // 标点上没有地面（水面、屋顶、楼里）时不再拒绝跳转，就近找个能站的点
      const m=walk.model.position,s=walk.scale;
      if(!walk.placeOnGround(m.x+x*s,m.z+z*s,false)) walk.landAt(pose);
    }
    dialog.close();requestRender();
  };

  function startJump(place,name) {
    if(worldFlight||filming.active||filming.photoActive||walk.actorFishing||services.passenger||inMission()) return '请结束当前活动后再跳转。';
    const remaining=jumpCooldown();
    if(remaining) return '快速跳转冷却中 · '+remaining+' 秒';
    const now=performance.now();
    nextJumpAt=now+10000;
    worldFlight={deadline:now+180,arrival:place,jump:true,name,style:jumpStyle()};
    audio.setTransferActive(true);
    walk.keys.clear();
    touch?.reset();
    walk.inputPaused=true;
    dialog.close();
    document.body.classList.add('echo-transferring');
    transferNotice.hidden=false;
    transferNotice.dataset.flight='loading';
    transferNotice.textContent='正在准备跳转…';
    requestRender();
    return null;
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
  const story=createStory({state,say,persist,progress,lakeBank,reward,touchMode:twin.touchMode,isDialogOpen:()=>dialog.open});

  function developingPhotoSubject(step) {
    const from=developing.goal();
    const npcPoint=step.who&&actors.storySpot(from);
    if(npcPoint) return walk.model.localToWorld(new THREE.Vector3(npcPoint.x,(npcPoint.floor-walk.model.position.y)/walk.scale+1.15,npcPoint.z));
    const item=twin.interaction.pick.byId.get(step.subject==='lake'?'zhixin_pavilion':'01_library');
    if(item?.root) {
      const bounds=new THREE.Box3().setFromObject(item.root);
      if(!bounds.isEmpty()) {
        const point=bounds.getCenter(new THREE.Vector3());
        point.y=bounds.min.y+Math.min(bounds.max.y-bounds.min.y,8*walk.scale)*.45;
        return point;
      }
    }
    const z=from.z+(step.subject==='lake'?-55:-28);
    const y=walk.surfaceAt(walk.model.position.x+from.x*walk.scale,walk.model.position.z+z*walk.scale) ?? walk.model.position.y;
    return new THREE.Vector3(walk.model.position.x+from.x*walk.scale,y+2*walk.scale,walk.model.position.z+z*walk.scale);
  }
  function developingPhotoSubjects(step) {
    const subject=developingPhotoSubject(step);
    const companion=step.with&&developingSet.subject(step.with);
    return companion?[subject,companion]:[subject];
  }
  function developingPhotoAim(step) {
    const points=developingPhotoSubjects(step);
    return points.length===1?points[0]:points[0].lerp(points[1],.5);
  }
  async function saveDevelopingPhoto(view,preview) {
    const image=await renderStoryPhoto(twin.renderer,scene,view,preview);
    const id='developing-'+(crypto.randomUUID?.()??Date.now());
    await writeGamePhoto(id,image);
    return id;
  }
  function developingChapter(goal,chapter,{initial=false}={}) {
    destination=null;
    if(initial) {
      const landing=mapLanding(goal);
      if(landing) go(landing);
    }
    const stack=byId('echo-notice-stack');
    stack.querySelector('.echo-chapter-card[data-developing]')?.remove();
    const card=document.createElement('div');
    card.className='echo-chapter-card';
    card.dataset.developing='';
    for(const [tag,cls,text] of [['p','no','显影 · '+chapter.sky.date],['h2','',chapter.title],['p','sub',goal.name||PLACE[goal.place].name]]) {
      const element=document.createElement(tag);
      element.className=cls;element.textContent=text;card.append(element);
    }
    stack.append(card);
    requestAnimationFrame(()=>card.classList.add('in'));
    setTimeout(()=>card.remove(),2700);
    missionDisplay();
  }
  const developing=createDeveloping({
    load:()=>progress.get('play')?.developing,
    save:data=>progress.set('play',{...progress.get('play'),developing:data}),
    available:()=>!entryProfilePending&&!onlineIntent,
    canInteract:()=>!twin.storyEnvironmentTransitioning,
    canStart:()=>!worldFlight&&!inMission()&&!services.passenger&&!walk.actorFishing&&!filming.active&&!filming.photoActive,
    show:()=>menus,
    sceneChanged:developingChapter,
    travelNeeded() {
      destination=null;
      savePosition();
      missionDisplay();
    },
    environment:(sky,{transition=false}={})=>twin.setStoryEnvironment(sky,{transition}),
    readSky:()=>({hours:time.hours,weather:weather.key}),
    say,
    openCamera(step) {
      filming.togglePhone({target:developingPhotoAim(step),portraitWithPlayer:step.portraitWithPlayer??Boolean(step.who&&!step.with),hint:step.text});
    },
    async automaticPhoto(step) {
      const preview=actors.viewCamera();
      const view=preview.clone();
      const point=developingPhotoAim(step);
      if(!step.who||step.with||step.portraitWithPlayer===false) view.position.copy(walk.camera.position);
      view.lookAt(point);
      view.clearViewOffset();
      view.aspect=16/9;
      view.updateProjectionMatrix();
      const id=await saveDevelopingPhoto(view,preview);
      if(developing.photoStep(walk.pose())!==step) {
        removeGamePhoto(id);
        return null;
      }
      return id;
    },
    listen:()=>audio.cue('developing-listen'),
    retry() {
      say('画面过曝。卷回这一格，可以重新决定怎么开口。');
      document.body.classList.add('echo-developing-exposed');
      setTimeout(()=>document.body.classList.remove('echo-developing-exposed'),430);
    },
    showEnding:ending=>menus.storyEnding(ending),
  });
  const trackingLegacy=()=>progress.get('play')?.storyTrack==='legacy';
  const legacyGoal=()=>trackingLegacy()?story.goal():null;
  const trackedGoal=()=>developing.goal()||legacyGoal();
  function setStoryTrack(storyTrack) {
    progress.set('play',{...progress.get('play'),storyTrack});
  }
  const openDeveloping=()=>{
    if(!developing.resume()) {say('先结束当前活动，再翻开这卷胶片。');return;}
    setStoryTrack('developing');
    dialog.close();
    missionDisplay();
  };
  const restartDeveloping=()=>{
    if(!developing.start()) {say('先结束当前活动，再从序章重走。');return;}
    setStoryTrack('developing');
    dialog.close();
    missionDisplay();
  };

  function trackLegacy() {
    setStoryTrack('legacy');
    developing.pause();
    missionDisplay();
  }
  const beginStory=()=>{
    if(inMission()||worldFlight||services.passenger) return;
    trackLegacy();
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
  const taskExit=byId('echo-task-exit');
  taskExit?.addEventListener('click',()=>{
    developing.pause();
    setStoryTrack('free');
    destination=null;
    stopMission('已退出任务，可以自由探索');
  });
  const jumpLink=byId('echo-task-jump');
  jumpLink.addEventListener('click',quickJump);
  const jumpLabel=jumpLink.querySelector('span');
  function jumpStatus(point,label) {
    const distance=dist(walk.pose(),point);
    const seconds=jumpCooldown();
    const nearby=distance<=JUMP_MIN_DISTANCE;
    const text=nearby ? label : [label,Math.round(distance)+' 米',seconds?'冷却 '+seconds+' 秒':null].filter(Boolean).join(' · ');
    const reason=nearby ? '距离目标不足 10 米，走两步就到了' : (seconds ? `临时跳转冷却中，还需 ${seconds} 秒` : '');
    return {text,blocked:nearby||seconds>0,nearby,reason};
  }
  function paintJumpButton(point) {
    if(!point) return;
    const seconds=jumpCooldown();
    const distance=Math.round(dist(walk.pose(),point));
    const label=point.arrival?'跳转到下一章地点':'快速跳转';
    const text=label+' · '+distance+' 米'+(seconds?' · 冷却 '+seconds+' 秒':'');
    if(jumpLabel.textContent!==text) jumpLabel.textContent=text;
  }
  byId('echo-mobile-task')?.addEventListener('click',()=>openTasks());
  const missionDisplay=()=>{
    const q=state.quest, route=state.route, hud=story.hud();
    const sceneGoal=STORY_ENABLED?developing.goal():null;
    const tracked=STORY_ENABLED?(sceneGoal||legacyGoal()):null;
    const inProgress=q||route;
    byId('echo-current-mode').textContent=q?'骑行挑战':route?'寻宝路线':tracked?.side?'支线追踪':'地点导航';
    const speaker=tracked?.step?.who||tracked?.step?.npc;
    actors.setStoryActor(!inProgress&&speaker?tracked:null,speaker,speaker?(sceneGoal?DEVELOPING_CAST[speaker]?.name:SPEAKERS[speaker]):null);
    developingSet.show(inProgress?null:sceneGoal);
    const panel=byId('echo-mission');
    if(!STORY_ENABLED&&!inProgress&&!destination) {
      panel.hidden=true;
      world.target(null);
      return;
    }
    panel.hidden=Boolean((hud.finished||progress.get('play')?.storyTrack==='free')&&!tracked&&!inProgress&&!destination);
    taskButton.hidden=Boolean(inProgress);
    if(taskExit) taskExit.hidden=!(inProgress||tracked);
    const jumpTarget=destination?.mapPoint||destination||target();
    jumpLink.hidden=Boolean(inProgress)||!jumpTarget||Boolean(jumpTarget.arrival&&dist(walk.pose(),jumpTarget)<=jumpTarget.r);
    if(!jumpLink.hidden) paintJumpButton(jumpTarget);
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
    if(!inProgress&&sceneGoal) {
      const chapter=developing.page();
      byId('echo-current-mode').textContent='主线 · 显影'+(chapter.route?' · '+chapter.route.name:' · 序章');
      byId('echo-mission-title').textContent=chapter.title;
      byId('echo-objective').textContent=sceneGoal.objective;
      byId('echo-track').textContent=sceneGoal.arrival?'前往下一章':(chapter.step+1)+' / '+chapter.count;
      byId('echo-resources').textContent='';
      taskButton.querySelector('span').textContent='查看显影任务';
      panel.hidden=false;
      world.target(!sceneGoal.escortFrom&&actors.storySpot(sceneGoal)?null:sceneGoal);
      return;
    }
    if(!inProgress) {
      if(!trackingLegacy()&&!tracked) {
        panel.hidden=!developing.page().ending;
        byId('echo-current-mode').textContent='主线 · 显影';
        byId('echo-mission-title').textContent='这卷胶片已经拍完';
        byId('echo-objective').textContent='查看剧情档案或从序章重走';
        byId('echo-track').textContent='';
        byId('echo-resources').textContent='';
        taskButton.querySelector('span').textContent='查看任务';
        world.target(null);
        return;
      }
      byId('echo-current-mode').textContent='支线 · 旧磁带';
      byId('echo-mission-title').textContent=hud.tracking==='side'&&tracked
        ? '支线 · '+hud.side.data.title
        : hud.started?hud.chapterNo+' · '+(hud.questTitle||hud.chapterTitle):'报到日';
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
    campusActivities?.cancelEvent?.();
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
    return trackingLegacy()&&!inMission()&&goal?.side&&goal.step.t==='condition'&&goal.place==='hill'&&!here.flying&&dist(here,goal)<=goal.r;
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
    if(!STORY_ENABLED) return null;
    const storyGoal=trackedGoal();
    if(storyGoal) return {...storyGoal,...!storyGoal.escortFrom&&actors.storySpot(storyGoal),objective:storyGoal.objective||story.hud().objective};
    return null;
  }
  function quickJump() {
    jumpToGoal(destination||target(),destination);
  }

  function jumpToGoal(goal,mapDestination) {
    if(inMission()||services.passenger) {
      say('请结束当前挑战或到站下车后再快速跳转。');
      return;
    }
    if(!goal) return;
    const actor=mapDestination||goal.arrival||goal.escortFrom?null:actors.storySpot(trackedGoal());
    const subject=mapDestination?.mapPoint||goal;
    if(goal.arrival&&dist(walk.pose(),goal)<=goal.r) {say('已到达，选择「开始下一章」。');return;}
    const availability=jumpStatus(subject,'快速跳转');
    if(!goal.arrival&&availability.blocked) {say(availability.text);return;}
    const landing=(goal.arrival?chapterLanding(goal):actor?nearSpeaker(actor):mapDestination?.mapPoint&&walk.canLandAt(goal)?goal:jumpLanding(goal))
      ||jumpLanding(goal)
      ||(Number.isFinite(goal.x)&&Number.isFinite(goal.z)?{...goal,direct:true}:null);
    if(!landing) {say('这个目标没有可用坐标，换个地方试试。');return;}
    const bearing=dist(landing,subject)>.1
      ? Math.atan2(subject.x-landing.x,landing.z-subject.z)*180/Math.PI
      : goal.bearing??walk.pose().bearing;
    const name=actor?(DEVELOPING_CAST[goal.step.who]?.name||SPEAKERS[goal.step.who||goal.step.npc]):goal.name||PLACE[goal.place]?.name;
    const error=startJump({...landing,bearing,pitch:0,groundOnly:Boolean(actor||goal.arrival)},name);
    if(error) say(error);
  }

  function chapterLanding(goal) {
    if(walk.canLandAt(goal)) return goal;
    for(const radius of [1,2,3]) for(let i=0;i<8;i++) {
      const angle=i*Math.PI/4;
      const point={x:goal.x+Math.cos(angle)*radius,z:goal.z+Math.sin(angle)*radius};
      if(walk.canLandAt(point)) return point;
    }
    return null;
  }

  function nearSpeaker(actor) {
    const {scale,model}=walk;
    const current=walk.pose();
    const angle=Math.atan2(current.z-actor.z,current.x-actor.x);
    const floorAt=(x,z)=>walk.walkableGround(model.position.x+x*scale,model.position.z+z*scale);
    const floor=floorAt(actor.x,actor.z);
    if(floor===undefined) return null;
    for(const radius of [3.0, 2.4, 1.8]) {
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
      if(trackingLegacy()) story.notify('mission',q.kind);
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
  const nearestShopStall=()=>{
    const p=walk.pose();
    const stalls=[PLAYGROUND_SPOTS.gateSnack,PLAYGROUND_SPOTS.snackCart];
    return dist(p,stalls[0])<=dist(p,stalls[1])?stalls[0]:stalls[1];
  };
  const isNearShopStall=()=>dist(walk.pose(),nearestShopStall())<=14;
  const navigateToShopStall=()=>{
    const st=nearestShopStall();
    destination={x:st.x,z:st.z+2.8,name:st.name};
    say(`已开启导航：前往「${st.name}」摊位`);
  };
  const jumpToShopStall=()=>{
    const st=nearestShopStall();
    go({id:st.id,name:st.name,x:st.x,z:st.z+2.8,bearing:Math.PI},{jump:true});
    say(`已抵达「${st.name}」摊位前，现在可以选购商品啦！`);
  };
  let campusBag=null;
  const campusActivities=createCampusActivities({
    twin,say,go,navigateTo:pt=>{destination=pt;},wallet,audio,codex,
    stopMission:()=>{if(state.quest||state.route) stopMission();},
    hasRunningShoes:()=>campusBag?.hasEquipped?.('running-shoes'),
    openFoodShop:()=>{campusBag.openShop('food');menus.open('bag');},
    openNoticeBoard:()=>menus.open('plaza-notice'),
    openFleaMarket:()=>menus.open('plaza-flea'),
    getBag:()=>campusBag,
    jumpToShopStall,
    setThiefMarker:pt=>minimap.setThiefMarker?.(pt),
    playerName:()=>loadProfile()?.name||'河工大同学',
  });
  let bagCountNode;
  campusBag=createCampusBag({
    wallet,life,activities:campusActivities,say,persist,
    isNearShopStall,navigateToShopStall,jumpToShopStall,
    onChange:()=>{if(bagCountNode) bagCountNode.textContent=String(campusBag.count());},
  });
  social.attachBag?.(campusBag);
  const isNearFleaMarket=()=>dist(walk.pose(),FLEA_MARKET_SPOT)<=FLEA_MARKET_SPOT.tradeRadius;
  const navigateToFleaMarket=()=>{
    destination={x:FLEA_MARKET_SPOT.x,z:FLEA_MARKET_SPOT.z+3.6,name:FLEA_MARKET_SPOT.name};
    say('已开启导航：前往图书馆南侧跳蚤集市摊位');
  };
  const jumpToFleaMarket=()=>{
    go({id:FLEA_MARKET_SPOT.id,name:FLEA_MARKET_SPOT.name,x:FLEA_MARKET_SPOT.x,z:FLEA_MARKET_SPOT.z+3.6,bearing:Math.PI},{jump:true});
    say('已抵达图书馆南侧跳蚤集市摊位，现在可以买卖与摆摊啦！');
  };
  const campusPlaza=createCampusPlaza({
    wallet,bag:campusBag,activities:campusActivities,codex,life,live,say,persist,
    playerName:()=>loadProfile()?.name||'河工大同学',
    playerTitle:()=>codex.equippedTitleName(animals.title()?.name)||'新生',
    isNearFleaMarket,navigateToFleaMarket,jumpToFleaMarket,
  });
  live.on(msg=>{
    if(msg.t==='chat'&&typeof msg.text==='string'&&(msg.text.startsWith('【全服喊话】')||msg.text.startsWith('📣【全服喊话】'))) {
      campusPlaza.showMegaphoneBanner(msg.name||'河工大同学','',msg.text.replace(/^📣?【全服喊话】/,''));
    }
  });
  let activityPropsVisible=true;
  let vehiclesVisible=true;
  function setActivityPropsVisible(on) {
    activityPropsVisible=on!==false;
    campusActivities.setPropsVisible?.(activityPropsVisible);
    world.setBoardsVisible?.(activityPropsVisible);
    services.setMarkersVisible?.(activityPropsVisible);
  }
  function setVehiclesVisible(on) {
    vehiclesVisible=on!==false;
    if (!vehiclesVisible) {
      if (state.bike) dismount(true,true);
      if (state.utility) leaveCart({forced:true});
    }
    world.setVehiclesVisible?.(vehiclesVisible);
    services.setVehiclesVisible?.(vehiclesVisible);
  }
  try {
    if (localStorage.getItem('campus-echo-activity-props')==='0') setActivityPropsVisible(false);
    if (localStorage.getItem('campus-echo-vehicles')==='0') setVehiclesVisible(false);
  } catch { /* 无痕模式忽略 */ }
  const menus=createMenus({
    state,dialog,world,api:request,sync,resync,say,reportError,go,startMission,startRoute,stopMission,persist,twin,minimap,life,story,
    progress,wallet,isPublicWorld,loginAccount,activities:campusActivities,bag:campusBag,plaza:campusPlaza,
    isNearFleaMarket,navigateToFleaMarket,jumpToFleaMarket,
    setActivityPropsVisible,setVehiclesVisible,
    checkIn() {
      const claim=()=>{
        if (progress.offline || adopting) return 'unsaved';
        wallet.syncCheckIn(progress.guestWallet());
        const result=wallet.checkIn();
        if (result==='granted') {
          audio.cue('reward');
          void progress.flush();
        }
        return result;
      };
      return !progress.uid&&navigator.locks ? navigator.locks.request('campus-echo-check-in',claim) : claim();
    },
    async editGuestProfile() {
      entryProfilePending=true;
      walk.inputPaused=true;
      try { await live.editProfile(); }
      finally {
        entryProfilePending=false;
        walk.inputPaused=false;
        syncEquippedTitle();     // 改完昵称，头顶名牌跟着刷新
      }
    },
    animals,
    equippedTitle,
    equipTitle(id) {
      const name=codex.equipTitle(id);
      syncEquippedTitle();
      say(name?'已佩戴称号 · '+name:'已卸下当前称号');
    },
    // 设置页换称号颜色：立刻刷头顶，并存进图鉴存档
    setTitleColor(color) {
      codex.setTitleColor(color);
      syncEquippedTitle();
      return codex.titleColor;
    },
    get titleColor() { return codex.titleColor; },
    wearCatTitle(id) {
      if(animals.wearTitle(id)) {
        const cat=animals.title()?.name;
        if(cat) codex.equipTitle('cat:'+cat);
        syncEquippedTitle();
      }
    },
    saveProgress(){savePosition();return progress.flush();},
    confirmLogout:()=>!wantsPublic()||confirmWorldSwitch('personal',{signingOut:true}),
    focusSpeaker:actors.focusSpeaker,
    suspendInteraction() {
      touch?.reset();
      actions=[];
      paintActions();
    },
    audio,services,markHub,atlasPlaces,codex,
    jumpStatus,
    mapAction(place,jump) {
      if (inMission()||services.passenger) return '请结束当前挑战或到站下车后再使用。';
      const availability=jump&&jumpStatus(place,'临时跳转');
      if(availability?.blocked) {
        const msg=availability.reason||availability.text;
        say(msg);
        return msg;
      }
      // 任意位置都能去：没有安全落点就落在标点本身，到达时再在附近找可站立位置
      const target=jump?jumpLanding(place):(mapLanding(place)||{...place,approach:undefined});
      if(jump) return startJump(target,place.name);
      else {
        destination={...target,mapPoint:place};
        dialog.close();
        missionDisplay();
        say('已规划前往 '+place.name);
      }
    },
    film:toggleFilm,
    playerProfile:()=>({...live.profile, ...social.state.you, online:social.state.online}),
    legacyGoal:story.goal,
    legacyTracked:trackingLegacy,
    trackLegacy,
    developingPage:developing.page,
    developingEnvironment:developing.active,
    openDeveloping,restartDeveloping,
    jumpToDeveloping:()=>jumpToGoal(developing.goal()),
    beginStory,
    travelToTask() {
      const goal=story.goal();
      if(!goal||state.quest||state.route) return;
      trackLegacy();
      const place=PLACE[goal.place];
      if(place) {
        const availability=jumpStatus(goal,'快速跳转');
        if(availability.blocked) {dialog.close();say(availability.text);return;}
        const error=startJump(jumpLanding(goal),place.name);
        if(error) say(error);
      }
      else dialog.close();
    },
    canWaitForStars,waitForStars,
    savePosition,
    readOriginal:shot=>readGamePhoto(shot.id),
    async downloadOriginal(shot) {
      const blob=await readGamePhoto(shot.id);
      if (!blob) throw Error('本机相册找不到这张照片。');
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
  if(STORY_ENABLED) {
    story.attach(menus);
    if(trackingLegacy()) story.restore();
  }
  const flashlight=new THREE.SpotLight(0xffe7ba,0,36,.49,.78,1.25);
  flashlight.name='便携手电';
  const nightFill=new THREE.HemisphereLight(0xbed0f3,0x655646,0);
  // Update intensities without changing the scene's shader light counts.
  scene.add(camera,nightFill);
  // 黄昏补光属于氛围灯：只随电影档点亮，其余档位靠发光材质与路灯光晕
  registerExtraLight(nightFill);
  flashlight.position.set(0,-.12,-.10);
  flashlight.target.position.set(0,-.18,-5);
  camera.add(flashlight,flashlight.target);
  dialog.addEventListener('close',()=>{
    if(dialog.open||walk.actorFishing) return;
    const takingPhoto=document.body.classList.contains('echo-camera-photo');
    walk.actorFishing=false;
    walk.actorReading=false;
    actors.focusSpeaker(null);
    world.preview(null);world.fishingCast(false);
    if (!takingPhoto) walk.canvas.focus();
    requestRender();
  });
  dialog.addEventListener('cancel',event=>{
    event.preventDefault();
    dialog.close();
  });
  /** 坐到一个能坐的摆件上：对齐模型自身朝向，落在长椅座面中央、避开靠背与扶手，正对桌心 */
  function sitDown(seat) {
    if (walk.sitting) return;
    if (walk.flying) walk.setFlight(false);
    const pose = walk.pose();
    let dx = pose.x - seat.centerX, dz = pose.z - seat.centerZ;
    let len = Math.hypot(dx, dz);
    if (len < .15) { dx = 0; dz = 1; len = 1; }
    const yaw = -THREE.MathUtils.degToRad(Number.isFinite(seat.bearing) ? seat.bearing : 0);
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    // 把玩家相对位置旋回摆件未旋转时的局部坐标 (lx, lz)
    const lx = dx * cy - dz * sy;
    const lz = dx * sy + dz * cy;
    const hx = Math.max(.2, seat.halfX || .5), hz = Math.max(.2, seat.halfZ || .5);
    const minH = Math.min(hx, hz), maxH = Math.max(hx, hz);
    let localSeatX = 0, localSeatZ = 0, faceLocalX = 0, faceLocalZ = -1;
    if (minH >= .55 && maxH >= 1.0) {
      // 桌椅组合（中间桌子 + 两侧对坐长椅）：宽轴为两椅间距，窄轴为长椅长度
      if (hx >= hz) {
        const side = lx >= 0 ? 1 : -1;
        localSeatX = side * hx * .74;                             // 精准落在木凳座板中线（桌面 0~0.33、腿部空隙 0.33~0.62、座板 0.65~0.88、靠背 0.88~1.0）
        localSeatZ = THREE.MathUtils.clamp(lz, -hz * .45, hz * .45); // 避开两端木扶手
        faceLocalX = -side; faceLocalZ = 0;
      } else {
        const side = lz >= 0 ? 1 : -1;
        localSeatZ = side * hz * .74;
        localSeatX = THREE.MathUtils.clamp(lx, -hx * .45, hx * .45);
        faceLocalX = 0; faceLocalZ = -side;
      }
    } else {
      // 单条独立长椅：窄轴为进深，宽轴为椅长，落在座板中心偏前、朝外就座
      if (hx >= hz) {
        const side = lz >= 0 ? 1 : -1;
        localSeatZ = side * hz * .15;
        localSeatX = THREE.MathUtils.clamp(lx, -hx * .55, hx * .55);
        faceLocalX = 0; faceLocalZ = side;
      } else {
        const side = lx >= 0 ? 1 : -1;
        localSeatX = side * hx * .15;
        localSeatZ = THREE.MathUtils.clamp(lz, -hz * .55, hz * .55);
        faceLocalX = side; faceLocalZ = 0;
      }
    }
    // 旋回校园世界坐标（Three rotation.y = yaw: wx = lx*cos + lz*sin, wz = -lx*sin + lz*cos）
    const seatX = seat.centerX + localSeatX * cy + localSeatZ * sy;
    const seatZ = seat.centerZ - localSeatX * sy + localSeatZ * cy;
    const faceX = faceLocalX * cy + faceLocalZ * sy;
    const faceZ = -faceLocalX * sy + faceLocalZ * cy;
    // 实测座板顶面，再给坐姿髋骨与腿部网格留出厚度。
    const seatHeight = (seat.measureSeat?.(seatX,seatZ) ?? seat.height*.5) + .065;
    const seatY = seat.floorY + seatHeight;
    const bearing = Math.atan2(faceX, -faceZ) * 180 / Math.PI;
    walk.sitAt({ x: seatX, z: seatZ, floorY: seat.floorY, seatHeight, height: seatY + .58, bearing, pitch: -10 });
    rideUI?.sit();
    audio.cue('interact');
    requestRender();
    return true;
  }

  function standUp() {
    if (!walk.sitting) return false;
    walk.standUp();
    rideUI?.stand();
    requestRender();
    return true;
  }

  function activate(action) {
    if(paused()||!action) return;
    actions=[];
    paintActions();
    audio.cue('interact');
    actors.faceInteraction(action.target);
    action.run();
  }
  let mobileSwapId=null;
  let mobileSwapButton=null;
  const isRideMountAction=a=>{
    if(!a) return false;
    const id=String(a.id||'');
    const label=String(a.label||'');
    if(label.includes('下车')||label.includes('归还')) return false;
    return id.startsWith('bike')||id.startsWith('scooter')||id.startsWith('ebike')||label.includes('骑');
  };
  function dedupeRideActions(list) {
    let seenRide=false;
    return list.filter(a=>{
      if(!isRideMountAction(a)) return true;
      if(seenRide) return false;
      seenRide=true;
      return true;
    });
  }
  function paintActions(p=walk.pose()) {
    const ranked=paused()?[]:dedupeRideActions(rankNearbyInteractions(actions,p));
    interactionChoices=paused()?[]:assignInteractionKeys(ranked);
    if(twin.touchMode) {
      const mainPrompt=interactionPrompts[0];
      const sidePrompt=interactionPrompts[1];
      if(sidePrompt) sidePrompt.element.hidden=true;
      if(!ranked.length) {
        mobileSwapId=null;
        mainPrompt.element.hidden=true;
        return;
      }
      // 保持当前手动切换的项，如果不在附近了则自动回到权重最高的第一项
      let idx=mobileSwapId?ranked.findIndex(a=>a.id===mobileSwapId):0;
      if(idx<0) { idx=0; mobileSwapId=null; }
      // 把 ranked 同步映射到 interactionChoices 以便点击触发
      interactionChoices=ranked.map(action=>({key:'F',action,side:false}));
      // 左右最多直接显示 2 个按钮，3 个及以上时才显示切换按钮
      const visibleCount=Math.min(2,ranked.length);
      for(let slot=0;slot<visibleCount;slot++) {
        const choiceIdx=(idx+slot)%ranked.length;
        const act=ranked[choiceIdx];
        let button=mainPrompt.buttons[slot];
        if(!button) {
          button=interactionButton.cloneNode(true);
          button.removeAttribute('id');
          mainPrompt.buttons.push(button);
          mainPrompt.element.append(button);
        }
        button.dataset.choice=choiceIdx;
        const badge=button.querySelector('kbd'), label=button.querySelector('span');
        if(badge) badge.textContent='';
        if(label.textContent!==act.label) label.textContent=act.label;
        button.hidden=false;
      }
      for(let i=visibleCount;i<mainPrompt.buttons.length;i++) mainPrompt.buttons[i].hidden=true;
      if(!mobileSwapButton) {
        mobileSwapButton=document.createElement('button');
        mobileSwapButton.type='button';
        mobileSwapButton.className='echo-interact-swap';
        mobileSwapButton.setAttribute('aria-label','切换交互目标');
        mobileSwapButton.addEventListener('click',e=>{
          e.stopPropagation();
          if(interactionChoices.length<=2) return;
          const cur=mobileSwapId?interactionChoices.findIndex(c=>c.action.id===mobileSwapId):0;
          const next=(cur+1)%interactionChoices.length;
          mobileSwapId=interactionChoices[next].action.id;
          paintActions(walk.pose());
        });
      }
      mainPrompt.element.append(mobileSwapButton);
      mobileSwapButton.hidden=ranked.length<=2;
      if(!mobileSwapButton.hidden) mobileSwapButton.textContent=`⇄ ${idx+1}/${ranked.length}`;
      mainPrompt.element.hidden=false;
      return;
    }
    for(const {element,buttons,side} of interactionPrompts) {
      let count=0;
      for(const [index,choice] of interactionChoices.entries()) {
        if(Boolean(choice.side)!==side) continue;
        const {key,action}=choice;
        let button=buttons[count++];
        if(!button) {
          button=interactionButton.cloneNode(true);
          button.removeAttribute('id');
          buttons.push(button);
          element.append(button);
        }
        button.dataset.choice=index;
        const badge=button.querySelector('kbd'), label=button.querySelector('span');
        if(badge.textContent!==key) badge.textContent=key;
        if(label.textContent!==action.label) label.textContent=action.label;
        button.setAttribute('aria-keyshortcuts',key);
      }
      for(const [index,button] of buttons.entries()) button.hidden=index>=count;
      element.hidden=!count;
    }
  }
  const openTasks=()=>menus.open(state.route?'explore':state.quest?'survival':trackingLegacy()?'legacyStory':'story');
  taskButton.addEventListener('click',openTasks);
  for(const {element} of interactionPrompts) element.addEventListener('click',event=>{
    const button=event.target.closest('button[data-choice]');
    if(button) activate(interactionChoices[Number(button.dataset.choice)]?.action);
  });
  byId('echo-bell').addEventListener('click',ringBell);
  const walletButton=byId('echo-wallet');
  const balance=walletButton.querySelector('b');
  if(balance) balance.textContent=wallet.data.coins;
  walletButton.addEventListener('click',()=>menus.open('status'));
  const bagShortcut=byId('echo-bag-shortcut');
  bagCountNode=byId('echo-bag-count');
  if(bagCountNode) bagCountNode.textContent=String(campusBag.count());
  bagShortcut?.addEventListener('click',()=>menus.open('bag'));
  const canFish=()=>!paused()&&!inMission()&&!state.utility&&!walk.riding&&!walk.passenger&&!walk.flying&&!walk.swimming&&walk.grounded
    &&(Boolean(world.fishingTarget())||world.onFishingIce());
  byId('echo-share').addEventListener('click',()=>menus.open('share'));
  byId('echo-calendar').addEventListener('click',()=>{if(!paused()) menus.open('time');});
  byId('echo-profile')?.addEventListener('click',()=>menus.open('mine'));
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
  const menuLogin=byId('echo-menu-login');
  const refreshLoginButton=()=>{menuLogin.hidden=Boolean(auth.getUser())||progress.offline;};
  refreshLoginButton();
  byId('echo-mobile-menu').addEventListener('click',refreshLoginButton);
  const openMenuItem=id=>{
    if(id==='login') {
      closeMenu();
      void loginAccount().then(()=>{menuLogin.hidden=Boolean(auth.getUser());menus.open('mine');}).catch(reportError);
      return;
    }
    closeMenu();
    if(menuActions[id]) menuActions[id]();
    else menus.open(id);
  };
  // 没有快捷键的菜单项（时间环境/我的校园/设置…）不参与键位映射，否则会生成一堆 'Keynull'
  const menuKeys=new Map([...pages,...menuShortcuts].filter(([, , , key]) => key)
    .map(([id,,,key])=>[/^\d$/.test(key)?'Digit'+key:'Key'+key,id]));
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
    // 坐着的时候按方向键 / 空格 / E 就起身
    if (walk.sitting && ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyE'].includes(event.code)) {
      event.preventDefault();
      standUp();
      return;
    }
    const menuId=event.shiftKey?undefined:menuKeys.get(event.code);
    if(dialog.open) {
      if(menus.handleDialogueKey(event.code)) {
        event.preventDefault();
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
      KeyI:toggleFilm,KeyV:()=>say(actors.cycleView()),KeyN:toggleDrone,
      KeyB:ringBell,
      KeyT:()=>{if(!event.shiftKey&&!paused()) quickJump();},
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
  if(startOnEntry&&!restorePosition()&&trackingLegacy()&&story.state.started&&!story.hud().finished) {
    const savedPlace=PLACE[story.goal()?.place];
    if(savedPlace) go(savedPlace);
  }
  function openEntryPanel() {
    const shared=installed.get('board')||installed.get('trail');
    sync().then(async()=>{
      if(progress.offline||!shared||!/^[a-f0-9]{20}$/.test(shared)) return;
      const data=await request('item/'+shared);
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
    } else if(!shared&&startOnEntry&&installed.get('panel')!=='pause') {
      if(installed.get('story')==='developing') {
        if(developing.page().ending) menus.open('story');
        else openDeveloping();
      } else if(trackingLegacy()) {
        if(story.state.started) story.restore();
        else beginStory();
      }
      else if(developing.active()) developing.restore();
      else if(progress.get('play')?.storyTrack!=='free'&&!developing.page().ending) openDeveloping();
    }

    if(installed.get('panel')==='pause'&&!dialog.open) menus.open('pause');
    startOnboardingGuide();
  }

  let onboardStarted=false;
  function startOnboardingGuide() {
    if(onboardStarted||!echoModeGuideAllowed()) return;
    onboardStarted=true;
    if(!document.getElementById('echo-onboard-style')) {
      const style=document.createElement('style');
      style.id='echo-onboard-style';
      style.textContent=`
        .echo-onboard-card{position:fixed;right:20px;bottom:84px;z-index:45;width:min(320px,calc(100vw - 28px));
          background:rgba(252,249,242,.95);color:#2c2823;border:1px solid rgba(44,40,35,.12);border-radius:16px;
          box-shadow:0 14px 36px rgba(24,22,19,.18);backdrop-filter:blur(12px);padding:14px 16px;
          font-family:inherit;animation:echoCardIn .32s cubic-bezier(.22,1,.36,1);pointer-events:auto;}
        @keyframes echoCardIn{from{opacity:0;transform:translateY(12px) scale(.97)}to{opacity:1;transform:none}}
        /* 逛校方式这张要摆在屏幕正中 */
        .echo-onboard-card.center{right:auto;bottom:auto;left:50%;top:50%;transform:translate(-50%,-50%);
          width:min(300px,calc(100vw - 36px));animation:echoCardCenterIn .32s cubic-bezier(.22,1,.36,1);}
        @keyframes echoCardCenterIn{from{opacity:0;transform:translate(-50%,-50%) scale(.96)}
          to{opacity:1;transform:translate(-50%,-50%)}}
        .echo-onboard-title{font-size:15px;font-weight:700;margin:0 0 5px;display:flex;align-items:center;justify-content:space-between;}
        .echo-onboard-desc{font-size:12.5px;color:#665e54;line-height:1.5;margin:0 0 12px;}
        .echo-onboard-actions{display:flex;gap:8px;flex-wrap:wrap;}
        .echo-onboard-actions.col{flex-direction:column;}
        .echo-onboard-btn{flex:1;border:1px solid rgba(44,40,35,.14);background:#fff;color:#2c2823;
          border-radius:10px;padding:8px 12px;font-size:13px;font-weight:600;cursor:pointer;text-align:center;
          transition:transform .15s ease,background .15s ease,border-color .15s ease;}
        .echo-onboard-btn:hover{background:#f5efe4;border-color:rgba(196,90,48,.4);}
        .echo-onboard-btn.primary{background:#c45a30;border-color:#c45a30;color:#fff;}
        .echo-onboard-btn.primary:hover{background:#b04d26;}
        .echo-onboard-choice{display:flex;flex-direction:column;align-items:flex-start;text-align:left;padding:9px 12px;}
        .echo-onboard-choice small{font-size:11.5px;font-weight:400;color:#736a5f;margin-top:2px;}
        .echo-onboard-close{border:none;background:transparent;color:#8a8073;font-size:16px;line-height:1;cursor:pointer;padding:2px 4px;}
        /* 手机端两张卡都收小，别挡视野（放在最后，覆盖上面的默认值） */
        .touch-campus-page .echo-onboard-card{right:12px;bottom:70px;width:min(248px,calc(100vw - 44px));
          padding:11px 13px;border-radius:14px;box-shadow:0 10px 26px rgba(24,22,19,.16);}
        .touch-campus-page .echo-onboard-card.center{right:auto;bottom:auto;
          width:min(344px,calc(100vw - 88px));padding:12px 14px;}
        .touch-campus-page .echo-onboard-title{font-size:13.5px;margin-bottom:4px;}
        .touch-campus-page .echo-onboard-desc{font-size:11.5px;line-height:1.45;margin-bottom:9px;}
        .touch-campus-page .echo-onboard-actions{gap:6px;}
        .touch-campus-page .echo-onboard-btn{padding:7px 10px;font-size:12px;border-radius:9px;}
        .touch-campus-page .echo-onboard-choice{padding:7px 10px;}
        .touch-campus-page .echo-onboard-choice small{font-size:10.5px;line-height:1.35;margin-top:1px;}
        .touch-campus-page .echo-onboard-close{font-size:15px;padding:1px 3px;}
      `;
      document.head.appendChild(style);
    }
    let activeCard=null;
    const clearCard=()=>{if(activeCard){activeCard.remove();activeCard=null;}};
    // 这两个引导只在第一次进游戏时弹：看过就记在本机，之后不再打扰。
    // 隐私模式下 localStorage 写不进去，也只影响“下次还弹”，不报错。
    const ONBOARD_KEY='campus-echo-onboarded';
    const seenOnboard=()=>{
      try {
        const saved=JSON.parse(localStorage.getItem(ONBOARD_KEY)||'{}');
        return saved&&typeof saved==='object'?saved:{};
      } catch { return {}; }
    };
    const markOnboard=name=>{
      try { localStorage.setItem(ONBOARD_KEY,JSON.stringify({...seenOnboard(),[name]:1})); }
      catch { /* 隐私模式 */ }
    };
    const whenDialogClosed=callback=>{
      const wait=setInterval(()=>{
        if(!dialog.open){clearInterval(wait);callback();}
      },400);
    };
    // 已经填过昵称、或之前在形象页点过「先跳过」的，就别再问一次了
    const profileAlreadyDone=()=>{
      try { if(localStorage.getItem('campus-echo-profile-skipped')==='1') return true; }
      catch { /* 隐私模式 */ }
      return Boolean(loadProfile().name);
    };
    const scheduleModePrompt=(delay=10000)=>{
      setTimeout(()=>{
        if(dialog.open){whenDialogClosed(showModePrompt);return;}
        showModePrompt();
      },delay);
    };
    const showModePrompt=()=>{
      markOnboard('mode');
      clearCard();
      const card=document.createElement('div');
      card.className='echo-onboard-card center';
      card.innerHTML=`
        <div class="echo-onboard-title"><span>选择你的逛校方式</span><button type="button" class="echo-onboard-close" aria-label="关闭">×</button></div>
        <p class="echo-onboard-desc">随时都可以自由切换，选一个现在最想体验的玩法：</p>
        <div class="echo-onboard-actions col">
          <button type="button" class="echo-onboard-btn echo-onboard-choice" data-mode="activities">
            <span>${uiIcon('sparkles')} 玩校园活动</span><small>打卡护照、成语定向越野、操场灯光音乐会、抓外卖贼与漂流瓶</small>
          </button>
          <button type="button" class="echo-onboard-btn echo-onboard-choice" data-mode="explore">
            <span>${uiIcon('bike')} 自由探索</span><small>漫游校园、骑小黄车、精工湖划船钓鱼与撸猫</small>
          </button>
          <button type="button" class="echo-onboard-btn echo-onboard-choice" data-mode="scenic">
            <span>${uiIcon('mountain')} 欣赏风景</span><small>自由飞行视角，高空俯瞰全校四季与昼夜光影</small>
          </button>
        </div>`;
      card.querySelector('.echo-onboard-close').onclick=clearCard;
      card.querySelector('[data-mode="activities"]').onclick=()=>{
        clearCard();
        menus.open('activities');
      };
      card.querySelector('[data-mode="explore"]').onclick=()=>{
        clearCard();
        say('已进入自由探索 · 靠近路边可骑车，按 M 打开地图');
      };
      card.querySelector('[data-mode="scenic"]').onclick=()=>{
        clearCard();
        if(!filming.active) toggleFilm();
        say('已切换欣赏风景 · WASD 飞行，空格上升 / C 下降，按 P 拍照');
      };
      document.body.appendChild(card);
      activeCard=card;
    };
    setTimeout(()=>{
      const seen=seenOnboard();
      if(seen.mode) return;                     // 两个都体验过了，不再打扰
      if(seen.profile||profileAlreadyDone()){   // 资料问过了，只差逛校方式
        if(dialog.open) whenDialogClosed(showModePrompt);
        else scheduleModePrompt(3000);
        return;
      }
      if(dialog.open){whenDialogClosed(startOnboardingCard);return;}
      startOnboardingCard();
    },5000);
    function startOnboardingCard(){
      markOnboard('profile');
      clearCard();
      const card=document.createElement('div');
      card.className='echo-onboard-card';
      card.innerHTML=`
        <div class="echo-onboard-title"><span>先完善一下资料？</span><button type="button" class="echo-onboard-close" aria-label="关闭">×</button></div>
        <p class="echo-onboard-desc">填个昵称、挑好形象，公共世界里的同学就能认出你；也可以先逛着。</p>
        <div class="echo-onboard-actions">
          <button type="button" class="echo-onboard-btn primary" data-act="fill">完善资料</button>
          <button type="button" class="echo-onboard-btn" data-act="skip">先不填</button>
        </div>`;
      const skip=()=>{clearCard();scheduleModePrompt();};
      card.querySelector('.echo-onboard-close').onclick=skip;
      card.querySelector('[data-act="skip"]').onclick=skip;
      card.querySelector('[data-act="fill"]').onclick=()=>{
        clearCard();
        menus.open('mine');
        whenDialogClosed(()=>scheduleModePrompt());
      };
      document.body.appendChild(card);
      activeCard=card;
    }
  }
  function echoModeGuideAllowed() {
    return !installed.has('board')&&!installed.has('trail')&&!installed.has('place')&&installed.get('panel')!=='pause';
  }
  // Starting the game targets the public world; choosing personal here is an
  // explicit fallback (e.g. a player who signs out or cancels WeChat access).
  entryProfilePending=true;
  walk.inputPaused=true;
  showOffline=alreadyOffline=>{
    if(!alreadyOffline) {
      state.ai=false;
      storyPoints.disableOnline();
      live.disableOnline();
    }
    menus.offlineNotice(OFFLINE_NOTICE);
  };
  accountSaveReady=true;
  if(restorePending&&!progress.offline) restoreAccount();
  void (async()=>{
    let showMine=false;
    try {
      if(progress.offline) return;
      if(loginEntry&&!firstUser) showMine=await auth.ensure({panel:'mine',resumePublic:initialWorld==='public'});
      // 游客也能直接进公共世界：进度只留在本机，登录后才与账号云存档同步
      // （账号已有云存档时以云端为准，见 account-progress.open）
      if(initialWorld==='public') live.connect();
    } finally {
      entryProfilePending=false;
      walk.inputPaused=false;
      readyForStory=true;
      openEntryPanel();
      if(progress.offline) showOffline(true);
      if(showMine) menus.open('mine');
    }
  })().catch(reportError);
  if(auth.getHandoffMessage()) say(auth.getHandoffMessage());
  let nextPositionSave=0, lastAnimalTick, nextAchTrack=0, lastAchPos=null;
  let tickStats={actors:0,activities:0,live:0,animals:0,services:0};
  function tick(now,dt) {
    const parts={actors:0,activities:0,live:0,animals:0,services:0};
    if(now>=nextAchTrack&&!document.hidden&&!entryProfilePending) {
      const elapsed=nextAchTrack?Math.min(3,(now-(nextAchTrack-1000))/1000):0;
      nextAchTrack=now+1000;
      const p=walk.pose();
      const delta={playSeconds:elapsed};
      if(lastAchPos&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&!p.flying&&!worldFlight) {
        const moved=Math.hypot(p.x-lastAchPos.x,p.z-lastAchPos.z);
        if(moved>0.08&&moved<28) {
          if(boats.active) delta.boatMeters=moved;
          else if(state.bike) delta.bikeMeters=moved;
          else if(!state.utility) {
            delta.walkMeters=moved;
            if(time.hours>=19.5||time.hours<5.5) delta.nightWalks=1;
          }
        }
      }
      if(Number.isFinite(p.x)&&Number.isFinite(p.z)) lastAchPos={x:p.x,z:p.z};
      if(walk.sitting) delta.sitSeconds=elapsed;
      const curSeason=twin.season?.key;
      if(curSeason) delta.season=curSeason;
      // 关键地标打卡统计（情人坡全景、情人坡日出、精工湖东侧日落、有琴亭、铸新碑）
      if(Number.isFinite(p.x)&&Number.isFinite(p.z)) {
        if(Math.hypot(p.x-25,p.z-(-535))<44) {
          codex.track({spot:'lover-hill'});
          if(time.hours>=5.5&&time.hours<=7.5) codex.track({spot:'hill-sunrise'});
        }
        if(Math.hypot(p.x-180,p.z-(-210))<58&&time.hours>=17&&time.hours<=18.85) codex.track({spot:'lake-sunset'});
        if(Math.hypot(p.x-121,p.z-(-404))<34) codex.track({spot:'youqin'});
        if(Math.hypot(p.x-21,p.z-(-42))<30) codex.track({spot:'zhuxin'});
      }
      // 同步已钓获鱼类数量、已发布路标数、组队状态
      const totalFish=Object.values(state.life.fish||{}).reduce((sum,f)=>sum+(f?.caught||0),0);
      if(totalFish>codex.data.metrics.fishCaught) delta.fishCaught=totalFish-codex.data.metrics.fishCaught;
      if(state.boards.length>1&&codex.data.metrics.boards<1) delta.boards=1;
      if((live.state?.party?.members?.length||0)>1&&codex.data.metrics.parties<1) delta.parties=1;
      if((live.state?.chat?.some?.(m=>m.self))&&codex.data.metrics.chats<1) delta.chats=1;
      codex.track(delta);
    }
    filming.tick(dt);
    touch?.update();
    let partStart=performance.now();
    services.tick(dt,movementPaused());
    boats.tick(dt,movementPaused());
    parts.services+=performance.now()-partStart;
    world.updateDroppedBikes(now,dt);
    world.updateIceBikes(now);
    if(unmounted?.sunk) unmounted=null;
    world.updateSubmergedBikes(now);
    if (state.bike) {
      const ridingPaused=movementPaused()&&!filming.photoActive;
      world.updateRide(walk.pose(),ridingPaused?0:dt);
      const water=walk.bicycleWater();
      if(water!==undefined) {
        world.sinkBike(state.bike,water,now);
        codex.track({bikeSplash:1});
        dismount(true,true);
        touch?.reset();
        walk.enterWater();
        if(state.quest) stopMission();
        say('车辆落水，30 秒后在原处刷新');
      } else if (walk.bikeCrash) {
        const {side}=walk.bikeCrash;
        dismount(false,true,side);
        touch?.reset();
        audio.bikeCrash();
        say('撞车，已自动下车');
      } else if (!ridingPaused) {
        const braking=walk.bikeBrakeSpeed>.22;
        if(braking&&!brakeSoundActive) audio.bicycleBrake(walk.bikeBrakeSpeed);
        brakeSoundActive=braking;
        if(!braking) {
          if(walk.electricBike) audio.scooter(walk.bikeSpeed||0,(walk.bikeSpeed||0)>.16&&walk.axes().f>0&&!walk.bikeReversing);
          else audio.bicycle(walk.bikeSpeed||0,(walk.bikeSpeed||0)>.16&&walk.axes().f>0&&!walk.keys.has('Space')&&!walk.bikeReversing,walk.bikeBoosting);
        }
      }
    }
    partStart=performance.now();
    actors.tick(now,dt,{hours:time.hours,weather:weather.key},worldFlight?.camera||(filming.active||filming.photoActive?filming.camera:null));
    // 无人机视角下人物留在原地：第一人称平时会把自己藏起来，这里要让人看见
    if(filming.drone&&walk.active) actors.player.visible=true;
    parts.actors+=performance.now()-partStart;
    if(STORY_ENABLED) developingSet.tick(dt);
    partStart=performance.now();
    campusActivities.tick(now,dt);
    parts.activities+=performance.now()-partStart;
    tickWorldFlight(now);
    partStart=performance.now();
    live.tick(now,dt);
    parts.live+=performance.now()-partStart;
    audio.updateBikeAlerts();
    // 别人的脚步 / 车链 / 发动机 / 水声：按距离衰减、按方位分左右
    audio.remoteMoves(live.moves());
    // 别人的脚印 / 车辙：公共世界里也看得见（雪厚的时候才画，雪化了自动淡掉）
    const printSnow = twin.weather?.surface?.snowCover ?? 0;
    if (twin.snowPrints && printSnow > .18) {
      for (const track of live.tracks()) {
        twin.snowPrints.update(dt, {
          active: track.speed > .12, x: track.x, z: track.z, ground: track.y,
          snow: printSnow, tire: track.tire,
        }, 'peer-' + track.id);
      }
    }
    storyPoints.tick(dt);
    const q=state.quest;
    const isPaused=paused();
    const pose=walk.pose();
    swans.tick(now, dt);
    jluCrowd.tick(now, dt);
    folio?.tick(now);
    const animalInterval = twin.performance?.tier?.animalTick ?? 100;   // 200/150/100/100ms
    if (!dialog.open||lastAnimalTick===undefined||now-lastAnimalTick>=animalInterval) {
      partStart=performance.now();
      animals.tick(now,dt,pose,isPaused);
      parts.animals+=performance.now()-partStart;
      lastAnimalTick=now;
    }
    tickStats=parts;
    const animal=menus.activeAnimal();
    const npc=menus.activeNpc();
    const npcPosition=npc&&actors.npcPosition(npc);
    if((animal&&(dist(pose,animal)>6.5||walk.riding||walk.passenger||walk.boating||walk.swimming||walk.flying))
      ||(npc&&(!npcPosition||dist(pose,npcPosition)>7))
      ||(dialog.open&&dialog.dataset.view==='pet'&&!actors.canPet())) dialog.close();
    const bikeSpeed=walk.bikeSpeed||0;
    walk.bikeBoostDisabled=Boolean(q&&!q.race&&q.energy<=BIKE_POWER.lowEnergy);
    walk.storySprintDisabled=STORY_ENABLED&&Boolean(!q&&trackingLegacy()&&story.state.tired);
    if(q?.index>0&&!isPaused) {
      const moving=bikeSpeed>.4;
      const failure=runChallenge(q,dt,moving,moving&&bikeSpeed>9.6);
      if(failure) finishChallenge(q,failure);
    }
    storyTime=isPaused?0:storyTime+dt;
    const night=Boolean(q&&!q.race);
    const fillIntensity=night ? .56 : 0;
    const lightIntensity=(night?Boolean(q.lit):!q&&freeLamp)?29:0;
    if(nightFill.intensity!==fillIntensity||flashlight.intensity!==lightIntensity) {
      nightFill.intensity=fillIntensity;
      flashlight.intensity=lightIntensity;
      requestRender();
    }
    if(now<lastTick) return;
    lastTick=now+100;
    if (now>=nextPositionSave) {
      nextPositionSave=now+3000;
      savePosition();
    }
    if(balance&&balance.textContent!==String(wallet.data.coins)) balance.textContent=wallet.data.coins;
    if(bagCountNode) {
      const bc=String(campusBag.count());
      if(bagCountNode.textContent!==bc) bagCountNode.textContent=bc;
    }
    if(!document.hidden&&now-lastRefresh>60000) {lastRefresh=now;sync().catch(()=>{});}
    audio.setWeather(weather.key);
    const current=walk.pose();
    const nearest=PLACES.reduce((a,b)=>dist(current,a)<dist(current,b)?a:b);
    state.closest=nearest;
    if(dist(current,nearest)<35&&!state.visited.has(nearest.id)) {
      state.visited.add(nearest.id);persist();
    }
    if(STORY_ENABLED&&storyTime>0&&developing.active()) {
      if(!inMission()) developing.tick(storyTime);
      storyTime=0;
    }
    if(STORY_ENABLED&&storyTime>0&&trackingLegacy()) {
      const axes=walk.axes();
      story.tick(storyTime,now,current,{hours:time.hours,weather:weather.key,placeId:state.closest.id,day:clock?.sample?.().day,
        sprinting:!walk.storySprintDisabled&&axes.sprint&&Boolean(axes.f||axes.r),riding:Boolean(state.bike),visited:state.visited.size,paused:isPaused});
    }
    storyTime=0;
    // 在宿舍里时地名写成「A 栋 · 6 楼 3 号房」，不然最近的 PLACES 点位会报成隔壁教学楼
    byId('echo-place').textContent=twin.dorm?.inside&&twin.dorm.room?twin.dorm.room.label:nearest.name;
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
    minimap.setTeam(live.teamMarkers());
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
    if(canFish()) offer('fish','钓鱼',()=>{if(canFish()) menus.fish();});
    if(boats.active&&!isPaused) {
      boats.check(current,offer);
      if(!twin.touchMode) {
        hint.classList.add('is-ride-hint');
        hint.textContent='W / S 划桨 · A / D 转向 · F 下船 · H 钓鱼';
      }
    } else if(services.passenger&&!isPaused) {
      services.check(current,offer);
      if (!twin.touchMode) hint.textContent=services.info()+' · A / D 左右移动 · 鼠标转视角 · F 下车';
    } else if (walk.sitting) {
      offer('stand','站起来',()=>standUp(),null,0,'exit-vehicle');
      if (!twin.touchMode) hint.textContent='坐着歇会儿 · 按 E 或 W 起身';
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
        offer('parked','扫码骑上自行车',()=>scanAndMount(PLACE[parking.phase],parking),parking,5.8,'board');
      }
      if(inMission()) {
        if(q?.index===0&&station?.id==='gate'&&!state.bike&&world.bicycleReady(station.id)&&unmounted?.phase!==station.id) {
          offer('departure','扫码借车出发',()=>scanAndMount(station,null,{onMounted:()=>advance(station)}),{x:station.bike[0],z:station.bike[1]},6.5,'board');
        } else if(goal&&dist(current,goal)<(q?.race?20:13)&&(!q||state.bike)) {
          const label=q?.race?'打卡':state.route?'找到线索':q.index===1?'读路标，选路线':
            q.index===3?'交付包裹':q.checkpoint?'拾取包裹':'通过检查点';
          offer('checkpoint',label,()=>advance(goal),goal,q?.race?20:13,'story');
        }
      } else {
        const sceneGoal=STORY_ENABLED?developing.goal():null;
        const actorPoint=sceneGoal&&actors.storySpot(sceneGoal);
        const storyAction=!STORY_ENABLED||state.bike||state.utility?null:sceneGoal
          ?developing.actionAt(current,actorPoint):trackingLegacy()?story.actionAt(current,goal):null;
        const questSpeaker=storyAction&&(sceneGoal?.step.who||
          (['talk','npc'].includes(goal?.step?.t)?goal.step.who||goal.step.npc:null));
        if(storyAction) offer('story',storyAction.label,storyAction.run,goal,Math.min(goal?.r??6,9),questSpeaker?'npc':'story');
        if(STORY_ENABLED&&canWaitForStars(current)) offer('wait','在坡上等到晴夜',waitForStars,story.goal(),9,'story');
        if(station&&world.bicycleReady(station.id)&&unmounted?.phase!==station.id&&!state.bike&&!state.utility) offer('bike','扫码借自行车',()=>scanAndMount(station),{x:station.bike[0],z:station.bike[1]},6.5,'board');
        if(!state.bike&&!state.utility) {
          boats.check(current,offer);
          for (const bike of world.nearbyRoadside(current)) {
            offer(bike.id,bike.scooter?'扫码骑上电单车':'扫码骑上小黄车',()=>scanAndMount(bike),bike,4.5,'board');
          }
          // 倒地/滑出去的车也能扶起来骑（否则它们会一直卡在 droppedBikes 里，永远骑不了）
          for (const bike of world.droppedNear?.(current,3.6) || []) {
            if (world.nearbyRoadside(current).some(item=>item.id===bike.phase)) continue;
            offer('lift-'+bike.id,'扶起并扫码骑上',()=>{
              world.cancelBikeDrop(bike.id);
              scanAndMount(bike);
            },bike,3.6,'board');
          }
          for(const {npc,pos} of actors.nearby(current)) {
            if(npc.id!==questSpeaker) offer(npc.id,'与 '+npc.name+' 交谈',()=>menus.npc(npc),pos,5.5,'npc');
          }
          if(!walk.swimming) {
            for(const animal of animals.nearby(current)) {
              if(animal.kind==='cat') offer('campus-'+animal.id,'与猫互动',()=>menus.animal(animal),animal,5,'cat');
              else offer('campus-'+animal.id,'互动 · '+animal.name,()=>menus.animal(animal),animal,5,'animal');
            }
            {
              const swanCam = worldFlight?.camera || (filming.active || filming.photoActive ? filming.camera : null) || twin.camera;
              if (swans.canGreet(current, swanCam)) {
                const swanPos = swans.nearestPose(current);
                offer('jlu-swan','和天鹅打个招呼',()=>swans.greet(walk.pose(), swanCam),swanPos,24,'swan');
              }
            }
            for(const peer of social.nearbyInteractions(current)) {
              offer(peer.id,peer.label,peer.run,peer.position,7,'npc');
            }
          }
        }
        services.check(current,offer);
        // 能坐的摆件：走近了给一个「坐下」（桌椅组合尺寸较大，按包围盒外扩 2.2m 判定）
        if (!state.bike && !state.utility) {
          for (const seat of seats) {
            const reach = Math.max(3.8, Math.hypot(seat.halfX || 0, seat.halfZ || 0) + 2.2);
            if (Math.hypot(current.x - seat.x, current.z - seat.z) <= reach) {
              offer('sit-'+seat.id,'坐下歇会儿',()=>sitDown(seat),{x:seat.x,z:seat.z},reach,'story');
            }
          }
        }
        if (activityPropsVisible) {
          const boards=state.boards.filter(board=>dist(current,board)<9).sort((a,b)=>dist(current,a)-dist(current,b));
          for(const board of boards.slice(0,3)) offer(board.id,'查看 '+board.title,()=>menus.board(board),board);
        }
        for(const point of storyPoints.nearby(current)) {
          const name=(point.label||point.title||'一张照片').slice(0,10);
          offer('story-'+point.id,'读「'+name+'」',()=>storyPoints.open(point),point,Math.max(7,point.gap+2),'story');
        }
        campusActivities.collectInteractions(current,offer);
      }
    }
    paintActions(current);
  }
  twin._openActivitiesHub=()=>menus.open('activities');
  // 调试/自动化用：直接打开设置面板（画质、模型、音量都在这里）
  twin._openPauseMenu=()=>menus.open('pause');
  missionDisplay();
  return {tick,paused,state,tickStats:()=>tickStats,viewCamera:()=>worldFlight?.camera||filming.camera||actors.viewCamera(),filming,actors,minimap,story,services,audio,storyPoints,animals,boats,setActivityPropsVisible,setVehiclesVisible};
}
