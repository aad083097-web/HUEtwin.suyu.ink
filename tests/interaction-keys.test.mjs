import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignInteractionKeys } from '../js/echo/interaction-keys.mjs';

const choices=actions=>assignInteractionKeys(actions).map(({key,action})=>[key,action.id]);

test('vehicle exit always gets F, even when a story or vehicle return is offered first',()=>{
  for(const id of ['dismount','leave-utility','leave-shuttle','leave-boat']) {
    assert.deepEqual(choices([
      {id:'return',kind:'vehicle-service'}, {id:'story-1',kind:'story'},
      {id,kind:'exit-vehicle'}, {id:'npc-1',kind:'npc'},
    ]),[['F',id],['E','npc-1'],['G','story-1'],['H','return']]);
  }
});

test('boarding uses F; NPCs take E ahead of animals, stories and other boarding options',()=>{
  const actions=[
    {id:'story-1',kind:'story'}, {id:'campus-cat-03',kind:'animal'}, {id:'fish'},
    {id:'board-shuttle',kind:'board'}, {id:'npc-1',kind:'npc'}, {id:'bike',kind:'board'},
  ];
  assert.deepEqual(choices(actions),[
    ['F','board-shuttle'],['E','npc-1'],['G','campus-cat-03'],['H','fish'],
    [null,'story-1'],[null,'bike'],
  ]);
  assert.equal(actions.length,6);
});

test('without a vehicle F goes to the highest-priority ordinary interaction',()=>{
  assert.deepEqual(choices([
    {id:'story-1',kind:'story'}, {id:'pet',kind:'animal'}, {id:'npc-1',kind:'npc'}, {id:'npc-2',kind:'npc'},
  ]),[['F','npc-1'],['E','npc-2'],['G','pet'],['H','story-1']]);
  assert.deepEqual(choices([{id:'pet',kind:'animal'}]),[['F','pet']]);
  assert.deepEqual(choices([{id:'fish'}]),[['H','fish']]);
  assert.deepEqual(choices([]),[]);
});
