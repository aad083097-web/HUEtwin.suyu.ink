import * as T from 'three';
import { POINTER_LOCK_FAILURE } from './wechat.js';
import { WORLD_HUD_LAYER } from './scene.js';
import { createCinematicTour } from './cinematic-tour.js';

const KEY = {
  forward:['KeyW','ArrowUp'], back:['KeyS','ArrowDown'],
  left:['KeyA','ArrowLeft'], right:['KeyD','ArrowRight'],
  rise:['Space'], sink:['KeyC'], fast:['ShiftLeft','ShiftRight'],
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

export function createFreeCamera(twin,hud,capturePhoto,actors) {
  const {walk,interaction,requestRender}=twin;
  const canvas=walk.canvas;
  const prompt=hud.querySelector('[role="status"]');
  const choices=hud.querySelector('[data-shots]');
  const toolbar=document.getElementById('echo-film-tools');
  const reelPanel=toolbar.querySelector('[data-reel]');
  const reelSelect=reelPanel.querySelector('select');
  const reelMode=reelPanel.querySelector('[data-reel-mode]');
  const reelStyle=reelPanel.querySelector('[data-reel-style]');
  const reelList=reelPanel.querySelector('ol');
  const reel=[];
  const presetIds=['01_library','06_service','05_conference','lovers_hill','j01','j02'];
  const reticle=document.getElementById('echo-film-reticle');
  const phone=document.getElementById('echo-phone');
  const viewfinder=phone.querySelector('.echo-phone-view');
  const photoStatus=phone.querySelector('output');
  const zoomControl=phone.querySelector('input');
  const zoomLabel=phone.querySelector('.echo-photo-zoom span');
  const freeOption=phone.querySelector('[data-phone="free"]');
  const photoCamera=new T.PerspectiveCamera();
  photoCamera.layers.disable(WORLD_HUD_LAYER);
  const photoAngle=new T.Euler(0,0,0,'YXZ');
  const photoPivot=new T.Vector3(), photoDirection=new T.Vector3();
  const exportCamera=new T.PerspectiveCamera();
  const shutterButton=phone.querySelector('[data-phone="shutter"]');
  let priorFocus, photoDrag, photoMode, photoFov, photoArm, photoSession=0, saving=false;
  // 相机高度：右摇杆上下拉，范围 -0.6~+2.4 米（乘场景比例），第一人称和第三人称都能用
  const LIFT_MAX=2.4, LIFT_MIN=-.6;
  let photoLift=0;
  const modeKeys=['orbit','push','zoom','slide'];
  const input=new Set();
  const ray=new T.Raycaster(), cursor=new T.Vector2();
  const orientation=new T.Euler(0,0,0,'YXZ');
  const forward=new T.Vector3(),right=new T.Vector3(),desired=new T.Vector3();
  const liftPoint=new T.Vector3(),look=new T.Vector3(),box=new T.Box3();
  let camera=null,selected=null,shot=null,press=null,lockPending=false,timer,zoomGoal=57;
  const tour=createCinematicTour(twin,{
    onHint:hint,
    onStop:()=>{
      if (!camera) return;
      zoomGoal=camera.fov;
      orientation.setFromQuaternion(camera.quaternion,'YXZ');
    },
  });
  const locked=()=>document.pointerLockElement===canvas;
  const photoHint=()=>twin.touchMode?'拖动屏幕转视角 · 左摇杆移动 · 右摇杆升降':
    locked()?'移动鼠标取景 · WASD / 方向键移动 · 左键或 Enter 拍照 · P 退出':'WASD / 方向键移动 · 拖动转动视角 · Enter 拍照';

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
    hint(twin.touchMode?'拖动视角 · 点按建筑选运镜 · 电影巡游':'M 电影巡游 · R 录制短片 · 点建筑选目标 · H 隐藏界面 · I 退出');
    requestRender();
  }
  function close() {
    if (!camera) return;
    tour.stop({silent:true});
    setReelOpen(false);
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
    if (tour.active) tour.stop({silent:true});
    if (!shot) return;
    shot=null;
    zoomGoal=camera.fov;
    document.body.classList.remove('echo-camera-shot');
    orientation.setFromQuaternion(camera.quaternion,'YXZ');
  }
  function turn(dx,dy,sensitivity=.0024) {
    if (!(dx||dy)) return;
    stopShot();
    orientation.y-=dx*sensitivity;
    orientation.x=T.MathUtils.clamp(orientation.x-dy*sensitivity,-1.54,1.54);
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
      if (!e) hint(twin.touchMode?'把准心对准建筑，再点按选目标。':'把准心对准建筑，再按 T。',{duration:2600});
      return;
    }
    if (!reelPanel.hidden) { addReel(item, true); return; }
    stopShot();
    if (locked()) walk.releaseLock();
    selected=item;
    hint(item.name+(twin.touchMode?' · 选择运镜':' · 1 环绕 · 2 推进 · 3 变焦 · 4 平移'),{menu:true,duration:8500});
  }
  function setLock() {
    if (locked()) {walk.releaseLock();return;}
    if (lockPending) return;
    lockPending=true;
    const failed=()=>{
      if (!lockPending) return;
      lockPending=false;
      if (camera) hint(POINTER_LOCK_FAILURE,{duration:6500});
    };
    if (!canvas.requestPointerLock) {failed();return;}
    try {canvas.requestPointerLock()?.catch?.(failed);}
    catch {failed();}
  }
  document.addEventListener('pointerlockchange',()=>{
    lockPending=false;
    if (!phone.hidden&&!saving) photoStatus.textContent=photoHint();
    else if (camera&&locked()) clearPrompt();
  });
  document.addEventListener('pointerlockerror',()=>{
    if (!camera||!lockPending) return;
    lockPending=false;
    hint(POINTER_LOCK_FAILURE,{duration:6500});
  });
  document.addEventListener('mousemove',e=>{
    if (!locked()) return;
    if (!phone.hidden) turnPhoto(e.movementX,e.movementY);
    else if (camera) turn(e.movementX,e.movementY);
  });
  canvas.addEventListener('pointerdown',e=>{
    if (phone.hidden||!locked()||e.button!==0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void shutter();
  },true);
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
    turn(dx,dy,e.pointerType === 'touch' ? .0029 : undefined);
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

  function setPhotoMode(mode,source,starting=false) {
    const preserveAim=!starting&&photoMode!=='free'&&mode!=='free';
    photoMode=mode;
    photoFov=mode==='free'?source.fov:57;
    photoCamera.far=source.far;
    photoCamera.near=.12;
    if (!preserveAim) photoAngle.setFromQuaternion(source.quaternion,'YXZ');
    walk.photoYaw=mode==='free'?undefined:photoAngle.y;
    const eye=walk.camera.position;
    photoArm=5.7*walk.scale;
    if (mode==='third'&&starting) {
      photoArm=Math.min(photoArm,Math.max(2.6*walk.scale,source.position.distanceTo(eye)));
      photoFov=source.fov;
    }
    for (const key of ['first','third','free']) {
      phone.querySelector(`[data-phone="${key}"]`).setAttribute('aria-pressed',String(key===mode));
    }
    requestRender();
  }
  function setFormat(format) {
    phone.dataset.format=format;
    // 只有一个切换键：显示当前比例，点一次就切到另一种（竖屏 ↔ 横屏）
    const toggle=phone.querySelector('[data-phone="format"]');
    if (toggle) {
      const landscape=format==='landscape';
      toggle.textContent=landscape?'横屏':'竖屏';
      toggle.setAttribute('aria-label',landscape?'当前横屏，点按切换为竖屏':'当前竖屏，点按切换为横屏');
      toggle.dataset.format=format;
    }
    requestRender();
  }
  function toggleFormat() {
    setFormat(phone.dataset.format==='portrait'?'landscape':'portrait');
  }
  function setZoom(value) {
    zoomControl.value=String(T.MathUtils.clamp(value,.7,3));
    zoomLabel.textContent=Number(zoomControl.value)+'×';
    requestRender();
  }
  function composePhoto() {
    const rect=canvas.getBoundingClientRect();
    const frame=viewfinder.getBoundingClientRect();
    if (!rect.width||!rect.height||!frame.width||!frame.height) return;
    const lift=photoLift*walk.scale;
    if (photoMode==='third') {
      const head=walk.camera.position;
      photoPivot.set(head.x,head.y+.43*walk.scale+lift,head.z);
      photoDirection.set(0,0,1).applyEuler(photoAngle);
      photoCamera.position.copy(photoPivot).addScaledVector(photoDirection,photoArm);
      walk.clipCamera(photoPivot,photoCamera.position);
      actors.player.visible=photoCamera.position.distanceToSquared(photoPivot)>(.76*walk.scale)**2;
    } else {
      photoCamera.position.copy(photoMode==='free'?camera.position:walk.camera.position);
      if (lift) photoCamera.position.y+=lift;
      actors.player.visible=photoMode==='free'&&walk.active;
    }
    photoCamera.quaternion.setFromEuler(photoAngle);
    photoCamera.fov=photoFov;
    photoCamera.zoom=Number(zoomControl.value)*frame.height/rect.height;
    // Center the lens in the viewfinder even when the controls shift it off screen center.
    photoCamera.setViewOffset(rect.width,rect.height,
      rect.left+rect.width/2-frame.left-frame.width/2,
      rect.top+rect.height/2-frame.top-frame.height/2,rect.width,rect.height);
    photoCamera.updateMatrixWorld();
    return frame;
  }
  function togglePhone({target,portraitWithPlayer=false,hint}={}) {
    if (!phone.hidden) {hidePhone();return;}
    priorFocus=document.activeElement;
    photoSession++;
    stopShot();
    press=null;
    clearPrompt();
    walk.touchAxes.f=walk.touchAxes.r=0;
    photoStatus.textContent=saving?'正在生成 1080P 照片…':photoHint();
    phone.hidden=false;
    freeOption.hidden=!camera;
    const source=camera||actors.viewCamera();
    const aim=target?source.clone():source;
    if(target) {
      aim.position.copy(walk.camera.position);
      aim.lookAt(target);
    }
    setPhotoMode(camera?'free':target?(portraitWithPlayer?'third':'first'):actors.isFirstPerson()?'first':'third',aim,true);
    setFormat(target||twin.touchMode?'landscape':'portrait');
    if(hint) photoStatus.textContent=hint;
    setZoom(1);
    photoLift=0;
    for (const stick of phone.querySelectorAll('[data-photo-stick]')) stick.querySelector('i').style.transform='';
    document.body.classList.add('echo-camera-photo');
    viewfinder.focus();
  }
  function hidePhone() {
    if (phone.hidden) return;
    phone.hidden=true;
    photoDrag=null;
    if (locked()&&!camera) {
      walk.rotation.copy(photoAngle);
      walk.camera.rotation.copy(walk.rotation);
    }
    walk.photoYaw=undefined;
    walk.keys.clear();
    if (camera) actors.player.visible=walk.active;
    else actors.viewCamera();
    document.body.classList.remove('echo-camera-photo');
    (priorFocus?.isConnected&&priorFocus.getClientRects().length?priorFocus:canvas).focus();
    requestRender();
  }
  async function shutter() {
    if (saving||phone.hidden) return;
    const frame=composePhoto();
    if (!frame) {photoStatus.textContent='画面还没有准备好，请再拍一次。';return;}
    const session=photoSession;
    const landscape=phone.dataset.format==='landscape';
    exportCamera.copy(photoCamera);
    exportCamera.clearViewOffset();
    exportCamera.aspect=landscape?16/9:9/16;
    exportCamera.zoom=Number(zoomControl.value);
    exportCamera.updateProjectionMatrix();

    saving=shutterButton.disabled=true;
    photoStatus.textContent='正在生成 1080P 照片…';
    photoStatus.setAttribute('aria-busy','true');
    viewfinder.classList.remove('is-flashing');
    void viewfinder.offsetWidth;
    viewfinder.classList.add('is-flashing');
    viewfinder.focus();
    try {
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      if (phone.hidden||photoSession!==session) return;
      const status=await capturePhoto(exportCamera,photoCamera,landscape,photoMode==='free'?selected?.name:undefined);
      if (!phone.hidden&&photoSession===session) {
        if (status?.review) {
          hidePhone();
          status.review();
        } else photoStatus.textContent=status||'1080P 照片已下载，并保存到校园相册';
      } else status?.discard?.();
    } catch (error) {
      if (!phone.hidden&&photoSession===session) photoStatus.textContent=error.message||'照片没有存下来，请再试一次。';
    } finally {
      saving=shutterButton.disabled=false;
      photoStatus.removeAttribute('aria-busy');
      if (!phone.hidden&&photoSession!==session) photoStatus.textContent=photoHint();
      requestRender();
    }
  }
  function turnPhoto(dx,dy,sensitivity=.004) {
    photoAngle.y-=dx*sensitivity;
    if (photoMode!=='free') walk.photoYaw=photoAngle.y;
    photoAngle.x=T.MathUtils.clamp(photoAngle.x-dy*sensitivity,-1.43,1.43);
    requestRender();
  }
  // 转视角不再限定在取景框里：整块屏幕都能拖，只避开按钮、输入框和摇杆
  phone.addEventListener('pointerdown',e=>{
    if (!e.isPrimary||e.button!==0) return;
    if (e.target.closest?.('button, input, label, a, [data-photo-stick]')) return;
    photoDrag={id:e.pointerId,x:e.clientX,y:e.clientY};
    try {phone.setPointerCapture(e.pointerId);} catch { /* 有些浏览器不支持捕获 */ }
    viewfinder.focus();
  });
  phone.addEventListener('pointermove',e=>{
    if (photoDrag?.id!==e.pointerId) return;
    turnPhoto(e.clientX-photoDrag.x,e.clientY-photoDrag.y,e.pointerType === 'touch' ? .0048 : undefined);
    photoDrag.x=e.clientX;photoDrag.y=e.clientY;
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    phone.addEventListener(type,e=>{if(photoDrag?.id===e.pointerId)photoDrag=null;});
  }
  // 手机相机的两个圆摇杆：左=移动人物（喂 walk.touchAxes，和平时走路同一套输入），
  // 右=升降相机（只改 photoLift，不动人物）。
  function bindStick(element,kind) {
    const knob=element.querySelector('i');
    let active=null;
    const apply=event=>{
      const rect=element.getBoundingClientRect();
      const radius=Math.max(28,rect.width*.34);
      // 摇杆盘的中心就是基准点：手指按住哪里都行，方向按相对圆心的偏移算
      const dx=event.clientX-(rect.left+rect.width/2);
      const dy=event.clientY-(rect.top+rect.height/2);
      if (kind==='move') {
        const length=Math.hypot(dx,dy);
        const scale=Math.max(radius,length);
        const magnitude=length>radius*.14?1:0;
        walk.touchAxes.r=dx/scale*magnitude;
        walk.touchAxes.f=-dy/scale*magnitude;
        knob.style.transform=`translate(${walk.touchAxes.r*radius}px,${-walk.touchAxes.f*radius}px)`;
      } else {
        // 往上拉 = 相机升高（最多 +2.4 米），往下拉 = 降低（最低 -0.6 米，别钻进地里）
        const clamped=Math.max(-1,Math.min(1,dy/radius));
        photoLift=Math.max(LIFT_MIN,Math.min(LIFT_MAX,-clamped*LIFT_MAX));
        knob.style.transform=`translate(0,${-photoLift/LIFT_MAX*radius}px)`;
      }
      requestRender();
    };
    element.addEventListener('pointerdown',event=>{
      if (event.button!==0) return;
      event.preventDefault();
      event.stopPropagation();
      try { element.setPointerCapture(event.pointerId); } catch { /* 忽略 */ }
      active=event.pointerId;
      element.classList.add('is-active');
      apply(event);
    });
    element.addEventListener('pointermove',event=>{
      if (active!==event.pointerId) return;
      event.preventDefault();
      apply(event);
    });
    const finish=event=>{
      if (active!==event.pointerId) return;
      active=null;
      element.classList.remove('is-active');
      if (kind==='move') { walk.touchAxes.f=walk.touchAxes.r=0; knob.style.transform=''; }
      requestRender();
    };
    for (const type of ['pointerup','pointercancel','lostpointercapture']) element.addEventListener(type,finish);
  }
  for (const stick of phone.querySelectorAll('[data-photo-stick]')) bindStick(stick,stick.dataset.photoStick);
  phone.addEventListener('wheel',e=>{
    e.preventDefault();
    if (e.deltaY) setZoom(Number(zoomControl.value)-Math.sign(e.deltaY)*.1);
  },{passive:false});
  zoomControl.addEventListener('input',()=>setZoom(Number(zoomControl.value)));
  new ResizeObserver(()=>{if (!phone.hidden) requestRender();}).observe(viewfinder);
  phone.addEventListener('click',e=>{
    const action=e.target.closest('[data-phone]')?.dataset.phone;
    if (action==='close') hidePhone();
    else if (action==='shutter') shutter();
    else if (action==='first'||action==='third') setPhotoMode(action,walk.camera);
    else if (action==='free'&&camera) setPhotoMode(action,camera);
    else if (action==='format'||action==='portrait'||action==='landscape') toggleFormat();
    if (action&&action!=='close'&&e.detail>0) viewfinder.focus();
  });
  function reelTargets() {
    const targets=new Map(interaction.pick.byId);
    const hill=twin.scene.getObjectByProperty('name','lovers_hill__情人坡')||
      twin.scene.getObjectByName('lovers_hill | 情人坡');
    if (hill) targets.set('lovers_hill',{id:'lovers_hill',name:'情人坡',root:hill});
    else twin.scene.traverse(node=>{
      if ((node.userData.name||node.name)==='lovers_hill | 情人坡') {
        targets.set('lovers_hill',{id:'lovers_hill',name:'情人坡',root:node});
      }
    });
    return targets;
  }
  function setReelOpen(open) {
    reelPanel.hidden=!open;
    toolbar.querySelector('[data-film="reel"]').setAttribute('aria-expanded',String(open));
    if (!open) return;
    stopShot();
    clearPrompt();
    walk.releaseLock();
    reelSelect.replaceChildren(new Option('选择目标…',''));
    const targets=[...reelTargets().values()].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
    for (const item of targets) reelSelect.add(new Option(item.name,item.id));
    renderReel();
  }
  function renderReel() {
    reelList.replaceChildren();
    reel.forEach(({item},index)=>{
      const li=document.createElement('li');
      li.textContent=item.name;
      const remove=document.createElement('button');
      remove.type='button';
      remove.textContent='移除';
      remove.setAttribute('aria-label','移除 '+item.name);
      remove.onclick=()=>{reel.splice(index,1);renderReel();};
      li.append(remove);
      reelList.append(li);
    });
    reelPanel.querySelector('[data-film="exportReel"]').disabled=!reel.length;
    reelPanel.querySelector('[data-film="clearReel"]').disabled=!reel.length;
  }
  function addReel(item, fromCanvas=false) {
    if (!item) {hint('先选择一个目标。',{duration:2500});return;}
    if (reel.length>=12) {hint('每条短片最多录制 12 个镜头。',{duration:2500});return;}
    let bearing=item.id==='06_service'?-.58:item.id==='05_conference'?.58:0;
    if (fromCanvas) {
      const center=new T.Box3().setFromObject(item.root).getCenter(new T.Vector3());
      bearing=Math.atan2(camera.position.x-center.x,camera.position.z-center.z);
    }
    reel.push({item,bearing});
    renderReel();
  }
  function loadLibraryReel() {
    const targets=reelTargets();
    if (presetIds.some(id=>!targets.has(id))) {
      hint('图书馆路线的目标还没加载齐，请稍后再试。',{duration:3000});
      return;
    }
    reel.length=0;
    for (const id of presetIds) addReel(targets.get(id));
    reelMode.value='continuous';
    reelStyle.value='dolly';
  }
  function exportReel() {
    if (!camera||!reel.length||tour.recording) return;
    const style=reelStyle.value;
    const shots=reel.flatMap(({item,bearing},index)=>{
      const bounds=new T.Box3().setFromObject(item.root);
      if (bounds.isEmpty()) return [];
      const size=bounds.getSize(new T.Vector3());
      const center=bounds.getCenter(new T.Vector3());
      const span=Math.max(size.x,size.z,size.y*1.7,12*walk.scale);
      const front=item.id==='01_library'&&Math.abs(bearing)<.1;
      const baseY=bounds.max.y;
      const reach=style==='orbit'?1.42:style==='slide'?1.48:null;
      const positions=[0,.5,1].map(t=>{
        const angle=bearing+T.MathUtils.lerp(front?-.06:-.22,front?.06:.23,t)*(style==='orbit'?1.8:1);
        const distance=span*(reach??T.MathUtils.lerp(2.0,1.04,t));
        const lateral=style==='slide'?span*(t-.5)*.65:0;
        const altitude=style==='dolly'?(front?.03:.19):T.MathUtils.lerp(front?.025:.22,front?.10:.44,t);
        return [center.x+Math.sin(angle)*distance+Math.cos(angle)*lateral,
          baseY+span*altitude,
          center.z+Math.cos(angle)*distance-Math.sin(angle)*lateral];
      });
      const targets=[-.036,0,.036].map(offset=>[
        center.x+Math.cos(bearing)*span*offset,center.y+size.y*.05,center.z-Math.sin(bearing)*span*offset,
      ]);
      const near=new T.Vector3(...positions[2]).distanceTo(new T.Vector3(...targets[2]));
      const far=new T.Vector3(...positions[0]).distanceTo(new T.Vector3(...targets[0]));
      const dollyEnd=T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(19)/2)*far/near));
      const fov=style==='dolly'?[19,dollyEnd]:[34,34];
      return [{id:'reel-'+index,cn:item.name,en:'',dur:4,pos:positions,tgt:targets,fov,dolly:style==='dolly'}];
    });
    if (!shots.length) {hint('暂时无法为这些目标生成镜头。');return;}
    stopShot();
    clearPrompt();
    input.clear();
    walk.releaseLock();
    setReelOpen(false);
    canvas.focus();
    const route=reelMode.value==='continuous'?continuousReel(shots):shots;
    tour.start(camera,{withMood:false,record:true,shots:route});
  }
  function continuousReel(shots) {
    const pos=[],tgt=[],lenses=[],times=[],stops=[];
    let time=0;
    function append(position,target,lens,seconds) {
      time+=seconds;
      times.push(time);
      pos.push(position);
      tgt.push(target);
      lenses.push(lens);
    }
    for (const [index,shot] of shots.entries()) {
      const previous=shots[index-1];
      if (previous) {
        const from=previous.pos.at(-1),to=shot.pos[0];
        const a=new T.Vector3(...from),b=new T.Vector3(...to);
        const heading=new T.Vector3(...previous.tgt.at(-1)).lerp(new T.Vector3(...shot.tgt[0]),.5);
        const travel=Math.max(5,a.distanceTo(b)/(55*walk.scale));
        const clearance=Math.max(a.y,b.y,walk.baseY+85*walk.scale);
        for (const fraction of [.28,.72]) {
          const point=a.clone().lerp(b,fraction);
          point.y=clearance;
          const aim=heading.clone().lerp(new T.Vector3(...shot.tgt[0]),fraction);
          append(point.toArray(),aim.toArray(),44,travel*(fraction===.28?.28:.44));
        }
        append(shot.pos[0],shot.tgt[0],shot.fov[0],travel*.28);
      } else append(shot.pos[0],shot.tgt[0],shot.fov[0],0);
      const start=time;
      append(shot.pos[1],shot.tgt[1],T.MathUtils.lerp(...shot.fov,.5),2);
      append(shot.pos[2],shot.tgt[2],shot.fov[1],2);
      stops.push({name:shot.cn,start,end:time,dolly:shot.dolly});
    }
    return [{id:'continuous-reel',cn:'',en:'',dur:time,pos,tgt,times,lenses,stops,fov:[34,34]}];
  }
  const tools={
    tour:()=>{shot=null;clearPrompt();tour.toggle(camera);canvas.focus();},
    record:()=>{shot=null;clearPrompt();tour.toggleRecord(camera);canvas.focus();},
    reel:()=>setReelOpen(reelPanel.hidden),
    addReel:()=>addReel(reelTargets().get(reelSelect.value)),
    libraryReel:loadLibraryReel,
    clearReel:()=>{reel.length=0;renderReel();},
    exportReel,
    target:()=>selectBuilding(),
    manual:()=>{stopShot();clearPrompt();canvas.focus();},
    photo:togglePhone,
    hide:()=>{hidePhone();clearPrompt();document.body.classList.toggle('echo-camera-hidden');canvas.focus();},
    close,
  };
  toolbar.addEventListener('click',e=>{
    const control=e.target.closest('[data-film]');
    if (control) tools[control.dataset.film]?.();
  });
  document.addEventListener('keydown',e=>{
    if (e.ctrlKey||e.altKey||e.metaKey) return;
    if (!phone.hidden) {
      if (e.code==='KeyP'||e.code==='Escape'||e.code==='KeyI'&&camera) {
        e.preventDefault();
        if (!e.repeat) e.code==='KeyI'?close():hidePhone();
      } else if (e.code==='Enter'&&!e.target.closest?.('button')) {
        e.preventDefault();
        if (!e.repeat) shutter();
      } else if (photoMode==='free'&&MOVEMENT.has(e.code)&&!e.target.closest?.('input, textarea, select, [contenteditable]')) {
        e.preventDefault();
        input.add(e.code);
      }
      return;
    }
    if (!camera||e.target.closest?.('select, input, textarea, [contenteditable]')) return;
    if (e.code==='KeyI'&&!e.repeat) {e.preventDefault();close();return;}
    if (e.code==='Escape'&&!e.repeat) {
      if (!locked()) {e.preventDefault();close();}
      return;
    }
    if (tour.active&&(e.code==='BracketLeft'||e.code==='BracketRight')&&!e.repeat) {
      e.preventDefault();
      tour.jumpShot(e.code==='BracketLeft'?-1:1,camera);
      return;
    }
    const menuKey={KeyM:'tour',KeyR:'record',KeyT:'target',KeyG:'manual',KeyP:'photo',KeyH:'hide'}[e.code];
    const shotKey=/^Digit[1-4]$/.test(e.code)?modeKeys[Number(e.code.at(-1))-1]:null;
    if (!e.repeat&&(menuKey||shotKey)) {
      e.preventDefault();
      if (menuKey) tools[menuKey]();
      else if (shotKey&&!selected) selectBuilding();
      else startShot(shotKey);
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
    const freePhoto=!phone.hidden&&photoMode==='free';
    if (!camera||(!phone.hidden&&!freePhoto)||twin.orientationBlocked()) return;
    updateProjection();
    const axis=(a,b)=>Number(KEY[a].some(key=>input.has(key)))-Number(KEY[b].some(key=>input.has(key)));
    const x=axis('right','left')+walk.touchAxes.r,z=axis('forward','back')+walk.touchAxes.f;
    const y=axis('rise','sink')+Number(walk.keys.has('Space'))-Number(walk.keys.has('KeyC'));
    if (x||y||z) {
      stopShot();
      if (freePhoto) forward.set(0,0,-1).applyEuler(photoAngle);
      else camera.getWorldDirection(forward);
      right.crossVectors(forward,UP).normalize();
      desired.set(0,y,0).addScaledVector(forward,z).addScaledVector(right,x);
      const speed=KEY.fast.some(key=>input.has(key))?46:23;
      desired.normalize().multiplyScalar(speed*walk.scale*dt).add(camera.position);
      travel(desired);
      requestRender();
    } else if (tour.active) tour.tick(dt,camera);
    else if (shot) tickShot(dt);
    if (!shot&&!tour.active&&Math.abs(camera.fov-zoomGoal)>.02) {
      updateProjection(T.MathUtils.damp(camera.fov,zoomGoal,14,dt));
      requestRender();
    }
  }
  return {open,close,tick,togglePhone,tour,get active(){return Boolean(camera);},get photoActive(){return !phone.hidden;},get camera(){
    if (phone.hidden) return camera;
    composePhoto();
    return photoCamera;
  }};
}
