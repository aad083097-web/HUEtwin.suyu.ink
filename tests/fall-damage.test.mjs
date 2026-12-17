import assert from 'node:assert/strict';
import test from 'node:test';
import { civicFloorLights, setCivicNight } from '../js/facadeFloors.js';

test('the southern buildings light half their floors, stable throughout each night',()=>{
  const snapshot=()=>Object.values(civicFloorLights).map(({value})=>[...value].map(Boolean));
  const layouts=new Set();
  for(let day=8;day<24;day++){
    setCivicNight(day,22);
    const evening=snapshot();
    assert.equal(evening.flat().filter(Boolean).length,5);
    assert.ok(evening.every(building=>[2,3].includes(building.filter(Boolean).length)));
    setCivicNight(day+1,2);
    assert.deepEqual(snapshot(),evening);
    layouts.add(JSON.stringify(evening));
  }
  assert.ok(layouts.size>1);
});
