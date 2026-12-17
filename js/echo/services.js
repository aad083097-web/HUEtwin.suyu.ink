import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { nameTag } from './scene.js?v=20261217-jlu16';
import { makePackCharacter } from './packCharacter.js';
import { addContactShadow } from './contact-shadow.js';
import { CAMPUS_DRIVERS } from './world.mjs';
import { HUBS, createLoopFleet } from './service-routes.mjs';
import { mergeStaticGroup, mergeBakedStatic } from '../static-merge.js?v=20261217-jlu16';

const hull = new T.MeshStandardMaterial({color:0x487d83,roughness:.52});
const busPaint = new T.MeshStandardMaterial({color:0xf4f1eb,roughness:.42});
const busTrim = new T.MeshStandardMaterial({color:0x6d8c95,roughness:.51});
const tail = new T.MeshStandardMaterial({color:0xb84241,emissive:0x541813,emissiveIntensity:.6});
const yellow = new T.MeshStandardMaterial({color:0xc79a54,roughness:.62});
const bright = new T.MeshStandardMaterial({color:0xffda93,emissive:0xa67835,emissiveIntensity:.5});
const seat = new T.MeshStandardMaterial({color:0x253344,roughness:.75});
const rubber = new T.MeshStandardMaterial({color:0x202329,roughness:.9});
const metal = new T.MeshStandardMaterial({color:0xb1b9b9,roughness:.61});
const timber = new T.MeshStandardMaterial({color:0x8a6651,roughness:.86});
const enamel = new T.MeshStandardMaterial({color:0xede2ca,roughness:.63});

function box(parent, paint, x, y, z, width, height, depth) {
  const piece = new T.Mesh(new T.BoxGeometry(width,height,depth),paint);
  piece.position.set(x,y,z);
  parent.add(piece);
}
function workshopCart() {
  const root = new T.Group();
  root.name = '工坊巡检车';
  const width=1.42,depth=2.47,paint=yellow;
  box(root,paint,0,.59,0,width,.48,depth);
  box(root,seat,0,.91,.62,width * .84,.18,.88);
  box(root,seat,0,1.10,.98,width * .83,.45,.16);
  box(root,paint,0,1.14,-depth * .42,width,.33,.43);
  box(root,bright,0,.78,-depth*.51,width*.77,.12,.035);
  const column=new T.Group(),steering=new T.Group();
  column.position.set(0,1.16,-.31);
  column.rotation.x=-.38;
  box(column,metal,0,.03,.14,.071,.39,.085);
  steering.name='巡检车方向盘';
  steering.position.set(0,.19,.24);
  steering.add(new T.Mesh(wheelRing,rubber));
  box(steering,metal,0,0,0,.34,.035,.026);
  box(steering,seat,0,-.07,0,.057,.18,.036);
  column.add(steering);
  root.add(column);
  const wheels=[];
  for (const side of [-1,1]) {
    for (const z of [-depth*.36,depth*.36]) {
      const tyre = new T.Mesh(new T.CylinderGeometry(.34,.34,.22,14),rubber);
      const pivot=new T.Group();
      tyre.geometry.rotateZ(Math.PI/2);
      pivot.position.set(side*width*.46,.33,z);
      pivot.add(tyre);
      root.add(pivot);
      wheels.push({pivot,tyre,front:z<0});
    }
    for (const z of [-depth*.36,depth*.34]) box(root,metal,side*width*.46,1.48,z,.08,1.12,.08);
  }
  box(root,paint,0,2.04,-.04,width + .1,.12,depth * .78);
  // 车体静态件按材质合并；方向盘与四轮 pivot 保持独立动画
  mergeStaticGroup(root, { extraSkip: [steering, ...wheels.map(w => w.pivot)] });
  return {root,steering,wheels};
}

const SHUTTLE_SIZE={axle:1.43,wheel:.33,seatZ:1.09,seatRoot:.135,eye:1.85};
const wheelGeo=new T.CylinderGeometry(.33,.33,.21,16).rotateZ(Math.PI/2);
const hubGeo=new T.CylinderGeometry(.16,.16,.22,12).rotateZ(Math.PI/2);
const wheelRing=new T.TorusGeometry(.19,.022,7,24);
let bodyBatches;
function shuttleBody() {
  const body=new T.Group();
  box(body,busPaint,0,.58,0,1.84,.45,4.25);
  box(body,busTrim,0,.42,0,1.88,.09,4.30);
  box(body,seat,0,.815,0,1.73,.10,4.08);
  box(body,busPaint,0,1.02,-1.87,1.80,.53,.49);
  box(body,seat,0,1.295,-1.80,1.57,.055,.34);
  box(body,busPaint,0,2.30,0,1.98,.13,4.11);
  box(body,busTrim,0,2.22,0,1.94,.045,4.06);
  for(const side of [-1,1]){
    box(body,bright,side*.59,.98,-2.13,.31,.15,.04);
    box(body,tail,side*.66,.72,2.14,.20,.15,.04);
    for(const z of [-1.69,.22,1.89]) box(body,metal,side*.85,1.54,z,.065,1.37,.065);
    box(body,busTrim,side*.92,.66,.59,.20,.085,1.42);
    box(body,metal,side*.84,1.18,1.86,.11,.16,.096);
  }
  box(body,seat,-.42,.945,-.92,.60,.17,.53);
  box(body,seat,-.42,1.19,-.64,.57,.44,.12);
  for(const z of [.04,1.15]) {
    box(body,seat,0,.94,z,1.62,.17,.57);
    box(body,seat,0,1.22,z+.24,1.60,.43,.13);
    box(body,busPaint,0,.857,z,1.59,.07,.52);
  }
  body.updateMatrixWorld(true);
  const pieces=new Map();
  for(const mesh of body.children){
    if(!pieces.has(mesh.material)) pieces.set(mesh.material,[]);
    pieces.get(mesh.material).push(mesh.geometry.applyMatrix4(mesh.matrix));
  }
  return [...pieces].map(([mat,parts])=>{
    const geometry=mergeGeometries(parts);
    parts.forEach(part=>part.dispose());
    return [mat,geometry];
  });
}
function makeShuttle(requestRender,index) {
  const root=new T.Group();
  root.name='白色校园接驳车 '+(index+1);
  addContactShadow(root,2.66,4.98);
  for(const [mat,geometry] of bodyBatches??=shuttleBody()) {
    const part=new T.Mesh(geometry,mat);
    part.receiveShadow=true;
    root.add(part);
  }
  const wheels=[];
  for(const x of [-.87,.87]) for(const z of [-SHUTTLE_SIZE.axle,SHUTTLE_SIZE.axle]) {
    const steering=new T.Group(),spin=new T.Group();
    steering.position.set(x,SHUTTLE_SIZE.wheel,z);
    spin.add(new T.Mesh(wheelGeo,rubber),new T.Mesh(hubGeo,metal));
    steering.add(spin);root.add(steering);
    wheels.push({steering,spin,front:z<0});
  }
  const column=new T.Group(),steering=new T.Group();
  column.position.set(-.42,1.40,-1.50);
  column.rotation.x=-.55;
  steering.add(new T.Mesh(wheelRing,rubber));
  box(steering,seat,0,0,0,.30,.039,.035);
  box(steering,seat,0,-.07,0,.039,.20,.035);
  column.add(steering);root.add(column);
  const driver=makePackCharacter('man-casual',{colors:CAMPUS_DRIVERS[0]},requestRender);
  driver.root.scale.setScalar(.90);
  driver.root.position.set(-.42,.16,-.96);
  driver.root.name='接驳司机';
  root.add(driver.root);
  const label=nameTag('校园接驳 · '+String(index+1).padStart(2,'0'));
  label.position.y=2.56;label.scale.multiplyScalar(.61);root.add(label);
  return {root,wheels,steering,driver,label,grips:[new T.Vector3(),new T.Vector3()],
    spin:0, visualAge:0, driverAge:0, cachedFloor:undefined, steer:0};
}

export function createServices(twin, state, tools) {
  const {walk, scene, requestRender,audio} = twin;
  const group = new T.Group();
  group.name = '校园服务点与交通';
  group.position.copy(walk.model.position);group.scale.copy(walk.model.scale);scene.add(group);
  const {root:cart,steering:cartWheel,wheels:cartWheels}=workshopCart();
  const cartCabin={grips:[new T.Vector3(),new T.Vector3()],seat:new T.Vector3()};
  let cartSteer=0,cartLoaned=false;
  addContactShadow(cart,1.93,3.15);
  group.add(cart);
  const record=state.fieldwork;
  const fleet=[];
  let loadingError=false, passenger=null, seatX=0;

  function ground(p) {
    const x = group.position.x + p.x * walk.scale, z = group.position.z + p.z * walk.scale;
    return walk.surfaceAt(x,z) ?? walk.baseY;
  }
  function place(object, p) {
    object.position.set(p.x,(ground(p) - group.position.y) / walk.scale,p.z);
    object.rotation.y = -T.MathUtils.degToRad(p.bearing || 0);
  }
  const cartParking={x:HUBS.workshop.x+5,z:HUBS.workshop.z+2,bearing:95};
  place(cart,cartParking);
  const markers = [];
  for (const hub of Object.values(HUBS)) {
    const node = new T.Group();
    node.name=hub.label;
    let signHeight = 1.55;
    if (hub.marker === 'archive') {
      box(node,timber,0,.88,0,1.72,.14,.72);
      for(const x of [-.70,.70]) box(node,seat,x,.44,0,.12,.83,.62);
      box(node,seat,-.36,1.085,0,.41,.29,.31);
      box(node,bright,-.36,1.14,.167,.27,.06,.02);
      box(node,enamel,.42,.98,.12,.43,.065,.34);
    } else if (hub.marker === 'cart') {
      box(node,timber,0,1.2,-1.06,2.4,2.35,.15);
      box(node,yellow,0,2.42,-.69,2.65,.17,2.08);
      box(node,seat,-.95,1.08,.07,.10,2.25,.10);
      box(node,seat,.95,1.08,.07,.10,2.25,.10);
      for(const y of [.23,.70,1.16]) box(node,metal,-.39,y,-.79,1.1,.08,.40);
      box(node,yellow,-.35,.38,-.72,.56,.27,.28);
      box(node,bright,.3,2.17,.18,.66,.07,.2);
      signHeight=2.72;
    } else if (hub.marker === 'cargo') {
      for(const [x,y,z] of [[-.33,.23,0],[.42,.23,.08],[.42,.65,.08]]) {
        box(node,timber,x,y,z,.66,.41,.54);
        box(node,enamel,x,y,z+.28,.34,.13,.025);
      }
    } else {
      box(node,metal,0,.65,0,.09,1.30,.09);
      box(node,hull,0,1.15,0,.68,.36,.22);
      box(node,bright,0,1.16,.125,.50,.08,.023);
      if(hub.place==='lake') {
        box(node,timber,.98,.47,-.2,1.25,.12,.45);
        for(const x of [.54,1.42]) box(node,metal,x,.24,-.2,.11,.49,.43);
      } else {
        box(node,yellow,.67,.25,.12,.54,.49,.48);
        box(node,enamel,.67,.36,.37,.35,.06,.025);
      }
    }
    const badge = nameTag(hub.label,{compact:true});badge.position.y=signHeight;badge.scale.multiplyScalar(.67);node.add(badge);
    place(node,hub);group.add(node);markers.push({hub,badge,node});
  }
  // 服务点标牌静态部分烘焙成少量顶点色网格，再合并剩余同材质件
  for (const {node} of markers) { mergeBakedStatic(node); mergeStaticGroup(node); }
  let markersVisible = true;
  let vehiclesVisible = true;

  try {
    createLoopFleet(10).forEach((track,index)=>{
      const bus=Object.assign(makeShuttle(requestRender,index),{track});
      place(bus.root,track.position);
      group.add(bus.root);
      fleet.push(bus);
    });
    requestRender();
  } catch { loadingError = true; }

  function syncCart() {
    const p=walk.pose();
    cart.position.set(p.x,walk.rideFloor,p.z);
    cart.rotation.y=walk.bikeYaw;
  }

  function tick(dt, paused) {
    if (state.utility) {
      syncCart();
      cartSteer=T.MathUtils.damp(cartSteer,paused?0:walk.axes().r,10,dt);
      cartCabin.wheelTurn=cartWheel.rotation.z=-cartSteer*1.17;
      for(const {pivot,tyre,front} of cartWheels) {
        if(front) pivot.rotation.y=-cartSteer*.38;
        if(!paused) tyre.rotation.x-=(walk.bikeSpeed||0)*dt/.34;
      }
      cartWheel.localToWorld(cartCabin.grips[0].set(-.16,.10,.085));
      cartWheel.localToWorld(cartCabin.grips[1].set(.16,.10,.085));
      cartCabin.seat.set(0,.10,.45).applyMatrix4(cart.matrix);
      walk.cartCabin=cartCabin;
      requestRender();
    }
    audio.cartDrive(walk.bikeSpeed||0,state.utility&&!paused);
    const point=walk.pose();
    const markerReach = twin.touchMode ? 34 : 50;
    for(const {hub,badge,node} of markers) {
      const gap=Math.hypot(point.x-hub.x,point.z-hub.z);
      node.visible=markersVisible&&gap<markerReach;
      badge.visible=markersVisible&&gap<24;
    }
    // 巡检车停在工坊：只有在使用中、或在 90m 内才绘制
    const cartNear = Boolean(state.utility) || Math.hypot(point.x-cartParking.x,point.z-cartParking.z) < 90;
    cart.visible = vehiclesVisible && cartNear;
    if (!fleet.length) return;
    let nearestGap=Infinity,nearestSpeed=0;
    for(const bus of fleet) {
      const {track,root}=bus;
      const pos=track.position;
      const gap=Math.hypot(point.x-pos.x,point.z-pos.z);
      root.visible = vehiclesVisible && (gap < (twin.touchMode ? 85 : 130) || passenger === bus);
      const heading=T.MathUtils.degToRad(pos.bearing);
      const ahead=(x,z)=>(x-pos.x)*Math.sin(heading)-(z-pos.z)*Math.cos(heading);
      const forward=ahead(point.x,point.z);
      const playerBlocks=!passenger&&!point.flying&&gap<3.1&&forward>.7&&forward<3;
      const busBlocks=fleet.some(other=>{
        if (other===bus) return false;
        const p=other.track.position;
        const distance=ahead(p.x,p.z);
        const sameDirection=Math.cos(T.MathUtils.degToRad(p.bearing-pos.bearing))>.6;
        return sameDirection&&distance>1.5&&distance<6&&Math.hypot(p.x-pos.x,p.z-pos.z)<6.2;
      });
      track.advance(dt,playerBlocks||busBlocks);
      if (gap<nearestGap) {nearestGap=gap;nearestSpeed=track.speed;}
      bus.visualAge+=dt;
      if (gap>110&&bus!==passenger&&bus.visualAge<.13) continue;
      const age=bus.visualAge;
      bus.visualAge=0;
      if (!bus.groundAt||Math.hypot(pos.x-bus.groundAt.x,pos.z-bus.groundAt.z)>1.2) {
        bus.groundAt={x:pos.x,z:pos.z};
        const center=ground(pos);
        let height=center;
        if (gap<105||bus===passenger) {
          const a=Math.sin(heading),b=Math.cos(heading);
          for(const side of [-.87,.87]) for(const axle of [-SHUTTLE_SIZE.axle,SHUTTLE_SIZE.axle]) {
            const tire=ground({x:pos.x+side*b-axle*a,z:pos.z+side*a+axle*b});
            if (tire<center+.34*walk.scale) height=Math.max(height,tire);
          }
        }
        bus.cachedFloor=(height-group.position.y)/walk.scale;
      }
      root.position.set(pos.x,T.MathUtils.damp(root.position.y,bus.cachedFloor,12,age),pos.z);
      root.rotation.y=-T.MathUtils.degToRad(pos.bearing);
      root.visible=bus===passenger||gap<170;
      bus.label.visible=!passenger&&gap<32;
      bus.driver.root.visible=gap<58||bus===passenger;
      if (bus.driver.root.visible) {
        bus.steer=T.MathUtils.damp(bus.steer,track.steering,8,age);
        bus.driverAge+=age;
        if (bus.driverAge>=1/30 || bus===passenger) {
          bus.steering.rotation.z=-bus.steer*2;
          bus.steering.localToWorld(bus.grips[0].set(-.16,.093,0));
          bus.steering.localToWorld(bus.grips[1].set(.16,.093,0));
          bus.driver.animate(0,0,bus.driverAge,{seated:true,steering:bus.grips});
          bus.driverAge=0;
        }
      }
      if (gap<105||bus===passenger) {
        bus.spin=(bus.spin+track.speed*age/SHUTTLE_SIZE.wheel)%(2*Math.PI);
        for(const wheel of bus.wheels) {
          wheel.spin.rotation.x=-bus.spin;
          if(wheel.front) wheel.steering.rotation.y=-bus.steer;
        }
        if(track.speed>.02||gap<32) requestRender(1);
      }
    }
    if (passenger) {
      const steer=paused?0:walk.axes().r;
      seatX=T.MathUtils.clamp(seatX+steer*dt*.82,-.53,.53);
      const {root:bus}=passenger;
      const yaw=bus.rotation.y,offsetZ=SHUTTLE_SIZE.seatZ;
      const x=bus.position.x+seatX*Math.cos(yaw)+offsetZ*Math.sin(yaw);
      const z=bus.position.z-seatX*Math.sin(yaw)+offsetZ*Math.cos(yaw);
      walk.passengerYaw=yaw;
      walk.passengerSeatY=bus.position.y+SHUTTLE_SIZE.seatRoot;
      walk.camera.position.set(group.position.x+x*walk.scale,
        group.position.y+(bus.position.y+SHUTTLE_SIZE.eye)*walk.scale,group.position.z+z*walk.scale);
      requestRender(1);
    }
    audio.shuttle(passenger?passenger.track.speed:nearestSpeed,passenger?1:Math.max(0,1-nearestGap/32)*.5);
  }

  function nearest(p=walk.pose()) {
    let best,gap=Infinity;
    for(const bus of fleet) {
      const distance=Math.hypot(p.x-bus.track.position.x,p.z-bus.track.position.z);
      if(distance<gap) {best=bus;gap=distance;}
    }
    return gap<150?best:undefined;
  }
  function info() {
    const track=(passenger||nearest())?.track;
    if (!track) return loadingError?'接驳路线暂不可用':fleet.length?'环线接驳 · 10 辆车（6 主线 / 4 绕行）':'正在准备接驳路线';
    return track.stopped
      ? `${track.stop.name} · ${track.remaining} 秒后开往${track.next.name}` : `行驶中 · 下一站 ${track.next.name}`;
  }
  function board(bus=nearest()) {
    if (!bus || walk.flying || state.bike || state.utility || state.quest || state.route) return false;
    const p=walk.pose(), pos=bus.track.position;
    if (Math.hypot(p.x-pos.x,p.z-pos.z)>4.6 || Math.abs(p.height-bus.root.position.y-SHUTTLE_SIZE.eye)>1.8) return false;
    passenger=bus;
    walk.passenger=true;
    walk.passengerYaw=bus.root.rotation.y;
    walk.passengerSeatY=bus.root.position.y+SHUTTLE_SIZE.seatRoot;
    seatX=0;
    walk.keys.clear();
    tools.close();
    tools.say('已上车 · A / D 左右移动 · F 下车');
    return true;
  }
  function leave() {
    if (!passenger) return false;
    const {root:bus}=passenger;
    const yaw=bus.rotation.y,c=Math.cos(yaw),s=Math.sin(yaw);
    const bias=seatX<0?-1:1;
    const bearing=walk.pose().bearing;
    for(const [side,rear] of [[2.1*bias,0],[-2.1*bias,0],[3.3*bias,1.6],[-3.3*bias,1.6],[0,4.2]]) {
      const spot={x:bus.position.x+side*c+rear*s,z:bus.position.z-side*s+rear*c,bearing};
      if (!walk.canLandAt(spot)) continue;
      passenger=null;
      walk.passenger=false;
      walk.keys.clear();
      walk.landAt(spot);
      tools.say('已下接驳车');
      return true;
    }
    tools.say('车旁没有落脚点，稍后再下车。');
    return false;
  }
  function reward(text) { tools.persist();tools.reward();tools.say(text); }

  function check(p, offer) {
    if (passenger) {
      offer('leave-shuttle','下接驳车',leave,null,0,'exit-vehicle');
      return;
    }
    const parked=cartPose();
    if(vehiclesVisible&&cartLoaned&&!state.bike&&!state.utility&&!walk.swimming) {
      offer('parked-cart','开巡检车',()=>tools.mountCart(parked),parked,4.5,'board');
    }
    if (markersVisible) for (const [id,hub] of Object.entries(HUBS)) {
      const interact=(action,label,run)=>offer(action,label,run,hub);
      if (Math.hypot(p.x-hub.x,p.z-hub.z)>(id==='workshop'?7.5:5.8)) continue;
      if (id==='dispatch'&&vehiclesVisible&&!state.bike&&!state.utility) offer('dispatch','查看接驳站牌',tools.dispatch,hub);
      if (id==='archive'&&!state.bike&&!state.utility) {
        interact('archive',record.archiveDone?'查看声音档案':record.recording?'交回录音机':'领取录音机',()=>{
          if (record.archiveDone) {tools.say('已归档：精工湖与体育中心的校园声景');return;}
          if (!record.recording) {record.recording=true;reward('录音机已领取。去精工湖和体育中心各录一段。');return;}
          if (!record.stadium) {tools.say('还缺体育中心的录音');return;}
          record.archiveDone=true;state.resources.parts++;
          tools.campusReward?.('声景归档',8,'fieldwork:archive');
          reward('声景已归档 · 零件 +1');
        });
      }
      if (id==='stadium' && record.recording && !record.stadium && !state.bike && !state.utility) {
        interact('record-stadium','用录音机采集操场声景',()=>{
          record.stadium=true;reward('记录成功 · 1/1');
        });
      }
      if (id==='workshop' && vehiclesVisible && !state.bike) {
        if (!state.utility&&!cartLoaned) offer('cart','向器材员借巡检车',()=>{
          if(!tools.mountCart(parked)) return;
          cartLoaned=true;
          if (!record.deliveryDone) {
            record.cargo = true;
            tools.persist();
            tools.say('巡检车已装好器材。送到图书馆广场收货点。');
          }
        },hub,7.5,'board');
      }
      if (id==='delivery' && state.utility && record.cargo && !record.deliveryDone) {
        interact('delivery','交接车上的器材',()=>{
          record.cargo=false;record.deliveryDone=true;state.resources.wood++;
          tools.campusReward?.('图书馆补给',8,'fieldwork:delivery');
          reward('补给已签收 · 木料 +1');
        });
      }
    }
    if (!vehiclesVisible) return;
    const bus=nearest(p);
    if (!state.bike&&!state.utility&&bus&&Math.hypot(p.x-bus.track.position.x,p.z-bus.track.position.z)<4.6) {
      offer('board-shuttle','乘坐校园接驳车',()=>board(bus),bus.track.position,4.6,'board');
    }
  }

  function setMarkersVisible(visible) {
    markersVisible = visible !== false;
    for (const m of markers) m.node.visible = markersVisible;
    requestRender();
  }

  function setVehiclesVisible(visible) {
    vehiclesVisible = visible !== false;
    if (!vehiclesVisible && passenger) leave();
    for (const bus of fleet) bus.root.visible = vehiclesVisible;
    cart.visible = vehiclesVisible;
    requestRender();
  }

  function cartPose() {
    if(state.utility) syncCart();
    return {x:cart.position.x,z:cart.position.z,bearing:-T.MathUtils.radToDeg(cart.rotation.y)};
  }

  function parkCart(returning) {
    if(returning) {
      place(cart,cartParking);
      cartLoaned=false;
    }
    cartSteer=cartWheel.rotation.z=0;
    for(const {pivot} of cartWheels) pivot.rotation.y=0;
    walk.cartCabin=undefined;
    requestRender();
  }
  return {tick,check,info,board,leave,parkCart,cartPose,setMarkersVisible,setVehiclesVisible,
    atWorkshop:({x,z})=>Math.hypot(x-HUBS.workshop.x,z-HUBS.workshop.z)<7.5,get passenger(){return Boolean(passenger);},get transit(){return (passenger||nearest())?.track;}};
}
