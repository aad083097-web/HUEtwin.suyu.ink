import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('组队：好友一键拉队、最多 4 人、队友位置 2 秒推一次、退队/掉线自动清人', async t => {
  const directory=mkdtempSync(join(tmpdir(),'echo-team-'));
  process.env.LIVE_STORE=join(directory,'live.json');
  process.env.LIVE_REQUIRE_LOGIN='1';
  const {attachLive}=await import('../echo-server/live.mjs');
  const {createWxUser}=await import('../echo-server/live-store.mjs');
  const {issueSession}=await import('../echo-server/wx-login.mjs');

  const server=createServer((req,res)=>{res.writeHead(404);res.end();});
  const live=attachLive(server);
  const sockets=[];
  t.after(()=>{
    for(const socket of sockets) socket.close();
    for(const client of live.clients.values()) client.socket.destroy();
    live.close();
    server.close();
    rmSync(directory,{recursive:true,force:true});
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const host='127.0.0.1:'+server.address().port;

  const users={};
  for(const name of ['A','B','C','D','E']) users[name]=createWxUser(name);
  const connect=async (name,user=users[name])=>{
    const token=issueSession(user.uid);
    const query=new URLSearchParams({id:name,session:token,name});
    const socket=new WebSocket('ws://'+host+'/model-v2/echo-api/live?'+query);
    sockets.push(socket);
    await once(socket,'open');
    return socket;
  };
  const wait=(socket,kind,match=()=>true)=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('等待超时：'+kind)),6000);
    const handler=event=>{
      const message=JSON.parse(event.data);
      if(message.t!==kind||!match(message)) return;
      clearTimeout(timer);
      socket.removeEventListener('message',handler);
      resolve(message);
    };
    socket.addEventListener('message',handler);
  });

  const socks={};
  for(const name of ['A','B','C','D','E']) socks[name]=await connect(name);

  // 先互加好友（组队只允许拉好友）
  for(const name of ['B','C','D','E']) {
    const accepted=wait(socks[name],'friends',msg=>msg.in.some(item=>item.uid===users.A.uid));
    socks.A.send(JSON.stringify({t:'friend',op:'ask',no:users[name].no}));
    await accepted;
    socks[name].send(JSON.stringify({t:'friend',op:'answer',uid:users.A.uid,accept:true}));
  }
  // 拿一个陌生人（未加好友）
  const stranger=createWxUser('stranger');
  const strangerSocket=await connect('stranger',stranger);
  sockets.push(strangerSocket);
  await wait(strangerSocket,'w');

  // 拉 B 进队：双方都应该立刻收到同一个 2 人队伍
  const teamA=wait(socks.A,'team',msg=>msg.id);
  const teamB=wait(socks.B,'team',msg=>msg.id);
  socks.A.send(JSON.stringify({t:'team',op:'invite',uid:users.B.uid}));
  const [a1,b1]=await Promise.all([teamA,teamB]);
  assert.equal(a1.id,b1.id,'队伍 id 要一致');
  assert.deepEqual(a1.members.map(item=>item.uid).sort(),[users.A.uid,users.B.uid].sort());
  assert.equal(a1.owner,users.A.uid);

  // 队友位置：2 秒一次全图推送，且标记为队友
  const pos=await wait(socks.B,'tp',msg=>msg.l.some(row=>row[0]===users.A.uid));
  const row=pos.l.find(item=>item[0]===users.A.uid);
  assert.equal(row[3],1,'队友标记必须是 1');
  assert.ok(Number.isFinite(row[1])&&Number.isFinite(row[2]));

  // 队伍频道：只有队友能收到
  const chatB=wait(socks.B,'chat',msg=>msg.ch==='team'&&msg.text==='集合去图书馆');
  socks.A.send(JSON.stringify({t:'chat',ch:'team',text:'集合去图书馆'}));
  assert.equal((await chatB).from.uid,users.A.uid);

  // 满 4 人后再拉就拒绝
  for(const name of ['C','D']) {
    const done=wait(socks.A,'team',msg=>msg.members.length===(name==='C'?3:4));
    socks.A.send(JSON.stringify({t:'team',op:'invite',uid:users[name].uid}));
    await done;
  }
  const full=wait(socks.A,'social',msg=>!msg.ok);
  socks.A.send(JSON.stringify({t:'team',op:'invite',uid:users.E.uid}));
  assert.match((await full).msg,/最多 4 人/);

  // 陌生人不能拉
  const strangerRel=wait(socks.A,'social',msg=>!msg.ok&&/好友/.test(msg.msg||''));
  socks.A.send(JSON.stringify({t:'team',op:'invite',uid:stranger.uid}));
  assert.match((await strangerRel).msg,/好友/);

  // 退队：剩下的人收到更新后的队伍
  const shrunk=wait(socks.A,'team',msg=>msg.members.length===3);
  socks.B.send(JSON.stringify({t:'team',op:'leave'}));
  assert.ok((await shrunk).members.every(item=>item.uid!==users.B.uid));

  // 掉线也自动清人
  const afterDrop=wait(socks.A,'team',msg=>msg.members.length===2);
  socks.C.close();
  assert.ok((await afterDrop).members.every(item=>item.uid!==users.C.uid));
});
