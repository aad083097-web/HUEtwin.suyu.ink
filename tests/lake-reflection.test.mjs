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
  reflection.add(water, new T.Box3(new T.Vector3(-15,1,-15), new T.Vector3(15,1,15)));
  const renderer = {
    target: null,
    getRenderTarget() {return this.target;},
    setRenderTarget(target) {this.target = target;},
    shadowMap: {autoUpdate:true, needsUpdate:true},
    render() {throw Error('unexpected draw');},
  };
  const draw = (mode='cinematic', ice=0) => reflection.render(renderer,scene,camera,sky,mode,ice);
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
  assert.throws(() => draw('cinematic'), /draw interrupted/);
  assert.equal(water.visible,true);
  assert.ok(sky.position.equals(camera.position));
  assert.equal(renderer.target,null);
  assert.deepEqual(renderer.shadowMap, {autoUpdate:true,needsUpdate:true});
});

test('lake skips an unprepared shore, ice, underwater, distant and offscreen cameras', () => {
  const {reflection, camera, draw} = setup();
  draw('low');
  draw('balanced');
  draw('high');
  draw('cinematic',1);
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

test('cinematic reflection follows every camera step and releases its target on downgrade', () => {
  const {reflection, camera, renderer, draw} = setup();
  let disposed = false;
  const positions = [];
  renderer.render = (_, mirror) => {
    positions.push(mirror.position.x);
    renderer.target.addEventListener('dispose', () => { disposed = true; });
  };
  draw();
  const previous = reflection.uniforms.pnMirrorVP.value.clone();
  camera.position.x += .3;
  draw();
  assert.deepEqual(positions, [0,.3]);
  assert.ok(!previous.equals(reflection.uniforms.pnMirrorVP.value));
  assert.equal(reflection.stats.frames, 2);
  assert.equal(disposed, false);
  draw('high');
  assert.equal(disposed, true);
  assert.equal(reflection.uniforms.pnMirror.value, null);
  assert.equal(reflection.uniforms.pnMirrorStrength.value, 0);
});

test('regular presets reflect the current shore each frame without rendering the gameplay scene', () => {
  const {reflection, camera, renderer, water, sky, draw} = setup();
  const model = new T.Group();
  const wall = new T.Mesh(new T.BoxGeometry(8,10,4),new T.MeshBasicMaterial({name:'砖墙 3'}));
  wall.position.set(0,6,-22);
  model.add(wall);
  reflection.prepare(model, [[5,-19,1,4,8], [700,700,1,4,8]], sky);
  assert.equal(reflection.stats.trees,1);
  assert.ok(reflection.stats.shoreTriangles > 20);
  const draws = [];
  renderer.render = (scene, mirror) => {
    assert.equal(water.visible,true);
    assert.equal(scene.children.length,3);
    assert.ok(scene.children[0].geometry.index.count > 0);
    assert.equal(scene.children[1].count,1);
    assert.equal(scene.children[2].material,sky.material);
    assert.ok(scene.children[2].position.equals(mirror.position));
    draws.push([renderer.target.width,mirror.position.x]);
  };
  for (const mode of ['low','balanced','high','high']) {
    camera.position.x++;
    draw(mode);
    assert.equal(reflection.uniforms.pnMirrorStrength.value,1);
  }
  draw('high',1);
  assert.equal(reflection.uniforms.pnMirrorStrength.value,0);
  assert.deepEqual(draws,[[256,1],[384,2],[512,3],[512,4]]);
  assert.equal(renderer.target,null);
  assert.equal(wall.parent,model);
});
