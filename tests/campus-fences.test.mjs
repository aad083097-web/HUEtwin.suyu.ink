import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';

const three = new URL('../libs/three/build/three.module.js', import.meta.url).href;
const addons = new URL('../libs/three/examples/jsm/', import.meta.url);
registerHooks({resolve(specifier, context, next) {
  if (specifier === 'three') return next(three, context);
  if (specifier.startsWith('three/addons/')) return next(new URL(specifier.slice(13), addons).href, context);
  return next(specifier, context);
}});
const T = await import('three');
const {splitFenceDetails} = await import('../js/campusBatches.js');

test('splitting a transformed fence keeps all triangle indices and its world transform', () => {
  const root = new T.Group();
  root.position.set(50, 9, 11);
  root.scale.setScalar(1.8);
  const parent = new T.Group();
  parent.rotation.y = .4;
  root.add(parent);
  const source = new T.Mesh(new T.BoxGeometry(280, 3, .4), new T.MeshStandardMaterial());
  source.name = '校园围墙__围墙深色铁栅栏';
  source.position.set(5, 7, -20);
  source.castShadow = true;
  parent.add(source);

  const [section] = splitFenceDetails(root);
  root.updateMatrixWorld(true);
  assert.ok(section.children.length > 1);
  assert.equal(source.visible, false);
  const indices = [];
  for (const tile of section.children) {
    assert.ok(tile.matrixWorld.equals(source.matrixWorld));
    assert.equal(tile.castShadow, true);
    assert.equal(tile.geometry.attributes.position, source.geometry.attributes.position);
    indices.push(...tile.geometry.index.array);
  }
  assert.deepEqual(indices.sort((a,b)=>a-b), [...source.geometry.index.array].sort((a,b)=>a-b));
});
