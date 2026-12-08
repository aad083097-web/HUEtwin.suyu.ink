import * as T from 'three';
import { idleSchedule } from './dog-idle-cycle.mjs';

const TRICKS={wag:2.1,spin:1.65,bow:1.8,hop:1.15};
const REST_ACTIONS=['restSniff','sit','lie','restWag'];
// 玩家站定多久之后才开始待机动作；一次待机动作完整做 3 遍、再休息 3 秒（见 dog-idle-cycle.mjs）
const REST_INTERVAL=3000;
const FOLLOW_STOP_DISTANCE=1.9;
const FOLLOW_START_DISTANCE=2.35;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const bearing=(a,b)=>Math.atan2(b.x-a.x,a.z-b.z);
const pointAt=(p,angle,radius)=>({x:p.x+Math.sin(angle)*radius,z:p.z-Math.cos(angle)*radius});

export function createCompanionDog(dog,{walk,world,group,placeActor,audio,requestRender,home}) {
  const root=dog.root;
  const projected=new T.Vector3();
  const cameraSpace=new T.Vector3();
  const trail=[];
  let spot,mode,approaching=false,heading=0,blockedUntil=0,nextCatchup=0;
  let restAt,restUntil=0,restAction,previousRest,voiceAt=0,trick;

  function outsideCamera(point,camera) {
    const {scale}=walk;
    const x=group.position.x+point.x*scale,z=group.position.z+point.z*scale;
    const ground=walk.surfaceAt(x,z)??group.position.y;
    projected.set(x,ground+.62*scale,z);
    if(cameraSpace.copy(projected).applyMatrix4(camera.matrixWorldInverse).z>=0) return true;
    projected.project(camera);
    return Math.abs(projected.x)>1.16||Math.abs(projected.y)>1.24||projected.z>1;
  }

  function spawnBehind(p,camera) {
    const rear=T.MathUtils.degToRad(p.bearing)+Math.PI;
    camera?.updateMatrixWorld();
    for(const radius of [2.4,3.5,5.4,7.3,9.4]) {
      for(const offset of [.28,-.28,0,.62,-.62,1,-1]) {
        const point=pointAt(p,rear+offset,radius);
        if(camera&&!outsideCamera(point,camera)) continue;
        if(world.canPlace(point.x,point.z)) return point;
      }
    }
  }

  function chooseRest(now,p) {
    const gap=distance(spot,p);
    if(now>=voiceAt&&!walk.inputPaused&&gap<7) {
      const kind=Math.random()<.37?'bark':'whine';
      const angle=T.MathUtils.degToRad(p.bearing);
      const right=(spot.x-p.x)*Math.cos(angle)+(spot.z-p.z)*Math.sin(angle);
      audio.dogVoice(kind,gap,T.MathUtils.clamp(right/Math.max(3,gap),-.85,.85));
      voiceAt=now+26000+Math.random()*38000;
      return 'call';
    }
    const choices=REST_ACTIONS.filter(action=>action!==previousRest);
    return choices[Math.floor(Math.random()*choices.length)];
  }

  function tick(now,dt,p,playerSpeed,nextMode,stayAt,viewCamera) {
    if(walk.flying||nextMode==='hidden') {
      if(root.visible) requestRender();
      root.visible=false;
      mode=undefined;
      trick=undefined;
      return;
    }
    const changed=mode!==nextMode;
    mode=nextMode;
    const follow=mode==='follow';
    if(changed) {
      trail.length=0;
      approaching=false;
      restAt=undefined;
      restUntil=blockedUntil=nextCatchup=0;
      restAction=previousRest=undefined;
      voiceAt=now+7500+Math.random()*7500;
      spot=follow?(spawnBehind(p)||{x:p.x,z:p.z}):mode==='stay'?stayAt:home;
      heading=T.MathUtils.degToRad(p.bearing);
    }
    if(!spot) return;
    root.visible=true;
    const active=trick&&now<trick.until?trick:null;
    if(!active) trick=undefined;
    let resting=!active&&now<restUntil;
    // 一个待机动作要占住 3 遍片段，玩家一动必须立刻放弃，否则狗会原地定住好几秒跟不上
    if(resting&&follow&&playerSpeed>.45) {
      resting=false;
      restUntil=0;
    }
    if(follow&&!active&&!resting&&distance(p,spot)>23&&now>=nextCatchup) {
      nextCatchup=now+320;
      const camera=viewCamera();
      camera.updateMatrixWorld();
      const recovered=outsideCamera(spot,camera)&&spawnBehind(p,camera);
      if(recovered) {
        spot=recovered;
        heading=bearing(spot,p);
        trail.length=0;
        approaching=false;
        restAt=undefined;
        blockedUntil=0;
      }
    }

    let speed=0,action=active?.kind||(resting?restAction:'idle');
    if(follow&&!active&&!resting) {
      if(!trail.length||distance(p,trail.at(-1))>1.15) {
        if(trail.length&&distance(p,trail.at(-1))>13) trail.length=0;
        trail.push({x:p.x,z:p.z});
        if(trail.length>6) trail.shift();
      }

      const waypoint=playerSpeed>.6&&trail.length>=3?trail.at(walk.riding?-Math.min(5,trail.length):-3):null;
      const target=waypoint||p;
      // Trail points already lag behind the player, so use a smaller stopping radius for them.
      const stopDistance=waypoint ? .55 : FOLLOW_STOP_DISTANCE;
      const startDistance=waypoint?1:FOLLOW_START_DISTANCE;
      const gap=distance(spot,target);
      approaching=gap>(approaching?stopDistance:startDistance);
      const remaining=gap-stopDistance;
      const approachSpeed=T.MathUtils.clamp(remaining*3,.9,walk.riding?9:6.8);
      const step=approaching?Math.min(remaining,approachSpeed*dt):0;
      if(step>.001&&now>=blockedUntil) {
        const next=pointAt(spot,bearing(spot,target),step);
        if(world.canPlace(next.x,next.z)) {
          heading+=Math.atan2(Math.sin(bearing(spot,next)-heading),Math.cos(bearing(spot,next)-heading))*Math.min(1,dt*12);
          spot=next;
          speed=step/Math.max(.002,dt);
          action=undefined;
        } else blockedUntil=now+230;
      }
    }
    if(active||speed>0||(follow&&playerSpeed>.45)) restAt=undefined;
    else if(!resting) {
      restAt??=now+REST_INTERVAL;
      if(now>=restAt) {
        const kind=restAction=previousRest=chooseRest(now,p);
        // 一个动作完整做 3 遍再休息 3 秒；叫声只叫一遍，别连叫三声
        const plan=idleSchedule(dog.actionDuration?.(kind),kind==='call'?{loops:1}:undefined);
        restUntil=now+plan.actionMs;
        restAt=restUntil+plan.restMs;
        action=kind;
      }
    }

    const progress=active?T.MathUtils.clamp((now-active.start)/(active.until-active.start),0,1):0;
    const turn=active?.kind==='spin'?progress*2*Math.PI:0;
    placeActor(root,spot,T.MathUtils.radToDeg(heading+turn));
    if(active?.kind==='hop') root.position.y+=.27*Math.sin(progress*Math.PI);
    dog.animate(now,0,speed,action);
    if(distance(spot,p)<30||changed||speed>.05) requestRender(1);
  }

  return {tick,position:()=>spot,play(kind) {
    if(!TRICKS[kind]) return;
    const start=performance.now();
    trick={kind,start,until:start+TRICKS[kind]*1000};
    requestRender();
  }};
}
