import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { createCampusContent } from '../echo-server/campus-content.mjs';
import { cleanCatSave } from '../js/echo/campus-cats.mjs';

function request(handler,path,method,data,token='admin',type='application/json') {
  const body=data===undefined?[]:[Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data))];
  const req=Object.assign(Readable.from(body),{method,headers:{'content-type':type,'x-admin-token':token}});
  let status;
  return new Promise((resolve,reject)=>{
    const res={
      writeHead(code) {status=code;},
      end(text) {resolve({status,data:type==='application/json'&&text?JSON.parse(text):text});},
    };
    handler(req,res,path,new URL('http://localhost'+path)).catch(reject);
  });
}

test('campus drafts are protected and versioned, with known story paths and pet ids',async()=>{
  const db=new DatabaseSync(':memory:');
  try {
    const handle=createCampusContent(db,req=>{
      if(req.headers['x-admin-token']!=='admin') throw Object.assign(Error('unauthorized'),{status:401});
    });
    const admin='/echo-api/content/admin';
    await assert.rejects(request(handle,admin,'GET',undefined,'guest'),{status:401});
    const {data:initial}=await request(handle,admin,'GET');
    const id='placement-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const base={revision:initial.revision,placements:[{id,kind:'cat',name:'样本猫',x:22,z:549,bearing:180,variant:3}],
      animals:[{id,name:'样本猫',intro:'简介',image:''}], story:[{id:'developing.opening.title',text:'测试标题'}], types:[]};
    await assert.rejects(request(handle,admin,'PUT',{...base,story:[{id:'developing.opening.steps.0.next',text:'伪造目标'}]}),{status:400});
    await assert.rejects(request(handle,admin,'PUT',{...base,placements:[{...base.placements[0],bearing:360}]}),{status:400});
    assert.equal((await request(handle,admin,'PUT',base)).data.revision,1);
    await assert.rejects(request(handle,admin,'PUT',base),{status:409});
    const {data}=await request(handle,'/echo-api/content','GET',undefined,'guest');
    assert.deepEqual(data.placements,base.placements);
    assert.equal(data.animals[0].intro,'简介');
    assert.equal(data.story[0].text,'测试标题');
  } finally {db.close();}
});

test('a new cat placement can keep its own adoption record',()=>{
  const id='placement-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const {records,following}=cleanCatSave({records:{[id]:{points:210,adopted:true}},following:id},[{id}]);
  assert.equal(records[id].adopted,true);
  assert.equal(following,id);
});
