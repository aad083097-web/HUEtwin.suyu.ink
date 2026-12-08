import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameAudio } from '../js/echo/audio.js';

test('fishing and transfer play distinct sounds, with mute and transfer isolation', t=>{
  const starts=[],gains=[];
  function param() {
    return {ramps:[],setValueAtTime(v) { assert.ok(Number.isFinite(v)); },
      exponentialRampToValueAtTime(v) { assert.ok(v>0); },
      linearRampToValueAtTime(v) { assert.ok(v>=0);this.ramps.push(v); },
      cancelScheduledValues(){},setTargetAtTime(){}};
  }
  class Audio extends EventTarget {
    currentTime=1;state='running';destination={};sampleRate=8000;
    node(kind) {return {
      frequency:param(),gain:param(),playbackRate:{},Q:{},
      connect(node){return node;},disconnect(){},setPeriodicWave(){},
      start(at){starts.push({kind,at});},stop(){},
    };}
    createBufferSource(){return this.node('noise');}
    createGain(){const gain=this.node('gain');gains.push(gain);return gain;}
    createDynamicsCompressor(){
      return Object.assign(this.node('compressor'),{threshold:{},knee:{},ratio:{},attack:{},release:{}});
    }
    createBiquadFilter(){return this.node('filter');}
    createOscillator(){return this.node('tone');}
    createPeriodicWave(){return {};}
    createBuffer(channels,length){return {getChannelData:()=>new Float32Array(length)};}
  }
  const window=new EventTarget();
  window.AudioContext=Audio;
  globalThis.window=window;
  globalThis.document=Object.assign(new EventTarget(),{hidden:false});
  t.after(()=>{
    window.dispatchEvent(new Event('pagehide'));
    delete globalThis.window;
    delete globalThis.document;
  });
  const audio=createGameAudio();
  audio.unlock();
  function play(phase) {
    starts.length=0;
    audio.fishingSound(phase);
    return starts.map(start=>start.kind);
  }
  assert.deepEqual(play('cast'),['noise','noise']);
  assert.deepEqual(play('wait'),['noise','tone']);
  assert.deepEqual(play('reel'),['noise','noise','noise']);
  assert.deepEqual(play('reel'),[],'reel clicks are rate limited');
  assert.equal(play('retrieve').length,7);
  assert.deepEqual(play('catch'),['noise','noise','tone','tone']);
  assert.deepEqual(play('ready'),[]);
  const campusGain=gains[1].gain;
  audio.setTransferActive(true);
  assert.deepEqual(campusGain.ramps,[0]);
  for(const [kind,voices] of [
    ['world-flight-start',['noise','tone','tone']],
    ['world-flight-beat',['tone','noise','tone']],
    ['world-flight-end',['noise','tone','tone','tone']],
  ]) {
    starts.length=0;
    audio.cue(kind);
    assert.deepEqual(starts.map(start=>start.kind),voices);
  }
  audio.setTransferActive(false);
  assert.deepEqual(campusGain.ramps,[0,1]);
  audio.toggle();
  assert.deepEqual(play('cast'),[]);
  audio.cue('world-flight-start');
  assert.deepEqual(starts,[]);
});
