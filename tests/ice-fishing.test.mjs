import assert from 'node:assert/strict';
import test from 'node:test';
import { fishingRound } from '../js/echo/life.js';

test('a vanished opening stops the cast before animation, and a new opening permits retry',t=>{
  const document=new EventTarget(),window=new EventTarget();
  Object.assign(globalThis,{document,window,cancelAnimationFrame:()=>{}});
  t.after(()=>{
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.cancelAnimationFrame;
  });
  const panel={isConnected:true,dataset:{}};
  const action=new EventTarget(),hold=new EventTarget(),canvas=new EventTarget();
  const status={},phases=[];
  let opening=false,checks=0;
  const message='附近没有水面，可以去破个洞';
  const round=fishingRound({panel,action,hold,status,canvas,meter:{},score:{},
    marker:{style:{}},band:{style:{}},exit:()=>{},castEffect:()=>{},motion:value=>phases.push(value),
    prepareCast:()=>{checks++;return opening?undefined:message;}});
  try {
    action.dispatchEvent(new Event('click'));
    assert.equal(checks,1);
    assert.equal(panel.dataset.phase,'ready');
    assert.equal(status.textContent,message);
    assert.deepEqual(phases,[]);

    opening=true;
    action.dispatchEvent(new Event('click'));
    assert.equal(checks,2);
    assert.equal(panel.dataset.phase,'casting');
    assert.deepEqual(phases,['cast']);
  } finally {
    round.stop();
  }
});

test('one round button becomes the hold control, draws the fight horizontally, and Esc exits',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const document=new EventTarget(),window=new EventTarget();
  Object.assign(globalThis,{document,window,requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{}});
  t.after(()=>{
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  const panel={isConnected:true,dataset:{}};
  const action=new EventTarget(),canvas=new EventTarget();
  let holding=false, exits=0;
  action.toggleAttribute=(key,value)=>{if(key==='data-hold') holding=value;};
  const actionLabel={},status={},meter={},score={},marker={style:{}},band={style:{}};
  const round=fishingRound({panel,action,actionLabel,status,canvas,meter,score,marker,band,
    exit:()=>{exits++;},castEffect:()=>{},motion:()=>{}});
  try {
    action.dispatchEvent(new Event('click'));
    t.mock.timers.tick(1_000);
    t.mock.timers.tick(20_000);
    assert.equal(panel.dataset.phase,'reel');
    assert.equal(holding,true);
    assert.equal(actionLabel.textContent,'按住收线');
    assert.equal(band.style.width,'38%');
    assert.equal(marker.style.left,'48%');
    assert.equal(meter.hidden,false);
    const escape=new Event('keydown',{cancelable:true});
    Object.defineProperty(escape,'code',{value:'Escape'});
    window.dispatchEvent(escape);
    assert.ok(escape.defaultPrevented);
    assert.equal(holding,false);
    assert.equal(panel.dataset.phase,'landing');
    t.mock.timers.tick(2_000);
    assert.equal(exits,1);
  } finally {
    round.stop();
  }
});

test('a pointer lock loss without a key event exits, but a denied or initial release does not',t=>{
  const document=new EventTarget(),window=new EventTarget(),canvas=new EventTarget();
  Object.assign(globalThis,{document,window,cancelAnimationFrame:()=>{}});
  t.after(()=>{
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.cancelAnimationFrame;
  });
  document.pointerLockElement=canvas;
  let exits=0;
  const round=fishingRound({panel:{isConnected:true,dataset:{},toggleAttribute:()=>{}},
    action:new EventTarget(),hold:new EventTarget(),status:{},canvas,meter:{},score:{},
    marker:{style:{}},band:{style:{}},lock:true,ignoreInitialUnlock:true,
    exit:()=>{exits++;},castEffect:()=>{},motion:()=>{}});
  try {
    document.pointerLockElement=null;
    document.dispatchEvent(new Event('pointerlockchange'));
    document.dispatchEvent(new Event('pointerlockerror'));
    assert.equal(exits,0);
    document.pointerLockElement=canvas;
    document.dispatchEvent(new Event('pointerlockchange'));
    document.pointerLockElement=null;
    document.dispatchEvent(new Event('pointerlockchange'));
    assert.equal(exits,1);
  } finally {
    round.stop();
  }
});
