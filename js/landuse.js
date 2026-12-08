// 校外的土地利用分布（纯 JS，地形配色和建筑摆放共用，保证颜色和房子对得上）。
// 方位：+x 东，-z 北，+z 南。校园在原点附近（约 ±500 × ±390 单位）。1 单位 ≈ 1.74 米。
// 现在：西边的市区高楼、南边的村子全部撤掉；东边是海（terrain.js 的 coastX 决定海岸线）；北边留一个小村。
import { smooth, fbm } from './noise.js';

export const CITY = { x: -5000, z: 300, rx: 3600, rz: 5600 };
export const VILLAGES = [
  { x: -500, z: -3100, rx: 105, rz: 75 },                                // 北边唯一保留的小村
];

// 市区已移除：恒返回 0，地形不再刷成灰色、city.js 也不会再摆楼
export function cityK() { return 0; }

export function villageK(x, z, v) {
  const e = 1 - Math.hypot((x - v.x) / v.rx, (z - v.z) / v.rz) + (fbm(x / 120 + 2, z / 120 - 8, 3) - 0.5) * 0.5;
  return smooth(e, 0.05, 0.4);
}

export function anyVillageK(x, z) {
  let k = 0;
  for (const v of VILLAGES) k = Math.max(k, villageK(x, z, v));
  return k;
}

/** 麦田占比：校园东、南、北都是；西边（市区方向）换成杂色农田 */
export function wheatK(x, z) {
  return smooth(x, -3200, -900) * (1 - cityK(x, z)) * (1 - anyVillageK(x, z));
}
