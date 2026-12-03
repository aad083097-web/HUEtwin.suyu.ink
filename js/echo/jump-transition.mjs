export const STEP_JUMP_SECONDS=6.2;
const beats=[
  {time:.70,height:.36},
  {time:1.90,height:1},
  {time:4.30,height:.57},
  {time:4.91,height:.27},
  {time:5.50,height:.06},
];

export function jumpStyle(random=Math.random) {
  return random()<.5?'smooth':'stepped';
}

function move(time,start,end) {
  const t=Math.min(1,Math.max(0,(time-start)/(end-start)));
  return t*t*(3-2*t);
}

export function steppedJumpFrame(time) {
  let height=0;
  let beat=-1;
  for(const [index,step] of beats.entries()) {
    if(time<step.time) break;
    height=step.height;
    beat=index;
  }
  return {
    height,beat,
    overhead:move(time,0,.62),
    travel:move(time,2.27,4.24),
    handoff:move(time,5.84,STEP_JUMP_SECONDS),
  };
}
