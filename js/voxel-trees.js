import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';

// A common crown, trunk and shrub mesh are shared across spatial batches.
// Use the live planting coordinates so tree edits and trunk colliders agree.
function pixelMap(bark) {
  const data = new Uint8Array(32*32*4);
  let seed = 215;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const grain = Array.from({length:32}, random);
  for (let i = 0; i < 1024; i++) {
    const value = bark ? 130 + 91 * grain[i%32] + 32 * random() : 110 + 144 * random();
    data.set([value, value, value, 255], i*4);
  }
  const map = new THREE.DataTexture(data, 32, 32);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.NearestFilter;
  map.minFilter = THREE.NearestMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function crownGeometry() {
  const layers = [
    [0, .5, 0, .75, .25, .75],
    [0, .6875, 0, 1, .125, .75],
    [0, .6875, -.4375, .75, .125, .125],
    [0, .6875, .4375, .75, .125, .125],
    [0, .8125, 0, .75, .125, .75],
    [0, .9375, 0, .5, .125, .5],
  ];
  return mergeGeometries(layers.map(([x,y,z,w,h,d]) => {
    const geo = new THREE.BoxGeometry(w,h,d).translate(x,y,z);
    const {position,normal,uv} = geo.attributes;
    for (let i=0; i<position.count; i++) {
      const u = normal.getX(i) ? position.getZ(i) : position.getX(i);
      const v = normal.getY(i) ? position.getZ(i) : position.getY(i)*1.5;
      uv.setXY(i,u*3,normal.getY(i) ? v*3 : uv.getY(i));
    }
    return geo;
  }));
}

export function createTrees(data, heightAt, {mobile = false} = {}) {
  const group = new THREE.Group();
  group.name = '方块校园 · 林木';
  const bark = new THREE.MeshStandardMaterial({color:0x915b36, map:pixelMap(true)});
  const leaves = new THREE.MeshStandardMaterial({map:pixelMap(false)});
  patchMaterial(bark,'bark');
  leaves.defines = {...leaves.defines, IS_BLOCK_CROWN:''};
  patchMaterial(leaves,'veg');
  const trunk = new THREE.BoxGeometry(1,1,1).translate(0,.5,0);
  const crown = crownGeometry();
  const distantCrown = new THREE.BoxGeometry(.84,.625,.84).translate(0,.6875,0);
  const batches = new Map();
  const green = [0x759c38,0x568839,0x91b438,0xa7bf46,0x629444,0x548c51];
  let count = 0;
  for (const [x,z,y,width,h,index,base=1.8] of data.trees) {
    const ground = heightAt(x,z);
    if (!Number.isFinite(ground)) continue;
    const species = data.species[index];
    const shrub = species === 'bush';
    const height = shrub ? 1.6 : THREE.MathUtils.clamp(y+h-base, 4, species==='plane' ? 19 : 11);
    const span = THREE.MathUtils.clamp(width || height*.66,height*.42,height*.88);
    const key = Math.floor(x/100) + ',' + Math.floor(z/100);
    if (!batches.has(key)) batches.set(key,{trunks:[], crowns:[]});
    const {trunks,crowns} = batches.get(key);
    const radius = THREE.MathUtils.clamp(height*.065,.32,.8);
    if (!shrub) trunks.push(new THREE.Matrix4().makeScale(radius,height*.42,radius).setPosition(x,ground-.08,z));
    const sy = shrub ? height*1.6 : height;
    const matrix = new THREE.Matrix4().makeScale(span,sy,span).setPosition(x,ground+height-sy,z);
    const tint = green[Math.abs(Math.floor(x*37+z*17))%green.length];
    crowns.push({matrix,tint});
    count++;
  }
  for (const {trunks,crowns} of batches.values()) {
    const stems = new THREE.InstancedMesh(trunk,bark,trunks.length);
    const tops = new THREE.InstancedMesh(crown,leaves,crowns.length);
    trunks.forEach((matrix,i)=>stems.setMatrixAt(i,matrix));
    crowns.forEach(({matrix,tint},i)=>{
      tops.setMatrixAt(i,matrix);
      tops.setColorAt(i,new THREE.Color(tint));
    });
    if (stems.count) {
      stems.castShadow = stems.receiveShadow = true;
      group.add(stems);
    }
    // Reuse transforms and tints at both levels. Centre the LOD on the grove,
    // not on the campus origin, and keep instance translations in model space.
    const far = new THREE.InstancedMesh(distantCrown,leaves,0);
    far.instanceMatrix = tops.instanceMatrix;
    far.instanceColor = tops.instanceColor;
    far.count = tops.count;
    tops.castShadow = tops.receiveShadow = true;
    tops.computeBoundingSphere();
    const lod = new THREE.LOD();
    lod.position.copy(tops.boundingSphere.center);
    tops.position.copy(lod.position).negate();
    far.position.copy(tops.position);
    lod.addLevel(tops,0);
    lod.addLevel(far,mobile ? 105 : 170,.12);
    group.add(lod);
  }
  return {
    group, count,
    attach(model) {
      group.position.copy(model.position);
      group.scale.copy(model.scale);
      group.updateMatrixWorld(true);
    },
  };
}
