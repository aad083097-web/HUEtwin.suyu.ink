import * as T from 'three';
import { NPCS, PLACE } from './world.mjs';
import { nameTag } from './scene.js';
import { makePackCharacter } from './packCharacter.js';

const npcModels={he:'man-cyclist',lin:'woman-casual',zhao:'woman-business',wen:'man-skate',
  xu:'man-basketball-player',lan:'woman-cyclist',song:'woman-skate',qiao:'man-lumberjack'};

const sphereGeometry = new T.SphereGeometry(1, 12, 9);
const coneGeometry = new T.ConeGeometry(1,1,5);
const material = color => new T.MeshStandardMaterial({color,roughness:.86});
const ivory=material(0xece1c8);

function mesh(parent,geometry,paint,x,y,z,dx,dy,dz) {
  const item=new T.Mesh(geometry,paint);
  item.position.set(x,y,z);item.scale.set(dx,dy,dz);parent.add(item);
  return item;
}
const ball=(parent,paint,x,y,z,dx,dy,dz)=>mesh(parent,sphereGeometry,paint,x,y,z,dx,dy,dz);
function joint(parent,x,y,z) {
  const root=new T.Group();
  root.position.set(x,y,z);parent.add(root);return root;
}
function puppy() {
  const root=new T.Group();
  const fur=material(0xc48a4b), underside=material(0xf3d6a4), nose=material(0x252525), collar=material(0x438882);
  const tag=material(0xe5b34e);
  const body=joint(root,0,.34,0);
  ball(body,fur,0,0,.034,.18,.165,.344);
  ball(body,underside,0,-.034,-.162,.144,.128,.162);
  const head=joint(body,0,.106,-.239);
  ball(head,fur,0,.055,-.024,.163,.151,.179);
  ball(head,underside,0,.004,-.147,.119,.085,.093);
  ball(head,nose,0,.023,-.225,.053,.034,.038);
  ball(head,underside,-.087,.017,-.113,.063,.069,.058);
  ball(head,underside,.087,.017,-.113,.063,.069,.058);
  for(const side of [-1,1]) {
    const ear=mesh(head,coneGeometry,fur,side*.106,.167,-.014,.071,.177,.052);
    ear.rotation.z=side*-.32;
    mesh(head,coneGeometry,underside,side*.11,.173,-.053,.044,.116,.018).rotation.z=side*-.32;
    ball(head,nose,side*.077,.078,-.159,.023,.025,.016);
    ball(head,ivory,side*.077-.005,.085,-.173,.007,.008,.004);
  }
  ball(body,collar,0,.046,-.210,.112,.136,.046);
  ball(body,tag,0,-.053,-.245,.031,.035,.018);
  const tail=joint(body,0,.049,.24);
  ball(tail,fur,0,.07,.080,.056,.072,.166).rotation.x=-.66;
  ball(tail,underside,0,.175,.143,.060,.146,.074).rotation.x=.15;
  ball(tail,underside,0,.283,.090,.054,.052,.087);
  const legs=[];
  for(const x of [-.119,.119]) for(const z of [-.178,.204]) {
    const leg=joint(root,x,.309,z);
    ball(leg,fur,0,-.119,0,.054,.149,.063);
    ball(leg,underside,0,-.267,-.019,.058,.045,.072);
    legs.push(leg);
  }
  function animate(phase,speed,dt,excited) {
    const amplitude=Math.min(.72,speed*.39);
    legs.forEach((leg,i)=>{
      const a=i===0||i===3?phase:phase+Math.PI;
      leg.rotation.x=T.MathUtils.damp(leg.rotation.x,Math.sin(a)*amplitude,13,dt);
    });
    body.position.y=.34+Math.abs(Math.sin(phase))*amplitude*.061;
    tail.rotation.y=T.MathUtils.damp(tail.rotation.y,Math.sin(phase*1.4)*(.25+excited*.5),10,dt);
    head.rotation.x=T.MathUtils.damp(head.rotation.x,excited?-.13:0,8,dt);
  }
  return {root,animate};
}
const hemisphere=()=>{
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=64;
  const ctx=canvas.getContext('2d');
  const shade=ctx.createRadialGradient(32,32,3,32,32,31);
  shade.addColorStop(0,'rgba(20,29,23,.48)');
  shade.addColorStop(1,'rgba(20,29,23,0)');
  ctx.fillStyle=shade;ctx.fillRect(0,0,64,64);
  return new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,depthWrite:false});
};
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const rand=(seed)=>{
  let z=seed;
  return ()=>{z=(Math.imul(1664525,z)+1013904223)|0;return (z>>>0)/4294967296;};
};
function castSeed(active) {
  try {
    const stored=localStorage.getItem('campus-echo-cast');
    if(stored) return Number(stored);
    const seed=crypto.getRandomValues(new Uint32Array(1))[0];
    localStorage.setItem('campus-echo-cast',String(seed));return seed;
  } catch { return active; }
}
export function createActors({scene,camera,walk,requestRender}, world, {onTalk,onPet}) {
  const group=new T.Group();
  group.name='校园回声人物';
  group.position.copy(walk.model.position);group.scale.copy(walk.model.scale);
  scene.add(group);
  const cast=rand(castSeed(Date.now()));
  const player=makePackCharacter('man-casual',{colors:{color:0x4d685b,skin:0xdca683,hair:0x30312d},style:1,backpack:true},requestRender);
  player.root.name='玩家';
  const dog=puppy();dog.root.name='小狗麦芽';dog.root.visible=false;
  const dogLabel=nameTag('麦芽');dogLabel.position.y=.95;dogLabel.scale.multiplyScalar(.28);
  dog.root.add(dogLabel);
  group.add(player.root,dog.root);
  const shadowGeometry=new T.PlaneGeometry(1,1);
  const shadowMaterial=hemisphere();
  function shadow(g,sx,sz) {
    const plane=new T.Mesh(shadowGeometry,shadowMaterial);
    plane.rotation.x=-Math.PI/2;plane.scale.set(sx,sz,1);plane.position.y=.028;
    g.add(plane);
    return plane;
  }
  const playerShadow=shadow(player.root,1.05,.84);
  shadow(dog.root,1.18,.85);
  const specials=NPCS.filter(n=>n.id!=='he').map(n=>[cast(),n]).sort(([a],[b])=>a-b).slice(0,5).map(([,n])=>n);
  const roster=[NPCS.find(n=>n.id==='he'),...specials];
  const assigned=[];
  function placeActor(actor,p,bearing) {
    const x=group.position.x+p.x*walk.scale,z=group.position.z+p.z*walk.scale;
    const s=walk.scale;
    const terrain=walk.heightAt(x,z);
    const floor=terrain===undefined?undefined:walk.physics.support(x,z,terrain+.7*s,.85*s)??terrain;
    actor.position.set(p.x,floor===undefined?.24:(floor-group.position.y)/s+.006,p.z);
    actor.rotation.y=-T.MathUtils.degToRad(bearing);
  }
  for(const npc of roster) {
    const place=PLACE[npc.place];
    let pos;
    for(let i=0;i<32&&!pos;i++) {
      const angle=(npc.id==='he'?1.22+cast()*.56:cast()*2)*Math.PI;
      const radius=(npc.id==='he'?4.6:6)+cast()*4;
      const attempt={x:place.x+radius*Math.cos(angle),z:place.z+radius*Math.sin(angle)};
      if(world.canPlace(attempt.x,attempt.z)&&assigned.every(actor=>distance(actor.pos,attempt)>3.2)) pos=attempt;
    }
    pos ||= {x:place.spot[0],z:place.spot[1]};
    const actorsWithBags=['he','lan','wen','xu'];
    const look={he:2,lin:0,zhao:3,wen:1,xu:2,lan:0,song:3,qiao:1}[npc.id];
    const actor=makePackCharacter(npcModels[npc.id],{colors:npc,style:look,backpack:actorsWithBags.includes(npc.id)},requestRender);
    actor.root.name=npc.name;
    actor.root.userData.npc=npc.id;
    const label=nameTag(npc.name);
    label.position.y=2.15;label.scale.multiplyScalar(.34);actor.root.add(label);
    shadow(actor.root,1,.7);group.add(actor.root);
    const bearing=cast()*360;
    placeActor(actor.root,pos,bearing);
    assigned.push({npc,actor,label,pos,bearing});
  }

  const chase=new T.PerspectiveCamera();
  const headingTarget=new T.Quaternion();
  const up=new T.Vector3(0,1,0);
  let facing, wasVisible=false;
  const cursor=new T.Vector2();
  const ray=new T.Raycaster();
  const snapshots=[];
  let after=false,dogPos,playerLast,petPhase=0,walkPhase=0,lastPose,touched=0,recalc=0,blockedUntil=0;
  let third=true,overview=false;
  try {
    const mode=localStorage.getItem('campus-echo-camera');
    third=mode!=='first';overview=mode==='overview';walk.mapMovement=overview;
  } catch { /* default */ }
  let input;
  function activeChase() {return (third||walk.actorFishing)&&walk.active&&!walk.riding&&!walk.flying&&!walk.actorPreview;}
  function viewCamera() {
    if(!activeChase()) {player.root.visible=false;return camera;}
    const p=lastPose||walk.pose();
    const heading=T.MathUtils.degToRad(p.bearing);
    const a=Math.sin(heading),b=Math.cos(heading),s=walk.scale;
    const origin=camera.position;
    if(walk.actorFishing) {
      const focus=world.fishingPoint();
      if(focus) {
        player.root.visible=true;
        chase.position.set(origin.x+2.6*s,origin.y+7*s,origin.z+9.4*s);
        walk.clipCamera(origin,chase.position);
        chase.lookAt(focus.x,focus.y-.2*s,focus.z);
        chase.aspect=camera.aspect;chase.fov=49;chase.near=.12;chase.far=camera.far;
        chase.updateProjectionMatrix();chase.updateMatrixWorld();
        return chase;
      }
    }
    if(overview) {
      player.root.visible=true;
      chase.position.set(origin.x,origin.y+17*s,origin.z+11.6*s);
        walk.clipCamera(origin,chase.position);
      chase.lookAt(origin.x,origin.y-.80*s,origin.z-3*s);
      chase.aspect=camera.aspect;chase.fov=chase.aspect<1?52:47;chase.near=.12;chase.far=camera.far;
      chase.updateProjectionMatrix();chase.updateMatrixWorld();
      return chase;
    }
    // 追尾镜头：镜头离地约 2.1 米（眼睛上方 0.42 米），比之前压在 2.9 米更接近 GTA 这类越肩视角，
    // 人物在画面里更大、周围草和台阶看得更清楚，也不容易一眼看到隔壁楼顶。
    const d=3.6*s;
    const sx=-a*d+b*.48*s,sz=b*d+a*.48*s,y=origin.y+.42*s;
    chase.position.set(origin.x+sx,y,origin.z+sz);
    walk.clipCamera(origin,chase.position);
    if(chase.position.distanceToSquared(origin)<(.65*s)**2) {
      player.root.visible=false;
      return camera;
    }
    player.root.visible=true;
    chase.lookAt(origin.x+a*4.2*s,origin.y+Math.sin(T.MathUtils.degToRad(p.pitch))*4.65*s-.18*s,origin.z-b*4.2*s);
    chase.aspect=camera.aspect;chase.fov=53;chase.near=.12;chase.far=camera.far;
    chase.updateProjectionMatrix();
    chase.updateMatrixWorld();
    return chase;
  }
  function setOverview(enabled) {
    overview=enabled;third=true;walk.mapMovement=enabled;
    if(enabled) walk.releaseLock();
    try {localStorage.setItem('campus-echo-camera',enabled?'overview':'third');} catch { /* active only */ }
    requestRender();
  }
  function viewToggle() {
    if(overview) {setOverview(false);return true;}
    third=!third;
    try {localStorage.setItem('campus-echo-camera',third?'third':'first');} catch { /* active only */ }
    requestRender();
    return third;
  }
  function tick(now,dt) {
    const p=walk.pose();
    const dx=playerLast?p.x-playerLast.x:0, dz=playerLast?p.z-playerLast.z:0;
    const displacement=Math.hypot(dx,dz);
    const relocated=displacement>Math.max(1.3,dt*13);
    const speed=relocated?0:Math.min(12,displacement/Math.max(.002,dt));
    const moved=!lastPose||distance(p,lastPose)>.004||Math.abs(p.bearing-lastPose.bearing)>.02||Math.abs(p.pitch-lastPose.pitch)>.04;
    playerLast=p;
    lastPose=p;
    const visible=activeChase();
    if(visible) {
      const footY=p.height-(walk.eyeHeight??1.68);
      player.root.position.set(p.x,footY,p.z);
      const cameraYaw=-T.MathUtils.degToRad(p.bearing);
      if(!wasVisible||relocated||facing===undefined||walk.actorFishing) {
        facing=cameraYaw;
        player.root.rotation.y=facing;
      }
      // 镜头不跟着转身；用碰撞求解后的移动方向更新人物朝向。
      if(speed>.35&&!walk.actorFishing) facing=Math.atan2(-dx,-dz);
      headingTarget.setFromAxisAngle(up,facing);
      if(player.root.quaternion.angleTo(headingTarget)>1e-4) {
        player.root.quaternion.rotateTowards(headingTarget,16*dt);
        requestRender(1);
      }
      walkPhase+=Math.min(10,speed)*2.7*dt;
      if(player.animate(walkPhase,speed,dt,{airborne:!walk.grounded&&walk.lift>.05,
        jump:T.MathUtils.smoothstep(walk.lift,.05,.58)})) requestRender(1);
      player.groundFeet(walk.physics,walk.grounded);

      const s=walk.scale, eye=walk.camera.position;
      const floor=walk.physics.support(eye.x,eye.z,group.position.y+(footY+.24)*s,.90*s);
      playerShadow.visible=floor!==undefined;
      if(playerShadow.visible) {
        playerShadow.position.y=((floor-group.position.y)/s-footY+.012)/player.root.scale.y;
      }
    }
    wasVisible=visible;
    if(walk.flying) {
      dog.root.visible=false;
    } else {
      const theta=T.MathUtils.degToRad(p.bearing);
      const offset={x:p.x+1.28*Math.cos(theta)+.85*Math.sin(theta),z:p.z+1.28*Math.sin(theta)-.85*Math.cos(theta)};
      if(!dogPos||distance(p,dogPos)>22) {
        dogPos=world.canPlace(offset.x,offset.z)?offset:{x:p.x,z:p.z};
        snapshots.length=0;
      }
      if(!snapshots.length||distance(p,snapshots.at(-1))>.95) {
        snapshots.push({x:p.x,z:p.z});
        if(snapshots.length>6) snapshots.shift();
      }
      let goal=offset;
      if(speed>1.2&&snapshots.length>=3) goal=snapshots[Math.max(0,snapshots.length-(walk.riding?5:3))];
      else if(distance(dogPos,p)>3.5) goal=p;
      const gap=distance(goal,dogPos);
      const velocity=Math.min(walk.riding?13:6,Math.max(0,gap-.40)*2.7);
      dog.root.visible=true;
      const excited=Number(now<touched);
      if((velocity>.05&&now>=blockedUntil)||!after||excited||moved) {
        const frac=gap?Math.min(1,velocity*dt/gap):0;
        const next={x:T.MathUtils.lerp(dogPos.x,goal.x,frac),z:T.MathUtils.lerp(dogPos.z,goal.z,frac)};
        const direction=Math.atan2(next.x-dogPos.x,dogPos.z-next.z)*180/Math.PI;
        if(world.canPlace(next.x,next.z)) {
          dogPos=next;
          const facePlayer=Math.atan2(p.x-dogPos.x,dogPos.z-p.z)*180/Math.PI;
          placeActor(dog.root,dogPos,gap>.6?direction:speed<.6?facePlayer:p.bearing);
          petPhase+=(velocity*3.3+excited*8)*dt;
          dog.animate(petPhase,velocity,dt,excited);
          requestRender();
        } else blockedUntil=now+380;
      }
    }
    after=true;
    if(moved) requestRender();
    if(walk.active&&!walk.flying) {
      for(const {actor,pos} of assigned) {
        if(distance(p,pos)<24&&actor.animate(0,0,dt)) {
          actor.groundFeet(walk.physics,true);
          requestRender(1);
        }
      }
    }
    if(now>=recalc) {
      recalc=now+120;
      for(const record of assigned) {
        const range=distance(p,record.pos);
        const show=range<20;
        if(record.label.visible!==show) {record.label.visible=show;requestRender();}
        if(range<16) {
          const bearing=Math.atan2(p.x-record.pos.x,record.pos.z-p.z);
          const angle=T.MathUtils.euclideanModulo(-bearing-record.actor.root.rotation.y+Math.PI,Math.PI*2)-Math.PI;
          if(Math.abs(angle)>.075) {record.actor.root.rotation.y+=angle*.5;requestRender();}
        } else record.actor.root.rotation.y=-T.MathUtils.degToRad(record.bearing);
      }
    }
  }
  function nearest(p) {
    return assigned.filter(a=>distance(p,a.pos)<6.3).sort((a,b)=>distance(p,a.pos)-distance(p,b.pos))[0]?.npc;
  }
  function inspectPointer(event) {
    if(walk.inputPaused||!walk.active||walk.flying||event.button!==0) return;
    if(event.type==='pointerdown') {input={x:event.clientX,y:event.clientY};return;}
    if(!input||Math.hypot(event.clientX-input.x,event.clientY-input.y)>8) return;
    input=null;
    const point=walk.pose();
    const cam=viewCamera();
    if(walk.locked) cursor.set(0,0);
    else {
      const box=walk.canvas.getBoundingClientRect();
      cursor.set((event.clientX-box.left)/box.width*2-1,1-(event.clientY-box.top)/box.height*2);
    }
    ray.setFromCamera(cursor,cam);
    const contacts=assigned.filter(record=>distance(point,record.pos)<15.0);
    for(const hit of ray.intersectObjects([...contacts.map(r=>r.actor.root),...(dog.root.visible?[dog.root]:[])],true)) {
      let root=hit.object;
      while(root.parent&&root.parent!==group) root=root.parent;
      if(root===dog.root) {onPet();return;}
      const npc=contacts.find(r=>r.actor.root===root)?.npc;
      if(npc) {onTalk(npc);return;}
    }
  }
  walk.canvas.addEventListener('pointerdown',inspectPointer);
  walk.canvas.addEventListener('pointerup',inspectPointer);
  const playWithPet=()=>{touched=performance.now()+3200;requestRender();};
  return {tick,nearest,viewCamera,viewToggle,setOverview,overview:()=>overview,third:()=>third,cast:assigned,pet:dog.root,playWithPet,player:player.root};
}
