// Test sessions are random per page. Only aggregate counters leave the browser.
export function createUpload({mobile,summary,status,button,quality,renderer,disabled,snapshot}){
  const randomId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
  let session=randomId(),batch='',receipt='';
  const endpoint=new URL('./echo-api/performance',location.href);
  const queue=[];
  let seq=0,active=true,sending=false,rows=[],windowKey='',meta,success=0;
  const show=message=>status.textContent=message===receipt?receipt:(batch?batch.slice(-8):session.slice(0,8))+' · '+message;
  show('每 5 秒上传测试数据');
  function stats(frames){
    const data=summary(frames);
    for(const field of ['move','game','draw','mirror','triangles','calls'])data[field]=frames.reduce((n,r)=>n+r[field],0)/frames.length;
    const first=frames[0],last=frames.at(-1);
    if(first&&Number.isFinite(first.x)){
      const where={x:first.x,z:first.z,endX:last.x,endZ:last.z};
      if(Number.isFinite(first.m)){where.m=first.m;where.endM=last.m;}
      data.where=where;
    }
    return {...data,frames:frames.length,duration:frames.at(-1).t-first.t,reflected:frames.some(r=>r.mirrorActive)};
  }
  async function send(){
    if(sending||!active||!queue.length)return;
    sending=true;
    try{
      while(active&&queue.length){
        const item=queue[0];
        const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
        let response;
        try{
          response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
            body:JSON.stringify(item),keepalive:true,signal:controller.signal});
        }finally{clearTimeout(timeout);}
        if(!active||queue[0]!==item)break;
        if(!response.ok||!(await response.json()).ok)throw Error();
        queue.shift();success++;
        if(item.session===batch&&item.kind==='summary'){
          receipt=(batch.startsWith('ab13')?'内环已上传 · ':batch.startsWith('ab14')?'定点已上传 · ':'已上传 10/10 · ')+batch.slice(-8);
          batch='';button.disabled=false;
        }
        show(receipt||'已同步 '+success+' 条');
      }
    }catch{if(active)show('待重试 '+queue.length+' 条');}
    finally{sending=false;}
  }
  function add(data){
    if(!active)return;
    if(queue.length>=120){
      const i=queue.findIndex((v,i)=>i>0&&['live','compare','record'].includes(v.kind));
      if(i>=0)queue.splice(i,1);
    }
    if(data.fps>500||data.low>500||data.duration>120000){
      if(data.kind!=='summary')return;
      delete data.duration;
    }
    queue.push({session,seq:++seq,device:mobile?'mobile':'desktop',textures:renderer.info.memory.textures,...data});
    void send();
  }
  function flush(){
    if(rows.length)add({...meta,...stats(rows),...(snapshot?snapshot():{})});
    rows=[];void send();
  }
  function frame(row,kind,part){
    if(!active)return;
    const key=kind+'-'+(part||'')+'-'+disabled().join(',')+'-'+quality.mode+'-'+row.size;
    if(key!==windowKey){flush();windowKey=key;}
    if(!rows.length)meta={kind,part,off:disabled(),size:row.size,mode:quality.mode,resolution:quality.resolution};
    rows.push(row);
  }
  function result(item){
    if(!active)return;
    flush();
    add({...meta,...item.off,kind:'result',part:item.key,on:item.on,offResult:item.off,
      valid:item.key!=='mirror'||item.on.mirrorActive});
  }
  function record(frames){
    if(!active||!frames.length)return;
    flush();
    if(meta)add({...meta,...stats(frames),kind:'summary'});
  }
  button.onclick=()=>{
    active=!active;receipt='';rows=[];queue.length=0;
    button.textContent=active?'暂停上传':'恢复上传';
    show(active?'每 5 秒上传测试数据':'上传已暂停');
  };
  setInterval(flush,5000);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
  window.addEventListener('pagehide',flush);
  function start(prefix='ab12'){
    if(batch){show('等待上传确认，请保持页面打开');return false;}
    flush();active=true;button.disabled=true;button.textContent='暂停上传';
    receipt='';session=batch=prefix+randomId().slice(4);seq=0;success=0;
    show('高画质全测 · 自动上传');return true;
  }
  function end(frames){
    flush();
    if(frames?.length){
      add({...meta,...stats(frames),...(snapshot?snapshot():{}),kind:'summary',off:[]});
      show('上传中，请保持页面打开');
    }else{
      batch='';button.disabled=false;show('已中止');
    }
    session=randomId();seq=0;success=0;
  }
  return {frame,result,record,start,end};
}
