import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// 位置包里新增的两件事：
//   v = 'ebike'（电单车和自行车是两种车，对方不能一律挂自行车）
//   f = 钓鱼阶段码（0 没钓 / 1 ready / 2 cast / 3 wait / 4 reel / 5 catch / 6 retrieve）
// 这两个都得原样穿过服务端，否则对方永远只看到「在骑自行车」「在等鱼」。
test('联机动作包：电单车码与钓鱼阶段码原样透传，非法值被夹住', async t => {
  const directory=mkdtempSync(join(tmpdir(),'echo-actions-'));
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

  // 握手首包（t:'w'）在 open 之后立刻就到，监听器必须提前挂上，否则会漏
  const inboxes=new WeakMap();
  const connect=async name=>{
    const user=createWxUser(name);
    const token=issueSession(user.uid);
    const query=new URLSearchParams({id:name,session:token,name});
    const socket=new WebSocket('ws://'+host+'/model-v2/echo-api/live?'+query);
    sockets.push(socket);
    const inbox=[];
    const waiting=[];
    inboxes.set(socket,{inbox,waiting});
    socket.addEventListener('message',event=>{
      const message=JSON.parse(event.data);
      inbox.push(message);
      for(let i=waiting.length-1;i>=0;i--) {
        const entry=waiting[i];
        if(entry.kind!==message.t||!entry.match(message)) continue;
        waiting.splice(i,1);
        clearTimeout(entry.timer);
        entry.resolve(message);
      }
    });
    await once(socket,'open');
    return socket;
  };
  const wait=(socket,kind,match=()=>true)=>{
    const {inbox,waiting}=inboxes.get(socket);
    const hit=inbox.find(message=>message.t===kind&&match(message));
    if(hit) return Promise.resolve(hit);
    return new Promise((resolve,reject)=>{
      const entry={kind,match,resolve,reject,timer:null};
      entry.timer=setTimeout(()=>reject(Error('等待超时：'+kind)),6000);
      waiting.push(entry);
    });
  };

  const a=await connect('A'), b=await connect('B');
  await wait(a,'w');
  await wait(b,'w');
  // 两个人先站到同一块地方：默认出生点之间隔了 553 米，超出 140 米同步半径就看不见彼此
  b.send(JSON.stringify({t:'m',x:7,z:-62,b:0,s:0}));
  a.send(JSON.stringify({t:'m',x:7,z:-62,b:0,s:0}));
  await wait(b,'p',msg=>msg.l.some(row=>row[0]==='A'));

  // 骑行：电单车码要传过去
  const ebike=wait(b,'p',msg=>msg.l.some(row=>row[0]==='A'&&row[6]==='ebike'));
  a.send(JSON.stringify({t:'m',x:7,z:-62,b:0,s:3,v:'ebike'}));
  assert.equal((await ebike).l.find(row=>row[0]==='A')[6],'ebike');

  // 非法载具码被清空，不会让对方去猜一个不存在的车
  const bogus=wait(b,'p',msg=>msg.l.some(row=>row[0]==='A'&&row[6]===''));
  a.send(JSON.stringify({t:'m',x:7,z:-62,b:0,s:3,v:'plane'}));
  assert.equal((await bogus).l.find(row=>row[0]==='A')[6],'');

  // 钓鱼阶段：reel 是 4，要能穿过；99 被夹到 6
  const reel=wait(b,'p',msg=>msg.l.some(row=>row[0]==='A'&&row[11]===4));
  a.send(JSON.stringify({t:'m',x:7,z:-62,b:0,s:0,v:'fish',f:4}));
  assert.equal((await reel).l.find(row=>row[0]==='A')[11],4);

  const clamped=wait(b,'p',msg=>msg.l.some(row=>row[0]==='A'&&row[11]===6));
  a.send(JSON.stringify({t:'m',x:7,z:-62,b:0,s:0,v:'fish',f:99}));
  assert.equal((await clamped).l.find(row=>row[0]==='A')[11],6);
});

// 前端把阶段码翻译回阶段名，翻译表必须和服务端注释里的 1~6 对齐
test('前端钓鱼阶段码表与服务端一致', async () => {
  const {readFileSync}=await import('node:fs');
  const root=join(import.meta.dirname,'..');
  const live=readFileSync(join(root,'js/echo/live.js'),'utf8');
  const table=live.match(/const FISH_PHASES = \[(.*?)\]/);
  assert.ok(table,'live.js 里没有 FISH_PHASES 表');
  assert.deepEqual(table[1].split(',').map(text=>text.trim().replace(/'/g,'')),
    ['', 'ready', 'cast', 'wait', 'reel', 'catch', 'retrieve']);
  const server=readFileSync(join(root,'echo-server/live.mjs'),'utf8');
  assert.match(server,/Math\.min\(6, Math\.round\(Number\(msg\.f\)/,'服务端 f 的上限必须和阶段表一致');
  assert.match(server,/new Set\(\['bike', 'ebike'/,'服务端载具白名单要认识电单车');
});
