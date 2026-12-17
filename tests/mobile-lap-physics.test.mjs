import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCampusModel } from './campus-model.mjs';
import { point, length } from '../js/perf-lap.mjs';

test('手机简化碰撞保留全程内环路面支撑', async () => {
  const {model,pick}=await loadCampusModel();
  const {createCampusPhysics}=await import('../js/campusPhysics.js');
  const build=mobile=>createCampusPhysics({model,scale:1,pick:{meshes:pick},mobile},[]);
  const mobile=await build(true),desktop=await build(false);
  assert.ok(mobile.stats.triangles<1_000_000);
  const failures=[];
  for(let m=0;m<length;m+=2){
    const [x,z]=point(m);
    const a=desktop.support(x,z,1.5), b=mobile.support(x,z,1.5);
    if(!(Math.abs(a-b)<.01))failures.push({m,a,b});
  }
  assert.deepEqual(failures,[]);
});
