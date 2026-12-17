import * as T from 'three';
import { nameTag } from './scene.js?v=20261217-jlu16';
import { releaseWorldLabel } from './screen-labels.js';
import { ANIMAL_SIZE_MULTIPLIER, makeCampusAnimal } from './campus-animal-model.js';
import { createCatEncounters } from './cat-encounters.mjs';
import { CAMPUS_CATS, CAMPUS_DOGS, CAT_COATS, CAT_LEVELS, CAT_FEEDS, cleanCatSave, catLevel,
  catTitles, CAT_FOLLOW_POINTS, CAT_ADOPT_POINTS, CAT_MAX_POINTS } from './campus-cats.mjs';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const fishPoints={silver:5,'common-carp':8,carp:14,crucian:5};
const favoriteFish=['silver','crucian','common-carp','carp'];
const fishNames={silver:'白条',crucian:'鲫鱼','common-carp':'鲤鱼',carp:'锦鲤'};
const never=-Infinity;
const pointAround=(x,z,angle,radius)=>({x:x+Math.cos(angle)*radius,z:z+Math.sin(angle)*radius});
const habitatLimits={cat:8,dog:13};

export function createCampusAnimals({scene,walk,time,weather,audio,requestRender,content},minimap,{life,vitals,persist,dormAt,reward}) {
  const group=new T.Group();
  group.name='校园动物';
  group.position.copy(walk.model.position);
  group.scale.copy(walk.model.scale);
  scene.add(group);
  const units=new Map();
  const profiles=new Map((content?.animals??[]).map(item=>[item.id,item]));
  const placements=new Map((content?.placements??[]).filter(point=>['cat','dog'].includes(point.kind)).map(point=>[point.id,point]));
  const types=new Map((content?.types??[]).map(type=>[type.id,type]));
  const population=[...CAMPUS_CATS,...CAMPUS_DOGS].map(item=>{
    const point=placements.get(item.id);
    placements.delete(item.id);
    return point ? {...item,...point,coat:point.variant,placed:true} : item;
  });
  for(const point of placements.values()) population.push({...point,coat:point.variant,area:'校园投放',radius:8,placed:true});
  const cats=population.filter(spec=>spec.kind==='cat');
  const catalogue=new Map(population.map(spec=>[spec.id,spec]));
  const scanEncounters=createCatEncounters();
  let save, spawned=0, nextEncounterScan=0;
  function restore() {
    save=cleanCatSave(life.cats,cats);
    life.cats=save;
    for (const animal of units.values()) {
      updateName(animal);
      resetHome(animal);
    }
  }
  function floorAt(x,z) {
    const s=walk.scale;
    const y=walk.walkableGround(group.position.x+x*s,group.position.z+z*s);
    return y===undefined?undefined:(y-group.position.y)/s;
  }
  function standAt(anchor,radius,accept=()=>true) {
    for(const point of minimap.walkableNear(anchor,radius)) {
      if(!accept(point)) continue;
      const floor=floorAt(point.x,point.z);
      if(floor!==undefined) return {...point,floor};
    }
  }
  function seedOne(spec,index) {
    const localIndex=spec.kind==='cat'?index:index-CAMPUS_CATS.length;
    const anchor=pointAround(spec.x,spec.z,localIndex*2.399963,spec.radius*.43);
    const free=p=>[...units.values()].every(other=>distance(p,other.home)>4.5);
    const floor=spec.placed?floorAt(spec.x,spec.z):undefined;
    const point=floor!==undefined?{x:spec.x,z:spec.z,floor}:standAt(spec.placed?spec:anchor,spec.radius,free)||standAt(spec,spec.radius+30,free)||standAt(spec,spec.radius+80,free);
    if(!point) return false;
    const animal={...spec,...point,home:point,model:makeCampusAnimal(spec.kind,spec.coat,{requestRender,custom:types.get(spec.type)}),
      next:1200+Math.random()*5000,fedAt:never};
    animal.model.root.position.set(point.x,point.floor,point.z);
    animal.model.root.rotation.y=-T.MathUtils.degToRad(spec.bearing??0);
    animal.model.root.visible=false;
    group.add(animal.model.root);
    units.set(animal.id,animal);
    updateName(animal);
    resetHome(animal);
    return true;
  }
  function updateName(animal) {
    const spec=catalogue.get(animal.id);
    animal.name=save.records[animal.id]?.nick||profiles.get(animal.id)?.name||spec.name;
    animal.model.root.name=animal.name;
    if(animal.label) {
      animal.label.removeFromParent();
      releaseWorldLabel(animal.label);
      animal.label=null;
    }
  }
  function label(animal) {
    if(animal.label) return;
    animal.label=nameTag(animal.name,{compact:true,textOnly:true});
    animal.label.position.y=(animal.kind==='dog'?.82:.63)*ANIMAL_SIZE_MULTIPLIER;
    animal.label.scale.multiplyScalar(.46);
    animal.model.root.add(animal.label);
  }
  function homeOf(animal) {
    if(!save.records[animal.id]?.adopted) return animal.home;
    return dormHomeOf(animal)||animal.home;
  }
  function dormHomeOf(animal) {
    const dorm=dormAt();
    if(!dorm) return null;
    if(animal.dormHome?.dorm===dorm.name) return animal.dormHome;
    const index=animal.placed&&animal.id.startsWith('placement-')?parseInt(animal.id.slice(-2),16):Number(animal.id.slice(-2));
    const courtyard=pointAround(dorm.x,dorm.z,index*2.399963,12+(index%3)*4);
    const keepOut=p=>!dorm.footprint||p.x<dorm.footprint.left-3||p.x>dorm.footprint.right+3||
      p.z<dorm.footprint.top-3||p.z>dorm.footprint.bottom+3;
    const point=standAt(courtyard,46,keepOut);
    if(point) animal.dormHome={...point,dorm:dorm.name};
    return point?animal.dormHome:null;
  }
  function resetHome(animal) {
    Object.assign(animal,homeOf(animal));
    animal.goal=null;
    animal.action=null;
    animal.encounter=null;
    const now=performance.now();
    animal.territory=homeOf(animal);
    animal.territoryAt=now+8000+Math.random()*14000;
    animal.voiceAt=now+8000+Math.random()*25000;
    animal.next=now+2000+Math.random()*4500;
  }
  function rest(animal,action,until) {
    animal.action=action;
    animal.until=until;
    animal.goal=null;
    animal.next=until+1200+Math.random()*3000;
  }
  function moveTerritory(animal,now) {
    const home=homeOf(animal);
    animal.territoryAt=now+14000+Math.random()*22000;
    // 活动半径：后台给每只猫设的范围，领回宿舍后收窄
    const declared=Number.isFinite(animal.radius)?animal.radius:15;
    const radius=save.records[animal.id]?.adopted?9:Math.min(40,Math.max(6,declared));
    for(let attempt=0;attempt<8;attempt++) {
      const point=pointAround(home.x,home.z,Math.random()*Math.PI*2,3+Math.random()*(radius-3));
      if(distance(point,animal.territory)<4||floorAt(point.x,point.z)===undefined) continue;
      const count=Math.ceil(distance(animal,point)/1.5);
      let floor=animal.floor, clear=true;
      for(let i=1;i<=count;i++) {
        const y=floorAt(T.MathUtils.lerp(animal.x,point.x,i/count),T.MathUtils.lerp(animal.z,point.z,i/count));
        if(y===undefined||Math.abs(y-floor)>.45) {clear=false;break;}
        floor=y;
      }
      if(!clear) continue;
      animal.territory=point;
      animal.goal=point;
      animal.running=false;
      return true;
    }
    animal.territoryAt=now+5000+Math.random()*7000;
    return false;
  }
  function voice(kind,animal,pose) {
    const gap=distance(animal,pose);
    const bearing=(pose.bearing||0)*Math.PI/180;
    const right=(animal.x-pose.x)*Math.cos(bearing)+(animal.z-pose.z)*Math.sin(bearing);
    audio?.catVoice?.(kind,gap,T.MathUtils.clamp(right/Math.max(3,gap),-.85,.85),animal.coat);
  }
  function face(animal,other) {
    animal.model.root.rotation.y=Math.atan2(animal.x-other.x,animal.z-other.z);
  }
  function retreat(animal,other,now) {
    const angle=Math.atan2(animal.z-other.z,animal.x-other.x);
    animal.next=now+2000+Math.random()*2400;
    animal.running=true;
    for(const offset of [0,.65,-.65,1.2,-1.2]) {
      const point=pointAround(animal.x,animal.z,angle+offset,2.6+Math.random());
      if(distance(point,homeOf(animal))<=22&&floorAt(point.x,point.z)!==undefined) {
        animal.goal=point;
        return;
      }
    }
    animal.territoryAt=now;
  }
  function choose(animal,now) {
    const level=catLevel(save.records[animal.id]?.points||0);
    const night=time.hours<6||time.hours>=20;
    const badWeather=/rain|snow|storm/.test(weather.key);
    const random=Math.random();
    const restChance=night||badWeather ? .56 : .32;
    if(animal.kind==='cat'&&random<restChance) {
      const actions=night||badWeather?['sit','sleep','wash']:level>=2?['sit','wash','play','idle']:['sit','wash','idle'];
      rest(animal,actions[Math.floor(Math.random()*actions.length)],now+2200+Math.random()*4800);
      return;
    }
    animal.next=now+1800+Math.random()*5200;
    const center=animal.kind==='cat'?animal.territory:homeOf(animal);
    const origin=distance(animal,center)>habitatLimits[animal.kind]?center:animal;
    const point=pointAround(origin.x,origin.z,Math.random()*Math.PI*2,2+Math.random()*5);
    if(distance(point,center)<habitatLimits[animal.kind]&&floorAt(point.x,point.z)!==undefined) {
      animal.goal=point;
      animal.running=Math.random()<.2;
    }
  }
  function stepTowards(animal,target,dt,velocity) {
    const gap=distance(animal,target);
    if(gap<.12||dt<=0) return 0;
    const step=Math.min(gap,dt*velocity);
    const angle=Math.atan2(target.z-animal.z,target.x-animal.x);
    for(const offset of [0,.55,-.55]) {
      const next=pointAround(animal.x,animal.z,angle+offset,step);
      const limit=animal.kind==='cat'?23:habitatLimits.dog;
      if(save.following!==animal.id&&distance(next,homeOf(animal))>limit) continue;
      const floor=floorAt(next.x,next.z);
      if(floor===undefined||Math.abs(floor-animal.floor)>.24) continue;
      Object.assign(animal,next,{floor});
      animal.model.root.rotation.y=Math.atan2(-Math.cos(angle+offset),-Math.sin(angle+offset));
      return step/dt;
    }
    return 0;
  }
  function trail(animal,pose,now,dt) {
    if(walk.riding||walk.swimming||walk.passenger||walk.flying) return 0;
    if(distance(animal,pose)>24&&now>(animal.repositionAt||0)) {
      const radians=pose.bearing*Math.PI/180;
      const side={x:pose.x+Math.sin(radians+2.45)*2.7,z:pose.z-Math.cos(radians+2.45)*2.7};
      const spot=standAt(side,10,point=>distance(point,pose)>1.2);
      animal.repositionAt=now+750;
      if(spot) Object.assign(animal,spot);
    }
    const gap=distance(animal,pose);
    return gap>2.1?stepTowards(animal,pose,dt,Math.min(5.4,.75+gap*.27)):0;
  }
  function tick(now,dt,pose,paused) {
    if(spawned<population.length&&minimap.walkableNear({x:0,z:550},30).length) {
      for(let i=0;i<5&&spawned<population.length;i++) {
        const spec=population[spawned];
        if(!seedOne(spec,spawned)&&!spec.placed) break;
        spawned++;
      }
    }
    if(!paused&&!pose.flying&&now>=nextEncounterScan) {
      nextEncounterScan=now+300;
      const cats=[...units.values()].filter(animal=>animal.kind==='cat'&&distance(animal,pose)<48);
      const available=animal=>animal.model.ready&&!animal.encounter&&save.following!==animal.id&&
        (!animal.action||now>=animal.until);
      for(const [a,b] of scanEncounters(cats,now,available)) {
        for(const [animal,other] of [[a,b],[b,a]]) {
          animal.encounter={other,started:now,until:now+2350};
          animal.goal=null;
          animal.voiceAt=now+9000;
        }
        voice('fight',a,pose);
      }
    }
    const movingPlayer=walk.axes();
    const fleeing=walk.riding||movingPlayer.sprint&&Boolean(movingPlayer.f||movingPlayer.r);
    let render=false;
    for(const animal of units.values()) {
      const isFollower=save.following===animal.id;
      const adopted=save.records[animal.id]?.adopted;
      if(adopted&&!isFollower&&animal.lastDorm!==dormAt()?.name) {
        animal.lastDorm=dormAt()?.name;
        animal.dormHome=null;
        resetHome(animal);
      }
      let speed=0;
      if(animal.action&&now>=animal.until) animal.action=null;
      let action=animal.action;
      if(animal.encounter) {
        const {other,started,until}=animal.encounter;
        if(now<until&&!isFollower) {
          face(animal,other);
          action=now-started<650?'call':'fight';
        } else {
          animal.encounter=null;
          if(!isFollower) retreat(animal,other,now);
        }
      }
      if(isFollower&&!action&&!paused) speed=trail(animal,pose,now,dt);
      const near=distance(animal,pose);
      const visible=near<48&&!pose.flying;
      const model=animal.model;
      render||=model.root.visible!==visible;
      model.root.visible=visible;
      if(!visible) continue;
      const showName=near<7&&(animal.kind!=='cat'||isFollower||save.records[animal.id]?.adopted);
      if(showName&&model.ready) label(animal);
      if(animal.label) {
        render||=animal.label.visible!==showName;
        animal.label.visible=showName;
      }
      if(!action&&!paused&&!isFollower) {
        const points=save.records[animal.id]?.points||0;
        if(animal.kind==='cat'&&near<3.1&&fleeing&&points<4&&now>(animal.reactionAt||0)) {
          const angle=Math.atan2(animal.z-pose.z,animal.x-pose.x);
          const point=pointAround(animal.x,animal.z,angle,4);
          if(distance(point,homeOf(animal))<habitatLimits.cat) {
            animal.goal=point;
            animal.running=true;
          }
          animal.reactionAt=now+5500;
        } else if(animal.kind==='cat'&&near<3.7&&points>=4&&now>(animal.reactionAt||0)&&!animal.goal) {
          rest(animal,points>=30?'call':'greet',now+1600);
          if(points>=30&&now>=animal.voiceAt) {
            voice('meow',animal,pose);
            animal.voiceAt=now+16000+Math.random()*16000;
          }
          animal.reactionAt=now+28000;
        } else if(!animal.goal&&animal.kind==='cat'&&now>=animal.territoryAt&&moveTerritory(animal,now)) {
          animal.next=now+5000;
        } else if(!animal.goal&&now>=animal.next) choose(animal,now);
        if(!animal.goal&&!animal.action&&animal.kind==='cat'&&near<11&&now>=animal.voiceAt) {
          animal.voiceAt=now+19000+Math.random()*26000;
          if(Math.random()<.38) {
            rest(animal,'call',now+1200);
            voice('meow',animal,pose);
          }
        }
        if(animal.goal) {
          speed=stepTowards(animal,animal.goal,dt,animal.running?2.7:animal.kind==='dog'?1.3:.92);
          if((!speed&&dt>0)||distance(animal.goal,animal)<.18) animal.goal=null;
        }
      }
      const followingRest=isFollower&&!speed&&near<3&&animal.kind==='cat';
      model.root.position.set(animal.x,animal.floor+.012,animal.z);
      model.animate(now,0,speed,action||(followingRest?'sit':undefined));
      render=true;
    }
    if(render) requestRender();
  }
  function nearby(pose) {
    return [...units.values()].filter(animal=>animal.model.ready&&distance(animal,pose)<5);
  }
  function pick(ray,pose) {
    const candidates=nearby(pose);
    for(const {object} of ray.intersectObjects(candidates.map(animal=>animal.model.root),true)) {
      let parent=object;
      while(parent.parent&&parent.parent!==group) parent=parent.parent;
      const result=candidates.find(animal=>animal.model.root===parent);
      if(result) return result;
    }
  }
  function info(animal) {
    const record=save.records[animal.id];
    const points=record?.points||0;
    const level=catLevel(points);
    return {points,level,profile:profiles.get(animal.id),nick:record?.nick||'',following:save.following===animal.id,
      adopted:record?.adopted===true,coat:CAT_COATS[animal.coat],
      current:CAT_LEVELS[level],next:CAT_LEVELS[level+1],
      favorite:level>=2?fishNames[favoriteFish[animal.coat%4]]:'',max:CAT_MAX_POINTS};
  }
  function interact(animal,action) {
    if(animal.encounter) return {error:'它们正在对峙，等一下再靠近。'};
    if(!nearby(walk.pose()).includes(animal)||walk.riding||walk.swimming||walk.passenger) {
      return {error:'走近它再互动。'};
    }
    const now=Date.now(), clock=performance.now();
    if(animal.kind==='dog') {
      if(action==='feed') {
        if(now-animal.fedAt<20000) return {error:'它刚吃过，过一会儿再喂。'};
        if(!vitals.buy('投喂'+animal.name,2)) return {error:'需要 2 校园币购买狗粮。'};
        animal.fedAt=now;
      }
      rest(animal,action==='pet'?'greet':'feed',clock+3000);
      return {message:action==='pet'?animal.name+'凑过来闻了闻。':animal.name+'开始吃东西了。'};
    }
    const setting=CAT_FEEDS[action];
    if(!setting) return {error:'这个动作不可用。'};
    const record=save.records[animal.id]||{points:0,nick:'',adopted:false,petAt:0,feedAt:0};
    const cooldownKey=action==='pet'?'petAt':'feedAt';
    const remaining=setting.cooldown-(now-record[cooldownKey]);
    if(remaining>0) return {error:'它想休息一下，'+Math.ceil(remaining/1000)+' 秒后可以再试。'};
    let gain=setting.gain;
    const favorite=favoriteFish[animal.coat%4];
    let favoriteFeed=false;
    if(action==='fish') {
      const stock=Object.entries(life.fish||{}).filter(([,item])=>item?.count>0);
      const fish=stock.find(([kind])=>kind===favorite)||stock[0];
      if(!fish) return {error:'先去精工湖钓一条鱼吧。'};
      favoriteFeed=fish[0]===favorite;
      gain=(fishPoints[fish[0]]||5)*(favoriteFeed?2:1);
      fish[1].count--;
    }
    if(setting.price&&!vitals.buy('投喂'+animal.name+' · '+setting.label,setting.price)) {
      return {error:'需要 '+setting.price+' 校园币。'};
    }
    const priorLevel=catLevel(record.points);
    const priorTitles=new Set(catTitles(save).filter(title=>title.earned).map(title=>title.id));
    const before=record.points;
    const day=Math.floor((now+8*3600000)/86400000);
    if(record.visitDay!==day) {
      record.streak=record.visitDay===day-1?(record.streak||1)+1:1;
      record.visitDay=day;
      gain+=2+Math.min(3,Math.floor((record.streak-1)/3));
    }
    record.points=Math.min(CAT_MAX_POINTS,record.points+gain);
    record[cooldownKey]=now;
    save.records[animal.id]=record;
    rest(animal,action,clock+(action==='pet'?2600:3500));
    if(action==='pet'&&clock>=(animal.petVoiceAt||0)) {
      voice('meow',animal,walk.pose());
      animal.petVoiceAt=clock+8500;
      animal.voiceAt=clock+19000;
    }
    const level=catLevel(record.points);
    if(level>priorLevel&&level>=2) reward('猫咪升档 · '+CAT_LEVELS[level].name,level>=4?9+(level-4)*6:level===3?5:2,'cat:level:'+animal.id+':'+level);
    const gift=action!=='pet'&&level>=2&&Math.random()<.20&&reward('小猫送回礼',2,'cat:gift:'+animal.id+':'+day);
    const unlocked=catTitles(save).find(title=>title.earned&&!priorTitles.has(title.id));
    persist();
    const result=record.points===before?'好感已满':'好感 +'+(record.points-before);
    return {message:result+(level>priorLevel?' · '+CAT_LEVELS[level].name:'')+
      (unlocked?' · 获得「'+unlocked.name+'」':'')+(favoriteFeed?' · 喂到了它最爱的鱼':'')+(gift?' · 收到回礼':'')};
  }
  function setCompanion(animal,action,nick) {
    const record=save.records[animal.id];
    if(!record||record.points<CAT_FOLLOW_POINTS) return '达到「亲密」才会让你带路或取名。';
    if(action==='nick') {
      record.nick=Array.from(String(nick||'').trim()).slice(0,8).join('');
      updateName(animal);
    } else if(action==='adopt') {
      if(record.points<CAT_ADOPT_POINTS) return '成为「知己」后可以领回宿舍。';
      if(!dormAt()) return '请先在「我的校园」里设置宿舍。';
      if(!dormHomeOf(animal)) return '宿舍附近暂时没有合适的位置。';
      record.adopted=true;
      record.everAdopted=true;
      if(save.following===animal.id) save.following=null;
      resetHome(animal);
    } else if(action==='release') {
      record.adopted=false;
      if(save.following===animal.id) save.following=null;
      resetHome(animal);
    } else if(action==='follow') {
      if(!record.adopted&&!nearby(walk.pose()).includes(animal)) return '先走到它身边，再叫它跟你走。';
      const previous=units.get(save.following);
      save.following=animal.id;
      animal.goal=null;
      animal.action=null;
      animal.encounter=null;
      if(previous&&previous!==animal) resetHome(previous);
    } else if(action==='stop') {
      if(save.following===animal.id) save.following=null;
      resetHome(animal);
    }
    persist();
    requestRender();
    return '';
  }
  restore();
  return {tick,nearby,pick,interact,info,setCompanion,restore,
    get units(){return [...units.values()];},
    // 图鉴用：全部猫狗名录（含后台改过的名字与活动范围），不管有没有生成到场景里
    roster:()=>[...catalogue.values()].map(spec=>({
      id:spec.id, kind:spec.kind, coat:spec.coat, area:spec.area,
      x:spec.x, z:spec.z, radius:spec.radius, placed:Boolean(spec.placed),
      name:save.records[spec.id]?.nick||profiles.get(spec.id)?.name||spec.name,
    })),
    profile:id=>profiles.get(id)||null,
    met:()=>new Set(Object.keys(save.records)),
    records:()=>[...units.values()].filter(animal=>save.records[animal.id]).map(animal=>({animal,...info(animal)})),
    title:()=>catTitles(save).find(title=>title.id===save.title&&title.earned),
    titles:()=>catTitles(save),
    wearTitle(id) {
      if(id&&!catTitles(save).some(title=>title.id===id&&title.earned)) return false;
      save.title=id;
      persist();
      return true;
    },
    listActions:animal=>animal.model.listActions(),
    async previewAction(animal,key) {
      const duration=await animal.model.showAction(key,()=>performance.now());
      if(duration) {
        rest(animal,'idle',performance.now()+duration);
        if(animal.kind==='cat'&&/^(?:[AB]_cry|Yaw)$/.test(key)) voice('meow',animal,walk.pose());
      }
      return duration;
    },
  };
}
