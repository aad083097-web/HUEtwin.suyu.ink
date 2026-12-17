import test from 'node:test';
import assert from 'node:assert/strict';
import {createUpload} from '../js/perf-upload.js';
import {setImmediate as drain} from 'node:timers/promises';

test('断网重试后才确认全测完成，中止场次不生成汇总',async t=>{
  let retry,offline=true;
  const received=[],button={},status={};
  const listeners={addEventListener(){}};
  for(const [key,value] of Object.entries({window:listeners,document:listeners,location:{href:'https://localhost/model-v2/'}})){
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>delete globalThis[key]);
  }
  t.mock.method(globalThis,'setInterval',fn=>{retry=fn});
  t.mock.method(globalThis,'fetch',async(_,opts)=>{
    if(offline)throw Error('offline');
    received.push(JSON.parse(opts.body));
    return {ok:true,json:async()=>({ok:true})};
  });
  const sample={fps:50,low:35,ms:20,mirrorActive:true};
  const row={size:'800×600',t:1,move:0,game:0,draw:0,mirror:0,triangles:10,calls:1};
  const u=createUpload({mobile:true,status,button,quality:{mode:'high',resolution:1},
    renderer:{info:{memory:{textures:1}}},disabled:()=>[],summary:()=>({...sample})});
  u.start();u.frame(row,'compare','grass');u.end(null);
  assert.ok(u.start());
  for(const key of ['grass','trees','buildings','mirror','waves','shadow','lamps','post','actors','floor']){
    u.frame(row,'compare',key);u.result({key,on:sample,off:sample});
  }
  u.end([row]);await drain();
  assert.doesNotMatch(status.textContent,/已上传/);
  assert.equal(u.start(),false);
  offline=false;retry();await drain();
  const last=received.at(-1);
  assert.equal(last.kind,'summary');
  assert.notEqual(last.session,received[0].session);
  assert.equal(received.filter(x=>x.kind==='summary').length,1);
  assert.equal(received.filter(x=>x.session===last.session&&x.kind==='result').length,10);
  assert.equal(status.textContent,'已上传 10/10 · '+last.session.slice(-8));
});
