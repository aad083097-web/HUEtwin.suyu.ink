import { makeContentModel } from './campus-content-model.js?v=20261217-jlu16';
import * as T from 'three';
import { PLACES, STORY_SITES } from './world.mjs';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { decodeGrid } from './route-worker.js';
import { loadNavigation } from './navigation-data.js';
import {
  BICYCLE_RIG, BICYCLE_STEP_HEIGHT,
} from '../ride-tuning.mjs';
import { createFishingGear } from './fishing-gear.js';
import { trackWorldLabel, attachScreenLabels, releaseWorldLabel } from './screen-labels.js';
import { makeElectricScooter } from './electric-scooter.js';
import { createScooterPool, makeParkedScooterAnchor } from './parked-scooters.js?v=20261217-jlu16';
import { fx } from '../materialFx.js?v=20261217-jlu16';
import { bikeModel, distantBikeModel } from './bicycle-model.js';
import { findShoreCast, SHORE_FISHING_REACH } from './shore-cast.mjs';
import { addContactShadow, addContactShadows, SHADOW_LIFT } from './contact-shadow.js';
import { mergeStaticGroup, mergeBakedStatic } from '../static-merge.js?v=20261217-jlu16';

const wood = new T.MeshStandardMaterial({color:0x845034,roughness:.86});
const paper = new T.MeshStandardMaterial({color:0xe9dbad,roughness:.78});
const ink = new T.MeshStandardMaterial({color:0x182e29,roughness:.66});
const signal = new T.MeshStandardMaterial({color:0xeebc67,emissive:0xa2722d,emissiveIntensity:.46});
const muted = new T.MeshStandardMaterial({color:0x9ba97c,transparent:true,opacity:.62,depthWrite:false});

function box(parent,material,x,y,z,sx,sy,sz) {
  const mesh=new T.Mesh(new T.BoxGeometry(sx,sy,sz),material);
  mesh.position.set(x,y,z); parent.add(mesh); return mesh;
}
const TIRE_SAMPLES=[-.75,-.375,0,.375,.75];
const wheelAxis=new T.Vector3();
const upAxis=new T.Vector3(0,1,0);
const wheelSpot=new T.Vector3();
const wheelQ=new T.Quaternion();

function wheelSurface(walk,x,z,yaw,floor,radius,rise) {
  const {scale:s,model,baseY,physics}=walk;
  const top=baseY+(floor+rise)*s;
  let h=-Infinity;
  const a=Math.sin(yaw),b=Math.cos(yaw);
  for (const sample of TIRE_SAMPLES) {
    const along=sample*radius;
    const wx=model.position.x+(x+a*along)*s;
    const wz=model.position.z+(z+b*along)*s;
    const circle=Math.sqrt(radius**2-along**2);
    const floorY=physics.support(wx,wz,top,(rise+1.08)*s);
    if (floorY!==undefined) h=Math.max(h,(floorY-baseY)/s+circle-radius);
  }
  for (const side of [-.029,.029]) {
    const edge=physics.support(model.position.x+(x+b*side)*s,model.position.z+(z-a*side)*s,
      top,(rise+1.08)*s);
    if (edge!==undefined) h=Math.max(h,(edge-baseY)/s-.02);
  }
  return Number.isFinite(h)?h:undefined;
}

function wheelProfile(walk,x,z,yaw,steer,floor,rig=BICYCLE_RIG,rise=BICYCLE_STEP_HEIGHT+.10) {
  const {front:frontAxle,rear:rearAxle,steer:pivot,radius}=rig;
  const a=Math.sin(yaw),b=Math.cos(yaw);
  const frontZ=pivot+Math.cos(steer)*(frontAxle-pivot);
  const frontX=Math.sin(steer)*(frontAxle-pivot);
  const front=wheelSurface(walk,x+b*frontX+a*frontZ,z-a*frontX+b*frontZ,yaw+steer,floor,radius,rise)??floor;
  const rear=wheelSurface(walk,x+a*rearAxle,z+b*rearAxle,yaw,floor,radius,rise)??floor;
  const pitch=T.MathUtils.clamp(Math.atan2(front-rear,rearAxle-frontAxle),-.58,.58);
  const center=(front*rearAxle-rear*frontAxle)/(rearAxle-frontAxle);
  return {pitch,center};
}

const wheelScale=new T.Vector3();

function keepTiresAboveRoad(walk,bike,group,floor,rise=BICYCLE_STEP_HEIGHT+.10) {
  let correction=0;
  const radius=(bike.userData.rig??BICYCLE_RIG).radius;
  for (const wheel of bike.userData.wheels) {
    wheel.updateWorldMatrix(true,false);
    wheel.matrixWorld.decompose(wheelSpot,wheelQ,wheelScale);
    const x=(wheelSpot.x-group.position.x)/walk.scale;
    const z=(wheelSpot.z-group.position.z)/walk.scale;
    // Spin does not change the axle across the wheel.
    wheelAxis.set(1,0,0).applyQuaternion(wheelQ);
    const yaw=Math.atan2(-wheelAxis.z,wheelAxis.x);
    const road=wheelSurface(walk,x,z,yaw,floor,radius,rise);
    if (road===undefined) continue;
    const hubHeight=(wheelSpot.y-group.position.y)/walk.scale;
    const clearance=radius*Math.sqrt(Math.max(0,1-wheelAxis.dot(upAxis)**2));
    correction=Math.max(correction,road+clearance+.006-hubHeight);
  }
  bike.position.y+=correction;
}

async function addRoadsideBikes(group,walk,requestRender,visibility) {
  const {cells,width,height,x,z,step}=decodeGrid(await loadNavigation());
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
  // Keep the established roadside spawn density and IDs on each device.
  const touch=document.documentElement.classList.contains('touch-campus-page');
  const bikeLimit=touch?72:180;
  const bikeStride=touch?3:1;
  let accepted=0;
  let sliceAt=performance.now();
  for (const p of candidates) {
    if (performance.now()-sliceAt>=4) {
      await new Promise(resolve=>setTimeout(resolve,0));
      sliceAt=performance.now();
    }
    if (stations.some(([a,b])=>Math.hypot(a-p.x,b-p.z)<8) ||
        points.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<12) || !walk.canLandAt(p)) continue;
    const floor=walk.surfaceAt(group.position.x+p.x*walk.scale,group.position.z+p.z*walk.scale);
    if (floor===undefined) continue;
    const level=(floor-group.position.y)/walk.scale;
    const fit=wheelProfile(walk,p.x,p.z,p.yaw,0,level);
    // 抽样只影响「摆几辆」，最近的车站附近仍会补齐：先按步长取，再由后面的补充逻辑兜底。
    if (accepted++%bikeStride) continue;
    const index=points.length;
    const home={...p,y:fit.center+.018,pitch:fit.pitch};
    points.push({...home,home,id:`roadside:${index}`,index});
    if (points.length>=bikeLimit) break;
  }
  const rack=new T.Group();
  rack.name='路边共享自行车';
  rack.userData.count=points.length;
  const transform=new T.Object3D();
  function makeBatches(template) {
    template.updateMatrixWorld(true);
    const materials=new Map();
    template.traverse(mesh=>{
      if (!mesh.isMesh) return;
      const geometry=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      if (!materials.has(mesh.material)) materials.set(mesh.material,[]);
      materials.get(mesh.material).push(geometry);
    });
    return Array.from(materials,([material,parts])=>{
      const mesh=new T.InstancedMesh(mergeGeometries(parts),material,points.length);
      parts.forEach(part=>part.dispose());
      mesh.count=0;
      mesh.frustumCulled=false; // Each instance is already tested against this frame's camera.
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      rack.add(mesh);
      return mesh;
    });
  }
  const near=makeBatches(bikeModel());
  const far=makeBatches(distantBikeModel());
  const shadows=addContactShadows(rack,points,.85,2.15);
  shadows.frustumCulled=false;
  shadows.instanceMatrix.setUsage(T.DynamicDrawUsage);
  shadows.count=0;
  const drawMeshes=[...near,...far,shadows];
  const center=new T.Vector3();
  const bounds=new T.Box3();
  const padding=new T.Vector3(1.12,1.12,1.12).multiplyScalar(walk.scale);
  let revision=0, previousRevision=-1, previousView=-1;
  visibility.addInstances(view=>{
    if (previousView===view.version&&previousRevision===revision) return;
    previousView=view.version;
    previousRevision=revision;
    for (const mesh of drawMeshes) mesh.count=0;
    for (const point of points) {
      if (point.hidden) continue;
      center.set(point.x,point.y+.46,point.z).applyMatrix4(rack.matrixWorld);
      const distance=center.distanceToSquared(view.eye)/(walk.scale**2);
      const nearLimit=touch?19:27, farLimit=touch?61:90;
      if (distance>farLimit**2) continue;
      bounds.min.copy(center).sub(padding);
      bounds.max.copy(center).add(padding);
      if (!view.frustum.intersectsBox(bounds)||view.occluded(bounds)) continue;
      const detailed=distance<nearLimit**2;
      transform.position.set(point.x,point.y,point.z);
      transform.rotation.set(point.pitch,point.yaw,point.roll||0,'YXZ');
      transform.scale.setScalar(1);
      transform.updateMatrix();
      for (const mesh of detailed?near:far) mesh.setMatrixAt(mesh.count++,transform.matrix);
      if (detailed) {
        transform.position.y+=(point.roll?-.25:0)+SHADOW_LIFT;
        transform.rotation.z=0;
        transform.scale.set(.85,1,2.15);
        transform.updateMatrix();
        shadows.setMatrixAt(shadows.count++,transform.matrix);
      }
    }
    for (const mesh of drawMeshes) {
      // 没有实例的 InstancedMesh 仍算一次绘制调用，藏掉
      mesh.visible = mesh.count > 0;
      if (!mesh.count) continue;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0,mesh.count*16);
      mesh.instanceMatrix.needsUpdate=true;
    }
  });
  function writeBike(point,visible) {
    point.hidden=!visible;
    revision++;
  }
  group.add(rack);
  requestRender();
  return {points,writeBike,group:rack};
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

// color：文字颜色（好友/队友的名牌要换色，默认保持原样）
// 世界里的名字/牌子：不再画进 canvas 贴图（走近必糊、缩放再糊一次），
// 改成屏幕空间的 DOM 文字 —— 浏览器直接渲染矢量字，字号按距离自适应。
export function nameTag(value,{compact=false,textOnly=false,color='',sub='',className='',sizeScale=1,lines=false}={}) {
  const text=String(value ?? '').slice(0,24);
  const node=new T.Object3D();
  node.name='screen-label:'+text;
  node.position.y=2.04;
  node.userData.nameTag=true;
  trackWorldLabel(node,{text,sub,compact,textOnly,color,className,sizeScale,lines});
  return node;
}

export function createWorld({scene, camera, walk, requestRender, content, obstacles, visibility}) {
  const group=new T.Group();
  group.position.copy(walk.model.position);group.scale.copy(walk.model.scale);
  scene.add(group);
  scene.add(camera);
  camera.layers.enable(WORLD_HUD_LAYER);
  attachScreenLabels(camera, walk.canvas, walk.physics.lineBlocked);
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
    const fit=wheelProfile(walk,x,z,bike.rotation.y,0,floor,bike.userData.rig);
    bike.position.y=fit.center;
    bike.rotation.x=fit.pitch;
    keepTiresAboveRoad(walk,bike,group,floor);
  }

  // ---- 停着的车也要挡人 ----
  const vehicleBox=new T.Box3(), vehicleSize=new T.Vector3(), vehicleCenter=new T.Vector3();
  function syncVehicleCollider(key, mesh, on) {
    if (!obstacles) return;
    if (!on) { obstacles.remove(key); return; }
    mesh.updateWorldMatrix(true, false);
    vehicleBox.setFromObject(mesh);
    vehicleBox.getSize(vehicleSize);
    vehicleBox.getCenter(vehicleCenter);
    if (vehicleSize.x < .05 || vehicleSize.y < .05 || vehicleSize.z < .05) return;
    const s=walk.scale, m=walk.model;
    obstacles.box(key, {
      x:(vehicleCenter.x-m.position.x)/s, y:(vehicleCenter.y-m.position.y)/s, z:(vehicleCenter.z-m.position.z)/s,
      hx:vehicleSize.x/2/s*.9, hy:vehicleSize.y/2/s, hz:vehicleSize.z/2/s*.9,
    });
  }
  const storyProps=[];
  for (const [site,kind,bearing] of [
    ['gateStorage','chest',180], ['j01Supplies','chest',180],
    ['lakeBench','bench',0], ['stadiumEquipment','chest',90]
  ]) {
    const {x,z}=STORY_SITES[site];
    if (!walk.canLandAt({x,z})) continue;
    const prop=smallObject(kind);
    mergeBakedStatic(prop);
    mergeStaticGroup(prop);
    prop.name=site;
    warp(prop,x,z,bearing);
    group.add(prop);
    storyProps.push(prop);
  }
  for(const place of PLACES.filter(p=>p.bike)) {
    const g=bikeModel();mergeBakedStatic(g,{ignoreKeys:['steering','wheels','crank','pedals']});g.name=place.name+'借车点';addContactShadow(g,.85,2.15);const label=nameTag('借还自行车',{compact:true});label.position.y=1.55;label.scale.multiplyScalar(.70);g.add(label);
    const [x,z]=place.bike;group.add(g);parkBike(g,x,z,20);rack.set(place.id,g);
    syncVehicleCollider('bike:rack:'+place.id, g, true);
  }
  const scooterParking = [
    ['南门', 24, 538.5, 180, 3],
    ['图书馆', 50, 288, 20, 3],
    ['J01 教学楼', -168, 142, 34, 2],
    ['精工湖', -42, -40, 0, 2],
  ];
  const scooters = new T.Group();
  scooters.name = '校园电单车';
  const scooterPool = createScooterPool(scooters);
  const scooterPoints=[];
  group.add(scooters);
  for (const [name, x, z, bearing, count] of scooterParking) {
    const yaw = T.MathUtils.degToRad(bearing);
    for (let i = 0; i < count; i++) {
      const scooter = makeParkedScooterAnchor(scooterPool, { name: name + '电单车 ' + (i + 1), shadowScale: [.74, 1.92] });
      const offset = i * 1.03;
      const px=x+offset*Math.cos(yaw), pz=z-offset*Math.sin(yaw);
      scooters.add(scooter);
      parkBike(scooter,px,pz,bearing+180);
      const home={x:px,z:pz,y:scooter.position.y,yaw:scooter.rotation.y,pitch:scooter.rotation.x,roll:0};
      scooterPoints.push({...home,home,id:`scooter:${scooterPoints.length}`,scooter:true,mesh:scooter});
      syncVehicleCollider('bike:'+`scooter:${scooterPoints.length-1}`, scooter, true);
    }
  }
  const customTypes=new Map((content?.types??[]).map(type=>[type.id,type]));
  for(const point of content?.placements??[]) {
    if(point.kind!=='scooter'&&point.kind!=='bicycle') continue;
    const scooter=point.kind==='scooter';
    const type=customTypes.get(point.type);
    // 普通投放电单车与固定停放点共用实例池；带自定义外观的保留独立模型（等自定义模型异步替换）
    const pooled=scooter&&!type;
    const vehicle=pooled?makeParkedScooterAnchor(scooterPool,{name:point.name,shadowScale:[.8,2]}):(scooter?makeElectricScooter():bikeModel());
    if(!pooled) mergeStaticGroup(vehicle);
    vehicle.name=point.name;
    scooters.add(vehicle);
    parkBike(vehicle,point.x,point.z,-point.bearing);
    const home={x:point.x,z:point.z,y:vehicle.position.y,yaw:vehicle.rotation.y,pitch:vehicle.rotation.x,roll:0};
    const item={...home,home,id:point.id,scooter,mesh:vehicle,type};
    scooterPoints.push(item);
    if (type) {
      const visibleParts=vehicle.children.slice();
      void makeContentModel(type).then(({root})=>{
        mergeStaticGroup(root);
        for (const child of visibleParts) child.visible=false;
        vehicle.add(root);
        requestRender();
      }).catch(error=>console.warn('投放车辆使用内置模型',error));
    }
    if(!pooled) addContactShadow(vehicle,.8,2);
  }
  const parked=bikeModel();mergeBakedStatic(parked,{ignoreKeys:['steering','wheels','crank','pedals']});parked.name='停放的自行车';const parkedShadow=addContactShadow(parked,.85,2.15);parked.visible=false;group.add(parked);
  const stockVehicles=[...rack.values(),...scooterPoints.filter(point=>!point.type).map(point=>point.mesh),parked];
  const vehicleSphere=new T.Sphere();
  const viewBox=new T.Box3(), vehiclePadding=new T.Vector3();
  const vehicleRange=90*walk.scale;
  vehicleSphere.radius=1.4*walk.scale;
  vehiclePadding.setScalar(vehicleSphere.radius);
  visibility.addInstances(view=>{
    for (const vehicle of stockVehicles) {
      if (!vehicle.visible) continue;
      vehicleSphere.center.set(0,.48,0).applyMatrix4(vehicle.matrixWorld);
      if (vehicleSphere.center.distanceToSquared(view.eye)>vehicleRange**2 ||
          !view.frustum.intersectsSphere(vehicleSphere)) {
        view.hide(vehicle);
        continue;
      }
      viewBox.min.copy(vehicleSphere.center).sub(vehiclePadding);
      viewBox.max.copy(vehicleSphere.center).add(vehiclePadding);
      if (view.occluded(viewBox)) view.hide(vehicle);
    }
    scooterPool.update(view);
  });
  const movingBicycle=bikeModel({parked:false});
  const movingScooter=makeElectricScooter({parked:false});
  movingBicycle.name='玩家自行车';movingScooter.name='玩家电单车';
  movingBicycle.visible=movingScooter.visible=false;
  group.add(movingBicycle,movingScooter);
  const scooterSteering=movingScooter.userData.steering;
  const headlightIntensity=130*walk.scale**2;
  const scooterHeadlight=new T.SpotLight(0xffeed5,0,22*walk.scale,.36,.65,2);
  scooterHeadlight.name='电单车前灯';
  const lightOrigin=new T.Vector3(0,1.18,-.09);
  const lightAim=new T.Vector3(0,.22,-10);
  // Keep the light in the render list even when the scooter mesh is hidden.
  group.add(scooterHeadlight,scooterHeadlight.target);
  const lens=scooterSteering.children.find(mesh=>mesh.material?.name==='电单车灯罩');
  if (lens) lens.material=lens.material.clone();
  function setHeadlight(enabled) {
    const intensity=enabled?headlightIntensity:0;
    if (scooterHeadlight.intensity===intensity) return;
    scooterHeadlight.intensity=intensity;
    if (lens) lens.material.emissiveIntensity=enabled?1.2:.24;
    requestRender();
  }
  let movingBike=movingBicycle;
  let rideSkin, rideSkinParts;
  function resetRideSkin() {
    rideSkin?.removeFromParent();
    if(rideSkinParts) for(const [node,visible] of rideSkinParts) node.visible=visible;
    rideSkin=rideSkinParts=undefined;
  }
  const ridingShadow=addContactShadow(group,.88,2.17);
  ridingShadow.visible=false;
  let pedalPhase=0, wheelPhase=0, frontWheelPhase=0, rideFloor, ridePitch=0, supportLean=0, groundKey='', contactLean, contactFit;
  let roadside, ridingShared;
  const submergedBikes=new Map();
  const iceBikes=new Map();
  const droppedBikes=new Map();
  let boardsVisible=true, vehiclesVisible=true;
  const loadRoadsideBikes=()=>addRoadsideBikes(group,walk,requestRender,visibility)
    .then(result=>{
      roadside=result;
      if (!vehiclesVisible && roadside?.group) roadside.group.visible=false;
      requestRender(3);
    })
    .catch(error=>console.warn('路边自行车未能加载',error));
  // 手机：路边车是装饰性背景，延后 2.5 秒再建，避开进游戏头几秒的模型/合批高峰
  if (document.documentElement.classList.contains('touch-campus-page')) setTimeout(loadRoadsideBikes,2500);
  else loadRoadsideBikes();

  function nearbyRoadside(p) {
    if (!vehiclesVisible) return [];
    const nearby=bike=>bike!==ridingShared&&bicycleReady(bike.id)&&Math.hypot(bike.x-p.x,bike.z-p.z)<=4.5;
    return [...(roadside?.points.filter(nearby)??[]),...scooterPoints.filter(nearby)];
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

  function writeShared(point,visible,moved=false) {
    if (!point.mesh) {
      roadside.writeBike(point,visible);
      return;
    }
    const {mesh}=point;
    mesh.visible=visible;
    // 骑走了就把车位的碰撞体撤掉，还回来再放上
    syncVehicleCollider('bike:'+point.id, mesh, visible);
    if (moved) {
      mesh.position.set(point.x,point.y,point.z);
      mesh.rotation.set(point.pitch,point.yaw,point.roll,'YXZ');
      if (mesh.userData.steering) mesh.userData.steering.rotation.y=0;
      const shadow=mesh.children.find(child=>child.name==='接地阴影');
      if(shadow) shadow.visible=!point.roll;
      if(mesh.userData.stand) mesh.userData.stand.visible=!point.roll;
    }
  }

  function parkRoadside(p, bearing) {
    if (!ridingShared||!walk.canLandAt(p)) return;
    const yaw=T.MathUtils.degToRad(-bearing);
    const floor=parkingSupport(p.x,p.z,walk.rideFloor);
    if (floor===undefined) return;
    const fit=wheelProfile(walk,p.x,p.z,yaw,0,floor,movingBike.userData.rig,.16);
    Object.assign(ridingShared,{x:p.x,z:p.z,y:fit.center+.018,yaw,pitch:fit.pitch,roll:0});
    rememberIceBike(ridingShared.id,ridingShared,ridingShared);
    writeShared(ridingShared,true,true);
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
      mesh.traverse(o=>{if(o.isMesh) o.geometry.dispose();if(o.userData?.worldLabel) releaseWorldLabel(o);if(o.isSprite){o.material.map.dispose();o.material.dispose();}});
      all.delete(id);
    }
    for(const item of items) {
      const prior=all.get(item.id);
      if(prior && (prior.item.kind!==item.kind || prior.item.title!==item.title)) {
        prior.mesh.removeFromParent();
        prior.mesh.traverse(o=>{if(o.isMesh) o.geometry.dispose();if(o.userData?.worldLabel) releaseWorldLabel(o);if(o.isSprite){o.material.map.dispose();o.material.dispose();}});
        all.delete(item.id);
      }
      if(!all.has(item.id)) {
        const mesh=smallObject(item.kind);mesh.add(nameTag(item.title));group.add(mesh);
        all.set(item.id,{mesh,item});
      }
      const record=all.get(item.id);record.item=item;
      record.mesh.visible=boardsVisible;
      warp(record.mesh,item.x,item.z,item.angle);
    }
    requestRender();
  }
  function setBoardsVisible(visible) {
    boardsVisible = visible !== false;
    for (const {mesh} of all.values()) mesh.visible = boardsVisible;
    for (const prop of storyProps) prop.visible = boardsVisible;
    requestRender();
  }
  function setVehiclesVisible(visible) {
    vehiclesVisible = visible !== false;
    scooters.visible = vehiclesVisible;
    if (roadside?.group) roadside.group.visible = vehiclesVisible;
    for (const [id, bike] of rack) {
      bike.visible = vehiclesVisible;
      syncVehicleCollider('bike:rack:' + id, bike, vehiclesVisible);
    }
    for (const item of scooterPoints) {
      const show = vehiclesVisible && item !== ridingShared;
      if (item.mesh) {
        item.mesh.visible = show;
        syncVehicleCollider('bike:' + item.id, item.mesh, show);
      }
    }
    if (!vehiclesVisible) parked.visible = false;
    for (const bike of droppedBikes.values()) bike.mesh.visible = vehiclesVisible;
    requestRender();
  }
  function preview(item) {
    if(ghost) {ghost.removeFromParent();ghost.traverse(o=>o.geometry?.dispose());ghost=null;}
    if(item) {ghost=smallObject(item.kind,true);warp(ghost,item.x,item.z,item.angle);group.add(ghost);}
    requestRender();
  }
  function rider(active,station,parking) {
    resetRideSkin();
    if (active) iceBikes.delete(station);
    if (movingBike.visible!==active) {rideFloor=undefined;ridePitch=0;supportLean=0;groundKey='';}
    if (ridingShared) writeShared(ridingShared,bicycleReady(ridingShared.id));
    ridingShared=scooterPoints.find(bike=>bike.id===station)??roadside?.points.find(bike=>bike.id===station);
    if (ridingShared) writeShared(ridingShared,false);
    movingBike.visible=false;
    movingBike=ridingShared?.scooter?movingScooter:movingBicycle;
    movingBike.visible=active;
    if(active&&ridingShared?.type) {
      const selected=ridingShared, rig=movingBike;
      void makeContentModel(selected.type).then(({root})=>{
        if(ridingShared!==selected||!rig.visible||movingBike!==rig) return;
        rideSkinParts=[];
        rig.traverse(node=>{
          if(!node.isMesh) return;
          rideSkinParts.push([node,node.visible]);
          node.visible=false;
        });
        rideSkin=root;
        rig.add(root);
        requestRender();
      }).catch(error=>console.warn('骑行时使用内置车型',error));
    }
    if (movingBike!==movingScooter||!active) setHeadlight(false);
    ridingShadow.visible=active;
    for(const [id,g] of rack) { g.visible=vehiclesVisible&&bicycleReady(id)&&(station||parking?.phase)!==id; syncVehicleCollider('bike:rack:'+id, g, g.visible); }
    showParkedBike(parking);
    requestRender();
  }
  function showParkedBike(parking) {
    parked.visible=Boolean(vehiclesVisible&&parking&&bicycleReady(parking.phase));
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
  function detachedBike(source) {
    const mesh=source.userData.rig?makeElectricScooter({parked:false}):bikeModel({parked:false});
    mesh.position.copy(source.position);
    mesh.rotation.copy(source.rotation);
    group.add(mesh);
    return mesh;
  }
  function dropBike(parking,speed,crashSide) {
    const mesh=detachedBike(movingBike);
    mesh.name=crashSide?'撞倒的两轮车':'滑行的自行车';
    mesh.position.x=parking.x;
    mesh.position.z=parking.z;
    mesh.position.y=walk.rideFloor;
    mesh.rotation.y=T.MathUtils.degToRad(-parking.bearing);
    if (mesh.userData.steering && movingBike.userData.steering) mesh.userData.steering.rotation.y=movingBike.userData.steering.rotation.y;
    mesh.userData.wheels?.forEach((wheel,i)=>{wheel.rotation.x=movingBike.userData.wheels?.[i]?.rotation.x ?? 0;});
    droppedBikes.set(parking.phase,{mesh,parking,speed,roadside:ridingShared,tip:0,crashSide,baseY:walk.rideFloor,fallSpeed:0,
      initialLean:mesh.rotation.z});
  }
  // 摔在地上/滑出去的车：现在能扶起来再骑。原来它们永久占着 droppedBikes，
  // bicycleReady() 一票否决，于是「有些车就是骑不了」。
  function droppedNear(p, radius=3.6) {
    if (!vehiclesVisible) return [];
    const out=[];
    for (const [id,bike] of droppedBikes) {
      const {mesh,parking}=bike;
      if (Math.hypot(mesh.position.x-p.x, mesh.position.z-p.z) > radius) continue;
      out.push({ id, phase: parking?.phase || id, x: mesh.position.x, z: mesh.position.z, y: mesh.position.y, scooter: Boolean(mesh.userData.rig), dropped: true });
    }
    return out;
  }
  function cancelBikeDrop(id) {
    const bike=droppedBikes.get(id);
    if(!bike) return;
    group.remove(bike.mesh);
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
        copy=detachedBike(mesh);
        mesh.visible=false;
      } else {
        copy=point?.scooter?makeElectricScooter():bikeModel();
        copy.position.set(parking.x,parking.y,parking.z);
        copy.rotation.set(parking.pitch??0,parking.yaw??0,parking.roll??0,'YXZ');
        group.add(copy);
        writeShared(point,false);
      }
      sinkBike(id,water,now,copy,point);
    }
  }
  function parkingSupport(x,z,y,water) {
    const s=walk.scale;
    const top=group.position.y+(y+.12)*s;
    const support=walk.physics.support(group.position.x+x*s,group.position.z+z*s,top,90*s,water);
    return support===undefined?undefined:(support-group.position.y)/s;
  }
  function updateDroppedBikes(now,dt) {
    if(dt<=0) return;
    for(const [id,bike] of droppedBikes) {
      const {mesh,parking}=bike;
      const rig=mesh.userData.rig??BICYCLE_RIG;
      const yaw=mesh.rotation.y, a=Math.sin(yaw), b=Math.cos(yaw), s=walk.scale;
      if(bike.speed) {
        const direction=Math.sign(bike.speed);
        const speed=Math.max(0,Math.abs(bike.speed)-7.2*dt);
        const travel=(Math.abs(bike.speed)+speed)*.5*Math.min(dt,Math.abs(bike.speed)/7.2)*direction;
        const x=parking.x-a*travel,z=parking.z-b*travel;
        const ground=group.position.y+bike.baseY*s;
        if(walk.physics.clearAt(group.position.x+(x-a*.65*direction)*s,ground,group.position.z+(z-b*.65*direction)*s)) {
          mesh.position.x=parking.x=x;
          mesh.position.z=parking.z=z;
          for(const wheel of mesh.userData.wheels || []) wheel.rotation.x-=travel/rig.radius;
          bike.speed=speed*direction;
        } else bike.speed=0;
      }
      const wx=group.position.x+parking.x*s,wz=group.position.z+parking.z*s;
      const water=walk.physics.water(wx,wz,group.position.y+(bike.baseY+.15)*s,90*s);
      const floor=parkingSupport(parking.x,parking.z,bike.baseY,water);
      const waterY=water===undefined?undefined:(water-group.position.y)/s;
      bike.fallSpeed+=9.81*dt;
      const nextY=bike.baseY-bike.fallSpeed*dt;
      if (waterY!==undefined&&(floor===undefined||waterY-floor>.08)&&nextY<=waterY) {
        droppedBikes.delete(id);
        parking.sunk=true;
        sinkBike(id,water,now,mesh,bike.roadside);
        continue;
      }
      const grounded=floor!==undefined&&nextY<=floor;
      bike.baseY=grounded?floor:nextY;
      if (bike.baseY< -45) {
        droppedBikes.delete(id);
        parking.sunk=true;
        sinkBike(id,group.position.y-46*s,now,mesh,bike.roadside);
        continue;
      }
      mesh.position.y=bike.baseY;
      if (!grounded) {
        requestRender();
        continue;
      }
      bike.fallSpeed=0;
      if (mesh.userData.steering) mesh.userData.steering.rotation.y=T.MathUtils.damp(mesh.userData.steering.rotation.y,0,10,dt);
      const steerAngle=mesh.userData.steering?.rotation.y ?? 0;
      const fit=wheelProfile(walk,parking.x,parking.z,yaw,steerAngle,floor,rig,.16);
      mesh.position.y=fit.center;
      mesh.rotation.x=fit.pitch;
      if(!bike.speed) {
        bike.tip=Math.min(1,bike.tip+dt/.48);
        const side=bike.crashSide||(bike.initialLean>0?1:-1);
        mesh.rotation.z=T.MathUtils.lerp(bike.initialLean,side*1.53,bike.tip*bike.tip);
        const gripClearance=(rig.gripX+.048)*Math.sin(Math.abs(mesh.rotation.z))-rig.gripY*Math.cos(mesh.rotation.z);
        mesh.position.y+=Math.max(0,gripClearance);
      }
      keepTiresAboveRoad(walk,mesh,group,floor,.16);
      if(bike.tip===1) {
        const pose={x:parking.x,z:parking.z,y:mesh.position.y,yaw,pitch:mesh.rotation.x,roll:mesh.rotation.z};
        Object.assign(parking,pose);
        cancelBikeDrop(id);
        if(bike.roadside) {
          Object.assign(bike.roadside,pose);
          rememberIceBike(id,bike.roadside,bike.roadside);
          writeShared(bike.roadside,true,true);
        } else if (!movingBike.visible) showParkedBike(parking);
      }
      requestRender();
    }
  }
  function sinkBike(id,water,now,mesh=detachedBike(movingBike),point=ridingShared) {
    mesh.name=mesh.userData.rig?'落水的电单车':'落水的自行车';
    const s=walk.scale;
    const bottom=walk.physics.support(group.position.x+mesh.position.x*s,
      group.position.z+mesh.position.z*s,water-.06*s,12*s,water);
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
      group.remove(bike.mesh);
      submergedBikes.delete(id);
      if(bike.roadside) {
        Object.assign(bike.roadside,bike.roadside.home,{roll:0});
        writeShared(bike.roadside,true,true);
      }
      const station=rack.get(id);
      if(station) station.visible=true;
      requestRender();
    }
  }
  function updateRide(p,dt) {
    const headlight=movingScooter.visible&&fx.uNight.value>.44;
    const headlightNeedsPose=headlight&&scooterHeadlight.intensity===0;
    setHeadlight(headlight);
    if(!movingBike.visible) return;
    const rig=movingBike.userData.rig??BICYCLE_RIG;
    const floor=walk.rideFloor, yaw=T.MathUtils.degToRad(-walk.bicycleBearing);
    const steer=walk.bikeSteer||0;
    const stand=walk.grounded && ((walk.bikeSpeed||0)<.24||walk.bikeReversing);
    supportLean=T.MathUtils.damp(supportLean,stand&&!movingBike.userData.rig?-.24:0,10,dt);
    const lean=(walk.bikeLean||0)+supportLean;
    const supported=walk.grounded||walk.lift<.45;
    const nextKey=[p.x,p.z,floor,yaw,steer].map(value=>Math.round(value*1000)).join(':')+':'+Number(supported);
    const groundChanged=nextKey!==groundKey;
    const leanKey=Math.round(lean*1000);
    const poseChanged=groundChanged||leanKey!==contactLean;
    if (poseChanged) {
      if (groundChanged) {
        contactFit=supported?wheelProfile(walk,p.x,p.z,yaw,steer,floor,rig):{center:floor,pitch:0};
        groundKey=nextKey;
      }
      const fit=contactFit;
      // Both the bicycle frame and rider use this pitch; the clearance pass catches the lip of steps.
      movingBike.position.set(p.x,fit.center,p.z);
      movingBike.rotation.set(fit.pitch,yaw,lean,'YXZ');
      movingBike.userData.steering.rotation.y=steer;
      if (supported) keepTiresAboveRoad(walk,movingBike,group,floor);
      ridingShadow.position.set(p.x,(supported ? fit.center : floor)+SHADOW_LIFT,p.z);
      ridingShadow.rotation.set(fit.pitch,yaw,0,'YXZ');
      rideFloor=movingBike.position.y;
      ridePitch=fit.pitch;
      contactLean=leanKey;
    }
    if (headlight&&(poseChanged||headlightNeedsPose)) {
      scooterHeadlight.position.copy(lightOrigin);
      scooterHeadlight.target.position.copy(lightAim);
      group.worldToLocal(scooterSteering.localToWorld(scooterHeadlight.position));
      group.worldToLocal(scooterSteering.localToWorld(scooterHeadlight.target.position));
    }
    const speed=walk.bikeSpeed||0;
    const roll=Math.sign(walk.driveSpeed||0)*speed*dt/rig.radius;
    wheelPhase=(wheelPhase-roll)%(2*Math.PI);
    frontWheelPhase=(frontWheelPhase-roll/Math.cos(walk.bikeSteer||0))%(2*Math.PI);
    const pedalling=dt>0&&movingBike.userData.crank&&speed>.12&&walk.axes().f>0&&!walk.keys.has('Space')&&!walk.bikeReversing;
    if (movingBike.userData.crank) {
      if (pedalling) pedalPhase=(pedalPhase-Math.min(11,speed*1.18)*dt)%(2*Math.PI);
      movingBike.userData.crank.rotation.x=pedalPhase;
      for (const pedal of movingBike.userData.pedals) pedal.rotation.x=-pedalPhase;
    }
    const [frontWheel,rearWheel]=movingBike.userData.wheels;
    frontWheel.rotation.x=frontWheelPhase;
    rearWheel.rotation.x=wheelPhase;
    if (poseChanged||roll||pedalling) requestRender();
  }
  function target(p) {
    waypoint.visible=!!p;
    if(p) warp(waypoint,p.x,p.z);
    requestRender();
  }
  // 名牌现在是屏幕空间的 Object3D（不再是 Sprite），这里两种都认
  const labelOf = node => node.children.find(child => child.isSprite || child.userData?.nameTag);
  function detail(p) {
    for (const bike of rack.values()) {
      const label=labelOf(bike);
      const show=Math.hypot(p.x-bike.position.x,p.z-bike.position.z)<19;
      if(label&&label.visible!==show) { label.visible=show;requestRender(); }
    }
    for(const {mesh,item} of all.values()) {
      const distance=Math.hypot(p.x-item.x,p.z-item.z);
      const label=labelOf(mesh);
      if(label&&label.visible!==(distance<36)) {label.visible=distance<36;requestRender();}
    }
  }
  function canPlace(x,z) {
    const worldX=group.position.x+x*walk.scale,worldZ=group.position.z+z*walk.scale;
    const floor=walk.surfaceAt(worldX,worldZ);
    return floor!==undefined && !walk.waterAt(worldX,worldZ,floor) && walk.physics.clearAt(worldX,floor,worldZ);
  }
  return {updateBoards, setBoardsVisible, setVehiclesVisible, preview, rider, nearbyRoadside, droppedNear, cancelBikeDrop, pickRoadside, parkRoadside, dropBike, cancelBikeDrop, updateDroppedBikes, updateRide, sinkBike, updateIceBikes, updateSubmergedBikes, bicycleReady:id=>vehiclesVisible&&bicycleReady(id), pedalAngle:()=>movingBike.visible?(movingBike.userData.rig?0:pedalPhase):undefined, bikeFloor:()=>rideFloor, bikePitch:()=>ridePitch, bikeLean:()=>movingBike.rotation.z, target, detail, canPlace, fishingCast, fishingPoint, fishingTarget, fishingIceNearby, onFishingIce, setFishingTarget, fishingMotion, fishingPose, tickFishing};
}
