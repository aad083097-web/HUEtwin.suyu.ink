export const CAST_SECONDS=.82;
export const RETRIEVE_SECONDS=1.25;
export const SHORE_CAST_RANGE=30;

const directions=Array.from({length:16},(_,i)=>[
  Math.cos(i*Math.PI/8),Math.sin(i*Math.PI/8),
]);
const marginChecks=directions.filter((_,i)=>i%2===0);

export function findShoreCast(x,z,waterAt,clear=()=>true) {
  if(waterAt(x,z)!==undefined) return null;
  const step=1;
  const prior=directions.map(()=>false);
  // Retain the longer cast into an open lake, but let the bobber settle
  // closer in on a small pond or narrow wetland if there is enough clearance.
  for(let range=step;range<=SHORE_CAST_RANGE;range+=step) {
    const candidates=[];
    for(let i=0;i<directions.length;i++) {
      const [dx,dz]=directions[i];
      const wasWet=prior[i];
      prior[i]=waterAt(x+dx*range,z+dz*range)!==undefined;
      if(!prior[i]||wasWet) continue;
      let dry=range-step,wet=range;
      for(let pass=0;pass<6;pass++) {
        const middle=(dry+wet)/2;
        if(waterAt(x+dx*middle,z+dz*middle)===undefined) dry=middle;
        else wet=middle;
      }
      for(const [inside,margin] of [[2.5,2],[1.6,.4],[1,.4],[.55,.4]]) {
        const tx=x+dx*(wet+inside),tz=z+dz*(wet+inside);
        const y=waterAt(tx,tz);
        if(y===undefined||!marginChecks.every(([a,b])=>{
          const level=waterAt(tx+a*margin,tz+b*margin);
          return level!==undefined&&Math.abs(level-y)<.35;
        })) continue;
        if(!clear(tx,y,tz)) continue;
        candidates.push({x:tx,z:tz,y,shore:wet,inside});
        break;
      }
    }
    if(candidates.length) return candidates.reduce((best,point)=>
      point.shore<best.shore||(point.shore===best.shore&&point.inside>best.inside)?point:best);
  }
  return null;
}
