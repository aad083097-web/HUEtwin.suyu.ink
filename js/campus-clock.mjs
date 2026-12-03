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

const WARM_WEATHER = ['sunny', 'sunny', 'sunny', 'sunny', 'sunny', 'clear', 'clear', 'clouds', 'cloudy', 'rainy'];
const SUMMER_WEATHER = ['sunny', 'sunny', 'clear', 'clouds', 'cloudy', 'rainy', 'rainy', 'rainy', 'rainy', 'rainy'];
const WINTER_WEATHER = ['sunny', 'sunny', 'clear', 'cloudy', 'snowy', 'snowy', 'snowy', 'snowy', 'snowy', 'snowy'];
const WEATHER_POOLS = {summer:SUMMER_WEATHER,winter:WINTER_WEATHER};
const CLEAR_SKIES = new Set(['sunny', 'clear']);

export function dailyForecast(seed, day) {
  const season = SEASONS[Math.floor((day - 1) / DAYS_PER_SEASON) % SEASONS.length];
  let n = (seed ^ Math.imul(day, 0x9e3779b1)) >>> 0;
  n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
  n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
  n = (n ^ (n >>> 15)) >>> 0;
  const pool=WEATHER_POOLS[season]??WARM_WEATHER;
  const forecastWeather=pool[n%pool.length];
  const precipitation=forecastWeather==='rainy'||forecastWeather==='snowy'?forecastWeather:null;
  if(!precipitation) return {season,weather:forecastWeather,precipitation,startsAt:0,duration:0};
  const long=season==='summer'||season==='winter';
  const duration=long?180+((n>>>15)%1261):60+((n>>>20)%61);
  const startsAt=long?(n>>>3)%(MINUTES_PER_DAY-duration+1):7*60+((n>>>8)%(12*60));
  return {season,weather:'sunny',precipitation,startsAt,duration};
}

export function createCampusClock({ now = Date.now } = {}) {
  let correction = 0, lastServerTime = 0, privateOffset = 0, drill = null;
  let forecastDay = 0, forecast;
  const worldMinute = () => Math.max(0, now() + correction - WORLD_EPOCH) / (1000 * SECONDS_PER_GAME_MINUTE);
  function sample() {
    const minute = worldMinute() + privateOffset;
    const day = Math.floor(minute / MINUTES_PER_DAY) + 1;
    if (forecastDay !== day) {
      forecastDay = day;
      forecast = dailyForecast(WORLD_SEED, day);
    }
    const minuteOfDay = minute % MINUTES_PER_DAY;
    const weather=forecast.precipitation&&minuteOfDay>=forecast.startsAt&&
      minuteOfDay<forecast.startsAt+forecast.duration?forecast.precipitation:forecast.weather;
    return { day, season: forecast.season, weather, hours: minuteOfDay / 60, ...drill };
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
