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
export const SCENERY_PRESETS = {
  low:       { lampDetail: 26, grassBands: [12, 25, 5, 13] },
  balanced:  { lampDetail: 38, grassBands: [16, 30, 7, 17] },
  high:      { lampDetail: 52, grassBands: [20, 37, 9, 21] },
  cinematic: { lampDetail: 70, grassBands: [24, 45, 11, 25] },
  uhd:       { lampDetail: 86, grassBands: [28, 53, 13, 29] },
};
