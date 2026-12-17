import * as THREE from 'three';
import { mergeStaticGroup, mergeBakedStatic } from '../static-merge.js?v=20261217-jlu16';

export const BOAT_DECK = .16;
export const BOAT_SEAT = {z:.20, top:.55};
const DECK = BOAT_DECK;
const SEAT = BOAT_SEAT;
const BOARD_REACH = 5;
const HALF_LENGTH = 1.8;
const HALF_WIDTH = .68;
const paddleWood = new THREE.MeshStandardMaterial({color:0xb8814a,roughness:.86});
const deckWood = new THREE.MeshStandardMaterial({color:0xe0bc85,roughness:.92,side:THREE.DoubleSide});
const shafts = new THREE.CylinderGeometry(.027,.036,1.5,8);
const blades = new THREE.BoxGeometry(.25,.59,.049);

function shell(outline,profiles,material) {
  const positions=[], indices=[];
  for(const [width,length,height] of profiles) {
    for(const point of outline) positions.push(point.x*width,height,point.y*length);
  }
  const count=outline.length;
  for(let ring=1;ring<profiles.length;ring++) for(let i=0;i<count;i++) {
    const a=(ring-1)*count+i,b=(ring-1)*count+(i+1)%count;
    indices.push(a,b,a+count,b,b+count,a+count);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh=new THREE.Mesh(geometry,material);
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}

function hullModel(color) {
  const boat=new THREE.Group();
  const outline=new THREE.Shape();
  outline.moveTo(-.55,1.68);
  outline.lineTo(.55,1.68);
  outline.quadraticCurveTo(.96,.55,.69,-.66);
  outline.quadraticCurveTo(.50,-1.65,0,-2.05);
  outline.quadraticCurveTo(-.50,-1.65,-.69,-.66);
  outline.quadraticCurveTo(-.96,.55,-.55,1.68);
  const edge=outline.getPoints(9).slice(0,-1);
  const paint=new THREE.MeshStandardMaterial({color,roughness:.78,side:THREE.DoubleSide});
  boat.add(shell(edge,[[.68,.76,-.15],[.86,.90,.15],[1,1,.63]],paint));
  boat.add(shell(edge,[[1,1,.63],[.90,.95,.63]],paddleWood));
  boat.add(shell(edge,[[.90,.95,.63],[.73,.79,DECK]],deckWood));
  const deck=new THREE.Mesh(new THREE.ShapeGeometry(outline,9),deckWood);
  deck.rotation.x=-Math.PI/2;
  deck.scale.set(.74,-.80,1);
  deck.position.y=DECK;
  deck.receiveShadow=true;
  const keel=deck.clone();
  keel.material=paint;
  keel.scale.set(.68,-.76,1);
  keel.position.y=-.15;
  boat.add(deck,keel);
  for (const [z,width,depth] of [[-.92,1.03,.30],[SEAT.z,1.38,.38],[1.03,1.19,.26]]) {
    const bench=new THREE.Mesh(new THREE.BoxGeometry(width,.09,depth),paddleWood);
    bench.position.set(0,SEAT.top-.045,z);
    bench.castShadow=true;
    boat.add(bench);
  }
  const paddles=[-1,1].map(side=>{
    const pivot=new THREE.Group();
    pivot.position.set(side*.70,.65,-.14);
    const oar=new THREE.Group();
    const shaft=new THREE.Mesh(shafts,paddleWood);
    shaft.position.y=.25;
    const blade=new THREE.Mesh(blades,deckWood);
    blade.position.y=.99;
    oar.add(shaft,blade);
    oar.rotation.z=-side*Math.PI/2;
    pivot.rotation.y=side*.18;
    pivot.add(oar);
    const rowlock=new THREE.Mesh(new THREE.CylinderGeometry(.045,.052,.11,8),paint);
    rowlock.position.copy(pivot.position);
    rowlock.position.y-=.043;
    boat.add(rowlock);
    boat.add(pivot);
    return {pivot,oar,side,grip:new THREE.Vector3()};
  });
  // 船体/甲板/长凳/桨架烘焙合并成一个网格，只保留左右船桨 pivot 可动；桨杆与桨叶同一 pivot 也合为一份
  mergeBakedStatic(boat, { extraSkip: paddles.map(paddle => paddle.pivot) });
  mergeStaticGroup(boat, { extraSkip: paddles.map(paddle => paddle.pivot) });
  for (const paddle of paddles) mergeBakedStatic(paddle.oar);
  return {boat,paddles};
}

// 供联机公共世界复用：远端玩家划船时挂上与本机完全一致的小木船与船桨
export function createPeerBoat(color = 0xb8523a) {
  const { boat, paddles } = hullModel(color);
  return {
    boat,
    paddles,
    seat: { height: SEAT.top - DECK, grips: paddles.map(p => p.grip) },
  };
}

export function createLakeBoats({scene,walk,requestRender}, say, audio) {
  const {model,scale,physics}=walk;
  const origin=model.position;
  const boats=[];
  let aboard;
  // 划船船尾尾流波纹与桨叶入水涟漪（对象池复用，零 GC）
  const wakeGroup=new THREE.Group();
  wakeGroup.name='划船水波纹';
  scene.add(wakeGroup);
  const wakeGeo=new THREE.RingGeometry(.46,.62,24);
  wakeGeo.rotateX(-Math.PI/2);
  const wakes=Array.from({length:28},()=>{
    const mat=new THREE.MeshBasicMaterial({
      color:0xdaf2f7,transparent:true,opacity:0,depthWrite:false,side:THREE.DoubleSide,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
    });
    const mesh=new THREE.Mesh(wakeGeo,mat);
    mesh.visible=false;
    mesh.renderOrder=4;
    wakeGroup.add(mesh);
    return {mesh,mat,age:0,life:0,startScale:1,endScale:3,maxOpacity:.5};
  });
  let wakeCursor=0, wakeTimer=0;
  function spawnWake(wx,wy,wz,startScale,endScale,life,maxOpacity) {
    const w=wakes[wakeCursor++%wakes.length];
    w.mesh.position.set(wx,wy+.035*scale,wz);
    w.mesh.scale.setScalar(startScale*scale);
    w.mesh.visible=true;
    w.mat.opacity=maxOpacity;
    w.age=0;w.life=life;w.startScale=startScale;w.endScale=endScale;w.maxOpacity=maxOpacity;
  }
  function tickWakes(dt) {
    let alive=false;
    for (const w of wakes) {
      if (!w.mesh.visible) continue;
      w.age+=dt;
      const t=w.age/w.life;
      if (t>=1) { w.mesh.visible=false; continue; }
      alive=true;
      const ease=1-Math.pow(1-t,1.6);
      w.mesh.scale.setScalar((w.startScale+(w.endScale-w.startScale)*ease)*scale);
      w.mat.opacity=w.maxOpacity*(1-t)*(1-t*.35);
    }
    return alive;
  }
  const worldX=x=>origin.x+x*scale, worldZ=z=>origin.z+z*scale;
  const height=(x,z)=>physics.lakeWater(worldX(x),worldZ(z),origin.y+8*scale,24*scale);
  const water=(x,z)=>physics.fishingWater(worldX(x),worldZ(z),origin.y+8*scale,24*scale);
  function fits(x,z,yaw,sample) {
    const a=Math.sin(yaw), b=Math.cos(yaw);
    return [[0,0],[0,-HALF_LENGTH],[0,HALF_LENGTH],[-HALF_WIDTH,0],[HALF_WIDTH,0]]
      .every(([side,fore])=>sample(x+side*b+fore*a,z-side*a+fore*b)!==undefined);
  }
  // Find a shallow-water mooring near each named shoreline anchor using the
  // real lake collider. The opposite shore and other ponds are independent.
  for (const [index,[x,z,color]] of [[-37,-35,0x597b83],[-21,-48,0xa06649],[-67,-67,0x455d70]].entries()) {
    let best;
    for(let r=0;r<=45&&!best;r+=2) {
      for(let i=0;i<16;i++) {
        const angle=i*Math.PI/8, bx=x+r*Math.cos(angle), bz=z+r*Math.sin(angle);
        if (boats.some(b=>Math.hypot(b.x-bx,b.z-bz)<9)) continue;
        const y=height(bx,bz);
        if(y===undefined || !fits(bx,bz,angle,height)) continue;
        if(![-1,1].some(side=>walk.walkableGround(worldX(bx+Math.cos(angle)*3.3*side),worldZ(bz-Math.sin(angle)*3.3*side))!==undefined)) continue;
        best={x:bx,z:bz,yaw:angle,y};
        break;
      }
    }
    if (!best) continue;
    const {boat,paddles}=hullModel(color);
    boat.name='精工湖划艇 '+(index+1);
    boat.scale.setScalar(scale);
    boat.position.set(worldX(best.x),best.y,worldZ(best.z));
    boat.rotation.y=best.yaw;
    scene.add(boat);
    boats.push({...best,boat,paddles,phase:0,speed:0,
      seat:{height:SEAT.top-DECK,grips:paddles.map(paddle=>paddle.grip)}});
  }

  function positionRider(b) {
    const deck=b.boat.position.y+DECK*scale;
    walk.eyeHeight=1.27;
    walk.camera.position.set(worldX(b.x+Math.sin(b.yaw)*SEAT.z),deck+walk.eyeHeight*scale,worldZ(b.z+Math.cos(b.yaw)*SEAT.z));
    walk.floor=deck;
    walk.eye=walk.camera.position.y;
    walk.boatYaw=b.yaw;
    walk.boatSeat=b.seat;
    for(const {oar,grip} of b.paddles) oar.localToWorld(grip.set(0,-.44,0));
  }
  function board(b) {
    const p=walk.pose();
    if(aboard||walk.riding||walk.passenger||p.flying||(!walk.grounded&&!walk.swimming)||
      Math.hypot(b.x-p.x,b.z-p.z)>BOARD_REACH||Math.abs(walk.camera.position.y-b.y)>3.5*scale) return false;
    aboard=b;
    walk.boating=true;
    document.body.classList.add('echo-boating');
    walk.keys.clear();
    walk.waterMotion=null;
    walk.swimming=walk.jumping=walk.wadeJump=walk.onLakeIce=false;
    walk.grounded=true;
    walk.velocity=walk.lift=0;
    positionRider(b);
    requestRender();
    say('前后划桨 · 左右转向 · 可在船上钓鱼');
    return true;
  }
  function release() {
    if (!aboard) return;
    aboard.speed=0;
    aboard=undefined;
    walk.boating=false;
    document.body.classList.remove('echo-boating');
    walk.boatYaw=undefined;
    walk.boatSeat=undefined;
    walk.keys.clear();
    requestRender();
  }
  function leave() {
    if(!aboard) return;
    const b=aboard, a=Math.sin(b.yaw), c=Math.cos(b.yaw);
    const p=walk.pose();
    const sides=[1,-1].flatMap(side=>[1.45,2.10,2.8].map(distance=>({
      x:b.x+c*side*distance,z:b.z-a*side*distance,
    })));
    for(const spot of sides) {
      const floor=walk.walkableGround(worldX(spot.x),worldZ(spot.z));
      if(floor!==undefined&&Math.abs(floor-b.y)<1.1*scale) {
        release();
        walk.landAt({...p,...spot});
        return;
      }
    }
    const spot=sides.find(({x,z})=>water(x,z)!==undefined);
    if(!spot) {say('船边没有安全的落脚处');return;}
    const y=water(spot.x,spot.z);
    release();
    walk.grounded=false;
    walk.camera.position.set(worldX(spot.x),y+.61*scale,worldZ(spot.z));
    walk.eye=walk.camera.position.y;
    walk.enterWater();
    requestRender();
  }
  let boatCullAt=0, boatsNear=true;
  function tick(dt,paused) {
    const nowTick=performance.now();
    if(nowTick>=boatCullAt){
      boatCullAt=nowTick+160;
      const p=walk?.pose?.();
      boatsNear=!p||!Number.isFinite(p.x)||Math.hypot(p.x+37,p.z+26)<130;
      wakeGroup.visible=boatsNear;
      for(const b of boats) b.boat.visible=boatsNear;
    }
    if(!boatsNear) return;
    const wakesAlive=tickWakes(dt);
    if(!aboard) { if (wakesAlive) requestRender(); return; }
    const b=aboard;
    const oldYaw=b.yaw;
    const sailing=!paused&&!walk.inputPaused&&!walk.actorFishing;
    const {f,r,pressed}=walk.axes();
    const braking=pressed('Space')||!sailing;
    const target=!braking?f*(f<0?1.7:3.9):0;
    b.speed=braking?0:THREE.MathUtils.damp(b.speed,target,f?2.4:1.5,dt);
    const yaw=b.yaw-(sailing?r*1.38*dt:0);
    const x=b.x-Math.sin(yaw)*b.speed*dt, z=b.z-Math.cos(yaw)*b.speed*dt;
    if ((x!==b.x||z!==b.z||yaw!==b.yaw)&&fits(x,z,yaw,water)&&
        !boats.some(other=>other!==b&&Math.hypot(other.x-x,other.z-z)<3.3)) {
      Object.assign(b,{x,z,yaw});
    } else if(x!==b.x||z!==b.z) b.speed=0;
    const prevCos=Math.cos(b.phase);
    const strength=sailing?Math.max(Math.abs(f),Math.abs(r)*.66):0;
    if(sailing&&(f||r)) b.phase+=dt*(3.4+Math.abs(f)*2.2);
    const nextCos=Math.cos(b.phase);
    const dir=Math.sign(f||1);
    for(const {pivot,oar,side} of b.paddles) {
      const phase=b.phase+side*r*.75;
      // 桨叶下压入水(cos>0)时向船尾(+Z)向后划水推船前行(-Z)，出水时向前复位
      pivot.rotation.y=-Math.sin(phase)*side*.46*strength*dir+side*.18;
      oar.rotation.z=-side*(Math.PI/2+Math.cos(phase)*.32*strength);
    }
    const ice=physics.lakeIce.surface(worldX(b.x),worldZ(b.z));
    const level=Math.max(b.y,ice??b.y);
    const levelChanged=b.boat.position.y!==level;
    b.boat.position.set(worldX(b.x),level,worldZ(b.z));
    b.boat.rotation.y=b.yaw;
    positionRider(b);
    // 划桨入水音效 + 双桨涟漪
    if (sailing && strength > .12 && prevCos <= .15 && nextCos > .15 && ice === undefined) {
      audio?.boatStroke?.(strength);
      const sa=Math.sin(b.yaw), ca=Math.cos(b.yaw);
      for (const side of [-1, 1]) {
        const ox=b.x+ca*side*1.45-sa*.12, oz=b.z-sa*side*1.45-ca*.12;
        spawnWake(worldX(ox),level,worldZ(oz),.32,1.95,1.15,.44);
      }
    }
    // 船尾持续波纹（移动时在船后方逐圈扩散）
    wakeTimer-=dt;
    if (Math.abs(b.speed)>.22 && ice === undefined && wakeTimer<=0) {
      wakeTimer=Math.max(.12,.26-Math.abs(b.speed)*.03);
      const sa=Math.sin(b.yaw), ca=Math.cos(b.yaw);
      const backSign=b.speed>=0?1:-1;
      const sx=b.x+sa*1.72*backSign, sz=b.z+ca*1.72*backSign;
      const spdK=Math.min(1,Math.abs(b.speed)/3.6);
      spawnWake(worldX(sx),level,worldZ(sz),.50,2.8+spdK*1.5,1.65,.34+.22*spdK);
    }
    if(levelChanged||oldYaw!==b.yaw||f||r||Math.abs(b.speed)>.015||wakesAlive) requestRender();
  }
  function check(p,offer) {
    if(aboard) {offer('leave-boat','下船',leave,null,0,'exit-vehicle');return;}
    for(const b of boats) if(Math.hypot(b.x-p.x,b.z-p.z)<=BOARD_REACH) {
      offer('board-boat-'+b.boat.id,'登上划艇',()=>board(b),b,BOARD_REACH,'board');
    }
  }
  return {tick,check,release,get active(){return Boolean(aboard);},get count(){return boats.length;}};
}
