const RANGE = 12;
const CELL = RANGE;

function smooth(value,min,max) {
  const t = Math.max(0,Math.min(1,(value-min)/(max-min)));
  return t*t*(3-2*t);
}

export function createForestAudibility(rows, shrubType) {
  const cells = new Map();
  const cellKey = (x,z) => x + ':' + z;
  for (const [x,z,,,height,type] of rows) {
    if (type === shrubType || height < 2.5) continue;
    const key = cellKey(Math.floor(x/CELL),Math.floor(z/CELL));
    if (!cells.has(key)) cells.set(key,[]);
    cells.get(key).push([x,z]);
  }

  return (x,z) => {
    let strength=0, directionX=0, directionZ=0;
    const cx=Math.floor(x/CELL), cz=Math.floor(z/CELL);
    for (let i=cx-1; i<=cx+1; i++) {
      for (let j=cz-1; j<=cz+1; j++) {
        for (const [tx,tz] of cells.get(cellKey(i,j)) ?? []) {
          const dx=tx-x, dz=tz-z, distance=Math.hypot(dx,dz);
          const weight=1-smooth(distance,3,RANGE);
          strength+=weight;
          directionX+=dx/Math.max(.25,distance)*weight;
          directionZ+=dz/Math.max(.25,distance)*weight;
        }
      }
    }
    if (strength<=2.05) return 0;
    const surround=1-Math.hypot(directionX,directionZ)/strength;
    return smooth(strength,2.05,4.4)*smooth(surround,.31,.74);
  };
}

const GRASS_SAMPLES=[[1,0],[-1,0],[0,1],[0,-1],[.707,.707],[-.707,.707],[.707,-.707],[-.707,-.707]];
export function nearbyGrass(x,z,isGrass) {
  if (isGrass(x,z)) return 1;
  for (const radius of [1.25,2.35,3.45]) {
    if (GRASS_SAMPLES.some(([dx,dz])=>isGrass(x+dx*radius,z+dz*radius))) {
      return 1-smooth(radius,0,3.6);
    }
  }
  return 0;
}

export function wildlifeLevels(sunElevation,summer,rain,forest,grass) {
  return [
    smooth(sunElevation,0,9)*forest*(1-rain*.85),
    smooth(-sunElevation,1,8)*summer*grass*(1-rain*.94),
  ];
}
