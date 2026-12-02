const SCORE = [[130.81,196,261.63,329.63],[110,164.81,220,261.63],[87.31,130.81,174.61,220],[98,146.83,196,246.94]];
const CAT_AUDIO_FILES = ['meow','fight','yowl'];
const VOICES = { interact:[480,710], reward:[523.25,659.25,783.99] };

export function createGameAudio() {
  let context, master, score, timer, ambience, filter, air, bikeNoise, nextTick=0, motor;
  let muted = false, chord = 0, lastWeather, lastChat = -Infinity;
  try { muted = localStorage.getItem('campus-echo-muted') === '1'; } catch { /* current session */ }

  let wildlife, pendingClickUntil=0, lastClick=-Infinity;
  const catBuffers=new Map();
  const lastCatVoice={meow:-Infinity,fight:-Infinity};

  function catBuffer(name) {
    if(!catBuffers.has(name)) {
      const task=fetch(new URL('../../assets/audio/cats/'+name+'.mp3',import.meta.url)).then(response=>{
        if(!response.ok) throw Error('HTTP '+response.status);
        return response.arrayBuffer();
      }).then(bytes=>context.decodeAudioData(bytes)).catch(()=>{
        catBuffers.delete(name);
        return null;
      });
      catBuffers.set(name,task);
    }
    return catBuffers.get(name);
  }

  function catVoice(kind,distance,pan,coat=0) {
    if(muted||document.hidden||context?.state!=='running') return;
    const fighting=kind==='fight';
    const range=fighting?22:13;
    const now=performance.now();
    if(distance>=range||now-lastCatVoice[kind]<(fighting?1700:1050)) return;
    lastCatVoice[kind]=now;
    const name=fighting?(Math.random()<.66?'fight':'yowl'):'meow';
    void catBuffer(name).then(buffer=>{
      if(!buffer||muted||document.hidden||context.state!=='running'||performance.now()-now>950) return;
      const voice=context.createBufferSource();
      const gain=context.createGain();
      const stereo=context.createStereoPanner?.();
      voice.buffer=buffer;
      voice.playbackRate.value=(fighting ? .94 : 1)+(coat%7-3)*.026+(Math.random()-.5)*.09;
      const strength=Math.max(0,1-distance/range)**1.55;
      gain.gain.value=strength*(fighting ? .94 : .64);
      voice.connect(gain);
      if(stereo) {
        stereo.pan.value=pan;
        gain.connect(stereo).connect(master);
      } else gain.connect(master);
      voice.onended=()=>{voice.disconnect();gain.disconnect();stereo?.disconnect();};
      voice.start();
    });
  }

  function chirp(parent, at, duration, points, volume, partial) {
    const tone=context.createOscillator(), envelope=context.createGain();
    tone.frequency.setValueAtTime(points[0],at);
    tone.frequency.exponentialRampToValueAtTime(points[1],at+duration*.31);
    tone.frequency.exponentialRampToValueAtTime(points[2],at+duration);
    if (partial) {
      const weight=new Float32Array([0,1,partial]);
      tone.setPeriodicWave(context.createPeriodicWave(new Float32Array(weight.length),weight));
    }
    envelope.gain.setValueAtTime(.0001,at);
    envelope.gain.exponentialRampToValueAtTime(volume,at+duration*.17);
    envelope.gain.exponentialRampToValueAtTime(.0001,at+duration);
    tone.connect(envelope).connect(parent);
    tone.start(at);tone.stop(at+duration+.006);
    tone.onended=()=>{tone.disconnect();envelope.disconnect();};
  }

  function setNature(birds, crickets) {
    if (!wildlife || muted || document.hidden || context.state!=='running') return;
    const now=context.currentTime;
    [birds,crickets].forEach((level,index)=>{
      const layer=wildlife[index];
      if (Math.abs(level-layer.level)>.002 || (!level && layer.level)) {
        layer.gain.gain.setTargetAtTime(level,now,level>layer.level?.24:.16);
        layer.level=level;
      }
      if (level<=.006) { layer.next=0; return; }
      if (!layer.next) { layer.next=now+1.8+Math.random()*4.2; return; }
      if (now<layer.next) return;
      const count=Math.random()<.52?1:2;
      if (index===0) {
        const pitch=1550+Math.random()*1050;
        for(let i=0;i<count;i++) {
          const f=pitch*(i? .82+Math.random()*.26 : 1);
          chirp(layer.gain,now+.02+i*.28,.130+Math.random()*.058,[f,f*1.35,f*.89],.062,.11);
        }
        layer.next=now+12+Math.random()*19;
      } else {
        const pitch=3940+Math.random()*760;
        for(let i=0;i<count;i++) for(let pulse=0;pulse<3;pulse++) {
          const f=pitch+Math.random()*160;
          chirp(layer.gain,now+.02+i*.41+pulse*.043,.026,[f*.965,f,f*.98],.020,.045);
        }
        layer.next=now+9+Math.random()*17;
      }
    });
  }

  function note(parent, frequency, start, duration, gain, type = 'sine', attack = Math.min(.65, duration * .23)) {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + attack);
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
      wildlife=Array.from({length:2},()=>{
        const gain=context.createGain();
        gain.gain.value=0;
        gain.connect(master);
        return {gain,level:0,next:0};
      });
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
      bikeNoise=context.createBuffer(1,Math.ceil(context.sampleRate*.095),context.sampleRate);
      const grit=bikeNoise.getChannelData(0);
      for (let i=0;i<grit.length;i++) grit[i]=Math.random()*2-1;
      timer = setInterval(phrase, 6100);
    }
    if (context.state !== 'running' && context.state !== 'closed' && !document.hidden) {
      context.resume().then(onRunning).catch(() => {});
    } else onRunning();
  }

  function onRunning() {
    if(context.state!=='running'||document.hidden) return;
    if(chord===0) {
      phrase();
      if(!muted) for(const name of CAT_AUDIO_FILES) void catBuffer(name);
    }
    if(pendingClickUntil&&pendingClickUntil>=performance.now()) clickSound();
    pendingClickUntil=0;
  }

  function clickSound() {
    const now=performance.now();
    if(muted||now-lastClick<65) return;
    lastClick=now;
    note(master,730,context.currentTime,.085,.095,'sine',.006);
  }

  function cue(kind = 'click',durationSeconds=2.4) {
    if(muted) return;
    if(kind==='click') {
      pendingClickUntil=performance.now()+550;
      unlock();
      return;
    }
    unlock();
    if (context?.state!=='running') return;
    if (kind==='world-flight') {
      const time=context.currentTime;
      const pace=durationSeconds/2.4;
      const sweep=context.createOscillator(), envelope=context.createGain();
      sweep.type='sine';
      sweep.frequency.setValueAtTime(118,time);
      sweep.frequency.exponentialRampToValueAtTime(340,time+.85*pace);
      sweep.frequency.exponentialRampToValueAtTime(82,time+2.35*pace);
      envelope.gain.setValueAtTime(.0001,time);
      envelope.gain.exponentialRampToValueAtTime(.065,time+.4*pace);
      envelope.gain.exponentialRampToValueAtTime(.0001,time+2.35*pace);
      sweep.connect(envelope).connect(master);
      sweep.start(time);
      sweep.stop(time+durationSeconds);
      sweep.onended=()=>{sweep.disconnect();envelope.disconnect();};
      note(master,392,time+1.98*pace,.4,.035);
      note(master,523.25,time+2.08*pace,.44,.032);
      return;
    }
    if (kind==='bell') {
      const time=context.currentTime;
      for (const [frequency,decay,volume] of [[1720,.56,.105],[2360,.37,.035],[3510,.24,.04],[4935,.15,.020]]) {
        note(master,frequency,time,decay,volume,'sine',.003);
        note(master,frequency*.997,time+.086,decay*.86,volume*.75,'sine',.003);
      }
      return;
    }
    VOICES[kind].forEach((freq, i) => note(master, freq, context.currentTime + i * .066, .22, .10));
  }

  function notifyChat() {
    if (!context || muted || document.hidden || context.state !== 'running') return;
    const time = context.currentTime;
    if (time - lastChat < 3) return;
    lastChat = time;
    note(master, 660, time, .11, .043);
    note(master, 880, time + .075, .16, .032);
  }

  function bicycle(speed,pedaling,boosting=false) {
    if (!context||muted||context.state!=='running'||document.hidden) return;
    const time=context.currentTime;
    if (speed<.22&&!pedaling) {nextTick=time;return;}
    if (nextTick>time) return;
    const strength=Math.min(1,speed/9);
    const source=context.createBufferSource();
    source.buffer=bikeNoise;
    const band=context.createBiquadFilter(), gain=context.createGain();
    band.type='bandpass';
    band.frequency.value=pedaling?(boosting?2240+strength*550:1360+strength*360):3100;
    source.playbackRate.value=boosting?1.32:1;
    band.Q.value=pedaling?.85:1.65;
    const length=pedaling?.052:.021;
    gain.gain.setValueAtTime(.0001,time);
    gain.gain.linearRampToValueAtTime(pedaling?(boosting?.19:.14):.035+strength*.05,time+.003);
    gain.gain.exponentialRampToValueAtTime(.0001,time+length);
    source.connect(band).connect(gain).connect(master);
    source.start(time);
    source.stop(time+length);
    source.onended=()=>{source.disconnect();band.disconnect();gain.disconnect();};
    nextTick=time+(pedaling?(boosting?.110-strength*.055:.15-strength*.064):.115-strength*.08);
  }

  function bicycleBrake(speed) {
    if (!context||muted||context.state!=='running'||document.hidden) return;
    const time=context.currentTime;
    const strength=Math.min(1,speed/9);
    const length=.19+strength*.20;
    const source=context.createBufferSource();
    source.buffer=bikeNoise;
    source.loop=true;
    const band=context.createBiquadFilter(), gain=context.createGain();
    band.type='bandpass';
    band.Q.value=2;
    band.frequency.setValueAtTime(1650+strength*950,time);
    band.frequency.exponentialRampToValueAtTime(680,time+length);
    gain.gain.setValueAtTime(.0001,time);
    gain.gain.linearRampToValueAtTime(.11+strength*.19,time+.025);
    gain.gain.exponentialRampToValueAtTime(.0001,time+length);
    source.connect(band).connect(gain).connect(master);
    source.start(time);
    source.stop(time+length);
    source.onended=()=>{source.disconnect();band.disconnect();gain.disconnect();};
  }

  function swimSplash(strength) {
    if(!context||muted||context.state!=='running'||document.hidden) return;
    const time=context.currentTime;
    const length=.17+.11*strength;
    const source=context.createBufferSource();
    source.buffer=bikeNoise;
    source.loop=true;
    source.playbackRate.value=.74+Math.random()*.33;
    const water=context.createBiquadFilter(),gain=context.createGain();
    water.type='lowpass';water.Q.value=.8;
    water.frequency.setValueAtTime(1650+strength*650,time);
    water.frequency.exponentialRampToValueAtTime(320,time+length);
    gain.gain.setValueAtTime(.0001,time);
    gain.gain.linearRampToValueAtTime(.09+strength*.24,time+.016);
    gain.gain.exponentialRampToValueAtTime(.0001,time+length);
    source.connect(water).connect(gain).connect(master);
    source.start(time);
    source.stop(time+length);
    source.onended=()=>{source.disconnect();water.disconnect();gain.disconnect();};
  }

  function shuttle(speed,proximity) {
    if (!context) return;
    const motion=Math.min(1,speed/8);
    if (!motor && motion*proximity>.012) {
      const tone=context.createOscillator(), hum=context.createGain();
      const road=context.createBufferSource(), roadFilter=context.createBiquadFilter(), roll=context.createGain();
      tone.type='triangle';
      road.buffer=ambience.buffer;
      road.loop=true;
      roadFilter.type='lowpass';
      hum.gain.value=roll.gain.value=0;
      tone.connect(hum).connect(master);
      road.connect(roadFilter).connect(roll).connect(master);
      tone.start();road.start();
      motor={tone,hum,roadFilter,roll,last:[]};
    }
    if (!motor) return;
    const data=[Math.round(motion*20)/20,Math.round(proximity*18)/18];
    if (data.every((value,i)=>value===motor.last[i])) return;
    motor.last=data;
    const [speedRatio,near]=data;
    const now=context.currentTime;
    motor.tone.frequency.setTargetAtTime(60+speedRatio*77,now,.14);
    motor.hum.gain.setTargetAtTime(near*speedRatio*.075,now,.16);
    motor.roadFilter.frequency.setTargetAtTime(360+speedRatio*910,now,.18);
    motor.roll.gain.setTargetAtTime(near*speedRatio*.19,now,.18);
  }

  function unlockFromInput(event) {
    if(!event.isTrusted||muted||document.hidden) return;
    const directButton=event.target.closest?.('#echo-touch-jump:not([hidden]):not([disabled]),#echo-touch-boost:not([hidden]):not([disabled])');
    if(directButton&&(event.type==='touchend'||event.pointerType==='touch')) cue();
    else if(context?.state!=='running') unlock();
  }
  // A synthetic click on pointerdown may run before iOS grants audio activation.
  // Retrying directly on the real touch release also covers held-joystick multitouch.
  for(const type of ['touchend','pointerup','keydown']) {
    window.addEventListener(type,unlockFromInput,{capture:true,passive:true});
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && context) {
      pendingClickUntil=0;
      context.suspend().catch(() => {});
    } else if (context && !muted) unlock();
  });
  window.addEventListener('pagehide', event => {
    if (!event.persisted && timer) clearInterval(timer);
  });
  return {
    cue,
    notifyChat,
    catVoice,
    bicycle,
    bicycleBrake,
    swimSplash,
    shuttle,
    setNature,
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
      if (master) master.gain.setTargetAtTime(muted ? 0 : .58, context.currentTime, .035);
      if (!muted) cue();
      else pendingClickUntil=0;
      return muted;
    },
    get muted() { return muted; },
    get state() { return context?.state || 'idle'; },
  };
}
