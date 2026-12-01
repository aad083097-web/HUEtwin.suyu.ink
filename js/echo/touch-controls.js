// Movement and camera gestures track different pointers so both thumbs can work together.
export function bindTouchControls(walk,filming,cycleView) {
  const stick=document.getElementById('echo-touch-stick');
  const knob=stick.querySelector('i');
  const boost=document.getElementById('echo-touch-boost');
  const jump=document.getElementById('echo-touch-jump');
  const jumpIcon=jump.querySelector('svg');
  const jumpLabel=jump.querySelector('span');
  const view=document.getElementById('echo-touch-view');
  const axes=walk.touchAxes;
  let gesture, previousMode;

  function steer(event) {
    const dx=event.clientX-gesture.x, dy=event.clientY-gesture.y;
    const radius=gesture.size*.34;
    const length=Math.hypot(dx,dy);
    const scale=Math.max(radius,length);
    const magnitude=length>radius*.14?1:0;
    axes.r=dx/scale*magnitude;
    axes.f=-dy/scale*magnitude;
    axes.sprint=!filming.active&&!walk.riding&&!walk.passenger&&length>=gesture.size*.5;
    knob.style.transform=`translate(${axes.r*radius}px,${-axes.f*radius}px)`;
    stick.classList.toggle('is-sprinting',axes.sprint);
  }
  function center() {
    const active=gesture;
    gesture=null;
    if (active&&stick.hasPointerCapture(active.id)) stick.releasePointerCapture(active.id);
    axes.r=axes.f=0;
    axes.sprint=false;
    knob.style.transform='';
    stick.style.removeProperty('--stick-x');
    stick.style.removeProperty('--stick-y');
    stick.classList.remove('is-floating','is-sprinting');
  }
  function start(event) {
    if (event.button!==0||walk.inputPaused||document.querySelector('dialog[open]')) return;
    if (event.currentTarget===walk.canvas) {
      if (event.pointerType!=='touch'||filming.active||filming.photoActive||event.clientX>=innerWidth/2) return;
      // Reserve left-side scene gestures before the camera can capture them.
      event.stopImmediatePropagation();
    }
    event.preventDefault();
    if (gesture) return;
    const size=stick.getBoundingClientRect().width;
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,size};
    stick.style.setProperty('--stick-x',`${event.clientX}px`);
    stick.style.setProperty('--stick-y',`${event.clientY}px`);
    stick.classList.add('is-floating');
    stick.setPointerCapture(event.pointerId);
  }
  walk.canvas.addEventListener('pointerdown',start,true);
  stick.addEventListener('pointerdown',start);
  stick.addEventListener('pointermove',event=>{if(event.pointerId===gesture?.id) steer(event);});
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    stick.addEventListener(type,event=>{if(event.pointerId===gesture?.id) center();});
  }
  // 多指同时操作时指针事件可能整条丢掉（例如第二根手指按下后摇杆的这路 pointerup 没派发），
  // 那就再也等不到抬手指，摇杆会一直推着人走。窗口这一层兜底松开。
  for (const type of ['pointerup','pointercancel']) {
    window.addEventListener(type,event=>{if(gesture&&event.pointerId===gesture.id) center();},true);
  }

  for (const [button,code] of [[boost,'ShiftLeft'],[jump,'Space']]) {
    button.addEventListener('pointerdown',e=>{
      if(e.button!==0) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      if (!filming.active&&button===jump&&!walk.riding&&!walk.passenger) walk.jump();
      walk.keys.add(code);
    });
    button.addEventListener('lostpointercapture',()=>walk.keys.delete(code));
  }
  view.addEventListener('click',cycleView);
  function reset() {
    center();
    walk.keys.delete('ShiftLeft');
    walk.keys.delete('Space');
  }
  window.addEventListener('blur',reset);
  matchMedia('(orientation: portrait)').addEventListener('change',reset);
  document.addEventListener('visibilitychange',()=>{if(document.hidden) reset();});
  return {
    reset,
    update() {
      const flying=filming.active;
      const mode=filming.photoActive?'photo':flying?'free':'play';
      if (mode!==previousMode) reset();
      previousMode=mode;
      const flightOrRide=Boolean(flying||walk.riding);
      const nextBoost=flying?'下降':'加速';
      const nextJump=flying?'上升':walk.riding?'刹车':'跳跃';
      if (boost.textContent!==nextBoost) boost.textContent=nextBoost;
      if (jump.getAttribute('aria-label')!==nextJump) {
        jump.setAttribute('aria-label',nextJump);
        jumpLabel.textContent=nextJump;
      }
      if (boost.hidden===flightOrRide) {
        boost.hidden=!flightOrRide;
        jumpIcon.toggleAttribute('hidden',flightOrRide);
      }
      const blocked=Boolean(walk.passenger||filming.photoActive);
      if (boost.disabled!==blocked) jump.disabled=boost.disabled=blocked;
      if (view.hidden!==flying) view.hidden=flying;
    },
  };
}
