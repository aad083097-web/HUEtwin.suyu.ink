import * as THREE from 'three';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';

export const ROAD_MARKING = /虚线|实线|标线|斑马线|铺花|盲道|细缝|压缝|车道黄|道路中线|^校园材质 65$/;
const CENTER_PAINT = /车道黄|道路黄色虚线/;
const ASPHALT = /校园道路$|校园车行路网|沥青|灰色硬化|^道路(?:\s+\d+)?$/;
const PAVING = /铺装|石砖|石材|步道|人行道|砖红|水泥|红砖|停车铺地|广场.*(?:铺地|铺面)|地砖|^校园材质 32$/;

export function roadKind(name, material = '') {
  if (material === '精工湖土质步道' || /土质步道/.test(name)) return 'dirt';
  if (ROAD_MARKING.test(material || name) || /草|裸地|绿化|雕塑|金属|路缘|侧石|墙|栏杆|台阶|橙砖|窗/.test(material || name)) return '';
  if (/石子路铺装|石子铺装/.test(material) || /石子铺装/.test(name)) return 'cobblestone';
  if (ASPHALT.test(material) || ASPHALT.test(name)) return 'asphalt';
  return PAVING.test(material) || PAVING.test(name) ? 'paving' : '';
}

export function applyRoadSurfaces(model) {
  const finishes = new Map();
  const whitePaint = new THREE.MeshLambertMaterial({
    name: '道路中线 · 哑光白漆', color: '#e5e5df', side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
  });
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.userData.name || mesh.name;
    const finish = source => {
      if (CENTER_PAINT.test(source.name)) return whitePaint;
      if (source.defines?.IS_VEG !== undefined) return source;
      const surface = roadKind(name, source.name);
      const kind = surface === 'paving' && /square__|plaza|广场/.test(name) ? 'plaza' : surface;
      const marking = ROAD_MARKING.test(source.name) && (/路|广场|砖|铺装|停车/.test(name) || /^标线(?:\s+\d+)?$|^校园材质 65$/.test(source.name));
      if (!kind && !marking) return source;
      const libraryStone = name.startsWith('library_square__') && kind === 'plaza';
      const key = source.id + ':' + (marking ? 'marking' : kind) + ':' + libraryStone;
      if (finishes.has(key)) return finishes.get(key);
      const material = source.clone();
      Object.assign(material, {
        polygonOffset: true, polygonOffsetFactor: marking ? -3 : kind === 'plaza' ? -2 : -1,
        polygonOffsetUnits: marking ? -9 : kind === 'plaza' ? -6 : -3,
      });
      if (libraryStone) {
        const accent = name.includes('深灰铺装');
        material.polygonOffset = accent;
        material.polygonOffsetFactor = source.polygonOffsetFactor;
        material.polygonOffsetUnits = source.polygonOffsetUnits;
      }
      // MeshStandardMaterial.clone does not copy shader callbacks.
      if (kind !== 'plaza' && source.customProgramCacheKey().startsWith('library-preview-')) {
        material.onBeforeCompile = source.onBeforeCompile;
        material.customProgramCacheKey = source.customProgramCacheKey;
      } else {
        delete material.userData.fxPatched;
        patchMaterial(material, kind && (!source.map || kind === 'plaza') && material.isMeshStandardMaterial ? kind : 'base');
      }
      if (kind && !marking && !/墙|陶砖红棕/.test(name + source.name) && material.isMeshStandardMaterial) {
        material.defines = { ...material.defines, IS_NIGHT_GROUND: '' };
      }
      finishes.set(key, material);
      return material;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(finish) : finish(mesh.material);
    if (mesh.material === whitePaint) mesh.castShadow = false;
  });
}
