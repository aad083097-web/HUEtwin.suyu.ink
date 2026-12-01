// Stretch the trunk below the crown first, then lift the entire canopy by the
// same amount. The geometry stays rooted and keeps its original crown width.
export const TREE_CROWN_LIFT = 1;

export function liftTreeCanopy(geometry, crownBase, lift, trunkVertices = Infinity) {
  const position = geometry.attributes.position;
  for (let i=0; i<position.count; i++) {
    const y=position.getY(i);
    const amount=i<trunkVertices ? Math.min(1,Math.max(0,y/crownBase)) : 1;
    position.setY(i,y+lift*amount);
  }
  position.needsUpdate=true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}
