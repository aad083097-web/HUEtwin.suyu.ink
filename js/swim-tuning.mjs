export const SWIM_START_DEPTH=.48;
export const SWIM_STAND_DEPTH=.37;
const SWIM_FLOAT_DEPTH=.82;
export const WADE_SPEED=3.35;
export const WADE_JUMP_SPEED=4.5;
export const SWIM_SPEED=3.2;
export const SWIM_SPRINT_SPEED=4.1;

export function swimBlend(depth,swimming) {
  if(!swimming) return 0;
  const t=Math.max(0,Math.min(1,(depth-SWIM_STAND_DEPTH)/(SWIM_FLOAT_DEPTH-SWIM_STAND_DEPTH)));
  return t*t*(3-2*t);
}
