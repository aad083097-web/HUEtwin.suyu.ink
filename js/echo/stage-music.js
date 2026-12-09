// 轻量 Web Audio API 操场晚会活动音乐合成器（零外部音频文件，支持空间距离衰减）
// 西操场：夏夜青春 City-Pop（114 BPM）；东操场：星夜活力 Synth-Pop（122 BPM）

const MIDI_HZ = m => 440 * Math.pow(2, (m - 69) / 12);

const WEST_TRACK = {
  bpm: 114,
  chords: [
    [60, 64, 67, 71], // Cmaj7
    [57, 60, 64, 67], // Am7
    [53, 57, 60, 64], // Fmaj7
    [55, 59, 62, 65], // G7
  ],
  bass: [48, 45, 41, 43],
  melody: [
    72, null, 76, 79, 76, null, 74, 72,
    72, null, 76, 79, 81, null, 79, 76,
    77, null, 76, 72, 74, null, 72, 69,
    74, null, 76, 74, 72, null, 71, 67,
  ],
};

const EAST_TRACK = {
  bpm: 122,
  chords: [
    [53, 57, 60, 64], // Fmaj7
    [55, 59, 62, 67], // G6
    [52, 55, 59, 62], // Em7
    [57, 60, 64, 67], // Am7
  ],
  bass: [41, 43, 40, 45],
  melody: [
    77, 79, 81, null, 79, 77, 76, null,
    79, 81, 83, null, 81, 79, 76, null,
    76, 79, 83, null, 81, 79, 76, 74,
    72, null, 76, 79, 81, 79, 76, null,
  ],
};

export function createStageMusic() {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let step = 0;
  let nextTime = 0;
  let activeStyle = 'west';
  let targetGain = 0;
  let currentGain = 0;
  let unlocked = false;
  let muted = false;

  function ensureContext() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    // 预生成 0.1s 短白噪声供 Hi-hat / Snare 使用
    const len = Math.floor(ctx.sampleRate * 0.12);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    return true;
  }

  function unlock() {
    unlocked = true;
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  // 用户首次交互自动解锁浏览器音频策略
  for (const evt of ['pointerdown', 'keydown', 'touchstart']) {
    window.addEventListener(evt, unlock, { passive: true, once: true });
  }

  function playKick(t) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    g.gain.setValueAtTime(0.42, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(g).connect(master);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  function playHat(t, accent = false) {
    if (!noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(accent ? 0.08 : 0.04, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (accent ? 0.08 : 0.04));
    src.connect(hp).connect(g).connect(master);
    src.start(t);
    src.stop(t + 0.09);
  }

  function playSnare(t) {
    if (!noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    src.connect(bp).connect(g).connect(master);
    src.start(t);
    src.stop(t + 0.12);
  }

  function playTone(midi, t, dur, type, vol, cutoff = 2400) {
    const osc = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(MIDI_HZ(midi), t);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(cutoff, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(flt).connect(g).connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function scheduleStep(t, idx, style) {
    const track = style === 'east' ? EAST_TRACK : WEST_TRACK;
    const bar = Math.floor(idx / 8) % 4;
    const beatInBar = idx % 8; // 8th-note grid

    // 鼓组
    if (style === 'east') {
      if (beatInBar % 2 === 0) playKick(t);
      if (beatInBar === 2 || beatInBar === 6) playSnare(t);
      playHat(t, beatInBar % 2 === 1);
    } else {
      if (beatInBar === 0 || beatInBar === 5) playKick(t);
      if (beatInBar === 2 || beatInBar === 6) playSnare(t);
      if (beatInBar % 2 === 1) playHat(t, beatInBar === 3);
    }

    // 温暖电钢琴 / Synth Pad 和弦（每小节第一拍触发）
    if (beatInBar === 0) {
      const chord = track.chords[bar];
      for (const note of chord) {
        playTone(note, t, 1.85, 'triangle', 0.055, 1600);
      }
      playTone(track.bass[bar], t, 0.95, 'sine', 0.16, 600);
    } else if (beatInBar === 4) {
      playTone(track.bass[bar] + 12, t, 0.45, 'sine', 0.09, 800);
    }

    // 青春轻快主旋律
    const mel = track.melody[idx % track.melody.length];
    if (mel !== null) {
      playTone(mel, t, 0.34, style === 'east' ? 'sawtooth' : 'triangle', style === 'east' ? 0.042 : 0.065, style === 'east' ? 2100 : 2800);
    }
  }

  // 每帧更新：传入当前最近活跃舞台距离（米）与风格（'west' | 'east'）
  function update(distanceMeters, style = 'west', active = false) {
    if (!active || muted || !Number.isFinite(distanceMeters) || distanceMeters >= 165) {
      targetGain = 0;
    } else if (distanceMeters <= 55) {
      targetGain = 0.28;
    } else {
      const ratio = 1 - (distanceMeters - 55) / (165 - 55);
      targetGain = 0.28 * ratio * ratio;
    }
    activeStyle = style;

    if (targetGain <= 0.001) {
      if (master && ctx && currentGain > 0.001) {
        currentGain = 0;
        master.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
      }
      return;
    }

    if (!unlocked) return;
    if (!ensureContext()) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
      return;
    }

    if (Math.abs(currentGain - targetGain) > 0.004) {
      currentGain = targetGain;
      master.gain.setTargetAtTime(currentGain, ctx.currentTime, 0.12);
    }

    const track = activeStyle === 'east' ? EAST_TRACK : WEST_TRACK;
    const eighthSec = 60 / track.bpm / 2;
    const now = ctx.currentTime;
    if (nextTime < now - 0.5) nextTime = now + 0.05;
    while (nextTime < now + 0.18) {
      scheduleStep(nextTime, step, activeStyle);
      nextTime += eighthSec;
      step = (step + 1) % 32;
    }
  }

  return {
    update,
    unlock,
    setMuted(v) { muted = Boolean(v); },
    isMuted: () => muted,
  };
}
