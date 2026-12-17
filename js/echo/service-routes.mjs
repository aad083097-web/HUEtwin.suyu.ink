import { STORY_SITES } from './world.mjs';
import { campusPath } from './route-worker.js';
import { SHUTTLE_MAIN, SHUTTLE_ALT, SHUTTLE_STOPS } from './shuttle-loop.mjs';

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
const STOP_SECONDS = 1;
const TRANSIT_SPEED_SCALE = 1.5;
export const HUBS = {
  dispatch:{ place:'gate', label:'接驳站牌', x:0, z:419, bearing:180 },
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
    const cruise=8*TRANSIT_SPEED_SCALE;
    const target=Math.max(.5,Math.min(cruise/(1+corner*.019),Math.sqrt(5*remaining),cruise/(1+Math.abs(turn)*.038)));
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

/* ── 环线接驳：主线（近路）+ 绕行线，双向循环 ───────────────────────── */
function prepareLoop(points) {
  const lengths=[0];
  for(let i=1;i<points.length;i++) lengths.push(lengths.at(-1)+distance(points[i-1],points[i]));
  lengths.push(lengths.at(-1)+distance(points.at(-1),points[0]));
  return {points,lengths,total:lengths.at(-1)};
}
const TRACKS={main:prepareLoop(SHUTTLE_MAIN),alt:prepareLoop(SHUTTLE_ALT)};
const LANE=2.1;

function sampleAt(track,meters) {
  const total=track.total;
  const m=((meters%total)+total)%total;
  let low=1,high=track.lengths.length-1;
  while(low<high){
    const mid=(low+high)>>1;
    if(track.lengths[mid]<m) low=mid+1; else high=mid;
  }
  const start=track.lengths[low-1];
  return blend(track.points[low-1],track.points[low%track.points.length],(m-start)/(track.lengths[low]-start||1));
}
function tangentAt(track,meters) {
  const a=sampleAt(track,meters-1.5),b=sampleAt(track,meters+1.5);
  return [b[0]-a[0],b[1]-a[1]];
}
function laneShift(track,meters,dir) {
  const t=tangentAt(track,meters),len=Math.hypot(t[0],t[1])||1;
  return [-t[1]/len*LANE*dir,t[0]/len*LANE*dir];
}

export function createLoopTransit(route='main',{offset=0,direction=1}={}) {
  const track=TRACKS[route]||TRACKS.main;
  const dir=direction<0?-1:1;
  const total=track.total;
  let progress=((offset%total)+total)%total;
  let speed=0,steering=0,dwell=0,armed=true,lastStop=0;
  const first=sampleAt(track,progress);
  const shift=laneShift(track,progress,dir);
  const position={x:first[0]+shift[0],z:first[1]+shift[1],bearing:heading(first,sampleAt(track,progress+dir*6))};

  const mileOf=stop=>route==='alt'?(stop.altMile??stop.mile):stop.mile;
  function gapTo(stop,from) {
    const mile=mileOf(stop);
    return dir>0 ? ((mile-from)%total+total)%total : ((from-mile)%total+total)%total;
  }
  function nextStopAhead(from) {
    let best,bestGap=Infinity;
    SHUTTLE_STOPS.forEach((stop,index)=>{
      const gap=gapTo(stop,from);
      if(gap>(armed ? 1e-6 : 4)&&gap<bestGap) {bestGap=gap;best={index,gap,stop};}
    });
    return best;
  }
  function advance(dt,blocked=false) {
    if(dwell>0) {steering=0;dwell=Math.max(0,dwell-dt);return;}
    if(blocked) {speed=0;return;}
    const preview=Math.min(7,2+speed*.4);
    const here=sampleAt(track,progress),ahead=sampleAt(track,progress+dir*preview),far=sampleAt(track,progress+dir*(preview+7));
    const desired=heading(here,ahead);
    const turn=angleDelta(position.bearing,desired);
    steering=Math.max(-.5,Math.min(.5,turn*.025));
    const corner=Math.abs(angleDelta(desired,heading(ahead,far)));
    const next=nextStopAhead(progress);
    const brake=next?Math.min(1,Math.max(.12,(next.gap-7)/28)):1;
    const cruise=9*TRANSIT_SPEED_SCALE;
    const target=Math.max(.5,Math.min(cruise/(1+corner*.02),cruise*brake,cruise/(1+Math.abs(turn)*.04)));
    speed+=Math.max(-5*dt,Math.min(2.6*dt,target-speed));
    position.bearing+=Math.max(-70*dt,Math.min(70*dt,turn*(1-Math.exp(-dt*6))));
    const moved=Math.max(0,speed)*dt;
    const before=progress;
    progress=((progress+dir*moved)%total+total)%total;
    if(armed) {
      for(let i=0;i<SHUTTLE_STOPS.length;i++) {
        const gap=gapTo(SHUTTLE_STOPS[i],before);
        if(gap<=moved+1e-6) {
          progress=mileOf(SHUTTLE_STOPS[i]);speed=0;dwell=STOP_SECONDS;lastStop=i;armed=false;break;
        }
      }
    } else {
      let nearest=Infinity;
      for(const stop of SHUTTLE_STOPS) {
        const raw=Math.abs(progress-mileOf(stop));
        nearest=Math.min(nearest,Math.min(raw,total-raw));
      }
      if(nearest>12) armed=true;
    }
    const point=sampleAt(track,progress),shift=laneShift(track,progress,dir);
    position.x=point[0]+shift[0];position.z=point[1]+shift[1];
  }
  return {
    position,advance,route,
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

// 10 辆：6 辆走主线（3 正 3 反），4 辆走绕行线（2 正 2 反）
export function createLoopFleet(count=10) {
  const mainCount=Math.round(count*.6), altCount=count-mainCount;
  const fleet=[];
  const spawn=(route,total,dirs,phase=0)=>{
    const forward=dirs>>1||1,backward=dirs-forward;
    for(let i=0;i<forward;i++) fleet.push(createLoopTransit(route,{offset:phase+total/forward*i,direction:1}));
    for(let i=0;i<backward;i++) fleet.push(createLoopTransit(route,{offset:phase+total/backward*(i+.5),direction:-1}));
  };
  spawn('main',TRACKS.main.total,mainCount,0);
  spawn('alt',TRACKS.alt.total,altCount,TRACKS.main.total*.18);
  return fleet;
}

// 站点站牌立在环线路侧，车只在线上的车位停靠，不拐进站台
export function loopStopPoints() {
  return SHUTTLE_STOPS.map(stop=>{
    const track=TRACKS.main,p=sampleAt(track,stop.mile),t=tangentAt(track,stop.mile);
    const len=Math.hypot(t[0],t[1])||1;
    return {
      id:stop.id,name:stop.name,
      x:p[0]-t[1]/len*4.6,z:p[1]+t[0]/len*4.6,
      bearing:heading(p,[p[0]+t[0],p[1]+t[1]]),
    };
  });
}
