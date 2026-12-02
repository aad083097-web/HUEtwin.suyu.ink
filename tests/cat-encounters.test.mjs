import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCatEncounters } from '../js/echo/cat-encounters.mjs';

const pair = () => [{id:'a',x:0,z:0,floor:0},{id:'b',x:1.4,z:0,floor:.1}];
const ready = () => true;

test('a close encounter rolls once, with a strict 50 percent threshold', () => {
  const cats=pair();
  let rolls=0;
  const scan=createCatEncounters(()=>{rolls++;return .49;});
  assert.equal(scan(cats,1000,ready).length,1);
  assert.equal(scan(cats,30000,ready).length,0);
  assert.equal(rolls,1);
  assert.equal(createCatEncounters(()=>.5)(cats,1000,ready).length,0);
});

test('encounters ignore occupied cats and cats on another floor', () => {
  const cats=pair();
  const scan=createCatEncounters(()=>0);
  assert.deepEqual(scan(cats,1000,cat=>cat.id!=='a'),[]);
  cats[1].floor=3;
  assert.deepEqual(scan(cats,1500,ready),[]);
  cats[1].floor=0;
  assert.equal(scan(cats,2000,ready).length,1);
});

test('a separation and cooled-down reentry are required', () => {
  const cats=pair();
  const scan=createCatEncounters(()=>0);
  assert.equal(scan(cats,1000,ready).length,1);
  cats[1].x=3;
  scan(cats,2000,ready);
  cats[1].x=1.4;
  assert.equal(scan(cats,3000,ready).length,0);
  assert.equal(scan(cats,24000,ready).length,0);
  cats[1].x=3;
  scan(cats,25500,ready);
  cats[1].x=1.4;
  assert.equal(scan(cats,26000,ready).length,1);
});
