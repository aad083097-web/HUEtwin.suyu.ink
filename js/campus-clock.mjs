// Shared launch epoch in Beijing time. Deploys and process restarts do not reset it.
export const WORLD_EPOCH = Date.UTC(2026, 10, 30, 16);
export const SECONDS_PER_GAME_MINUTE = .5;
const WORLD_SEED = 0x48454245;
const DRILL_SECONDS_PER_MINUTE = 2;
export const DAYS_PER_SEASON = 10;
const MINUTES_PER_DAY = 1440;
const FIRST_NIGHT = 21 * 60 + 30;
const SEASONS = ['autumn', 'winter', 'spring', 'summer'];
export const SEASON_LABELS = { autumn: '秋', winter: '冬', spring: '春', summer: '夏' };
/** 第 day 天所处的季节、本季已过天数与距离下一季还有几天（0 = 今天是本季最后一天） */
export function seasonProgress(day) {
  const index = Math.floor((day - 1) / DAYS_PER_SEASON) % SEASONS.length;
  const elapsed = ((day - 1) % DAYS_PER_SEASON) + 1;
  return {
    key: SEASONS[index],
    label: SEASON_LABELS[SEASONS[index]],
    dayInSeason: elapsed,
    daysLeft: DAYS_PER_SEASON - elapsed,
    nextKey: SEASONS[(index + 1) % SEASONS.length],
    nextLabel: SEASON_LABELS[SEASONS[(index + 1) % SEASONS.length]],
  };
}

const WEATHER_POOLS = {
  summer: ['sunny', 'sunny', 'clear', 'clouds', 'cloudy'],
  winter: ['sunny', 'sunny', 'clear', 'cloudy'],
};
const WARM_WEATHER = ['sunny', 'sunny', 'sunny', 'sunny', 'sunny', 'clear', 'clear', 'clouds', 'cloudy'];
const CLEAR_SKIES = new Set(['sunny', 'clear']);
const FOG_INTERVAL = 8;
const SHORT_PRECIPITATION_DAYS = 4;

function weatherHash(seed, day) {
  let n = (seed ^ Math.imul(day, 0x9e3779b1)) >>> 0;
  n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
  n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
  return (n ^ (n >>> 15)) >>> 0;
}

function precipitationDays(seed, seasonStart) {
  const days = Array.from({length: DAYS_PER_SEASON}, (_, index) => seasonStart + index);
  return days.sort((a, b) => weatherHash(seed, a) - weatherHash(seed, b))
    .slice(0, 1 + SHORT_PRECIPITATION_DAYS);
}

export function dailyForecast(seed, day) {
  const index = Math.floor((day - 1) / DAYS_PER_SEASON);
  const season = SEASONS[index % SEASONS.length];
  const n = weatherHash(seed, day);
  const fogBlock = Math.floor((day - 1) / FOG_INTERVAL);
  const fogDay = weatherHash(seed ^ 0x82771415, fogBlock + 1) % FOG_INTERVAL;
  const morningFog = (day - 1) % FOG_INTERVAL === fogDay;
  const rank = precipitationDays(seed, index * DAYS_PER_SEASON + 1).indexOf(day);
  const pool = WEATHER_POOLS[season] ?? WARM_WEATHER;
  const weather = pool[n % pool.length];
  if (rank === -1) return {season, weather, morningFog, precipitation: null, startsAt: 0, duration: 0,
    afterRainFog: 0, cloudsBefore: 0, cloudsAfter: 0};
  const timing = weatherHash(seed ^ 0x5600ea59, day);
  const duration = rank === 0 ? MINUTES_PER_DAY : 180 + (timing % 121);
  const startsAt = (timing >>> 9) % (MINUTES_PER_DAY - duration + 1);
  const precipitation = season === 'winter' ? 'snowy' : 'rainy';
  const fogRoll = weatherHash(seed ^ 0x6a09e667, day);
  const afterRainFog = precipitation === 'rainy' && fogRoll % 3 === 0 ? 45 + ((fogRoll >>> 8) % 46) : 0;
  const cloudRoll = weatherHash(seed ^ 0x510e527f, day);
  const cloudsBefore = 10 + (cloudRoll % 51);
  const cloudsAfter = 10 + ((cloudRoll >>> 12) % 51);
  return {season, weather, morningFog, precipitation, startsAt, duration, afterRainFog, cloudsBefore, cloudsAfter};
}

export function createCampusClock({ now = Date.now } = {}) {
  let correction = 0, lastServerTime = 0, privateOffset = 0, drill = null;
  let forecastDay = 0, forecast, yesterday, tomorrow;
  const worldMinute = () => Math.max(0, now() + correction - WORLD_EPOCH) / (1000 * SECONDS_PER_GAME_MINUTE);
  function sample() {
    const minute = worldMinute() + privateOffset;
    const day = Math.floor(minute / MINUTES_PER_DAY) + 1;
    if (forecastDay !== day) {
      forecastDay = day;
      forecast = dailyForecast(WORLD_SEED, day);
      yesterday = day > 1 ? dailyForecast(WORLD_SEED, day - 1) : null;
      tomorrow = dailyForecast(WORLD_SEED, day + 1);
    }
    const minuteOfDay = minute % MINUTES_PER_DAY;
    const end = forecast.startsAt + forecast.duration;
    const rainFog = (minuteOfDay >= end && minuteOfDay < end + forecast.afterRainFog)
      || (yesterday && minuteOfDay < yesterday.startsAt + yesterday.duration + yesterday.afterRainFog - MINUTES_PER_DAY);
    const overcast = (minuteOfDay >= forecast.startsAt - forecast.cloudsBefore && minuteOfDay < forecast.startsAt)
      || (minuteOfDay >= end && minuteOfDay < end + forecast.cloudsAfter)
      || (yesterday && minuteOfDay < yesterday.startsAt + yesterday.duration + yesterday.cloudsAfter - MINUTES_PER_DAY)
      || minuteOfDay >= MINUTES_PER_DAY + tomorrow.startsAt - tomorrow.cloudsBefore;
    const weather = forecast.precipitation && minuteOfDay >= forecast.startsAt && minuteOfDay < end
      ? forecast.precipitation : rainFog ? 'foggy' : overcast ? 'overcast' : forecast.weather;
    return { day, season: forecast.season, weather, hours: minuteOfDay / 60, morningFog: forecast.morningFog, ...drill };
  }
  function waitForStars() {
    if (drill) return false;
    const world = worldMinute();
    const minute = world + privateOffset;
    const currentDay = Math.floor(minute / MINUTES_PER_DAY) + 1;
    for (let d = currentDay; d < currentDay + 32; d++) {
      const night = (d - 1) * MINUTES_PER_DAY + FIRST_NIGHT;
      const forecast = dailyForecast(WORLD_SEED, d);
      if (night > minute && CLEAR_SKIES.has(forecast.weather) && !forecast.precipitation) {
        privateOffset = night - world;
        return true;
      }
    }
    return false;
  }
  return {
    sample, waitForStars,
    worldSeason:()=>Math.floor(worldMinute()/(MINUTES_PER_DAY*DAYS_PER_SEASON)),
    synchronize(serverTime, roundTrip = 0) {
      if (Number.isSafeInteger(serverTime) && serverTime >= WORLD_EPOCH &&
          serverTime > lastServerTime && Number.isFinite(roundTrip) && roundTrip >= 0 && roundTrip <= 3500) {
        lastServerTime = serverTime;
        correction = serverTime + roundTrip * .5 - now();
      }
    },
    resumeWorld() { privateOffset = 0; },
    tick(realSeconds) {
      if (drill && realSeconds > 0) {
        drill.hours = (drill.hours + realSeconds / DRILL_SECONDS_PER_MINUTE / 60) % 24;
      }
    },
    startDrill(kind) {
      if (kind !== 'rain' && kind !== 'snow') return;
      drill = { drill: kind, hours: 18.75, season: kind === 'snow' ? 'winter' : 'autumn', weather: kind === 'snow' ? 'snowy' : 'rainy' };
    },
    endDrill() { drill = null; },
  };
}
