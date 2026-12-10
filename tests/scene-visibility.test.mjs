import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const threeURL = new URL('../libs/three/build/three.module.js', import.meta.url).href;
registerHooks({ resolve(specifier, context, next) {
  return next(specifier === 'three' ? threeURL : specifier, context);
} });
const T = await import('three');
const {createSceneVisibility} = await import('../js/sceneVisibility.js');

function setup() {
  const scene = new T.Scene();
  const shadow = new T.DirectionalLight();
  const renderer = {domElement:{width:960,height:540},shadowMap:{enabled:true}};
  const camera = new T.PerspectiveCamera(60, 16/9, .5, 300);
  const wall = new T.Mesh(new T.PlaneGeometry(10,8), new T.MeshBasicMaterial());
  wall.name = '主体外墙';
  wall.position.set(-1, 0, -10);
  const box = (x, y, z) => {
    const mesh = new T.Mesh(new T.BoxGeometry(1,1,1), new T.MeshBasicMaterial());
    mesh.position.set(x,y,z);
    scene.add(mesh);
    return mesh;
  };
  const blocked = box(-4,3,-18);
  const gap = box(8,3,-18);
  const foreground = box(-2,1,-7);
  scene.add(wall);
  const visibility = createSceneVisibility(scene, {mobile:false,shadow});
  visibility.attach(scene,{extractWalls:true});
  function begin() {
    camera.updateMatrixWorld();
    scene.onBeforeRender(renderer,scene,camera,null);
  }
  return {scene, camera, shadow, blocked, gap, foreground, begin, visibility};
}

test('opaque wall coverage hides only wholly blocked bounds and restores scene state', () => {
  const {scene, camera, blocked, gap, foreground, begin, visibility} = setup();
  begin();
  assert.equal(blocked.visible,false);
  assert.equal(gap.visible,true);
  assert.equal(foreground.visible,true);
  assert.equal(visibility.stats.occluded,1);
  scene.onAfterRender();
  assert.equal(blocked.visible,true);
  camera.position.set(-4,3,-13);
  camera.lookAt(blocked.position);
  begin();
  assert.equal(blocked.visible,true);
  scene.onAfterRender();
});

test('occlusion retains shadow casters while the shadow map is updating', () => {
  const {scene, shadow, blocked, begin} = setup();
  blocked.castShadow=true;
  shadow.castShadow=true;
  shadow.shadow.autoUpdate=false;
  shadow.shadow.needsUpdate=true;
  begin();
  assert.equal(blocked.visible,true);
  scene.onAfterRender();
  shadow.shadow.needsUpdate=false;
  begin();
  assert.equal(blocked.visible,false);
  scene.onAfterRender();
});
