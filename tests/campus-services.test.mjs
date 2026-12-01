import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { campusPath, decodeGrid } from '../js/echo/route-worker.js';
import { HUBS, createTransit, createTransitFleet, planShuttleRoutes } from '../js/echo/service-routes.mjs';
import { PLACE } from '../js/echo/world.mjs';

const grid = decodeGrid(JSON.parse(readFileSync(new URL('../assets/echo-navigation.json',import.meta.url))));
const route = () => planShuttleRoutes(grid);

test('the shuttle runs each leg and reconnects to its first stop', () => {
  const legs=route();
  assert.ok(legs.every(leg=>leg?.distance>110&&leg.distance<800));
  assert.ok(legs[1].points.some(([x,z])=>x>80&&z<0));
  assert.ok(legs[4].points.some(([x,z])=>x<-350&&z>=595));
  const shuttle=createTransit(legs.map(leg=>leg.points));
  for (const expected of ['library','lake','j01','stadium','gate']) {
    assert.equal(shuttle.stopped,true);
    shuttle.advance(7);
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

test('three buses start on separate legs and share the same circuit', () => {
  const fleet=createTransitFleet(route().map(leg=>leg.points),grid);
  assert.equal(fleet.length,3);
  assert.deepEqual(fleet.map(bus=>bus.stop.id),['gate','lake','stadium']);
  for (const bus of fleet) {
    const before={...bus.position};
    for(let i=0;i<120;i++) bus.advance(.1);
    assert.equal(bus.stopped,false);
    assert.ok(Math.hypot(bus.position.x-before.x,bus.position.z-before.z)>5);
  }
});

test('campus service sites can be reached on the campus navigation grid', () => {
  for (const hub of Object.values(HUBS)) {
    const path = campusPath(grid,PLACE[hub.place],hub);
    assert.ok(path?.points.length>1,hub.label);
    const [x,z]=path.points.at(-2);
    assert.ok(Math.hypot(x-hub.x,z-hub.z)<9,hub.label);
  }
});
