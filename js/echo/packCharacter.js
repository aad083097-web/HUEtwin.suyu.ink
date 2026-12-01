import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { makeCharacter } from './character.js';

const url=new URL('../../assets/characters/campus-people.glb',import.meta.url);
let library;
const load=()=>library??=new GLTFLoader().loadAsync(url.href);

export function makePackCharacter(model, {colors,style,backpack}, requestRender) {
  const root=new T.Group();
  const visual=new T.Group();
  root.add(visual);
  let mixer,clips,action,current,mesh,soles,fallback,legs,measured=false,restOffset=0;
  const contact=new T.Vector3(), scale=new T.Vector3();
  load().then(({scene,animations})=>{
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
    mesh.frustumCulled=false;
    visual.add(figure);
    mixer=new T.AnimationMixer(figure);
    clips=Object.fromEntries(animations.map(clip=>[clip.name,clip]));
    animate(0,0,0);
    // 使用待机首帧找出鞋底，避免替换网格后 NPC 悬在地面上方。
    updateSkin();
    const floor=lowestSole();
    const size=root.getWorldScale(scale).y;
    if(Number.isFinite(floor)&&size) {
      root.getWorldPosition(contact);
      visual.position.y=restOffset=(contact.y-floor)/size;
    }
    measured=true;
    requestRender();
  }).catch(error=>{
    console.warn('[校园回声] 人物素材加载失败，使用备用模型',error);
    visual.clear();mixer=null;visual.position.y=0;
    fallback=makeCharacter(colors,style,{backpack});
    visual.add(fallback.root);
    requestRender();
  });

  function updateSkin() {
    // SkinnedMesh 在 updateMatrixWorld 中刷新 bindMatrixInverse；只调用 updateWorldMatrix 不够。
    visual.updateWorldMatrix(true,false);
    visual.updateMatrixWorld(true);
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
  function seatedPose() {
    root.updateWorldMatrix(true,true);
    root.getWorldQuaternion(facing);
    for(const [hip,knee,ankle] of legs) {
      if(!hip||!knee||!ankle) continue;
      aimBone(hip,knee,-.20,-1);
      aimBone(knee,ankle,-1,.12);
    }
  }
  function animate(phase,speed,dt,pose={}) {
    if(!mixer) {fallback?.animate(phase,speed,dt,pose);return false;}
    const name=pose.airborne?'jump':speed>6.5?'run':speed>.35?'walk':'idle';
    if(current!==name) {
      action?.fadeOut(.14);
      const next=mixer.clipAction(clips[name]);
      next.reset().setEffectiveWeight(1).setEffectiveTimeScale(1);
      if(name==='jump') {
        next.setLoop(T.LoopOnce,1);next.clampWhenFinished=true;
      }
      next.play();
      if(action) next.fadeIn(.14);
      action=next;current=name;
    }
    if(name==='walk'||name==='run') action.setEffectiveTimeScale(T.MathUtils.clamp(speed/(name==='run'?6:3.3),.55,1.65));
    mixer.update(dt);
    if(pose.seated) seatedPose();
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
    visual.position.y=Number.isFinite(lift)?T.MathUtils.clamp(lift+.007,-.25,.34):restOffset;
  }
  return {root,animate,groundFeet};
}
