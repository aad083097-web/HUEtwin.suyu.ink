import { Box3, BufferGeometry, DoubleSide, Float32BufferAttribute, LinearSRGBColorSpace, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { addWindowCharts, isWindowGlass } from './windowGlass.js?v=20261217-jlu7';

import { fenceSections } from './campusBatches.js?v=20261216-midsummer6';
import { tierOf } from './quality-tiers.mjs';

const ATTRIBUTES = ['position', 'normal', 'uv', 'uv1', 'color'];
// 视野外/远处的建筑细件区块默认不加载，仅在靠近或朝向该方向时按需流式加载以节省显存与帧率
const PREFETCH_RADIUS = 260;
const RELEASE_RADIUS = 380;
const MOBILE_PREFETCH_RADIUS = 95;
const MOBILE_RELEASE_RADIUS = 155;
const RELEASE_DELAY = 8000;
const MAGIC = 0x31445a43; // CZD1
const shellMaterial = new MeshStandardMaterial({color:0x6d453c,roughness:.9,side:DoubleSide});

function createShell(rings, model) {
  if (!rings?.length) return null;
  const positions = [];
  for (const [low, high, ...points] of rings) {
    for (let i=0; i<points.length; i+=2) {
      const j=(i+2)%points.length;
      const a=points[i], b=points[i+1], c=points[j], d=points[j+1];
      positions.push(a,low,b,c,low,d,c,high,d,a,low,b,c,high,d,a,high,b);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
  geometry.computeVertexNormals();
  const shell = new Mesh(geometry,shellMaterial);
  shell.name = '远景建筑立面后衬';
  shell.userData.skipBatch = true;
  shell.receiveShadow = true;
  model.add(shell);
  return shell;
}

const yieldMain = () => new Promise(resolve => setTimeout(resolve, 0));

export function registerBuildingTargets(model) {
  const targets = new Map();
  model.traverse(node => {
    const {streamNode, streamParts, streamEmpty = 0} = node.userData;
    if (!Number.isSafeInteger(streamNode) || !streamParts) return;
    const parts = node.isMesh ? [node] : node.children.filter(child => child.isMesh);
    for (const [index, mesh] of parts.entries()) {
      if (!(streamParts & (1 << index))) continue;
      const empty = Boolean(streamEmpty & (1 << index));
      mesh.userData.streamBuildingPart = true;
      mesh.userData.skipBatch = true;
      if (empty) mesh.visible = false;
      targets.set(streamNode * 16 + index, {mesh, proxy:mesh.geometry, empty});
    }
  });
  return targets;
}

export function createBuildingStream(zones, { cache, manifestUrl, model, targets, mobile, changed, mode }) {
  // 分区资源按档位（quality-tiers.mjs zone）：常驻上限 2/3/4/5、
  // 预取 70/80/95/110m、释放 120/135/155/180m、释放延迟 1.0/1.5/1.5/1.5s。
  let prefetchRadius = PREFETCH_RADIUS, releaseRadius = RELEASE_RADIUS;
  let residentCap = Infinity, releaseDelay = RELEASE_DELAY;
  function setQuality(nextMode) {
    const zone = tierOf(nextMode).zone;
    prefetchRadius = zone.prefetch;
    releaseRadius = zone.release;
    residentCap = zone.resident;
    releaseDelay = zone.releaseDelay;
  }
  setQuality(mode ?? (mobile ? 'low' : 'balanced'));
  const decoder = new DRACOLoader().setDecoderPath('./libs/draco/').setWorkerLimit(mobile ? 1 : 2);
  const local = new Vector3(), previous = new Vector3(), projected = new Vector3();
  const direction = new Vector3(), velocity = new Vector3();
  let nextUpdate = 0, previousAt, decoding = null, warming = null, ready = null;
  const stats = { total: zones.length, resident: 0, peakResident: 0, loaded: 0, unloaded: 0, warmed: 0 };
  const list = zones.map(asset => ({
    asset,
    shell: createShell(asset.shells, model),
    box: new Box3(new Vector3(...asset.bounds.slice(0,3)), new Vector3(...asset.bounds.slice(3))),
    state: 'cold',
    retryAt: 0,
    enteredAt: 0,
  }));
  async function fetchZone(zone, lowPriority) {
    const url = new URL(zone.asset.file, manifestUrl);
    url.searchParams.set('v', zone.asset.revision);
    try {
      const saved = await cache?.match(url.href);
      if (saved) {
        const data = await saved.arrayBuffer();
        if (data.byteLength === zone.asset.bytes && new DataView(data).getUint32(0,true) === MAGIC) return data;
        await cache.delete(url.href);
      }
    } catch {
      // An unavailable disk cache should not prevent a nearby load.
    }
    const response = await fetch(url, {priority:lowPriority ? 'low' : 'auto'});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.arrayBuffer();
    if (data.byteLength !== zone.asset.bytes || new DataView(data).getUint32(0,true) !== MAGIC) throw new Error('建筑区块文件无效');
    if (cache) await cache.put(url.href, new Response(data)).catch(() => {});
    return data;
  }

  async function decodeZone(zone) {
    const buffer = await fetchZone(zone, false);
    const view = new DataView(buffer);
    if (view.byteLength < 4 || view.getUint32(0,true) !== MAGIC) throw new Error('建筑区块头无效');
    const entries = [];
    const seen = new Set();
    let yieldAt = performance.now() + 4;
    try {
      for (let offset = 4; offset < view.byteLength;) {
        if (offset + 16 > view.byteLength) throw new Error('建筑区块记录无效');
        const id = view.getUint32(offset,true), size = view.getUint32(offset+4,true);
        const target = targets.get(id);
        if (!size || !target || seen.has(id) || offset+16+size > view.byteLength) throw new Error('建筑网格映射无效');
        seen.add(id);
        const ids = {}, types = {};
        for (const [index, name] of ATTRIBUTES.entries()) {
          const attributeId = view.getUint8(offset+8+index);
          if (attributeId === 255) continue;
          ids[name] = attributeId;
          types[name] = 'Float32Array';
        }
        if (ids.position === undefined) throw new Error('建筑网格缺少坐标');
        const geometry = await decoder.decodeGeometry(buffer.slice(offset+16,offset+16+size), {
          attributeIDs:ids, attributeTypes:types, useUniqueIDs:true, vertexColorSpace:LinearSRGBColorSpace,
        });
        if (!geometry.attributes.normal) geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
        const entry = {target, geometry};
        entries.push(entry);
        const sections = fenceSections(target.mesh, geometry);
        let result = sections.next();
        while (!result.done) {
          if (performance.now() >= yieldAt) {
            await yieldMain();
            yieldAt = performance.now() + 4;
          }
          result = sections.next();
        }
        entry.sections = result.value;
        if (isWindowGlass(target.mesh.material)) addWindowCharts(geometry);
        offset += 16 + size;
        if (performance.now() >= yieldAt) {
          await yieldMain();
          yieldAt = performance.now() + 4;
        }
      }
      return entries;
    } catch (error) {
      for (const {geometry} of entries) geometry.dispose();
      throw error;
    }
  }

  function warn(zone, error) {
    zone.retryAt = performance.now() + 6000;
    console.warn('[建筑区块]', zone.asset.cell, error);
  }

  function switchGeometry(zone, detailed) {
    for (const {target, geometry, sections} of zone.entries) {
      const {mesh, proxy, empty} = target;
      mesh.geometry = detailed ? geometry : proxy;
      mesh.visible = detailed ? !sections : !empty;
      if (sections) {
        if (detailed) mesh.parent.add(sections);
        else {
          sections.removeFromParent();
          for (const tile of sections.children) tile.geometry.dispose();
        }
      }
      if (!detailed) geometry.dispose();
    }
    if (zone.shell) zone.shell.visible = !detailed && !paused;
    stats.resident += detailed ? 1 : -1;
    stats.peakResident = Math.max(stats.peakResident, stats.resident);
    if (detailed) stats.loaded++;
    else {
      stats.unloaded++;
      zone.entries = null;
    }
    changed();
  }

  let paused = false;
  function update(camera, now, mode) {
    if (now < nextUpdate) return;
    nextUpdate = now + 100;
    if (paused !== (mobile && mode === 'low')) {
      paused = mobile && mode === 'low';
      for (const zone of list) if (zone.shell) zone.shell.visible = !paused && zone.state !== 'resident';
      changed();
    }
    if (paused) {
      // Discard any late decode and retire at most one resident cell per tick.
      previousAt = undefined;
      if (ready) {
        for (const {geometry, sections} of ready.entries) {
          geometry.dispose();
          for (const tile of sections?.children ?? []) tile.geometry.dispose();
        }
        ready.entries = null;
        ready.state = cache ? 'cached' : 'cold';
        ready = null;
      }
      if (stats.resident) {
        const zone = list.find(z => z.state === 'resident');
        switchGeometry(zone, false);
        zone.state = cache ? 'cached' : 'cold';
      }
      return;
    }
    camera.getWorldPosition(local).sub(model.position).divide(model.scale);
    if (previousAt !== undefined) {
      velocity.subVectors(local, previous).multiplyScalar(1000 / Math.max(100, now - previousAt));
      velocity.y = 0;
      velocity.clampLength(0, 125);
    }
    previous.copy(local);
    previousAt = now;
    camera.getWorldDirection(direction);
    direction.y = 0;
    direction.normalize().multiplyScalar(120);
    projected.copy(local).add(direction).addScaledVector(velocity, 1.8);
    let nearest, nearestScore = Infinity, prefetch, prefetchScore = Infinity, evict;
    for (const zone of list) {
      const min = zone.box.min, max = zone.box.max;
      const distance = Math.hypot(Math.max(min.x-local.x,0,local.x-max.x), Math.max(min.z-local.z,0,local.z-max.z));
      const ahead = Math.hypot(Math.max(min.x-projected.x,0,projected.x-max.x), Math.max(min.z-projected.z,0,projected.z-max.z));
      // 距离大于 115m 且位于镜头身后方向的区块暂不触发流式加载，彻底节省看不见区域的性能
      const cx = (min.x + max.x) * .5 - local.x, cz = (min.z + max.z) * .5 - local.z;
      const inFront = distance <= 115 || (cx * direction.x + cz * direction.z) >= -20 * 120;
      zone.distance = distance;
      const score = inFront ? Math.min(distance, ahead + 75) : Infinity;
      if (zone.state === 'resident') {
        if (distance < releaseRadius) zone.enteredAt = now;
        else if (now - zone.enteredAt > releaseDelay && (!evict || distance > evict.distance)) evict = zone;
      } else if ((zone.state === 'cold' || zone.state === 'cached') && now >= zone.retryAt) {
        if (score < prefetchRadius && score < nearestScore) {
          nearest = zone;
          nearestScore = score;
        }
        if (zone.state === 'cold' && cache && score < prefetchScore) {
          prefetch = zone;
          prefetchScore = score;
        }
      }
    }
    // Keep proxies for distant cells. Hysteresis prevents swapping equally near cells.
    const cap = mobile && (mode === 'cinematic' || mode === 'anime' || mode === 'rainnight') ? Math.min(4, residentCap) : residentCap;
    if(stats.resident>=cap){
      const far=list.filter(z=>z.state==='resident').sort((a,b)=>b.distance-a.distance)[0];
      if(stats.resident>cap || (ready&&ready.distance+25<far.distance))evict=far;
      if(nearest&&nearest.distance+25>=far.distance)nearest=null;
    }
    if(evict){
      switchGeometry(evict,false);
      evict.state=cache?'cached':'cold';
    }
    if (ready) {
      const zone = ready;
      ready = null;
      if (zone.distance < releaseRadius && stats.resident<cap) {
        zone.enteredAt = now;
        zone.state = 'resident';
        switchGeometry(zone,true);
      } else {
        for (const {geometry, sections} of zone.entries) {
          geometry.dispose();
          for (const tile of sections?.children ?? []) tile.geometry.dispose();
        }
        zone.entries = null;
        zone.state = cache ? 'cached' : 'cold';
      }
    }
    if (!decoding && nearest) {
      nearest.state = 'decoding';
      decoding = nearest;
      void decodeZone(nearest).then(entries => {
        nearest.entries = entries;
        nearest.state = 'ready';
        ready = nearest;
      }).catch(error => {
        nearest.state = 'cold';
        warn(nearest,error);
      }).finally(() => { decoding = null; });
    } else if (!decoding && !warming && prefetch && velocity.lengthSq() < 25) {
      prefetch.state = 'warming';
      warming = prefetch;
      void fetchZone(prefetch,true).then(() => {
        prefetch.state = 'cached';
        stats.warmed++;
      }).catch(error => {
        prefetch.state = 'cold';
        warn(prefetch,error);
      }).finally(() => { warming = null; });
    }
  }
  return {update, stats, setQuality};
}
