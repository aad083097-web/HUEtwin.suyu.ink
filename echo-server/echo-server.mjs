import {createPerfStore} from './perf-store.mjs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { dirname, extname, resolve, sep } from 'node:path';
import { PLACE, PLACES, KINDS, NPC } from './world.mjs';
import { attachLive, isLiveSessionReplaced } from './live.mjs';
import { handleWx } from './wx-login.mjs';
import { createAccountSaves } from './account-save.mjs';
import { createStoryPoints } from './story-points.mjs';
import { createCampusContent } from './campus-content.mjs';

const dbPath = process.env.ECHO_DB || './state/echo.sqlite';
mkdirSync(dirname(dbPath), {recursive:true, mode:0o700});
const db = new DatabaseSync(dbPath);
const performanceLog=createPerfStore(dbPath);
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS visitors (id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES visitors(id), type TEXT NOT NULL, data TEXT NOT NULL, date INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS items_owner ON items(owner,type,date);
CREATE INDEX IF NOT EXISTS items_type ON items(type,date);
CREATE TABLE IF NOT EXISTS replies (id TEXT PRIMARY KEY, item TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE, owner TEXT NOT NULL REFERENCES visitors(id), text TEXT NOT NULL, date INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS replies_item ON replies(item,date);
CREATE TABLE IF NOT EXISTS transfers (code TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES visitors(id), date INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, date INTEGER NOT NULL, meta TEXT);
CREATE INDEX IF NOT EXISTS events_kind ON events(kind,date);
`);
const accountSaves=createAccountSaves(db);
const storyMedia=process.env.ECHO_MEDIA || resolve(dirname(dbPath),'media','story');
const storyPoints=createStoryPoints({
  db, session, infer: (messages,tokens,schema)=>infer(messages,tokens,schema),
  aiReady: ()=>Boolean(aiBase), mediaDir: storyMedia,
  adminToken: process.env.ECHO_STORY_TOKEN || '',
  log: console,
});
const campusContent=createCampusContent(db,storyPoints.requireAdmin);
const port = Number(process.env.ECHO_PORT || 9420);
const providerFile=process.env.ECHO_AI_CONFIG;
let providerData={};
if(providerFile) {
  try {providerData=JSON.parse(readFileSync(providerFile,'utf8'));}
  catch {throw Error('Could not read cloud provider configuration');}
  finally {unlinkSync(providerFile);}
}
const aiBase = (providerData.base||process.env.ECHO_AI_URL)?.replace(/\/$/,'');
const aiModel = providerData.model || process.env.ECHO_AI_MODEL || 'campus-qwen';
const aiProvider = providerData.provider || process.env.ECHO_AI_PROVIDER || 'local';
const aiKey = providerData.key || process.env.ECHO_AI_KEY;
if(providerFile&&(!aiBase||!aiKey||aiProvider!=='aliyun')) throw Error('Cloud provider configuration is incomplete');

const prefix = process.env.ECHO_PREFIX || '/model-v2/';
const site = process.env.ECHO_WEB && resolve(process.env.ECHO_WEB);
const types = {'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.wasm':'application/wasm','.woff2':'font/woff2','.glb':'model/gltf-binary','.fbx':'application/octet-stream','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg'};
const live = new Map();
let busy = 0;
const waiters = [];
// 上游只允许少量并发，但不要一满就拒绝：先让人排队，排超过 waitMs 再说「忙」
function acquireAi(limit=3, waitMs=6000) {
  if (busy < limit) { busy++; return Promise.resolve(); }
  return new Promise((resolve, reject) => {
    const entry = { resolve: null };
    const timer = setTimeout(() => {
      const at = waiters.indexOf(entry);
      if (at >= 0) waiters.splice(at, 1);
      reject(fail(503, '搭档正忙着，等一会儿再问它'));
    }, waitMs);
    entry.resolve = () => { clearTimeout(timer); busy++; resolve(); };
    waiters.push(entry);
  });
}
function releaseAi() {
  busy = Math.max(0, busy - 1);
  waiters.shift()?.resolve();
}

const id = () => randomBytes(10).toString('hex');
// 存档码：去掉 0/O/1/I 这些看着一样的字符，六位够用又不难念
const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const newCode = () => Array.from({ length: 6 }, () => CODE_CHARS[randomBytes(1)[0] % CODE_CHARS.length]).join('');
const digest = value => createHash('sha256').update(value).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), {status});
const jsonError=(res,status,message)=>{
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
  res.end(JSON.stringify({error:message}));
};
const goodPlace = value => typeof value==='string' && Object.hasOwn(PLACE,value);
function text(value,max,min=1) {
  if (typeof value!=='string') throw fail(400,'内容格式有误');
  const clean=value.trim();
  if(clean.length<min || clean.length>max) throw fail(400,`请输入 ${min} 到 ${max} 个字`);
  return clean;
}
function clientIp(req) {
  // 经过 CDN / nginx 时 x-forwarded-for 的第一跳才是真实客户端；只有都没有才退回 socket
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  return (typeof req.headers['x-real-ip'] === 'string' && req.headers['x-real-ip']) || req.socket.remoteAddress || 'unknown';
}
function issueCookie(res, req, key) {
  const secure = req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('set-cookie', `echo_session=${key}; Path=${prefix}; Max-Age=31536000; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`);
}
function session(req,res) {
  const token = /(?:^|;\s*)echo_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
  const existing = token && db.prepare('SELECT id,name FROM visitors WHERE digest=?').get(digest(token));
  if(existing) return existing;
  const key = randomBytes(32).toString('hex');
  const visitor = {id:id(), name:'同学 '+id().slice(0,4).toUpperCase()};
  db.prepare('INSERT INTO visitors VALUES (?,?,?)').run(visitor.id,digest(key),visitor.name);
  issueCookie(res, req, key);
  return visitor;
}
async function body(req) {
  if(!req.headers['content-type']?.startsWith('application/json')) throw fail(415,'需要 JSON 请求');
  const origin=req.headers.origin;
  const configured=process.env.ECHO_ORIGIN;
  if(origin && origin!==(configured||`http://${req.headers.host}`)) throw fail(403,'请从校园页面操作');
  const parts=[];
  let size=0;
  for await(const part of req) {
    size+=part.length;
    if(size>12000) throw fail(413,'内容太长了');
    parts.push(part);
  }
  try {
    const value=JSON.parse(Buffer.concat(parts));
    if(!value || Array.isArray(value) || typeof value!=='object') throw Error();
    return value;
  } catch { throw fail(400,'内容格式有误'); }
}
const rows = sql => db.prepare(sql);
function item(row) {
  let data;
  try { data = JSON.parse(row.data); } catch { console.warn('跳过一条格式损坏的记录', row.id); return null; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  return {...data, id:row.id, type:row.type, owner:row.owner, date:row.date, author:row.name};
}
function visible(row) {
  const record=item(row);
  if(!record) return null;
  // 没到时间的未来信：正文和标题都不返回，标题本身往往就是剧透
  if(record.type==='journal'&&record.unlock>Date.now()) {
    delete record.text;
    record.title='一封还没到时间的信';
    record.sealed=true;
  }
  return record;
}
function store(owner,type,data) {
  const row={id:id(),owner,type,data:JSON.stringify(data),date:Date.now()};
  rows('INSERT INTO items VALUES (?,?,?,?,?)').run(row.id,owner,type,row.data,row.date);
  return visible(row);
}
function countLimit(owner,type,limit) {
  if(rows('SELECT count(*) as n FROM items WHERE owner=? AND type=?').get(owner,type).n>=limit) throw fail(409,'已达到保存上限，删除一条旧内容后再试');
}
function rate(key,limit,ttlMs) {
  const now=Date.now();
  if(live.size>5000) for(const [k,v] of live) if(v.until<=now) live.delete(k);
  if(live.size>10000 && !live.has(key)) throw fail(429,'现在访问较多，稍后再试');
  const v=live.get(key);
  if(!v||v.until<=now) live.set(key,{until:now+ttlMs,n:1});
  else if(++v.n>limit) throw fail(429,'操作太快了，稍等再试');
}
function board(input) {
  if(!goodPlace(input.place)||typeof input.kind!=='string'||!Object.hasOwn(KINDS,input.kind)) throw fail(400,'请选择卡片类型和地点');
  const [x,z]=PLACE[input.place].spot;
  if(!Number.isFinite(input.x)||!Number.isFinite(input.z)||Math.hypot(input.x-x,input.z-z)>5.1) throw fail(400,'请选择地点边上的摆放区域');
  const angle=Number(input.angle);
  if(!Number.isFinite(angle)) throw fail(400,'朝向不正确');
  return {place:input.place,kind:input.kind,x:input.x,z:input.z,angle:((angle%360)+360)%360,title:text(input.title,34),text:text(input.text,360,0)};
}
function route(input) {
  if(!Array.isArray(input.stops)||input.stops.length!==3||new Set(input.stops).size!==3||!input.stops.every(goodPlace)) throw fail(400,'请选择三个不同的地点');
  if(!Array.isArray(input.clues)||input.clues.length!==3) throw fail(400,'请填写三条线索');
  return {title:text(input.title,34),stops:input.stops,clues:input.clues.map(s=>text(s,100)),ending:text(input.ending||'',200,0)};
}

async function infer(messages, maxTokens=190, schema) {
  if(!aiBase) throw fail(503,'AI 暂未连接，可以继续自由探索或手动记录');
  await acquireAi();
  try {
    const payload={model:aiModel,messages,temperature:.40,max_tokens:maxTokens};
    if(aiProvider==='aliyun' && /^qwen/.test(aiModel)) payload.enable_thinking=false;
    if(schema && aiProvider==='aliyun') {
      payload.messages=[
        {role:'system',content:messages[0].content+' 返回单个 JSON 对象，并符合这个结构：'+JSON.stringify(schema)},
        ...messages.slice(1),
      ];
      payload.response_format={type:'json_object'};
    } else if(schema) payload.response_format={type:'json_schema',json_schema:{name:'campus_echo',strict:true,schema}};
    const raw=JSON.stringify(payload);
    const headers={'content-type':'application/json'};
    if(aiKey) headers.authorization='Bearer '+aiKey;
    const response=await fetch(aiBase+'/chat/completions',{
      method:'POST',headers,body:raw,signal:AbortSignal.timeout(55000),redirect:'error',
    });
    if(!response.ok) throw Error('upstream '+response.status);
    const output=(await response.json()).choices?.[0]?.message?.content?.trim().replace(/^<think>[\s\S]*?<\/think>\s*/,'');
    if(!output) throw Error('empty output');
    return output;
  } catch {
    throw fail(503,'搭档暂时没有回应，请稍后再试');
  } finally { releaseAi(); }
}
const routeSchema={type:'object',additionalProperties:false,required:['title','stops','ending'],properties:{
  title:{type:'string',maxLength:34},stops:{type:'array',minItems:3,maxItems:3,items:{enum:PLACES.map(p=>p.id)}},
  ending:{type:'string',maxLength:200}
}};
const aliases={gate:/南门|校门/,library:/图书馆/,lake:/精工湖|校园湖|湖边|湖畔/,j01:/J01|第一公共教学楼|第一基础教学楼/i,stadium:/体育中心|体育场/,hill:/情人坡/};
function namedStops(value) {
  return PLACES.map(p=>[p.id,value.search(aliases[p.id])]).filter(([,index])=>index>=0)
    .sort((a,b)=>a[1]-b[1]).map(([id])=>id);
}
const placeText=PLACES.map(({id,name,hint})=>id+' '+name+' '+hint).join('\n');
const persona='你是校园回声里的同行搭档，使用自然、简洁的简体中文。你可以倾听、反映用户的话或者问一个和地点相关的短问题。仅使用提供的校园事实与用户已保存的记忆。不编造经历，不代替用户公开内容。';
const playControls=[
  '借车：走到南门自行车架后点「借自行车」，送件任务中点「借车出发」。桌面 W 踏车、S 刹车、A/D 转向，手机用方向键。',
  '导航：点左下角小地图，再点目的地。送件任务会自动导航到当前目标。',
  '俯视漫游：点「地图」，选「俯视漫游」，方向键沿地图的东西南北移动。',
  '垂钓：到精工湖南岸并下车，在探索菜单点「精工湖垂钓」。点抛竿，游标进亮色区间时点收线，三次里对准两次就能记入观察手账。',
  '宠物：点小狗或在探索菜单打开「麦芽」，选「摸摸麦芽」。每天第一次会记入校园手账。',
  '留言板：底部「创造」→「摆放留言板或道具」，选地点和种类，填标题与留言，点「确认并公开」。查看自己公开的留言板时，可编辑或复制分享链接。',
  '寻宝：底部「创造」→「制作三站寻宝路线」。',
].join('\n');
function transcript(input) {
  return (Array.isArray(input)?input:[]).slice(-4).filter(m=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string')
    .map(m=>({role:m.role,content:m.content.slice(0,450)}));
}
async function ai(input,who) {
  const question=text(input.text,800);
  if(input.action==='npc') {
    if(typeof input.npc!=='string'||!Object.hasOwn(NPC,input.npc)) throw fail(400,'找不到这位同学');
    const person=NPC[input.npc],position=PLACE[person.place];
    const answer=await infer([
      {role:'system',content:'你扮演原创校园游戏《校园回声》中的虚构人物 '+person.name+'，身份是'+person.job+'，正在'+position.name+'。'+
        person.bio+' 地点信息：'+position.hint+' 使用自然、简洁的简体中文，两到三句话。保持角色。用户问到真实校务而未提供信息时，说明你不清楚。'+
        ' 讨论玩法时，以以下实际操作为准，避免编造按钮、手续和手势。只有用户询问或当前话题相关时才给出操作说明。\n'+playControls},
      ...transcript(input.recent),
      {role:'user',content:question},
    ],180);
    return {answer,npc:person.id,model:aiModel,provider:aiProvider};
  }
  if(input.action==='route') {
    const raw=await infer([
      {role:'system',content:'为校园游戏选择三站寻宝路线，返回指定的 JSON。stops 是三个不同地点 ID，遵照用户指定的起点和终点。写中文标题和一句可修改的终点留言，保留用户明确说要留下的内容。校园允许地点：\n'+placeText},
      {role:'user',content:question},
    ],220,routeSchema);
    try {
      const proposed=JSON.parse(raw), specified=namedStops(question);
      const candidates=Array.isArray(proposed.stops)?proposed.stops.filter(goodPlace):[];
      const eligible=[...new Set([...candidates,...PLACES.map(p=>p.id)])];
      const stops=specified.length===2
        ? [specified[0],eligible.find(id=>!specified.includes(id)),specified[1]]
        : [...new Set([...(specified.length===1&&candidates.includes(specified[0])?[]:specified),...eligible])].slice(0,3);
      return {draft:route({...proposed,stops,clues:stops.map(id=>PLACE[id].clue)}),model:aiModel};
    }
    catch { throw fail(422,'这次路线没写完整，可以再试一次或手动选站'); }
  }
  if(!goodPlace(input.place)) throw fail(400,'找不到当前地点');
  const place=PLACE[input.place];
  const mem=rows("SELECT * FROM items WHERE type='journal' AND owner=? ORDER BY date DESC LIMIT 35").all(who)
    .map(item).filter(Boolean).find(m=>m.place===place.id && (!m.unlock || m.unlock<=Date.now()));
  if(input.action==='journal') {
    const sentences=question.match(/[^。！？!?\n]+[。！？!?]*|[。！？!?]+|\n+/gu)||[question];
    // The model suggests a title and paragraph breaks. Only the user's own words enter the body.
    const schema={type:'object',additionalProperties:false,required:['title','breakAfter'],properties:{
      title:{type:'string',maxLength:24},
      breakAfter:{type:'array',maxItems:4,items:{type:'integer',minimum:1}}
    }};
    const raw=await infer([
      {role:'system',content:'给这条中文日记取一个忠于内容的短标题，再从编号原句中选出合适的分段位置。breakAfter 是在哪句后换段，短日记返回空数组。只返回 JSON。'},
      {role:'user',content:sentences.map((line,i)=>[i+1,line.trim()]).map(([i,line])=>i+' '+line).join('\n')},
    ],90,schema);
    let suggestions={};
    try {suggestions=JSON.parse(raw);} catch { /* preserve the original draft even if formatting fails */ }
    const chosen=new Set(Array.isArray(suggestions?.breakAfter)?suggestions.breakAfter:[]);
    const draft=sentences.map((line,i)=>line+(i<sentences.length-1&&chosen.has(i+1)&&/[。！？!?]$/.test(line)&&!sentences[i+1].startsWith('\n')?'\n':'')).join('');
    const draftTitle=typeof suggestions?.title==='string'?suggestions.title.trim().slice(0,24):'';
    return {draft,draftTitle,model:aiModel};
  }
  if(input.action!=='chat') throw fail(400,'未知搭档操作');
  const mood=input.listen===true?'用户想安静说说，请简短回应，不要追问。':'用一两句回应，最多追问一个问题。';
  let task='';
  if(['雨夜送件','雪夜送件','校园计时骑行'].includes(input.quest?.name) && Number.isInteger(input.quest.index) && input.quest.index>=0 && input.quest.index<=3) {
    const q=input.quest;
    const steps=q.name==='校园计时骑行'?['南门借车','去图书馆打卡','去精工湖打卡','去 J01 打卡']:['南门借车','前往精工湖选择路线','去 J01 取件','去图书馆交付'];
    task='正在参加'+q.name+'，当前步骤是'+steps[q.index]+'。';
    if(q.name!=='校园计时骑行') {
      task+='近路经过樱花大道岔口，亮灯的路更远并可恢复电量体力。剩余手电电量约 '+Math.max(0,Math.min(100,Number(q.battery)||0))+'%。';
    }
  }
  const history=transcript(input.recent);
  const answer=await infer([
    {role:'system',content:persona+' 当前地点：'+place.name+'。'+place.hint+task+mood+(mem?' 这里存过一条记忆，只有在相关时才提：'+mem.text.slice(0,230):'')},
    ...history,{role:'user',content:question},
  ],150);
  return {answer, memory:mem?{id:mem.id,text:mem.text,date:mem.date}:null,model:aiModel};
}

async function api(req,res,path,url) {
  const method=req.method;
  if(method==='GET' && path==='online') return {count:liveServer.clients.size};
  if(method==='GET' && path==='health') return {ok:true,ai:!!aiBase,model:aiBase?aiModel:null,provider:aiBase?aiProvider:null};
  const remote=clientIp(req);
  rate('ip:'+remote,600,60000);
  if(path==='performance'){
    if(method==='POST'){
      rate('perf:'+remote,180,60000);
      return performanceLog.write(await body(req));
    }
    if(method==='GET'){
      if(!req.headers['x-admin-token'])throw fail(401,'请先登录后台');
      storyPoints.requireAdmin(req,url);
      return performanceLog.read(url.searchParams.get('session'));
    }
    throw fail(405,'不支持该操作');
  }
  if(method==='GET' && path==='clock') return {serverTime:Date.now()};
  const who=session(req,res);
  if(method==='GET' && path==='bootstrap') {
    // 带 since 就只发这之后的新内容，客户端合并，不再每 24 秒拉一遍全站
    const since=Math.max(0, Number(url?.searchParams.get('since'))||0);
    const catalogSql=since
      ? "SELECT i.*,v.name FROM items i JOIN visitors v ON i.owner=v.id WHERE i.type IN ('board','route') AND i.date>? ORDER BY i.date DESC LIMIT 180"
      : "SELECT i.*,v.name FROM items i JOIN visitors v ON i.owner=v.id WHERE i.type IN ('board','route') ORDER BY i.date DESC LIMIT 180";
    const catalog=rows(catalogSql).all(...(since?[since]:[])).map(item).filter(Boolean);
    const journalSql=since
      ? "SELECT * FROM items WHERE type='journal' AND owner=? AND date>? ORDER BY date DESC LIMIT 160"
      : "SELECT * FROM items WHERE type='journal' AND owner=? ORDER BY date DESC LIMIT 160";
    const journal=rows(journalSql).all(...(since?[who.id,since]:[who.id])).map(visible).filter(Boolean);
    return {visitor:who,boards:catalog.filter(i=>i.type==='board'),routes:catalog.filter(i=>i.type==='route'),journal,
      ai:!!aiBase,provider:aiBase?aiProvider:null,partial:since>0,serverTime:Date.now()};
  }
  const hit=/^item\/([a-f0-9]{20})(\/replies)?$/.exec(path);
  const row=hit && rows('SELECT i.*,v.name FROM items i JOIN visitors v ON i.owner=v.id WHERE i.id=?').get(hit[1]);
  if(hit && (!row || (row.type==='journal' && row.owner!==who.id))) throw fail(404,'内容不存在或已撤回');
  if(method==='GET' && row && !hit[2]) {
    const view=visible(row);
    if(!view) throw fail(404,'内容不存在或已撤回');
    const replies=rows('SELECT r.id,r.text,r.date,v.name as author FROM replies r JOIN visitors v ON v.id=r.owner WHERE r.item=? ORDER BY r.date DESC LIMIT 40').all(row.id);
    return {item:view,replies};
  }
  if(method==='DELETE' && row && !hit[2]) {
    if(row.owner!==who.id) throw fail(403,'只有作者可以撤回');
    await body(req);
    rows('DELETE FROM items WHERE id=?').run(row.id);
    return {ok:true};
  }
  if(!['POST','PATCH'].includes(method)) throw fail(404,'没有这个入口');
  const input=await body(req);
  rate('write:'+who.id,45,60000);
  if(path==='event') {
    const kinds=new Set(['landing_view','enter','model_ready','first_interact','return_visit','share']);
    const kind=String(input.kind||'');
    if(!kinds.has(kind)) throw fail(400,'未知事件');
    rows('INSERT INTO events (kind,date,meta) VALUES (?,?,?)').run(kind,Date.now(),String(input.meta||'').slice(0,180));
    return {ok:true};
  }
  if(path==='transfer') {
    if(input.action==='create') {
      rate('code:'+who.id,3,600000);
      rows('DELETE FROM transfers WHERE owner=? AND date<?').run(who.id,Date.now()-86400000);
      let code=null;
      for(let i=0;i<8&&!code;i++) {
        const next=newCode();
        if(!db.prepare('SELECT 1 FROM transfers WHERE code=?').get(next)) code=next;
      }
      if(!code) throw fail(503,'暂时生成不了存档码，稍后再试');
      rows('INSERT INTO transfers VALUES (?,?,?)').run(code,who.id,Date.now());
      return {code,expires:Date.now()+86400000};
    }
    if(input.action==='claim') {
      const code=String(input.code||'').toUpperCase().trim();
      if(!/^[23456789A-HJ-NP-Z]{6}$/.test(code)) throw fail(400,'存档码是六位字母数字');
      const found=db.prepare('SELECT * FROM transfers WHERE code=?').get(code);
      if(!found||Date.now()-found.date>86400000) {
        if(found) rows('DELETE FROM transfers WHERE code=?').run(code);
        throw fail(404,'这个存档码已经用掉或过期了');
      }
      // 换设备：把这条游客身份绑到新 Cookie 上，旧设备自然失效
      const key=randomBytes(32).toString('hex');
      db.prepare('UPDATE visitors SET digest=? WHERE id=?').run(digest(key),found.owner);
      rows('DELETE FROM transfers WHERE code=?').run(code);
      issueCookie(res,req,key);
      return {visitor:db.prepare('SELECT id,name FROM visitors WHERE id=?').get(found.owner)};
    }
    throw fail(400,'未知操作');
  }
  if(method==='PATCH' && row && !hit[2] && row.owner===who.id && row.type==='board') {
    const data=board(input);
    rows('UPDATE items SET data=? WHERE id=?').run(JSON.stringify(data),row.id);
    return {item:{...item(row),...data}};
  }
  if(path==='profile') {
    const name=text(input.name,18);
    rows('UPDATE visitors SET name=? WHERE id=?').run(name,who.id);
    return {visitor:{...who,name}};
  }
  if(path==='boards') {countLimit(who.id,'board',36);return {item:store(who.id,'board',board(input))};}
  if(path==='routes') {countLimit(who.id,'route',24);return {item:store(who.id,'route',route(input))};}
  if(path==='journal') {
    if(!goodPlace(input.place)) throw fail(400,'请选择记录地点');
    countLimit(who.id,'journal',160);
    const unlock=Number(input.unlock)||0;
    if(unlock && (unlock<Date.now() || unlock>Date.now()+5*365*86400000)) throw fail(400,'请选择未来五年内的日期');
    const location=PLACE[input.place], here=input.pose, hours=Number(input.hours);
    const pose=here&&[here.x,here.z,here.bearing,here.pitch].every(Number.isFinite)&&!here.flying&&
      Math.hypot(location.x-here.x,location.z-here.z)<=65
      ? {x:here.x,z:here.z,bearing:here.bearing%360,pitch:Math.max(-60,Math.min(60,here.pitch))}:null;
    return {item:store(who.id,'journal',{place:input.place,title:text(input.title,34),text:text(input.text,900),unlock,pose,
      season:['spring','summer','autumn','winter'].includes(input.season)?input.season:'autumn',
      weather:['sunny','clear','clouds','sunset','blue','cloudy','overcast','rainy','snowy','foggy'].includes(input.weather)?input.weather:'clear',
      hours:Number.isFinite(hours)?Math.max(0,Math.min(24,hours)):10.5})};
  }
  if(path==='ai') {rate('ai:'+who.id,8,60000);rate('ai-ip:'+remote,16,60000);return ai(input,who.id);}
  if(row && hit[2] && row.type!=='journal') {
    if(rows('SELECT count(*) as n FROM replies WHERE item=? AND owner=?').get(row.id,who.id).n>=8) throw fail(409,'在这块板上已达到留言上限');
    const reply={id:id(),text:text(input.text,220),date:Date.now(),author:who.name};
    rows('INSERT INTO replies VALUES (?,?,?,?,?)').run(reply.id,row.id,who.id,reply.text,reply.date);
    return {reply};
  }
  throw fail(404,'没有这个入口');
}

function staticFile(req,res,pathname) {
  if(!site || !['GET','HEAD'].includes(req.method)) throw fail(404,'页面不存在');
  const relative=decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  const allowed = relative === '/index.html' || relative === '/manifest.json' || /^\/[\w-]+\.html$/.test(relative) || /^\/(?:assets|css|js|libs|models)\//.test(relative);
  if (!allowed || relative.split('/').some(part => part.startsWith('.'))) throw fail(404,'页面不存在');
  const filename=resolve(site, '.'+relative);
  if(!filename.startsWith(site+sep) && filename!==site) throw fail(404,'页面不存在');
  let file=filename;
  try {if(statSync(file).isDirectory()) file=resolve(file,'index.html');}
  catch {throw fail(404,'页面不存在');}
  const extension=extname(file);
  const animalMotion = /^\/assets\/campus-animals\/[a-z-]+\.json\.gz$/.test(relative);
  const buildingChunk = /^\/models\/campus-blocks\/building-[a-f0-9]{16}\.bin$/.test(relative);
  const campusArchive = /^\/models\/campus-blocks\/campus-[a-f0-9]{16}\.glb\.gz$/.test(relative);
  const contentType = animalMotion ? 'application/gzip' : (buildingChunk || campusArchive) ? 'application/octet-stream' : types[extension];
  if(!contentType) throw fail(404,'页面不存在');
  let stats;
  try {stats=statSync(file);} catch {throw fail(404,'页面不存在');}
  // 缓存策略：模型和资源带版本号、可以放久一点；脚本样式走 ETag 复验；HTML 永远回源
  const cache=relative.startsWith('/models/')||relative.startsWith('/assets/')
    ? 'public, max-age=604800'
    : extension==='.html' ? 'no-cache' : 'public, max-age=0, must-revalidate';
  const etag=`"${stats.mtimeMs.toString(16)}-${stats.size.toString(16)}"`;
  const headers={
    'content-type':contentType,
    'cache-control':cache,
    etag,
    'last-modified':stats.mtime.toUTCString(),
    'x-content-type-options':'nosniff',
    'referrer-policy':'strict-origin-when-cross-origin',
  };
  if(extension==='.html') {
    headers['content-security-policy']=[
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self' blob: data:",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      relative==='/index-game.html' ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    ].join('; ');
    headers['x-frame-options']='SAMEORIGIN';
  }
  if(req.headers['if-none-match']===etag) {
    res.writeHead(304,headers);
    return res.end();
  }
  res.writeHead(200,{...headers,'content-length':stats.size});
  if(req.method==='HEAD') res.end();
  else createReadStream(file).pipe(res);
}
const server=createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://local');
    const { pathname }=url;
    if(site && (pathname==='/rotate-preview' || pathname==='/rotate-preview/')) {
      res.writeHead(302, { Location: prefix + url.search, 'Cache-Control':'no-store' });
      return res.end();
    }
    if(site && (pathname==='/' || pathname===prefix.slice(0,-1))) {
      // 根路径只做一次跳转，落到落地页；进不进入游戏由用户点
      res.writeHead(302, { Location: prefix, 'Cache-Control':'no-store' });
      return res.end();
    }
    res.setHeader('x-content-type-options','nosniff');
    res.setHeader('referrer-policy','strict-origin-when-cross-origin');
    res.setHeader('permissions-policy','geolocation=(), camera=(), microphone=()');
    if(req.headers['x-forwarded-proto']==='https') res.setHeader('strict-transport-security','max-age=31536000');
    if(site && !pathname.startsWith(prefix)) throw fail(404,'页面不存在');
    const local=pathname.startsWith(prefix)?'/'+pathname.slice(prefix.length):pathname;
    if(local==='/echo-api/content'||local.startsWith('/echo-api/content/')) return await campusContent(req,res,local,url);
    if(local.startsWith('/echo-api/story/')) {
      res.setHeader('x-content-type-options','nosniff');
      res.setHeader('referrer-policy','strict-origin-when-cross-origin');
      try { return await storyPoints.handle(req,res,url); }
      catch(error) {
        const status=error.status||500;
        if(!error.status) console.error('story error',error);
        return jsonError(res,status,error.status?error.message:'故事点服务暂时不可用');
      }
    }
    if(local.startsWith('/echo-api/wx/')) return await handleWx(req,res,url,accountSaves,isLiveSessionReplaced);
    if(local.startsWith('/echo-api/')) {
      res.setHeader('content-type','application/json; charset=utf-8');
      res.setHeader('cache-control','private, no-store');
      res.setHeader('x-content-type-options','nosniff');
      return res.end(JSON.stringify(await api(req,res,local.slice(10),url)));
    }
    staticFile(req,res,local);
  } catch(error) {
    // 页面请求走自己的 404，别把 nginx 那行字甩给用户
    if(error.status===404 && site && (req.method==='GET'||req.method==='HEAD') && !req.url.includes('/echo-api/')) {
      try {
        const page=resolve(site,'.','404.html');
        const stats=statSync(page);
        res.writeHead(404,{'content-type':'text/html; charset=utf-8','content-length':stats.size,'cache-control':'no-store'});
        return req.method==='HEAD'?res.end():createReadStream(page).pipe(res);
      } catch { /* 没有 404.html 就退回原来的 JSON */ }
    }
    res.writeHead(error.status||500,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
    if(!error.status) console.error('echo error',error.code||error.name);
    res.end(JSON.stringify({error:error.status?error.message:'校园服务暂时不可用'}));
  }
});
const liveServer=attachLive(server);
server.listen(port,'127.0.0.1',()=>console.log('Campus Echo listening on '+port));
