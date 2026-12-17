const wrap = hours => ((hours % 24) + 24) % 24;

export const shortestHourDelta = (from, to) => wrap(to - from + 12) - 12;

export function createTimeTransition(from, delta) {
  const duration = Math.min(10, 1.4 + Math.abs(delta) * .40);
  let elapsed = 0;
  return (dt, drift = 0) => {
    elapsed += dt;
    const t = Math.min(1, elapsed / duration);
    const easing = t * t * (3 - 2 * t);
    return { hours: wrap(from + (delta + drift) * easing), done: t === 1 };
  };
}

export function createEnvironmentControls() {
  let season = '', weather = '', target = null, offset = null, transition = null;
  function reset() {
    season = weather = '';
    target = offset = transition = null;
  }
  return {
    get season() { return season; },
    set season(value) { season = value; },
    get weather() { return weather; },
    set weather(value) { weather = value; },
    get target() { return target; },
    setTime(hours, displayed) {
      if (!Number.isFinite(hours) || hours < 0 || hours >= 24) return;
      target = hours;
      transition = { advance: createTimeTransition(displayed, hours - displayed) };
    },
    // 只偏移本地显示时间，保留世界时钟、暂停状态和演练的优先级。
    summer(hours, automatic) {
      reset();
      season = 'summer';
      weather = 'sunny';
      offset = hours - automatic;
    },
    reset,
    restore(displayed, automatic) {
      reset();
      if (Math.abs(automatic - displayed) > 1 / 240) {
        transition = { advance: createTimeTransition(displayed, shortestHourDelta(displayed, automatic)), automatic };
      }
    },
    update(calendar, dt) {
      if (calendar.drill) return calendar;
      let hours = wrap(calendar.hours + (offset ?? 0));
      if (transition) {
        const { advance, automatic } = transition;
        const drift = automatic === undefined ? 0 : shortestHourDelta(automatic, calendar.hours);
        const frame = advance(dt, drift);
        hours = frame.hours;
        if (frame.done) {
          if (target !== null) {
            offset = target - calendar.hours;
            target = null;
          }
          transition = null;
        }
      }
      return { ...calendar, season: season || calendar.season, weather: weather || calendar.weather, hours };
    },
  };
}
