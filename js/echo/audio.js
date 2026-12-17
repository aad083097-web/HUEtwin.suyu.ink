const SCORE = [[130.81,196,261.63,329.63],[110,164.81,220,261.63],[87.31,130.81,174.61,220],[98,146.83,196,246.94]];
const OPENING_SCORE = [[146.83,220,293.66,369.99,440],[123.47,185,246.94,293.66,369.99],
  [98,146.83,196,246.94,293.66],[110,164.81,220,277.18,329.63]];
const CAT_AUDIO_FILES = ['meow','fight','yowl'];
const DOG_AUDIO_FILES = ['bark','whine'];
const VOICES = { interact:[480,710], reward:[523.25,659.25,783.99] };

export function createGameAudio() {
  let context, master, campusMix, transferMix, score, timer, ambience, filter, air, bikeNoise, nextTick=0, nextScooter=0, motor, cartMotor;
  let muted = false, transferring=false, chord = 0, lastWeather, lastChat = -Infinity;
  let phase='opening', openingScore, hasStarted=false, arrivalUntil=0;
  let playbackState=()=>{};
  try { muted = localStorage.getItem('campus-echo-muted') === '1'; } catch { /* current session */ }

  let wildlife, pendingClickUntil=0, lastClick=-Infinity, pendingFishing, waves=null;
  let lastReelSound=-Infinity;
  const sampleBuffers=new Map();
  const lastCatVoice={meow:-Infinity,fight:-Infinity};
  let lastDogVoice=-Infinity;

  function sampleBuffer(path) {
    if(!sampleBuffers.has(path)) {
      const task=fetch(new URL('../../assets/audio/'+path+'.mp3',import.meta.url)).then(response=>{
        if(!response.ok) throw Error('HTTP '+response.status);
        return response.arrayBuffer();
      }).then(bytes=>context.decodeAudioData(bytes)).catch(()=>{
        sampleBuffers.delete(path);
        return null;
      });
      sampleBuffers.set(path,task);
    }
    return sampleBuffers.get(path);
  }

  function catVoice(kind,distance,pan,coat=0) {
    if(muted||document.hidden||context?.state!=='running') return;
    const fighting=kind==='fight';
    const range=fighting?22:13;
    const now=performance.now();
    if(distance>=range||now-lastCatVoice[kind]<(fighting?1700:1050)) return;
    lastCatVoice[kind]=now;
    const name=fighting?(Math.random()<.66?'fight':'yowl'):'meow';
    const strength=Math.max(0,1-distance/range)**1.55;
    playAnimalVoice('cats/'+name,pan,strength*(fighting?.94:.64),(fighting?.94:1)+(coat%7-3)*.026,now);
  }

  function dogVoice(kind,distance,pan) {
    if(muted||document.hidden||context?.state!=='running'||distance>12) return;
    const now=performance.now();
    if(now-lastDogVoice<8500) return;
    lastDogVoice=now;
    const volume=(1-distance/12)**1.6*(kind==='bark'?.52:.42);
    playAnimalVoice('dog/'+kind,pan,volume,1,now,kind==='bark'&&Math.random()<.34?2:1);
  }

  function playAnimalVoice(path,pan,volume,rate,now,count=1) {
    void sampleBuffer(path).then(buffer=>{
      if(!buffer||muted||document.hidden||context?.state!=='running'||performance.now()-now>950) return;
      for(let i=0;i<count;i++) {
        const voice=context.createBufferSource(),gain=context.createGain();
        const stereo=context.createStereoPanner?.();
        voice.buffer=buffer;
        voice.playbackRate.value=rate+(Math.random()-.5)*.09;
        gain.gain.value=volume*(i?.72:1);
        voice.connect(gain);
        if(stereo) {
          stereo.pan.value=pan;
          gain.connect(stereo).connect(campusMix);
        } else gain.connect(campusMix);
        voice.onended=()=>{voice.disconnect();gain.disconnect();stereo?.disconnect();};
        voice.start(context.currentTime+i*.29);
      }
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

  // CC0 Vistula river recording: https://opengameart.org/content/sea-and-river-wave-sounds
  function lakeWaves(level) {
    if (phase!=='campus'||!context||context.state!=='running'||document.hidden) return;
    if (!waves) {
      if (!(level>0)) return;
      const gain=context.createGain();
      gain.gain.value=0;
      gain.connect(campusMix);
      waves={gain,level:0,next:0};
      void sampleBuffer('vistula-bank').then(buffer=>{
        if (!buffer) { gain.disconnect(); waves=null; return; }
        waves.buffer=buffer;
      });
    }
    // 距离增益独立于每阵水流的包络。即使站着不动也要继续调度下一阵。
    const at=context.currentTime;
    if (level>0 && waves.buffer && at+.15>=waves.next) {
      const start=Math.max(at,waves.next), duration=4+Math.random()*2;
      const source=context.createBufferSource(), envelope=context.createGain();
      source.buffer=waves.buffer;
      source.connect(envelope).connect(waves.gain);
      const peak=.82+Math.random()*.18;
      envelope.gain.setValueAtTime(0,start);
      envelope.gain.linearRampToValueAtTime(peak,start+duration*.34);
      envelope.gain.linearRampToValueAtTime(peak*.88,start+duration*.54);
      envelope.gain.linearRampToValueAtTime(0,start+duration);
      source.onended=()=>{source.disconnect();envelope.disconnect();};
      source.start(start,Math.random()*(source.buffer.duration-duration),duration);
      waves.next=start+duration+3+Math.random();
    }
    if (level===waves.level) return;
    const volume=waves.gain.gain, now=context.currentTime;
    volume.cancelScheduledValues(now);
    volume.setValueAtTime(volume.value,now);
    volume.linearRampToValueAtTime(level*.168,now+(level ? .11 : .03));
    waves.level=level;
  }

  const alerts=new Map();
  function bikeAlert(key,locate) {
    const previous=alerts.get(key);
    alerts.delete(key);
    previous?.source?.stop();
    if (muted||document.hidden||context?.state!=='running'||locate().distance>=16) return;
    const alert={locate};
    alerts.set(key,alert);
    void sampleBuffer('hebeu-alert').then(buffer=>{
      if (alerts.get(key)!==alert) return;
      if (!buffer||muted||document.hidden) { alerts.delete(key); return; }
      const source=context.createBufferSource(), gain=context.createGain();
      const pan=context.createStereoPanner?.();
      source.buffer=buffer;
      gain.gain.value=0;
      source.connect(gain);
      if (pan) gain.connect(pan).connect(campusMix);
      else gain.connect(campusMix);
      Object.assign(alert,{source,gain,pan});
      source.onended=()=>{
        if (alerts.get(key)===alert) alerts.delete(key);
        source.disconnect(); gain.disconnect(); pan?.disconnect();
      };
      updateBikeAlerts();
      source.start();
    });
  }

  function updateBikeAlerts() {
    for (const {locate,gain,pan} of alerts.values()) {
      if (!gain) continue;
      const {distance,side}=locate();
      const strength=Math.max(0,1-Math.max(0,distance-1)/15)**2;
      gain.gain.setTargetAtTime(.28*strength,context.currentTime,.035);
      pan?.pan.setTargetAtTime(side,context.currentTime,.04);
    }
  }

  function setNature(birds, crickets) {
    if (phase!=='campus' || !wildlife || muted || document.hidden || context.state!=='running') return;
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
    if (context.state !== 'running' || document.hidden || muted || transferring || phase==='stopped') return;
    const start = context.currentTime + .02;
    if(phase==='opening') {
      const [bass, fifth, root, third, top]=OPENING_SCORE[chord++ % OPENING_SCORE.length];
      note(openingScore,bass,start,5.7,.095,'sine',.8);
      note(openingScore,fifth,start+.2,5.3,.035,'sine',.65);
      [root,top,third,root*2,fifth*2].forEach((pitch,i)=>{
        note(openingScore,pitch,start+.28+i*.64,2.15,.105-i*.011,'triangle',.022);
        note(openingScore,pitch*2,start+.29+i*.64,.72,.018,'sine',.015);
      });
      return;
    }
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
      campusMix=context.createGain();
      campusMix.gain.value=transferring?0:1;
      campusMix.connect(master);
      transferMix=context.createDynamicsCompressor();
      transferMix.threshold.value=-13;
      transferMix.knee.value=14;
      transferMix.ratio.value=3;
      transferMix.attack.value=.006;
      transferMix.release.value=.18;
      transferMix.connect(master);
      wildlife=Array.from({length:2},()=>{
        const gain=context.createGain();
        gain.gain.value=0;
        gain.connect(campusMix);
        return {gain,level:0,next:0};
      });
      score=context.createGain();score.gain.value=phase==='campus'?.48:0;score.connect(campusMix);
      openingScore=context.createGain();openingScore.gain.value=phase==='opening'?.66:0;openingScore.connect(campusMix);
      context.addEventListener('statechange',()=>{playbackState();onRunning();});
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
      air = context.createGain();air.gain.value = phase==='campus'?.12:0;
      ambience.connect(filter).connect(air).connect(campusMix);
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
    if(document.hidden) return;
    master.gain.setTargetAtTime(muted?0:.58,context.currentTime,.025);
    if(context.state!=='running'||document.hidden) return;
    if(!muted&&!hasStarted) {hasStarted=true;phrase();}
    if(phase==='campus'&&!muted&&arrivalUntil) {
      if(performance.now()<arrivalUntil) {
        const at=context.currentTime+.02;
        [392,493.88,587.33,783.99].forEach((pitch,i)=>note(campusMix,pitch,at+.09*i,.58+i*.1,.12-i*.016,'sine',.015));
        note(campusMix,196,at,.48,.07,'triangle',.024);
      }
      arrivalUntil=0;
    }
    if(pendingClickUntil&&pendingClickUntil>=performance.now()) clickSound();
    pendingClickUntil=0;
    const fishing=pendingFishing;
    pendingFishing=undefined;
    if(fishing && fishing.until>=performance.now()) fishingSound(fishing.kind);
  }

  function enterCampus() {
    if(phase!=='opening') return;
    phase='campus';
    if(context) void sampleBuffer('hebeu-alert');
    chord=0;
    hasStarted=false;
    arrivalUntil=muted?0:performance.now()+12000;
    if(context) {
      const at=context.currentTime;
      openingScore.gain.setTargetAtTime(0,at,.16);
      score.gain.setTargetAtTime(.48,at,.65);
      air.gain.setTargetAtTime(.12,at,.45);
      if(!muted&&context.state==='running') {
        for(const name of CAT_AUDIO_FILES) void sampleBuffer('cats/'+name);
        for(const name of DOG_AUDIO_FILES) void sampleBuffer('dog/'+name);
      }
      onRunning();
    }
  }

  function stopOpening() {
    if(phase!=='opening') return;
    phase='stopped';
    if(context) openingScore.gain.setTargetAtTime(0,context.currentTime,.15);
    playbackState();
  }

  function clickSound() {
    const now=performance.now();
    if(muted||now-lastClick<65) return;
    lastClick=now;
    note(campusMix,730,context.currentTime,.085,.095,'sine',.006);
  }

  function setTransferActive(active) {
    transferring=Boolean(active);
    if(!campusMix) return;
    const now=context.currentTime;
    const gain=campusMix.gain;
    if(gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
    else {
      const value=gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(value,now);
    }
    if(transferring) gain.linearRampToValueAtTime(0,now+.032);
    else {
      gain.setValueAtTime(0,now+.36);
      gain.linearRampToValueAtTime(1,now+.80);
    }
  }

  function transferImpact(when,from,to,duration,level) {
    const hit=context.createOscillator(),gain=context.createGain();
    hit.frequency.setValueAtTime(from,when);
    hit.frequency.exponentialRampToValueAtTime(to,when+duration*.58);
    gain.gain.setValueAtTime(.0001,when);
    gain.gain.exponentialRampToValueAtTime(level,when+.009);
    gain.gain.exponentialRampToValueAtTime(.0001,when+duration);
    hit.connect(gain).connect(transferMix);
    hit.start(when);
    hit.stop(when+duration+.02);
    hit.onended=()=>{hit.disconnect();gain.disconnect();};
  }

  function transferRush(when,from,to,duration,peak,level) {
    const noise=context.createBufferSource(),band=context.createBiquadFilter(),gain=context.createGain();
    noise.buffer=ambience.buffer;
    band.type='bandpass';
    band.Q.value=.8;
    band.frequency.setValueAtTime(from,when);
    band.frequency.exponentialRampToValueAtTime(to,when+duration);
    gain.gain.setValueAtTime(.0001,when);
    gain.gain.exponentialRampToValueAtTime(level,when+peak);
    gain.gain.exponentialRampToValueAtTime(.0001,when+duration);
    noise.connect(band).connect(gain).connect(transferMix);
    noise.start(when,.21,duration);
    noise.onended=()=>{noise.disconnect();band.disconnect();gain.disconnect();};
  }

  function cue(kind = 'click',beat=0) {
    if(muted) return;
    if(kind==='click') {
      pendingClickUntil=performance.now()+550;
      unlock();
      return;
    }
    unlock();
    if (context?.state!=='running') return;
    const at=context.currentTime;
    if(kind==='developing-listen') {
      for(const time of [at,at+.31]) {
        note(campusMix,622,time,.075,.12,'triangle',.006);
        note(campusMix,1310,time,.042,.045,'sine',.004);
      }
      return;
    }
    if(kind==='world-flight-start') {
      transferRush(at,340,2800,.35,.12,.77);
      transferImpact(at+.044,146,42,.55,.40);
      note(transferMix,183,at+.044,.17,.12,'triangle',.012);
      return;
    }
    if(kind==='world-flight-beat') {
      const weight=1+(beat%3)*.14;
      transferImpact(at,111+beat%3*9,44,.41,.33*weight);
      transferRush(at,1350,290,.20,.013,.67*weight);
      note(transferMix,165+beat%3*14,at+.003,.14,.105*weight,'triangle',.005);
      return;
    }
    if(kind==='world-flight-end') {
      transferRush(at,2300,310,.44,.045,.83);
      transferImpact(at+.038,133,39,.59,.47);
      note(transferMix,196,at+.045,.20,.14,'triangle',.008);
      note(transferMix,94,at+.058,.40,.14,'sine',.018);
      return;
    }
    if (kind==='bell') {
      const time=context.currentTime;
      for (const [frequency,decay,volume] of [[1720,.56,.105],[2360,.37,.035],[3510,.24,.04],[4935,.15,.020]]) {
        note(campusMix,frequency,time,decay,volume,'sine',.003);
        note(campusMix,frequency*.997,time+.086,decay*.86,volume*.75,'sine',.003);
      }
      return;
    }
    VOICES[kind].forEach((freq, i) => note(campusMix, freq, context.currentTime + i * .066, .22, .10));
  }

  function notifyChat() {
    if (!context || muted || document.hidden || context.state !== 'running') return;
    const time = context.currentTime;
    if (time - lastChat < 3) return;
    lastChat = time;
    note(campusMix, 660, time, .11, .043);
    note(campusMix, 880, time + .075, .16, .032);
  }

  function iceCrack(broken) {
    if (!context||muted||context.state!=='running'||document.hidden) return;
    for (let i=0;i<(broken?4:2);i++) {
      const at=context.currentTime+i*(broken?.032:.026);
      const source=context.createBufferSource(), band=context.createBiquadFilter(), gain=context.createGain();
      source.buffer=bikeNoise;
      band.type='bandpass';band.Q.value=1.4;
      band.frequency.setValueAtTime((broken?2400:4200)*(.84+Math.random()*.3),at);
      band.frequency.exponentialRampToValueAtTime(broken?320:1350,at+.064);
      gain.gain.setValueAtTime(i===0?(broken?.48:.25):.14,at);
      gain.gain.exponentialRampToValueAtTime(.001,at+.07);
      source.connect(band).connect(gain).connect(campusMix);
      source.start(at);source.stop(at+.075);
      source.onended=()=>{source.disconnect();band.disconnect();gain.disconnect();};
    }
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
    source.connect(band).connect(gain).connect(campusMix);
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
    source.connect(band).connect(gain).connect(campusMix);
    source.start(time);
    source.stop(time+length);
    source.onended=()=>{source.disconnect();band.disconnect();gain.disconnect();};
  }

  // 电单车：链条/齿盘的细密哒声，节奏和音高都跟着速度走；拧油门时更密更实
  function scooter(speed, throttling=false) {
    if (!context||muted||context.state!=='running'||document.hidden) return;
    const time=context.currentTime;
    if (speed<.2&&!throttling) {nextScooter=time;return;}
    if (nextScooter>time) return;
    const strength=Math.min(1,speed/13);
    const source=context.createBufferSource();
    source.buffer=bikeNoise;
    const band=context.createBiquadFilter(), gain=context.createGain();
    band.type='bandpass';
    band.frequency.value=1850+strength*1750;              // 车速越快，齿盘啮合的频率越高
    band.Q.value=throttling?1.0:1.35;
    const length=throttling?.048:.034;
    gain.gain.setValueAtTime(.0001,time);
    gain.gain.linearRampToValueAtTime((throttling?.085:.055)+strength*.10,time+.004);
    gain.gain.exponentialRampToValueAtTime(.0001,time+length);
    source.connect(band).connect(gain).connect(campusMix);
    source.start(time);
    source.stop(time+length);
    source.onended=()=>{source.disconnect();band.disconnect();gain.disconnect();};
    nextScooter=time+((throttling?.062:.084)-strength*(throttling?.030:.042));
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
    source.connect(water).connect(gain).connect(campusMix);
    source.start(time);
    source.stop(time+length);
    source.onended=()=>{source.disconnect();water.disconnect();gain.disconnect();};
  }

  function fishingNoise(at,duration,filterType,startHz,endHz,volume,q=.85,rate=1,dest=campusMix) {
    const noise=context.createBufferSource();
    const filter=context.createBiquadFilter(), gain=context.createGain();
    noise.buffer=bikeNoise;
    noise.loop=duration>.080;
    noise.playbackRate.value=rate;
    filter.type=filterType;
    filter.Q.value=q;
    filter.frequency.setValueAtTime(startHz,at);
    filter.frequency.exponentialRampToValueAtTime(endHz,at+duration);
    gain.gain.setValueAtTime(.0001,at);
    gain.gain.linearRampToValueAtTime(volume,at+duration*.17);
    gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
    noise.connect(filter).connect(gain).connect(dest);
    noise.start(at);
    noise.stop(at+duration);
    noise.onended=()=>{noise.disconnect();filter.disconnect();gain.disconnect();};
  }

  function movementSound(kind,surface,strength=1) {
    if(!context||muted||context.state!=='running'||document.hidden) return;
    const at=context.currentTime, variation=.88+Math.random()*.25;
    if(surface==='water') {
      swimSplash(strength*.55);
      return;
    }
    if(kind==='jump') {
      fishingNoise(at,.13,'bandpass',460*variation,1350,.16*strength,1.05);
      note(campusMix,109*variation,at,.09,.050*strength,'sine',.012);
      return;
    }
    const landing=kind==='land';
    const power=strength*(landing?1.28:1);
    if(surface==='grass') {
      fishingNoise(at,.076,'lowpass',820*variation,210,.22*power);
      fishingNoise(at+.016,.118,'highpass',2100*variation,3100,.068*power);
    } else if(surface==='ice') {
      fishingNoise(at,.047,'bandpass',4350*variation,2650,.24*power,2.2);
      fishingNoise(at+.018,.11,'bandpass',2150*variation,960,.14*power,1.35);
      note(campusMix,780*variation,at,.10,.04*power,'sine',.007);
    } else if(surface==='asphalt') {
      // 柏油路面：短促干脆的橡胶鞋底轻叩声（去除此前 110ms 高通沙沙尾音，避免听起来像踩草地）
      fishingNoise(at,.038,'bandpass',1280*variation,520,.21*power,2.1);
      fishingNoise(at+.010,.046,'lowpass',420*variation,150,.13*power);
    } else {
      // 石砖/水泥人行道：更清脆一点的硬质脚步声
      fishingNoise(at,.034,'bandpass',2150*variation,960,.21*power,2.2);
      fishingNoise(at+.010,.044,'lowpass',600*variation,210,.11*power);
    }
    note(campusMix,(landing?66:surface==='grass'?78:surface==='asphalt'?114:128)*variation,at,.085,.092*power,'sine',.008);
  }

  // ---------- 附近玩家：带距离衰减和左右声道的动作声 ----------
  // 公共世界里别人的脚步、链条、发动机要听得见，但必须按距离衰减、按方位分左右，
  // 否则满屏都是同样响的声音。脚步/链条按节拍一次性触发，发动机保留一个振荡器持续调音。
  const remoteVoices = new Map();
  const REMOTE_RANGE = 30;

  function remoteVoice(kind) {
    const gain = context.createGain();
    // 脚步 / 车链 / 水声是「一次性发声」，音量已经按距离算在每一次触发里（volume*level），
    // 这条总线必须开着（原来写死 .0001，等于把别人的脚步全静音了）。只有发动机是持续振荡器，
    // 需要靠总线电平来控制远近，所以留 .0001 让下面 setTargetAtTime 慢慢推上去。
    gain.gain.value = kind === 'car' ? .0001 : 1;
    const panner = context.createStereoPanner ? context.createStereoPanner() : null;
    if (panner) gain.connect(panner).connect(campusMix);
    else gain.connect(campusMix);
    const voice = { kind, gain, panner, next: 0, osc: null, filter: null };
    if (kind === 'car') {
      const osc = context.createOscillator(), filter = context.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.value = 54;
      filter.type = 'lowpass';
      filter.frequency.value = 280;
      filter.Q.value = .9;
      osc.connect(filter).connect(gain);
      osc.start();
      voice.osc = osc;
      voice.filter = filter;
    }
    return voice;
  }

  function dropVoice(voice) {
    try {
      voice.gain.gain.cancelScheduledValues(context.currentTime);
      voice.gain.gain.setTargetAtTime(.0001, context.currentTime, .05);
    } catch { /* ignore */ }
    setTimeout(() => {
      try { voice.osc?.stop(); } catch { /* already stopped */ }
      voice.osc?.disconnect();
      voice.filter?.disconnect();
      voice.gain.disconnect();
      voice.panner?.disconnect();
    }, 260);
  }

  function remoteMoves(list) {
    if (!context || !campusMix) return;
    const now = context.currentTime;
    const audible = !muted && context.state === 'running' && !document.hidden;
    const seen = new Set();
    for (const move of list || []) {
      if (!move || !move.key) continue;
      const distance = Number(move.distance);
      if (!(distance <= REMOTE_RANGE)) continue;
      seen.add(move.key);
      let voice = remoteVoices.get(move.key);
      if (voice && voice.kind !== move.kind) { dropVoice(voice); remoteVoices.delete(move.key); voice = null; }
      if (!voice) { voice = remoteVoice(move.kind); remoteVoices.set(move.key, voice); }
      const near = Math.max(0, 1 - distance / REMOTE_RANGE);
      const level = audible ? near * near : 0;
      if (voice.panner) voice.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, move.pan || 0)), now, .08);
      const fast = Math.max(0, Math.min(7, move.speed || 0));
      if (voice.osc) {
        // 发动机：近处低沉的持续声，音高随车速变
        voice.gain.gain.setTargetAtTime(level * .10, now, .15);
        voice.osc.frequency.setTargetAtTime(48 + fast * 6.5, now, .3);
        voice.filter.frequency.setTargetAtTime(240 + fast * 42, now, .3);
        continue;
      }
      if (level < .004 || now < voice.next) continue;
      const variation = .9 + Math.random() * .2;
      if (move.kind === 'bike') {
        // 车链 + 齿盘：细碎的金属摩擦
        fishingNoise(now, .05, 'bandpass', 2500 * variation, 1250, .085 * level, 1.8, 1, voice.gain);
        note(voice.gain, 210 * variation, now + .012, .05, .028 * level, 'triangle', .006);
        voice.next = now + Math.max(.085, .16 - fast * .01);
      } else if (move.kind === 'water') {
        fishingNoise(now, .22, 'lowpass', 1750 * variation, 380, .11 * level, 1, 1, voice.gain);
        voice.next = now + .55 + Math.random() * .35;
      } else {
        // 脚步：跑步比走路快一倍、也更脆
        const run = fast > 4.4;
        fishingNoise(now, run ? .085 : .07, 'bandpass', (run ? 1750 : 1450) * variation, 720, (run ? .10 : .072) * level, 1.5, 1, voice.gain);
        note(voice.gain, (run ? 92 : 78) * variation, now, .08, .042 * level, 'sine', .008);
        voice.next = now + Math.max(.24, (run ? .33 : .52) - fast * .02);
      }
    }
    for (const [key, voice] of remoteVoices) {
      if (seen.has(key)) continue;
      dropVoice(voice);
      remoteVoices.delete(key);
    }
  }

  function fishingSound(kind) {
    if(muted||document.hidden||!['cast','wait','reel','retrieve','catch'].includes(kind)) return;
    if(context?.state!=='running') {
      // iOS can unlock on the real touch release just after a synthesized press.
      pendingFishing={kind,until:performance.now()+550};
      if(kind==='cast'||kind==='reel'||kind==='retrieve') unlock();
      return;
    }
    const now=context.currentTime+.008;
    if(kind==='cast') {
      fishingNoise(now,.24,'bandpass',730,3400,.22,.9,1.2);
      fishingNoise(now+.084,.11,'bandpass',2200,720,.11,2,1.3);
    } else if(kind==='wait') {
      fishingNoise(now,.125,'lowpass',2100,400,.19);
      chirp(campusMix,now,.097,[430,310,135],.055,.14);
    } else if(kind==='catch') {
      fishingNoise(now,.29,'lowpass',2700,360,.35,.85,.83);
      fishingNoise(now+.096,.16,'lowpass',1850,310,.18,.76,1.05);
      note(campusMix,523.25,now+.20,.23,.045,'triangle',.01);
      note(campusMix,783.99,now+.28,.28,.041,'sine',.009);
    } else {
      const reeling=kind==='reel';
      if(reeling&&now-lastReelSound<.16) return;
      if(reeling) lastReelSound=now;
      for(let i=0;i<(reeling?3:7);i++) {
        fishingNoise(now+i*(reeling?.044:.062),.034,'bandpass',2600+i*90,850,.15-i*.010,2.1,1.12);
      }
    }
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
      tone.connect(hum).connect(campusMix);
      road.connect(roadFilter).connect(roll).connect(campusMix);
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

  function cartDrive(speed,driving) {
    if(!context) return;
    if(driving&&!cartMotor) {
      const motor=context.createOscillator(),gain=context.createGain();
      const filter=context.createBiquadFilter();
      motor.type='sawtooth';
      filter.type='lowpass';
      gain.gain.value=0;
      motor.connect(filter).connect(gain).connect(campusMix);
      motor.start();
      cartMotor={motor,filter,gain,level:-1};
    }
    if(!cartMotor) return;
    const level=driving?Math.max(0,Math.min(20,Math.round(speed*2))):-1;
    if(level===cartMotor.level) return;
    cartMotor.level=level;
    const now=context.currentTime, motion=Math.max(0,level)/20;
    cartMotor.motor.frequency.setTargetAtTime(47+motion*86,now,.15);
    cartMotor.filter.frequency.setTargetAtTime(160+motion*350,now,.18);
    cartMotor.gain.gain.setTargetAtTime(driving?.023+motion*.046:0,now,.09);
  }

  function bikeCrash() {
    if(!context||muted||document.hidden||context.state!=='running') return;
    const at=context.currentTime;
    note(campusMix,92,at,.19,.23,'triangle',.009);
    fishingNoise(at,.18,'lowpass',620,180,.22);
    fishingNoise(at+.085,.15,'bandpass',1700,540,.095,1.4);
  }

  function unlockFromInput(event) {
    if(!event.isTrusted||muted||document.hidden||event.target.closest?.('#opening-sound')) return;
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
      pendingFishing=undefined;
      master.gain.setTargetAtTime(0,context.currentTime,.006);
    } else if (context && !muted) unlock();
  });
  let rainSheltered=false;
  window.addEventListener('pagehide', event => {
    if(context&&master) master.gain.setTargetAtTime(0,context.currentTime,.004);
    if (!event.persisted && timer) clearInterval(timer);
  });
  let lastBoatStroke=-Infinity;
  function boatStroke(strength=1) {
    if (muted||document.hidden||context?.state!=='running') return;
    const now=performance.now();
    if (now-lastBoatStroke<360) return;
    lastBoatStroke=now;
    const at=context.currentTime;
    const vol=Math.min(1,Math.max(.25,strength));
    // 桨叶入水拨水声：带通滤波噪声扫频 + 轻微低频水泡声
    const dur=.44;
    const len=Math.ceil(context.sampleRate*dur);
    const buf=context.createBuffer(1,len,context.sampleRate);
    const data=buf.getChannelData(0);
    let lp=0;
    for (let i=0;i<len;i++) {
      lp=lp*.72+(Math.random()*2-1)*.28;
      const t=i/len;
      const env=Math.sin(Math.min(1,t*3.2)*Math.PI*.5)*Math.pow(1-t,1.35);
      data[i]=lp*env*2.4;
    }
    const src=context.createBufferSource();
    src.buffer=buf;
    const bp=context.createBiquadFilter();
    bp.type='bandpass';
    bp.Q.value=1.1;
    bp.frequency.setValueAtTime(240,at);
    bp.frequency.exponentialRampToValueAtTime(660,at+.12);
    bp.frequency.exponentialRampToValueAtTime(220,at+dur);
    const g=context.createGain();
    g.gain.setValueAtTime(.0001,at);
    g.gain.exponentialRampToValueAtTime(.28*vol,at+.07);
    g.gain.exponentialRampToValueAtTime(.0001,at+dur);
    src.connect(bp).connect(g).connect(campusMix);
    src.start(at);
    src.stop(at+dur+.02);
    src.onended=()=>{src.disconnect();bp.disconnect();g.disconnect();};
    // 轻柔入水波咚声
    const osc=context.createOscillator(), og=context.createGain();
    osc.type='sine';
    osc.frequency.setValueAtTime(148+Math.random()*22,at);
    osc.frequency.exponentialRampToValueAtTime(68,at+.16);
    og.gain.setValueAtTime(.0001,at);
    og.gain.exponentialRampToValueAtTime(.075*vol,at+.025);
    og.gain.exponentialRampToValueAtTime(.0001,at+.18);
    osc.connect(og).connect(campusMix);
    osc.start(at);
    osc.stop(at+.19);
    osc.onended=()=>{osc.disconnect();og.disconnect();};
  }
  return {
    cue,
    notifyChat,
    catVoice,
    dogVoice, bikeAlert, updateBikeAlerts,
    iceCrack,
    fishingSound,
    movementSound,
    remoteMoves,
    bicycle,
    bicycleBrake,
    scooter,
    bikeCrash,
    swimSplash,
    boatStroke,
    shuttle,
    cartDrive,
    setNature,
    lakeWaves,
    setTransferActive,
    unlock,
    enterCampus,
    stopOpening,
    onPlaybackState(listener) {playbackState=listener;},
    setWeather(weather,sheltered=rainSheltered) {
      if (phase!=='campus' || !context || (weather === lastWeather&&sheltered===rainSheltered)) return;
      lastWeather = weather;
      rainSheltered=sheltered;
      const rain = weather === 'rainy' || weather === 'snowy';
      filter.frequency.setTargetAtTime(rain&&!sheltered ? 1800 : 820, context.currentTime, .35);
      air.gain.setTargetAtTime(rain ? (sheltered?.13:.23) : .10, context.currentTime, .35);
    },
    toggle() {
      muted = !muted;
      try { localStorage.setItem('campus-echo-muted', muted ? '1' : '0'); } catch { /* optional */ }
      if (master) master.gain.setTargetAtTime(muted ? 0 : .58, context.currentTime, .035);
      if (!muted) {unlock();cue();}
      else {pendingClickUntil=0;pendingFishing=undefined;}
      playbackState();
      return muted;
    },
    get muted() { return muted; },
    get state() { return context?.state || 'idle'; },
  };
}
