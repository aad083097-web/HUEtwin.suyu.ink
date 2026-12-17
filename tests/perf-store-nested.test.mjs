import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPerfStore} from '../echo-server/perf-store.mjs';

test('嵌套指标落库、允许负坐标、拒绝越界',()=>{
  const dir=mkdtempSync(join(tmpdir(),'campus-perf-nested-'));
  const store=createPerfStore(join(dir,'echo.sqlite'));
  try{
    const base={session:'b'.repeat(32),device:'desktop',mode:'high',size:'1600×900',kind:'live',off:['floor'],fps:45,low:20,ms:22.2,
      p50:20,p95:35,p99:50,maxFrame:80,over33:.12,over50:.03,
      stages:{main:{calls:1200,tris:2800000,ms:5.5,gpu:12.3},shadow:{calls:40,tris:200000,ms:.3},mirror:{calls:0,tris:0,ms:0},post:{calls:4,tris:4,ms:.1,gpu:5.2}},
      gameParts:{actors:1.2,activities:.1,live:.2,animals:.05,services:.3,other:.4},
      mem:{heapUsed:450.5,heapTotal:520,textures:50,geometries:2100,programs:66,materials:600,objects:6800,visible:3700},
      env:{w:1595,h:870,area:1387650,share:1,dpr:1,winW:1595,winH:870,hidden:0,locked:0},
      where:{x:-3.3,z:333.4,endX:-1,endZ:350.2}};
    store.write({...base,seq:1});
    store.write({...base,seq:2,where:{x:-3.3,z:333.4,endX:-1,endZ:350.2,m:120,endM:180}});
    const {samples}=store.read(base.session);
    const second=samples.find(s=>s.seq===2),first=samples.find(s=>s.seq===1);
    assert.equal(first.stages.main.gpu,12.3);
    assert.equal(first.where.x,-3.3);
    assert.equal(second.where.m,120);
    assert.equal(second.p95,35);
    assert.throws(()=>store.write({...base,seq:3,stages:{main:{calls:-1}}}),{status:400});
    assert.throws(()=>store.write({...base,seq:4,where:{x:'bad'}}),{status:400});
    assert.throws(()=>store.write({...base,seq:5,over33:2}),{status:400});
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
