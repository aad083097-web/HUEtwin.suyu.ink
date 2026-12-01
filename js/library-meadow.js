import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { fx, patchMaterial } from './materialFx.js';
import { fadeWithDistance } from './pureNaturePlants.js';

const ROOT = new URL('../assets/meadow/', import.meta.url);
const FLOWERS = [
  ['Flower01', 'Flowers01'], ['Flower03', 'Flowers01'], ['Flower05', 'Flowers02'],
  ['Flower07', 'Flowers02'], ['Flower09', 'Flowers03'],
];
const GRASSES = ['Grass01','Grass02','Grass03'];
const GRASS_COLORS = ['#799a49','#678b47','#89a656','#87a457'];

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
  const descriptors = [...FLOWERS, ...GRASSES.map(name => [name,name])];
  const maps = new Map([...new Set(descriptors.map(([,map]) => map))].map(name => [name,
    textures.loadAsync(new URL(name+'.webp',ROOT).href).then(map => {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      return map;
    }),
  ]));
  return Object.fromEntries(await Promise.all(descriptors.map(async ([name,mapName]) => {
    const flower = name.startsWith('Flower');
    const [scene,map] = await Promise.all([geometryLoader.loadAsync(new URL(name+'.fbx',ROOT).href),maps.get(mapName)]);
    scene.updateMatrixWorld(true);
    let source;
    scene.traverse(mesh => { if (mesh.isMesh && mesh.name.endsWith(flower ? '_LOD2' : '_LOD1')) source=mesh; });
    if (!source) throw new Error(name + ' 缺少植被网格');
    const meters = (scene.userData.unitScaleFactor ?? 1) * .01;
    const geometry = source.geometry.clone().applyMatrix4(source.matrixWorld).scale(meters,meters,meters);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    const center = bounds.getCenter(new THREE.Vector3());
    geometry.translate(-center.x,-bounds.min.y,-center.z);
    const material = new THREE.MeshStandardMaterial({map, side:THREE.DoubleSide, alphaTest:flower?.38:.33, roughness:.94});
    patchMaterial(material,flower ? 'foliage' : 'grass');
    if (flower) {
      const compile = material.onBeforeCompile;
      material.onBeforeCompile = (shader,renderer) => {
        compile(shader,renderer);
        shader.uniforms.uBloom = fx.uBloom;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>','#include <common>\nuniform float uBloom;')
          .replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed *= uBloom;');
      };
      material.customProgramCacheKey = () => 'library-meadow-flower';
    } else {
      const compile = material.onBeforeCompile;
      material.onBeforeCompile = (shader,renderer) => {
        compile(shader,renderer);
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',`
          #include <begin_vertex>
          vec3 tuftWorld = (modelMatrix * instanceMatrix)[3].xyz;
          float grassDetail = 1.0 - .70 * smoothstep(29.0,100.0,distance(cameraPosition,tuftWorld));
          transformed *= grassDetail;
        `);
        shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>',`
          totalEmissiveRadiance += diffuseColor.rgb * mix(.012,.48,uDay);
          #include <lights_fragment_begin>
        `);
      };
      material.customProgramCacheKey = () => 'library-meadow-grass';
    }
    return [name,{geometry,material}];
  })));
}

export function createLibraryPlanting(assets, meadowBounds, lawnBounds, meadowAt, lawnAt, wind) {
  const group = new THREE.Group(), grassGroup = new THREE.Group(), flowers = new THREE.Group();
  group.name = '图书馆西南花海';
  grassGroup.name = '图书馆花海与广场草坪';
  group.add(grassGroup,flowers);
  const box=meadowBounds.clone().union(lawnBounds);
  const inverse=new THREE.Matrix4();
  const listener=new THREE.Vector3();
  const dummy = new THREE.Object3D(), tint = new THREE.Color();

  function plant(bounds, groundAt, step, flower) {
    if (bounds.isEmpty()) return 0;
    const names = flower ? FLOWERS.map(([name])=>name) : GRASSES;
    const slots = Object.fromEntries(names.map(name=>[name,[]]));
    for(let i=Math.floor(bounds.min.x/step); i<=Math.ceil(bounds.max.x/step); i++) {
      for(let j=Math.floor(bounds.min.z/step); j<=Math.ceil(bounds.max.z/step); j++) {
        const a=hash(i,j,17), b=hash(i,j,29), variety=hash(i,j,55);
        const x=(i+.12+a*.76)*step, z=(j+.12+b*.76)*step;
        const y=groundAt(x,z);
        if (y===undefined) continue;
        const patch = (Math.sin(x*.14+z*.077)+Math.sin(z*.15-x*.09))*.52;
        const species = Math.floor(Math.min(.999,Math.max(0,variety*.77+.11+patch*.15))*names.length);
        slots[names[species]].push({x,y,z,a,b,variety});
      }
    }

    let count=0;
    for (const [name,points] of Object.entries(slots)) {
      if (!points.length) continue;
      const {geometry,material}=assets[name];
      const mesh=new THREE.InstancedMesh(geometry,material,points.length);
      mesh.name=(flower?'花海 · ':'草坪 · ')+name;
      mesh.receiveShadow=true;
      for(let i=0; i<points.length; i++) {
        const {x,y,z,a,b,variety}=points[i];
        dummy.position.set(x,y-.006,z);
        dummy.rotation.y=b*Math.PI*2;
        const spread=(flower ? 1.08 : 1.15)+variety*.69;
        const height=flower ? .68+a*.55 : .45+a*.35;
        dummy.scale.set(spread,height,spread);
        dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix);
        if (!flower) mesh.setColorAt(i,tint.set(GRASS_COLORS[Math.floor(a*GRASS_COLORS.length)]));
      }
      mesh.instanceMatrix.needsUpdate=true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
      mesh.computeBoundingSphere();
      (flower?flowers:grassGroup).add(mesh);
      count+=points.length;
    }
    return count;
  }

  for (const {material} of Object.values(assets)) {
    fadeWithDistance(material,new THREE.Vector4(0,0,550,720),wind,null,false);
    material.userData.libraryWind=wind;
  }
  group.userData.flowerClumps=plant(meadowBounds,meadowAt,.65,true);
  group.userData.meadowGrass=plant(meadowBounds,meadowAt,.98,false);
  group.userData.plazaGrass=plant(lawnBounds,lawnAt,.63,false);
  return {
    group,
    attach(model) {
      group.position.copy(model.position);
      group.scale.copy(model.scale);
      inverse.copy(model.matrixWorld).invert();
    },
    near(camera) { return box.distanceToPoint(listener.copy(camera).applyMatrix4(inverse))<71; },
    setSeason(next,winter,moving,dt,bloom) { flowers.visible=bloom>.006; },
  };
}
