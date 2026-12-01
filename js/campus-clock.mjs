export const CLOCK_KEY = 'campus-echo-calendar-v1';
export const SECONDS_PER_GAME_MINUTE = 2;
const MINUTES_PER_DAY = 1440;
const INITIAL_MINUTE = 8 * 60 + 40;
const FIRST_NIGHT = 21 * 60 + 30;
const SEASONS = ['autumn', 'winter', 'spring', 'summer'];
const WARM_WEATHER = ['sunny', 'sunny', 'clear', 'clear', 'clouds', 'cloudy', 'rainy', 'rainy', 'foggy'];
const WINTER_WEATHER = ['sunny', 'clear', 'clouds', 'cloudy', 'snowy', 'snowy', 'foggy'];
const CLEAR_SKIES = new Set(['sunny', 'clear']);

export function dailyForecast(seed, day) {
  const season = SEASONS[Math.floor((day - 1) / 12) % SEASONS.length];
  let n = (seed ^ Math.imul(day, 0x9e3779b1)) >>> 0;
  n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
  n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
  n = (n ^ (n >>> 15)) >>> 0;
  const pool = season === 'winter' ? WINTER_WEATHER : WARM_WEATHER;
  return { season, weather: pool[n % pool.length] };
}

export function createCampusClock({ storage, seed = Math.floor(Math.random() * 0x100000000) } = {}) {
  function read() {
    try { return JSON.parse(storage?.getItem(CLOCK_KEY) || 'null'); } catch { return null; }
  }
  const saved = read();
  if (Number.isInteger(saved?.seed) && saved.seed >= 0 && saved.seed <= 0xffffffff) seed = saved.seed;
  let minute = Number.isFinite(saved?.minute) && saved.minute >= 0 && saved.minute < 1e10 ? saved.minute : INITIAL_MINUTE;
  let drill = null;
  let elapsedSinceSave = 0;
  let savedMinute = saved?.minute;
  let forecastDay = 0, forecast;
  function save() {
    if (savedMinute === minute) return;
    try {
      const newest = read();
      if (Number.isFinite(newest?.minute) && newest.minute < 1e10 && newest.minute > minute) return;
      storage?.setItem(CLOCK_KEY, JSON.stringify({ seed, minute }));
      savedMinute = minute;
    } catch { /* foreground clock still runs when storage is unavailable */ }
  }
  function sample() {
    const day = Math.floor(minute / MINUTES_PER_DAY) + 1;
    if (forecastDay !== day) {
      forecastDay = day;
      forecast = dailyForecast(seed, day);
    }
    const worldHours = (minute % MINUTES_PER_DAY) / 60;
    return { day, ...forecast, hours: worldHours, ...drill };
  }
  function tick(realSeconds) {
    if (!(realSeconds > 0)) return;
    minute += realSeconds / SECONDS_PER_GAME_MINUTE;
    if (drill) drill.hours = (drill.hours + realSeconds / SECONDS_PER_GAME_MINUTE / 60) % 24;
    elapsedSinceSave += realSeconds;
    if (elapsedSinceSave >= 15) { elapsedSinceSave = 0; save(); }
  }
  function waitForStars() {
    if (drill) return false;
    const currentDay = Math.floor(minute / MINUTES_PER_DAY) + 1;
    for (let d = currentDay; d < currentDay + 32; d++) {
      const start = (d - 1) * MINUTES_PER_DAY;
      const night = start + FIRST_NIGHT;
      if (night <= minute) continue;
      if (CLEAR_SKIES.has(dailyForecast(seed, d).weather)) {
        minute = night;
        save();
        return true;
      }
    }
    return false;
  }
  save();
  return {
    sample, tick, save, waitForStars,
    startDrill(kind) {
      if (kind !== 'rain' && kind !== 'snow') return;
      drill = { drill: kind, hours: 18.75, season: kind === 'snow' ? 'winter' : 'autumn', weather: kind === 'snow' ? 'snowy' : 'rainy' };
    },
    endDrill() { drill = null; },
  };
}
