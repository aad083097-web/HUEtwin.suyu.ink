// 画质档的材质/贴图降级：
//   流畅   ：全部 Standard → Lambert（水面、玻璃、透明特效 Shader 除外）
//   均衡   ：树、草、远景地形、路面 → Lambert，近处建筑保留 Standard
//   高/电影：全部 Standard
// 只在加载完或切档时执行（不逐帧替换），流式加载进来的分区也要套同一规则。
import * as THREE from 'three';

// 这些材质是水面/玻璃/特效，Lambert 无法表达，任何档位都保留原样。
const KEEP_DEFINES = ['IS_WATER', 'IS_WINDOW_GLASS', 'IS_FLOOR_GLASS', 'IS_CIVIC_GLASS', 'IS_RESIDENTIAL_GLASS'];
// 均衡档换 Lambert 的类别：树、草、远景地形、路面。
const VEG_ROAD_DEFINES = [
  'IS_VEG', 'IS_FOLIAGE', 'IS_GRASS', 'IS_LAWN', 'IS_BARK', 'IS_TREE_IMPOSTOR', 'PN_GROUND', 'PN_MIXED_GROUND',
  'IS_ASPHALT', 'IS_PAVING', 'IS_COBBLESTONE', 'IS_PLAZA',
];

/** 纯规则：某个标准材质在指定档位下应该用哪种材质。返回 'lambert' | 'standard' | 'keep'。 */
export function materialTierFor(material, tier) {
  if (!material || !material.isMeshStandardMaterial) return 'keep';
  const defines = material.defines || {};
  if (KEEP_DEFINES.some(key => defines[key] !== undefined)) return 'keep';
  if (material.transparent) return 'keep';
  if (tier.materials === 'standard') return 'standard';
  if (tier.materials === 'lambert-all') return 'lambert';
  if (tier.materials === 'lambert-veg') {
    if (VEG_ROAD_DEFINES.some(key => defines[key] !== undefined)) return 'lambert';
  }
  return 'standard';
}

const toLambert = new WeakMap();     // Standard 原件 → 缓存的 Lambert
const lambertSource = new WeakMap(); // Lambert → 对应 Standard 原件

function convertToLambert(src) {
  const cached = toLambert.get(src);
  if (cached) return cached;
  const lam = new THREE.MeshLambertMaterial();
  lam.name = src.name;
  for (const key of [
    'color', 'map', 'emissive', 'emissiveMap', 'emissiveIntensity',
    'vertexColors', 'side', 'shadowSide', 'transparent', 'opacity',
    'alphaTest', 'alphaHash', 'alphaMap', 'depthTest', 'depthWrite', 'depthFunc',
    'fog', 'toneMapped', 'blending', 'premultipliedAlpha', 'polygonOffset',
    'polygonOffsetFactor', 'polygonOffsetUnits', 'dithering', 'flatShading', 'visible',
  ]) {
    if (src[key] !== undefined) lam[key] = src[key];
  }
  // 法线/凹凸/环境遮蔽贴图是 Lambert 降级的核心收益：直接不复制（保持 null）。
  lam.defines = { ...(src.defines || {}), FX_LAMBERT: '' };
  lam.userData = src.userData;   // 共享 fxPatched 与 lowCostSaved
  lam.onBeforeCompile = src.onBeforeCompile;
  lam.customProgramCacheKey = src.customProgramCacheKey;
  lam.userData.fxLambert = lam;
  lam.needsUpdate = true;
  toLambert.set(src, lam);
  lambertSource.set(lam, src);
  return lam;
}

/** 遍历 root 下的网格材质，按档位在 Standard 与 Lambert 之间切换。返回切换数量。 */
export function applyMaterialTier(root, tier) {
  if (!root || !tier) return 0;
  let changed = 0;
  const swap = material => {
    if (lambertSource.has(material)) {
      const source = lambertSource.get(material);
      return materialTierFor(source, tier) === 'lambert' ? material : source;
    }
    return materialTierFor(material, tier) === 'lambert' ? convertToLambert(material) : material;
  };
  const swapped = new Map();
  const resolve = material => {
    if (!material || !material.isMaterial) return material;
    if (swapped.has(material)) return swapped.get(material);
    const next = swap(material);
    swapped.set(material, next);
    if (next !== material) changed++;
    return next;
  };
  root.traverse?.(object => {
    if (!object.isMesh && !object.isPoints && !object.isLine) return;
    if (Array.isArray(object.material)) {
      const next = object.material.map(resolve);
      if (next.some((m, i) => m !== object.material[i])) object.material = next;
    } else if (object.material) {
      const next = resolve(object.material);
      if (next !== object.material) object.material = next;
    }
  });
  return changed;
}

/** 贴图各向异性过滤按档位统一设置（1 / 2 / 4 / 4）。只在值变化时标记重传。 */
export function applyAnisotropy(root, anisotropy) {
  const seen = new Set();
  root?.traverse?.(object => {
    const material = object.material;
    if (!material) return;
    for (const m of Array.isArray(material) ? material : [material]) {
      if (!m) continue;
      for (const key of Object.keys(m)) {
        const texture = m[key];
        if (!texture || !texture.isTexture || seen.has(texture)) continue;
        seen.add(texture);
        if (texture.anisotropy === anisotropy) continue;
        texture.anisotropy = anisotropy;
        texture.needsUpdate = true;
      }
    }
  });
}
