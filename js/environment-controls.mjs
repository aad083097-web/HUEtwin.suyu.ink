const wrap = hours => ((hours % 24) + 24) % 24;

export function createEnvironmentControls() {
  let season = '', weather = '', target = null, offset = null, transition = null;
  function move(from, delta) {
    transition = { from, delta, elapsed: 0, duration: Math.min(10, 1.4 + Math.abs(delta) * .40) };
  }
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
      move(displayed, hours - displayed);
    },
    reset,
    restore(displayed, automatic) {
      reset();
      if (Math.abs(automatic - displayed) > 1 / 240) {
        move(displayed, wrap(automatic - displayed + 12) - 12);
        transition.automatic = automatic;
      }
    },
    update(calendar, dt) {
      if (calendar.drill) return calendar;
      let hours = wrap(calendar.hours + (offset ?? 0));
      if (transition) {
        const { from, delta, duration, automatic } = transition;
        transition.elapsed += dt;
        const t = Math.min(1, transition.elapsed / duration);
        const drift = automatic === undefined ? 0 : wrap(calendar.hours - automatic + 12) - 12;
        hours = wrap(from + (delta + drift) * t * t * (3 - 2 * t));
        if (t === 1) {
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
