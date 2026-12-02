import * as T from 'three';

export function createSwimEffects({scene,scale,requestRender,audio}) {
  const group=new T.Group();
  group.name='游泳水花';
  scene.add(group);
  const ringGeometry=new T.RingGeometry(.81,1,28);
  const slots=Array.from({length:7},()=>{
    const wave=new T.Mesh(ringGeometry,new T.MeshBasicMaterial({
      color:0xd0eef5,transparent:true,depthWrite:false,opacity:0,side:T.DoubleSide,
    }));
    wave.rotation.x=-Math.PI/2;
    wave.visible=false;
    const vertices=new Float32Array(18);
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.BufferAttribute(vertices,3));
    const spray=new T.Points(geometry,new T.PointsMaterial({
      color:0xe4f7fb,size:.064*scale,opacity:0,transparent:true,depthWrite:false,
    }));
    spray.visible=false;spray.frustumCulled=false;
    group.add(wave,spray);
    return {wave,spray,vertices,age:Infinity,strength:0,angle:0};
  });
  let next=0,lastBeat=null,wasWet=false;

  function update(dt,water,position,speed,phase,heading) {
    const wet=water?.surface!==undefined;
    const beat=Math.floor((phase-Math.PI*.29)/Math.PI);
    if(wet&&(!wasWet||speed>.22&&beat!==lastBeat)) {
      const slot=slots[next++%slots.length];
      const side=beat%2===0?-1:1;
      const offset=(.21+water.blend*.20)*side*scale;
      slot.age=0;
      slot.strength=T.MathUtils.clamp(.31+speed*.13+water.blend*.19,.3,1);
      slot.angle=heading*side+beat;
      const forward=wasWet&&speed>.22?.28*scale:0;
      slot.wave.position.set(position.x+Math.cos(heading)*offset-Math.sin(heading)*forward,water.surface+.025*scale,
        position.z-Math.sin(heading)*offset-Math.cos(heading)*forward);
      slot.spray.position.copy(slot.wave.position);
      audio?.swimSplash?.(slot.strength);
    }
    wasWet=wet;
    lastBeat=beat;
    let changed=false;
    for(const slot of slots) {
      const {wave,spray,strength,angle,vertices}=slot;
      changed||=wave.visible||slot.age<1;
      slot.age+=dt;
      const t=slot.age;
      wave.visible=t<1;
      spray.visible=t<.32;
      if(!wave.visible) continue;
      const radius=(.13+t*(.53+strength*.50))*scale;
      wave.scale.set(radius,radius,1);
      wave.material.opacity=(1-t)**2*(.22+strength*.31);
      if(!spray.visible) continue;
      for(let i=0;i<6;i++) {
        const direction=angle+i*Math.PI/3;
        const spread=(.22+t*(.5+(i%3)*.2))*strength*scale;
        vertices[i*3]=Math.cos(direction)*spread;
        vertices[i*3+1]=t*(2.7*strength+.4-7*t)*scale;
        vertices[i*3+2]=Math.sin(direction)*spread;
      }
      spray.geometry.attributes.position.needsUpdate=true;
      spray.material.opacity=.76*(1-t/.32);
    }
    if(changed) requestRender(1);
  }
  return {update};
}
