export const CHALLENGE_RULESET = 'campus-echo-2';
export const CHALLENGES = {
  rain: { name: '雨夜送件', seconds: 420, silver: 270, gold: 205, lampDrain: .26, darkCost: 32 },
  snow: { name: '雪夜送件', seconds: 390, silver: 255, gold: 190, lampDrain: .32, darkCost: 42 },
  race: { name: '校园计时骑行', seconds: 330, silver: 210, gold: 150 },
};
export const FORKS = {
  shortcut: { name: '樱花大道', x: -110, z: 99, energyCost: 24 },
  lit: { name: '路灯大道', x: 7, z: 113, charge: 38 },
};
export const BIKE_POWER = { moving: .30, sprint: .57, recovery: .22, lowEnergy: 22, repair: 30, darkEnergyCost: 12 };

export function runChallenge(q, dt, pedaling, sprinting) {
  q.seconds = Math.max(0, q.seconds - dt);
  if (!q.race) {
    const rate = pedaling ? (sprinting ? BIKE_POWER.sprint : BIKE_POWER.moving) : -BIKE_POWER.recovery;
    q.energy = Math.min(100, Math.max(0, q.energy - rate * dt));
    if (q.lit) q.battery = Math.max(0, q.battery - CHALLENGES[q.kind].lampDrain * dt);
    if (q.battery <= 0) q.lit = false;
  }
  return q.seconds <= 0 ? '时间用完了' : q.energy <= 0 ? '体力用尽了' : '';
}

export function crossFork(q) {
  if (q.race || q.index !== 2 || q.checkpoint || !FORKS[q.choice]) return '';
  q.checkpoint = true;
  if (q.choice === 'lit') {
    q.energy = 100;
    q.battery = Math.min(100, q.battery + FORKS.lit.charge);
    return '补给完成：体力已补满，手电充电';
  }
  const cost = CHALLENGES[q.kind].darkCost;
  const enoughCharge = q.lit && q.battery >= cost;
  q.energy = Math.max(0, q.energy - FORKS.shortcut.energyCost - (enoughCharge ? 0 : BIKE_POWER.darkEnergyCost));
  if (q.lit) q.battery = Math.max(0, q.battery - cost);
  if (!q.battery) q.lit = false;
  return enoughCharge ? '已通过近路：消耗体力与电量' : '已通过近路：照明不足，额外消耗体力';
}

export function challengeResult(q, records) {
  const config = CHALLENGES[q.kind];
  const used = Math.max(1, Math.ceil(config.seconds - q.seconds));
  const grade = used <= config.gold ? '金章' : used <= config.silver ? '银章' : '完赛章';
  const first = !Object.values(records[q.kind] || {}).some(n => Number.isFinite(n) && n > 0);
  const path = q.race ? 'course' : q.choice;
  records[q.kind] ??= {};
  const previous = records[q.kind][path];
  const personalBest = !previous || used < previous;
  if (personalBest) records[q.kind][path] = used;
  return { used, grade, first, personalBest };
}
