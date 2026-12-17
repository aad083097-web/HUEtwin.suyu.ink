const parts=['grass','trees','buildings','mirror','waves','shadow','lamps','post','actors','floor'];
export function capped(a,b){
  return [a,b].every(r=>Math.abs(r.fps-60)<1.5)&&!(a.gpu>0&&b.gpu>0);
}
export function comparisonText(a,b){
  if(capped(a,b))return '受 60fps 限制，无法分辨';
  if([a,b].every(r=>Math.abs(r.fps-60)<1.5)&&a.gpu>0&&b.gpu>0)
    return 'GPU '+(a.gpu-b.gpu).toFixed(2)+' ms';
  return (a.ms-b.ms).toFixed(2)+' ms';
}
export function interrupted(row,now=Date.now()){
  return row&&row.kind!=='summary'&&now-row.at>30000;
}
export function analyzeHighRun(rows,id=''){
  if(/^ab1[23]/.test(id))return {complete:false,count:0,interrupted:interrupted(rows[0])};
  const expected=id.startsWith('ab14')&&rows[0]?.device==='mobile'?parts.filter(k=>k!=='post'):parts;

  const summary=rows.find(r=>r.kind==='summary');
  const results=rows.filter(r=>r.kind==='result');
  const complete=!!summary&&results.length===expected.length&&expected.every(k=>results.some(r=>r.part===k))&&
    results.every(r=>r.mode==='high'&&r.size===summary.size&&r.device===summary.device&&r.seq<summary.seq)&&summary.mode==='high';
  if(!complete)return {complete,count:results.length,interrupted:interrupted(rows[0])};
  const optional=['floor',...(summary.device==='mobile'&&expected.includes('post')?['post']:[])];
  const excluded=results.filter(r=>!r.valid).map(r=>r.part);
  const ranked=results.filter(r=>r.valid&&!optional.includes(r.part)).map(r=>{
    const delta=k=>Number.isFinite(r.on[k])&&Number.isFinite(r.offResult[k])?r.on[k]-r.offResult[k]:null;
    return {part:r.part,ms:delta('ms'),cpu:delta('cpu'),gpu:delta('gpu'),gain:-delta('fps'),
      capped:capped(r.on,r.offResult),significant:!capped(r.on,r.offResult)&&delta('ms')>=Math.max(1,r.on.ms*.05)};
  }).sort((a,b)=>b.ms-a.ms);
  return {complete,ranked,excluded,optional};
}
