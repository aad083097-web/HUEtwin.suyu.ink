import * as T from 'three';
import { PLACES } from './world.mjs';
import { lakeBank } from './life.js';

const wood = new T.MeshStandardMaterial({color:0x845034,roughness:.86});
const paper = new T.MeshStandardMaterial({color:0xe9dbad,roughness:.78});
const ink = new T.MeshStandardMaterial({color:0x182e29,roughness:.66});
const steel = new T.MeshStandardMaterial({color:0xb9ceca,metalness:.48,roughness:.45});
const paint = new T.MeshStandardMaterial({color:0x4fa898,metalness:.25,roughness:.55});
const rubber = new T.MeshStandardMaterial({color:0x24312e,roughness:.95});
const signal = new T.MeshStandardMaterial({color:0xeebc67,emissive:0xa2722d,emissiveIntensity:.46});
const muted = new T.MeshStandardMaterial({color:0x9ba97c,transparent:true,opacity:.62,depthWrite:false});
const up=new T.Vector3(0,1,0);

function box(parent,material,x,y,z,sx,sy,sz) {
  const mesh=new T.Mesh(new T.BoxGeometry(sx,sy,sz),material);
  mesh.position.set(x,y,z); parent.add(mesh); return mesh;
}
function bar(parent,material,a,b,radius=.034) {
  const start=new T.Vector3(...a),end=new T.Vector3(...b),axis=end.clone().sub(start);
  const mesh=new T.Mesh(new T.CylinderGeometry(radius,radius,axis.length(),8),material);
  mesh.position.copy(start).lerp(end,.5);mesh.quaternion.setFromUnitVectors(up,axis.normalize());
  parent.add(mesh);
}
function bikeModel() {
  const g=new T.Group();
  for(const z of [-.58,.58]) {
    const tyre=new T.Mesh(new T.TorusGeometry(.29,.031,7,24),rubber);
    tyre.rotation.y=Math.PI/2;tyre.position.set(0,.32,z);g.add(tyre);
    for(let j=0;j<8;j++) {
      const a=j*Math.PI/4;
      bar(g,steel,[0,.32,z],[0,.32+.274*Math.cos(a),z+.274*Math.sin(a)],.008);
    }
  }
  const a=[0,.33,.58],b=[0,.40,.06],c=[0,.83,.25],d=[0,.78,-.43],e=[0,.32,-.58];
  for(const [start,end] of [[a,b],[a,c],[b,c],[b,d],[c,d],[d,e]]) bar(g,paint,start,end,.035);
  bar(g,steel,[0,.78,-.43],[0,1.04,-.47]);
  bar(g,steel,[-.28,1.06,-.51],[.28,1.06,-.51]);
  box(g,rubber,0,.91,.23,.19,.045,.29);
  box(g,signal,0,.84,-.53,.14,.1,.10);
  return g;
}
function smallObject(kind, ghost=false) {
  const g=new T.Group();
  if(kind==='lantern') {
    box(g,ghost?muted:ink,0,.45,0,.12,.9,.12);
    box(g,ghost?muted:signal,0,1,0,.34,.38,.33);
    box(g,ghost?muted:ink,0,1.24,0,.43,.12,.42);
  } else if(kind==='chest') {
    box(g,ghost?muted:wood,0,.24,0,.72,.46,.51);
    box(g,ghost?muted:paper,0,.51,0,.76,.13,.53);
    box(g,ghost?muted:signal,0,.38,.27,.16,.14,.05);
  } else if(kind==='bench') {
    box(g,ghost?muted:wood,0,.50,0,1.44,.14,.49);
    box(g,ghost?muted:wood,0,.8,-.27,1.44,.32,.1);
    for(const x of [-.52,.52]) box(g,ghost?muted:ink,x,.23,0,.12,.47,.5);
  } else {
    box(g,ghost?muted:wood,0,.63,0,.13,1.26,.13);
    box(g,ghost?muted:wood,0,1.28,0,1.04,.61,.12);
    box(g,ghost?muted:paper,0,1.28,.064,.91,.49,.024);
  }
  return g;
}
export function nameTag(value) {
  const surface=document.createElement('canvas');surface.width=512;surface.height=92;
  const ctx=surface.getContext('2d');
  ctx.fillStyle='#161c2b';ctx.beginPath();ctx.roundRect(4,5,504,82,12);ctx.fill();
  ctx.strokeStyle='#96764d';ctx.lineWidth=3;ctx.stroke();
  ctx.font='bold 37px system-ui, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#f8efd9';
  ctx.fillText(value.slice(0,16),256,47,460);
  const texture=new T.CanvasTexture(surface);
  texture.colorSpace=T.SRGBColorSpace;
  const s=new T.Sprite(new T.SpriteMaterial({map:texture}));
  s.scale.set(3.85,.69,1);s.position.y=2.04;
  return s;
}

export function createWorld({scene, camera, walk, requestRender}) {
  const group=new T.Group();
  group.position.copy(walk.model.position);group.scale.copy(walk.model.scale);
  scene.add(group);
  scene.add(camera);
  const rack=new Map();
  const all=new Map();
  const warp=(g,x,z,yaw=0)=>{
    const worldX=group.position.x+x*walk.scale,worldZ=group.position.z+z*walk.scale;
    const floor=walk.surfaceAt(worldX,worldZ);
    g.position.set(x,floor===undefined?.24:(floor-group.position.y)/walk.scale,z);
    g.rotation.y=T.MathUtils.degToRad(yaw);
  };
  for(const place of PLACES.filter(p=>p.bike)) {
    const g=bikeModel();const label=nameTag('借还自行车');label.position.y=1.55;g.add(label);
    const [x,z]=place.bike;warp(g,x,z,20);group.add(g);rack.set(place.id,g);
  }
  const parked=bikeModel();parked.visible=false;group.add(parked);
  const movingBike=bikeModel();movingBike.visible=false;group.add(movingBike);
  const waypoint=new T.Group();
  const ring=new T.Mesh(new T.TorusGeometry(.82,.075,8,28),signal);
  ring.rotation.x=-Math.PI/2;ring.position.y=.23;waypoint.add(ring);
  const pole=new T.Mesh(new T.CylinderGeometry(.06,.06,2.35,8),signal);
  pole.position.y=1.15;waypoint.add(pole);
  waypoint.visible=false;group.add(waypoint);
  const float=new T.Group();
  float.name='精工湖浮标';
  const floatPaint=new T.MeshStandardMaterial({color:0xdf7959,roughness:.52});
  const bobber=new T.Mesh(new T.SphereGeometry(.12,12,9),floatPaint);
  bobber.scale.set(.75,1.1,.75);bobber.position.y=.11;float.add(bobber);
  const ripple=new T.Mesh(new T.RingGeometry(.50,.56,32),new T.MeshBasicMaterial({color:0xfee6a1,side:T.DoubleSide,transparent:true,opacity:.85,depthWrite:false}));
  ripple.rotation.x=-Math.PI/2;ripple.position.y=.035;float.add(ripple);
  float.visible=false;group.add(float);
  let floatChecked=false,floatLocation=null,floatBiting=false;
  function fishingPoint() {
    if(!floatChecked) {
      floatChecked=true;
      for(const offset of [10,14,22,31]) {
        const x=lakeBank.x+2,z=lakeBank.z-offset;
        const wx=group.position.x+x*walk.scale,wz=group.position.z+z*walk.scale;
        if(walk.waterAt(wx,wz,-Infinity)) {
          const surface=walk.hits[0].point.y;
          float.position.set(x,(surface-group.position.y)/walk.scale+.08,z);
          floatLocation=new T.Vector3(wx,surface,wz);break;
        }
      }
    }
    return floatLocation;
  }
  function fishingCast(active,biting=false) {
    if(!active) {
      if(float.visible) {float.visible=false;requestRender();}
      return;
    }
    if(fishingPoint()&&(!float.visible||floatBiting!==biting)) {
      float.visible=true;floatBiting=biting;
      ripple.scale.setScalar(biting?2.1:1);
      floatPaint.emissive.setHex(biting?0xbc682b:0x000000);
      requestRender();
    }
  }
  let ghost=null;
  function updateBoards(items) {
    const incoming=new Set(items.map(item=>item.id));
    for(const [id,{mesh}] of all) {
      if(incoming.has(id)) continue;
      mesh.removeFromParent();
      mesh.traverse(o=>{if(o.isMesh) o.geometry.dispose();if(o.isSprite){o.material.map.dispose();o.material.dispose();}});
      all.delete(id);
    }
    for(const item of items) {
      const prior=all.get(item.id);
      if(prior && (prior.item.kind!==item.kind || prior.item.title!==item.title)) {
        prior.mesh.removeFromParent();
        prior.mesh.traverse(o=>{if(o.isMesh) o.geometry.dispose();if(o.isSprite){o.material.map.dispose();o.material.dispose();}});
        all.delete(item.id);
      }
      if(!all.has(item.id)) {
        const mesh=smallObject(item.kind);mesh.add(nameTag(item.title));group.add(mesh);
        all.set(item.id,{mesh,item});
      }
      const record=all.get(item.id);record.item=item;
      warp(record.mesh,item.x,item.z,item.angle);
    }
    requestRender();
  }
  function preview(item) {
    if(ghost) {ghost.removeFromParent();ghost.traverse(o=>o.geometry?.dispose());ghost=null;}
    if(item) {ghost=smallObject(item.kind,true);warp(ghost,item.x,item.z,item.angle);group.add(ghost);}
    requestRender();
  }
  function rider(active,station,parking) {
    movingBike.visible=active;
    for(const [id,g] of rack) g.visible=(station||parking?.phase)!==id;
    parked.visible=Boolean(parking);
    if(parking) warp(parked,parking.x,parking.z,-parking.bearing);
    requestRender();
  }
  function updateRide(p) {
    if(!movingBike.visible) return;
    movingBike.position.set(p.x,walk.rideFloor,p.z);
    movingBike.rotation.y=-T.MathUtils.degToRad(p.bearing);
  }
  function target(p) {
    waypoint.visible=!!p;
    if(p) warp(waypoint,p.x,p.z);
    requestRender();
  }
  function detail(p) {
    for(const {mesh,item} of all.values()) {
      const distance=Math.hypot(p.x-item.x,p.z-item.z);
      const label=mesh.children.find(child=>child.isSprite);
      if(label.visible!==(distance<36)) {label.visible=distance<36;requestRender();}
    }
  }
  function canPlace(x,z) {
    const worldX=group.position.x+x*walk.scale,worldZ=group.position.z+z*walk.scale;
    const floor=walk.surfaceAt(worldX,worldZ);
    return floor!==undefined && !walk.waterAt(worldX,worldZ,floor) && walk.physics.clearAt(worldX,floor,worldZ);
  }
  return {updateBoards, preview, rider, updateRide, target, detail, canPlace, fishingCast, fishingPoint};
}
