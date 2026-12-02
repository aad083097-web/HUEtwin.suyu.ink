const approach = 1.55;
const separate = 2.25;

export function createCatEncounters(random = Math.random) {
  let contacts = new Set();
  const nextEncounter = new Map();
  return function scan(cats, now, canFight) {
    const current = new Set(), fights = [];
    for (let i = 0; i < cats.length; i++) {
      const a = cats[i];
      for (let j = i + 1; j < cats.length; j++) {
        const b = cats[j];
        const key = a.id < b.id ? a.id + '/' + b.id : b.id + '/' + a.id;
        const gap = Math.abs(a.floor - b.floor) > .45 ? Infinity : Math.hypot(a.x - b.x, a.z - b.z);
        if (gap >= separate) continue;
        if (contacts.has(key)) {
          current.add(key);
          continue;
        }
        if (gap >= approach || !canFight(a) || !canFight(b)) continue;
        current.add(key);
        if (now < Math.max(nextEncounter.get(a.id) ?? 0, nextEncounter.get(b.id) ?? 0)) continue;
        nextEncounter.set(a.id, now + 21000);
        nextEncounter.set(b.id, now + 21000);
        if (random() < .5) fights.push([a, b]);
      }
    }
    contacts = current;
    return fights;
  };
}
