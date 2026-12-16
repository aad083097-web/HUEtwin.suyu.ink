import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const threeURL = new URL('../libs/three/build/three.module.js', import.meta.url).href;
registerHooks({resolve(specifier, context, next) {
  return next(specifier === 'three' ? threeURL : specifier, context);
}});
const T = await import('three');
const {createLakeReflection} = await import('../js/lake-reflection.js');

function setup() {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 1.8, .1, 1500);
  const water = new T.Mesh(), sky = new T.Mesh();
  camera.position.set(0,5,30);
  camera.lookAt(0,1,0);
  sky.position.copy(camera.position);
  const reflection = createLakeReflection();
  reflection.add(water, new T.Box3(new T.Vector3(-15,1,-15), new T.Vector3(15,1,15)), true);
  const renderer = {
    target: null,
    getRenderTarget() {return this.target;},
    setRenderTarget(target) {this.target = target;},
    shadowMap: {autoUpdate:true, needsUpdate:true},
    render() {throw Error('unexpected draw');},
  };
  const draw = (mode='high', ice=0) => reflection.render(renderer,scene,camera,sky,mode,ice);
  return {reflection, camera, renderer, water, sky, draw};
}

test('lake clips submerged geometry, aligns shoreline and restores render state', () => {
  const {reflection, camera, renderer, water, sky, draw} = setup();
  renderer.render = (_, mirror) => {
    assert.equal(water.visible, false);
    assert.equal(renderer.shadowMap.needsUpdate, false);
    assert.equal(mirror.position.y, -3);
    assert.ok(sky.position.equals(mirror.position));
    assert.ok(new T.Vector3(0,0,0).project(mirror).z < -1);
    assert.ok(new T.Vector3(0,2,0).project(mirror).z > -1);
  };
  draw();
  assert.equal(reflection.stats.frames,1);
  assert.equal(water.visible,true);
  assert.ok(sky.position.equals(camera.position));
  assert.equal(renderer.target,null);
  assert.deepEqual(renderer.shadowMap, {autoUpdate:true,needsUpdate:true});
  renderer.render = () => {throw Error('draw interrupted');};
  assert.throws(() => draw('balanced'), /draw interrupted/);
  assert.equal(water.visible,true);
  assert.ok(sky.position.equals(camera.position));
  assert.equal(renderer.target,null);
  assert.deepEqual(renderer.shadowMap, {autoUpdate:true,needsUpdate:true});
});

test('lake skips low quality, ice, underwater, distant and offscreen cameras', () => {
  const {reflection, camera, draw} = setup();
  draw('low');
  draw('high',1);
  camera.position.y = .5;
  draw();
  camera.position.set(0,5,250);
  draw();
  camera.position.z = 30;
  camera.lookAt(0,5,70);
  draw();
  assert.equal(reflection.stats.frames,0);
  assert.equal(reflection.uniforms.pnMirrorStrength.value,0);
});
