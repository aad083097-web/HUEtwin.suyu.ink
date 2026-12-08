import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

test('a newer online instance displaces the former one and owns the next save', async t => {
  const directory=mkdtempSync(join(tmpdir(),'echo-session-'));
  process.env.LIVE_STORE=join(directory,'live.json');
  process.env.LIVE_REQUIRE_LOGIN='1';
  const {attachLive,isLiveSessionReplaced}=await import('../echo-server/live.mjs');
  const {createWxUser}=await import('../echo-server/live-store.mjs');
  const {issueSession,handleWx}=await import('../echo-server/wx-login.mjs');
  const {createAccountSaves}=await import('../echo-server/account-save.mjs');
  const db=new DatabaseSync(':memory:');
  const accountSaves=createAccountSaves(db);
  const user=createWxUser('test-session');
  const server=createServer((req,res)=>handleWx(req,res,new URL(req.url,'http://localhost'),accountSaves,isLiveSessionReplaced));
  const live=attachLive(server);
  const sockets=[];
  t.after(()=>{
    for(const socket of sockets) socket.close();
    for(const client of live.clients.values()) client.socket.destroy();
    live.close();
    server.close();
    db.close();
    rmSync(directory,{recursive:true,force:true});
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const host='127.0.0.1:'+server.address().port;
  const token=issueSession(user.uid);
  const messages=(socket,kind)=>new Promise((resolve,reject)=>{
    const signal=AbortSignal.timeout(5000);
    signal.addEventListener('abort',()=>reject(Error('WebSocket message missing: '+kind)),{once:true});
    socket.addEventListener('message',event=>{
      const message=JSON.parse(event.data);
      if(message.t===kind) resolve(message);
    },{signal});
  });
  const wire=(id,retry=false)=>{
    const query=new URLSearchParams({id,session:token,...(retry?{retry:'1'}:{})});
    const socket=new WebSocket('ws://'+host+'/model-v2/echo-api/live?'+query);
    sockets.push(socket);
    return socket;
  };
  const old=wire('older');
  await messages(old,'w');
  const displaced=messages(old,'session-replaced');
  const closed=once(old,'close');
  const latest=wire('newer');
  assert.equal((await messages(latest,'w')).online,1);
  await displaced;
  assert.equal((await closed)[0].code,4001);

  const retry=wire('older',true);
  const retryClose=once(retry,'close');
  await messages(retry,'session-replaced');
  assert.equal((await retryClose)[0].code,4001);
  const pong=messages(latest,'pong');
  latest.send(JSON.stringify({t:'ping',at:42}));
  assert.equal((await pong).at,42);
  assert.equal(live.clients.size,1);

  async function save(id) {
    const response=await fetch('http://'+host+'/model-v2/echo-api/wx/progress',{
      method:'PUT',
      headers:{authorization:'Bearer '+token,'x-campus-play-instance':id,'content-type':'application/json'},
      body:JSON.stringify({revision:0,save:{story:null,play:{storyTrack:id},position:null}}),
    });
    return {status:response.status,...await response.json()};
  }
  assert.equal((await save('older')).replaced,true);
  assert.equal((await save('newer')).status,200);
  assert.equal(accountSaves.read(user.uid).save.play.storyTrack,'newer');

  const sameId=wire('newer');
  await messages(sameId,'w');
  const sameIdPong=messages(sameId,'pong');
  sameId.send(JSON.stringify({t:'ping',at:43}));
  assert.equal((await sameIdPong).at,43,'the old socket close must not drop a replacement with the same id');
});
