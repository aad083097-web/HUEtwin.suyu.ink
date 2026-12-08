import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const assets=new Map();
export async function makeContentModel(type) {
  const key=type.model;
  if (!assets.has(key)) {
    const url=new URL('echo-api/content/models/'+key,location.href);
    assets.set(key,new GLTFLoader().loadAsync(url.href).catch(error=>{
      assets.delete(key);
      throw error;
    }));
  }
  const {scene,animations}=await assets.get(key);
  const child=clone(scene);
  const box=new THREE.Box3().setFromObject(child);
  const size=box.getSize(new THREE.Vector3()), center=box.getCenter(new THREE.Vector3());
  if (!Number.isFinite(size.length())||size.length()===0) throw Error('模型没有可显示的几何');
  const root=new THREE.Group();
  child.position.sub(new THREE.Vector3(center.x,box.min.y,center.z));
  root.add(child);
  root.scale.setScalar(type.size/(type.kind==='tree'||type.kind==='lamp'?size.y||size.length():Math.max(size.x,size.y,size.z)));
  return {root,animations};
}
