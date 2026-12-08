import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createForestAudibility, nearbyGrass, wildlifeLevels } from '../js/forest-audio.js';

const tree = (x,z,type=0) => [x,z,0,4,7,type];
test('birds fade beyond a nearby grove and cannot play beside isolated trees or a row',()=>{
  const forest=createForestAudibility([tree(-2,-2),tree(2,-2),tree(-2,2),tree(2,2)],1);
  assert(forest(0,0)>.8);
  assert(forest(3,0)>0&&forest(3,0)<forest(0,0));
  assert.equal(forest(16,0),0);
  const roadside=createForestAudibility([tree(-4,0),tree(-3,1),tree(-3,-1),tree(-5,2),tree(1,1,1)],1);
  assert.equal(roadside(0,0),0);
  assert.equal(createForestAudibility([tree(2,0),tree(-2,0)],1)(0,0),0);
});

test('crickets require summer darkness and a grass edge within 3.6 metres',()=>{
  const grass=x=>x>=0;
  assert.equal(nearbyGrass(0,0,grass),1);
  assert(nearbyGrass(-1,0,grass)>nearbyGrass(-2,0,grass));
  assert.equal(nearbyGrass(-4,0,grass),0);
  assert.deepEqual(wildlifeLevels(-13,1,0,1,1),[0,1]);
  assert.deepEqual(wildlifeLevels(25,1,0,1,1),[1,0]);
  assert.deepEqual(wildlifeLevels(-13,0,0,1,1),[0,0]);
  assert.deepEqual(wildlifeLevels(-13,1,0,1,0),[0,0]);
});
