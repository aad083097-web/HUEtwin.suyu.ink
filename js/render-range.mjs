// Expand campus detail bands while keeping distant meshes in cheaper detail levels.
export const CAMPUS_DETAIL_RANGE = 2;

// Keep the current detail level across a small overlap so movement near a boundary
// does not swap the same tree back and forth.
export function treeDetailBand(distanceSquared, nearRadius, middleRadius, current) {
  const near = nearRadius * (current === 0 ? 1.12 : current === undefined ? 1 : .91);
  const middle = middleRadius * (current === 1 ? 1.12 : current === 2 ? .91 : 1);
  return distanceSquared < near ** 2 ? 0 : distanceSquared < middle ** 2 ? 1 : 2;
}
