import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeHighRun} from '../js/perf-analysis.mjs';
const base={device:'mobile',mode:'high',size:'1920×900'};
const run=[{...base,kind:'summary',seq:50},...['grass','trees','buildings','mirror','waves','shadow','lamps','post','actors','floor'].map((part,seq)=>({
  ...base,seq,part,kind:'result',valid:part!=='mirror',on:{ms:24,fps:42},offResult:{ms:part==='trees'?18:24,fps:44}
}))];
test('Only accept ten different high preset pairs with matching summary',()=>{
  for(const r of [run.slice(1),run.slice(0,-1),[...run.slice(0,-1),run[1]],run.map((a,i)=>i===4?{...a,mode:'low'}:a)])
    assert.equal(analyzeHighRun(r).complete,false);
});
test('Exclude hidden reflections and optional effects, preserve missing GPU',()=>{
  const a=analyzeHighRun(run);
  assert.deepEqual(a.excluded,['mirror']);
  assert.deepEqual(a.optional,['floor','post']);
  assert.deepEqual(a.ranked.filter(r=>r.significant).map(r=>r.part),['trees']);
  assert.equal(a.ranked[0].gpu,null);
  assert.deepEqual(analyzeHighRun(run.map(r=>({...r,device:'desktop'}))).optional,['floor']);
});

import {comparisonText,interrupted} from '../js/perf-analysis.mjs';
test('内环不计分，断报标记中断，手机定点全测仅需九组',()=>{
  assert.equal(interrupted({kind:'record',at:0},30001),true);
  assert.equal(interrupted({kind:'summary',at:0},30001),false);
  assert.equal(analyzeHighRun(run,'ab13').complete,false);
  assert.equal(analyzeHighRun(run.filter(r=>r.part!=='post'),'ab14').complete,true);
  assert.equal(analyzeHighRun(run.slice(1),'ab14').complete,false);
});
test('受限帧时只报告可测的 GPU 差值',()=>{
  const a={fps:60,ms:16.7,gpu:9},b={fps:59.9,ms:16.8};
  assert.match(comparisonText(a,b),/无法分辨/);
  assert.equal(comparisonText(a,{...b,gpu:7}),'GPU 2.00 ms');
});
