import assert from 'node:assert/strict';
import test from 'node:test';
import { findShoreCast } from '../js/echo/shore-cast.mjs';

test('cast lands 2–3 metres beyond the shore as the angler steps back',()=>{
  const lake=(x,z)=>z<-4?0:undefined;
  for(const z of [-3.8,0,5]) {
    const point=findShoreCast(0,z,lake);
    assert.ok(point&&point.z>=-7&&point.z<=-6);
    assert.equal(point.y,0);
  }
});

test('cast avoids narrow water and blocks casting while already in the lake',()=>{
  const channel=(x,z)=>z<-4&&z>-6?0:undefined;
  assert.equal(findShoreCast(0,0,channel),null);
  assert.equal(findShoreCast(0,-5,channel),null);
});
