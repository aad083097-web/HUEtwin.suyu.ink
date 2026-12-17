import {DatabaseSync} from 'node:sqlite';
import {join,dirname} from 'node:path';

const sid=/^[a-f0-9]{32}$/;
const parts=['grass','trees','buildings','mirror','waves','shadow','lamps','post','actors','floor'];
const fields={fps:500,low:500,ms:60000,cpu:60000,gpu:60000,move:60000,game:60000,draw:60000,mirror:60000,
  triangles:1e9,calls:1e7,textures:1e6,resolution:5,frames:1e5,duration:120000,
  p50:60000,p95:60000,p99:60000,maxFrame:60000,over33:1,over50:1};
// 嵌套指标：每项用 [下限, 上限] 描述，缺失或 null 表示设备不支持，不落库。
const stageSpec={calls:[0,1e7],tris:[0,1e9],ms:[0,60000],gpu:[0,60000]};
const groups={
  stages:{main:stageSpec,shadow:stageSpec,mirror:stageSpec,post:stageSpec},
  gameParts:{actors:[0,60000],activities:[0,60000],live:[0,60000],animals:[0,60000],services:[0,60000],other:[0,60000]},
  mem:{heapUsed:[0,1e7],heapTotal:[0,1e7],textures:[0,1e6],geometries:[0,1e7],programs:[0,1e6],materials:[0,1e6],objects:[0,1e7],visible:[0,1e7]},
  env:{w:[0,1e5],h:[0,1e5],area:[0,1e11],share:[0,20],dpr:[0,10],winW:[0,1e5],winH:[0,1e5],hidden:[0,1e6],locked:[0,1]},
  where:{x:[-1e7,1e7],z:[-1e7,1e7],m:[0,1e5],endX:[-1e7,1e7],endZ:[-1e7,1e7],endM:[0,1e5]},
};
function check(ok){if(!ok)throw Object.assign(Error('性能记录格式错误'),{status:400});}
function cleanGroup(spec,value){
  check(value&&typeof value==='object'&&!Array.isArray(value));
  const out={};
  for(const [k,[min,max]] of Object.entries(spec)){
    const v=value[k];
    if(v==null)continue;
    check(Number.isFinite(v)&&v>=min&&v<=max);
    out[k]=Math.round(v*100)/100;
  }
  return out;
}
function clean(row){
  check(row&&typeof row==='object'&&!Array.isArray(row));
  const data={};
  for(const [k,max] of Object.entries(fields)){
    const v=row[k];
    if(v==null)continue;
    check(Number.isFinite(v)&&v>=0&&v<=max);
    data[k]=Math.round(v*100)/100;
  }
  for(const [key,spec] of Object.entries(groups)){
    if(row[key]==null)continue;
    if(key==='stages'){
      check(row.stages&&typeof row.stages==='object'&&!Array.isArray(row.stages));
      const stages={};
      for(const [name,sub] of Object.entries(spec))if(row.stages[name]!=null)stages[name]=cleanGroup(sub,row.stages[name]);
      data.stages=stages;
    }else data[key]=cleanGroup(spec,row[key]);
  }
  check(data.fps!=null&&data.ms!=null&&data.low!=null);
  return data;
}

export function createPerfStore(dbPath){
  const db=new DatabaseSync(join(dirname(dbPath),'performance.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS samples(
      id INTEGER PRIMARY KEY, sid TEXT NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL,
      device TEXT NOT NULL, data TEXT NOT NULL, UNIQUE(sid,seq));
    CREATE INDEX IF NOT EXISTS samples_time ON samples(at);
    CREATE INDEX IF NOT EXISTS samples_session ON samples(sid,id);`);
  const put=db.prepare('INSERT OR IGNORE INTO samples(sid,seq,at,device,data) VALUES(?,?,?,?,?)');
  const list=db.prepare(`SELECT sid,MIN(at) started,MAX(at) updated,COUNT(*) samples,MAX(id) latest
    FROM samples WHERE at>=? GROUP BY sid ORDER BY latest DESC LIMIT 100`);
  const recent=db.prepare('SELECT data,device FROM samples WHERE id=?');
  const history=db.prepare('SELECT at,seq,device,data FROM samples WHERE sid=? AND at>=? ORDER BY id DESC LIMIT 1500');
  const ttl=30*86400000;
  let nextSweep=0;
  function sweep(now){
    if(now<nextSweep)return;
    db.prepare('DELETE FROM samples WHERE at<?').run(now-ttl);
    db.exec('DELETE FROM samples WHERE id <= (SELECT id FROM samples ORDER BY id DESC LIMIT 1 OFFSET 100000)');
    nextSweep=now+60000;
  }
  sweep(Date.now());
  const timer=setInterval(()=>sweep(Date.now()),3600000);timer.unref();
  return {
    write(input){
      const {session,seq,device,mode,size,kind,part,off}=input;
      check(typeof session==='string'&&sid.test(session)&&Number.isSafeInteger(seq)&&seq>=0&&seq<1e8);
      check(['desktop','mobile'].includes(device)&&['low','balanced','high','cinematic'].includes(mode));
      check(typeof size==='string'&&/^\d{1,5}×\d{1,5}$/.test(size));
      check(['live','record','compare','result','summary'].includes(kind));
      check(Array.isArray(off)&&off.length<=12&&off.every(x=>parts.includes(x)||x==='wire'||x==='collider'));
      const data={...clean(input),mode,size,kind,off,reflected:input.reflected===true};
      if(kind==='result'||kind==='compare'){
        check(parts.includes(part));data.part=part;
        if(kind==='result'){data.on=clean(input.on);data.offResult=clean(input.offResult);data.valid=input.valid===true;}
      }
      const now=Date.now();
      put.run(session,seq,now,device,JSON.stringify(data));sweep(now);
      return {ok:true,seq};
    },
    read(session){
      const from=Date.now()-ttl;
      if(session!==null){
        check(sid.test(session));
        return {samples:history.all(session,from).map(({at,seq,device,data})=>({at,seq,device,...JSON.parse(data)}))};
      }
      return {sessions:list.all(from).map(({latest,...row})=>{
        const {data,device}=recent.get(latest);
        return {...row,device,last:JSON.parse(data)};
      })};
    },
    close(){clearInterval(timer);db.close();}
  };
}
