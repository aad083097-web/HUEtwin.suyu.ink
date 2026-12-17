import * as THREE from 'three';

// Lens mesh names in the published fixture assets, keyed by the asset's content hash.
export const LENSES = {
  'af5d73452db79332d53ada8da321edb6a852c8b2816f53c5ab6cc68acc42e883': ['part_003'],
  '5967b251256437860c9a1ea081044dd1f5c1deef3831200590c51e7c599258e9': ['part_004', 'part_006', 'part_008', 'part_010'],
  '8ba26f58d35f8d0add7f5fa76d978cd4475578cb256962d34d0617bfe83a39b4': ['part_007'],
  '3ce571ec3d2ef83b51a066548ead7c10689507468288d84fde36aaad91c3bd90': ['part_007', 'part_012'],
};

// 同一模型灯罩的材质原本被逐盏克隆；改为按源材质共享（夜景 setWeight 对同模型统一调光），
// 这样多个同型号投放路灯的灯罩可以在 batchPlacements 里实例化合批。
const lensMaterialCache = new WeakMap();
export function placementLampLenses(root, type, layer) {
  const lenses = [];
  const names = LENSES[type.model];
  const box = new THREE.Box3();
  root.updateWorldMatrix(true, true);
  root.traverse(mesh => {
    if (!mesh.isMesh || Array.isArray(mesh.material) || !mesh.material.emissive) return;
    const name = mesh.userData.name || mesh.name;
    if (!(names ? names.includes(name) : /灯芯|透光罩|发光面|emissive|bulb|lens/i.test(name))) return;
    box.setFromObject(mesh, true);
    if (box.isEmpty()) return;
    const position = layer.worldToLocal(box.getCenter(new THREE.Vector3())).toArray();
    const source = mesh.material;
    let entry = lensMaterialCache.get(source);
    if (!entry) {
      const material = source.clone();
      entry = { material, base: source.emissive.clone() };
      lensMaterialCache.set(source, entry);
    }
    mesh.material = entry.material;
    lenses.push({ position, material: entry.material, base: entry.base });
  });
  return lenses;
}
