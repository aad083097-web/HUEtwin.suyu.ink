export const CAST_SECONDS=.82;
export const RETRIEVE_SECONDS=1.25;
export const SHORE_FISHING_REACH=3.25;

const directions=Array.from({length:16},(_,i)=>[
  Math.cos(i*Math.PI/8),Math.sin(i*Math.PI/8),
]);
const marginChecks=directions.filter((_,i)=>i%2===0);

export function findShoreCast(x,z,waterAt,clear=()=>true,reach=30) {
  if(waterAt(x,z)!==undefined) return null;
  const step=1;
  const prior=directions.map(()=>false);
  // Prefer ten metres of continuous water beyond the bank. Keep closer
  // clear landing points for narrow ponds and wetlands.
  let fallback=null;
  for(let sample=1;sample<=Math.ceil(reach/step);sample++) {
    const range=Math.min(sample*step,reach);
    const candidates=[];
    for(let i=0;i<directions.length;i++) {
      const [dx,dz]=directions[i];
      const wasWet=prior[i];
      prior[i]=waterAt(x+dx*range,z+dz*range)!==undefined;
      if(!prior[i]||wasWet) continue;
      let dry=(sample-1)*step,wet=range;
      for(let pass=0;pass<6;pass++) {
        const middle=(dry+wet)/2;
        if(waterAt(x+dx*middle,z+dz*middle)===undefined) dry=middle;
        else wet=middle;
      }
      for(const [inside,margin] of [[10,1.5],[7,.8],[4,.6],[2.5,.5],[1.6,.4],[1,.4],[.55,.4]]) {
        const tx=x+dx*(wet+inside),tz=z+dz*(wet+inside);
        const y=waterAt(tx,tz);
        if(y===undefined||!marginChecks.every(([a,b])=>{
          const level=waterAt(tx+a*margin,tz+b*margin);
          return level!==undefined&&Math.abs(level-y)<.35;
        })) continue;
        if(!clear(tx,y,tz)) continue;
        let continuous=true;
        for(let offset=1;offset<inside;offset+=1) {
          const level=waterAt(x+dx*(wet+offset),z+dz*(wet+offset));
          if(level===undefined||Math.abs(level-y)>=.35) {continuous=false;break;}
        }
        if(!continuous) continue;
        candidates.push({x:tx,z:tz,y,shore:wet,inside});
        break;
      }
    }
    for(const point of candidates) {
      if(!fallback||point.inside>fallback.inside||
        (point.inside===fallback.inside&&point.shore<fallback.shore)) fallback=point;
    }
    if(fallback?.inside===10) return fallback;
  }
  return fallback;
}
