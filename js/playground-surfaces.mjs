// 第一操场（西）和第三操场（东）中间的球场/草坪：地面仍是草坪贴图，但不长 3D 草叶。
// 只认这两个操场自己的中间地面，别的地方同名的「草坪深色 / 球场绿色」（体育中心、篮球场、停车场等）照常。
const PLAYGROUND_INFIELD = /^(第一操场|第三操场)__(草坪深色|球场绿色)$/;

export function isPlaygroundInfieldName(name) {
  return PLAYGROUND_INFIELD.test(name || '');
}

export function isPlaygroundInfieldMesh(mesh) {
  return isPlaygroundInfieldName(mesh?.userData?.name || mesh?.name);
}
