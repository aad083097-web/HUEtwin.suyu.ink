import { STORY_SITES } from './world.mjs';
import { campusPath } from './route-worker.js';
import { SHUTTLE_LOOP, SHUTTLE_STOPS } from './shuttle-loop.mjs';

export const STOPS = [
  { id:'gate', name:'南门站', x:-20, z:520 },
  { id:'library', name:'图书馆站', x:104, z:316 },
  { id:'lake', name:'精工湖站', x:-64, z:-24 },
  { id:'j01', name:'教学楼站', x:-180, z:152 },
  { id:'stadium', name:'体育中心站', x:-408, z:448 },
];
const VIA = [
  [{x:104,z:412}],
  [{x:88,z:-32}],
  [],
  [],
  [{x:-424,z:600},{x:-264,z:600},{x:-264,z:544}],
];

export function planShuttleRoutes(grid) {
  return STOPS.map((start,index)=>{
    const points=[start,...VIA[index],STOPS[(index+1)%STOPS.length]];
    const legs=points.slice(1).map((end,j)=>campusPath(grid,points[j],end,true));
    if (legs.some(leg=>!leg)) return null;
    return {points:legs.flatMap(leg=>leg.points),distance:legs.reduce((sum,leg)=>sum+leg.distance,0)};
  });
}
const STOP_SECONDS = 7;
export const HUBS = {
  dispatch:{ place:'gate', label:'接驳站台', x:-15, z:518, bearing:180, marker:'shuttle' },
  archive:{ place:'library', label:'声音档案桌', x:-12, z:279, bearing:180, marker:'archive' },
  lake:{ place:'lake', label:'湖畔观察点', x:-36, z:-48, bearing:180, marker:'record' },
  stadium:{ place:'stadium', label:'操场声音点', x:-474, z:463, bearing:275, marker:'record' },
  workshop:{ place:'j01', label:'器材工坊', x:-185, z:136, bearing:180, marker:'cart' },
  delivery:{ place:'library', label:'器材收货点', ...STORY_SITES.libraryDelivery, bearing:180, marker:'cargo' },
};

const distance=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
const blend=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const angleDelta=(a,b)=>((b-a+180)%360+360)%360-180;
const heading=(a,b)=>Math.atan2(b[0]-a[0],a[1]-b[1])*180/Math.PI;

function traversable(grid,p) {
  if (!grid) return true;
  const x=Math.round((p[0]-grid.x)/grid.step),z=Math.round((p[1]-grid.z)/grid.step);
  return x>=0&&x<grid.width&&z>=0&&z<grid.height&&Boolean(grid.cells[z*grid.width+x]);
}
function lineClear(a,b,grid) {
  const samples=Math.ceil(distance(a,b)/1.25);
  for(let i=1;i<samples;i++) if(!traversable(grid,blend(a,b,i/samples))) return false;
  return true;
}
function offsetFromLine(a,b,p) {
  const dx=b[0]-a[0],dz=b[1]-a[1];
  const t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/(dx*dx+dz*dz||1)));
  return distance(blend(a,b,t),p);
}

export function smoothShuttlePath(route,grid) {
  const unique=route.filter((p,i)=>!i||distance(p,route[i-1])>.05);
  if(unique.length<3) return unique;
  const backbone=[unique[0]];
  for(let start=0;start<unique.length-1;) {
    let end=start+1;
    for(let i=start+2;i<Math.min(start+9,unique.length);i++) {
      if(unique.slice(start+1,i).every(p=>offsetFromLine(unique[start],unique[i],p)<=3.2)&&
         lineClear(unique[start],unique[i],grid)) end=i;
    }
    backbone.push(unique[end]);start=end;
  }
  const path=[backbone[0]];
  for(let i=1;i<backbone.length-1;i++) {
    const a=backbone[i-1],b=backbone[i],c=backbone[i+1];
    const before=distance(a,b),after=distance(b,c);
    const cut=Math.min(16,before*.42,after*.42);
    let arc;
    for(const radius of [cut,cut*.65,cut*.35]) {
      if(radius<.30) break;
      const start=blend(b,a,radius/before),end=blend(b,c,radius/after);
      const samples=Math.max(6,Math.ceil(radius*2));
      const candidate=Array.from({length:samples+1},(_,j)=>{
        const t=j/samples;
        return blend(blend(start,b,t),blend(b,end,t),t);
      });
      if(candidate.every(p=>traversable(grid,p))) {arc=candidate;break;}
    }
    path.push(...(arc||[b]));
  }
  path.push(backbone.at(-1));
  return path;
}

function prepareTracks(routes,grid) {
  return routes.map(route=>{
    const points=smoothShuttlePath(route,grid);
    const lengths=[0];
    for(let i=1;i<points.length;i++) lengths.push(lengths.at(-1)+distance(points[i-1],points[i]));
    return {points,lengths,total:lengths.at(-1)};
  });
}
export function createTransit(routes,grid,{firstLeg=0,paths=prepareTracks(routes,grid)}={}) {
  let leg=firstLeg,progress=0,dwell=STOP_SECONDS,speed=0,steering=0;
  const first=paths[leg].points[0];
  const position={x:first[0],z:first[1],bearing:heading(first,at(paths[leg],5))};
  function at(path,meters) {
    if(meters>=path.total) return path.points.at(-1);
    let low=1,high=path.lengths.length-1;
    while(low<high){
      const mid=(low+high)>>1;
      if(path.lengths[mid]<meters) low=mid+1;
      else high=mid;
    }
    const start=path.lengths[low-1];
    return blend(path.points[low-1],path.points[low],(meters-start)/(path.lengths[low]-start||1));
  }
  function advance(dt,blocked=false) {
    if(dwell>0) {steering=0;dwell=Math.max(0,dwell-dt);return;}
    if(blocked) {speed=0;return;}
    const path=paths[leg],remaining=path.total-progress;
    const now=at(path,progress),peek=at(path,progress+Math.min(4,2+speed*.24));
    const settled=at(path,progress+7),desired=heading(now,peek);
    const turn=angleDelta(position.bearing,desired);
    steering=Math.max(-.5,Math.min(.5,turn*.025));
    const corner=distance(peek,settled)>.05?Math.abs(angleDelta(desired,heading(peek,settled))):0;
    const target=Math.max(.5,Math.min(8/(1+corner*.019),Math.sqrt(5*remaining),8/(1+Math.abs(turn)*.038)));
    speed+=Math.max(-4*dt,Math.min(2.3*dt,target-speed));
    position.bearing+=Math.max(-62*dt,Math.min(62*dt,turn*(1-Math.exp(-dt*5.5))));
    progress=Math.min(path.total,progress+Math.max(0,speed)*dt);
    const point=at(path,progress);
    position.x=point[0];position.z=point[1];
    if(progress===path.total) {
      leg=(leg+1)%paths.length;
      progress=0;dwell=STOP_SECONDS;speed=0;
    }
  }
  return {
    position,advance,
    get speed(){return speed;},
    get steering(){return steering;},
    get stopped(){return dwell>0;},
    get remaining(){return Math.ceil(dwell);},
    get stop(){return STOPS[leg];},
    get next(){return STOPS[(leg+1)%STOPS.length];},
  };
}

export function createTransitFleet(routes,grid) {
  const paths=prepareTracks(routes,grid);
  return [0,2,4].map(firstLeg=>createTransit(routes,grid,{firstLeg,paths}));
}

/* ── 环线接驳：沿校园内环路闭合行驶，双向循环 ─────────────────────────── */
const LOOP_LENGTHS=(()=>{
  const lengths=[0];
  for(let i=1;i<SHUTTLE_LOOP.length;i++) lengths.push(lengths.at(-1)+distance(SHUTTLE_LOOP[i-1],SHUTTLE_LOOP[i]));
  lengths.push(lengths.at(-1)+distance(SHUTTLE_LOOP.at(-1),SHUTTLE_LOOP[0]));
  return lengths;
})();
const LOOP_TOTAL=LOOP_LENGTHS.at(-1);
const LANE=2.1;

function loopSample(meters) {
  const total=LOOP_TOTAL;
  const m=((meters%total)+total)%total;
  let low=1,high=LOOP_LENGTHS.length-1;
  while(low<high){
    const mid=(low+high)>>1;
    if(LOOP_LENGTHS[mid]<m) low=mid+1; else high=mid;
  }
  const start=LOOP_LENGTHS[low-1];
  return blend(SHUTTLE_LOOP[low-1],SHUTTLE_LOOP[low%SHUTTLE_LOOP.length],(m-start)/(LOOP_LENGTHS[low]-start||1));
}
function loopTangent(meters) {
  const a=loopSample(meters-1.5),b=loopSample(meters+1.5);
  return [b[0]-a[0],b[1]-a[1]];
}
function laneShift(meters,dir) {
  const t=loopTangent(meters),len=Math.hypot(t[0],t[1])||1;
  return [-t[1]/len*LANE*dir,t[0]/len*LANE*dir];
}

export function createLoopTransit({offset=0,direction=1}={}) {
  const dir=direction<0?-1:1;
  const total=LOOP_TOTAL;
  let progress=((offset%total)+total)%total;
  let speed=0,steering=0,dwell=0,armed=true,lastStop=0;
  const first=loopSample(progress);
  const position={x:first[0],z:first[1],bearing:heading(first,loopSample(progress+dir*6))};

  function gapTo(stop,from) {
    return dir>0 ? ((stop.mile-from)%total+total)%total : ((from-stop.mile)%total+total)%total;
  }
  function nextStopAhead(from) {
    let best,bestGap=Infinity;
    SHUTTLE_STOPS.forEach((stop,index)=>{
      const gap=gapTo(stop,from);
      if(gap>4&&gap<bestGap) {bestGap=gap;best={index,gap,stop};}
    });
    return best;
  }
  function advance(dt,blocked=false) {
    if(dwell>0) {steering=0;dwell=Math.max(0,dwell-dt);return;}
    if(blocked) {speed=0;return;}
    const preview=Math.min(7,2+speed*.4);
    const here=loopSample(progress),ahead=loopSample(progress+dir*preview),far=loopSample(progress+dir*(preview+7));
    const desired=heading(here,ahead);
    const turn=angleDelta(position.bearing,desired);
    steering=Math.max(-.5,Math.min(.5,turn*.025));
    const corner=Math.abs(angleDelta(desired,heading(ahead,far)));
    const next=nextStopAhead(progress);
    const brake=next?Math.min(1,Math.max(.12,(next.gap-7)/28)):1;
    const target=Math.max(.5,Math.min(9/(1+corner*.02),9*brake,9/(1+Math.abs(turn)*.04)));
    speed+=Math.max(-5*dt,Math.min(2.6*dt,target-speed));
    position.bearing+=Math.max(-70*dt,Math.min(70*dt,turn*(1-Math.exp(-dt*6))));
    const moved=Math.max(0,speed)*dt;
    const before=progress;
    progress=((progress+dir*moved)%total+total)%total;
    if(armed) {
      for(let i=0;i<SHUTTLE_STOPS.length;i++) {
        const gap=gapTo(SHUTTLE_STOPS[i],before);
        if(gap<=moved+1e-6) {
          progress=SHUTTLE_STOPS[i].mile;speed=0;dwell=STOP_SECONDS;lastStop=i;armed=false;break;
        }
      }
    } else {
      let nearest=Infinity;
      for(const stop of SHUTTLE_STOPS) {
        const raw=Math.abs(progress-stop.mile);
        nearest=Math.min(nearest,Math.min(raw,total-raw));
      }
      if(nearest>12) armed=true;
    }
    const point=loopSample(progress),shift=laneShift(progress,dir);
    position.x=point[0]+shift[0];position.z=point[1]+shift[1];
  }
  return {
    position,advance,
    get speed(){return speed;},
    get steering(){return steering;},
    get stopped(){return dwell>0;},
    get remaining(){return Math.ceil(dwell);},
    get stop(){return SHUTTLE_STOPS[lastStop];},
    get next(){const n=nextStopAhead(progress);return n?n.stop:SHUTTLE_STOPS[lastStop];},
    get direction(){return dir;},
    get progress(){return progress;},
  };
}

export function createLoopFleet(count=10) {
  const forward=Math.ceil(count/2),backward=count-forward;
  const fleet=[];
  for(let i=0;i<forward;i++) fleet.push(createLoopTransit({offset:LOOP_TOTAL/forward*i,direction:1}));
  for(let i=0;i<backward;i++) fleet.push(createLoopTransit({offset:LOOP_TOTAL/backward*(i+.5),direction:-1}));
  return fleet;
}
