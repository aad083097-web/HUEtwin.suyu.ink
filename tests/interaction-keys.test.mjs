import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignInteractionKeys, rankNearbyInteractions } from '../js/echo/interaction-keys.mjs';

const choices=actions=>assignInteractionKeys(actions).map(({key,action,side})=>[key,action.id,Boolean(side)]);

test('nearby objects are ranked by facing and then distance',()=>{
  const candidates=[
    {id:'left',kind:'npc',target:{x:-1,z:0},reach:6},
    {id:'ahead-far',kind:'npc',target:{x:0,z:-3},reach:6},
    {id:'ahead-near',kind:'story',target:{x:0,z:-2},reach:6},
    {id:'out-of-reach',kind:'story',target:{x:0,z:-4},reach:6},
  ];
  const ranked=rankNearbyInteractions(candidates,{x:0,z:0,bearing:0});
  assert.deepEqual(ranked.map(({id})=>id),['ahead-near','ahead-far','left']);
  assert.deepEqual(choices(ranked),[['F','ahead-near',false],['E','ahead-far',false]]);
  assert.equal(rankNearbyInteractions(candidates,{x:0,z:0,bearing:270})[0].id,'left');
});

test('背对的目标靠后，距离与朝向综合权重排序合理',()=>{
  const candidates=[
    {id:'behind-close',kind:'npc',target:{x:0,z:0.8},reach:6},
    {id:'front-mid',kind:'story',target:{x:0,z:-2.2},reach:6},
    {id:'side-close',kind:'npc',target:{x:1.0,z:0},reach:6},
  ];
  const ranked=rankNearbyInteractions(candidates,{x:0,z:0,bearing:0});
  assert.deepEqual(ranked.map(({id})=>id),['front-mid','side-close','behind-close']);
});

test('vehicle control keeps F while the focused object stays first on screen',()=>{
  for(const id of ['board-shuttle','dismount','leave-utility','leave-shuttle','leave-boat']) {
    assert.deepEqual(choices([
      {id:'story-1',kind:'story'},{id:'npc-1',kind:'npc'},
      {id,kind:id==='board-shuttle'?'board':'exit-vehicle'},
    ]),[['E','story-1',false],['F',id,false]]);
  }
});

test('one cat and fishing use the side prompt with unique shortcuts',()=>{
  const cat={id:'cat-1',kind:'cat'}, fish={id:'fish'};
  assert.deepEqual(choices([cat,fish]),[['E','cat-1',true],['H','fish',true]]);
  assert.deepEqual(choices([
    cat,fish,{id:'board-shuttle',kind:'board'},{id:'npc-1',kind:'npc'}, {id:'cat-2',kind:'cat'},
  ]),[['F','board-shuttle',false],['E','npc-1',false],['G','cat-1',true],['H','fish',true]]);
  assert.deepEqual(choices([]),[]);
});
