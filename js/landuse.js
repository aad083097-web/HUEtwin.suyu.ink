// 校外的土地利用分布（纯 JS，地形配色和建筑摆放共用，保证颜色和房子对得上）。
// 方位：+x 东，-z 北，+z 南。校园在原点附近（约 ±500 × ±390 单位）。1 单位 ≈ 1.74 米。
// 西：邯郸市区 + 再往西的太行山；南：一个村，再往南是麦田；东：麦田；北：麦田，点缀几个小村。
import { smooth, fbm } from './noise.js';

export const CITY = { x: -5000, z: 300, rx: 3600, rz: 5600 };            // 市区：东缘距校园约 1.6 公里
export const VILLAGES = [
  { x: 90, z: 950, rx: 300, rz: 190 },                                   // 南边的村子（校园南墙外约 300 米）
  { x: 3300, z: -500, rx: 95, rz: 70 }, { x: -500, z: -3100, rx: 105, rz: 75 }, { x: 5400, z: 2500, rx: 115, rz: 80 },
];

export function cityK(x, z) {
  const e = 1 - Math.hypot((x - CITY.x) / CITY.rx, (z - CITY.z) / CITY.rz) + (fbm(x / 1800 + 5, z / 1800 - 3, 3) - 0.5) * 0.55;
  return smooth(e, 0.04, 0.5);
}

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
