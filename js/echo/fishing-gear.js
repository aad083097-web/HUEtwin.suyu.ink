import * as T from 'three';
import { CAST_SECONDS, RETRIEVE_SECONDS } from './shore-cast.mjs';

const READY_ANGLE=1.51, WAIT_ANGLE=.34;
const ease=(value,start,end)=>T.MathUtils.smoothstep(value,start,end);

export function aimFishingRod(aim,hand,target,phase,elapsed) {
  aim.subVectors(target,hand).setY(0).normalize();
  let angle=WAIT_ANGLE;
  if(phase==='ready') angle=READY_ANGLE;
  else if(phase==='cast') {
    const backed=T.MathUtils.lerp(READY_ANGLE,1.98,ease(elapsed,0,.24));
    angle=T.MathUtils.lerp(backed,WAIT_ANGLE,ease(elapsed,.24,.57));
  } else if(phase==='catch'||phase==='retrieve') {
    angle=T.MathUtils.lerp(WAIT_ANGLE,READY_ANGLE,ease(elapsed,0,RETRIEVE_SECONDS));
  } else if(phase==='reel') angle+=.27*Math.sin(Math.PI*ease(elapsed,0,.72));
  return aim.multiplyScalar(Math.cos(angle)).setY(Math.sin(angle));
}

export function createFishingGear(scene,scale) {
  const gear=new T.Group();
  gear.name='垂钓鱼竿与鱼';
  gear.visible=false;
  scene.add(gear);
  const rod=new T.Group();
  rod.scale.setScalar(scale);
  gear.add(rod);
  const mesh=(geometry,color)=>new T.Mesh(geometry,new T.MeshStandardMaterial({color,roughness:.63}));
  const shaft=mesh(new T.CylinderGeometry(.010,.025,2.2,8),0x382e24);
  shaft.position.y=1.1;
  const handle=mesh(new T.CylinderGeometry(.041,.041,.32,8),0xb48552);
  handle.position.y=.12;
  const reel=mesh(new T.CylinderGeometry(.095,.095,.06,12),0x414a50);
  reel.rotation.z=Math.PI/2;reel.position.set(.09,.25,0);
  rod.add(shaft,handle,reel);
  const bait=mesh(new T.SphereGeometry(.081,8,6),0xdb7e59);
  bait.name='收放中的浮标';
  bait.scale.set(.75,1.1,.75).multiplyScalar(scale);
  gear.add(bait);
  const linePositions=new Float32Array(9);
  const lineGeometry=new T.BufferGeometry();
  lineGeometry.setAttribute('position',new T.BufferAttribute(linePositions,3));
  const line=new T.Line(lineGeometry,new T.LineBasicMaterial({color:0xf6e2af,transparent:true,opacity:.84}));
  line.frustumCulled=false;
  gear.add(line);

  const fish=new T.Group();
  fish.name='收回的鱼';
  fish.scale.setScalar(scale);
  const body=mesh(new T.SphereGeometry(1,12,8),0xb1c2be);
  body.scale.set(.135,.19,.34);
  const tail=new T.Group();
  tail.position.z=.24;
  const fin=mesh(new T.ConeGeometry(.14,.25,3),0x78887b);
  fin.rotation.x=Math.PI/2;fin.position.z=.12;
  tail.add(fin);
  fish.add(body,tail);
  for(const x of [-.083,.083]) {
    const eye=mesh(new T.SphereGeometry(.026,8,6),0x141716);
    eye.position.set(x,.052,-.25);fish.add(eye);
  }
  gear.add(fish);
  const up=new T.Vector3(0,1,0), aim=new T.Vector3(), tip=new T.Vector3(), hook=new T.Vector3();
  const retrieveStart=new T.Vector3(), stowed=new T.Vector3();
  let previous;

  function update({now,hand,target,phase,elapsed,species,active}) {
    gear.visible=Boolean(hand&&target);
    if(!gear.visible) {previous=undefined;return;}
    rod.position.copy(hand);
    aimFishingRod(aim,hand,target,phase,elapsed);
    rod.quaternion.setFromUnitVectors(up,aim);
    tip.copy(aim).multiplyScalar(2.2*scale).add(hand);
    stowed.copy(tip);
    stowed.y-=.23*scale;
    const retracting=phase==='catch'||phase==='retrieve';
    const casting=phase==='cast';
    if(retracting) {
      if(previous!==phase) retrieveStart.copy(previous&&previous!=='ready'?hook:stowed);
      const t=ease(elapsed,0,RETRIEVE_SECONDS);
      hook.copy(retrieveStart).lerp(stowed,t);
      hook.y+=Math.sin(t*Math.PI)*.48*scale;
    } else if(casting) {
      const t=ease(elapsed,.26,CAST_SECONDS);
      hook.copy(stowed).lerp(target,t);
      hook.y+=Math.sin(t*Math.PI)*.95*scale;
    } else hook.copy(active?target:stowed);
    previous=phase;
    const raised=phase==='catch'&&elapsed<RETRIEVE_SECONDS;
    if(raised) {
      fish.position.copy(hook);
      fish.rotation.set(.25*Math.sin(now*.015),.65*Math.sin(now*.013),.35);
      tail.rotation.y=Math.sin(now*.038)*.77;
      body.material.color.setHex(({carp:0xf88b43,crucian:0xb8a16c,perch:0x7d9981})[species?.id]??species?.color??0xb1c2be);
    }
    fish.visible=raised;
    bait.visible=casting||retracting;
    bait.position.copy(hook);
    if(raised) bait.position.y+=.24*scale;
    line.visible=active||casting||retracting;
    linePositions.set([tip.x,tip.y,tip.z,(tip.x+hook.x)/2,(tip.y+hook.y)/2-.24*scale,
      (tip.z+hook.z)/2,hook.x,hook.y,hook.z]);
    lineGeometry.attributes.position.needsUpdate=true;
  }
  return {update, gear};
}
