import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameAudio } from '../js/echo/audio.js';

test('fishing plays different procedural cues for the cast, bobber, reel and catch, and honors mute', t=>{
  const starts=[];
  function param() {
    return {setValueAtTime(v) { assert.ok(Number.isFinite(v)); },
      exponentialRampToValueAtTime(v) { assert.ok(v>0); },
      linearRampToValueAtTime(v) { assert.ok(v>0); },setTargetAtTime(){}};
  }
  class Audio extends EventTarget {
    currentTime=1;state='running';destination={};sampleRate=8000;
    node(kind) {return {
      frequency:param(),gain:param(),playbackRate:{},Q:{},
      connect(node){return node;},disconnect(){},setPeriodicWave(){},
      start(at){starts.push({kind,at});},stop(){},
    };}
    createBufferSource(){return this.node('noise');}
    createGain(){return this.node('gain');}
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
  audio.toggle();
  assert.deepEqual(play('cast'),[]);
});
