import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const threeURL = new URL('../libs/three/build/three.module.js', import.meta.url).href;
registerHooks({ resolve(specifier, context, nextResolve) {
  return nextResolve(specifier === 'three' ? threeURL : specifier, context);
} });
const T = await import('three');
const { QUALITY } = await import('../js/quality-tiers.mjs');
const { materialTierFor, applyMaterialTier, applyAnisotropy } = await import('../js/quality-materials.js');
const { setExtraLights, registerExtraLight, extraLightsEnabled } = await import('../js/quality-lights.js');

const std = (defines = {}, extra = {}) => Object.assign(new T.MeshStandardMaterial(), { defines, ...extra });

test('材质分档规则：流畅全 Lambert（水面/玻璃/透明除外），均衡只降植被与路面，高/电影 Standard', () => {
  const wall = std({});
  const grass = std({ IS_VEG: '', IS_GRASS: '' });
  const road = std({ IS_ASPHALT: '' });
  const water = std({ IS_WATER: '' });
  const glass = std({ IS_WINDOW_GLASS: '' });
  const alpha = std({}, { transparent: true });
  const shader = new T.ShaderMaterial();

  assert.equal(materialTierFor(wall, QUALITY.low), 'lambert');
  assert.equal(materialTierFor(grass, QUALITY.low), 'lambert');
  assert.equal(materialTierFor(water, QUALITY.low), 'keep');
  assert.equal(materialTierFor(glass, QUALITY.low), 'keep');
  assert.equal(materialTierFor(alpha, QUALITY.low), 'keep');
  assert.equal(materialTierFor(shader, QUALITY.low), 'keep');

  assert.equal(materialTierFor(wall, QUALITY.balanced), 'standard');
  assert.equal(materialTierFor(grass, QUALITY.balanced), 'lambert');
  assert.equal(materialTierFor(road, QUALITY.balanced), 'lambert');
  assert.equal(materialTierFor(water, QUALITY.balanced), 'keep');
  assert.equal(materialTierFor(wall, QUALITY.high), 'standard');
  assert.equal(materialTierFor(grass, QUALITY.high), 'standard');
  assert.equal(materialTierFor(grass, QUALITY.cinematic), 'standard');
});

test('applyMaterialTier 真正替换/还原材质：Lambert 带 FX_LAMBERT 宏、不复制凹凸贴图', () => {
  const group = new T.Group();
  const wallMat = std({}, { bumpMap: new T.Texture(), roughness: .8 });
  wallMat.name = '砖墙';
  const wall = new T.Mesh(new T.BoxGeometry(), wallMat);
  const grassMat = std({ IS_VEG: '', IS_GRASS: '' });
  const grass = new T.Mesh(new T.BoxGeometry(), grassMat);
  const waterMat = std({ IS_WATER: '' });
  const water = new T.Mesh(new T.BoxGeometry(), waterMat);
  group.add(wall, grass, water);

  assert.equal(applyMaterialTier(group, QUALITY.low), 2);
  assert.ok(wall.material.isMeshLambertMaterial);
  assert.equal(wall.material.name, '砖墙');
  assert.equal(wall.material.defines.FX_LAMBERT, '');
  assert.equal(wall.material.bumpMap, null);
  assert.ok(grass.material.isMeshLambertMaterial);
  assert.equal(water.material, waterMat);
  assert.equal(waterMat.isMeshStandardMaterial, true);

  // 均衡档：墙面恢复 Standard，草仍为 Lambert
  applyMaterialTier(group, QUALITY.balanced);
  assert.equal(wall.material, wallMat);
  assert.ok(grass.material.isMeshLambertMaterial);
  assert.equal(grass.material.defines.FX_LAMBERT, '');

  // 高画质：全部 Standard
  applyMaterialTier(group, QUALITY.high);
  assert.equal(grass.material, grassMat);
  assert.equal(wall.material.bumpMap instanceof T.Texture, true);
});

test('贴图各向异性按档位统一设置，变化时才标记重传', () => {
  const mat = new T.MeshBasicMaterial({ map: new T.Texture() });
  const mesh = new T.Mesh(new T.BoxGeometry(), mat);
  applyAnisotropy(mesh, 2);
  assert.equal(mat.map.anisotropy, 2);
  const version = mat.map.version;
  applyAnisotropy(mesh, 2);
  assert.equal(mat.map.version, version);
  applyAnisotropy(mesh, 4);
  assert.equal(mat.map.anisotropy, 4);
  assert.ok(mat.map.version > version);
});

test('光源预算：氛围灯只随电影档点亮，后注册的灯也继承当前状态', () => {
  const a = { visible: true }, b = { visible: true };
  registerExtraLight(a);
  setExtraLights(false);
  assert.equal(a.visible, false);
  assert.equal(extraLightsEnabled(), false);
  setExtraLights(true);
  assert.equal(a.visible, true);
  registerExtraLight(b);
  assert.equal(b.visible, true);
  setExtraLights(false);
  assert.equal(b.visible, false);
  setExtraLights(false);
});
