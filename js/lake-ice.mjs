export const ICE_FREEZE_MS = 45_000;
export const ICE_THAW_MS = 24_000;
export const ICE_REPAIR_MS = 24 * 60 * 60 * 1000;
export const ICE_HOLE_RADIUS = 1.65;
export const ICE_MAX_HOLES = 24;
export const ICE_CAST_RANGE = 18;
export const ICE_LANDINGS = 3;
export const ICE_SURFACE_OFFSET = .035;
const SEASON_RESUME_MS = 2 * 60 * 60 * 1000;

const KEY = 'campus-echo-lake-ice-v1';
const clamp01 = n => Math.max(0, Math.min(1, n));
export function freezeThreshold(x, z) {
  return .5 + .22 * Math.sin(x * .074) + .17 * Math.cos(z * .091);
}

export function createLakeIce({ now = Date.now, storage, waterAt, onImpact = () => {} }) {
  let saved;
  try { saved = JSON.parse(storage?.getItem(KEY)); } catch { /* local storage may be disabled */ }
  let holes = Array.isArray(saved?.holes) ? saved.holes
    .filter(h => [h?.x, h?.z, h?.opened].every(Number.isFinite))
    .slice(-ICE_MAX_HOLES) : [];
  let from = 0, winter = false, switchedAt, impacts = [];
  let winterSince = Number.isFinite(saved?.winterSince) ? saved.winterSince : undefined;
  const persist = () => {
    try { storage?.setItem(KEY, JSON.stringify({ winterSince, holes })); } catch { /* session only */ }
  };
  const radius = (hole, at) => ICE_HOLE_RADIUS * clamp01(1 - (at - hole.opened) / ICE_REPAIR_MS);
  const amountAt = at => switchedAt === undefined ? 0 : winter
    ? clamp01(from + (at - switchedAt) / ICE_FREEZE_MS)
    : clamp01(from - (at - switchedAt) / ICE_THAW_MS);

  function setWinter(next) {
    const first = switchedAt === undefined;
    if (!first && next === winter) return;
    const at = now();
    from = amountAt(at);
    winter = next;
    switchedAt = at;
    if (winter) {
      if (first && winterSince !== undefined && winterSince <= at && at-winterSince < SEASON_RESUME_MS) {
        switchedAt = winterSince;
      }
      winterSince = switchedAt - from * ICE_FREEZE_MS;
    } else {
      winterSince = undefined;
      impacts = [];
    }
    if (!first || winter || saved?.winterSince !== undefined) persist();
  }

  function snapshot() {
    const at = now();
    return { amount: amountAt(at), holes: holes.flatMap(h => {
      const r = radius(h, at);
      return r > 0 ? [{ x: h.x, z: h.z, radius: r }] : [];
    }) };
  }

  function covers(x, z) {
    const at = now();
    return amountAt(at) >= freezeThreshold(x, z)
      && !holes.some(h => {
        const r = radius(h, at);
        return r > 0 && (h.x - x) ** 2 + (h.z - z) ** 2 < r * r;
      });
  }

  function land(x, z) {
    if (!winter || !covers(x, z) || waterAt(x, z) === undefined) return false;
    const at = now();
    impacts = impacts.filter(hit => at - hit.at < 12_000);
    let hit = impacts.find(hit => Math.hypot(x - hit.x, z - hit.z) < 1.25);
    if (!hit) {
      hit = { x, z, count: 0, at };
      impacts.push(hit);
    }
    hit.at = at;
    const broken = ++hit.count >= ICE_LANDINGS;
    if (broken) {
      impacts = impacts.filter(other => other !== hit);
      holes = holes.filter(h => radius(h, at) > 0);
      holes.push({ x, z, opened: at });
      if (holes.length > ICE_MAX_HOLES) holes.shift();
      persist();
    }
    onImpact(broken);
    return broken;
  }

  function castTarget(x, z) {
    const at = now();
    let range = ICE_CAST_RANGE;
    let target = null;
    for (const h of holes) {
      if (radius(h, at) <= .22) continue;
      const distance = Math.hypot(x - h.x, z - h.z);
      if (distance < .30 || distance > range) continue;
      const y = waterAt(h.x, h.z);
      if (y === undefined) continue;
      range = distance;
      target = { x: h.x, y, z: h.z };
    }
    return target;
  }

  return { get active() { return winter || amountAt(now()) > 0; }, setWinter, snapshot, covers, land, castTarget };
}
