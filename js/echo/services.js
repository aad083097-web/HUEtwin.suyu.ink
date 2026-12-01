import * as T from 'three';
import { nameTag } from './scene.js';
import { makePackCharacter } from './packCharacter.js';
import { CAMPUS_DRIVERS } from './world.mjs';
import { STOPS, STOP_ORDER, HUBS, createTransit } from './service-routes.mjs';
import { decodeGrid, campusPath } from './route-worker.js';

const hull = new T.MeshStandardMaterial({color:0x487d83,roughness:.52});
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
function vehicle(type) {
  const van = type === 'shuttle';
  const root = new T.Group();
  root.name = van ? '校园电动接驳车' : '工坊巡检车';
  const width = van ? 1.77 : 1.42, depth = van ? 3.65 : 2.47, paint = van ? hull : yellow;
  box(root,paint,0,.59,0,width,.48,depth);
  box(root,seat,0,.91,van ? .52 : .62,width * .84,.18,van ? 1.67 : .88);
  box(root,seat,0,1.03,van ? .09 : .25,width * .83,.45,.16);
  box(root,paint,0,1.14,-depth * .42,width,.33,.43);
  box(root,bright,0,.78,-depth*.51,width*.77,.12,.035);
  for (const side of [-1,1]) {
    for (const z of [-depth*.36,depth*.36]) {
      const tyre = new T.Mesh(new T.CylinderGeometry(.34,.34,.22,14),rubber);
      tyre.rotation.z = Math.PI/2;
      tyre.position.set(side*width*.46,.33,z);
      root.add(tyre);
    }
    for (const z of [-depth*.36,depth*.34]) box(root,metal,side*width*.46,1.48,z,.08,1.12,.08);
  }
  box(root,paint,0,2.04,-.04,width + .1,.12,depth * .78);
  return root;
}

export function createServices(twin, state, tools) {
  const {walk, scene, requestRender} = twin;
  const group = new T.Group();
  group.name = '校园服务点与交通';
  group.position.copy(walk.model.position);group.scale.copy(walk.model.scale);scene.add(group);
  const shuttle = vehicle('shuttle'), cart = vehicle('cart');
  const driver = makePackCharacter('man-casual',{colors:CAMPUS_DRIVERS[0]},requestRender);
  driver.root.scale.setScalar(.90);driver.root.position.set(-.39,.16,-.94);
  shuttle.add(driver.root);
  const flag = nameTag('周师傅 · 校园接驳');flag.position.y=2.43;flag.scale.multiplyScalar(.58);shuttle.add(flag);
  group.add(shuttle,cart);
  const record = state.fieldwork;
  let transit, loadingError = false, passenger = false;

  function ground(p) {
    const x = group.position.x + p.x * walk.scale, z = group.position.z + p.z * walk.scale;
    return walk.surfaceAt(x,z) ?? walk.baseY;
  }
  function place(object, p) {
    object.position.set(p.x,(ground(p) - group.position.y) / walk.scale,p.z);
    object.rotation.y = -T.MathUtils.degToRad(p.bearing || 0);
  }
  place(shuttle,STOPS[0]);place(cart,{...HUBS.workshop,x:HUBS.workshop.x+2,bearing:45});
  const markers = [];
  for (const hub of Object.values(HUBS)) {
    const node = new T.Group();
    let signHeight = 1.55;
    if (hub.marker === 'shuttle') {
      box(node,hull,0,.09,-.52,3.8,.18,1.63);
      box(node,hull,0,2.2,-.60,4,.15,1.9);
      for(const x of [-1.72,1.72]) box(node,metal,x,1.12,-1.25,.12,2.3,.12);
      box(node,timber,0,.55,-1.05,2.64,.16,.45);
      box(node,metal,-1.58,.32,-1.05,.12,.48,.33);
      box(node,metal,1.58,.32,-1.05,.12,.48,.33);
      box(node,bright,0,2.18,.37,2.8,.06,.09);
      signHeight=2.58;
    } else if (hub.marker === 'archive') {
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
    const badge = nameTag(hub.label);badge.position.y=signHeight;badge.scale.multiplyScalar(.76);node.add(badge);
    place(node,hub);group.add(node);markers.push({hub,badge});
  }

  fetch(new URL('../../assets/echo-navigation.json',import.meta.url)).then(response => {
    if (!response.ok) throw Error('地图资源不可用');
    return response.json();
  }).then(config => {
    const grid = decodeGrid(config);
    const legs = STOP_ORDER.map((id,i) => campusPath(grid,STOPS[id],STOPS[STOP_ORDER[(i+1)%STOP_ORDER.length]],true));
    if (legs.some(leg=>!leg)) throw Error('无法规划接驳路线');
    transit = createTransit(legs.map(leg=>leg.points));
    requestRender();
  }).catch(() => { loadingError = true; });

  function tick(dt, paused) {
    if (state.utility) {
      const p=walk.pose();
      cart.position.set(p.x,walk.rideFloor,p.z);
      cart.rotation.y=-T.MathUtils.degToRad(p.bearing);
      requestRender();
    }
    if (!transit) return;
    const point = walk.pose(), pos = transit.position;
    const gap = Math.hypot(point.x-pos.x,point.z-pos.z);
    for(const {hub,badge} of markers) badge.visible=Math.hypot(point.x-hub.x,point.z-hub.z)<40;
    flag.visible=!passenger&&gap<32;
    if(gap<38) driver.animate(0,0,dt,{seated:true});
    const heading = T.MathUtils.degToRad(pos.bearing);
    const ahead = ((point.x-pos.x)*Math.sin(heading) - (point.z-pos.z)*Math.cos(heading)) > .4;
    if (!paused) transit.advance(dt,!passenger&&!point.flying&&gap<4.5&&ahead);
    place(shuttle,pos);
    if (passenger) {
      const x = group.position.x + pos.x * walk.scale, z = group.position.z + pos.z * walk.scale;
      walk.camera.position.set(x,group.position.y+(shuttle.position.y+1.86)*walk.scale,z);
      walk.rotation.y = -T.MathUtils.degToRad(pos.bearing);
      walk.camera.rotation.copy(walk.rotation);
    }
    if (passenger || (!paused && !transit.stopped)) requestRender(1);
  }

  const info = () => transit
    ? transit.stopped ? `${transit.stop.name} · ${transit.remaining} 秒后开往${transit.next.name}` : `行驶中 · 下一站 ${transit.next.name}`
    : loadingError ? '接驳路线暂不可用' : '正在准备接驳路线';
  function board() {
    if (!transit?.stopped || Math.hypot(walk.pose().x-transit.position.x,walk.pose().z-transit.position.z)>12) return false;
    if (walk.flying || state.bike || state.utility || state.quest || state.route) return false;
    passenger = walk.passenger = true;
    walk.keys.clear();
    tools.close();
    tools.say('已上车 · 下一站 '+transit.next.name);
    return true;
  }
  function leave() {
    if (!passenger || !transit?.stopped) return false;
    const stop = transit.stop;
    passenger = walk.passenger = false;
    walk.landAt({x:stop.x+2,z:stop.z+3,bearing:0});
    tools.say('到达'+stop.name);
    return true;
  }
  function reward(text) { tools.persist();tools.reward();tools.say(text); }

  function check(p, offer) {
    if (passenger) {
      if (transit?.stopped) offer('leave-shuttle','在'+transit.stop.name+'下车',leave);
      return;
    }
    for (const [id,hub] of Object.entries(HUBS)) {
      if (Math.hypot(p.x-hub.x,p.z-hub.z)>9) continue;
      if (id==='dispatch'&&!state.bike&&!state.utility) offer('dispatch','查看接驳站牌',tools.dispatch);
      if (id==='archive'&&!state.bike&&!state.utility) {
        offer('archive',record.archiveDone?'查看声音档案':record.recording?'交回录音机':'领取录音机',()=>{
          if (record.archiveDone) {tools.say('已归档：精工湖与体育中心的校园声景');return;}
          if (!record.recording) {record.recording=true;reward('录音机已领取。去精工湖和体育中心各录一段。');return;}
          if (!record.lake || !record.stadium) {tools.say('还缺'+(!record.lake?'精工湖 ':'')+(!record.stadium?'体育中心':'')+'的录音');return;}
          record.archiveDone=true;state.resources.parts++;reward('声景已归档 · 零件 +1');
        });
      }
      if ((id==='lake'||id==='stadium') && record.recording && !record[id] && !state.bike && !state.utility) {
        offer('record-'+id,'用录音机采集'+(id==='lake'?'湖岸声景':'操场声景'),()=>{
          record[id]=true;reward('记录成功 · '+(Number(record.lake||false)+Number(record.stadium||false))+'/2');
        });
      }
      if (id==='workshop' && !state.bike) {
        if (!state.utility) offer('cart','向器材员借巡检车',()=>{
          tools.mountCart();
          if (!record.deliveryDone) {
            record.cargo = true;
            tools.persist();
            tools.say('巡检车已装好器材。送到图书馆广场收货点。');
          }
        });
        else offer('return-cart','归还巡检车',tools.returnCart);
      }
      if (id==='delivery' && state.utility && record.cargo && !record.deliveryDone) {
        offer('delivery','交接车上的器材',()=>{
          record.cargo=false;record.deliveryDone=true;state.resources.wood++;
          reward('补给已签收 · 木料 +1');
        });
      }
    }
    if (!state.bike&&!state.utility&&transit?.stopped&&Math.hypot(p.x-transit.position.x,p.z-transit.position.z)<12) {
      offer('board-shuttle','搭乘周师傅的接驳车',board);
    }
  }

  function parkCart() {
    place(cart,{...HUBS.workshop,x:HUBS.workshop.x+2,bearing:45});
    requestRender();
  }
  return {tick,check,info,board,leave,parkCart,get passenger(){return passenger;},get transit(){return transit;}};
}
