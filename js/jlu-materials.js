// 从 JLU Campus 原项目移植并压缩的贴图集（CC BY 4.0 / 原素材许可见 assets/jlu/CREDITS.md）
// 被道路、铺装、草地、玻璃与天空着色器共用；所有贴图只加载一次。
import * as THREE from 'three';

const ROOT = new URL('../assets/jlu/', import.meta.url);

const MAP_FILES = {
  uJluAsphalt: ['asphalt-albedo.webp', true, true],
  uJluAsphaltN: ['road-normal.webp', false, true],
  uJluPaving: ['paving-albedo.webp', true, true],
  uJluPavingN: ['paving-normal.webp', false, true],
  uJluGrass: ['grass-albedo.webp', true, true],
  uJluGrassN: ['grass-normal.webp', false, true],
  uJluGranite: ['granite-albedo.webp', true, true],
  uJluGraniteN: ['granite-normal.webp', false, true],
  uJluSky: ['sky-sunset.webp', false, false],
};

let loading = null;
/**
 * 给 materialFx 的 fx 均匀对象装载 JLU 贴图。失败不抛错（游戏退回原有程序化材质）。
 * @param {object} fx materialFx.js 导出的共享 uniform 表
 */
export function installJluFx(fx, renderer) {
  if (loading) return loading;
  loading = (async () => {
    const loader = new THREE.TextureLoader();
    const entries = await Promise.all(Object.entries(MAP_FILES).map(async ([key, [file, srgb, repeat]]) => {
      try {
        const tex = await loader.loadAsync(new URL(file, ROOT).href);
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.RepeatWrapping;
        tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        tex.anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() ?? 4);
        tex.needsUpdate = true;
        return [key, tex];
      } catch (error) {
        console.warn('[JLU 材质] 贴图加载失败', file, error);
        return [key, null];
      }
    }));
    let ok = 0;
    for (const [key, tex] of entries) {
      if (tex && fx[key]) { fx[key].value = tex; ok++; }
    }
    if (fx.uJluMaps && ok >= 6) fx.uJluMaps.value = 1;
    return ok;
  })();
  return loading;
}

/** 供其他非 Standard 材质（如天空）直接取同一张天空全景 */
export function getJluSkyUrl() {
  return new URL('sky-sunset.webp', ROOT).href;
}
