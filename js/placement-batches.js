import * as T from 'three';

// Keep the authored hierarchy for seat raycasts and lamp anchors. Only the
// draw representation is shared. All distances below are campus metres.
export function batchPlacements(root,visibility,mobile,scale){
  root.updateWorldMatrix(true,true);
  const inverse=root.matrixWorld.clone().invert(),buckets=new Map(),items=[];
  for(const child of root.children){
    if(!child.userData.placementId)continue;
    const box=new T.Box3().setFromObject(child),center=box.getCenter(new T.Vector3());
    const size=box.getSize(new T.Vector3()).length()/scale;
    const range=size>12?Infinity:Math.max(85,Math.min(360,size*42))*(mobile?1:1.6);
    const item={child,box,center,limit:(range*scale)**2};
    items.push(item);
    child.traverseVisible(o=>{
      if(!o.isMesh||o.isSkinnedMesh||o.isInstancedMesh||o.morphTargetInfluences||Array.isArray(o.material)||o.material.transparent)return;
      const matrix=new T.Matrix4().multiplyMatrices(inverse,o.matrixWorld);
      if(matrix.determinant()<=0)return;
      const key=[o.geometry.id,o.material.id,o.layers.mask,o.renderOrder,o.receiveShadow,o.castShadow].join('/');
      if(!buckets.has(key))buckets.set(key,[]);
      buckets.get(key).push({item,o,matrix});
    });
  }
  const batches=[];
  for(const parts of buckets.values()){
    if(parts.length<2)continue;
    const {o}=parts[0],mesh=new T.InstancedMesh(o.geometry,o.material,parts.length);
    mesh.frustumCulled=false;mesh.layers.mask=o.layers.mask;mesh.renderOrder=o.renderOrder;
    mesh.castShadow=o.castShadow;mesh.receiveShadow=o.receiveShadow;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    for(const p of parts)p.o.visible=false;
    root.add(mesh);batches.push({mesh,parts,order:[]});
  }
  visibility.addInstances(view=>{
    for(const item of items){
      item.draw=item.child.visible&&item.center.distanceToSquared(view.eye)<=item.limit&&
        view.frustum.intersectsBox(item.box)&&!view.occluded(item.box);
      if(!item.draw&&item.child.visible)view.hide(item.child);
    }
    for(const {mesh,parts,order} of batches){
      let count=0,changed=false;
      for(const p of parts)if(p.item.draw){
        if(order[count]!==p){order[count]=p;mesh.setMatrixAt(count,p.matrix);changed=true}
        count++;
      }
      mesh.count=count;mesh.visible=count>0;
      if(changed)mesh.instanceMatrix.needsUpdate=true;
    }
  });
}
