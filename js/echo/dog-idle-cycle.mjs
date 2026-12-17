// 小狗待机循环的时间表：一个动作完整做 N 遍 → 站定休息 → 再随机换下一个动作。
// 抽成不依赖 three 的小模块，方便 node 直接单测（three 只能在浏览器里跑）。

export const IDLE_LOOPS=3;           // 一个待机动作完整重复的遍数
export const IDLE_REST_MS=3000;      // 这个动作做完后站定休息的时长
export const IDLE_FALLBACK_MS=1200;  // 拿不到片段时长时的兜底（约等于最短待机片段的一半）

export function idleSchedule(clipMs,{loops=IDLE_LOOPS,restMs=IDLE_REST_MS}={}) {
  const loop=Number.isFinite(clipMs)&&clipMs>0?clipMs:IDLE_FALLBACK_MS;
  const repeat=Math.max(1,Math.round(Number.isFinite(loops)?loops:IDLE_LOOPS));
  const actionMs=loop*repeat;
  return {loop,loops:repeat,actionMs,restMs,cycleMs:actionMs+restMs};
}
