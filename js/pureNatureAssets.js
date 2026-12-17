import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';
import { liftTreeCanopy, TREE_CROWN_LIFT } from './tree-clearance.js';

const ROOT = new URL('../assets/pure-nature/', import.meta.url);
const JLU_ROOT = new URL('../assets/jlu/', import.meta.url);
// 草坪贴图全部换成 JLU Campus 的草地素材（CC BY 4.0）
const JLU_MAP_FILE = {
  Grass01_a: 'grass-albedo.webp', Grass01_n: 'grass-normal.webp', Grass_a: 'grass-albedo.webp',
  Grass_n: 'grass-normal.webp', Mud01_a: 'asphalt-albedo.webp',
  PineTrunk_a: 'trunk.webp', FirTrunk_a: 'trunk.webp', SpruceTrunk_a: 'trunk.webp',
};
const mapUrl = name => JLU_MAP_FILE[name]
  ? new URL(JLU_MAP_FILE[name] + '?v=20261217-jlu17', JLU_ROOT).href
  : new URL(name + '.webp', ROOT).href;
export const TREES = ['Pine3', 'Fir1', 'Fir3', 'Spruce1', 'Spruce3', 'Bush1', 'Bush2', 'Bush3'];
export const GRASSES = ['Grass1', 'Grass2', 'Grass3', 'GrassMountain1'];
export const GRASS_COLORS = {
  Grass1:'#6d8947', Grass2:'#718f48', Grass3:'#77944a', GrassMountain1:'#698645',
};
// 白雏菊（Daisy）与羽扇豆（Lupin1）不再加载：这两种花（白色大花团 / 一根茎上串好几朵淡紫粉花）用户要去掉。
export const DETAILS = ['Boulder1', 'Stone2'];
const AERIAL_TREES = TREES.filter(name => !name.startsWith('Bush'));

const MAPS = [
  'Grass01_a', 'Grass01_n', 'Mud01_a', 'Grass_a', 'Grass_n', 'GrassMountain_a',
  'Daisy_a', 'Fern_a', 'Lupin_a', 'Reeds_a',
  'PineLeaves_a', 'PineTrunk_a', 'FirLeaves_a', 'FirTrunk_a', 'SpruceLeaves_a', 'SpruceTrunk_a', 'BushLeaves_a',
  'Boulders_a', 'Boulders_n', 'Stones_a', 'Stones_n', 'Water01_n', 'Water01_foam_mask',
];

const MAP_BY_MODEL = {
  Grass1: 'Grass', Grass2: 'Grass', Grass3: 'Grass', GrassMountain1: 'GrassMountain',
  Fern1: 'Fern', Fern2: 'Fern', Daisy: 'Daisy', Lupin1: 'Lupin', Reeds: 'Reeds',
  Boulder1: 'Boulders', Stone2: 'Stones',
};

function createFarGeometry(bounds, crownBase, lift) {
  const parts = [];
  const height = bounds.max.y;
  const width = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z) * 1.12;
  for (let face = 0; face < 3; face++) {
    const plane = new THREE.PlaneGeometry(width, face === 2 ? width : height, 1, face === 2 ? 1 : 2);
    const position = plane.attributes.position;
    const uv = plane.attributes.uv;
    if (face !== 2) for (let i=0; i<uv.count; i++) {
      if (uv.getY(i)!==.5) continue;
      position.setY(i,crownBase-height*.5);
      uv.setY(i,crownBase/height);
    }
    if (face === 1) plane.rotateY(Math.PI / 2);
    if (face === 2) plane.rotateX(-Math.PI / 2);
    plane.translate(0, height * .5, 0);
    liftTreeCanopy(plane,crownBase,lift);
    for (let i = 0; i < uv.count; i++) uv.setX(i, (face + .010 + uv.getX(i) * .980) / 3);
    plane.setAttribute('aTreeFace', new THREE.Float32BufferAttribute(new Float32Array(uv.count).fill(face), 1));
    parts.push(plane);
  }
  const merged = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return merged;
}

function readModel(name, root, maps, mobileGrass = false) {
  const levels = new Map();
  root.updateMatrixWorld(true);
  root.traverse(node => {
    if (!node.isMesh || !node.geometry.attributes.position.count) return;
    const lod = Number(/_LOD(\d)/.exec(node.name)?.[1] ?? 0);
    if (lod === 3) return; // Unity's octahedral view is distributed separately as a web atlas.
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld).scale(.01, .01, .01);
    geometry.computeBoundingBox();
    const nameOfMaterial = node.material.name;
    const isTree = TREES.includes(name);
    const bark = /Trunk/.test(nameOfMaterial);
    const asset = isTree ? nameOfMaterial : MAP_BY_MODEL[name];
    const opaque = bark || name === 'Boulder1' || name === 'Stone2';
    const map = maps[asset + '_a'];
    if (!map) throw new Error('Pure Nature 纹理缺失：' + asset);
    const material = new THREE.MeshStandardMaterial({
      name: 'Pure Nature · ' + asset, map,
      normalMap: maps[asset + '_n'] ?? null,
      side: opaque ? THREE.FrontSide : THREE.DoubleSide,
      alphaTest: opaque ? 0 : asset === 'PineLeaves' ? .14 : .28, roughness: opaque ? .9 : .83,
    });
    patchMaterial(material, mobileGrass ? 'grass' : bark ? 'bark' : opaque ? 'base' : 'foliage');
    if (!levels.has(lod)) levels.set(lod, []);
    levels.get(lod).push({ geometry, material, tinted: isTree && !bark });
  });
  const highest = levels.get(0);
  if (!highest?.length) throw new Error('Pure Nature 网格缺失：' + name);
  const bounds = new THREE.Box3();
  for (const { geometry } of highest) bounds.union(geometry.boundingBox);
  const center = bounds.getCenter(new THREE.Vector3());
  const x = TREES.includes(name) ? 0 : center.x;
  const z = TREES.includes(name) ? 0 : center.z;
  for (const parts of levels.values()) {
    for (const { geometry } of parts) geometry.translate(-x, -bounds.min.y, -z);
  }
  bounds.translate(new THREE.Vector3(-x, -bounds.min.y, -z));
  const farMap = maps[name + '-far'];
  // These trees use differently sized instances. The shared mesh is calibrated
  // to the typical 7.4 m hillside tree before its per-instance scale is applied.
  const crownBase = farMap ? Math.max(bounds.max.y*.14,Math.min(bounds.max.y*.43,
    ...highest.filter(part=>part.tinted).map(part=>part.geometry.boundingBox.min.y))) : 0;
  const lift = farMap ? bounds.max.y * TREE_CROWN_LIFT / 7.4 : 0;
  if (lift) for (const parts of levels.values()) {
    for (const {geometry} of parts) liftTreeCanopy(geometry,crownBase,lift);
  }
  let far = levels.get(2) ?? highest;
  if (farMap) {
    const material = new THREE.MeshStandardMaterial({
      name: 'Pure Nature · ' + name + ' 远景', map: farMap,
      alphaTest: .22, side: THREE.DoubleSide, roughness: .91,
    });
    patchMaterial(material, 'treeImpostor');
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
        vec3 atlasColor = diffuseColor.rgb;
        #include <color_fragment>
        // The pack encodes recolorable needles in white and the original trunk in darker pixels.
        float foliageMask = smoothstep(.36, .69, dot(atlasColor, vec3(.2126, .7152, .0722)));
        diffuseColor.rgb = mix(atlasColor * 1.12, diffuseColor.rgb, foliageMask);
      `);
    };
    material.customProgramCacheKey = () => 'pure-nature-atlas-tree';
    far = [{ geometry: createFarGeometry(bounds,crownBase,lift), material, tinted: true }];
  }
  return { bounds, near: highest, middle: levels.get(2) ?? highest, far };
}

export async function loadPureNature() {
  const names = [...TREES, ...DETAILS];
  const maps = {};
  const textures = new THREE.TextureLoader();
  const loader = new GLTFLoader();
  const [scenes] = await Promise.all([
    Promise.all(names.map(name => loader.loadAsync(new URL(name + '.glb', ROOT).href))),
    Promise.all([...MAPS, ...AERIAL_TREES.map(name => name + '-far')].map(async name => {
      const map = await textures.loadAsync(mapUrl(name));
      map.colorSpace = name.endsWith('_n') || name.endsWith('_mask') ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = name.endsWith('-far') ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      map.flipY = name.endsWith('-far');
      map.anisotropy = 4;
      maps[name] = map;
    })),
  ]);
  const meshes = Object.fromEntries(scenes.map(({ scene }, index) => {
    const name = names[index];
    return [name, readModel(name, scene, maps)];
  }));
  return { maps, meshes };
}

// 地表着色只需要这几张：草皮、泥地、石头、水纹。
// 手机端不加载整套纯自然植被（太重），但草皮贴图缺了整片草地就是一块纯色，所以单独补一份。
const GROUND_MAPS = [
  'Grass01_a', 'Grass01_n', 'Mud01_a', 'Boulders_a',
  'Stones_a', 'Stones_n', 'Water01_n', 'Water01_foam_mask',
];
export async function loadGroundMaps() {
  const maps = {};
  const textures = new THREE.TextureLoader();
  await Promise.all(GROUND_MAPS.map(async name => {
    const map = await textures.loadAsync(mapUrl(name));
    map.colorSpace = name.endsWith('_n') || name.endsWith('_mask') ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    maps[name] = map;
  }));
  return maps;
}

export async function loadMobileGrass() {
  const loader=new GLTFLoader();
  const names=GRASSES.slice(0,3);
  const [map,...scenes]=await Promise.all([
    new THREE.TextureLoader().loadAsync(mapUrl('Grass_a')),
    ...names.map(name=>loader.loadAsync(new URL(name+'.glb',ROOT).href)),
  ]);
  map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  return scenes.map(({scene},index)=>{
    const model=readModel(names[index],scene,{Grass_a:map},true);
    const detail=model.middle;
    for (const {material} of detail) {
      material.color.set(GRASS_COLORS[names[index]]);
      const compile=material.onBeforeCompile;
      material.onBeforeCompile=(shader,renderer)=>{
        compile(shader,renderer);
        shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',`
          totalEmissiveRadiance += diffuseColor.rgb * mix(.012,.24,uDay);
          #include <lights_fragment_begin>
        `);
      };
      material.customProgramCacheKey=()=> 'mobile-pure-nature-grass';
    }
    for(const part of model.near) if(!detail.includes(part)) {
      part.geometry.dispose();part.material.dispose();
    }
    return {name:names[index],parts:detail};
  });
}
