// 全校园统一草地：把原来的程序生成草簇换成 Synty 的 SM_Env_Grass_01
// 载入原版草簇的近景和中景网格，再为远景烘焙同一草簇的外形。
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';

const ROOT = new URL('../assets/meadow/', import.meta.url);

// 草株整体缩放：默认 0.7（SM_Env_Grass_01 原尺寸约 1.9m 宽，缩到 1.3m 左右的丛生草）；
// 现场换比例用 ?grassScale=0.5 / 0.9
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
      totalEmissiveRadiance += diffuseColor.rgb * mix(.025, .18, uDay);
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

  const [map, scene] = await Promise.all([
    new THREE.TextureLoader().loadAsync(new URL('SyntyGrass.webp', ROOT).href),
    loader.loadAsync(new URL('SyntyGrass01.fbx', ROOT).href),
  ]);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  scene.updateMatrixWorld(true);
  let source, middle;
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (mesh.name.endsWith('_LOD1')) source=mesh;
    if (mesh.name.endsWith('_LOD2')) middle=mesh;
  });
  if (!source) throw new Error('SM_Env_Grass_01 缺少 LOD1 植被网格');

  const meters = (scene.userData.unitScaleFactor ?? 1) * .01;
  const geometry = source.geometry.clone().applyMatrix4(source.matrixWorld).scale(meters, meters, meters);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox.clone();
  const center = bounds.getCenter(new THREE.Vector3());
  // 居中到原点、脚底落 y=0，好让 grass.js 直接按点摆放
  geometry.translate(-center.x, -bounds.min.y, -center.z);
  if (GRASS_SCALE !== 1) geometry.scale(GRASS_SCALE, GRASS_SCALE, GRASS_SCALE);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  let middleGeometry;
  if (middle) {
    middleGeometry=middle.geometry.clone().applyMatrix4(middle.matrixWorld).scale(meters,meters,meters);
    middleGeometry.translate(-center.x, -bounds.min.y, -center.z);
    middleGeometry.scale(GRASS_SCALE,GRASS_SCALE,GRASS_SCALE);
    middleGeometry.computeBoundingBox();
  }

  const material = new THREE.MeshStandardMaterial({
    map, side: THREE.DoubleSide, alphaTest: .34, roughness: .93,
  });
  // Synty 这张贴图本身带色，只需要把整体亮度抬一点（原管线就是这么做的）；
  // brighten() 还会补一层最亮 0.42 的自发光，所以底色不能给太高。
  material.color.setRGB(0.95, 0.99, 0.90);
  patchMaterial(material, 'grass');
  brighten(material);

  return {geometry,middleGeometry,material,scale:GRASS_SCALE,label:'SM_Env_Grass_01'};
}


// Bake front and oblique projections of the original alpha-cutout mesh. The atlas
// keeps the plant's fine silhouette even when the scene submits one triangle.
export function bakeGrassAtlas(renderer, asset) {
  const dim=96;
  const target=new THREE.WebGLRenderTarget(dim,dim,{depthBuffer:true});
  const pixels=new Uint8Array(dim*dim*4);
  const atlasPixels=new Uint8Array(dim*dim*8);
  const material=new THREE.MeshBasicMaterial({
    // 烘焙时也要乘材质底色：Grass01 的贴图是灰模，靠 material.color 染绿，
    // 只烘贴图的话远景 billboard 会是一片白草（近处绿、远处白）。
    color:asset.material.color,
    map:asset.material.map,alphaTest:asset.material.alphaTest,side:THREE.DoubleSide,toneMapped:false,
  });
  const scene=new THREE.Scene();
  scene.add(new THREE.Mesh(asset.geometry,material));
  const bounds=asset.geometry.boundingBox;
  const size=bounds.getSize(new THREE.Vector3());
  const center=bounds.getCenter(new THREE.Vector3());
  const span=Math.max(size.x,size.y,size.z)*1.19;
  const half=span*.5;
  const camera=new THREE.OrthographicCamera(-half,half,half,-half,.01,10);
  const previous=renderer.getRenderTarget();
  const clear=renderer.getClearColor(new THREE.Color());
  const alpha=renderer.getClearAlpha();
  try {
    renderer.setClearColor(0,0);
    for (let angle=0;angle<2;angle++) {
      camera.position.copy(center);
      if (!angle) camera.position.z+=3;
      else {
        // 原草全是竖直卡片，正上方烘焙的 alpha 全为零。斜俯拍保留叶片面积。
        camera.position.y+=2.3;
        camera.position.z+=1.9;
      }
      camera.up.set(0,angle?0:1,angle?-1:0);
      camera.lookAt(center);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene,camera);
      renderer.readRenderTargetPixels(target,0,0,dim,dim,pixels);
      for (let y=0;y<dim;y++) {
        atlasPixels.set(pixels.subarray(y*dim*4,(y+1)*dim*4),(y*2+angle)*dim*4);
      }
    }
  } finally {
    renderer.setRenderTarget(previous);
    renderer.setClearColor(clear,alpha);
    target.dispose();
    material.dispose();
  }
  const map=new THREE.DataTexture(atlasPixels,dim*2,dim);
  map.colorSpace=THREE.LinearSRGBColorSpace;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.magFilter=THREE.LinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return {map,span,center,texel:1/dim};
}
