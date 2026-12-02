import * as T from 'three';
import { NPCS, PLACE } from './world.mjs';
import { whereIs, shiftOf } from './schedule.mjs';
import { nameTag, WORLD_HUD_LAYER } from './scene.js';
import { makePackCharacter } from './packCharacter.js';
import { addContactShadow, SHADOW_LIFT } from './contact-shadow.js';
import { loadProfile } from './appearance.js';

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
function makeStoryMarker() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=96;
  const ink=canvas.getContext('2d');
  ink.beginPath();
  ink.moveTo(10,23);
  ink.lineTo(86,23);
  ink.lineTo(48,78);
  ink.closePath();
  ink.lineJoin='round';
  ink.lineWidth=8;
  ink.strokeStyle='#33230c';
  ink.stroke();
  ink.fillStyle='#ffdc55';
  ink.fill();
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  const marker=new T.Sprite(new T.SpriteMaterial({map:texture,transparent:true,depthWrite:false,toneMapped:false,fog:false}));
  marker.name='任务人物标记';
  marker.layers.set(WORLD_HUD_LAYER);
  marker.position.y=2.8;
  marker.scale.setScalar(.72);
  return marker;
}

const PET_TRICKS={wag:2.1,spin:1.65,bow:1.8,hop:1.55};
function puppy() {
  const root=new T.Group();
  const fur=material(0xc48a4b), underside=material(0xf3d6a4), nose=material(0x252525), collar=material(0x438882);
  const tag=material(0xe5b34e);
  const pose=joint(root,0,0,0);
  const body=joint(pose,0,.34,0);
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
    const leg=joint(pose,x,.309,z);
    ball(leg,fur,0,-.119,0,.054,.149,.063);
    ball(leg,underside,0,-.267,-.019,.058,.045,.072);
    legs.push(leg);
  }
  function animate(phase,speed,dt,action) {
    const kind=action?.kind,t=action?.progress??0;
    const ease=t*t*(3-2*t),pulse=Math.sin(Math.PI*t);
    const bow=kind==='bow'?Math.sin(Math.PI*ease)**1.4:0;
    const spin=kind==='spin';
    pose.rotation.y=spin&&t<1?ease*Math.PI*2:0;
    pose.position.y=kind==='hop'?Math.max(0,Math.sin(t*Math.PI*2))*.29*pulse:0;
    body.rotation.x=-.46*bow;
    const amplitude=spin?.43*pulse:Math.min(.72,speed*.39);
    legs.forEach((leg,i)=>{
      const a=i===0||i===3?phase:phase+Math.PI;
      leg.rotation.x=T.MathUtils.damp(leg.rotation.x,Math.sin(a)*amplitude+(i%2===0?.57:0)*bow,13,dt);
    });
    body.position.y=.34+Math.abs(Math.sin(phase))*amplitude*.061-.11*bow;
    tail.rotation.y=T.MathUtils.damp(tail.rotation.y,Math.sin(phase*1.4)*(.25+(kind ? .52*pulse : 0)),10,dt);
    head.rotation.x=T.MathUtils.damp(head.rotation.x,-.14*(kind?pulse:0)+bow*.28,8,dt);
  }
  return {root,animate};
}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export function createActors({scene,camera,walk,requestRender}, world, {onPet,onBike,onPeer,onNpc,onSelf,petData,showPet=()=>true}) {
  const group=new T.Group();
  group.name='校园回声人物';
  group.position.copy(walk.model.position);group.scale.copy(walk.model.scale);
  scene.add(group);
  const profile=loadProfile();
  let player=makePackCharacter(profile.model,{colors:{color:0x4d685b,skin:0xdca683,hair:0x30312d},style:1,backpack:true,bike:true},requestRender);
  player.root.name='玩家';
  let playerModel=profile.model;
  const punchSeconds=.53;
  let punchStarted=-Infinity;
  const firstPersonArm=new T.Group();
  firstPersonArm.name='第一人称挥拳';
  const forearm=new T.Mesh(new T.CapsuleGeometry(.048,.25,4,8),material(0xdca683));
  const fist=new T.Mesh(sphereGeometry,material(0xdca683));
  const sleeve=new T.Mesh(new T.CylinderGeometry(.066,.056,.13,10),material(0xdedfd9));
  fist.position.y=.17;fist.scale.set(.061,.073,.052);
  sleeve.position.y=-.117;
  firstPersonArm.add(forearm,fist,sleeve);
  firstPersonArm.traverse(node=>node.layers.set(WORLD_HUD_LAYER));
  firstPersonArm.scale.setScalar(walk.scale);
  firstPersonArm.visible=false;
  camera.add(firstPersonArm);
  const dog=puppy();dog.root.name='小狗麦芽';dog.root.visible=false;
  let dogLabel;
  function updatePetName() {
    if (dogLabel) {
      dogLabel.removeFromParent();
      dogLabel.material.map.dispose();
      dogLabel.material.dispose();
    }
    dogLabel=nameTag(petData.petName,{compact:true});
    dogLabel.position.y=1.08;
    dogLabel.scale.multiplyScalar(.52);
    dog.root.add(dogLabel);
    requestRender();
  }
  updatePetName();
  group.add(player.root,dog.root);
  let playerShadow=addContactShadow(player.root,1.36,1.14);
  addContactShadow(dog.root,1.15,1.22);
  const assigned=[];
  function placeActor(actor,p,bearing) {
    const x=group.position.x+p.x*walk.scale,z=group.position.z+p.z*walk.scale;
    const s=walk.scale;
    const floor=p.floor??walk.surfaceAt(x,z);
    actor.position.set(p.x,floor===undefined?.24:(floor-group.position.y)/s+.006,p.z);
    actor.rotation.y=-T.MathUtils.degToRad(bearing);
  }
  function standingAt(point) {
    const scale=walk.scale;
    const x=group.position.x+point.x*scale,z=group.position.z+point.z*scale;
    const floor=walk.walkableGround(x,z);
    if (floor===undefined) return;
    const overhead=walk.physics.support(x,z,walk.box.max.y+scale);
    if (overhead!==undefined&&overhead-floor>.65*scale) return;
    // Leave a clear approach around the actor and keep them off step edges.
    for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const edge=walk.walkableGround(x+dx*scale,z+dz*scale);
      if (edge===undefined||Math.abs(edge-floor)>.22*scale) return;
    }
    return {...point,floor};
  }
  function nearbyStand(point,available) {
    const original=standingAt(point);
    if (original&&available(original)) return original;
    for (const radius of [1,2,3.5,5.5]) for (let i=0;i<8;i++) {
      const angle=i*Math.PI/4;
      const spot=standingAt({x:point.x+Math.cos(angle)*radius,z:point.z+Math.sin(angle)*radius});
      if (spot&&available(spot)) return spot;
    }
  }
  for(const npc of NPCS) {
    const [x,z,bearing]=npc.anchor;
    const pos=nearbyStand({x,z},attempt=>assigned.every(actor=>distance(actor.pos,attempt)>3.2));
    if (!pos) continue;
    const actorsWithBags=['he','lan','wen','xu'];
    const look={he:2,lin:0,zhao:3,wen:1,xu:2,lan:0,song:3,qiao:1}[npc.id];
    const actor=makePackCharacter(npcModels[npc.id]||(['an','lu','ran'].includes(npc.id)?'woman-casual':'man-casual'),{colors:npc,style:look,backpack:actorsWithBags.includes(npc.id)},requestRender);
    actor.root.name=npc.name;
    actor.root.userData.npc=npc.id;
    const label=nameTag(npc.name,{compact:true});
    label.position.y=2.28;label.scale.multiplyScalar(.6);actor.root.add(label);
    addContactShadow(actor.root,1.24,1.04);group.add(actor.root);
    placeActor(actor.root,pos,bearing);
    assigned.push({npc,actor,label,pos,bearing});
  }

  // ---- 作息：按校园时钟换班 ----
  // 换班只在玩家走远时发生，避免当着面把人瞬移走。
  let routineKey = '', routineRetry = 0, storyPinnedId = null, lastClock = null;
  function applyRoutine(now, clock) {
    if (!clock || !Number.isFinite(clock.hours)) return;
    const key = shiftOf(clock.hours).id + '|' + (clock.weather || '');
    if (key === routineKey || now < routineRetry) return;
    const pose = walk.pose();
    let deferred = false;
    for (const record of assigned) {
      const id = record.npc.id;
      if (id === storyPinnedId) continue;
      const slot = whereIs(id, clock.hours, clock.weather);
      if (!slot) {
        if (record.actor.root.visible) {
          if (distance(pose, record.pos) < 24) { deferred = true; continue; }
          record.actor.root.visible = false;
          requestRender();
        }
        continue;
      }
      const want = { x: slot.spot[0], z: slot.spot[1], bearing: slot.bearing };
      if (distance(want, record.pos) < 2.5) {
        if (!record.actor.root.visible) { record.actor.root.visible = true; requestRender(); }
        continue;
      }
      if (distance(pose, record.pos) < 24) { deferred = true; continue; }
      const available = spot => assigned.every(other => other === record || distance(other.pos, spot) > 3.2);
      const spot = nearbyStand({ x: want.x, z: want.z }, available);
      if (!spot) { deferred = true; continue; }
      record.pos = spot;
      record.bearing = want.bearing;
      record.actor.root.visible = true;
      placeActor(record.actor.root, spot, want.bearing);
      requestRender();
    }
    if (deferred) routineRetry = now + 3200;
    else routineKey = key;
  }
  function restoreAssigned() {
    for (const record of assigned) {
      const slot = lastClock ? whereIs(record.npc.id, lastClock.hours, lastClock.weather) : { place: true };
      record.actor.root.visible = Boolean(slot) && record.npc.id !== storyPinnedId;
    }
  }

  const storyActors=new Map();
  const marker=makeStoryMarker();
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let storyActor=null, storyLocation=null;
  const storyKey=goal=>`${goal.step.who||goal.step.npc}:${goal.x}:${goal.z}`;
  function setStoryActor(goal,id,name) {
    const next=goal?storyKey(goal):null;
    if(next===storyLocation) return;
    if(storyActor) storyActor.actor.root.visible=false;
    marker.removeFromParent();
    storyPinnedId=null;
    restoreAssigned();
    storyActor=null;
    storyLocation=next;
    if(!goal||!name) {requestRender();return;}
    if(!storyActors.has(id)) {
      const npc=NPCS.find(item=>item.id===id)||{id,name,color:0x56617b,skin:0xd4a984,hair:0x363134};
      const actor=makePackCharacter(npcModels[id]||'man-casual',{colors:npc},requestRender);
      const label=nameTag(name,{compact:true});
      label.position.y=2.29;label.scale.multiplyScalar(.65);
      actor.root.name=name;actor.root.add(label);addContactShadow(actor.root,1.24,1.04);group.add(actor.root);
      storyActors.set(id,{actor,label,npc:{...npc,story:true}});
    }
    storyActor=storyActors.get(id);
    const home=assigned.find(entry=>entry.npc.id===id);
    const anchor=home?.npc.anchor;
    const atHome=anchor&&Math.hypot(anchor[0]-goal.x,anchor[1]-goal.z)<.01;
    const available=pos=>assigned.every(entry=>entry.npc.id===id||distance(entry.pos,pos)>3.2);
    storyActor.pos=atHome?home.pos:nearbyStand(goal,available);
    if (!storyActor.pos) {
      storyActor.actor.root.visible=false;
      storyActor=null;
      requestRender();
      return;
    }
    storyActor.bearing=goal.bearing??home?.bearing??180;
    placeActor(storyActor.actor.root,storyActor.pos,storyActor.bearing);
    storyActor.actor.root.visible=true;
    storyActor.actor.root.add(marker);
    for(const source of assigned) if(source.npc.id===id) source.actor.root.visible=false;
    storyPinnedId=id;
    requestRender();
  }

  const chase=new T.PerspectiveCamera();
  chase.layers.enable(WORLD_HUD_LAYER);
  const chasePivot=new T.Vector3();
  const raisedShot=new T.Vector3();
  const chaseAim=new T.Vector3();
  let chaseHeight, viewIndex=0;
  const cameraViews=['第三人称 · 远距','第三人称 · 近距','第一人称'];
  function cycleView() {
    viewIndex=(viewIndex+1)%cameraViews.length;
    playerOccluded=false;
    requestRender();
    return cameraViews[viewIndex];
  }
  const dialogueCamera=new T.PerspectiveCamera();
  dialogueCamera.layers.enable(WORLD_HUD_LAYER);
  const dialogueTarget=new T.Vector3();
  let focusActive=false,focusWeight=0;
  function focusSpeaker(id) {
    const record=id===true?storyActor:assigned.find(item=>item.npc.id===id);
    focusActive=Boolean(record?.actor.root.visible);
    if(focusActive) {
      record.actor.root.getWorldPosition(dialogueTarget);
      dialogueTarget.y+=1.48*walk.scale;
    }
    requestRender();
  }
  const headingTarget=new T.Quaternion();
  const up=new T.Vector3(0,1,0);
  let facing, wasVisible=false, playerOccluded=false, airborne=false;
  function faceInteraction(target) {
    if (!target || walk.riding || walk.passenger) return;
    const {x,z}=walk.pose();
    if (Math.hypot(target.x-x,target.z-z)>.1) facing=Math.atan2(x-target.x,z-target.z);
  }
  const cursor=new T.Vector2();
  const ray=new T.Raycaster();
  ray.layers.enable(WORLD_HUD_LAYER);
  const snapshots=[];
  let after=false,dogPos,playerLast,petPhase=0,walkPhase=0,lastPose,petTrick,recalc=0,blockedUntil=0;
  let input, previousPetMode;
  const petHome={x:PLACE.gate.spot[0],z:PLACE.gate.spot[1]};
  function activeChase() {return walk.active;}
  function viewCamera() {
    const base=roamingCamera();
    if(focusWeight<.002) return base;
    dialogueCamera.position.copy(base.position);
    dialogueCamera.lookAt(dialogueTarget);
    dialogueCamera.quaternion.slerpQuaternions(base.quaternion,dialogueCamera.quaternion,focusWeight);
    dialogueCamera.projectionMatrix.copy(base.projectionMatrix);
    dialogueCamera.projectionMatrixInverse.copy(base.projectionMatrixInverse);
    dialogueCamera.updateMatrixWorld();
    return dialogueCamera;
  }
  function roamingCamera() {
    if(!activeChase()) {player.root.visible=false;return camera;}
    const p=lastPose||walk.pose();
    const heading=T.MathUtils.degToRad(p.bearing);
    const a=Math.sin(heading),b=Math.cos(heading),s=walk.scale;
    const origin=camera.position;
    chasePivot.copy(origin).y-=.30*s;
    if(walk.actorFishing) {
      const focus=world.fishingPoint();
      if(focus) {
        player.root.visible=true;
        chase.position.set(origin.x+2.6*s,origin.y+7*s,origin.z+9.4*s);
        walk.clipCamera(chasePivot,chase.position);
        player.root.visible=chase.position.distanceToSquared(chasePivot)>(.78*s)**2;
        chase.lookAt(focus.x,focus.y-.2*s,focus.z);
        chase.aspect=camera.aspect;chase.fov=49;chase.near=.12;chase.far=camera.far;
        chase.updateProjectionMatrix();chase.updateMatrixWorld();
        return chase;
      }
    }
    if (viewIndex===2) {player.root.visible=false;return camera;}
    const near=viewIndex===1;
    // Orbit the head and aim just above it to leave more room ahead of the player.
    const pivotY=(chaseHeight??origin.y)+.43*s;
    chasePivot.set(origin.x,pivotY,origin.z);
    const farLength=(walk.passenger||walk.vehicleSpeed?7.2:walk.riding?6.3:5.7)*s;
    const armLength=farLength*(near?.66:1);
    // Shorter arm with a wider lens keeps the player at the same screen scale.
    const chaseFov=near?T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(57/2))*farLength/armLength)):57;
    const pitch=T.MathUtils.degToRad(T.MathUtils.clamp(p.pitch-12,-70,55));
    const horizontal=armLength*Math.cos(pitch);
    const sx=-a*horizontal, sz=b*horizontal;
    chase.position.set(origin.x+sx,pivotY-armLength*Math.sin(pitch),origin.z+sz);
    const fullArm=chase.position.distanceTo(chasePivot);
    walk.clipCamera(chasePivot,chase.position);
    const room=chase.position.distanceToSquared(chasePivot);
    if (room<(.95*s)**2) {
      raisedShot.set(origin.x+sx*.42,pivotY+1.25*s,origin.z+sz*.42);
      walk.clipCamera(chasePivot,raisedShot);
      if (raisedShot.distanceToSquared(chasePivot)>room) chase.position.copy(raisedShot);
    }
    const available=chase.position.distanceTo(chasePivot);
    playerOccluded=available<(playerOccluded?1.04:.76)*s;
    player.root.visible=!playerOccluded;
    const frame=Math.min(1,available/fullArm);
    chaseAim.set(origin.x,pivotY+.08*s*frame,origin.z);
    if (available>.001*s) chase.lookAt(chaseAim);
    else chase.quaternion.copy(camera.quaternion);
    chase.aspect=camera.aspect;chase.fov=chaseFov;chase.near=.12;chase.far=camera.far;
    chase.updateProjectionMatrix();
    chase.updateMatrixWorld();
    return chase;
  }
  function tick(now,dt,clock) {
    if (clock) lastClock = clock;
    applyRoutine(now, lastClock);
    const focusGoal=focusActive ? .84 : 0;
    if(Math.abs(focusWeight-focusGoal)>.001) {
      focusWeight=T.MathUtils.damp(focusWeight,focusGoal,9,dt);
      requestRender();
    }
    const p=walk.pose();
    const dx=playerLast?p.x-playerLast.x:0, dz=playerLast?p.z-playerLast.z:0;
    const displacement=Math.hypot(dx,dz);
    const relocated=displacement>Math.max(1.3,dt*13);
    const speed=relocated?0:Math.min(12,displacement/Math.max(.002,dt));
    const moved=!lastPose||distance(p,lastPose)>.004||Math.abs(p.bearing-lastPose.bearing)>.02||Math.abs(p.pitch-lastPose.pitch)>.04;
    playerLast=p;
    lastPose=p;
    const visible=activeChase();
    const phase=(now-punchStarted)/(punchSeconds*1000);
    const punch=phase<1&&!walk.riding&&!walk.passenger&&!walk.cameraMode&&!walk.inputPaused?Math.max(0,phase):undefined;
    firstPersonArm.visible=viewIndex===2&&punch!==undefined&&!walk.actorFishing;
    if (firstPersonArm.visible) {
      const reach=T.MathUtils.smoothstep(punch,.14,.42)*(1-T.MathUtils.smoothstep(punch,.48,1));
      firstPersonArm.position.set((.27-.145*reach)*walk.scale,(-.30+.12*reach)*walk.scale,(-.30-.39*reach)*walk.scale);
      firstPersonArm.rotation.set(-1.05-.48*reach,0,.23-.20*reach);
      requestRender();
    }
    if(visible) {
      const y=camera.position.y,s=walk.scale;
      const prior=chaseHeight;
      chaseHeight=!wasVisible||relocated||prior===undefined ? y :
        T.MathUtils.clamp(T.MathUtils.damp(prior,y,14,dt),y-.23*s,y+.23*s);
      if(prior!==undefined&&Math.abs(chaseHeight-prior)>.001*s) requestRender(1);
      const onSeat=walk.passenger||walk.riding;
      const pedals=world.pedalAngle();
      const footY=pedals!==undefined?(world.bikeFloor()??walk.rideFloor):walk.passenger?(walk.passengerSeatY??p.height-1.7):p.height-(walk.eyeHeight??1.68);
      player.root.position.set(p.x,footY,p.z);
      const cameraYaw=-T.MathUtils.degToRad(p.bearing);
      if(!wasVisible||relocated||facing===undefined||walk.actorFishing) {
        facing=cameraYaw;
        player.root.rotation.y=facing;
      }
      // 镜头不跟着转身；用碰撞求解后的移动方向更新人物朝向。
      if(onSeat) facing=walk.passenger?(walk.passengerYaw??cameraYaw):(walk.bikeYaw??cameraYaw);
      else if(speed>.35&&!walk.actorFishing) facing=Math.atan2(-dx,-dz);
      if (pedals!==undefined) player.root.rotation.set(world.bikePitch(),facing,world.bikeLean(),'YXZ');
      headingTarget.setFromAxisAngle(up,facing);
      if(pedals===undefined&&player.root.quaternion.angleTo(headingTarget)>1e-4) {
        if (walk.riding||walk.passenger) player.root.quaternion.copy(headingTarget);
        else player.root.quaternion.rotateTowards(headingTarget,16*dt);
        requestRender(1);
      }
      walkPhase+=Math.min(10,speed)*2.7*dt;
      airborne=!onSeat&&!walk.grounded&&walk.lift>(airborne?.07:.13);
      if(player.animate(walkPhase,onSeat?0:speed,dt,{seated:Boolean(onSeat),bike:pedals,reverse:walk.bikeReversing,
        bikeSteer:walk.bikeSteer||0,bikeLean:world.bikeLean(),bikePitch:world.bikePitch(),boost:walk.bikeBoosting,
        bikeSpeed:walk.bikeSpeed||0,
        bikeGrounded:walk.grounded && ((walk.bikeSpeed||0)<.24||walk.bikeReversing),physics:walk.physics,airborne,
        reading:walk.actorReading&&walk.grounded&&!onSeat,
        idle:!walk.actorFishing&&!walk.inputPaused&&walk.grounded&&!onSeat,punch,jump:T.MathUtils.smoothstep(walk.lift,.05,.58)})) requestRender(1);
      if (pedals===undefined) player.groundFeet(walk.physics,walk.grounded&&!onSeat);

      const eye=walk.camera.position;
      const floor=walk.physics.support(eye.x,eye.z,group.position.y+(footY+.24)*s,.90*s);
      playerShadow.visible=!onSeat&&floor!==undefined&&!walk.flying;
      if(playerShadow.visible) {
        playerShadow.position.y=((floor-group.position.y)/s-footY+SHADOW_LIFT)/player.root.scale.y;
      }
    } else chaseHeight=undefined;
    wasVisible=visible;
    const petMode=showPet()?petData.petMode:'hidden';
    const action=petTrick&&{kind:petTrick.kind,progress:T.MathUtils.clamp((now-petTrick.start)/petTrick.duration,0,1)};
    if (action?.progress===1||walk.flying||petMode==='hidden') petTrick=null;
    const modeChanged=petMode!==previousPetMode;
    previousPetMode=petMode;
    if (modeChanged && petMode==='follow') {
      dogPos=null;
      snapshots.length=0;
      blockedUntil=0;
    }
    if (walk.flying||petMode==='hidden') {
      dog.root.visible=false;
    } else if (petMode==='stay'||petMode==='home') {
      const spot=petMode==='stay'?petData.petSpot:petHome;
      if (spot) {
        dogPos=spot;
        dog.root.visible=true;
        if (modeChanged) placeActor(dog.root,spot,p.bearing);
        petPhase+=(action?11:0)*dt;
        if (modeChanged||action) {
          dog.animate(petPhase,0,dt,action);
          requestRender();
        }
      }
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
      if((velocity>.05&&now>=blockedUntil)||!after||action||moved) {
        const frac=!action&&gap?Math.min(1,velocity*dt/gap):0;
        const next={x:T.MathUtils.lerp(dogPos.x,goal.x,frac),z:T.MathUtils.lerp(dogPos.z,goal.z,frac)};
        const direction=Math.atan2(next.x-dogPos.x,dogPos.z-next.z)*180/Math.PI;
        if(world.canPlace(next.x,next.z)) {
          dogPos=next;
          const facePlayer=Math.atan2(p.x-dogPos.x,dogPos.z-p.z)*180/Math.PI;
          placeActor(dog.root,dogPos,gap>.6?direction:speed<.6?facePlayer:p.bearing);
          petPhase+=(action?11:velocity*3.3)*dt;
          dog.animate(petPhase,action?0:velocity,dt,action);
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
    if(storyActor) {
      const range=distance(p,storyActor.pos);
      const show=range<80&&!walk.flying;
      if(marker.visible!==show) {marker.visible=show;requestRender(1);}
      if(show) {
        const size=T.MathUtils.clamp(range*.045,.72,2.8);
        const height=2.58+.38*size+(reduceMotion.matches?0:Math.sin(now*.005)*.19);
        if(marker.position.y!==height||marker.scale.x!==size) {
          marker.position.y=height;
          marker.scale.setScalar(size);
          requestRender(1);
        }
      }
    }
    if(now>=recalc) {
      recalc=now+120;
      for(const record of storyActor?[...assigned,storyActor]:assigned) {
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
  const petNearby=p=>dog.root.visible&&dogPos&&distance(p,dogPos)<12;
  function nearby(p) {
    return assigned.filter(record=>record.actor.root.visible&&distance(p,record.pos)<7)
      .map(({npc,pos})=>({npc,pos}));
  }
  function inspectPointer(event) {
    if(walk.inputPaused||walk.cameraMode||walk.passenger||!walk.active||walk.flying||event.button!==0) return;
    if(event.type==='pointerdown') {
      input??={id:event.pointerId,x:event.clientX,y:event.clientY,locked:Boolean(walk.locked),travel:0};return;
    }
    const press=input;
    if(press?.id!==event.pointerId) return;
    input=null;
    if(press.travel>8||Math.hypot(event.clientX-press.x,event.clientY-press.y)>8) return;
    inspectTap(event,press.locked);
  }
  function inspectTap(event,locked=false) {
    if(walk.inputPaused||walk.cameraMode||walk.passenger||!walk.active||walk.flying) return;
    const point=walk.pose();
    const cam=viewCamera();
    if(locked) cursor.set(0,0);
    else {
      const box=walk.canvas.getBoundingClientRect();
      cursor.set((event.clientX-box.left)/box.width*2-1,1-(event.clientY-box.top)/box.height*2);
    }
    ray.setFromCamera(cursor,cam);
    const roster=storyActor?[...assigned,storyActor]:assigned;
    const contacts=roster.filter(record=>record.actor.root.visible&&distance(point,record.pos)<7);
    for(const hit of ray.intersectObjects([...contacts.map(r=>r.actor.root),...(petNearby(point)?[dog.root]:[])],true)) {
      let root=hit.object;
      while(root.parent&&root.parent!==group) root=root.parent;
      if(root===dog.root) {onPet();return;}
      const npc=contacts.find(r=>r.actor.root===root)?.npc;
      if(npc) {onNpc?.(npc);return;}
    }
    if (!walk.riding&&onPeer?.(ray)) return;
    if (!walk.riding&&onBike(ray.ray,point)) return;
    if (event.pointerType==='touch'&&player.root.visible&&ray.intersectObject(player.root,true).length) {
      onSelf?.();
      return;
    }
    if (!walk.riding&&!walk.actorFishing&&performance.now()-punchStarted>punchSeconds*1000) {
      punchStarted=performance.now();
      requestRender();
    }
  }
  document.addEventListener('mousemove',event=>{
    if (input) input.travel+=Math.hypot(event.movementX,event.movementY);
  });
  for(const type of ['pointercancel','lostpointercapture','pointerup']) {
    window.addEventListener(type,event=>{if(input?.id===event.pointerId) input=null;});
  }
  walk.canvas.addEventListener('pointerdown',inspectPointer);
  walk.canvas.addEventListener('pointerup',inspectPointer);
  const playWithPet=(kind='wag')=>{
    if (!PET_TRICKS[kind]) return;
    petTrick={kind,start:performance.now(),duration:PET_TRICKS[kind]*1000};
    requestRender();
  };
  // 换形象：只换玩家自己，NPC 和在线玩家各用各的
  function setAppearance(model) {
    if (!model || model === playerModel) return;
    const old = player.root;
    const next = makePackCharacter(model, {colors:{color:0x4d685b,skin:0xdca683,hair:0x30312d},style:1,backpack:true,bike:true}, requestRender);
    next.root.name = '玩家';
    next.root.position.copy(old.position);
    next.root.quaternion.copy(old.quaternion);
    next.root.visible = old.visible;
    group.add(next.root);
    old.removeFromParent();
    playerShadow?.removeFromParent();
    playerShadow = addContactShadow(next.root, 1.36, 1.14);
    player = next;
    playerModel = model;
    requestRender();
  }

  return {tick,nearby,inspectTap,setStoryActor,focusSpeaker,faceInteraction,viewCamera,cycleView,cast:assigned,pet:dog.root,setAppearance,appearance:()=>playerModel,
    petSpot:()=>dogPos&&{...dogPos},canPet:()=>petData.petMode!=='hidden'&&petNearby(walk.pose()),updatePetName,playWithPet,storySpot:goal=>goal&&storyLocation===storyKey(goal)?storyActor?.pos:undefined,get player(){return player.root;}};
}
