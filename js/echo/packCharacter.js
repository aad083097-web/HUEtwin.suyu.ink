import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { makeCharacter } from './character.js';
import { aimFishingRod } from './fishing-gear.js';
import { CAST_SECONDS, RETRIEVE_SECONDS } from './shore-cast.mjs';
import {
  BIKE_SEAT_Z, BIKE_SEAT_TOP, CRANK_Y, CRANK_Z, PEDAL_RADIUS, PEDAL_SIDE, PEDAL_THICKNESS,
  STEER_PIVOT_Z, GRIP_SIDE, GRIP_Y, GRIP_Z,
} from '../ride-tuning.mjs';

const libraries=new Map();
const packs={
  campus:new URL('../../assets/characters/campus-people.glb',import.meta.url),
  developing:new URL('../../assets/characters/developing-cast.glb',import.meta.url),
};
function load(pack) {
  if(!libraries.has(pack)) libraries.set(pack,new GLTFLoader().loadAsync(packs[pack].href));
  return libraries.get(pack);
}
// 手从前上方入水、向下压、向后推，再从侧上方回到前方。坐标以肩为原点。
const swimStroke=new T.CatmullRomCurve3([
  new T.Vector3(.20,.48,-.78), new T.Vector3(.27,-.48,-.80),
  new T.Vector3(.31,-.82,-.23), new T.Vector3(.32,-.59,.56),
  new T.Vector3(.50,.30,.54), new T.Vector3(.51,.74,-.13),
],true);

export function makePackCharacter(model, {colors,style,backpack,bike=false,pack='campus',deferred=false}, requestRender) {
  const root=new T.Group();
  const visual=new T.Group();
  root.add(visual);
  let mixer,clips,current,mesh,soles,fallback,legs,arms,spine,neck,head,measured=false,restOffset=0,reverseBlend=0;
  let originalGeometry, riderGeometry, hideHead=false, fingers;
  let rideBase,shoeRest,riding=false,lastBikePose=[],pace=0,standBlend=0,boostBlend=0;
  let idleTime=0,idleWeight=0,idleOverlay=false,idleBones;
  let rideIdle=0, rideIdleBlend=0, reversePhase=0, reverseWalk=0;
  const punchTarget=new T.Vector3();
  const scanA=new T.Vector3(), scanB=new T.Vector3();
  let scanPhone=null, scanScreenMat=null;
  const rodAim=new T.Vector3();
  const swimmingHand=new T.Vector3(), treadingHand=new T.Vector3(), shoulder=new T.Vector3();
  const playing=new Map();
  const contact=new T.Vector3(), scale=new T.Vector3();
  let preparation;
  function prepare() {
    preparation ??= load(pack).then(({scene,animations})=>{
      const figure=clone(scene);
      mesh=figure.getObjectByName(model);
      if(!mesh?.isSkinnedMesh) throw Error(`缺少人物模型：${model}`);
      const others=[];
      figure.traverse(node=>{if(node.isMesh&&node!==mesh) others.push(node);});
      others.forEach(node=>node.removeFromParent());
      // 素材正面朝 +Z，校园角色的正面朝 −Z。
      figure.rotation.y=Math.PI;
      figure.scale.setScalar(.95);
      figure.updateMatrixWorld(true);
      const attr=mesh.geometry.attributes.position;
      soles=[];
      for(let i=0;i<attr.count;i++) {
        mesh.getVertexPosition(i,contact).applyMatrix4(mesh.matrixWorld);
        if(contact.y<.028) soles.push(i);
      }
      legs=['L','R'].map(side=>['Hip','Knee','Ankle'].map(name=>
        figure.getObjectByName(name+'_'+side)));
      arms=['L','R'].map(side=>['Shoulder','Elbow','Wrist'].map(name=>
        figure.getObjectByName(name+'_'+side)));
      fingers=['L','R'].map(side=>['Index','Middle','Ring','Pinky','Thumb'].map(name=>
        [1,2,3].map(joint=>figure.getObjectByName(name+'Finger'+joint+'_'+side))));
      spine=figure.getObjectByName('Spine1_M');
      neck=figure.getObjectByName('Neck_M');
      head=figure.getObjectByName('Head_M');
      originalGeometry=mesh.geometry;
      idleBones=[spine,neck,head,...arms.flat(),...legs.flat()].filter(Boolean).map(bone=>({bone,rotation:bone.quaternion.clone()}));
      mesh.frustumCulled=false;
      visual.add(figure);
      mixer=new T.AnimationMixer(figure);
      clips=Object.fromEntries(animations.map(clip=>[clip.name,clip]));
      animate(0,0,0);
      rideBase=mesh.skeleton.bones.map(bone=>({
        bone, position:bone.position.clone(), rotation:bone.quaternion.clone(), scale:bone.scale.clone(),
      }));
      // 使用待机首帧找出鞋底，避免替换网格后 NPC 悬在地面上方。
      updateSkin();
      shoeRest=measureShoes();
      const floor=lowestSole();
      const size=root.getWorldScale(scale).y;
      if(Number.isFinite(floor)&&size) {
        root.getWorldPosition(contact);
        visual.position.y=restOffset=(contact.y-floor)/size;
      }
      measured=true;
      root.userData.modelAsset=mesh.name;
      setFirstPerson(hideHead);
      requestRender();
    }).catch(error=>{
      console.warn('[校园回声] 人物素材加载失败，使用备用模型',error);
      visual.clear();mixer=null;visual.position.y=0;
      fallback=makeCharacter(colors,style,{backpack});
      visual.add(fallback.root);
      setFirstPerson(hideHead);
      requestRender();
    });
    return preparation;
  }
  if (!deferred) void prepare();

  function setFirstPerson(active) {
    hideHead=active;
    if(fallback) {
      const fallbackHead=fallback.root.getObjectByName('头部');
      if(fallbackHead) fallbackHead.visible=!active;
    }
    if(!measured||!head) return;
    if(!active) {
      mesh.geometry=originalGeometry;
      return;
    }
    if(!riderGeometry) {
      const headBones=new Set();
      head.traverse(bone=>headBones.add(mesh.skeleton.bones.indexOf(bone)));
      if(neck) headBones.add(mesh.skeleton.bones.indexOf(neck));
      const {position,skinIndex,skinWeight}=originalGeometry.attributes;
      const boneIds=new T.Vector4(), weights=new T.Vector4();
      const masked=new Uint8Array(position.count);
      for(let i=0;i<position.count;i++) {
        boneIds.fromBufferAttribute(skinIndex,i);
        weights.fromBufferAttribute(skinWeight,i);
        let weight=0;
        for(let j=0;j<4;j++) {
          if(headBones.has(boneIds.getComponent(j))) weight+=weights.getComponent(j);
        }
        masked[i]=weight>.48;
      }
      const source=originalGeometry.index;
      const groups=originalGeometry.groups;
      const ranges=groups.length?groups:[{start:0,count:source?.count??position.count,materialIndex:0}];
      const kept=[];
      riderGeometry=originalGeometry.clone();
      riderGeometry.clearGroups();
      for(const range of ranges) {
        const start=kept.length;
        for(let i=range.start;i+2<range.start+range.count;i+=3) {
          const a=source?source.getX(i):i, b=source?source.getX(i+1):i+1, c=source?source.getX(i+2):i+2;
          if(!masked[a]&&!masked[b]&&!masked[c]) kept.push(a,b,c);
        }
        if(groups.length&&kept.length>start) riderGeometry.addGroup(start,kept.length-start,range.materialIndex);
      }
      riderGeometry.setIndex(kept);
    }
    mesh.geometry=riderGeometry;
  }

  function updateSkin() {
    // SkinnedMesh 在 updateMatrixWorld 中刷新 bindMatrixInverse；只调用 updateWorldMatrix 不够。
    visual.updateWorldMatrix(true,false);
    visual.updateMatrixWorld(true);
  }

  function measureShoes() {
    const body=root.getWorldQuaternion(new T.Quaternion()).invert();
    const measurements=legs.map(chain=>{
      const ankle=chain[2];
      if (!ankle) return null;
      const ankleLocal=root.worldToLocal(ankle.getWorldPosition(new T.Vector3()));
      return {ankle,ankleLocal,side:Math.sign(ankleLocal.x),
        rotation:ankle.getWorldQuaternion(new T.Quaternion()).premultiply(body),
        bottom:new T.Vector3(),toe:new T.Vector3(), soleProfile:new Map(), count:0,low:Infinity};
    });
    for (const i of soles) {
      mesh.getVertexPosition(i,contact).applyMatrix4(mesh.matrixWorld);
      root.worldToLocal(contact);
      const shoe=measurements.find(v=>v&&v.side===Math.sign(contact.x));
      if (!shoe) continue;
      if (!shoe.count || contact.z < shoe.toe.z) shoe.toe.copy(contact);
      shoe.bottom.add(contact);shoe.low=Math.min(shoe.low,contact.y);shoe.count++;
    }
    if (bike) measureSoleProfiles(measurements);
    return measurements.map(shoe=>{
      if (!shoe) return null;
      const bottom=shoe.count?shoe.bottom.divideScalar(shoe.count):shoe.ankleLocal.clone().add(new T.Vector3(0,-.08,-.035));
      if (Number.isFinite(shoe.low)) bottom.y=shoe.low;
      return {ankle:shoe.ankle,side:shoe.side,rotation:shoe.rotation,
        soleProfile:[...shoe.soleProfile.values()],toe:shoe.ankleLocal.clone().sub(shoe.count?shoe.toe:bottom),offset:shoe.ankleLocal.sub(bottom)};
    });
  }

  function measureSoleProfiles(measurements) {
    const {skinIndex,skinWeight}=mesh.geometry.attributes;
    const shoeBones=measurements.map(shoe=>{
      const indices=new Set();
      shoe?.ankle.traverse(bone=>indices.add(mesh.skeleton.bones.indexOf(bone)));
      return indices;
    });
    const indices=new T.Vector4(), weights=new T.Vector4();
    for (let i=0;i<skinIndex.count;i++) {
      indices.fromBufferAttribute(skinIndex,i);
      weights.fromBufferAttribute(skinWeight,i);
      for (let side=0;side<shoeBones.length;side++) {
        let weight=0;
        for (let j=0;j<4;j++) if (shoeBones[side].has(indices.getComponent(j))) weight+=weights.getComponent(j);
        if (weight<.7) continue;
        const shoe=measurements[side];
        root.worldToLocal(mesh.getVertexPosition(i,contact).applyMatrix4(mesh.matrixWorld));
        contact.sub(shoe.ankleLocal);
        const key=Math.round(contact.z*65);
        const prior=shoe.soleProfile.get(key);
        if (!prior||contact.y<prior.y) shoe.soleProfile.set(key,{index:i,y:contact.y,z:contact.z});
      }
    }
  }

  function lowestSole() {
    let floor=Infinity;
    for(const i of soles) {
      mesh.getVertexPosition(i,contact).applyMatrix4(mesh.matrixWorld);
      floor=Math.min(floor,contact.y);
    }
    return floor;
  }

  const joint=new T.Vector3(), limb=new T.Vector3(), direction=new T.Vector3();
  const facing=new T.Quaternion(), parentFacing=new T.Quaternion(), delta=new T.Quaternion();
  function aimBone(bone, tip, y, z) {
    bone.getWorldPosition(joint);tip.getWorldPosition(limb);
    limb.sub(joint).normalize();
    direction.set(0,y,z).normalize().applyQuaternion(facing);
    delta.setFromUnitVectors(limb,direction);
    bone.parent.getWorldQuaternion(parentFacing);
    delta.premultiply(parentFacing.clone().invert()).multiply(parentFacing);
    bone.quaternion.premultiply(delta);
    bone.updateWorldMatrix(false,true);
  }
  function seatedPose(steering,wheelTurn,benchSeat) {
    if (benchSeat) {
      visual.position.set(0, restOffset, 0);
      root.updateWorldMatrix(true, true);
      root.getWorldQuaternion(facing);
      if (legs[0][0] && legs[1][0]) {
        legs[0][0].getWorldPosition(start); legs[1][0].getWorldPosition(end);
        root.worldToLocal(local.copy(start).lerp(end, .5));
        // 让臀部精准落在长椅木座板表面，消除站姿髋部高度引起的悬浮感
        visual.position.y += benchSeat.height + .08 - local.y;
        visual.position.z = -local.z;
        root.updateWorldMatrix(true, true);
      }
    } else {
      root.updateWorldMatrix(true,true);
      root.getWorldQuaternion(facing);
    }
    for(const [hip,knee,ankle] of legs) {
      if(!hip||!knee||!ankle) continue;
      aimBone(hip,knee,-.20,-1);
      aimBone(knee,ankle,-1,.12);
    }
    // steering 有两种形态：电瓶车/驾驶位是 grips 坐标数组；接驳车后排没有方向盘，
    // avatar-pose 会退化成布尔 true —— 以前直接按数组取 steering[i] 就每帧抛异常，
    // 异常吞掉整帧渲染，画面卡死。这里只认坐标数组，没有就手搭在腿上。
    const grips = Array.isArray(steering) ? steering : null;
    for (let i=0;i<arms.length;i++) {
      const side=i===0?-1:1;
      const grip=grips?.[i];
      if (grip) {
        reach(arms[i],grip,direction.set(side*.48,-1,0));
        if(wheelTurn!==undefined) gripWrist(i,side,0,wheelTurn);
      } else {
        reach(arms[i],root.localToWorld(local.set(side*.20,.60,-.30)),direction.set(side*.34,-1,.22));
      }
    }
  }
  const start=new T.Vector3(), middle=new T.Vector3(), end=new T.Vector3();
  const axis=new T.Vector3(), pole=new T.Vector3(), local=new T.Vector3();
  const target=new T.Vector3(), elbow=new T.Vector3(), directionX=new T.Vector3(1,0,0), directionY=new T.Vector3(0,1,0);
  function pointBone(bone, tip, goal) {
    bone.getWorldPosition(joint);
    tip.getWorldPosition(limb);
    limb.sub(joint).normalize();
    direction.copy(goal).sub(joint).normalize();
    delta.setFromUnitVectors(limb,direction);
    bone.parent.getWorldQuaternion(parentFacing);
    delta.premultiply(parentFacing.clone().invert()).multiply(parentFacing);
    bone.quaternion.premultiply(delta);
    bone.updateWorldMatrix(false,true);
  }
  function reach([base,hinge,tip], goal, bend) {
    if (!base||!hinge||!tip||!goal) return;
    base.getWorldPosition(start);
    hinge.getWorldPosition(middle);
    tip.getWorldPosition(end);
    const upper=start.distanceTo(middle), lower=middle.distanceTo(end);
    axis.copy(goal).sub(start);
    const length=axis.length();
    if (length<1e-6 || upper<1e-6 || lower<1e-6) return;
    axis.divideScalar(length);
    const distance=T.MathUtils.clamp(length,Math.abs(upper-lower)+upper*.001,(upper+lower)*.999);
    pole.copy(bend).applyQuaternion(facing);
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    const along=(upper*upper+distance*distance-lower*lower)/(2*distance);
    const arc=Math.sqrt(Math.max(0,upper*upper-along*along));
    elbow.copy(start).addScaledVector(axis,along).addScaledVector(pole,arc);
    target.copy(start).addScaledVector(axis,distance);
    pointBone(base,hinge,elbow);
    pointBone(hinge,tip,target);
  }
  function rotateFromRider(bone,axis,angle) {
    if (!bone||!angle) return;
    bone.parent.getWorldQuaternion(parentFacing).invert();
    direction.copy(axis).applyQuaternion(facing).applyQuaternion(parentFacing);
    delta.setFromAxisAngle(direction,angle);
    bone.quaternion.premultiply(delta);
    bone.updateWorldMatrix(false,true);
  }
  function restoreRideBase() {
    for (const {bone,position,rotation,scale} of rideBase) {
      bone.position.copy(position);
      bone.quaternion.copy(rotation);
      bone.scale.copy(scale);
    }
  }
  const floorPoint=new T.Vector3(), steeringAxis=new T.Vector3(0,1,0), rollAxis=new T.Vector3(0,0,1);
  const shoePitch=new T.Quaternion(), shoeLevel=new T.Quaternion(), groundOffset=new T.Vector3();
  const yawOnly=new T.Quaternion(), inverseFacing=new T.Quaternion(), groundFacing=new T.Quaternion();
  const rotateFoot=new T.Vector3(), riderEuler=new T.Euler(0,0,0,'YXZ');
  function orientShoe(shoe) {
    shoe.ankle.parent.getWorldQuaternion(parentFacing).invert();
    shoe.ankle.quaternion.copy(parentFacing).multiply(shoeLevel).multiply(shoe.rotation);
    shoe.ankle.updateWorldMatrix(false,true);
  }
  const gripBasis=new T.Matrix4(), gripRotation=new T.Quaternion(), barRotation=new T.Quaternion();
  const palmAxis=new T.Vector3(), acrossPalm=new T.Vector3(-1,0,0), palmNormal=new T.Vector3();
  function gripWrist(index,side,steering,roll=0) {
    const wrist=arms[index][2];
    if(!wrist) return;
    palmAxis.set(0,0,-side);
    palmNormal.crossVectors(palmAxis,acrossPalm);
    gripRotation.setFromRotationMatrix(gripBasis.makeBasis(palmAxis,acrossPalm,palmNormal));
    barRotation.setFromAxisAngle(roll?rollAxis:steeringAxis,roll||steering);
    gripRotation.premultiply(barRotation).premultiply(facing);
    wrist.parent.getWorldQuaternion(parentFacing).invert();
    wrist.quaternion.copy(gripRotation.premultiply(parentFacing));
    for(const [digit,chain] of (fingers[index]||[]).entries()) {
      for(const [joint,bone] of chain.entries()) bone?.rotateY(digit===4?.24:[.45,.74,.39][joint]);
    }
    wrist.updateWorldMatrix(false,true);
  }
  function pedalPose(pose) {
    const angle=pose.bike, scooter=pose.scooter;
    visual.position.set(0,restOffset,0);
    root.updateWorldMatrix(true,true);
    root.getWorldQuaternion(facing);
    if (legs[0][0]&&legs[1][0]) {
      legs[0][0].getWorldPosition(start);legs[1][0].getWorldPosition(end);
      local.copy(start).lerp(end,.5);
      root.worldToLocal(local);
      // Both hip joints stay above the saddle in the bicycle's coordinate system.
      visual.position.y+=(scooter?.seatY??BIKE_SEAT_TOP)+.103-local.y;
      visual.position.x=-local.x;
      visual.position.z=(scooter?.seatZ??BIKE_SEAT_Z)-.05-local.z;
      root.updateWorldMatrix(true,true);
    }
    riderEuler.setFromQuaternion(facing);
    yawOnly.setFromAxisAngle(directionY,riderEuler.y);
    inverseFacing.copy(facing).invert();
    rotateFromRider(spine,directionX,(scooter?-.18:-.43)-.26*boostBlend+.17*reverseBlend+.10*standBlend);
    rotateFromRider(spine,rollAxis,pose.bikeLean*.24);
    rotateFromRider(head,directionX,.12*boostBlend);
    rotateFromRider(spine,directionY,-.22*reverseBlend);
    rotateFromRider(neck,directionY,-.74*reverseBlend);
    rotateFromRider(head,directionY,-.92*reverseBlend);
    const look=Math.sin(rideIdle*1.19)*rideIdleBlend;
    rotateFromRider(neck,directionY,look*.09);
    rotateFromRider(head,directionY,look*.17);
    rotateFromRider(head,directionX,Math.sin(rideIdle*.84)*rideIdleBlend*.055);
    for (let i=0;i<2;i++) {
      const shoe=shoeRest[i];
      const side=shoe?.side||(i===0?-1:1);
      if (shoe) {
        const y=side*PEDAL_RADIUS*Math.cos(angle), z=side*PEDAL_RADIUS*Math.sin(angle);
        local.set(side*PEDAL_SIDE,CRANK_Y+y+PEDAL_THICKNESS/2+.004,CRANK_Z+z);
        shoeLevel.copy(facing);
        if (scooter) local.set(side*scooter.footX,scooter.footY,scooter.footZ);
        const footDown=side>0&&!scooter?standBlend:0;
        const cycle=reversePhase%1;
        const swing=Math.max(0,(cycle-.64)/.36);
        const push=cycle<.64 ? 1-2*T.MathUtils.smoothstep(cycle,0,.64) : 2*T.MathUtils.smoothstep(swing,0,1)-1;
        const toeAngle=-.58+.20*reverseWalk*Math.sin(swing*Math.PI);
        groundOffset.copy(shoe.offset);
        let contactHeight;
        if (footDown>.001) {
          floorPoint.set(.23,0,BIKE_SEAT_Z-.04+push*.21*reverseWalk);
          root.localToWorld(floorPoint);
          const size=root.getWorldScale(scale).y;
          const ground=pose.physics?.support(floorPoint.x,floorPoint.z,floorPoint.y+.50*size,1.1*size);
          if (ground!==undefined) {
            // The exported rounded toe's skin sits above its collision contact.
            contactHeight=ground+(-.031+Math.sin(swing*Math.PI)*.095*reverseWalk)*size;
            floorPoint.y=contactHeight;
          }
          root.worldToLocal(floorPoint);
          local.lerp(floorPoint,footDown);
          shoePitch.setFromAxisAngle(directionX,toeAngle);
          // Plant the toe against the world floor; the rider and bicycle may be leaning.
          rotateFoot.copy(shoe.toe).applyQuaternion(shoePitch);
          if (shoe.soleProfile.length) {
            const cos=Math.cos(toeAngle),sin=Math.sin(toeAngle);
            let lowest=Infinity;
            for (const {y,z} of shoe.soleProfile) lowest=Math.min(lowest,y*cos-z*sin);
            rotateFoot.y=-lowest;
          }
          rotateFoot.applyQuaternion(yawOnly).applyQuaternion(inverseFacing);
          groundOffset.lerp(rotateFoot,footDown);
          shoeLevel.slerp(groundFacing.copy(yawOnly).multiply(shoePitch),footDown);
        }
        local.add(groundOffset);
        const foot=root.localToWorld(local);
        reach(legs[i],foot,direction.set(side*.12,0,-1));
        orientShoe(shoe);
        if (contactHeight!==undefined && shoe.soleProfile.length) {
          // A few weighted vertices let the actual shoe surface, including its rounded toe, touch the floor.
          updateSkin();
          let low=Infinity;
          for (const {index} of shoe.soleProfile) {
            mesh.getVertexPosition(index,contact).applyMatrix4(mesh.matrixWorld);
            low=Math.min(low,contact.y);
          }
          foot.y+=(contactHeight-low)*footDown;
          reach(legs[i],foot,direction.set(side*.12,0,-1));
          orientShoe(shoe);
        }
      }
      const pivot=scooter?.steer??STEER_PIVOT_Z;
      local.set(side*(scooter?.gripX??GRIP_SIDE),(scooter?.gripY??GRIP_Y)+.050,(scooter?.gripZ??GRIP_Z)-pivot+.100);
      local.applyAxisAngle(steeringAxis,pose.bikeSteer);
      local.z+=pivot;
      reach(arms[i],root.localToWorld(local),direction.set(side*.60,-1,0));
      gripWrist(i,side,pose.bikeSteer);
    }
  }
  function restoreIdle() {
    if (!idleOverlay) return;
    for (const {bone,rotation} of idleBones) bone.quaternion.copy(rotation);
    idleOverlay=false;
  }

  let readingWeight=0;
  function idleMotion(active,dt,reading) {
    idleWeight=T.MathUtils.damp(idleWeight,active?1:0,5,dt);
    readingWeight=T.MathUtils.damp(readingWeight,reading?1:0,9,dt);
    if (idleWeight<.002&&readingWeight<.002) {idleTime=0;return;}
    idleTime+=active?dt:0;
    const moment=idleTime%25;
    const pulse=(start,end)=>moment>start&&moment<end?Math.sin(Math.PI*(moment-start)/(end-start))**2:0;
    const sway=Math.sin(idleTime*1.55)*idleWeight;
    for (const {bone,rotation} of idleBones) rotation.copy(bone.quaternion);
    idleOverlay=true;
    root.updateWorldMatrix(true,true);
    root.getWorldQuaternion(facing);
    rotateFromRider(spine,rollAxis,sway*.024);
    rotateFromRider(spine,directionX,sway*.009);
    const look=(pulse(4.2,8.2)-pulse(10.3,14.7))*idleWeight;
    rotateFromRider(neck,directionY,look*.085);
    rotateFromRider(head,directionY,look*.16);
    rotateFromRider(neck,directionX,-.16*readingWeight);
    rotateFromRider(spine,directionX,-.09*readingWeight);
    rotateFromRider(spine,directionX,pulse(17,21)*idleWeight*.025);
  }

  function punchMotion(t) {
    const arm=arms[1];
    if (!arm[2]) return;
    if (!idleOverlay) {
      for (const {bone,rotation} of idleBones) rotation.copy(bone.quaternion);
      idleOverlay=true;
    }
    const extend=T.MathUtils.smoothstep(t,.15,.42)*(1-T.MathUtils.smoothstep(t,.48,1));
    const wind=T.MathUtils.smoothstep(t,0,.12)*(1-T.MathUtils.smoothstep(t,.12,.31));
    root.updateWorldMatrix(true,true);
    root.getWorldQuaternion(facing);
    rotateFromRider(spine,directionY,.22*extend-.09*wind);
    rotateFromRider(spine,directionX,-.10*extend);
    arm[2].getWorldPosition(punchTarget);
    root.worldToLocal(punchTarget);
    punchTarget.lerp(local.set(.20,1.29,-.67),extend);
    punchTarget.add(local.set(.02,.16,.09).multiplyScalar(wind));
    root.localToWorld(punchTarget);
    reach(arm,punchTarget,direction.set(.55,-1,.20));
  }

  function scanMotion(t) {
    const arm=arms[1];
    if (!arm?.[2]) return;
    if (!idleOverlay) {
      for (const {bone,rotation} of idleBones) rotation.copy(bone.quaternion);
      idleOverlay=true;
    }
    const raise=T.MathUtils.smoothstep(t,0,.16)*(1-T.MathUtils.smoothstep(t,.82,1));
    const shake=Math.sin(t*26)*.012*raise;
    root.updateWorldMatrix(true,true);
    root.getWorldQuaternion(facing);
    // 右手举到胸口右侧（从背后也能看到手机），手腕对着车身轻轻扫动
    scanA.set(.245+shake,1.20+.008*Math.sin(t*34)*raise,-.16);
    root.localToWorld(scanB.copy(scanA));
    arm[2].getWorldPosition(scanA);
    scanA.lerp(scanB,raise);
    reach(arm,scanA,direction.set(.9,-.8,.18));
    // 侧头低眼看手机屏幕
    rotateFromRider(neck,directionX,-.20*raise);
    rotateFromRider(neck,directionY,.06*raise);
    rotateFromRider(head,directionX,-.13*raise+.012*Math.sin(t*30)*raise);
    // 手机道具（懒创建：只有扫码的角色才占这一份小网格）
    if (!scanPhone) {
      scanPhone=new T.Group();
      const body=new T.Mesh(new T.BoxGeometry(.085,.168,.013),new T.MeshLambertMaterial({color:0x15171c}));
      scanScreenMat=new T.MeshBasicMaterial({color:0xd2e8ff});
      const screen=new T.Mesh(new T.PlaneGeometry(.074,.150),scanScreenMat);
      screen.position.z=.0072;
      scanPhone.add(body,screen);
      scanPhone.visible=false;
      root.add(scanPhone);
    }
    scanPhone.visible=raise>.04;
    if (scanPhone.visible) {
      // 手机举在右手上方、偏身体右侧，屏幕朝后上方让背后镜头也能看清
      scanPhone.position.set(.275+shake,1.27+.008*Math.sin(t*34)*raise,-.13);
      scanPhone.rotation.set(-.72,.32,.10);
      const unlock=t>.84;
      const glow=unlock?1:.65+.35*Math.sin(t*42);
      if (unlock) scanScreenMat.color.setRGB(.42*glow,1.0*glow,.56*glow);
      else scanScreenMat.color.setRGB(.55*glow+.10,.82*glow+.10,1.0*glow);
    }
  }

  function activityPose(pose) {
    for(const {bone,rotation} of idleBones) rotation.copy(bone.quaternion);
    idleOverlay=true;
    root.updateWorldMatrix(true,true);
    root.getWorldQuaternion(facing);
    if(pose.swim?.blend>0) {
      poseSwimming(arms,pose.swim);
      legs.forEach(([hip,knee],i)=>{
        const {blend,phase,tread}=pose.swim;
        const kick=Math.sin(phase*1.8+i*Math.PI);
        rotateFromRider(hip,directionX,T.MathUtils.lerp(kick*.29,.54+kick*.35,tread)*blend);
        rotateFromRider(knee,directionX,T.MathUtils.lerp(-Math.max(0,kick)*.38,-1.1-kick*.36,tread)*blend);
      });
      return;
    }
    poseFishing(arms,pose.fishing);
  }

  function poseSwimming(rig,{blend,phase,tread}) {
    rig.forEach((arm,i)=>{
      const [upper,elbow,wrist]=arm;
      if(!upper||!elbow||!wrist) return;
      const side=i===0?-1:1;
      const stroke=phase+i*Math.PI;
      upper.getWorldPosition(shoulder);
      elbow.getWorldPosition(middle);
      wrist.getWorldPosition(local);
      const armLength=shoulder.distanceTo(middle)+middle.distanceTo(local);
      swimStroke.getPoint(T.MathUtils.euclideanModulo(stroke/(2*Math.PI),1),swimmingHand);
      swimmingHand.x*=side;
      treadingHand.set(side,-.27+.10*Math.sin(stroke),-.22+.24*Math.cos(stroke)).normalize().multiplyScalar(.982);
      punchTarget.copy(swimmingHand).lerp(treadingHand,tread).multiplyScalar(armLength)
        .applyQuaternion(facing).add(shoulder).lerp(local,1-blend);
      reach(arm,punchTarget,direction.set(side*.6,-.45,.30));
    });
  }

  function poseFishing(rig,{phase:action,elapsed,target:water},heightOffset=0) {
    const retrieving=action==='catch'||action==='retrieve';
    const motion=action==='cast'?Math.sin(Math.min(1,elapsed/CAST_SECONDS)*Math.PI):
      action==='reel' ? .37*Math.sin(Math.min(1,elapsed/.72)*Math.PI) : 0;
    const upright=action==='ready'?1:action==='cast'?1-T.MathUtils.smoothstep(elapsed,.24,.65):
      retrieving?T.MathUtils.smoothstep(elapsed,0,RETRIEVE_SECONDS):0;
    punchTarget.set(.08+upright*.12,1.1+heightOffset+motion*.28,-.37+upright*.18+motion*.10);
    root.localToWorld(punchTarget);
    reach(rig[1],punchTarget,direction.set(.55,-1,.20));
    if(rig[1][2]) rig[1][2].getWorldPosition(punchTarget);
    aimFishingRod(rodAim,punchTarget,water,action,elapsed);
    punchTarget.addScaledVector(rodAim,.19*root.getWorldScale(scale).y);
    reach(rig[0],punchTarget,direction.set(-.55,-1,.20));
  }

  function boatPose(seat,fishing) {
    for(const {bone,rotation} of idleBones) rotation.copy(bone.quaternion);
    idleOverlay=true;
    visual.position.set(0,restOffset,0);
    root.updateWorldMatrix(true,true);
    root.getWorldQuaternion(facing);
    if(legs[0][0]&&legs[1][0]) {
      legs[0][0].getWorldPosition(start);legs[1][0].getWorldPosition(end);
      root.worldToLocal(local.copy(start).lerp(end,.5));
      visual.position.y+=seat.height+.092-local.y;
      visual.position.z=-local.z;
      root.updateWorldMatrix(true,true);
    }
    legs.forEach((leg,i)=>{
      const side=shoeRest[i]?.side??(i===0?-1:1);
      const shoe=shoeRest[i];
      local.set(side*.14,.009,-.50);
      if(shoe) local.add(shoe.offset);
      reach(leg,root.localToWorld(local),direction.set(side*.10,0,-1));
      if(shoe) {shoeLevel.copy(facing);orientShoe(shoe);}
    });
    if(fishing) poseFishing(arms,fishing,visual.position.y-restOffset);
    else arms.forEach((arm,i)=>reach(arm,seat.grips[i],direction.set(i===0?-.44:.44,-1,.32)));
  }

  function handPosition(out) {
    const hand=arms?.[1]?.[2]??fallback?.fishingArms[1][2];
    return hand?.getWorldPosition(out)??root.localToWorld(out.set(.08,1.10,-.34));
  }

  // 蹲下：脚钉在原地、膝盖朝前弯、胯往下沉，上身略微前倾，脚踝把鞋底摆回水平。
  // 胯下沉多少由 visual 整体下移；脚被 IK 拉回原来的落点，所以不会跟着沉进地里。
  // groundFeet 从 visual.position.y = 0 开始量脚底、再把脚放回地面，所以脚被钉住后胯的下沉会被保留，
  // 不能再额外减一次下沉量。
  let crouchSink = 0;
  const crouchAnkles = [new T.Vector3(), new T.Vector3()];
  const CROUCH_DROP = .40, CROUCH_LEAN = -.26, CROUCH_HEAD = .16;
  function crouchPose(amount) {
    const a = T.MathUtils.clamp(amount, 0, 1);
    if (!idleOverlay) {
      for (const {bone,rotation} of idleBones) rotation.copy(bone.quaternion);
      idleOverlay=true;
    }
    visual.position.y = restOffset;
    root.updateWorldMatrix(true,true);
    root.getWorldQuaternion(facing);
    legs.forEach((leg,i) => { if (leg[2]) leg[2].getWorldPosition(crouchAnkles[i]); });
    // 走路时两脚前后分开，胯沉得和站着蹲一样深的话，后腿膝盖会戳进地里；移动时少沉一点
    const strideEase = 1 - .28 * T.MathUtils.smoothstep(pace, .3, 3);
    const drop = CROUCH_DROP * a * strideEase;
    visual.position.y -= drop;
    root.updateWorldMatrix(true,true);
    legs.forEach((leg,i) => {
      const shoe = shoeRest?.[i];
      const side = shoe?.side ?? (i===0?-1:1);
      if (!leg[2]) return;
      reach(leg, crouchAnkles[i], direction.set(side*.12, .15, -1));
      if (shoe) { shoeLevel.copy(facing); orientShoe(shoe); }
    });
    rotateFromRider(spine, directionX, CROUCH_LEAN * a);
    rotateFromRider(head, directionX, CROUCH_HEAD * a);
    crouchSink = drop;
  }

  function animate(phase,speed,dt,pose={}) {
    const swimming=pose.swim?.blend||0;
    const tread=pose.swim?.tread||0;
    visual.rotation.x=T.MathUtils.damp(visual.rotation.x,T.MathUtils.lerp(-1.34,-.035,tread)*swimming,11,dt);
    visual.rotation.z=T.MathUtils.damp(visual.rotation.z,swimming*(.09-.06*tread)*Math.sin(pose.swim?.phase||0),10,dt);
    if (!mixer) {
      fallback?.animate(phase,speed,dt,pose);
      if(fallback&&(pose.fishing||swimming||pose.boatSeat)) {
        root.getWorldQuaternion(facing);
        if(swimming) poseSwimming(fallback.fishingArms,pose.swim);
        else if(pose.fishing) poseFishing(fallback.fishingArms,pose.fishing,pose.boatSeat?pose.boatSeat.height-.37:0);
        else fallback.fishingArms.forEach((arm,i)=>reach(arm,pose.boatSeat.grips[i],direction.set(i===0?-.44:.44,-1,.32)));
      }
      return false;
    }
    restoreIdle();
    if (pose.scan===undefined && scanPhone) scanPhone.visible=false;
    if (rideBase&&Number.isFinite(pose.bike)) {
      if (!riding) {
        mixer.stopAllAction();
        playing.clear();
        current=null;
        riding=true;
        lastBikePose=[];
        idleTime=idleWeight=0;
      }
      reverseBlend=T.MathUtils.damp(reverseBlend,pose.reverse?1:0,9,dt);
      standBlend=T.MathUtils.damp(standBlend,pose.bikeGrounded?1:0,10,dt);
      boostBlend=T.MathUtils.damp(boostBlend,pose.boost?1:0,9,dt);
      const backing=pose.reverse&&pose.bikeSpeed>.08;
      reverseWalk=T.MathUtils.damp(reverseWalk,backing?1:0,8,dt);
      if (backing) reversePhase=(reversePhase+pose.bikeSpeed*dt/.61)%1;
      else if (reverseWalk<.002) reversePhase=0;
      const bikeIdle=pose.bikeGrounded&&!backing&&pose.bikeSpeed<.18;
      rideIdleBlend=T.MathUtils.damp(rideIdleBlend,bikeIdle?1:0,5,dt);
      if (bikeIdle) rideIdle+=dt;
      else if (rideIdleBlend<.002) rideIdle=0;
      const currentBikePose=[pose.bike,Number(Boolean(pose.scooter)),reverseBlend,standBlend,boostBlend,pose.bikeSteer,pose.bikeLean,pose.bikePitch,
        reverseWalk,reversePhase,rideIdleBlend,rideIdle];
      if (currentBikePose.every((value,i)=>Math.abs(value-lastBikePose[i])<.001)) return false;
      restoreRideBase();
      pedalPose(pose);
      lastBikePose=currentBikePose;
      return true;
    }
    if (riding) {
      restoreRideBase();
      riding=false;
      reverseBlend=standBlend=boostBlend=rideIdle=rideIdleBlend=reversePhase=reverseWalk=0;
      pace=0;
    }
    visual.position.z=0;
    if (!(pose.crouch > .001)) crouchSink = 0;
    pace=T.MathUtils.damp(pace,speed,14,dt);
    const previouslyMoving=current==='walk'||current==='run';
    const moving=pace>(previouslyMoving?.22:.43);
    const running=pace>(current==='run'?5.9:6.7);
    const name=swimming>.35||pose.fishing?'idle':pose.airborne?'jump':moving?(running?'run':'walk'):'idle';
    if (!playing.has(name)) {
      const action=mixer.clipAction(clips[name]);
      action.reset();
      if (name==='jump') {
        action.setLoop(T.LoopOnce,1);
        action.clampWhenFinished=true;
      }
      action.play();
      playing.set(name,{action,weight:playing.size===0?1:0});
    }
    current=name;
    const alpha=1-Math.exp(-dt*21);
    let total=0;
    for (const [key,entry] of playing) {
      entry.weight=T.MathUtils.lerp(entry.weight,Number(key===name),alpha);
      if (key!==name&&entry.weight<.002) {
        entry.action.stop();
        playing.delete(key);
      } else total+=entry.weight;
    }
    for (const [key,entry] of playing) {
      entry.action.setEffectiveWeight(entry.weight/total);
      if (key==='walk'||key==='run') entry.action.setEffectiveTimeScale(T.MathUtils.clamp(pace/(key==='run'?6:3.3),.55,1.65));
    }
    mixer.update(dt);
    if (pose.collapse) {
      root.getWorldQuaternion(facing);
      const amount=pose.collapse, buckle=Math.sin(Math.PI*amount);
      rotateFromRider(spine,directionX,.24*amount+.22*buckle);
      rotateFromRider(head,directionX,.28*amount);
      for(let i=0;i<2;i++) {
        const side=i===0?-1:1;
        rotateFromRider(legs[i]?.[0],directionX,-.34*buckle-(i===0?.22:.10)*amount);
        rotateFromRider(legs[i]?.[1],directionX,.71*buckle+.36*amount);
        rotateFromRider(arms[i]?.[0],rollAxis,side*(.61*buckle+.20*amount));
        rotateFromRider(arms[i]?.[1],directionX,-.48*buckle-.19*amount);
      }
      return true;
    }
    if (pose.boatSeat) boatPose(pose.boatSeat,pose.fishing);
    else if (swimming||pose.fishing) activityPose(pose);
    else if (pose.seated) seatedPose(pose.steering,pose.wheelTurn,pose.benchSeat);
    else {
      idleMotion(Boolean(pose.idle)&&name==='idle'&&pose.punch===undefined&&pose.scan===undefined,dt,pose.reading);
      if (pose.crouch > .001) crouchPose(pose.crouch);
      if (pose.scan!==undefined) scanMotion(pose.scan);
      else if (pose.punch!==undefined) punchMotion(pose.punch);
      else if(pose.firstPersonOnFoot) {
        // Keep relaxed arms slightly in front of the hips where a downward
        // glance can see them, while the locomotion clip drives the swing.
        root.getWorldQuaternion(facing);
        for(const chain of arms) {
          const wrist=chain[2];
          if(!wrist) continue;
          root.worldToLocal(wrist.getWorldPosition(punchTarget));
          punchTarget.z=Math.min(punchTarget.z,-.13);
          const side=Math.sign(punchTarget.x);
          reach(chain,root.localToWorld(punchTarget),direction.set(side*.25,0,1));
        }
      }
    }
    return true;
  }

  function groundFeet(physics,grounded) {
    if(fallback) {fallback.groundFeet(physics,grounded);return;}
    if(!measured) return;
    if(!grounded) {visual.position.y=restOffset;return;}
    visual.position.y=0;
    updateSkin();
    const size=root.getWorldScale(scale).y;
    root.getWorldPosition(contact);
    const rootY=contact.y;
    let lift=-Infinity;
    for(const i of soles) {
      mesh.getVertexPosition(i,contact).applyMatrix4(mesh.matrixWorld);
      const top=Math.min(rootY+.34*size,contact.y+.30*size);
      const floor=physics.support(contact.x,contact.z,top,.75*size);
      if(floor!==undefined) lift=Math.max(lift,(floor-contact.y)/size);
    }
    // 蹲下时胯已经沉下去、脚被 IK 钉回地面，这里只补地面起伏的小修正，不再额外减一次下沉量
    const low=crouchSink?-.25-crouchSink:-.25;
    const base=Number.isFinite(lift)?T.MathUtils.clamp(lift+.007,low,.34):restOffset;
    visual.position.y=base;
  }
  function disposeFirstPerson() {
    setFirstPerson(false);
    riderGeometry?.dispose();
    riderGeometry=undefined;
  }

  return {root,prepare,animate,groundFeet,handPosition,setFirstPerson,disposeFirstPerson};
}
