// 操场 / 球场的「场地地面」：地面仍是草坪或塑胶贴图，但不长 3D 草叶，也不该被当成草地下陷。
//
// 这里踩过两个坑：
// 1) glb 里的 mesh 名常常带 group 前缀（first_field_球场绿色、sports_center_蓝色跑道），
//    以前正则写死 ^第一操场__ 开头，前缀一变就整个漏掉 —— 草就长到田径场里去了。
// 2) 场地地面的材质带 paperLawn / IS_LAWN（「草坪深色」），被当成种植面，
//    于是草坪判定照常给它种草。所以判定必须独立于材质，只看是不是场地。
const FIELD_GROUP = /第一操场|第三操场|体育中心|训练场|运动场|球场|操场|体育|sports|training|_field|\bfield\b|court|stadium/i;
// 场地本身的面：草坪深色 / 球场绿色 / 各种跑道 / 铺面
const FIELD_SURFACE = /草坪深色|球场绿色|跑道|铺面|塑胶|硬地|场地/;
// 场地里不是地面的东西（围网、看台、建筑、铺装小路……），照常按原来的逻辑走
const FIELD_SKIP = /围网|栅栏|围栏|钢丝|立柱|横杆|铝板|线脚|建筑|场馆|屋面|屋顶|屋盖|门楣|岗亭|雨棚|小楼|驿站|停车|人行|道路|车行|绿地|树池|花坛|绿篱|标线|台阶|踏步|看台|座席|旗|墙|玻璃|百叶|钢构|桁架|记分/;

const PLAYGROUND_INFIELD = /^(第一操场|第三操场)__(草坪深色|球场绿色)$/;

export function isPlaygroundInfieldName(name) {
  return PLAYGROUND_INFIELD.test(name || '');
}

/** 场地地面（操场/球场/跑道中间那层）：不长草，也不当水面。 */
export function isPlaygroundFieldName(name) {
  const n = (name || '').split(' | ')[0];
  if (!n || !FIELD_GROUP.test(n) || FIELD_SKIP.test(n)) return false;
  return isPlaygroundInfieldName(n) || FIELD_SURFACE.test(n);
}

export function isPlaygroundInfieldMesh(mesh) {
  return isPlaygroundFieldName(mesh?.userData?.name || mesh?.name);
}
