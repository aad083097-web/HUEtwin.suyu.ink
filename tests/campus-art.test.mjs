import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const three = new URL('../libs/three/build/three.module.js', import.meta.url).href;
registerHooks({
  resolve(id, ctx, next) {
    return next(id === 'three' ? three : id, ctx);
  },
});
const {Vector3} = await import('three');
const {styleIndex, styleResolution, artMode} = await import('../js/campus-art.js');
const {createGrass} = await import('../js/grass.js');
const {MODES} = await import('../js/postfx.js');

test('原档位没有风格化合成，手机使用单采样的轻量后处理', () => {
  assert.equal(artMode.value,0);
  for (const mode of ['low','balanced','high']) {
    assert.equal(styleIndex(mode),0);
    assert.equal(styleResolution(mode,true,580),580);
  }
  for (const mode of ['off','light','full']) assert.ok(!MODES[mode].art);
  for (const mode of ['cinematic','anime','rainnight']) {
    const lite = MODES[mode+'-lite'];
    assert.equal(lite.art,styleIndex(mode));
    assert.equal(MODES[mode].art,lite.art);
    assert.equal(lite.samples,0);
    assert.equal(lite.halfFloat,false);
    assert.equal(lite.shafts,0);
  }
});

test('只替换近景草簇，切回原档恢复原来的位置、数量和几何', t => {
  const original = globalThis.matchMedia;
  globalThis.matchMedia = () => ({matches:false});
  t.after(() => {
    if (original) globalThis.matchMedia = original;
    else delete globalThis.matchMedia;
  });
  for (const mobile of [true,false]) {
    const grass = createGrass(()=>0,()=>0,null,null,{mobile,flowersEnabled:false});
    const base = grass.group.children[0];
    const eye = new Vector3(0,1.5,0);
    grass.setQuality(2,'high');
    grass.update(eye,1000);
    const initial = base.count, geometry = base.geometry;
    const first = base.instanceMatrix.array.slice(0,initial*16);
    assert.ok(initial>0);
    for (const style of [1,2,1]) {
      grass.setArt(style);
      grass.update(eye,2000);
      assert.equal(grass.count,initial);
      assert.equal(grass.group.children.length,2);
      const near = grass.group.children[1];
      assert.ok(near.count>0 && near.count<base.count);
      assert.ok(near.count<=near.instanceMatrix.count);
      assert.ok(near.geometry.getAttribute('color'));
    }
    grass.setArt(0);
    grass.update(eye,3000);
    assert.equal(base.geometry,geometry);
    assert.equal(base.count,initial);
    assert.equal(grass.group.children[1].count,0);
    assert.deepEqual(base.instanceMatrix.array.slice(0,initial*16),first);
  }
});
