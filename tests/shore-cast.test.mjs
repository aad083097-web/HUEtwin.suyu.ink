import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { findShoreCast, SHORE_FISHING_REACH } from '../js/echo/shore-cast.mjs';

test('cast lands about ten metres beyond the shore as the angler steps back',()=>{
  const lake=(x,z)=>z<-4?0:undefined;
  for(const z of [-3.8,0,5]) {
    const point=findShoreCast(0,z,lake);
    assert.ok(point&&Math.abs(point.z+14)<.08);
    assert.equal(point.y,0);
  }
});

test('campus fishing appears near the edge and still casts ten metres into water',()=>{
  const lake=(_x,z)=>z<-4?0:undefined;
  const cast=z=>findShoreCast(0,z,lake,()=>true,SHORE_FISHING_REACH);
  assert.equal(cast(0),null);
  const close=cast(-.9);
  assert.ok(close&&Math.abs(close.z+14)<.08);
});

test('the same shore cast works for a small pond well away from the lake',()=>{
  const pond=(x,z)=>Math.hypot(x+340,z-110)<1.4?1:undefined;
  const point=findShoreCast(-340,112.2,pond);
  assert.ok(point);
  assert.equal(pond(point.x,point.z),1);
  assert.equal(findShoreCast(-340,110,pond),null,'no ordinary cast while in open water');
  assert.equal(findShoreCast(-340,145,pond),null,'dry land beyond casting distance');
  const puddle=(x,z)=>z<-4&&z>-4.3?0:undefined;
  assert.equal(findShoreCast(0,0,puddle),null,'too small to land the float');
});

test('a blocked cast does not mask a clear target at a neighboring shore',()=>{
  const beach=(x,z)=>z<-4&&z>-10?0:undefined;
  const result=findShoreCast(0,0,beach,(x)=>x>.5);
  assert.ok(result.x>.5);
  assert.equal(findShoreCast(0,0,beach,()=>false),null);
});

test('real physics keeps ponds available in winter and excludes solid-covered water',async()=>{
  const three=new URL('../libs/three/build/three.module.js',import.meta.url).href;
  const hooks=registerHooks({resolve(specifier,context,nextResolve) {
    return nextResolve(specifier==='three'?three:specifier,context);
  }});
  try {
    const THREE=await import(three);
    const { createCampusPhysics }=await import('../js/campusPhysics.js');
    const model=new THREE.Group();
    function horizontal(name,x,width,height,y) {
      const mesh=new THREE.Mesh(new THREE.PlaneGeometry(width,height),new THREE.MeshBasicMaterial());
      mesh.name=name;mesh.rotation.x=-Math.PI/2;mesh.position.set(x,y,0);model.add(mesh);
    }
    horizontal('lake__校园湖水',0,12,12,0);
    horizontal('third_wetland__校园湖水',50,8,5,0);
    horizontal('池塘 · 清蓝水面',90,4,4,0);
    horizontal('石桥',50,2,2,.6);
    model.updateMatrixWorld(true);
    const now=Date.now;
    let date=now();
    Date.now=()=>date;
    try {
      const physics=await createCampusPhysics({model,scale:1,pick:{meshes:[]}});
      assert.equal(physics.fishingWater(0,0,2,5),0);
      assert.equal(physics.fishingWater(50,0,2,5),undefined,'water below bridge is not exposed');
      assert.equal(physics.fishingWater(52,0,2,5),0);
      assert.equal(physics.fishingWater(90,0,2,5),0,'rendered clear-blue pond also registers');
      physics.lakeIce.setWinter(true);
      assert.equal(physics.fishingWater(0,0,2,5),0,'water is open during early freeze');
      date+=60_000;
      assert.equal(physics.fishingWater(0,0,2,5),undefined);
      assert.equal(physics.fishingWater(90,0,2,5),0);
      assert.equal(physics.fishingArcClear({x:90,y:1.6,z:4},90,0,0),true);
    } finally {Date.now=now;}
  } finally {hooks.deregister();}
});
