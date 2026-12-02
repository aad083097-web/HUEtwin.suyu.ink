import * as T from 'three';

export function aimFishingRod(aim,hand,target,phase,elapsed) {
  aim.subVectors(target,hand);
  aim.y=Math.hypot(aim.x,aim.z)*.35;
  if(phase==='cast') aim.y+=Math.sin(Math.min(1,elapsed/.62)*Math.PI)*aim.length();
  if(phase==='reel'||phase==='catch') aim.y+=aim.length()*.75*(1-Math.min(1,elapsed/1.3));
  return aim.normalize();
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
  const linePositions=new Float32Array(9);
  const lineGeometry=new T.BufferGeometry();
  lineGeometry.setAttribute('position',new T.BufferAttribute(linePositions,3));
  const line=new T.Line(lineGeometry,new T.LineBasicMaterial({color:0xf6e2af,transparent:true,opacity:.84}));
  line.frustumCulled=false;
  gear.add(line);

  const fish=new T.Group();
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

  function update({now,hand,target,phase,elapsed,species,active}) {
    gear.visible=Boolean(hand&&target);
    if(!gear.visible) return;
    rod.position.copy(hand);
    aimFishingRod(aim,hand,target,phase,elapsed);
    rod.quaternion.setFromUnitVectors(up,aim);
    tip.copy(aim).multiplyScalar(2.2*scale).add(hand);
    hook.copy(target);
    const raised=phase==='catch'&&elapsed<1.8;
    if(raised) {
      const t=Math.min(1,elapsed/1.8);
      hook.lerp(tip,Math.sin(t*Math.PI)*.8);
      hook.y+=Math.sin(t*Math.PI)*1.2*scale;
      fish.position.copy(hook);
      fish.rotation.set(.25*Math.sin(now*.015),.65*Math.sin(now*.013),.35);
      tail.rotation.y=Math.sin(now*.038)*.77;
      body.material.color.setHex(({carp:0xf88b43,crucian:0xb8a16c,perch:0x7d9981})[species?.id]??species?.color??0xb1c2be);
    }
    fish.visible=raised;
    line.visible=active||raised;
    linePositions.set([tip.x,tip.y,tip.z,(tip.x+hook.x)/2,(tip.y+hook.y)/2-.24*scale,
      (tip.z+hook.z)/2,hook.x,hook.y,hook.z]);
    lineGeometry.attributes.position.needsUpdate=true;
  }
  return {update};
}
