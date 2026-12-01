import * as T from 'three';
import { WORLD_HUD_LAYER } from './scene.js';

const KEY = {
  forward:['KeyW','ArrowUp'], back:['KeyS','ArrowDown'],
  left:['KeyA','ArrowLeft'], right:['KeyD','ArrowRight'],
  rise:['Space'], sink:['ShiftLeft','ShiftRight'],
};
const MOVEMENT=new Set(Object.values(KEY).flat());
const UP=new T.Vector3(0,1,0);
const smooth=t=>t*t*(3-2*t);
const MODES={
  orbit:{label:'环绕',duration:10},
  push:{label:'推进',duration:7},
  zoom:{label:'变焦',duration:7},
  slide:{label:'平移',duration:8},
};

export function createFreeCamera(twin,hud,capturePhoto,photoView) {
  const {walk,interaction,requestRender}=twin;
  const canvas=walk.canvas;
  const prompt=hud.querySelector('[role="status"]');
  const choices=hud.querySelector('[data-shots]');
  const toolbar=document.getElementById('echo-film-tools');
  const reticle=document.getElementById('echo-film-reticle');
  const phone=document.getElementById('echo-phone');
  const viewfinder=phone.querySelector('.echo-phone-view');
  const photoStatus=phone.querySelector('output');
  let priorWalkPause;
  const modeKeys=['orbit','push','zoom','slide'];
  const input=new Set();
  const ray=new T.Raycaster(), cursor=new T.Vector2();
  const orientation=new T.Euler(0,0,0,'YXZ');
  const forward=new T.Vector3(),right=new T.Vector3(),desired=new T.Vector3();
  const liftPoint=new T.Vector3(),look=new T.Vector3(),box=new T.Box3();
  let camera=null,selected=null,shot=null,press=null,lockPending=false,timer,zoomGoal=57;
  const locked=()=>document.pointerLockElement===canvas;

  function clearPrompt() {
    clearTimeout(timer);
    hud.hidden=true;
    choices.hidden=true;
  }
  function hint(text,{menu=false,duration=6200}={}) {
    clearTimeout(timer);
    prompt.textContent=text;
    choices.hidden=!menu;
    hud.hidden=false;
    timer=setTimeout(clearPrompt,duration);
  }
  function open(source) {
    walk.releaseLock();
    walk.keys.clear();
    walk.cameraMode=true;
    camera=source.clone();
    camera.layers.disable(WORLD_HUD_LAYER);
    camera.near=.15;
    zoomGoal=camera.fov;
    camera.updateProjectionMatrix();
    orientation.setFromQuaternion(camera.quaternion,'YXZ');
    document.body.classList.add('echo-filming');
    toolbar.hidden=reticle.hidden=false;
    canvas.focus();
    hint('点建筑或按 T 选目标 · H 隐藏界面 · P 拍照 · V 退出');
    requestRender();
  }
  function close() {
    if (!camera) return;
    walk.releaseLock();
    camera=null;
    selected=shot=press=null;
    lockPending=false;
    walk.cameraMode=false;
    input.clear();
    clearPrompt();
    hidePhone();
    toolbar.hidden=reticle.hidden=true;
    document.body.classList.remove('echo-filming','echo-camera-hidden','echo-camera-shot');
    canvas.focus();
    requestRender();
  }
  function stopShot() {
    if (!shot) return;
    shot=null;
    zoomGoal=camera.fov;
    document.body.classList.remove('echo-camera-shot');
    orientation.setFromQuaternion(camera.quaternion,'YXZ');
  }
  function turn(dx,dy) {
    if (!(dx||dy)) return;
    stopShot();
    orientation.y-=dx*.0024;
    orientation.x=T.MathUtils.clamp(orientation.x-dy*.0024,-1.54,1.54);
    orientation.z=0;
    camera.quaternion.setFromEuler(orientation);
    requestRender();
  }
  function updateProjection(fov=camera.fov) {
    if (camera.fov===fov && camera.aspect===walk.camera.aspect) return;
    camera.fov=fov;
    camera.aspect=walk.camera.aspect;
    camera.updateProjectionMatrix();
  }
  function selectBuilding(e) {
    if (!phone.hidden) return;
    const rect=canvas.getBoundingClientRect();
    if (!e||locked()) cursor.set(0,0);
    else cursor.set((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
    camera.updateMatrixWorld();
    ray.setFromCamera(cursor,camera);
    const hit=ray.intersectObjects(interaction.pick.meshes,false)[0];
    const item=hit&&interaction.pick.byId.get(hit.object.userData.pickId);
    if (!item) {
      if (!e) hint('把准心对准建筑，再按 T。',{duration:2600});
      return;
    }
    stopShot();
    if (locked()) walk.releaseLock();
    selected=item;
    hint(item.name+' · 1 环绕 · 2 推进 · 3 变焦 · 4 平移',{menu:true,duration:8500});
  }
  function setLock() {
    if (locked()) {walk.releaseLock();return;}
    if (lockPending) return;
    lockPending=true;
    const failed=()=>{
      if (!lockPending) return;
      lockPending=false;
      if (camera) hint('鼠标暂时无法锁定。可以用左键拖动视角。',{duration:4200});
    };
    if (!canvas.requestPointerLock) {failed();return;}
    try {canvas.requestPointerLock()?.catch?.(failed);}
    catch {failed();}
  }
  document.addEventListener('pointerlockchange',()=>{
    lockPending=false;
    if (camera&&locked()) {
      if (!phone.hidden) walk.releaseLock();
      else clearPrompt();
    }
  });
  document.addEventListener('pointerlockerror',()=>{
    if (!camera||!lockPending) return;
    lockPending=false;
    hint('鼠标暂时无法锁定。可以用左键拖动视角。',{duration:4200});
  });
  document.addEventListener('mousemove',e=>{
    if (camera&&locked()) turn(e.movementX,e.movementY);
  });
  canvas.addEventListener('contextmenu',e=>{if(camera)e.preventDefault();});
  canvas.addEventListener('pointerdown',e=>{
    if (!camera) return;
    if (e.button===2) {
      e.preventDefault();
      setLock();
      return;
    }
    if (e.button!==0) return;
    press={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};
    if (!locked()) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if (!camera||locked()||press?.id!==e.pointerId) return;
    const dx=e.clientX-press.x,dy=e.clientY-press.y;
    if (!press.moved&&Math.hypot(dx,dy)<5) return;
    press.moved=true;
    press.x=e.clientX;press.y=e.clientY;
    turn(dx,dy);
  });
  canvas.addEventListener('pointerup',e=>{
    if (!camera||e.button!==0||press?.id!==e.pointerId) return;
    const move=press.moved;
    press=null;
    if (!move) selectBuilding(e);
  });
  for (const name of ['pointercancel','lostpointercapture']) {
    canvas.addEventListener(name,e=>{if(press?.id===e.pointerId)press=null;});
  }
  canvas.addEventListener('wheel',e=>{
    if (!camera) return;
    e.preventDefault();
    stopShot();
    zoomGoal=T.MathUtils.clamp(zoomGoal+T.MathUtils.clamp(e.deltaY,-110,110)*.072,24,86);
    requestRender();
  },{passive:false});

  function togglePhone() {
    if (!phone.hidden) {hidePhone();return;}
    if (!camera) {
      priorWalkPause=walk.inputPaused;
      walk.inputPaused=true;
      walk.keys.clear();
    }
    stopShot();
    clearPrompt();
    walk.releaseLock();
    photoStatus.textContent='照片自动存入校园相册';
    phone.hidden=false;
    document.body.classList.add('echo-camera-photo');
    canvas.focus();
  }
  function hidePhone() {
    phone.hidden=true;
    if (priorWalkPause!==undefined) {
      walk.inputPaused=priorWalkPause;
      priorWalkPause=undefined;
    }
    document.body.classList.remove('echo-camera-photo');
  }
  function shutter() {
    if (phone.hidden) return;
    const source=camera||photoView();
    const frameCamera=source.clone();
    frameCamera.layers.disable(WORLD_HUD_LAYER);
    frameCamera.updateMatrixWorld();
    const rect=viewfinder.getBoundingClientRect();
    const left=rect.left+viewfinder.clientLeft,top=rect.top+viewfinder.clientTop;
    const error=capturePhoto(frameCamera,{left,top,width:viewfinder.clientWidth,height:viewfinder.clientHeight},selected?.name);
    requestRender();
    photoStatus.textContent=error||'已自动保存到校园相册';
    if (!error) {
      viewfinder.classList.remove('is-flashing');
      void viewfinder.offsetWidth;
      viewfinder.classList.add('is-flashing');
    }
    canvas.focus();
  }
  phone.addEventListener('click',e=>{
    const control=e.target.closest('[data-phone]');
    if (control?.dataset.phone==='close') {hidePhone();canvas.focus();}
    else if (control?.dataset.phone==='shutter') shutter();
  });
  const tools={
    target:()=>selectBuilding(),
    manual:()=>{stopShot();clearPrompt();canvas.focus();},
    photo:togglePhone,
    hide:()=>{hidePhone();clearPrompt();document.body.classList.toggle('echo-camera-hidden');canvas.focus();},
  };
  toolbar.addEventListener('click',e=>{
    const control=e.target.closest('[data-film]');
    if (control) tools[control.dataset.film]();
  });
  document.addEventListener('keydown',e=>{
    if (e.ctrlKey||e.altKey||e.metaKey) return;
    if (!camera) {
      if (phone.hidden||e.repeat||!['KeyP','Escape','Enter'].includes(e.code)) return;
      e.preventDefault();
      if (e.code==='Enter') shutter();
      else {hidePhone();canvas.focus();}
      return;
    }
    if (e.code==='KeyV'&&!e.repeat) {e.preventDefault();close();return;}
    if (e.code==='Escape'&&!e.repeat) {
      if (!locked()) {
        e.preventDefault();
        if (!phone.hidden) {hidePhone();canvas.focus();}
        else close();
      }
      return;
    }
    const menuKey={KeyT:'target',KeyG:'manual',KeyC:'photo',KeyP:'photo',KeyH:'hide'}[e.code];
    const shotKey=/^Digit[1-4]$/.test(e.code)?modeKeys[Number(e.code.at(-1))-1]:null;
    if (!e.repeat&&(menuKey||shotKey||e.code==='Enter'&&!phone.hidden)) {
      e.preventDefault();
      if (menuKey) tools[menuKey]();
      else if (shotKey&&!selected) selectBuilding();
      else if (shotKey&&phone.hidden) startShot(shotKey);
      else if (!shotKey) shutter();
      return;
    }
    if (!MOVEMENT.has(e.code) || e.target.closest?.('button') && e.code==='Space') return;
    e.preventDefault();
    input.add(e.code);
  });
  document.addEventListener('keyup',e=>input.delete(e.code));
  window.addEventListener('blur',()=>{input.clear();press=null;});

  function travel(next) {
    const floor=walk.heightAt(next.x,next.z)??walk.baseY;
    next.y=T.MathUtils.clamp(next.y,floor+.84*walk.scale,walk.baseY+380*walk.scale);
    walk.clipCamera(camera.position,next);
    camera.position.copy(next);
  }
  function shotFrame(plan,t,out) {
    const {center,radius,bearing,rise,mode,fov}=plan;
    let angle=bearing,distance=radius,elevation=rise;
    switch(mode) {
      case 'orbit': angle+=T.MathUtils.lerp(-.48,.90,t); elevation*=T.MathUtils.lerp(.88,1.20,t); break;
      case 'push': distance*=T.MathUtils.lerp(1.52,.84,t); elevation*=T.MathUtils.lerp(1.48,.77,t); break;
      case 'slide': angle-=.18; break;
    }
    out.set(center.x+Math.sin(angle)*distance,center.y+elevation,center.z+Math.cos(angle)*distance);
    if (mode==='slide') {
      const lateral=radius*T.MathUtils.lerp(-.50,.50,t);
      out.x+=Math.cos(angle)*lateral;
      out.z-=Math.sin(angle)*lateral;
    }
    return mode==='zoom'?T.MathUtils.lerp(fov+12,Math.max(27,fov-13),t):fov;
  }
  function startShot(mode) {
    if (!camera||!selected||!MODES[mode]) return;
    box.setFromObject(selected.root);
    if (box.isEmpty()) return;
    const center=box.getCenter(new T.Vector3());
    const size=box.getSize(new T.Vector3()), s=walk.scale;
    const span=Math.max(size.x,size.z,size.y*1.5);
    const radius=T.MathUtils.clamp(span*1.30,20*s,310*s);
    const dx=camera.position.x-center.x,dz=camera.position.z-center.z;
    const bearing=Math.hypot(dx,dz)<2*s?Math.PI*.78:Math.atan2(dx,dz);
    shot={mode,center,radius,bearing,rise:Math.min(160*s,Math.max(size.y*.8+span*.30,11*s)),fov:51,
      elapsed:0,duration:MODES[mode].duration,lead:T.MathUtils.clamp(camera.position.distanceTo(center)/(75*s),1.8,4.0),
      start:camera.position.clone(),rotation:camera.quaternion.clone(),startFov:camera.fov};
    document.body.classList.add('echo-camera-shot');
    hint(selected.name+' · '+MODES[mode].label,{duration:1300});
    canvas.focus();
  }
  choices.addEventListener('click',e=>{
    const control=e.target.closest('[data-shot]');
    if (control) startShot(control.dataset.shot);
  });
  function tickShot(dt) {
    const plan=shot;
    plan.elapsed+=dt;
    const passing=plan.elapsed>=plan.lead;
    const t=smooth(T.MathUtils.clamp((plan.elapsed-plan.lead)/plan.duration,0,1));
    const fov=shotFrame(plan,t,desired);
    if (!passing) {
      const lead=smooth(plan.elapsed/plan.lead);
      // Climb as we approach the first composition, so the transition clears nearby roofs.
      liftPoint.copy(desired);
      desired.lerpVectors(plan.start,liftPoint,lead);
      desired.y+=Math.sin(Math.PI*lead)*Math.min(plan.rise*.75,40*walk.scale);
      travel(desired);
      camera.lookAt(plan.center);
      camera.quaternion.slerpQuaternions(plan.rotation,camera.quaternion,lead);
      updateProjection(T.MathUtils.lerp(plan.startFov,fov,lead));
    } else {
      travel(desired);
      camera.lookAt(plan.center);
      updateProjection(fov);
      if (t===1) stopShot();
    }
    requestRender();
  }
  function tick(dt) {
    if (!camera) return;
    updateProjection();
    const axis=(a,b)=>Number(KEY[a].some(key=>input.has(key)))-Number(KEY[b].some(key=>input.has(key)));
    const x=axis('right','left'),y=axis('rise','sink'),z=axis('forward','back');
    if (x||y||z) {
      stopShot();
      camera.getWorldDirection(forward);
      right.crossVectors(forward,UP).normalize();
      desired.set(0,y,0).addScaledVector(forward,z).addScaledVector(right,x);
      desired.normalize().multiplyScalar(23*walk.scale*dt).add(camera.position);
      travel(desired);
      requestRender();
    } else if (shot) tickShot(dt);
    if (!shot&&Math.abs(camera.fov-zoomGoal)>.02) {
      updateProjection(T.MathUtils.damp(camera.fov,zoomGoal,14,dt));
      requestRender();
    }
  }
  return {open,close,tick,togglePhone,get active(){return Boolean(camera);},get camera(){return camera;}};
}
