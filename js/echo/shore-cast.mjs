export const CAST_SECONDS=.82;
export const RETRIEVE_SECONDS=1.25;

const directions=Array.from({length:16},(_,i)=>[
  Math.cos(i*Math.PI/8),Math.sin(i*Math.PI/8),
]);

export function findShoreCast(x,z,waterAt) {
  if (waterAt(x,z)!==undefined) return null;
  const searched=new Set();
  for(let range=2;range<=30;range+=2) {
    const candidates=[];
    for(const [i,[dx,dz]] of directions.entries()) {
      if(searched.has(i)||waterAt(x+dx*range,z+dz*range)===undefined) continue;
      searched.add(i);
      let dry=range-2,wet=range;
      for(let pass=0;pass<6;pass++) {
        const middle=(dry+wet)/2;
        if(waterAt(x+dx*middle,z+dz*middle)===undefined) dry=middle;
        else wet=middle;
      }
      const tx=x+dx*(wet+2.5),tz=z+dz*(wet+2.5);
      const y=waterAt(tx,tz);
      if(y===undefined||!directions.every(([a,b])=>waterAt(tx+a*2,tz+b*2)!==undefined)) continue;
      candidates.push({x:tx,z:tz,y,shore:wet});
    }
    if(candidates.length) return candidates.reduce((best,point)=>point.shore<best.shore?point:best);
  }
  return null;
}
