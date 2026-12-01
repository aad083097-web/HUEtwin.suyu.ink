import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { campusPath, decodeGrid } from '../js/echo/route-worker.js';
import { STOPS, STOP_ORDER, HUBS, createTransit } from '../js/echo/service-routes.mjs';
import { PLACE } from '../js/echo/world.mjs';

const grid = decodeGrid(JSON.parse(readFileSync(new URL('../assets/echo-navigation.json',import.meta.url))));
const route = () => STOP_ORDER.map((id,index) => campusPath(grid,STOPS[id],STOPS[STOP_ORDER[(index+1)%STOP_ORDER.length]],true));

test('the shuttle runs each leg and reconnects to its first stop', () => {
  const legs=route();
  assert.ok(legs.every(leg=>leg.distance>200&&leg.distance<700));
  const shuttle=createTransit(legs.map(leg=>leg.points));
  for (const expected of ['library','lake','library','gate']) {
    assert.equal(shuttle.stopped,true);
    shuttle.advance(10);
    assert.equal(shuttle.stopped,false);
    let steps=0;
    while (!shuttle.stopped && steps++<1200) shuttle.advance(.1);
    assert.equal(shuttle.stopped,true);
    assert.equal(shuttle.stop.id,expected);
    assert.equal(shuttle.position.x,shuttle.stop.x);
    assert.equal(shuttle.position.z,shuttle.stop.z);
  }
});

test('the shuttle waits for a blocked lane, then resumes from the same point', () => {
  const shuttle=createTransit(route().map(leg=>leg.points));
  shuttle.advance(11);
  const before={...shuttle.position};
  shuttle.advance(1,true);
  assert.deepEqual(shuttle.position,before);
  shuttle.advance(1);
  assert.notDeepEqual(shuttle.position,before);
});

test('campus service sites can be reached on the campus navigation grid', () => {
  for (const hub of Object.values(HUBS)) {
    const path = campusPath(grid,PLACE[hub.place],hub);
    assert.ok(path?.points.length>1,hub.label);
    const [x,z]=path.points.at(-2);
    assert.ok(Math.hypot(x-hub.x,z-hub.z)<9,hub.label);
  }
});
