// Expand campus detail bands while keeping distant meshes in cheaper detail levels.
export const CAMPUS_DETAIL_RANGE = 2;

// Keep the current detail level across a small overlap so movement near a boundary
// does not swap the same tree back and forth.
export function treeDetailBand(distanceSquared, nearRadius, middleRadius, current) {
  const near = nearRadius * (current === 0 ? 1.12 : current === undefined ? 1 : .91);
  const middle = middleRadius * (current === 1 ? 1.12 : current === 2 ? .91 : 1);
  return distanceSquared < near ** 2 ? 0 : distanceSquared < middle ** 2 ? 1 : 2;
}


// Rendering grades keep the same scenery. Higher grades retain detail farther
// from the camera. All grades share the same planting points.
// grassBands = [中景起, 中景止, 近景起, 近景止]（水平距离，米）：
//   近景带里是带叶片细节的 3D 草，中景带是简化草，之外才换成远景贴图。
// 原来均衡档只到 30m，站在校园草坪中间往外看，三十米外立刻变成平涂 —
// 这就是「近处有草、抬头一看一大片没铺」的来源。现在最远拉到 44~60m。
export const SCENERY_PRESETS = {
  low:       { lampDetail: 26, grassBands: [16, 32, 6, 15] },
  balanced:  { lampDetail: 38, grassBands: [22, 44, 10, 22] },
  high:      { lampDetail: 52, grassBands: [26, 52, 12, 26] },
  rainnight: { lampDetail: 84, grassBands: [26, 52, 12, 26] },
  anime:     { lampDetail: 60, grassBands: [29, 54, 13, 28] },
  cinematic: { lampDetail: 120, grassBands: [45, 88, 22, 46] },
};
