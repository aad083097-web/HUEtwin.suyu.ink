import test from 'node:test';
import assert from 'node:assert/strict';
import {readGlb, loadDraco, decodeNode, THREE_URL} from './campus-model.mjs';

test('盛夏主包保留南门双碑、湖北岸草面、窗洞收边和实体连廊门',async()=>{
  const {file,jsonSize,gltf}=readGlb();
  const draco=await loadDraco(), T=await import(THREE_URL);
  const names=gltf.nodes.map(n=>n.name).filter(Boolean);
  const geometry=name=>{
    const data=decodeNode(draco,file,jsonSize,gltf,name);
    assert.ok(data, name);
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(data,3));
    return new T.Mesh(g,new T.MeshBasicMaterial({side:T.DoubleSide}));
  };
  for(const name of ['校区_05-08_13','校区_06-08_14','校区_05-05_13'])assert.ok(!names.includes(name));
  for(const [side,x] of [['西',-39.97],['东',56.93]]){
    const face=geometry('南门校正 · 校园文化大牌_'+side+'_4');
    const center=new T.Box3().setFromObject(face).getCenter(new T.Vector3());
    assert.ok(Math.abs(center.x-x)<.02 && Math.abs(center.z-514.775)<.02);
  }
  const ray=(a,b,objects)=>new T.Raycaster(new T.Vector3(...a),new T.Vector3(...b)).intersectObjects(objects)[0];
  const shore=geometry('校区_06-04_5');
  for(let z=-370;z<=-360;z++)assert.ok(Math.abs(ray([35,2,z],[0,-1,0],[shore]).point.y+.45)<.03);
  const frames=gltf.nodes.filter(n=>n.name?.includes('仅渲染用窗洞收边'));
  assert.ok(frames.length>0 && frames.every(n=>n.extras?.streamNode===undefined));
  const walls=names.filter(n=>n.startsWith('第二公共教学楼 · 连廊')).map(geometry);
  for(const dir of [-1,1]){
    for(const y of [8.7,9.8,10.4])for(const x of [173.4,174.19,175]){
      const hit=ray([x,y,-32],[0,0,dir],walls);
      assert.ok(hit && hit.distance>15 && hit.distance<17);
    }
  }
  for(const y of [1.6,5.8,12.7])assert.ok(ray([174,y,-32],[0,0,-1],walls));
});
