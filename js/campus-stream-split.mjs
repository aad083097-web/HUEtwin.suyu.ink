// 建筑区块流式拆分的「切不切」判定。
//
// 拆分的做法是：主包里给每块几何留一份**简化替身**，相机走近再把明细换上去。
// 所以能被拆的前提是「简化后不穿帮、也不影响走位」。下面三类必须原样留在主包：
//
//   1. 参与碰撞 / 站立判定的平整面 —— 地面、铺装、道路、台阶、栈道、桥、护岸。
//      物理碰撞是从主包几何建的（campusPhysics 用 Rapier trimesh），一旦被简化，
//      人就会浮空、陷落或撞墙提前几十厘米。栈道尤其敏感（这版模型刚修过贴地）。
//   2. 本身就是薄片或渐变的东西 —— 水面、草坪、标线、贴花。简化后要么破洞，
//      要么边缘抖动，而且它们本来就不占多少三角形。
//   3. 体量太小的构件 —— 灯杆、路牌、垃圾桶。切出来省不下体积，反而多一次请求。
//
// 其余（楼体、墙面、幕墙、玻璃、屋顶、基座、栏杆、雨棚…）都走简化替身。

// 平整地面 / 交通面 / 涉水构筑物：一律不简化。
const FLAT_SURFACE = /地[面砖形毯]|铺装|铺面|道路|路网|步道|人行道|盲道|广场|硬化|场地|台地|停车|球场|篮球|排球|网球|羽毛|乒乓|跑道|看台|草[坪坡地带面]|土坡|护岸|岸坡|景观|水面|湖|栈道|栈桥|桥|亲水|码头|boardwalk|木平台|台阶|踏步|楼梯|坐阶|侧石|路缘|水沟|排水|井盖|树池|种植池|landscape|site_base|road|paving|turf|ground|terrain|water/i;

// 立体植被：树冠、绿篱这类简化后会变成一团糊，而且有独立的 LOD 体系。
const VEGETATION = /树冠|树[枝叶干]|竹叶|竹秆|绿篱|灌木|花[丛瓣卉]|藤|草叶|grove|hedge|leaf|foliage/i;

// 贴花、标线、贴面小件：薄的、平铺在别的东西上的，简化没意义。
// 注意别把「窗框 / 窗台 / 百叶」当贴花 —— 它们是立面构件，有厚度、面积大
// （这套模型里「补齐窗间百叶片」一项就 35 万三角），该切出去。
const DECAL = /车位标线|车道黄|道路黄色虚线|斑马线|接缝|压缝|盲道凸|过街标线|踏步鼻口|球场线|雪|灯泡|国旗|校旗|校名字符|标牌文字/i;

// 材质名里的「这就是地面」信号（CG / MG 那两套只有 CG · grass / CG · paving 这种通用名）。
const FLAT_MATERIAL = /paving|asphalt|road|sidewalk|ground|terrain|turf|grass|lawn|water|lake/i;

// 一律不许动的：踩上去的地方。碰撞体是从主包几何来的，差几厘米人就浮空。
const UNTOUCHABLE = /栈道|栈桥|桥|亲水|码头|平台|台阶|踏步|楼梯|坐阶|坡道|盲道|水面|湖面|水面|boardwalk|deck|bridge|stair|water/i;

/**
 * 这块几何能不能切成「主包简化替身 + 近景明细」。
 *
 * @param {string} name 网格 / 节点名
 * @param {string[]} materialNames 该图元用到的材质名
 * @param {number} triangles 三角形数
 * @param {{minTriangles?: number}} [options]
 */
export function isStreamableBuilding(name = '', materialNames = [], triangles = 0, options = {}) {
  const { minTriangles = 800 } = options;
  // 太小：切开只是把一次请求换成几十次，净亏。
  if (!(triangles >= minTriangles)) return false;
  if (FLAT_SURFACE.test(name) || VEGETATION.test(name) || DECAL.test(name)) return false;
  // 名字没给出语义时，退回看材质：拷了铺装/草地的材质就不是楼。
  if (materialNames.some(material => material && FLAT_MATERIAL.test(material))) return false;
  return true;
}

export { FLAT_SURFACE, VEGETATION, DECAL };

// 主包里「不切块、但可以稍微降精度」的那部分。
// 只有成片地形吃得消：它本来就是连续曲面，简化后表面偏几厘米，草叶实例还会盖住。
// 道路、铺装、路缘一律不动 —— 它们有拼缝和台阶高差，简化后会开口子。
const TERRAIN_SOFT = /草[坪坡地带面]|土坡|护岸|岸坡|景观|缓坡|缓丘|绿地|地形|landscape|terrain|ground|turf|grass/i;

/**
 * 留在主包的几何按什么比例简化（1 = 一点都不动）。
 * @param {string} name
 * @param {string[]} materialNames
 * @param {number} triangles
 * @param {number} [ratio] 地形简化比例，默认 0.45
 */
export function softenRatio(name = '', materialNames = [], triangles = 0, ratio = .45) {
  if (UNTOUCHABLE.test(name) || DECAL.test(name)) return 1;
  if (!(triangles >= 3000)) return 1;   // 小件简化省不了几个字节，还容易缺胳膊
  const terrain = TERRAIN_SOFT.test(name)
    || materialNames.some(material => material && /grass|turf|terrain|ground/i.test(material));
  return terrain ? ratio : 1;
}
