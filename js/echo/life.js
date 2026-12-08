import { chooseFish, restoreFish } from './fish-catalog.mjs';
import { CAST_SECONDS, RETRIEVE_SECONDS } from './shore-cast.mjs';
const day=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format();
// 挂机钓鱼（必须在线）每杆 30% 上鱼，剩下的 70% 跑鱼；不玩绿区小游戏，纯概率。
export const AFK_CATCH_RATE=.3;
export const afkOutcome=random=>random()<AFK_CATCH_RATE?'caught':'lost';
export const activities=[['pet','陪麦芽玩一下'],['fish','在校园水边钓一条鱼'],['bike','从校园车架借一次自行车']];
export const lakeBank={id:'lake',name:'精工湖南岸钓点',x:-36,z:-52};

export function createLife(data,persist,reward) {
  data.bond=Number.isFinite(data.bond)?data.bond:0;
  data.petName=typeof data.petName==='string'&&data.petName.trim()?data.petName.trim().slice(0,12):'麦芽';
  data.petMode=['follow','stay','home','hidden'].includes(data.petMode)?data.petMode:'follow';
  if (!Number.isFinite(data.petSpot?.x)||!Number.isFinite(data.petSpot?.z)) {
    data.petSpot=null;
    if (data.petMode==='stay') data.petMode='follow';
  }
  data.fish=restoreFish(data.fish);
  function today() {
    const key=day();
    if(data.daily?.date!==key) data.daily={date:key,done:{}};
    return data.daily;
  }
  function record(action) {
    const daily=today();
    if(!daily.done[action]) {
      daily.done[action]=true;
      reward?.(action,daily.date);
    }
    persist();
  }
  function pet() {
    if(today().done.pet) return false;
    data.bond++;
    record('pet');
    return true;
  }
  function namePet(name) {
    data.petName=name.trim().slice(0,12);
    persist();
  }
  function setPetMode(mode, spot=null) {
    data.petMode=mode;
    data.petSpot=mode==='stay'?spot:null;
    persist();
  }
  function catchFish(conditions) {
    const fish=chooseFish(data.fish,conditions);
    const out=data.fish[fish.id];
    data.fish[fish.id]={count:(out?.count||0)+1,caught:(out?.caught||0)+1,stamp:out?.stamp||Date.now()};
    record('fish');
    return {...fish,first:!out?.caught};
  }
  return {data,today,record,pet,namePet,setPetMode,catchFish};
}

// A fresh cast gives the water time to settle before the fish starts pulling.
export function fishingRound({panel,action,actionLabel=action,hold=action,status,meter,marker,band,score,canvas,lock,exit,prepareCast,castEffect,motion,catchFish,onAfkRound}) {
  const controls=new AbortController();
  const {signal}=controls;
  const half=.19;
  const BITE_MIN=9000, BITE_MAX=18000;   // 正常咬钩 9~18 秒；挂机是它的两倍
  const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
  let hadLock=document.pointerLockElement===canvas;
  let phase='ready',timer,frame,pointer=null,space=false,mouse=false,exitAfter=false;
  // 挂机：自动抛竿 → 等咬钩 → 自动收线（30% 上鱼）→ 自动再抛，循环到玩家接管或退出。
  let afk=false,afkCaught=0;
  let releasedByRight=false;   // 右键主动释放鼠标：这次解锁不该退出钓鱼
  let afkWaitTimer=null,afkWaitMs=0,afkWaited=0;   // 挂机等咬钩：双倍时长 + 进度条
  let position=.43,velocity=0,fish=.48,target=.48,progress=.32,elapsed=0,changeAt=0,last=0;
  const active=()=>!signal.aborted&&panel.isConnected;
  const clearHold=()=>{pointer=null;space=mouse=false;};
  const setPhase=value=>{panel.dataset.phase=phase=value;};
  function draw() {
    band.style.width=(half*200)+'%';
    band.style.left=((position-half)*100)+'%';
    marker.style.left=(fish*100)+'%';
    score.value=progress;
  }
  function showFight(value) {
    meter.hidden=score.hidden=!value;
    if(hold===action) {
      action.toggleAttribute('data-hold',value);
      if(value) actionLabel.textContent='按住收线';
    } else {
      hold.hidden=!value;
      action.hidden=value;
    }
  }
  showFight(false);
  setPhase('ready');

  function retrieve(result,leave=false) {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    exitAfter=leave;
    setPhase('landing');
    clearHold();
    showFight(false);
    castEffect(false);
    action.disabled=true;
    const caught=result==='caught'?catchFish():null;
    motion(caught?'catch':'retrieve',caught);
    actionLabel.textContent=caught?'正在收鱼…':'正在收线…';
    status.textContent=caught?'上鱼了 · '+caught.name:result==='lost'?'鱼脱钩了，正在收回鱼线':'正在收回鱼线';
    timer=setTimeout(()=>{
      if(!active()) return;
      if(exitAfter) {exit();return;}
      motion('ready');
      setPhase('ready');
      action.disabled=false;
      if(caught) afkCaught++;
      onAfkRound?.(afk?{caught:Boolean(caught),afkCaught}:null);
      if(afk) {
        status.textContent=(caught?'挂机中 · 已上 '+caught.name:'挂机中 · 这一杆跑了')
          +` · 累计 ${afkCaught} 尾 · 1 秒后自动再抛竿`;
        actionLabel.textContent='挂机中…';
        action.disabled=true;
        timer=setTimeout(()=>{if(active()&&afk) cast();},1000);
        return;
      }
      actionLabel.textContent='再钓一次';
      status.textContent=caught?'已放入背包 · '+caught.name+(caught.first?' · 图鉴已解锁':''):
        result==='lost'?'鱼脱钩了 · 鱼线已收回':'鱼线已收回';
    },RETRIEVE_SECONDS*1000);
  }

  function requestExit() {
    if(phase==='ready') exit();
    else if(phase==='landing') exitAfter=true;
    else retrieve('cancelled',true);
  }

  function tick(now) {
    if(!active()||phase!=='reel') return;
    const dt=Math.min(.05,(now-last)/1000);
    last=now;
    elapsed+=dt;
    if(elapsed>=changeAt) {
      target=.23+Math.random()*.54;
      changeAt=elapsed+1.5+Math.random()*1.4;
    }
    fish+=(target-fish)*dt*.9;
    velocity=clamp(velocity+(pointer!==null||space||mouse?1.05:-.9)*dt,-.42,.42);
    position=clamp(position+velocity*dt,half,1-half);
    if(position===half||position===1-half) velocity=0;
    const hit=Math.abs(position-fish)<=half;
    progress=clamp(progress+(hit?.125:-.085)*dt,0,1);
    draw();
    if(progress===1||progress===0||elapsed>=32) {retrieve(progress===1?'caught':'lost');return;}
    frame=requestAnimationFrame(tick);
  }

  hold.addEventListener('pointerdown',event=>{
    if(phase!=='reel'||event.button!==0||pointer!==null) return;
    event.preventDefault();
    try {hold.setPointerCapture(event.pointerId);} catch {return;}
    pointer=event.pointerId;
    motion('reel');
  },{signal});
  for(const type of ['pointerup','pointercancel','lostpointercapture']) {
    hold.addEventListener(type,event=>{if(event.pointerId===pointer) pointer=null;},{signal});
  }
  window.addEventListener('keydown',event=>{
    if(event.altKey||event.ctrlKey||event.metaKey) return;
    if((event.code==='KeyQ'||event.code==='Escape')&&!event.repeat) {event.preventDefault();requestExit();return;}
    if(event.code!=='Space') return;
    event.preventDefault();
    if(event.repeat) return;
    if(phase==='reel') {space=true;motion('reel');}
    else primary();
  },{signal});
  window.addEventListener('keyup',event=>{if(event.code==='Space') space=false;},{signal});
  window.addEventListener('blur',clearHold,{signal});
  document.addEventListener('pointerlockchange',()=>{
    if(!lock) return;
    const locked=document.pointerLockElement===canvas;
    if(!locked) {
      clearHold();
      if(releasedByRight) {
        // 右键只是把鼠标还给你，不退出钓鱼；左键点画面即可重新锁定继续钓。
        releasedByRight=false;
        status.textContent=phase==='reel'?'鼠标已释放 · 左键点画面继续收线':'鼠标已释放 · 左键点画面回到视角';
        hadLock=locked;
        return;
      }
      // Some browsers consume Escape before issuing a key event under pointer lock.
      if(hadLock&&!document.hidden) requestExit();
    }
    hadLock=locked;
  },{signal});
  // 右键释放 / 左键重新锁定；顺带屏蔽浏览器右键菜单，钓鱼时右键不会弹系统菜单。
  const blockMenu=event=>event.preventDefault();
  panel.addEventListener?.('contextmenu',blockMenu,{signal});
  canvas.addEventListener?.('contextmenu',blockMenu,{signal});
  canvas.addEventListener?.('pointerdown',event=>{
    if(!lock) return;
    if(event.button===2) {
      event.preventDefault();
      if(document.pointerLockElement===canvas) {releasedByRight=true;document.exitPointerLock?.();}
      return;
    }
    if(event.button===0&&document.pointerLockElement!==canvas) {
      event.preventDefault();
      try {canvas.requestPointerLock?.();} catch { /* 某些浏览器需要用户手势，忽略即可 */ }
    }
  },{signal});
  document.addEventListener('visibilitychange',()=>{if(document.hidden) clearHold();},{signal});
  canvas.addEventListener('mousedown',event=>{
    if(!lock||event.button!==0) return;
    event.preventDefault();
    if(phase==='reel'&&!mouse) {mouse=true;motion('reel');}
    else primary();
  },{signal});
  window.addEventListener('mouseup',event=>{if(event.button===0) mouse=false;},{signal});

  function scheduleBite(scale=1) {
    const span=(BITE_MAX-BITE_MIN)*scale;
    timer=setTimeout(bite,BITE_MIN*scale+Math.random()*span);
  }
  /** 挂机等咬钩：时长是正常的 2 倍，并用进度条把「还要等多久」画出来。 */
  function startAfkWait() {
    stopAfkWait();
    afkWaitMs=BITE_MIN*2+Math.random()*(BITE_MAX-BITE_MIN)*2;
    afkWaited=0;
    score.hidden=false;
    score.value=0;
    meter.hidden=true;
    panel.dataset.afkWait='on';
    status.textContent='挂机中 · 浮标已入水，等鱼咬钩 0%';
    afkWaitTimer=setInterval(()=>{
      if(!active()||phase!=='waiting') {stopAfkWait();return;}
      afkWaited=Math.min(afkWaitMs,afkWaited+250);
      const ratio=afkWaited/afkWaitMs;
      score.value=ratio;
      status.textContent=`挂机中 · 等鱼咬钩 ${Math.round(ratio*100)}% · 还剩 ${Math.ceil((afkWaitMs-afkWaited)/1000)} 秒`;
    },250);
    timer=setTimeout(()=>{stopAfkWait();bite();},afkWaitMs);
  }
  function stopAfkWait() {
    if(afkWaitTimer) {clearInterval(afkWaitTimer);afkWaitTimer=null;}
    panel.dataset.afkWait='off';
    score.hidden=true;
  }
  function cast() {
    if(!active()) return;
    const blocked=prepareCast?.();
    if(blocked) {status.textContent=blocked;return;}
    setPhase('casting');
    action.disabled=true;
    actionLabel.textContent='正在抛竿…';
    status.textContent='把鱼饵抛向水里';
    motion('cast');
    timer=setTimeout(()=>{
      if(!active()) return;
      setPhase('waiting');
      action.disabled=afk;
      actionLabel.textContent=afk?'挂机中…':'收回鱼线';
      status.textContent=afk?'挂机中 · 浮标已入水，等鱼咬钩':'浮标已入水，等鱼咬钩';
      castEffect(true);
      motion('wait');
      if(afk) startAfkWait(); else scheduleBite(1);
    },CAST_SECONDS*1000);
  }
  function autoReel() {
    setPhase('reel');
    showFight(false);
    action.disabled=true;
    actionLabel.textContent='挂机中…';
    status.textContent='挂机中 · 自动收线';
    const outcome=afkOutcome(Math.random);
    // 留一点时间让抛竿动画和声音播出，玩家接管时画面不会突然跳。
    timer=setTimeout(()=>{if(active()) retrieve(outcome);},1200+Math.random()*1400);
  }
  function bite() {
    if(!active()) return;
    if(afk) {autoReel();return;}
    setPhase('reel');
    position=.43;velocity=0;fish=target=.48;progress=.32;elapsed=0;changeAt=1;last=performance.now();
    castEffect(true,true);
    status.textContent='鱼咬钩了 · 让鱼留在绿区';
    showFight(true);
    draw();
    frame=requestAnimationFrame(tick);
  }
  function primary() {
    if(phase==='ready') cast();
    else if(phase==='waiting') retrieve('cancelled');
  }
  /** 手动接管：立刻停掉挂机循环，当前这一杆按原样收尾，之后不再自动抛竿。 */
  function setAfk(value) {
    const next=Boolean(value);
    if(next===afk) return afk;
    afk=next;
    panel.dataset.afk=afk?'on':'off';
    if(!afk) {
      actionLabel.textContent=phase==='ready'?'再钓一次':'手动处理这一杆';
      status.textContent='已接管 · 接下来手动操作';
      if(phase==='waiting') {
        stopAfkWait();
        clearTimeout(timer);
        action.disabled=false;
        actionLabel.textContent='收回鱼线';
        status.textContent='已接管 · 继续等鱼咬钩';
        scheduleBite(1);
      }
      return afk;
    }
    afkCaught=0;
    if(phase==='ready') cast();
    else if(phase==='waiting') {
      action.disabled=true;
      actionLabel.textContent='挂机中…';
      status.textContent='挂机中 · 浮标已入水，等鱼咬钩';
    }
    return afk;
  }
  action.addEventListener('click',primary,{signal});
  function stop() {
    afk=false;
    controls.abort();
    stopAfkWait();
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    castEffect(false);
    motion('ready');
  }
  return {stop,requestExit,setAfk,get afk(){return afk;}};
}
