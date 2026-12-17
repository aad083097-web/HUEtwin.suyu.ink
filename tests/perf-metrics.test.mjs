import test from 'node:test';
import assert from 'node:assert/strict';
import {frameSummary,bottleneck} from '../js/perf-metrics.mjs';

const row=(dt,extra={})=>({dt,cpu:4,gpu:12,stages:{main:{calls:100,tris:1000,ms:3,gpu:10},shadow:{calls:0,tris:0,ms:0,gpu:null}},
  gameParts:{actors:1,activities:0,live:0,animals:0,services:0,other:0},...extra});

test('帧时间分布给出 p50/p95/p99 与超阈值占比',()=>{
  const rows=Array.from({length:100},(_,i)=>row(i<95?16:34));
  const s=frameSummary(rows);
  assert.equal(s.p50,16);
  assert.equal(s.p95,34);
  assert.equal(s.p99,34);
  assert.equal(s.maxFrame,34);
  assert.equal(s.over33,0.05);
  assert.equal(s.over50,0);
  assert.equal(s.stages.main.calls,100);
  assert.equal(s.stages.shadow.gpu,null);
});

test('瓶颈判定区分 CPU、GPU、等待与限帧',()=>{
  assert.equal(bottleneck({ms:33,cpu:26,gpu:4,fps:30}).label,'CPU 瓶颈');
  assert.equal(bottleneck({ms:33,cpu:8,gpu:29,fps:30}).label,'GPU 瓶颈');
  assert.equal(bottleneck({ms:33,cpu:7,gpu:14,fps:30}).key,'idle');
  assert.equal(bottleneck({ms:16.7,cpu:6,gpu:10,fps:60}).key,'capped');
  assert.ok(bottleneck({ms:33,cpu:26,gpu:4,fps:30}).used>150);
});
