import * as T from 'three';

const TRICKS={wag:2.1,spin:1.65,bow:1.8,hop:1.15};
const REST=[
  ['idle',2,4], ['greet',2,3], ['sit',3,6], ['lie',4,8], ['sleep',6,12],
  ['wash',2,4], ['wag',2,3],
];
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const bearing=(a,b)=>Math.atan2(b.x-a.x,a.z-b.z);
const pointAt=(p,angle,radius)=>({x:p.x+Math.sin(angle)*radius,z:p.z-Math.cos(angle)*radius});

export function createCompanionDog(dog,{walk,world,group,placeActor,audio,requestRender,home}) {
  const root=dog.root;
  const projected=new T.Vector3();
  const cameraSpace=new T.Vector3();
  const trail=[];
  let spot,mode,heading=0,blockedUntil=0,nextCatchup=0;
  let restSince,restUntil=0,restAction,roamGoal,voiceAt=0,trick;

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

  function chooseRoam(p) {
    const start=Math.random()*Math.PI*2;
    for(let i=0;i<6;i++) {
      const target=pointAt(p,start+i*Math.PI/3,1.5+Math.random()*1.35);
      if(distance(target,spot)>.9&&world.canPlace(target.x,target.z)) return target;
    }
  }

  function idle(now,p) {
    if(now>=voiceAt&&!walk.inputPaused&&distance(spot,p)<7) {
      const kind=Math.random()<.37?'bark':'whine';
      const angle=T.MathUtils.degToRad(p.bearing);
      const right=(spot.x-p.x)*Math.cos(angle)+(spot.z-p.z)*Math.sin(angle);
      const gap=distance(spot,p);
      audio.dogVoice(kind,gap,T.MathUtils.clamp(right/Math.max(3,gap),-.85,.85));
      voiceAt=now+26000+Math.random()*38000;
      roamGoal=null;
      restAction='call';
      restUntil=now+1450;
    }
    if(now>=restUntil&&(!roamGoal||distance(spot,roamGoal)<.35)) {
      roamGoal=Math.random()<.48?chooseRoam(p):null;
      const [action,min,max]=REST[Math.floor(Math.random()*REST.length)];
      restAction=roamGoal?'idle':action;
      restUntil=now+(roamGoal?3500:1000*(min+Math.random()*(max-min)));
    }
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
      restSince=undefined;
      restUntil=blockedUntil=nextCatchup=0;
      restAction=roamGoal=undefined;
      voiceAt=now+7500+Math.random()*7500;
      spot=follow?(spawnBehind(p)||{x:p.x,z:p.z}):mode==='stay'?stayAt:home;
      heading=T.MathUtils.degToRad(p.bearing);
    }
    if(!spot) return;
    root.visible=true;
    if(follow&&distance(p,spot)>23&&now>=nextCatchup) {
      nextCatchup=now+320;
      const camera=viewCamera();
      camera.updateMatrixWorld();
      const recovered=outsideCamera(spot,camera)&&spawnBehind(p,camera);
      if(recovered) {
        spot=recovered;
        heading=bearing(spot,p);
        trail.length=0;
        restSince=undefined;
        blockedUntil=0;
      }
    }

    const active=trick&&now<trick.until?trick:null;
    if(!active) trick=undefined;
    let speed=0,action=active?.kind||'idle';
    if(follow&&!active) {
      if(!trail.length||distance(p,trail.at(-1))>1.15) {
        if(trail.length&&distance(p,trail.at(-1))>13) trail.length=0;
        trail.push({x:p.x,z:p.z});
        if(trail.length>6) trail.shift();
      }
      if(playerSpeed>.45||distance(p,spot)>3.4) {
        restSince=undefined;
        roamGoal=undefined;
        restUntil=0;
      } else restSince??=now;

      let target=playerSpeed>.6&&trail.length>=3?trail.at(walk.riding?-Math.min(5,trail.length):-3):p;
      let cap=walk.riding?9:6.8,stop=1.8;
      if(restSince!==undefined&&now-restSince>1400) {
        idle(now,p);
        target=roamGoal||spot;
        stop=.23;
        cap=1.3;
        action=restAction;
      }
      const gap=distance(spot,target);
      const step=gap>stop?Math.min(gap-stop,cap*dt,(gap-stop)*dt*3):0;
      if(step>.001&&now>=blockedUntil) {
        const next=pointAt(spot,bearing(spot,target),step);
        if(world.canPlace(next.x,next.z)) {
          heading+=Math.atan2(Math.sin(bearing(spot,next)-heading),Math.cos(bearing(spot,next)-heading))*Math.min(1,dt*12);
          spot=next;
          speed=step/Math.max(.002,dt);
          action=undefined;
        } else {
          roamGoal=null;
          restUntil=0;
          blockedUntil=now+230;
        }
      }
    } else if(!active) action='lie';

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
