import { NodeIO } from '/Users/suyu/.npm-global/lib/node_modules/@gltf-transform/cli/node_modules/@gltf-transform/core/dist/index.js';
import { ALL_EXTENSIONS } from '/Users/suyu/.npm-global/lib/node_modules/@gltf-transform/cli/node_modules/@gltf-transform/extensions/dist/index.js';
import { join, draco, prune } from '/Users/suyu/.npm-global/lib/node_modules/@gltf-transform/cli/node_modules/@gltf-transform/functions/dist/index.js';
import draco3d from '/Users/suyu/.npm-global/lib/node_modules/@gltf-transform/cli/node_modules/draco3dgltf/draco3dgltf.js';
const VEG = /树冠|canop|hedge|shrub|草|lawn|grass|meadow|flower|花|reed|芦苇|绿篱|灌木|绿岛|绿化/i;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(), 'draco3d.decoder': await draco3d.createDecoderModule() });
const doc = await io.read(process.argv[2] || 'p1.glb');
const root = doc.getRoot(); const clones = new Map(); let n = 0;
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh || !VEG.test(node.getName())) continue;
  n++;
  for (const prim of mesh.listPrimitives()) {
    const m = prim.getMaterial(); if (!m) continue;
    if (!clones.has(m)) clones.set(m, m.clone().setName(m.getName() + ' · veg'));
    prim.setMaterial(clones.get(m));
  }
}
console.log('veg nodes', n, 'veg materials', clones.size);
await doc.transform(join({ keepNamed: false }), prune(), draco());
await io.write(process.argv[3] || 'final.glb', doc);
