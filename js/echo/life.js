const fishTypes=[
  {id:'silver',name:'白条',detail:'细长的银影，贴着湖面闪了一下。'},
  {id:'crucian',name:'鲫鱼',detail:'尾巴一摆，水面上多了一圈涟漪。'},
  {id:'carp',name:'锦鲤',detail:'白底上有一道橘红，回到水里时格外显眼。'},
  {id:'perch',name:'花鲈',detail:'点状斑纹密密排列，喜欢在水面暗下来后现身。'},
];
const day=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format();
export const activities=[['pet','陪麦芽玩一下'],['fish','在精工湖做一次观察记录'],['bike','从校园车架借一次自行车']];
export const lakeBank={id:'lake',name:'精工湖南岸钓点',x:-36,z:-52};

export function createLife(data,persist,reward) {
  data.bond=Number.isFinite(data.bond)?data.bond:0;
  data.petName=typeof data.petName==='string'&&data.petName.trim()?data.petName.trim().slice(0,12):'麦芽';
  data.petMode=['follow','stay','home','hidden'].includes(data.petMode)?data.petMode:'follow';
  if (!Number.isFinite(data.petSpot?.x)||!Number.isFinite(data.petSpot?.z)) {
    data.petSpot=null;
    if (data.petMode==='stay') data.petMode='follow';
  }
  data.fish=data.fish&&typeof data.fish==='object'?data.fish:{};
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
  function catchFish(hours) {
    const first=Object.keys(data.fish).length===0;
    const r=Math.random();
    const fish=fishTypes[first?0:r<.34?0:r<.68?1:hours>=17||hours<7?3:2];
    const out=data.fish[fish.id];
    data.fish[fish.id]={count:(out?.count||0)+1,stamp:out?.stamp||Date.now()};
    record('fish');
    return fish;
  }
  return {data,today,record,pet,namePet,setPetMode,catchFish,fishTypes};
}

// The reel timing animation is driven only while the fishing dialog is in use.
export function fishingRound({panel,dialog,action,status,meter,marker,band,score,castEffect,motion,catchFish}) {
  const width=.26;
  let phase='ready',attempts=0,matches=0,starts=0,target=0,position=0;
  const feedback=text=>{status.textContent=text;};
  const active=()=>panel.isConnected&&dialog.open;
  function tick(now) {
    if(!active()||phase!=='reel') return;
    if(now-starts>6900) {finish(false);return;}
    const progress=((now-starts)%2300)/1150;
    position=progress<=1?progress:2-progress;
    marker.style.left=(position*100).toFixed(1)+'%';
    castEffect(true,position>=target&&position<=target+width);
    requestAnimationFrame(tick);
  }
  function setTarget() {
    target=.12+Math.random()*.54;
    band.style.left=(target*100)+'%';band.style.width=(width*100)+'%';
  }
  function finish(success) {
    phase=success?'landing':'ready';action.textContent=success?'正在放流…':'再抛一次';meter.hidden=true;castEffect(false);
    if(success) {
      const fish=catchFish();
      motion('catch',fish);
      action.disabled=true;
      feedback('上鱼了！'+fish.name+' · '+fish.detail);
      setTimeout(()=>{
        if(!active()) return;
        motion('ready');
        feedback(fish.name+'已放回湖里，观察记录已保存。');
        phase='ready';action.disabled=false;action.textContent='再抛一次';
      },1800);
    } else {
      motion('ready');
      feedback('浮标沉下去了。留意亮起的区间，再试一次。');
    }
  }
  action.addEventListener('click',()=>{
    if(phase==='ready') {
      phase='waiting';action.disabled=true;attempts=0;matches=0;
      score.textContent='等鱼靠近';action.textContent='等待咬钩…';meter.hidden=true;
      feedback('鱼线入水，留意浮标。');castEffect(true);
      motion('cast');
      setTimeout(()=>{
        if(!active()) return;
        phase='reel';setTarget();starts=performance.now();
        motion('wait');
        score.textContent='0 / 2';action.textContent='收线';action.disabled=false;meter.hidden=false;
        feedback('游标进入亮色区间时收线。三次里对准两次，就能记录到鱼。');
        requestAnimationFrame(tick);
      },930+Math.random()*730);
    } else if(phase==='reel') {
      motion('reel');
      attempts++;
      if(position>=target&&position<=target+width) {
        matches++;feedback('稳住了，继续等游标进入亮色区间。');
      } else feedback('刚才偏了一点，等游标进入亮色区间。');
      score.textContent=matches+' / 2';
      if(matches===2||attempts===3) finish(matches===2);
      else {setTarget();starts=performance.now();}
    }
  });
}
