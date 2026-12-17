let standard=0, basic=0, physical=0, shader=0, other=0, transparent=0, alphaTest=0, normalMap=0, instanced=0, meshes=0, skinned=0, enemies=0;
const mats = new Set();
T.scene.traverse(o => {
  if (o.isInstancedMesh) instanced++;
  if (o.isSkinnedMesh) skinned++;
  if (!o.isMesh) return;
  meshes++;
  const list = Array.isArray(o.material) ? o.material : [o.material];
  for (const m of list) {
    if (!m) continue; mats.add(m);
    if (m.isMeshStandardMaterial) standard++;
    else if (m.isMeshBasicMaterial) basic++;
    else if (m.isMeshPhysicalMaterial) physical++;
    else if (m.isShaderMaterial) shader++;
    else other++;
    if (m.transparent) transparent++;
    if (m.alphaTest > 0) alphaTest++;
    if (m.normalMap) normalMap++;
  }
});
const lights = [];
T.scene.traverseVisible(o => { if (o.isLight) lights.push({ type: o.type, intensity: +o.intensity.toFixed(2), castShadow: !!o.castShadow }); });
const info = T.renderer.info;
return {
  meshes, instancedMeshes: instanced, skinnedMeshes: skinned, uniqueMaterials: mats.size,
  materialSlots: { standard, basic, physical, shader, other, transparent, alphaTest, normalMap },
  lights, memory: { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length },
  heapMB: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576),
  zoneStats: (() => { try { return T.buildingStream?.stats; } catch { return null; } })(),
  visibilityStats: (() => { try { return T.visibility?.stats ?? Object.keys(T.visibility ?? {}); } catch { return null; } })(),
};
