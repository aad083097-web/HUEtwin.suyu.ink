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
  // 三块：远景 billboard（按距离填充）、中景 LOD1、近景 LOD2
  assert.equal(grass.group.children.length, 3);
  const [base, middle, near] = grass.group.children;
  assert.equal(base.name, '草坪 · 远景贴图');
  const view = {eye:new T.Vector3(2,2,0),version:0,frustum:{intersectsBox:()=>true},occluded:()=>false};
  update(view);
  const anchors = base.geometry.attributes.aGrassRoot.array;
  const original = anchors.slice();
  assert.ok(base.geometry.instanceCount>0);
  assert.equal(middle.geometry.index,asset.middleGeometry.index);
  assert.equal(near.geometry.index,asset.geometry.index);
  assert.equal(near.geometry.attributes.position,asset.geometry.attributes.position);
  assert.equal(near.material.map,asset.material.map);
  assert.equal(base.geometry.attributes.position.count,4);
  const filled = anchors.subarray(0, base.geometry.instanceCount * 4);
  assert.ok(filled.filter((_,index)=>index%4===0).every(x=>x>0));

  update({...view,version:1,occluded:()=>true});
  assert.equal(base.visible,false);
  assert.equal(middle.geometry.instanceCount,0);
  assert.equal(near.geometry.instanceCount,0);
  update({...view,version:2});
  assert.equal(base.visible,true);
  assert.equal(near.geometry.instanceCount,base.geometry.instanceCount);
  // 俯视时 3D 草先退场，远景贴片仍要接住同一批根点。
  update({...view,eye:new T.Vector3(2,32,0),version:3});
  assert.equal(base.geometry.instanceCount,filled.length/4);
  assert.equal(middle.geometry.instanceCount,0);
  assert.equal(near.geometry.instanceCount,0);
  // 更高才停止提交。
  update({...view,eye:new T.Vector3(2,100,0),version:3});
  assert.equal(base.visible,false);
  assert.equal(near.geometry.instanceCount,0);
  assert.equal(middle.geometry.instanceCount,0);

  // 飞得高不等于离得远：草是铺在地上的，稀疏化只看水平距离。
  // （以前用三维距离，自由视角一升高整片草都被判成远景稀疏档 —— 就是玩家说的「飞上去草就变稀」。）
  update({...view,eye:new T.Vector3(2,200,0),version:4});
  assert.equal(base.geometry.instanceCount,0);
  // 水平方向真的走远（超过中景带）：billboard 一株都不提交。
  // 以前每个 tile 都把整块草点全当实例提交，远处那 97% 在片元里 discard，
  // 白白画了五百多万个三角面。
  update({...view,eye:new T.Vector3(400,2,0),version:5});
  assert.equal(base.geometry.instanceCount,0);

  let now=5;
  const at=(x,y,z)=>update({eye:new T.Vector3(x,y,z),version:now,
    frustum:{intersectsBox:()=>true},occluded:()=>false,hide:()=>{}});
  for (const profile of Object.values(SCENERY_PRESETS)) {
    grass.setScenery(profile);
    at(profile.grassBands[1]+9,2,0);
    assert.equal(middle.geometry.instanceCount,0);
    assert.ok(base.geometry.instanceCount>0);
    at(100,3,0);
    assert.equal(middle.geometry.instanceCount,0);
    assert.equal(near.geometry.instanceCount,0);
    assert.equal(grass.tickWind(++now,0),false);

    at(2,2,0);
    assert.equal(middle.geometry.instanceCount,base.geometry.instanceCount);
    assert.equal(near.geometry.instanceCount,base.geometry.instanceCount);
    const filled = base.geometry.instanceCount;
    const roots = data => Array.from({length:filled},(_,i)=>Array.from(data.slice(i*4,i*4+4)).join(',')).sort();
    assert.deepEqual(roots(near.geometry.attributes.aGrassRoot.array),roots(original));
    assert.deepEqual(anchors.subarray(0, original.length),original);
    assert.equal(grass.tickWind(++now,0),true);

    at(100,3,0);
    assert.equal(grass.tickWind(++now,0),true);
    assert.equal(grass.tickWind(++now,0),false);
  }
});

test('grass material on the emergency lake bed never creates planting roots', async () => {
  const {createPlantGround} = await import('../js/plantGround.js');
  const model = new T.Group();
  const material = new T.MeshBasicMaterial();
  material.name = '航拍表面 · grass';
  const bed = new T.Mesh(new T.PlaneGeometry(20,20).rotateX(-Math.PI/2),material);
  bed.name = '校园地表 · 连续底面';
  bed.position.y = -3.57;
  const lawn = new T.Mesh(new T.PlaneGeometry(4,4).rotateX(-Math.PI/2),material);
  lawn.name = '校园地表 · 缺口补齐 3';
  model.add(bed,lawn);
  const ground = createPlantGround(model);
  assert.equal(ground.lawn(5,5),undefined);
  assert.equal(ground(5,5),undefined);
  assert.ok(Math.abs(ground.lawn(0,0)) < .001);
});
