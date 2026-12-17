import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPerfStore} from '../echo-server/perf-store.mjs';

test('性能汇总按场次持久化，重复序号幂等，未允许的字段不落库',()=>{
  const dir=mkdtempSync(join(tmpdir(),'campus-perf-'));
  const path=join(dir,'echo.sqlite');
  let store=createPerfStore(path);
  try{
    const row={session:'a'.repeat(32),device:'desktop',seq:1,mode:'balanced',size:'1280×720',kind:'live',off:['floor'],fps:60,ms:16.67,low:52,gpu:null,unwanted:'unused'};
    store.write(row);store.write(row);
    assert.throws(()=>store.write({...row,fps:-10}),{status:400});
    assert.throws(()=>store.write({...row,off:['unknown']}),{status:400});
    store.write({...row,kind:'result',part:'grass',on:row,offResult:row,valid:true,seq:2});
    store.close();store=createPerfStore(path);
    assert.equal(store.read(null).sessions[0].samples,2);
    const {samples}=store.read(row.session);
    assert.equal(samples[0].on.fps,60);
    assert.equal(samples[1].unwanted,undefined);
    assert.equal(samples[0].offResult.unwanted,undefined);
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
