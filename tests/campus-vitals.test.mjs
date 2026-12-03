import assert from 'node:assert/strict';
import test from 'node:test';
import { createCampusVitals } from '../js/echo/campus-vitals.js';

test('hunger lasts longer and starvation costs one health per five seconds',()=>{
  const vitals=createCampusVitals({vitals:{health:80,hunger:100}},()=>{});
  vitals.tick(60,true,false);
  assert.ok(vitals.data.hunger>97);
  vitals.data.hunger=.034;
  vitals.tick(5.99,true,false);
  assert.equal(vitals.data.hunger,0);
  assert.equal(vitals.data.health,80);
  vitals.tick(.01,true,false);
  assert.equal(vitals.data.health,79);
  vitals.tick(11,true,false);
  assert.equal(vitals.data.health,77);
  vitals.tick(3.99,true,false);
  assert.equal(vitals.data.health,77);
  vitals.tick(.01,true,false);
  assert.equal(vitals.data.health,76);
});

test('eating stops starvation and a low-health player can recover while full',()=>{
  const vitals=createCampusVitals({vitals:{health:14,hunger:0}},()=>{});
  vitals.tick(4.9,false,false);
  assert.ok(vitals.eat());
  assert.equal(vitals.data.health,22);
  vitals.data.hunger=0;
  vitals.tick(.1,false,false);
  assert.equal(vitals.data.health,22);
  vitals.data.hunger=100;
  assert.ok(vitals.eat());
  assert.equal(vitals.data.health,30);
});

test('seasonal allowance updates the wallet once per shared season and survives reload',()=>{
  let writes=0;
  const life={vitals:{coins:25}};
  const vitals=createCampusVitals(life,()=>writes++);
  assert.ok(vitals.grantAllowance(10));
  assert.equal(vitals.data.coins,1025);
  assert.deepEqual(vitals.data.history[0],{label:'生活费到账',amount:1000});
  assert.equal(writes,1);
  const reopened=createCampusVitals(JSON.parse(JSON.stringify(life)),()=>writes++);
  assert.equal(reopened.grantAllowance(9),false);
  assert.equal(reopened.grantAllowance(10),false);
  assert.ok(reopened.grantAllowance(11));
  assert.equal(reopened.data.coins,2025);
  assert.equal(writes,2);
});
