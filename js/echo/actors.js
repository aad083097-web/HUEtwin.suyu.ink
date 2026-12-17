import { SCOOTER_RIG } from '../ride-tuning.mjs';
import * as T from 'three';
import { NPCS, PLACE } from './world.mjs';
import { whereIs, shiftOf } from './schedule.mjs';
import { nameTag, WORLD_HUD_LAYER } from './scene.js';
import { makePackCharacter } from './packCharacter.js';
import { releaseWorldLabel, setWorldLabelLines, setWorldLabelSubColor } from './screen-labels.js';
import { addContactShadow, SHADOW_LIFT } from './contact-shadow.js';
import { tierOf, npcSkipEvery } from '../quality-tiers.mjs';
import { loadProfile } from './appearance.js';
import { ANIMAL_SIZE_MULTIPLIER, makeCampusAnimal } from './campus-animal-model.js';
import { createSwimEffects } from './swim-effects.js';
import { DEVELOPING_CAST } from './developing-data.mjs';
import { addDevelopingAccessory } from './developing-set.js';
import { createCompanionDog } from './companion-dog.js';
import { createPlacedNpcRoutes } from './campus-npc-route.js';
import { localVehicleMode, buildAnimateOptions } from './avatar-pose.mjs';
import { loadJluStudentTemplate, JluStudent } from './jlu-student.js?v=20261217-jlu7';
import { rideScanState } from './jlu-ride-ui.js?v=20261217-jlu7';

const npcModels={he:'man-cyclist',lin:'woman-casual',zhao:'woman-business',wen:'man-skate',
  xu:'man-basketball-player',lan:'woman-cyclist',song:'woman-skate',qiao:'man-lumberjack'};

const sphereGeometry = new T.SphereGeometry(1, 12, 9);
const material = color => new T.MeshStandardMaterial({color,roughness:.86});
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

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
// 有名字的剧情 NPC 也换成 JLU 学生模型：旧打包人模只保留动画/交互逻辑并隐藏，
// 视觉交给同一份 assets/jlu/npc/jlu-student.glb，与路上人流保持统一画风。
const jluNpcTemplate=loadJluStudentTemplate(new URL('../../assets/jlu/npc/jlu-student.glb',import.meta.url).href).catch(error=>{console.warn('[JLU NPC] 模型加载失败',error);return null;});
let jluNpcTemplateReady=null;
const pendingJluSwaps=[];
function swapToJlu(actor,look){
  if(!jluNpcTemplateReady) return false;
  if(actor.jluVisual) return true;
  actor.root.traverse(o=>{if(o.isMesh||o.isSkinnedMesh)o.visible=false;});
  const student=new JluStudent(jluNpcTemplateReady,{look:look||0,scale:.95,name:'JLU 学生'});
  student.root.position.y=.006;
  actor.root.add(student.root);
  actor.jluVisual=student;
  addContactShadow(actor.root,1.24,1.04);
  return true;
}
jluNpcTemplate.then(template=>{
  jluNpcTemplateReady=template;
  if(!template) return;
  for(const item of pendingJluSwaps.splice(0)) swapToJlu(item.actor,item.look);
});
function registerJluSwap(actor,look){
  if(!swapToJlu(actor,look)) pendingJluSwaps.push({actor,look});
}
export function createActors({scene,camera,walk,requestRender,audio,content,obstacles,performance}, world, {onPet,onBike,onPeer,onNpc,onAnimal,petData}) {
  const group=new T.Group();
  group.name='校园回声人物';
  group.position.copy(walk.model.position);group.scale.copy(walk.model.scale);
  scene.add(group);
  const swimEffects=createSwimEffects({scene,scale:walk.scale,requestRender,audio});
  let strokePhase=0, tread=0;
  const profile=loadProfile();
  let player=makePackCharacter(profile.model,{colors:{color:0x4d685b,skin:0xdca683,hair:0x30312d},style:1,backpack:true,bike:true},requestRender);
  player.root.name='玩家';
  let playerModel=profile.model;
  // 头顶名牌：昵称一行、称号小字跟在下面（换形象、改名、换称号都会重刷）
  let headLabel=null, headName='', headTitle='', headColor='';
  function paintHeadLabel() {
    if(!headName && !headTitle) {
      if(headLabel) {
        headLabel.removeFromParent();
        releaseWorldLabel(headLabel);
        headLabel=null;
        requestRender();
      }
      return;
    }
    if(headLabel) {
      setWorldLabelLines(headLabel, headName, headTitle);
      setWorldLabelSubColor(headLabel, headColor);
      requestRender();
      return;
    }
    headLabel=nameTag(headName,{compact:true,textOnly:true,sub:headTitle,className:'is-head',sizeScale:.72,lines:true});
    setWorldLabelSubColor(headLabel, headColor);
    headLabel.position.y=1.82;
    player.root.add(headLabel);
    requestRender();
  }
  function setHeadLabel(name, title, color) {
    headName=String(name||'').trim().slice(0,10);
    headTitle=String(title||'').trim().slice(0,12);
    headColor=String(color||'').trim();
    paintHeadLabel();
  }
  // 只换称号时不用再传一遍名字（名字始终取最新的资料，改完昵称也能跟上）
  function setCatTitle(text, color) { setHeadLabel(loadProfile().name, text, color); }
  const punchSeconds=.53;
  let punchStarted=-Infinity;
  const fishingHand=new T.Vector3();
  function attack() {
    const now=performance.now();
    if(walk.riding||walk.passenger||walk.actorFishing||walk.swimming||walk.inputPaused||
       now-punchStarted<punchSeconds*1000) return false;
    punchStarted=now;
    requestRender();
    return true;
  }
  const firstPersonArm=new T.Group();
  firstPersonArm.name='第一人称挥拳';
  const forearm=new T.Mesh(new T.CapsuleGeometry(.048,.25,4,8),material(0xdca683));
  const fist=new T.Mesh(sphereGeometry,material(0xdca683));
  const sleeve=new T.Mesh(new T.CylinderGeometry(.066,.056,.13,10),material(0xdedfd9));
  fist.position.y=.17;fist.scale.set(.061,.073,.052);
  sleeve.position.y=-.117;
  const fpPhone=new T.Mesh(new T.BoxGeometry(.064,.12,.011),new T.MeshBasicMaterial({color:0xd6ecff}));
  fpPhone.position.set(.015,.235,.07);fpPhone.rotation.set(-.92,0,.08);fpPhone.visible=false;
  firstPersonArm.add(forearm,fist,sleeve,fpPhone);
  firstPersonArm.traverse(node=>node.layers.set(WORLD_HUD_LAYER));
  firstPersonArm.scale.setScalar(walk.scale);
  firstPersonArm.visible=false;
  camera.add(firstPersonArm);
  const dog=makeCampusAnimal('dog',0,{companion:true,requestRender});dog.root.name='小狗麦芽';dog.root.visible=false;
  let dogLabel;
  function updatePetName() {
    if (dogLabel) {
      dogLabel.removeFromParent();
      releaseWorldLabel(dogLabel);
    }
    dogLabel=nameTag(petData.petName,{compact:true});
    dogLabel.position.y=1.08*ANIMAL_SIZE_MULTIPLIER;
    dogLabel.scale.multiplyScalar(.44);
    dog.root.add(dogLabel);
    requestRender();
  }
  updatePetName();
  group.add(player.root,dog.root);
  let playerShadow=addContactShadow(player.root,1.36,1.14);
  addContactShadow(dog.root,1.15*ANIMAL_SIZE_MULTIPLIER,1.22*ANIMAL_SIZE_MULTIPLIER);
  const assigned=[];
  let nextNpcPrepare=0, nextGroundFeet=0;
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
    const actor=makePackCharacter(npcModels[npc.id]||(['an','lu','ran'].includes(npc.id)?'woman-casual':'man-casual'),{colors:npc,style:look,backpack:actorsWithBags.includes(npc.id),deferred:true},requestRender);
    actor.root.name=npc.name;
    actor.root.userData.npc=npc.id;
    registerJluSwap(actor,look);
    const label=nameTag(npc.name,{compact:true});
    label.position.y=2.28;label.scale.multiplyScalar(.6);actor.root.add(label);
    addContactShadow(actor.root,1.24,1.04);group.add(actor.root);
    placeActor(actor.root,pos,bearing);
    assigned.push({npc,actor,label,pos,bearing});
  }

  // ---- 管理端投放的 NPC：沿巡逻路线走动（不参与剧情/对话） ----
  // 旧版管理端投放 NPC 的打包人模已移除，由 JLU 校园人流（jlu-crowd.js）接管路上行人。
  const placedNpcs=createPlacedNpcRoutes({group,walk,requestRender,placements:[],obstacles,getMode:()=>performance?.mode});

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
  const storyKey=goal=>`${goal.set??''}:${goal.step.who||goal.step.npc}:${goal.x}:${goal.z}`;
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
    const role=goal.set?DEVELOPING_CAST[id]:null;
    const actorId=role?'developing:'+id:id;
    if(!storyActors.has(actorId)) {
      const defaults={id:actorId,name,place:goal.place,color:0x56617b,skin:0xd4a984,hair:0x363134};
      const npc=role?{...defaults,...role,developingRole:id}:NPCS.find(item=>item.id===id)||defaults;
      const actor=makePackCharacter(role?.model||npcModels[id]||'man-casual',{
        colors:npc,pack:role?'developing':'campus',
      },requestRender);
      const label=nameTag(name,{compact:true});
      label.position.y=2.29;label.scale.multiplyScalar(.65);
      actor.root.name=name;
      registerJluSwap(actor,Object.keys(npcModels).indexOf(id));
      if(role) {
        actor.root.userData.developingRole=id;
        addDevelopingAccessory(actor.root,id);
      }
      actor.root.add(label);addContactShadow(actor.root,1.24,1.04);group.add(actor.root);
      storyActors.set(actorId,{actor,label,npc:{...npc,story:true}});
    }
    storyActor=storyActors.get(actorId);
    const home=role?undefined:assigned.find(entry=>entry.npc.id===id);
    const anchor=home?.npc?.anchor;
    const atHome=anchor&&Math.hypot(anchor[0]-goal.x,anchor[1]-goal.z)<.01;
    const available=pos=>assigned.every(entry=>entry.npc.id===actorId||distance(entry.pos,pos)>3.2);
    storyActor.pos=atHome?home.pos:nearbyStand(goal.escortFrom??goal,available);
    storyActor.escort=goal.escortFrom?goal:null;
    storyActor.escortPhase=0;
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
    // A story appearance has its own model and position, even for a familiar name.
    storyPinnedId=id;
    for(const source of assigned) if(source.npc.id===storyPinnedId) source.actor.root.visible=false;
    requestRender();
  }

  const chase=new T.PerspectiveCamera();
  chase.layers.enable(WORLD_HUD_LAYER);
  const firstPerson=new T.PerspectiveCamera();
  let firstPersonFov=camera.fov;
  const chasePivot=new T.Vector3();
  const sitClipStart=new T.Vector3();
  const raisedShot=new T.Vector3();
  const neckAnchor=new T.Vector3();
  const chaseAim=new T.Vector3();
  let chaseHeight, viewIndex=0;
  const cameraViews=['第三人称 · 远距','第三人称 · 近距','第一人称'];
  function cycleView() {
    viewIndex=(viewIndex+1)%cameraViews.length;
    playerOccluded=false;
    requestRender();
    return cameraViews[viewIndex];
  }
  walk.canvas.addEventListener('wheel',event=>{
    if(viewIndex!==2||!walk.active||walk.cameraMode||walk.inputPaused||walk.actorFishing||
      event.ctrlKey||event.defaultPrevented) return;
    const pixels=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?180:1);
    if(!pixels) return;
    event.preventDefault();
    firstPersonFov=T.MathUtils.clamp(firstPersonFov+T.MathUtils.clamp(pixels,-120,120)*.045,30,65);
    requestRender();
  },{passive:false});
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
  let playerLast,walkPhase=0,lastPose,recalc=0,input;
  const companion=createCompanionDog(dog,{
    walk,world,group,placeActor,audio,requestRender,
    home:{x:PLACE.gate.spot[0],z:PLACE.gate.spot[1]},
  });
  function activeChase() {return walk.active;}
  // 图书馆北侧石子铺装主路面中心折线（仅主车行道宽 12m 产生颠簸，踏上两侧灰色人行道立即平稳）
  const COBBLE_ROAD_PTS = [
    [-254, 192], [-148, 115], [-125, 112], [152, 113], [172, 119], [248, 177], [292, 180.5],
  ];
  function isOnCobbleRoad(x, z) {
    if (x < -261 || x > 299 || z < 104 || z > 200) return false;
    for (let i = 0; i < COBBLE_ROAD_PTS.length - 1; i++) {
      const [x0, z0] = COBBLE_ROAD_PTS[i], [x1, z1] = COBBLE_ROAD_PTS[i + 1];
      const dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / l2)) : 0;
      const px = x0 + t * dx, pz = z0 + t * dz;
      if ((x - px) ** 2 + (z - pz) ** 2 <= 6.2 * 6.2) return true;
    }
    return false;
  }
  let cobbleTravel = 0, cobbleBump = 0, cobblePitch = 0;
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
  // 室内（宿舍）用的相机外框：clipCamera 是 Rapier 球体扫掠，拐角和窗洞边沿偶尔会漏，
  // 漏一次相机就跑到墙外、看到楼体内部（穿模）。这里再按房间 AABB 硬夹一层。
  function clampCamera(p) {
    const b=walk.cameraBounds;
    if (!b) return p;
    p.x=T.MathUtils.clamp(p.x,b.min.x,b.max.x);
    p.y=T.MathUtils.clamp(p.y,b.min.y,b.max.y);
    p.z=T.MathUtils.clamp(p.z,b.min.z,b.max.z);
    return p;
  }
  function roamingCamera() {
    if(!activeChase()) {player.root.visible=false;player.setFirstPerson(false);return camera;}
    const p=lastPose||walk.pose();
    const heading=T.MathUtils.degToRad(p.bearing);
    const a=Math.sin(heading),b=Math.cos(heading),s=walk.scale;
    const origin=camera.position;
    chasePivot.copy(origin).y-=.30*s;
    if (viewIndex===2&&!walk.actorFishing&&!walk.sitting) {
      const cycling=world.pedalAngle()!==undefined;
      // 骑车 / 坐车 / 开车都算「驾驶状态」：视角要更低、半径更大，不然会顶在车把和车厢上
      const driven=Boolean(cycling||walk.riding||walk.cartCabin||walk.passenger||walk.vehicleSpeed);
      const showBody=!walk.flying&&!walk.swimming&&!walk.cameraMode;
      // 视角转到身体背后时把自己的模型整体藏掉：那个角度会直接看到后脑勺和脖子内壁
      const bodyYaw=-heading;
      const behind=Math.cos(walk.rotation.y-bodyYaw)<-.15;
      player.root.visible=showBody&&!behind;
      // 第一人称一律裁掉头和脖子（否则相机会钻进头部看到内壁）
      player.setFirstPerson(showBody);
      // 以脖子为圆心、固定半径转动：相机永远在脖子前上方，转视角不会穿进身体里
      // 相机绕脖子转，半径随俯仰变化：
      // 平视/抬头时把相机往前推，避开门帘一样的兜帽内壁；低头时收回到脖子附近，
      // 这样能看到自己的胸口和身体，而不是永远只看到地面。
      const pitch=walk.rotation.x;
      const downness=T.MathUtils.clamp(-pitch/1.15,0,1);
      const radius=(driven?.26:.30)*(1-.86*downness)*s;
      const neckHeight=driven?1.38:1.54;
      neckAnchor.set(0,neckHeight,0);
      player.root.localToWorld(neckAnchor);
      firstPerson.position.copy(neckAnchor);
      firstPerson.position.y+=(.06-.05*downness+cobbleBump)*s;
      firstPerson.position.x-=Math.sin(walk.rotation.y)*radius;
      firstPerson.position.z-=Math.cos(walk.rotation.y)*radius;
      walk.clipCamera(neckAnchor,firstPerson.position);
      firstPerson.rotation.set(
        T.MathUtils.clamp(walk.rotation.x-(driven?.10:.05)+cobblePitch,-1.40,1.42),
        walk.rotation.y,0,'YXZ');
      firstPerson.layers.mask=camera.layers.mask;
      const fov=cycling||walk.cartCabin?T.MathUtils.clamp(firstPersonFov+19,57,79):firstPersonFov;
      const near=showBody?Math.min(camera.near,.055*s):camera.near;
      if(firstPerson.fov!==fov||firstPerson.aspect!==camera.aspect||
        firstPerson.near!==near||firstPerson.far!==camera.far) {
        firstPerson.fov=fov;
        firstPerson.aspect=camera.aspect;
        firstPerson.near=near;
        firstPerson.far=camera.far;
        firstPerson.updateProjectionMatrix();
      }
      firstPerson.updateMatrixWorld();
      return firstPerson;
    }
    player.setFirstPerson(false);
    const near=viewIndex===1&&!walk.actorFishing&&!walk.sitting;
    // Orbit the head and aim just above it to leave more room ahead of the player.
    const pivotY=(chaseHeight??origin.y)+(walk.sitting?.58:.43)*s + cobbleBump * s * .85;
    chasePivot.set(origin.x,pivotY,origin.z);
    const farLength=(walk.passenger||walk.vehicleSpeed?7.2:walk.riding?6.3:walk.sitting?5.4:walk.actorFishing?8:5.7)*s*(walk.cameraArm??1);
    const armLength=farLength*(near?.66:1);
    // Shorter arm with a wider lens keeps the player at the same screen scale.
    const chaseFov=near?T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(57/2))*farLength/armLength)):57;
    const pitch=T.MathUtils.degToRad(T.MathUtils.clamp(p.pitch-12,-70,55));
    const horizontal=armLength*Math.cos(pitch);
    const sx=-a*horizontal, sz=b*horizontal;
    chase.position.set(origin.x+sx,pivotY-armLength*Math.sin(pitch)+cobbleBump*s*.35,origin.z+sz);
    const fullArm=chase.position.distanceTo(chasePivot);
    if (walk.sitting&&fullArm>1.65*s) {
      // 坐姿时避开身下长椅/桌凳自身的碰撞盒，避免镜头被椅子靠背顶进第一人称桌面里
      sitClipStart.copy(chasePivot).lerp(chase.position,Math.min(.42,(1.6*s)/fullArm));
      walk.clipCamera(sitClipStart,chase.position);
    } else {
      walk.clipCamera(chasePivot,chase.position);
    }
    clampCamera(chase.position);
    const room=chase.position.distanceToSquared(chasePivot);
    if (!walk.sitting&&room<(.95*s)**2) {
      raisedShot.set(origin.x+sx*.42,pivotY+1.25*s,origin.z+sz*.42);
      walk.clipCamera(chasePivot,raisedShot);
      clampCamera(raisedShot);
      if (raisedShot.distanceToSquared(chasePivot)>room) chase.position.copy(raisedShot);
    }
    const available=chase.position.distanceTo(chasePivot);
    playerOccluded=!walk.sitting&&available<(playerOccluded?1.04:.76)*s;
    player.root.visible=!playerOccluded||Boolean(walk.sitting);
    const frame=Math.min(1,available/fullArm);
    chaseAim.set(origin.x,pivotY+.08*s*frame,origin.z);
    if (available>.001*s) chase.lookAt(chaseAim);
    else chase.quaternion.copy(camera.quaternion);
    chase.aspect=camera.aspect;chase.fov=chaseFov;chase.near=.12;chase.far=camera.far;
    chase.updateProjectionMatrix();
    chase.updateMatrixWorld();
    return chase;
  }
  let tickFrame = 0;
  function tick(now,dt,clock,externalCamera) {
    tickFrame++;
    if (clock) lastClock = clock;
    // 第一人称看不到自己身体，头顶名牌也跟着收起来
    if (headLabel) headLabel.visible = viewIndex !== 2 || Boolean(walk.sitting);
    applyRoutine(now, lastClock);
    const focusGoal=focusActive ? .84 : 0;
    if(Math.abs(focusWeight-focusGoal)>.001) {
      focusWeight=T.MathUtils.damp(focusWeight,focusGoal,9,dt);
      requestRender();
    }
    const p=walk.pose();
    if (now>=nextNpcPrepare) {
      nextNpcPrepare=now+120;
      let candidate, range=110;
      for (const record of assigned) {
        if (record.preparing||!record.actor.root.visible) continue;
        const gap=distance(p,record.pos);
        if (gap<range) {candidate=record;range=gap;}
      }
      if (candidate) {
        candidate.preparing=true;
        void candidate.actor.prepare();
      }
    }
    const dx=playerLast?p.x-playerLast.x:0, dz=playerLast?p.z-playerLast.z:0;
    const displacement=Math.hypot(dx,dz);
    const relocated=displacement>Math.max(1.3,dt*13);
    const speed=relocated?0:Math.min(12,displacement/Math.max(.002,dt));
    const water=walk.waterMotion;
    if(water?.surface!==undefined) strokePhase+=dt*(speed>.22?2.8+speed*1.4:3.1);
    const treadGoal=walk.swimming?1-T.MathUtils.smoothstep(speed,.17,.7):0;
    tread=relocated?treadGoal:T.MathUtils.damp(tread,treadGoal,9,dt);
    swimEffects.update(dt,water,camera.position,speed,strokePhase,speed>.22?Math.atan2(-dx,-dz):-p.bearing*Math.PI/180);
    const onCobble = walk.grounded && !walk.flying && !walk.swimming && !walk.boating && !walk.sitting && !water && isOnCobbleRoad(p.x, p.z);
    if (onCobble && speed > .20 && !relocated) {
      cobbleTravel += displacement;
      const wave = .55 * Math.sin(cobbleTravel * 14.5) + .30 * Math.sin(cobbleTravel * 27.3 + 1.1) + .15 * Math.sin(cobbleTravel * 43.0 + 2.4);
      const paceGain = T.MathUtils.smoothstep(speed, .20, 2.2);
      const motionScale = reduceMotion.matches ? .25 : 1;
      const amp = (walk.riding ? .068 : .042) * paceGain * motionScale;
      cobbleBump = T.MathUtils.damp(cobbleBump, wave * amp, 22, dt);
      cobblePitch = T.MathUtils.damp(cobblePitch, wave * (walk.riding ? .016 : .009) * paceGain * motionScale, 20, dt);
      requestRender(1);
    } else if (Math.abs(cobbleBump) > 1e-4 || Math.abs(cobblePitch) > 1e-4) {
      cobbleBump = T.MathUtils.damp(cobbleBump, 0, 14, dt);
      cobblePitch = T.MathUtils.damp(cobblePitch, 0, 14, dt);
      if (Math.abs(cobbleBump) < 1e-4) cobbleBump = 0;
      if (Math.abs(cobblePitch) < 1e-4) cobblePitch = 0;
      requestRender(1);
    }
    const moved=!lastPose||distance(p,lastPose)>.004||Math.abs(p.bearing-lastPose.bearing)>.02||Math.abs(p.pitch-lastPose.pitch)>.04;
    playerLast=p;
    lastPose=p;
    const visible=activeChase();
    const phase=(now-punchStarted)/(punchSeconds*1000);
    const punch=phase<1&&!walk.riding&&!walk.passenger&&!walk.boating&&!walk.swimming&&!walk.cameraMode&&!walk.inputPaused?Math.max(0,phase):undefined;
    const scanState=rideScanState();
    const scan=scanState.active&&!walk.riding&&!walk.passenger&&!walk.boating&&!walk.swimming&&!walk.cameraMode?scanState.progress:undefined;
    firstPersonArm.visible=viewIndex===2&&(punch!==undefined||scan!==undefined)&&!walk.actorFishing;
    if (firstPersonArm.visible) {
      if (scan!==undefined) {
        const up=T.MathUtils.smoothstep(scan,0,.16)*(1-T.MathUtils.smoothstep(scan,.82,1));
        firstPersonArm.position.set((.19+.016*Math.sin(scan*26))*walk.scale,(-.33+.05*up)*walk.scale,(-.42-.02*up)*walk.scale);
        firstPersonArm.rotation.set(-1.02-.14*up,.08,.18);
        fpPhone.visible=up>.08;fpPhone.rotation.y=.07*Math.sin(scan*22);
      } else {
        fpPhone.visible=false;
        const reach=T.MathUtils.smoothstep(punch,.14,.42)*(1-T.MathUtils.smoothstep(punch,.48,1));
        firstPersonArm.position.set((.27-.145*reach)*walk.scale,(-.30+.12*reach)*walk.scale,(-.30-.39*reach)*walk.scale);
        firstPersonArm.rotation.set(-1.05-.48*reach,0,.23-.20*reach);
      }
      requestRender();
    }
    if(visible) {
      const y=camera.position.y,s=walk.scale;
      const prior=chaseHeight;
      chaseHeight=!wasVisible||relocated||prior===undefined ? y :
        T.MathUtils.clamp(T.MathUtils.damp(prior,y,14,dt),y-.23*s,y+.23*s);
      if(prior!==undefined&&Math.abs(chaseHeight-prior)>.001*s) requestRender(1);
      const cart=walk.cartCabin;
      const onSeat=walk.passenger||walk.riding||walk.boating||walk.sitting;
      const pedals=world.pedalAngle();
      const eyeHeight=walk.eyeHeight??1.68;
      const footY=walk.boating||walk.sitting?(walk.floor-group.position.y)/s:pedals!==undefined?(world.bikeFloor()??walk.rideFloor):walk.passenger?(walk.passengerSeatY??p.height-1.7):p.height-eyeHeight;
      const buoyancy=water?water.blend*tread*(1.05+.025*Math.sin(strokePhase*2)):0;
      if(cart) player.root.position.copy(cart.seat);
      else player.root.position.set(p.x,footY-buoyancy+cobbleBump,p.z);
      const cameraYaw=-T.MathUtils.degToRad(p.bearing);
      if(!wasVisible||relocated||facing===undefined||walk.actorFishing) {
        const target=walk.actorFishing?world.fishingPoint():null;
        facing=target?Math.atan2(walk.camera.position.x-target.x,walk.camera.position.z-target.z):cameraYaw;
        player.root.rotation.y=facing;
      }
      // 镜头不跟着转身；用碰撞求解后的移动方向更新人物朝向。
      if(walk.passenger||walk.riding) facing=walk.passenger?(walk.passengerYaw??cameraYaw):(walk.bikeYaw??cameraYaw);
      else if(walk.boating&&!walk.actorFishing) facing=walk.boatYaw;
      else if(walk.sitting) facing=walk.seatYaw??cameraYaw;
      else if(viewIndex===2&&!walk.actorFishing&&!walk.swimming) facing=cameraYaw;
      else if(speed>.35&&!walk.actorFishing) facing=Math.atan2(-dx,-dz);
      if (pedals!==undefined) player.root.rotation.set(world.bikePitch()+cobblePitch*1.6,facing,world.bikeLean(),'YXZ');
      headingTarget.setFromAxisAngle(up,facing);
      if(pedals===undefined&&player.root.quaternion.angleTo(headingTarget)>1e-4) {
        if (walk.riding||walk.passenger||walk.sitting||walk.boating&&!walk.actorFishing||viewIndex===2&&!walk.actorFishing&&!walk.swimming) {
          player.root.quaternion.copy(headingTarget);
        }
        else player.root.quaternion.rotateTowards(headingTarget,16*dt);
        requestRender(1);
      }
      walkPhase+=Math.min(10,speed)*2.7*dt;
      airborne=!onSeat&&!walk.swimming&&!walk.grounded&&walk.lift>(airborne?.07:.13);
      const fishing=world.fishingPose(now);
      const { moveSpeed, options: animOpts } = buildAnimateOptions({
        mode: localVehicleMode(walk),
        speed,
        fishing,
        swim: water&&{blend:water.blend,phase:strokePhase,tread},
        airborne,
        jump: T.MathUtils.smoothstep(walk.lift,.05,.58),
        crouch: walk.crouching?1:0,
        boatSeat: walk.boatSeat,
        benchSeat: walk.sitting ? { height: walk.benchSeatHeight ?? .44 } : null,
        steering: cart?.grips,
        wheelTurn: cart?.wheelTurn||0,
        bike: pedals,
        scooterRig: walk.electricBike?SCOOTER_RIG:null,
        reverse: !walk.electricBike&&walk.bikeReversing,
        bikeSteer: walk.bikeSteer||0,
        bikeLean: world.bikeLean(),
        bikePitch: world.bikePitch(),
        boost: !walk.electricBike&&walk.bikeBoosting,
        bikeSpeed: walk.bikeSpeed||0,
        bikeGrounded: walk.grounded && ((walk.bikeSpeed||0)<.24||walk.bikeReversing),
        physics: walk.physics,
        reading: walk.actorReading&&walk.grounded&&speed<.1,
        firstPersonOnFoot: viewIndex===2&&punch===undefined&&scan===undefined,
        idle: !walk.actorFishing&&!walk.inputPaused&&walk.grounded&&!onSeat&&scan===undefined,
        punch,
        scan,
      });
      if(player.animate(walkPhase,moveSpeed,dt,animOpts)) requestRender(1);
      if (pedals===undefined&&!walk.boating&&!walk.sitting) {
        const planted=walk.grounded&&!onSeat&&!water;
        if (!planted||!wasVisible||moved||now>=nextGroundFeet) {
          player.groundFeet(walk.physics,planted);
          nextGroundFeet=now+34;
        }
      }
      world.tickFishing(now,fishing?player.handPosition(fishingHand):null);

      const eye=walk.camera.position;
      const floor=walk.physics.support(eye.x,eye.z,group.position.y+(footY+.24)*s,.90*s);
      playerShadow.visible=!onSeat&&floor!==undefined&&!walk.flying&&!walk.swimming;
      if(playerShadow.visible) {
        playerShadow.position.y=((floor-group.position.y)/s-footY+SHADOW_LIFT)/player.root.scale.y;
      }
    } else chaseHeight=undefined;
    wasVisible=visible;
    companion.tick(now,dt,p,speed,petData.petMode,petData.petSpot,()=>externalCamera||viewCamera());
    if(moved) requestRender();
    if(walk.active&&!walk.flying) {
      const tier = tierOf(performance?.mode);
      for(const {actor,pos} of assigned) {
        if(!actor.root.visible) continue;
        const gap = distance(p,pos);
        if(gap>=24 || (npcSkipEvery(tier,gap)>1 && tickFrame % npcSkipEvery(tier,gap)!==0)) continue;
        if(actor.animate(0,0,dt)) {
          actor.groundFeet(walk.physics,true);
          requestRender(1);
        }
        actor.jluVisual?.pose('walk',0,0,0,0,0,now*.001);
      }
    }
    placedNpcs.tick(now,dt,p);
    if(storyActor) {
      const {actor,escort,pos}=storyActor;
      if(escort) {
        const left=distance(pos,escort), playerGap=distance(p,pos);
        let pace=0;
        if(dt>0&&!walk.inputPaused&&!walk.riding&&playerGap<12&&distance(p,escort)<left+1&&left>.35) {
          const heading=Math.atan2(escort.x-pos.x,pos.z-escort.z);
          const stride=Math.min(left,1.65*dt);
          const step=[0,.75,-.75].map(turn=>{
            const bearing=heading+turn;
            const x=pos.x+Math.sin(bearing)*stride,z=pos.z-Math.cos(bearing)*stride;
            const floor=walk.walkableGround(group.position.x+x*walk.scale,group.position.z+z*walk.scale);
            return {x,z,floor,bearing};
          }).find(point=>point.floor!==undefined&&Math.abs(point.floor-pos.floor)<.24*walk.scale);
          if(step) {
            pace=stride/dt;
            storyActor.pos=step;
            storyActor.escortPhase+=pace*2.7*dt;
            placeActor(actor.root,step,T.MathUtils.radToDeg(step.bearing));
            requestRender(1);
          }
        }
        if(actor.animate(storyActor.escortPhase,pace,dt)) {
          actor.groundFeet(walk.physics,true);
          requestRender(1);
        }
        actor.jluVisual?.pose(pace>0?'walk':'walk',0,storyActor.escortPhase,pace,0,0,now*.001);
      }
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
        if(record.escort&&distance(record.pos,record.escort)>1.5) continue;
        if(range<16) {
          const bearing=Math.atan2(p.x-record.pos.x,record.pos.z-p.z);
          const angle=T.MathUtils.euclideanModulo(-bearing-record.actor.root.rotation.y+Math.PI,Math.PI*2)-Math.PI;
          if(Math.abs(angle)>.075) {record.actor.root.rotation.y+=angle*.5;requestRender();}
        } else record.actor.root.rotation.y=-T.MathUtils.degToRad(record.bearing);
      }
    }
  }
  const petNearby=p=>{
    const spot=companion.position();
    return dog.root.visible&&spot&&distance(p,spot)<12;
  };
  function npcPosition(id) {
    if(storyActor?.actor.root.visible&&storyActor.npc.id===id) return storyActor.pos;
    return assigned.find(record=>record.npc.id===id&&record.actor.root.visible)?.pos;
  }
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
      if(root===dog.root&&!hit.object.isSprite) {onPet();return;}
      const npc=contacts.find(r=>r.actor.root===root)?.npc;
      if(npc) {onNpc?.(npc);return;}
    }
    if (!walk.riding&&onPeer?.(ray)) return;
    if (!walk.riding&&onAnimal?.(ray)) return;
    if (!walk.riding&&onBike(ray.ray,point)) return;
  }
  document.addEventListener('mousemove',event=>{
    if (input) input.travel+=Math.hypot(event.movementX,event.movementY);
  });
  for(const type of ['pointercancel','lostpointercapture','pointerup']) {
    window.addEventListener(type,event=>{if(input?.id===event.pointerId) input=null;});
  }
  walk.canvas.addEventListener('pointerdown',inspectPointer);
  walk.canvas.addEventListener('pointerup',inspectPointer);
  // 换形象：只换玩家自己，NPC 和在线玩家各用各的
  function setAppearance(model) {
    if (!model || model === playerModel) return;
    const old = player.root;
    const next = makePackCharacter(model, {colors:{color:0x4d685b,skin:0xdca683,hair:0x30312d},style:1,backpack:true,bike:true}, requestRender);
    next.root.name = '玩家';
    next.root.position.copy(old.position);
    next.root.quaternion.copy(old.quaternion);
    next.root.visible = old.visible;
    if(headLabel) next.root.add(headLabel);
    group.add(next.root);
    player.disposeFirstPerson();
    old.removeFromParent();
    playerShadow?.removeFromParent();
    playerShadow = addContactShadow(next.root, 1.36, 1.14);
    player = next;
    playerModel = model;
    requestRender();
  }

  return {tick,nearby,npcPosition,inspectTap,attack,setHeadLabel,setCatTitle,setStoryActor,focusSpeaker,faceInteraction,viewCamera,cycleView,isFirstPerson:()=>viewIndex===2,cast:assigned,pet:dog.root,setAppearance,appearance:()=>playerModel,
    placedNpcs,
    petSpot:()=>companion.position()&&{...companion.position()},petClip:()=>dog.clip,canPet:()=>petData.petMode!=='hidden'&&petNearby(walk.pose()),updatePetName,playWithPet:companion.play,storySpot:goal=>goal&&storyLocation===storyKey(goal)?storyActor?.pos:undefined,get player(){return player.root;}};
}
