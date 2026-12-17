import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { createLakeIce, ICE_FREEZE_MS, ICE_THAW_MS, ICE_REPAIR_MS, ICE_HOLE_RADIUS } from '../js/lake-ice.mjs';
import { WADE_SPEED } from '../js/swim-tuning.mjs';

const threeURL = new URL('../libs/three/build/three.module.js', import.meta.url).href;
registerHooks({ resolve(specifier, context, next) {
  return next(specifier === 'three' ? threeURL : specifier, context);
} });
const THREE = await import('three');
const { createCampusPhysics } = await import('../js/campusPhysics.js');
const { Walk } = await import('../js/walk.js');

test('winter spreads gradually, persists across reload and thaws gradually', () => {
  let t = 100_000, data;
  const storage = { getItem: () => data, setItem: (key, value) => { data = value; } };
  const create = () => createLakeIce({ now: () => t, storage, waterAt: () => 0 });
  let ice = create();
  assert.equal(ice.active, false);
  ice.setWinter(true);
  assert.equal(ice.covers(0, 0), false);
  t += ICE_FREEZE_MS / 2;
  assert.equal(ice.snapshot().amount, .5);
  assert.ok(ice.covers(-20, 35));
  assert.equal(ice.covers(0,0), false);
  ice = create();
  ice.setWinter(true);
  assert.equal(ice.snapshot().amount, .5);
  t += ICE_FREEZE_MS / 2;
  assert.ok(ice.covers(0,0));
  ice.setWinter(false);
  t += ICE_THAW_MS / 2;
  assert.equal(ice.snapshot().amount, .5);
  t += ICE_THAW_MS / 2;
  assert.equal(ice.active, false);
});

test('three nearby landing impacts break a hole that shrinks and reseals at 24 hours', () => {
  let t = 100_000, data;
  const impacts = [];
  const storage = { getItem: () => data, setItem: (key, value) => { data = value; } };
  const create = () => createLakeIce({ now: () => t, storage, waterAt: () => -2.245, onImpact: hit => impacts.push(hit) });
  let ice = create();
  ice.setWinter(true);
  t += ICE_FREEZE_MS;
  for (const [x,z] of [[0,0],[.5,0],[0,0]]) ice.land(x,z);
  assert.deepEqual(impacts, [false,false,true]);
  assert.equal(ice.covers(0,0), false);
  assert.equal(ice.covers(2,0), true);
  assert.deepEqual(ice.castTarget(3,0), { x:0, y:-2.245, z:0 });
  assert.equal(ice.castTarget(19,0), null);
  t += ICE_REPAIR_MS / 2;
  ice = create();
  ice.setWinter(true);
  assert.equal(ice.snapshot().holes[0].radius, ICE_HOLE_RADIUS / 2);
  t += ICE_REPAIR_MS / 2;
  assert.equal(ice.snapshot().holes.length, 0);
  assert.equal(ice.covers(0,0), true);
  assert.equal(ice.castTarget(2,0), null);
});

test('Rapier and Walk agree on standable ice, break-through and climbing back onto the rim', async () => {
  let worldTime = Date.now();
  Object.defineProperty(globalThis, 'localStorage', { configurable:true, value:{
    getItem: () => JSON.stringify({ winterSince: worldTime - ICE_FREEZE_MS }),
    setItem: () => {},
  } });
  const model = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.BoxGeometry(30,.9,30), new THREE.MeshBasicMaterial());
  floor.name = 'site_base'; floor.position.y = -1.35;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(20,20), new THREE.MeshBasicMaterial());
  water.rotation.x = -Math.PI/2; water.name = 'lake__校园湖水';
  model.add(floor,water); model.updateMatrixWorld(true);
  const impacts=[];
  const physics = await createCampusPhysics({ model, scale:1, pick:{ meshes:[] } }, [], undefined, hit=>impacts.push(hit));
  const walk = Object.assign(Object.create(Walk.prototype), {
    physics, scale:1, baseY:0, model, waterMotion:null, grounded:true, flying:false,
    camera:{position:new THREE.Vector3(0,-.9+1.68+.025,0)}, eyeHeight:1.68, velocity:0,
    floor:-.9, box:{min:{x:-15,z:-15},max:{x:15,z:15}},
  });
  assert.equal(physics.water(0,0,2,3),0);
  assert.ok(Math.abs(physics.support(0,0,2)+.9)<.001);
  physics.lakeIce.setWinter(true);
  assert.equal(physics.water(0,0,2,3),undefined);
  assert.ok(Math.abs(physics.support(0,0,2)-.035)<.001);
  assert.ok(physics.lakeIce.footing(0,0,.04));
  // A player left on the old lake-bed height must settle on newly solid ice
  // even while stationary, both on foot and on the bicycle.
  walk.inputPaused=true;
  for (const riding of [false,true]) {
    walk.riding=riding;
    walk.camera.position.set(0,-.9+1.68+.025,0);
    walk.eyeHeight=1.68;
    walk.floor=-.9;
    assert.equal(walk.update(1/60),true);
    assert.ok(walk.camera.position.y-walk.eyeHeight>=.035);
    assert.ok(Math.abs(walk.floor-.035)<.001);
    assert.ok(walk.grounded&&walk.onLakeIce);
  }
  walk.inputPaused=walk.riding=false;
  walk.eyeHeight=1.68;
  walk.camera.position.y=.035+1.68+.025;
  walk.floor=.035;
  for (let i=0;i<3;i++) {
    walk.jump();
    assert.ok(walk.velocity>0 && !walk.grounded);
    for (let frame=0;frame<100&&walk.jumping;frame++) walk.gravityStep(1/60,0,0,1.68);
    assert.equal(walk.jumping,false);
  }
  assert.deepEqual(impacts,[false,false,true]);
  assert.equal(physics.water(0,0,2,3),0);
  assert.ok(physics.lakeIce.castTarget(2,0));
  assert.equal(walk.swimming,true);
  for (let i=0;i<6;i++) walk.swimStep(.33,0,.1);
  assert.equal(walk.swimming,false);
  assert.equal(walk.grounded,true);
  assert.equal(walk.onLakeIce,true);
});

test('shallow wading slows jumps and waist-deep water prevents them', () => {
  assert.ok(WADE_SPEED > 2.25);
  const walk = Object.assign(Object.create(Walk.prototype), {
    grounded:true, swimming:false, camera:{position:{y:1.68}}, rotation:{y:0},
    scale:1, eyeHeight:1.68, velocity:0, axes:()=>({f:1,r:0,sprint:true}),
    swimStep:()=>false,
  });
  function launch(waterMotion) {
    Object.assign(walk,{grounded:true,waterMotion,velocity:0,jumping:false});
    let motion;
    walk.gravityStep=(_dt,x,z)=>{motion={x,z,vy:walk.velocity};return true;};
    walk.jump();
    assert.ok(walk.jumping&&walk.velocity>0&&!walk.grounded);
    walk.updateWalk(1/60);
    return motion;
  }
  const onLand=launch(null);
  const wading=launch({depth:.35});
  assert.equal(wading.vy,onLand.vy);
  assert.equal(wading.z,-WADE_SPEED);
  assert.ok(Math.abs(wading.z)<Math.abs(onLand.z));
  Object.assign(walk,{grounded:true,swimming:false,waterMotion:{depth:.85},velocity:0});
  walk.jump();
  assert.equal(walk.velocity,0);
  Object.assign(walk,{grounded:false,swimming:true,waterMotion:{depth:.85},velocity:0});
  walk.jump();
  assert.equal(walk.velocity,0);
});

test('thin export base allows sinking, shore wading and clear lines around the monument', async () => {
  const model=new THREE.Group();
  const add=(name,geometry,x,y,z)=>{
    const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial());
    mesh.name=name;
    mesh.position.set(x,y,z);
    model.add(mesh);
    return mesh;
  };
  add('校园地表 · 连续底面',new THREE.PlaneGeometry(40,40),0,-.07,0).rotation.x=-Math.PI/2;
  add('QGIS 水面 · 精工湖',new THREE.PlaneGeometry(20,20),0,0,0).rotation.x=-Math.PI/2;
  add('铸新碑',new THREE.BoxGeometry(3,6,1),0,3,14);
  model.updateMatrixWorld(true);
  const physics=await createCampusPhysics({model,scale:1,pick:{meshes:[]}});
  const walk=Object.assign(Object.create(Walk.prototype),{
    physics,model,scale:1,baseY:0,eyeHeight:1.68,grounded:true,
    camera:{position:new THREE.Vector3(0,1.635,0)},
    box:{min:{x:-20,z:-20},max:{x:20,z:20}},
  });
  assert.ok(Math.abs(walk.bicycleWater())<.001);
  walk.swimStep(0,0,1);
  assert.equal(walk.swimming,true);
  for(let i=0;i<93;i++) assert.ok(walk.swimStep(.1,0,1/30));
  assert.equal(walk.swimming,false);
  assert.ok(walk.grounded && walk.waterMotion.depth>.1 && walk.waterMotion.blend===0);
  const target=new THREE.Vector3(0,3,17);
  assert.equal(physics.lineBlocked(new THREE.Vector3(0,3,11),target),true);
  assert.equal(physics.lineBlocked(new THREE.Vector3(6,3,11),target),false);
});
