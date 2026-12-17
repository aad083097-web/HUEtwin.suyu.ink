import {SHUTTLE_MAIN as road} from './echo/shuttle-loop.mjs';
export const speed=11.5;
const distances=[0];
for(let i=0;i<road.length;i++){
  const [x,z]=road[i],[a,b]=road[(i+1)%road.length];
  distances.push(distances[i]+Math.hypot(a-x,b-z));
}
export const length=distances.at(-1);
export const sections=[
  ['grass',330],['trees',660],['mirror',840],['waves',1020],['lamps',1450],
  ['shadow',1900],['post',2340],['buildings',2780],['actors',3210],['floor',length]
];
export function point(m){
  const d=(m%length+length)%length;
  let lo=0,hi=road.length;
  while(hi-lo>1){
    const mid=(lo+hi)>>1;
    if(distances[mid]<=d)lo=mid;else hi=mid;
  }
  const [x,z]=road[lo],[a,b]=road[hi%road.length],u=(d-distances[lo])/(distances[hi]-distances[lo]);
  return [x+(a-x)*u,z+(b-z)*u];
}
export function pose(m){
  const [x,z]=point(m),[a,b]=point(m-4),[c,d]=point(m+8);
  const angle=Math.atan2(d-b,c-a);
  // Look right towards the lake on the north shore, easing into and out of the turn.
  const u=Math.max(0,Math.min(1,(m-630)/85,(1060-m)/85));
  const yaw=angle+1.08*u*u*(3-2*u);
  return [x-2.1*Math.sin(angle),z+2.1*Math.cos(angle),Math.cos(yaw),Math.sin(yaw)];
}
