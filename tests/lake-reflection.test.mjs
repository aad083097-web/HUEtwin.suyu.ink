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
  const draw = (mode='uhd', ice=0) => reflection.render(renderer,scene,camera,sky,mode,ice);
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
  assert.throws(() => draw('uhd'), /draw interrupted/);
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
  draw('uhd',1);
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

test('uhd reflection follows every camera step and releases its target on downgrade', () => {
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

test('分档倒影：流畅关闭、均衡 256 每 2 帧无树、高画质 512 每 2 帧树减半、电影 640 每帧完整场景', () => {
  const {reflection, camera, renderer, water, sky, draw} = setup();
  const model = new T.Group();
  const wall = new T.Mesh(new T.BoxGeometry(8,10,4),new T.MeshBasicMaterial({name:'砖墙 3'}));
  wall.position.set(0,6,-22);
  model.add(wall);
  reflection.prepare(model, [[-10,-19,1,4,8], [0,-19,1,4,8], [10,-19,1,4,8]], sky);
  assert.equal(reflection.stats.trees, 3);
  assert.ok(reflection.stats.shoreTriangles > 20);
  const draws = [];
  let shoreScene = null;
  renderer.render = (scene, mirror) => {
    shoreScene = scene;
    assert.equal(scene.children.length,3);
    assert.equal(scene.children[2].material, sky.material);
    assert.ok(scene.children[2].position.equals(mirror.position));
    draws.push([renderer.target.width, mirror.position.x, scene.children[1].count]);
  };
  // 流畅：不渲染镜面 pass
  camera.position.x++;
  draw('low');
  assert.equal(reflection.uniforms.pnMirrorStrength.value, 0);
  assert.equal(reflection.stats.active, false);
  // 均衡：256×144，每 2 帧一次，不画树冠
  camera.position.x++;
  draw('balanced');
  camera.position.x++;
  draw('balanced');            // 跳过的帧沿用上一帧贴图
  camera.position.x++;
  draw('balanced');
  // 高画质：512×288，每 2 帧一次，树冠减半（3 → 1）
  camera.position.x++;
  draw('high');
  camera.position.x++;
  draw('high');                // 跳过
  camera.position.x++;
  draw('high');
  // 电影：640×360 完整场景（真实 scene，不再是岸景）
  camera.position.x++;
  let fullScene = null;
  renderer.render = (scene, mirror) => { fullScene = scene; };
  draw('uhd');
  assert.notEqual(fullScene, shoreScene);
  camera.position.x++;
  draw('uhd');           // 每帧更新
  // 冰面：关闭
  draw('high', 1);
  assert.equal(reflection.uniforms.pnMirrorStrength.value, 0);
  assert.deepEqual(draws, [
    [256, 2, 0], [256, 4, 0],
    [512, 5, 1], [512, 7, 1],
  ]);
  assert.equal(reflection.stats.treeInstances, 1);
  assert.equal(renderer.target, null);
  assert.equal(wall.parent, model);
});

test('日漫描边取水面深度，切回后恢复透明水面的原设置', () => {
  const {reflection,water}=setup();
  water.material.transparent=true;
  water.material.depthWrite=false;
  reflection.setAnimeDepth(true);
  reflection.setAnimeDepth(true);
  assert.equal(water.material.depthWrite,true);
  assert.equal(water.material.transparent,true);
  reflection.setAnimeDepth(false);
  assert.equal(water.material.depthWrite,false);
});

test('冬季积雪和枯黄不让开放水面结冰', async () => {
  const {SeasonSystem}=await import('../js/season.js');
  const {WeatherSystem}=await import('../js/weather.js');
  const {composeClimate}=await import('../js/climate.js');
  const season=new SeasonSystem(), weather=new WeatherSystem();
  for (const [key,sky] of [['autumn','clear'],['winter','clear'],['winter','snowy']]) {
    season.set(key); season.blend.jump();
    weather.set(sky); weather.blend.jump();
    const p=composeClimate(season.values,weather.values,12);
    assert.equal(p.ice,0);
    assert.ok(p.grassCure>.8);
    if(key==='winter') assert.ok(p.snowCover>=.75);
    if(sky==='snowy') assert.ok(p.snow>0);
  }
});
