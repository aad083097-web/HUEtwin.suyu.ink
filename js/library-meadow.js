import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { fx, patchMaterial } from './materialFx.js?v=20261217-jlu17';
import { fadeWithDistance } from './pureNaturePlants.js?v=20261217-jlu17';

const ROOT = new URL('../assets/meadow/', import.meta.url);
// 只留红花（Flower01）与黄花（Flower07）：白雏菊/白穗（Flower05、Flower09）和蓝紫的兰花（Flower03）都去掉了
const FLOWERS = [
  ['Flower01', 'Flowers01'], ['Flower07', 'Flowers02'],
];

function hash(x,z,salt) {
  const n = Math.imul(x+salt,0x9e3779b1)^Math.imul(z-salt,0x85ebca77);
  const h = Math.imul(n^(n>>>16),0x7feb352d);
  return ((h^(h>>>15))>>>0)/4294967296;
}

export async function loadMeadowPlants() {
  const available=await fetch(new URL('release.json',ROOT));
  if (!available.ok) return null;
  const manager = new THREE.LoadingManager();
  // Material images are supplied separately below. Skip the legacy .tga references in the stock FBX.
  manager.addHandler(/\.tga$/i, {setPath(){},load(){ return new THREE.Texture(); }});
  const geometryLoader = new FBXLoader(manager);
  const textures = new THREE.TextureLoader();
  const descriptors = FLOWERS;
  const maps = new Map([...new Set(descriptors.map(([,map]) => map))].map(name => [name,
    textures.loadAsync(new URL(name+'.webp',ROOT).href).then(map => {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      return map;
    }),
  ]));
  return Object.fromEntries(await Promise.all(descriptors.map(async ([name,mapName]) => {
    const [scene,map] = await Promise.all([geometryLoader.loadAsync(new URL(name+'.fbx',ROOT).href),maps.get(mapName)]);
    scene.updateMatrixWorld(true);
    let source;
    scene.traverse(mesh => { if (mesh.isMesh && mesh.name.endsWith('_LOD2')) source=mesh; });
    if (!source) throw new Error(name + ' 缺少植被网格');
    const meters = (scene.userData.unitScaleFactor ?? 1) * .01;
    const geometry = source.geometry.clone().applyMatrix4(source.matrixWorld).scale(meters,meters,meters);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    const center = bounds.getCenter(new THREE.Vector3());
    geometry.translate(-center.x,-bounds.min.y,-center.z);
    const material = new THREE.MeshStandardMaterial({map, side:THREE.DoubleSide, alphaTest:.38, roughness:.94});
    patchMaterial(material,'foliage');
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = (shader,renderer) => {
      compile(shader,renderer);
      shader.uniforms.uBloom = fx.uBloom;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>','#include <common>\nuniform float uBloom;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed *= uBloom;');
    };
    material.customProgramCacheKey = () => 'library-meadow-flower';
    return [name,{geometry,material}];
  })));
}

export function createLibraryPlanting(assets, meadowBounds, meadowAt, wind, viewRange) {
  const group=new THREE.Group();
  group.name='图书馆西南花海';
  const inverse=new THREE.Matrix4();
  const listener=new THREE.Vector3();
  const dummy = new THREE.Object3D();

  function plant(bounds, groundAt, step) {
    if (bounds.isEmpty()) return 0;
    const names = FLOWERS.map(([name])=>name);
    const slots = new Map();
    for(let i=Math.floor(bounds.min.x/step); i<=Math.ceil(bounds.max.x/step); i++) {
      for(let j=Math.floor(bounds.min.z/step); j<=Math.ceil(bounds.max.z/step); j++) {
        const a=hash(i,j,17), b=hash(i,j,29), variety=hash(i,j,55);
        const x=(i+.12+a*.76)*step, z=(j+.12+b*.76)*step;
        const y=groundAt(x,z);
        if (y===undefined) continue;
        const patch = (Math.sin(x*.14+z*.077)+Math.sin(z*.15-x*.09))*.52;
        const species = Math.floor(Math.min(.999,Math.max(0,variety*.77+.11+patch*.15))*names.length);
        const name=names[species], key=`${name}:${Math.floor(x/21)}:${Math.floor(z/21)}`;
        if (!slots.has(key)) slots.set(key,{name,points:[]});
        slots.get(key).points.push({x,y,z,a,b,variety});
      }
    }

    let count=0;
    for (const {name,points} of slots.values()) {
      const {geometry,material}=assets[name];
      const mesh=new THREE.InstancedMesh(geometry,material,points.length);
      mesh.name='花海 · '+name;
      mesh.receiveShadow=true;
      for(let i=0; i<points.length; i++) {
        const {x,y,z,a,b,variety}=points[i];
        dummy.position.set(x,y-.006,z);
        dummy.rotation.y=b*Math.PI*2;
        const spread=1.08+variety*.69;
        const height=.68+a*.55;
        dummy.scale.set(spread,height,spread);
        dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate=true;
      mesh.computeBoundingSphere();
      group.add(mesh);
      count+=points.length;
    }
    return count;
  }

  for (const {material} of Object.values(assets)) {
    fadeWithDistance(material,new THREE.Vector4(0,0,viewRange*.63,viewRange),wind,null,false);
    material.userData.libraryWind=wind;
  }
  group.userData.flowerClumps=plant(meadowBounds,meadowAt,.65);
  return {
    group,
    attach(model) {
      group.position.copy(model.position);
      group.scale.copy(model.scale);
      inverse.copy(model.matrixWorld).invert();
    },
    near(camera) { return meadowBounds.distanceToPoint(listener.copy(camera).applyMatrix4(inverse))<71; },
    setSeason(next,winter,moving,dt,bloom) { group.visible=bloom>.006; },
  };
}
