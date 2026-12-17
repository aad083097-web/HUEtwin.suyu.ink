// 性能指标计算：帧时间分布、渲染阶段拆分、游戏逻辑细分与瓶颈判定。
// 面板与上传共用同一套口径，避免两边数字对不上。
export const STAGES=['main','shadow','mirror','post'];
export const GAME_PARTS=['actors','activities','live','animals','services','other'];
const mean=a=>a.length?a.reduce((s,n)=>s+n,0)/a.length:0;
const finite=a=>a.filter(Number.isFinite);

export function summarizeDetails(rows){
  const stages={};
  for(const key of STAGES){
    const list=rows.map(r=>r.stages?.[key]).filter(Boolean);
    if(!list.length){stages[key]={calls:0,tris:0,ms:0,gpu:null};continue;}
    const gpus=finite(list.map(x=>x.gpu));
    stages[key]={
      calls:mean(list.map(x=>x.calls||0)),
      tris:mean(list.map(x=>x.tris||0)),
      ms:mean(list.map(x=>x.ms||0)),
      gpu:gpus.length?mean(gpus):null,
    };
  }
  const gameParts={};
  for(const key of GAME_PARTS){
    const list=finite(rows.map(r=>r.gameParts?.[key]));
    gameParts[key]=list.length?mean(list):null;
  }
  return {stages,gameParts};
}

export function frameSummary(rows){
  const times=rows.map(r=>r.dt).filter(Number.isFinite).sort((a,b)=>b-a);
  const n=times.length;
  const gpu=finite(rows.map(r=>r.gpu));
  if(!n){
    return {fps:0,low:0,ms:0,gpu:gpu.length?mean(gpu):null,cpu:0,
      p50:0,p95:0,p99:0,maxFrame:0,over33:0,over50:0,
      stages:summarizeDetails(rows).stages,gameParts:summarizeDetails(rows).gameParts};
  }
  const asc=times.slice().reverse();
  const pick=p=>asc[Math.min(n-1,Math.max(0,Math.floor(p*n)))];
  const details=summarizeDetails(rows);
  return {
    fps:1000/mean(times),
    // 最慢 1% 帧的平均耗时换算回帧率，反映卡顿尖峰
    low:1000/mean(times.slice(0,Math.max(1,Math.ceil(n/100)))),
    ms:mean(times),
    gpu:gpu.length?mean(gpu):null,
    cpu:mean(rows.map(r=>r.cpu).filter(Number.isFinite)),
    p50:pick(.5),p95:pick(.95),p99:pick(.99),maxFrame:asc[n-1],
    over33:times.filter(t=>t>33.33).length/n,
    over50:times.filter(t=>t>50).length/n,
    ...details,
  };
}

// 以 60 帧（16.67ms）为一帧预算：判断当前主要卡在哪一段，以及预算已用多少。
export function bottleneck(s){
  const budget=1000/60;
  const ms=Number.isFinite(s?.ms)?s.ms:0;
  const cpu=Number.isFinite(s?.cpu)?s.cpu:0;
  const gpu=Number.isFinite(s?.gpu)?s.gpu:null;
  const used=Math.max(cpu,gpu??0)/budget*100;
  const base={used:Math.min(999,Math.max(0,used)),ms,cpu,gpu};
  if(!ms)return {...base,key:'none',label:'等待数据',tone:'dim'};
  if(ms<=budget+1.2||(s.fps&&Math.abs(s.fps-60)<1.5))return {...base,key:'capped',label:'受 60 帧限制 · 有余量',tone:'ok'};
  if(gpu!=null&&gpu>=ms*.62&&gpu>=cpu)return {...base,key:'gpu',label:'GPU 瓶颈',tone:'warn'};
  if(cpu>=ms*.55)return {...base,key:'cpu',label:'CPU 瓶颈',tone:'bad'};
  return {...base,key:'idle',label:'等待/限帧 · 均有余量',tone:'dim'};
}
