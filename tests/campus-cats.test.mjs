import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAMPUS_CATS, CAMPUS_DOGS, CAT_COATS, CAT_LEVELS, catLevel, catTitles, cleanCatSave } from '../js/echo/campus-cats.mjs';

test('the campus has 57 stable cat IDs and exactly three of each approved coat', () => {
  assert.equal(new Set(CAMPUS_CATS.map(cat=>cat.id)).size,57);
  const coats=Array(CAT_COATS.length).fill(0);
  const zones={};
  for(const cat of CAMPUS_CATS) {
    coats[cat.coat]++;
    zones[cat.zone]=(zones[cat.zone]||0)+1;
  }
  assert.ok(coats.every(count=>count===3));
  assert.deepEqual(zones,{c1:5,c2:5,c3:5,c4:5,j01:5,j02:5,library:5,north:5,hill:2,lake:5,roads:10});
  assert.equal(CAMPUS_DOGS.length,10);
});

test('old saves open empty and invalid unlocks cannot activate companion options', () => {
  assert.deepEqual(cleanCatSave(),{records:{},following:null,title:''});
  const save=cleanCatSave({following:'cat-01',title:'guardian',records:{
    'cat-01':{points:29,nick:'旧名字',adopted:true},
    'cat-02':{points:199,nick:'一二三四五六七八九十',adopted:true},
    'invalid':{points:-3},
  }});
  assert.equal(save.following,null);
  assert.equal(save.records['cat-01'].nick,'');
  assert.equal(save.records['cat-02'].nick,'一二三四五六七八');
  assert.equal(save.records['cat-02'].adopted,false);
  assert.equal(save.title,'guardian');
});

test('adoption titles persist after release and the affinity curve is capped', () => {
  const save=cleanCatSave({following:'cat-01',title:'roommate',records:{
    'cat-01':{points:550,adopted:false,everAdopted:true},
  }});
  assert.equal(save.records['cat-01'].points,500);
  assert.equal(save.following,'cat-01');
  assert.equal(save.title,'roommate');
  assert.equal(catTitles(save).find(title=>title.id==='roommate').earned,true);
  assert.deepEqual(CAT_LEVELS.map(level=>catLevel(level.points)),[0,1,2,3,4,5,6]);
});
