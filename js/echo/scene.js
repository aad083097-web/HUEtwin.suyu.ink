import * as T from 'three';
import { PLACES, STORY_SITES } from './world.mjs';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { decodeGrid } from './route-worker.js';
import {
  BICYCLE_WHEEL_RADIUS, BICYCLE_STEP_HEIGHT, BIKE_WHEELBASE, FRONT_AXLE_Z, REAR_AXLE_Z, BIKE_SEAT_Z, BIKE_SEAT_Y, BIKE_SEAT_HEIGHT,
  CRANK_Y, CRANK_Z, PEDAL_RADIUS, PEDAL_SIDE, PEDAL_THICKNESS,
  STEER_PIVOT_Z, GRIP_SIDE, GRIP_Y, GRIP_Z,
} from '../ride-tuning.mjs';
import { createFishingGear } from './fishing-gear.js';
import { findShoreCast, SHORE_FISHING_REACH } from './shore-cast.mjs';
import { addContactShadow, addContactShadows, SHADOW_LIFT } from './contact-shadow.js';

const wood = new T.MeshStandardMaterial({color:0x845034,roughness:.86});
const paper = new T.MeshStandardMaterial({color:0xe9dbad,roughness:.78});
const ink = new T.MeshStandardMaterial({color:0x182e29,roughness:.66});
const steel = new T.MeshStandardMaterial({color:0xb9ceca,metalness:.48,roughness:.45});
const yellow = new T.MeshStandardMaterial({color:0xffcc28,metalness:.20,roughness:.62});
const red = yellow.clone();
red.color.setHex(0xd84a4a);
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
const saddleShape = new T.Shape();
saddleShape.moveTo(0, .057);
saddleShape.bezierCurveTo(.024,.057,.025,.036,.034,.021);
saddleShape.bezierCurveTo(.052,-.018,.098,-.046,.098,-.093);
saddleShape.bezierCurveTo(.098,-.126,.039,-.128,0,-.128);
saddleShape.bezierCurveTo(-.039,-.128,-.098,-.126,-.098,-.093);
saddleShape.bezierCurveTo(-.098,-.046,-.052,-.018,-.034,.021);
saddleShape.bezierCurveTo(-.025,.036,-.024,.057,0,.057);
const saddleSolid = new T.ExtrudeGeometry(saddleShape, {
  depth: BIKE_SEAT_HEIGHT - .012, bevelEnabled: true, bevelThickness: .006,
  bevelSize: .006, bevelSegments: 1, curveSegments: 4,
});
saddleSolid.rotateX(-Math.PI / 2);
saddleSolid.translate(0, -(BIKE_SEAT_HEIGHT - .012) / 2, 0);
const saddleGeometry = mergeVertices(saddleSolid);
saddleSolid.dispose();

function bikeModel() {
  const g=new T.Group();
  g.rotation.order='YXZ';
  const steering=new T.Group();
  steering.position.z=STEER_PIVOT_Z;
  g.add(steering);
  g.userData.steering=steering;
  const wheels=[];
  g.userData.wheels=wheels;
  for (const [axle,parent] of [[FRONT_AXLE_Z,steering],[REAR_AXLE_Z,g]]) {
    const wheel=new T.Group();
    wheel.position.set(0,BICYCLE_WHEEL_RADIUS,axle-parent.position.z);
    parent.add(wheel);
    wheels.push(wheel);
    const tyre=new T.Mesh(new T.TorusGeometry(.29,.031,7,24),rubber);
    tyre.rotation.y=Math.PI/2;
    wheel.add(tyre);
    for (let j=0;j<8;j++) {
      const a=j*Math.PI/4;
      bar(wheel,steel,[0,0,0],[0,.274*Math.cos(a),.274*Math.sin(a)],.008);
    }
  }
  const rear=[0,.33,REAR_AXLE_Z],crankCenter=[0,CRANK_Y,CRANK_Z];
  const seatTube=[0,BIKE_SEAT_Y-.11,BIKE_SEAT_Z],headTube=[0,.79,STEER_PIVOT_Z];
  for (const [start,end] of [[rear,crankCenter],[rear,seatTube],[crankCenter,seatTube],[crankCenter,headTube],[seatTube,headTube]]) {
    bar(g,yellow,start,end,.035);
  }
  for (const side of [-1,1]) bar(steering,steel,[side*.043,.82,0],[side*.043,.32,FRONT_AXLE_Z-STEER_PIVOT_Z],.024);
  bar(steering,steel,[0,.79,0],[0,GRIP_Y,GRIP_Z-STEER_PIVOT_Z]);
  bar(steering,steel,[-GRIP_SIDE,GRIP_Y,GRIP_Z-STEER_PIVOT_Z],[GRIP_SIDE,GRIP_Y,GRIP_Z-STEER_PIVOT_Z]);
  for (const side of [-1,1]) {
    bar(steering,rubber,[side*(GRIP_SIDE-.055),GRIP_Y,GRIP_Z-STEER_PIVOT_Z],
      [side*(GRIP_SIDE+.026),GRIP_Y,GRIP_Z-STEER_PIVOT_Z],.025);
  }
  bar(g,steel,seatTube,[0,BIKE_SEAT_Y,BIKE_SEAT_Z],.021);
  const saddle = new T.Mesh(saddleGeometry, rubber);
  saddle.name = '自行车座垫';
  saddle.position.set(0, BIKE_SEAT_Y, BIKE_SEAT_Z);
  g.add(saddle);
  box(g,signal,0,.84,-.53,.14,.10,.10);

  const crank=new T.Group();
  crank.position.set(0,CRANK_Y,CRANK_Z);
  g.add(crank);
  g.userData.crank=crank;
  g.userData.pedals=[];
  for (const side of [-1,1]) {
    const y=side*PEDAL_RADIUS;
    bar(crank,steel,[side*.135,0,0],[side*.135,y,0],.018);
    const pedal=new T.Group();
    pedal.position.set(side*PEDAL_SIDE,y,0);
    box(pedal,rubber,0,0,0,.135,PEDAL_THICKNESS,.17);
    crank.add(pedal);
    g.userData.pedals.push(pedal);
  }
  return g;
}
const TIRE_SAMPLES=[-.24,-.12,0,.12,.24];
const wheelAxis=new T.Vector3();
const upAxis=new T.Vector3(0,1,0);
const wheelSpot=new T.Vector3();
const wheelQ=new T.Quaternion();

function wheelSurface(walk,x,z,yaw,floor) {
  const {scale:s,model,baseY,physics}=walk;
  const top=baseY+(floor+BICYCLE_STEP_HEIGHT+.10)*s;
  let h=-Infinity;
  const a=Math.sin(yaw),b=Math.cos(yaw);
  for (const along of TIRE_SAMPLES) {
    const wx=model.position.x+(x+a*along)*s;
    const wz=model.position.z+(z+b*along)*s;
    const circle=Math.sqrt(BICYCLE_WHEEL_RADIUS**2-along**2);
    const floorY=physics.support(wx,wz,top,(BICYCLE_STEP_HEIGHT+1.08)*s);
    if (floorY!==undefined) h=Math.max(h,(floorY-baseY)/s+circle-BICYCLE_WHEEL_RADIUS);
  }
  for (const side of [-.029,.029]) {
    const edge=physics.support(model.position.x+(x+b*side)*s,model.position.z+(z-a*side)*s,
      top,(BICYCLE_STEP_HEIGHT+1.08)*s);
    if (edge!==undefined) h=Math.max(h,(edge-baseY)/s-.02);
  }
  return Number.isFinite(h)?h:undefined;
}

function wheelProfile(walk,x,z,yaw,steer,floor) {
  const a=Math.sin(yaw),b=Math.cos(yaw);
  const frontZ=STEER_PIVOT_Z+Math.cos(steer)*(FRONT_AXLE_Z-STEER_PIVOT_Z);
  const frontX=Math.sin(steer)*(FRONT_AXLE_Z-STEER_PIVOT_Z);
  const front=wheelSurface(walk,x+b*frontX+a*frontZ,z-a*frontX+b*frontZ,yaw+steer,floor)??floor;
  const rear=wheelSurface(walk,x+a*REAR_AXLE_Z,z+b*REAR_AXLE_Z,yaw,floor)??floor;
  const pitch=T.MathUtils.clamp(Math.atan2(front-rear,BIKE_WHEELBASE),-.58,.58);
  const center=(front*REAR_AXLE_Z-rear*FRONT_AXLE_Z)/BIKE_WHEELBASE;
  return {pitch,center};
}

function keepTiresAboveRoad(walk,bike,group,floor) {
  bike.updateWorldMatrix(true,true);
  let correction=0;
  for (const wheel of bike.userData.wheels) {
    wheel.getWorldPosition(wheelSpot);
    wheel.getWorldQuaternion(wheelQ);
    const x=(wheelSpot.x-group.position.x)/walk.scale;
    const z=(wheelSpot.z-group.position.z)/walk.scale;
    // Spin does not change the axle across the wheel.
    wheelAxis.set(1,0,0).applyQuaternion(wheelQ);
    const yaw=Math.atan2(-wheelAxis.z,wheelAxis.x);
    const road=wheelSurface(walk,x,z,yaw,floor);
    if (road===undefined) continue;
    const hubHeight=(wheelSpot.y-group.position.y)/walk.scale;
    const clearance=BICYCLE_WHEEL_RADIUS*Math.sqrt(Math.max(0,1-wheelAxis.dot(upAxis)**2));
    correction=Math.max(correction,road+clearance+.006-hubHeight);
  }
  bike.position.y+=correction;
}

async function addRoadsideBikes(group,walk,requestRender) {
  const response=await fetch(new URL('../../assets/echo-navigation.json',import.meta.url));
  if (!response.ok) return;
  const {cells,width,height,x,z,step}=decodeGrid(await response.json());
  const candidates=[];
  const sample=(col,row)=>cells[row*width+col];
  for (let row=3;row<height-3;row++) {
    for (let col=3;col<width-3;col++) {
      if (sample(col,row)!==3) continue;
      const edge=[[1,0],[-1,0],[0,1],[0,-1]].find(([dx,dz])=>
        sample(col+dx,row+dz)===1 ||
        (sample(col+dx,row+dz)===2 && sample(col+2*dx,row+2*dz)===1));
      if (!edge) continue;
      candidates.push({x:x+col*step,z:z+row*step,yaw:edge[0]?0:Math.PI/2});
    }
  }
  // Seed the shuffle so bikes remain in the same places after a refresh.
  let seed=0x718a4683;
  for (let i=candidates.length-1;i>0;i--) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const j=seed%(i+1);
    [candidates[i],candidates[j]]=[candidates[j],candidates[i]];
  }
  const stations=PLACES.flatMap(place=>[place.spot,place.bike].filter(Boolean));
  const points=[];
  for (const p of candidates) {
    if (stations.some(([a,b])=>Math.hypot(a-p.x,b-p.z)<8) ||
        points.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<12) || !walk.canLandAt(p)) continue;
    const floor=walk.surfaceAt(group.position.x+p.x*walk.scale,group.position.z+p.z*walk.scale);
    if (floor===undefined) continue;
    const level=(floor-group.position.y)/walk.scale;
    const fit=wheelProfile(walk,p.x,p.z,p.yaw,0,level);
    const index=points.length;
    const home={...p,y:fit.center+.018,pitch:fit.pitch};
    points.push({...home,home,id:`roadside:${index}`,index,red:index%5===4});
    if (points.length===180) break;
  }
  const template=bikeModel();
  template.updateMatrixWorld(true);
  const batches=new Map();
  template.traverse(mesh=>{
    if (!mesh.isMesh) return;
    const geometry=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    if (!batches.has(mesh.material)) batches.set(mesh.material,[]);
    batches.get(mesh.material).push(geometry);
    if (mesh.geometry !== saddleGeometry) mesh.geometry.dispose();
  });
  const rack=new T.Group();
  rack.name='路边共享自行车';
  rack.userData.count=points.length;
  const transform=new T.Object3D();
  for (const [material,parts] of batches) {
    const frame=material===yellow;
    const paint=frame?yellow.clone():material;
    if (frame) paint.color.setHex(0xffffff);
    const mesh=new T.InstancedMesh(mergeGeometries(parts),paint,points.length);
    parts.forEach(part=>part.dispose());
    points.forEach((point,index)=>{
      transform.position.set(point.x,point.y,point.z);
      transform.rotation.set(point.pitch,point.yaw,0,'YXZ');
      transform.updateMatrix();
      mesh.setMatrixAt(index,transform.matrix);
      if (frame) mesh.setColorAt(index,point.red?red.color:yellow.color);
    });
    mesh.instanceMatrix.needsUpdate=true;
    rack.add(mesh);
  }
  const shadows=addContactShadows(rack,points,.85,2.15);
  function writeBike(point, visible, moved=false) {
    transform.position.set(point.x,point.y,point.z);
    transform.rotation.set(point.pitch,point.yaw,point.roll||0,'YXZ');
    transform.scale.setScalar(Number(visible));
    transform.updateMatrix();
    for (const batch of rack.children) {
      if (batch===shadows) continue;
      batch.setMatrixAt(point.index,transform.matrix);
      batch.instanceMatrix.needsUpdate=true;
      if (moved) batch.computeBoundingSphere();
    }
    transform.position.y+=(point.roll?-.25:0)+SHADOW_LIFT;
    transform.rotation.z=0;
    transform.scale.set(visible?.85:0,Number(visible),visible?2.15:0);
    transform.updateMatrix();
    shadows.setMatrixAt(point.index,transform.matrix);
    shadows.instanceMatrix.needsUpdate=true;
    if (moved) shadows.computeBoundingSphere();
  }
  group.add(rack);
  requestRender();
  return {points,writeBike};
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
export const WORLD_HUD_LAYER=2;

export function nameTag(value,{compact=false,textOnly=false}={}) {
  const surface=document.createElement('canvas');
  const ctx=surface.getContext('2d');
  const text=value.slice(0,16),font=`bold ${compact?58:37}px system-ui, sans-serif`;
  ctx.font=font;
  surface.width=compact?Math.max(92,Math.ceil(ctx.measureText(text).width)+32):512;
  surface.height=92;
  const w=surface.width;
  ctx.font=font;ctx.textAlign='center';ctx.textBaseline='middle';
  if(textOnly) {
    ctx.strokeStyle='#182333';ctx.lineWidth=7;ctx.lineJoin='round';
    ctx.strokeText(text,w/2,47,w-28);
    ctx.fillStyle='#fffdf8';
  } else {
    ctx.fillStyle='#fffdf8';ctx.beginPath();ctx.roundRect(4,5,w-8,82,compact?18:26);ctx.fill();
    ctx.strokeStyle='#ba7d89';ctx.lineWidth=5;ctx.stroke();
    ctx.fillStyle='#28374c';
  }
  ctx.fillText(text,w/2,47,w-28);
  const texture=new T.CanvasTexture(surface);
  texture.colorSpace=T.SRGBColorSpace;
  if (compact) {
    texture.generateMipmaps=false;
    texture.minFilter=T.LinearFilter;
  }
  const s=new T.Sprite(new T.SpriteMaterial({map:texture,toneMapped:false}));
  s.layers.set(WORLD_HUD_LAYER);
  s.scale.set(3.85*surface.width/512,.69,1);s.position.y=2.04;
  return s;
}

export function createWorld({scene, camera, walk, requestRender}) {
  const group=new T.Group();
  group.position.copy(walk.model.position);group.scale.copy(walk.model.scale);
  scene.add(group);
  scene.add(camera);
  camera.layers.enable(WORLD_HUD_LAYER);
  const rack=new Map();
  const all=new Map();
  const warp=(g,x,z,yaw=0)=>{
    const worldX=group.position.x+x*walk.scale,worldZ=group.position.z+z*walk.scale;
    const floor=walk.surfaceAt(worldX,worldZ);
    g.position.set(x,floor===undefined?.24:(floor-group.position.y)/walk.scale,z);
    g.rotation.y=T.MathUtils.degToRad(yaw);
  };
  function parkBike(bike,x,z,yaw=0) {
    bike.rotation.z=0;
    warp(bike,x,z,yaw);
    const floor=bike.position.y;
    const fit=wheelProfile(walk,x,z,bike.rotation.y,0,floor);
    bike.position.y=fit.center;
    bike.rotation.x=fit.pitch;
    keepTiresAboveRoad(walk,bike,group,floor);
  }
  for (const [site,kind,bearing] of [
    ['gateStorage','chest',180], ['j01Supplies','chest',180],
    ['lakeBench','bench',0], ['stadiumEquipment','chest',90]
  ]) {
    const {x,z}=STORY_SITES[site];
    if (!walk.canLandAt({x,z})) continue;
    const prop=smallObject(kind);
    prop.name=site;
    warp(prop,x,z,bearing);
    group.add(prop);
  }
  for(const place of PLACES.filter(p=>p.bike)) {
    const g=bikeModel();g.name=place.name+'借车点';addContactShadow(g,.85,2.15);const label=nameTag('借还自行车',{compact:true});label.position.y=1.55;label.scale.multiplyScalar(.70);g.add(label);
    const [x,z]=place.bike;group.add(g);parkBike(g,x,z,20);rack.set(place.id,g);
  }
  const parked=bikeModel();parked.name='停放的自行车';const parkedShadow=addContactShadow(parked,.85,2.15);parked.visible=false;group.add(parked);
  const movingBike=bikeModel();movingBike.name='玩家自行车';movingBike.visible=false;group.add(movingBike);
  const movingFrame=[];
  movingBike.traverse(node=>{if(node.material===yellow) movingFrame.push(node);});
  const ridingShadow=addContactShadow(group,.88,2.17);
  ridingShadow.visible=false;
  let pedalPhase=0, wheelPhase=0, frontWheelPhase=0, rideFloor, ridePitch=0, supportLean=0, contactKey='';
  let roadside, ridingRoadside;
  const submergedBikes=new Map();
  const iceBikes=new Map();
  const droppedBikes=new Map();
  addRoadsideBikes(group,walk,requestRender)
    .then(result=>{roadside=result;})
    .catch(error=>console.warn('路边自行车未能加载',error));

  function nearbyRoadside(p) {
    return roadside?.points.filter(bike=>bike!==ridingRoadside&&bicycleReady(bike.id)&&Math.hypot(bike.x-p.x,bike.z-p.z)<=4.5) ?? [];
  }

  const bikeCenter=new T.Vector3();
  function pickRoadside(ray,p) {
    let hit=null, nearest=Infinity;
    for (const point of nearbyRoadside(p)) {
      bikeCenter.set(point.x,point.y+.53,point.z);
      group.localToWorld(bikeCenter);
      if (ray.distanceSqToPoint(bikeCenter)>(.84*walk.scale)**2) continue;
      const depth=bikeCenter.distanceToSquared(ray.origin);
      if (depth<nearest) {nearest=depth;hit=point;}
    }
    return hit;
  }

  function parkRoadside(p, bearing) {
    if (!ridingRoadside||!walk.canLandAt(p)) return;
    const yaw=T.MathUtils.degToRad(-bearing);
    const floor=walk.rideFloor;
    const fit=wheelProfile(walk,p.x,p.z,yaw,0,floor);
    Object.assign(ridingRoadside,{x:p.x,z:p.z,y:fit.center+.018,yaw,pitch:fit.pitch,roll:0});
    rememberIceBike(ridingRoadside.id,ridingRoadside,ridingRoadside);
    roadside.writeBike(ridingRoadside,true,true);
  }
  const waypoint=new T.Group();
  waypoint.name='任务地标';
  const pinCanvas=document.createElement('canvas');
  pinCanvas.width=pinCanvas.height=128;
  const pinInk=pinCanvas.getContext('2d');
  pinInk.beginPath();
  pinInk.moveTo(64,8);pinInk.lineTo(116,56);pinInk.lineTo(64,117);pinInk.lineTo(12,56);
  pinInk.closePath();
  pinInk.fillStyle='#ffe29a';pinInk.fill();
  pinInk.strokeStyle='#3b301e';pinInk.lineWidth=7;pinInk.lineJoin='round';pinInk.stroke();
  pinInk.beginPath();pinInk.moveTo(45,51);pinInk.lineTo(64,69);pinInk.lineTo(83,51);
  pinInk.lineWidth=8;pinInk.lineCap='round';pinInk.stroke();
  const pinTexture=new T.CanvasTexture(pinCanvas);
  pinTexture.colorSpace=T.SRGBColorSpace;
  const pin=new T.Sprite(new T.SpriteMaterial({map:pinTexture,toneMapped:false,depthWrite:false,fog:false}));
  pin.scale.set(.74,.74,1);pin.position.y=1.13;
  waypoint.add(pin);
  const landing=new T.Mesh(new T.CircleGeometry(.37,4),
    new T.MeshBasicMaterial({color:0xffdf91,side:T.DoubleSide,transparent:true,opacity:.72,depthWrite:false,toneMapped:false}));
  landing.rotation.x=-Math.PI/2;landing.position.y=.055;waypoint.add(landing);
  waypoint.traverse(node=>node.layers.set(WORLD_HUD_LAYER));
  waypoint.visible=false;group.add(waypoint);
  const float=new T.Group();
  float.name='精工湖浮标';
  const floatPaint=new T.MeshStandardMaterial({color:0xdf7959,roughness:.52});
  const bobber=new T.Mesh(new T.SphereGeometry(.12,12,9),floatPaint);
  bobber.scale.set(.75,1.1,.75);bobber.position.y=.11;float.add(bobber);
  const ripple=new T.Mesh(new T.RingGeometry(.50,.56,32),new T.MeshBasicMaterial({color:0xfee6a1,side:T.DoubleSide,transparent:true,opacity:.85,depthWrite:false}));
  ripple.rotation.x=-Math.PI/2;ripple.position.y=.035;float.add(ripple);
  float.visible=false;group.add(float);
  const fishingGear=createFishingGear(scene,walk.scale);
  let floatLocation=null,floatBiting=false, fishingPhase='ready', fishingSince=0, species;
  let searchedAt='',bankTarget,iceSearch='',nearIce=false, iceTarget=false;
  function fishingIceNearby() {
    const ice=walk.physics.lakeIce;
    if(!ice?.active) return false;
    // A pond beside the lake should still be offered as ordinary fishing.
    if(fishingTarget()) return iceTarget;
    const p=walk.pose();
    const cell=Math.floor(p.x/2)+':'+Math.floor(p.z/2);
    if(cell!==iceSearch) {
      iceSearch=cell;
      const {x,z}=walk.camera.position;
      nearIce=ice.near(x,z);
    }
    return nearIce;
  }
  function fishingTarget() {
    iceTarget=false;
    if(walk.swimming||walk.flying||walk.riding) return null;
    const {x,y,z}=walk.camera.position, s=walk.scale;
    const physics=walk.physics, ice=physics.lakeIce;
    if(ice?.active) {
      const spot=ice.castTarget(x,z);
      if(spot) {
        iceTarget=true;
        return new T.Vector3(spot.x,spot.y+.08*s,spot.z);
      }
    }
    if(!physics.nearFishingWater(x,z,SHORE_FISHING_REACH*s)) return null;
    const p=walk.pose(), origin=group.position;
    const top=y+.85*s;
    const waterAt=(mx,mz)=>physics.fishingWater(origin.x+mx*s,origin.z+mz*s,top,9*s);
    const clear=(mx,my,mz)=>physics.fishingArcClear(walk.camera.position,origin.x+mx*s,my,origin.z+mz*s);
    // Recheck the water we can actually see here and at the cached target.
    // Frozen patches and repairing holes may change while we stand still.
    const progress=ice?.active ? ice.snapshot().amount : 0;
    const bucket=Math.floor(progress*24);
    const key=Math.floor(p.x*2)+':'+Math.floor(p.z*2)+':'+Math.floor(p.height*2)+':'+bucket;
    if (walk.boating) {
      const yaw=walk.boatYaw??0;
      // Cast well beyond the hull. Try the bow and both sides near obstructions.
      for(const distance of [10,6,3.4]) for(const angle of [yaw,yaw-Math.PI/2,yaw+Math.PI/2,yaw+Math.PI]) {
        const mx=p.x-distance*Math.sin(angle), mz=p.z-distance*Math.cos(angle);
        const level=waterAt(mx,mz);
        if(level!==undefined&&clear(mx,level,mz)) {
          return new T.Vector3(origin.x+mx*s,level+.08*s,origin.z+mz*s);
        }
      }
      return null;
    }
    if(waterAt(p.x,p.z)!==undefined) return null;
    if(key!==searchedAt || (bankTarget&&(waterAt(bankTarget.x,bankTarget.z)===undefined||!clear(bankTarget.x,bankTarget.y,bankTarget.z)))) {
      searchedAt=key;
      bankTarget=findShoreCast(p.x,p.z,waterAt,clear,SHORE_FISHING_REACH);
    }
    return bankTarget?new T.Vector3(origin.x+bankTarget.x*s,bankTarget.y+.08*s,origin.z+bankTarget.z*s):null;
  }
  function onFishingIce() {
    const {x,y,z}=walk.camera.position;
    return walk.physics.lakeIce.footing(x,z,y-(walk.eyeHeight??1.68)*walk.scale);
  }
  function setFishingTarget(target) {
    floatLocation=target;
    fishingPhase='ready';
    fishingSince=performance.now();
    if(target) float.position.copy(group.worldToLocal(target.clone()));
  }
  function fishingPoint() {return floatLocation;}
  function fishingMotion(phase,caught) {
    fishingPhase=phase;
    fishingSince=performance.now();
    species=caught;
    requestRender();
  }
  function fishingPose(now) {
    return walk.actorFishing&&floatLocation?{phase:fishingPhase,elapsed:(now-fishingSince)/1000,target:floatLocation}:null;
  }
  function tickFishing(now,hand) {
    const pose=fishingPose(now);
    fishingGear.update({now,hand:pose&&hand,target:floatLocation,phase:pose?.phase,elapsed:pose?.elapsed,species,active:float.visible});
    if(pose) requestRender();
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
    if (active) iceBikes.delete(station);
    if (movingBike.visible!==active) {rideFloor=undefined;ridePitch=0;supportLean=0;contactKey='';}
    if (ridingRoadside) roadside.writeBike(ridingRoadside,bicycleReady(ridingRoadside.id));
    ridingRoadside=roadside?.points.find(bike=>bike.id===station);
    if (ridingRoadside) roadside.writeBike(ridingRoadside,false);
    for (const part of movingFrame) part.material=ridingRoadside?.red?red:yellow;
    movingBike.visible=active;
    ridingShadow.visible=active;
    for(const [id,g] of rack) g.visible=bicycleReady(id)&&(station||parking?.phase)!==id;
    parked.visible=Boolean(parking&&bicycleReady(parking.phase));
    if(parked.visible) {
      parkBike(parked,parking.x,parking.z,-parking.bearing);
      parkedShadow.visible=!parking.roll;
      if(parking.y!==undefined) {
        parked.position.y=parking.y;
        parked.rotation.x=parking.pitch;
        parked.rotation.z=parking.roll;
      }
      rememberIceBike(parking.phase,parking,null,parked);
    }
    requestRender();
  }
  function bicycleReady(id) {
    return !submergedBikes.has(id)&&!droppedBikes.has(id);
  }
  function detachedBike(source,point) {
    const mesh=bikeModel();
    mesh.position.copy(source.position);
    mesh.rotation.copy(source.rotation);
    if(point?.red) mesh.traverse(part=>{if(part.material===yellow) part.material=red;});
    group.add(mesh);
    return mesh;
  }
  function removeBikeMesh(mesh) {
    group.remove(mesh);
    mesh.traverse(part=>{if(part.isMesh&&part.geometry!==saddleGeometry) part.geometry.dispose();});
  }
  function dropBike(parking,speed) {
    const mesh=detachedBike(movingBike,ridingRoadside);
    mesh.name='滑行的自行车';
    mesh.position.x=parking.x;
    mesh.position.z=parking.z;
    mesh.rotation.y=T.MathUtils.degToRad(-parking.bearing);
    mesh.userData.steering.rotation.y=movingBike.userData.steering.rotation.y;
    mesh.userData.wheels.forEach((wheel,i)=>{wheel.rotation.x=movingBike.userData.wheels[i].rotation.x;});
    droppedBikes.set(parking.phase,{mesh,parking,speed,roadside:ridingRoadside,tip:0,
      initialLean:mesh.rotation.z,onIce:bicycleIceAt(parking.x,parking.z,mesh.position.y)});
  }
  function cancelBikeDrop(id) {
    const bike=droppedBikes.get(id);
    if(!bike) return;
    removeBikeMesh(bike.mesh);
    droppedBikes.delete(id);
  }
  function bicycleIceAt(x,z,y) {
    const s=walk.scale;
    const surface=walk.physics.lakeIce.surface(group.position.x+x*s,group.position.z+z*s);
    return surface!==undefined&&Math.abs(group.position.y+y*s-surface)<.72*s;
  }
  function rememberIceBike(id,parking,point,mesh) {
    if (bicycleIceAt(parking.x,parking.z,mesh?.position.y??parking.y)) {
      iceBikes.set(id,{parking,point,mesh});
    }
  }
  function openLakeUnder(x,z,y) {
    const s=walk.scale, wx=group.position.x+x*s, wz=group.position.z+z*s;
    const top=group.position.y+(y+1.5)*s;
    const water=walk.physics.water(wx,wz,top,3*s);
    const lake=walk.physics.lakeWater(wx,wz,top,3*s);
    if(water!==undefined&&lake!==undefined&&Math.abs(water-lake)<.03*s) return lake;
  }
  function updateIceBikes(now) {
    for(const [id,{parking,point,mesh}] of iceBikes) {
      const water=openLakeUnder(parking.x,parking.z,mesh?.position.y??parking.y);
      if(water===undefined) continue;
      iceBikes.delete(id);
      parking.sunk=true;
      let copy;
      if (mesh) {
        copy=detachedBike(mesh,point);
        mesh.visible=false;
      } else {
        copy=bikeModel();
        copy.position.set(parking.x,parking.y,parking.z);
        copy.rotation.set(parking.pitch??0,parking.yaw??0,parking.roll??0,'YXZ');
        if (point?.red) copy.traverse(part=>{if(part.material===yellow) part.material=red;});
        group.add(copy);
        roadside.writeBike(point,false);
      }
      sinkBike(id,water,now,copy,point);
    }
  }
  function updateDroppedBikes(now,dt) {
    if(dt<=0) return;
    for(const [id,bike] of droppedBikes) {
      const {mesh,parking}=bike;
      const thaw=bike.onIce?openLakeUnder(parking.x,parking.z,mesh.position.y):undefined;
      if(thaw!==undefined) {
        droppedBikes.delete(id);
        parking.sunk=true;
        sinkBike(id,thaw,now,mesh,bike.roadside);
        continue;
      }
      const yaw=mesh.rotation.y, a=Math.sin(yaw), b=Math.cos(yaw);
      const scale=walk.scale;
      let floor=(walk.walkableGround(group.position.x+parking.x*scale,group.position.z+parking.z*scale)-group.position.y)/scale;
      if(!Number.isFinite(floor)) floor=mesh.position.y;
      if(bike.speed) {
        const direction=Math.sign(bike.speed);
        const speed=Math.max(0,Math.abs(bike.speed)-7.2*dt);
        const travel=(Math.abs(bike.speed)+speed)*.5*Math.min(dt,Math.abs(bike.speed)/7.2)*direction;
        const x=parking.x-a*travel,z=parking.z-b*travel;
        const wx=group.position.x+x*scale,wz=group.position.z+z*scale;
        const frontX=wx-a*.65*direction*scale,frontZ=wz-b*.65*direction*scale;
        const ground=walk.walkableGround(wx,wz);
        const water=walk.physics.water(wx,wz,group.position.y+(floor+.75)*scale,5*scale);
        if(water!==undefined&&(ground===undefined||ground<water-.24*scale)) {
          mesh.position.x=x;
          mesh.position.z=z;
          droppedBikes.delete(id);
          parking.sunk=true;
          sinkBike(id,water,now,mesh,bike.roadside);
          continue;
        }
        const nextFloor=(ground-group.position.y)/scale;
        if(Math.abs(nextFloor-floor)<=.35&&walk.physics.clearAt(frontX,ground,frontZ)) {
          mesh.position.x=parking.x=x;
          mesh.position.z=parking.z=z;
          floor=nextFloor;
          for(const wheel of mesh.userData.wheels) wheel.rotation.x-=travel/BICYCLE_WHEEL_RADIUS;
          bike.speed=speed*direction;
        } else bike.speed=0;
      }
      mesh.userData.steering.rotation.y=T.MathUtils.damp(mesh.userData.steering.rotation.y,0,10,dt);
      const fit=wheelProfile(walk,parking.x,parking.z,yaw,mesh.userData.steering.rotation.y,floor);
      mesh.position.y=fit.center;
      mesh.rotation.x=fit.pitch;
      if(!bike.speed) {
        bike.tip=Math.min(1,bike.tip+dt/.48);
        const side=bike.initialLean>0?1:-1;
        mesh.rotation.z=T.MathUtils.lerp(bike.initialLean,side*1.53,bike.tip*bike.tip);
        const gripClearance=(GRIP_SIDE+.048)*Math.sin(Math.abs(mesh.rotation.z))-GRIP_Y*Math.cos(mesh.rotation.z);
        mesh.position.y+=Math.max(0,gripClearance);
      }
      keepTiresAboveRoad(walk,mesh,group,floor);
      bike.onIce=bicycleIceAt(parking.x,parking.z,mesh.position.y);
      if(bike.tip===1) {
        const pose={x:parking.x,z:parking.z,y:mesh.position.y,yaw,pitch:mesh.rotation.x,roll:mesh.rotation.z};
        Object.assign(parking,pose);
        cancelBikeDrop(id);
        if(bike.roadside) {
          Object.assign(bike.roadside,pose);
          rememberIceBike(id,bike.roadside,bike.roadside);
          roadside.writeBike(bike.roadside,true,true);
        } else rider(false,null,parking);
      }
      requestRender();
    }
  }
  function sinkBike(id,water,now,mesh=detachedBike(movingBike,ridingRoadside),point=ridingRoadside) {
    mesh.name='落水的自行车';
    const s=walk.scale;
    const bottom=walk.physics.support(group.position.x+mesh.position.x*s,
      group.position.z+mesh.position.z*s,water-.06*s,12*s);
    submergedBikes.set(id,{mesh,started:now,height:mesh.position.y,tilt:mesh.rotation.z,
      bottom:((bottom??water-1.6*s)-group.position.y)/s,roadside:point});
  }
  function updateSubmergedBikes(now) {
    for(const [id,bike] of submergedBikes) {
      const elapsed=(now-bike.started)/1000;
      const t=Math.min(1,elapsed/1.6);
      if(bike.mesh.visible) {
        bike.mesh.position.y=T.MathUtils.lerp(bike.height,bike.bottom,t*t);
        bike.mesh.rotation.z=T.MathUtils.lerp(bike.tilt,1.15,t);
        bike.mesh.visible=t<1;
        requestRender();
      }
      if(elapsed<30) continue;
      removeBikeMesh(bike.mesh);
      submergedBikes.delete(id);
      if(bike.roadside) {
        Object.assign(bike.roadside,bike.roadside.home,{roll:0});
        roadside.writeBike(bike.roadside,true,true);
      }
      const station=rack.get(id);
      if(station) station.visible=true;
      requestRender();
    }
  }
  function updateRide(p,dt) {
    if(!movingBike.visible) return;
    const floor=walk.rideFloor, yaw=T.MathUtils.degToRad(-walk.bicycleBearing);
    const steer=walk.bikeSteer||0;
    const stand=walk.grounded && ((walk.bikeSpeed||0)<.24||walk.bikeReversing);
    supportLean=T.MathUtils.damp(supportLean,stand?-.24:0,10,dt);
    const lean=(walk.bikeLean||0)+supportLean;
    const nextKey=[p.x,p.z,floor,yaw,steer,lean].map(value=>Math.round(value*1000)).join(':');
    if (nextKey!==contactKey) {
      const supported=walk.grounded||walk.lift<.45;
      const fit=supported?wheelProfile(walk,p.x,p.z,yaw,steer,floor):{center:floor,pitch:0};
      // Both the bicycle frame and rider use this pitch; the clearance pass catches the lip of steps.
      movingBike.position.set(p.x,fit.center,p.z);
      movingBike.rotation.set(fit.pitch,yaw,lean,'YXZ');
      movingBike.userData.steering.rotation.y=steer;
      if (supported) keepTiresAboveRoad(walk,movingBike,group,floor);
      ridingShadow.position.set(p.x,(supported ? fit.center : floor)+SHADOW_LIFT,p.z);
      ridingShadow.rotation.set(fit.pitch,yaw,0,'YXZ');
      rideFloor=movingBike.position.y;
      ridePitch=fit.pitch;
      contactKey=nextKey;
    }
    const speed=walk.bikeSpeed||0;
    const roll=Math.sign(walk.driveSpeed||0)*speed*dt/BICYCLE_WHEEL_RADIUS;
    wheelPhase=(wheelPhase-roll)%(2*Math.PI);
    frontWheelPhase=(frontWheelPhase-roll/Math.cos(walk.bikeSteer||0))%(2*Math.PI);
    if (speed>.12&&walk.axes().f>0&&!walk.keys.has('Space')&&!walk.bikeReversing) pedalPhase=(pedalPhase-Math.min(11,speed*1.18)*dt)%(2*Math.PI);
    const [frontWheel,rearWheel]=movingBike.userData.wheels;
    frontWheel.rotation.x=frontWheelPhase;
    rearWheel.rotation.x=wheelPhase;
    movingBike.userData.crank.rotation.x=pedalPhase;
    for (const pedal of movingBike.userData.pedals) pedal.rotation.x=-pedalPhase;
    if (dt>0) requestRender();
  }
  function target(p) {
    waypoint.visible=!!p;
    if(p) warp(waypoint,p.x,p.z);
    requestRender();
  }
  function detail(p) {
    for (const bike of rack.values()) {
      const label=bike.children.find(child=>child.isSprite);
      const show=Math.hypot(p.x-bike.position.x,p.z-bike.position.z)<19;
      if(label.visible!==show) { label.visible=show;requestRender(); }
    }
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
  return {updateBoards, preview, rider, nearbyRoadside, pickRoadside, parkRoadside, dropBike, cancelBikeDrop, updateDroppedBikes, updateRide, sinkBike, updateIceBikes, updateSubmergedBikes, bicycleReady, pedalAngle:()=>movingBike.visible?pedalPhase:undefined, bikeFloor:()=>rideFloor, bikePitch:()=>ridePitch, bikeLean:()=>movingBike.rotation.z, target, detail, canPlace, fishingCast, fishingPoint, fishingTarget, fishingIceNearby, onFishingIce, setFishingTarget, fishingMotion, fishingPose, tickFishing};
}
