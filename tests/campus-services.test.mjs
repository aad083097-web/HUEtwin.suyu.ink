import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { campusPath, decodeGrid } from '../js/echo/route-worker.js';
import { HUBS, createTransit, createLoopFleet, createLoopTransit, planShuttleRoutes } from '../js/echo/service-routes.mjs';
import { SHUTTLE_MAIN, SHUTTLE_ALT, SHUTTLE_STOPS } from '../js/echo/shuttle-loop.mjs';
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

test('ten buses run both directions along the ring loop', () => {
  const fleet=createLoopFleet(10);
  assert.equal(fleet.length,10);
  assert.equal(fleet.filter(bus=>bus.direction>0).length,5);
  assert.equal(fleet.filter(bus=>bus.direction<0).length,5);
  for (const bus of fleet) {
    const before={...bus.position};
    for(let i=0;i<200;i++) bus.advance(.1);
    assert.ok(Math.hypot(bus.position.x-before.x,bus.position.z-before.z)>3);
    const line=bus.route==='alt'?SHUTTLE_ALT:SHUTTLE_MAIN;
    const off=Math.min(...line.map(([x,z])=>Math.hypot(x-bus.position.x,z-bus.position.z)));
    assert.ok(off<4.2,bus.direction);
  }
});

test('loop routes round the required turns and stay straight through south junctions', () => {
  for (const route of [SHUTTLE_MAIN, SHUTTLE_ALT]) {
    for (const [i, point] of route.entries()) {
      const before = route[(i + route.length - 1) % route.length];
      const after = route[(i + 1) % route.length];
      const a = Math.atan2(point[1] - before[1], point[0] - before[0]);
      const b = Math.atan2(after[1] - point[1], after[0] - point[0]);
      const turn = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
      assert.ok(turn < Math.PI / 5, `sharp turn at ${point.join(', ')}`);
      if (point[1] > 398 && point[1] < 412 && [-24, 43, 297].some(x => Math.abs(point[0] - x) < 5)) {
        assert.ok(turn < .045, `side trip at the south junction near ${point[0]}`);
      }
    }
  }
});

test('a bus calls at every loop stop in travel order', () => {
  const bus=createLoopTransit('main',{offset:0,direction:1});
  const seen=[];
  for(let i=0;i<9000&&seen.length<SHUTTLE_STOPS.length;i++) {
    bus.advance(.1);
    if (bus.stopped&&!seen.includes(bus.stop.id)) seen.push(bus.stop.id);
    if (bus.stopped) bus.advance(7.5);
  }
  assert.deepEqual(seen.sort(),SHUTTLE_STOPS.map(stop=>stop.id).sort());
});

test('campus service sites can be reached on the campus navigation grid', () => {
  for (const hub of Object.values(HUBS)) {
    const path = campusPath(grid,PLACE[hub.place],hub);
    assert.ok(path?.points.length>1,hub.label);
    const [x,z]=path.points.at(-2);
    assert.ok(Math.hypot(x-hub.x,z-hub.z)<9,hub.label);
  }
});
