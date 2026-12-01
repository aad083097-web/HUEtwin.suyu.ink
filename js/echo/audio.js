const SCORE = [[130.81,196,261.63,329.63],[110,164.81,220,261.63],[87.31,130.81,174.61,220],[98,146.83,196,246.94]];
const VOICES = { click:[610], interact:[480,710], reward:[523.25,659.25,783.99], bell:[1330,1703] };

export function createGameAudio() {
  let context, master, score, timer, ambience, filter, air;
  let muted = false, chord = 0, lastWeather;
  try { muted = localStorage.getItem('campus-echo-muted') === '1'; } catch { /* current session */ }

  function note(parent, frequency, start, duration, gain, type = 'sine') {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + Math.min(.65, duration * .23));
    envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
    oscillator.connect(envelope).connect(parent);
    oscillator.start(start);
    oscillator.stop(start + duration + .025);
    oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
  }

  function phrase() {
    if (context.state !== 'running' || document.hidden) return;
    const start = context.currentTime + .02;
    const frequencies = SCORE[chord++ % SCORE.length];
    frequencies.forEach((frequency, i) => note(score, frequency, start + i * .18, 6.8, .040 - i * .004));
    note(score, frequencies[3] * 2, start + 2.12, 2.65, .021, 'triangle');
  }

  function unlock() {
    if (!context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      try { context = new Audio(); } catch { return; }
      master = context.createGain();
      master.gain.value = muted ? 0 : .58;
      master.connect(context.destination);
      score = context.createGain();score.gain.value = .30;score.connect(master);
      const length = 4 * context.sampleRate;
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const samples = buffer.getChannelData(0);
      let previous = 0;
      for (let i = 0; i < length; i++) {
        previous = previous * .96 + (Math.random() * 2 - 1) * .04;
        samples[i] = previous * Math.min(1, i / 192, (length - i) / 192);
      }
      ambience = context.createBufferSource();ambience.buffer = buffer;ambience.loop = true;
      filter = context.createBiquadFilter();filter.type = 'lowpass';filter.frequency.value = 620;
      air = context.createGain();air.gain.value = .10;
      ambience.connect(filter).connect(air).connect(master);
      ambience.start();
      timer = setInterval(phrase, 6100);
    }
    if (context.state === 'suspended' && !document.hidden) {
      context.resume().then(() => { if (chord === 0) phrase(); }).catch(() => {});
    } else if (chord === 0) phrase();
  }

  function cue(kind = 'click') {
    unlock();
    if (!context || muted) return;
    const duration = kind === 'click' ? .08 : kind === 'bell' ? .37 : .22;
    VOICES[kind].forEach((freq, i) => note(master, freq, context.currentTime + i * .066, duration, kind === 'click' ? .055 : .10));
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && context) context.suspend().catch(() => {});
    else if (context) unlock();
  });
  window.addEventListener('pagehide', event => {
    if (!event.persisted && timer) clearInterval(timer);
  });
  return {
    cue,
    unlock,
    setWeather(weather) {
      if (!context || weather === lastWeather) return;
      lastWeather = weather;
      const rain = weather === 'rainy' || weather === 'snowy';
      filter.frequency.setTargetAtTime(rain ? 1800 : 620, context.currentTime, .35);
      air.gain.setTargetAtTime(rain ? .23 : .10, context.currentTime, .35);
    },
    toggle() {
      muted = !muted;
      try { localStorage.setItem('campus-echo-muted', muted ? '1' : '0'); } catch { /* optional */ }
      unlock();
      if (master) master.gain.setTargetAtTime(muted ? 0 : .58, context.currentTime, .035);
      if (!muted) cue();
      return muted;
    },
    get muted() { return muted; },
    get state() { return context?.state || 'idle'; },
  };
}
