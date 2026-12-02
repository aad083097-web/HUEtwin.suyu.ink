import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseFish, fishTypes, restoreFish } from '../js/echo/fish-catalog.mjs';

test('鱼种 ID 唯一，现有四个鱼种与旧存档兼容',()=>{
  assert.equal(new Set(fishTypes.map(fish=>fish.id)).size,fishTypes.length);
  assert.deepEqual(restoreFish({
    silver:{count:3,stamp:20},
    crucian:{count:0,stamp:21},
    carp:{count:2,caught:4,stamp:22},
    perch:{count:1,stamp:23},
    forgotten:{count:4,stamp:24},
  }),{
    silver:{count:3,caught:3,stamp:20},
    crucian:{count:0,caught:1,stamp:21},
    carp:{count:2,caught:4,stamp:22},
    perch:{count:1,caught:1,stamp:23},
  });
  assert.equal(fishTypes.find(fish=>fish.id==='carp').name,'锦鲤');
});

test('首次上鱼为白条，图鉴里每个鱼种都能在湖里钓到',()=>{
  assert.equal(chooseFish({},{}).id,'silver');
  const records={silver:{count:0,caught:1}};
  const reached=new Set();
  for(let i=0;i<10000;i++) reached.add(chooseFish(records,{season:'spring',hours:12},()=>i/10000).id);
  assert.deepEqual([...reached],fishTypes.map(fish=>fish.id));
});
