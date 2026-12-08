import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { BICYCLE_RIG, SCOOTER_RIG } from '../js/ride-tuning.mjs';

test('both bike noses detect a wall before the rider meets it, and clear a low curb', async ()=>{
  const three=new URL('../libs/three/build/three.module.js',import.meta.url).href;
  const hooks=registerHooks({resolve(specifier,context,nextResolve) {
    return nextResolve(specifier==='three'?three:specifier,context);
  }});
  try {
    const T=await import(three);
    const {createCampusPhysics}=await import('../js/campusPhysics.js');
    const model=new T.Group();
    const wall=new T.Mesh(new T.BoxGeometry(2,2,.3),new T.MeshBasicMaterial());
    wall.name='测试围墙';
    wall.position.set(0,1,-1.02);
    const curb=new T.Mesh(new T.BoxGeometry(2,.14,.30),new T.MeshBasicMaterial());
    curb.name='测试侧石';
    curb.position.set(4,.07,-.92);
    model.add(wall,curb);
    model.updateMatrixWorld(true);
    const physics=await createCampusPhysics({model,scale:1,pick:{meshes:[]}});
    for(const rig of [BICYCLE_RIG,SCOOTER_RIG]) {
      const reach=-rig.front+rig.radius-.13;
      assert.ok(physics.bikeObstacle({x:0,y:1.82,z:0},1.82,0,-.10,reach));
      assert.equal(physics.bikeObstacle({x:0,y:1.82,z:0},1.82,0,.10,reach),false);
      assert.equal(physics.bikeObstacle({x:4,y:1.82,z:0},1.82,0,-.10,reach),false);
    }
  } finally {hooks.deregister();}
});
