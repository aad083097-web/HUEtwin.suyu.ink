// 全校园统一草地：把原来的程序生成草簇换成 Synty 的 SM_Env_Grass_01
// 只负责把 fbx 的 LOD1 网格和贴图装成一份可复用几何/材质，种植交给 grass.js 的空间网格
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { patchMaterial } from './materialFx.js';

const ROOT = new URL('../assets/meadow/', import.meta.url);

// 草株整体缩放：默认 0.7；现场换比例用 ?grassScale=0.5 / 0.9
export const GRASS_SCALE = (() => {
  const v = Number(new URLSearchParams(location.search).get('grassScale'));
  return Number.isFinite(v) && v > .1 && v < 3 ? v : .7;
})();

/** 阴影处提亮：按白天强度补一层自发光，夜里几乎不发光 */
function brighten(material) {
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', `
      totalEmissiveRadiance += diffuseColor.rgb * mix(.03, .42, uDay);
      #include <lights_fragment_begin>
    `);
  };
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-bright';
}

export async function loadSyntyGrass() {
  const manager = new THREE.LoadingManager();
  // 库存 FBX 引用的是 .tga，浏览器读不了，贴图下面单独给
  manager.addHandler(/\.tga$/i, { setPath() {}, load() { return new THREE.Texture(); } });
  const loader = new FBXLoader(manager);

  const map = await new THREE.TextureLoader().loadAsync(new URL('SyntyGrass.webp', ROOT).href);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const scene = await loader.loadAsync(new URL('SyntyGrass01.fbx', ROOT).href);
  scene.updateMatrixWorld(true);
  let source;
  scene.traverse(mesh => {
    if (mesh.isMesh && mesh.name.endsWith('_LOD1')) source = mesh;
  });
  if (!source) throw new Error('SM_Env_Grass_01 缺少 LOD1 植被网格');

  const meters = (scene.userData.unitScaleFactor ?? 1) * .01;
  const geometry = source.geometry.clone().applyMatrix4(source.matrixWorld).scale(meters, meters, meters);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  const center = bounds.getCenter(new THREE.Vector3());
  // 居中到原点、脚底落 y=0，好让 grass.js 直接按点摆放
  geometry.translate(-center.x, -bounds.min.y, -center.z);
  if (GRASS_SCALE !== 1) geometry.scale(GRASS_SCALE, GRASS_SCALE, GRASS_SCALE);
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({
    map, side: THREE.DoubleSide, alphaTest: .34, roughness: .93,
  });
  material.color.setRGB(1.06, 1.10, 1.02);   // 贴图本身偏暗，抬一点底色
  patchMaterial(material, 'grass');
  brighten(material);

  return { geometry, material, wind: { value: 0 }, scale: GRASS_SCALE, label: 'SM_Env_Grass_01' };
}
