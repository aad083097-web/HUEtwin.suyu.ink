// 「这块面算不算草坪」的判定。单独一个文件，不 import three —— 单测可以直接跑。
//
// 为什么需要它：老模型给草坪材质挂了 IS_LAWN，靠材质标记就能认；
// CG / MG 两套复修模型只有 33 个通用材质（CG · grass / CG · turf / MG · grass…），
// 没有 IS_LAWN，于是草叶实例找不到草坪面 —— 草坪上只剩模型自带贴图，
// 看着就是「草没铺满、没跟地砖对齐」。这里补一条按名字认的口径。
const LAWN_NAME = /草坪|草地|草皮|草坡|草带|种植池|绿篱底|^积雪(?:\s+\d+)?$|\b(?:grass|lawn|turf|meadow)\b/i;
// 立体植被，不是可种植的地被
const NOT_LAWN = /树冠|竹叶|竹秆|灌木|花丛|花瓣|芦苇/i;
// 硬地：名字里带这些的一律不当草坪（「绿地硬化路」「球场绿色」都栽在这儿）
const HARD_SURFACE = /硬化|沥青|铺装|地砖|停车|球场|篮球|排球|网球|羽毛球|乒乓|跑道|看台|水泥|砂石|土路|盲道|栈道/;
// 但「名字里明说是草」的场地（草球场、草坡）要放行，除非它同时是硬化/铺装
const GRASS_WORD = /草/;

/** meshName：网格名（形如 `根id__构件名`）；materialName：材质名。两个都看，材质名优先。 */
export const looksLawn = (meshName = '', materialName = '') => {
  if (NOT_LAWN.test(meshName) || NOT_LAWN.test(materialName)) return false;
  if (HARD_SURFACE.test(meshName) && !GRASS_WORD.test(meshName)) return false;
  return LAWN_NAME.test(materialName) || LAWN_NAME.test(meshName);
};
