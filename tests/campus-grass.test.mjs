import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const threeURL = new URL('../libs/three/build/three.module.js', import.meta.url).href;
registerHooks({resolve(specifier,context,next) {
  return next(specifier === 'three' ? threeURL : specifier,context);
}});
const T = await import('three');
const {createCampusGrass} = await import('../js/campus-grass.js');
const {SCENERY_PRESETS} = await import('../js/render-range.mjs');

test('all grass grades keep the same roots and add detail only to nearby copies', async () => {
  globalThis.matchMedia = () => ({matches:false});
  const model = new T.Group();
  model.updateMatrixWorld();
  let update;
  const material=new T.MeshStandardMaterial({map:new T.Texture()});
  const asset={material,geometry:new T.BoxGeometry(.6,.4,.6),middleGeometry:new T.PlaneGeometry(.6,.4)};
  const atlas={map:new T.Texture(),span:.65,center:new T.Vector3(0,.2,0),texel:1/96};
  const grass = await createCampusGrass({
    model,asset,atlas,
    bounds:new T.Box3(new T.Vector3(-5,0,-5),new T.Vector3(5,1,5)),
    heightAt:()=>0,
    canSample:(x,z)=>Math.abs(x)<4.5&&Math.abs(z)<4.5,
    canPlant:(x)=>x>0,
    renderView:callback=>{update=callback;},
  });
  const [middle, near] = grass.group.children;
  assert.equal(grass.group.children.length, 2);
  const view = {eye:new T.Vector3(2,2,0),version:0,frustum:{intersectsBox:()=>true},occluded:()=>false};
  update(view);
  const base = grass.group.children.find(mesh => mesh.name === '草坪 · 远景贴图');
  const anchors = base.geometry.attributes.aGrassRoot.array;
  const original = anchors.slice();
  assert.ok(base.geometry.instanceCount>0);
  assert.equal(middle.geometry.index,asset.middleGeometry.index);
  assert.equal(near.geometry.index,asset.geometry.index);
  assert.equal(near.geometry.attributes.position,asset.geometry.attributes.position);
  assert.equal(near.material.map,asset.material.map);
  assert.equal(base.geometry.attributes.position.count,3);
  assert.ok(anchors.filter((_,index)=>index%4===0).every(x=>x>0));

  update({...view,version:1,occluded:()=>true});
  assert.equal(base.visible,false);
  assert.equal(middle.geometry.instanceCount,0);
  assert.equal(near.geometry.instanceCount,0);
  update({...view,version:2});
  assert.equal(base.visible,true);
  assert.equal(near.geometry.instanceCount,base.geometry.instanceCount);
  update({...view,eye:new T.Vector3(2,100,0),version:3});
  assert.equal(base.visible,true);
  assert.equal(near.geometry.instanceCount,0);
  assert.equal(middle.geometry.instanceCount,0);

  let now=4;
  const at=(x,y,z)=>update({eye:new T.Vector3(x,y,z),version:now,
    frustum:{intersectsBox:()=>true},occluded:()=>false,hide:()=>{}});
  for (const profile of Object.values(SCENERY_PRESETS)) {
    grass.setScenery(profile);
    at(100,3,0);
    assert.equal(middle.geometry.instanceCount,0);
    assert.equal(near.geometry.instanceCount,0);
    assert.equal(grass.tickWind(++now,0),false);

    at(2,2,0);
    assert.equal(middle.geometry.instanceCount,base.geometry.instanceCount);
    assert.equal(near.geometry.instanceCount,base.geometry.instanceCount);
    assert.deepEqual(near.geometry.attributes.aGrassRoot.array.slice(0,anchors.length),original);
    assert.deepEqual(anchors,original);
    assert.equal(grass.tickWind(++now,0),true);

    at(100,3,0);
    assert.equal(grass.tickWind(++now,0),true);
    assert.equal(grass.tickWind(++now,0),false);
  }
});
