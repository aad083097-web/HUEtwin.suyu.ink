// Movement and camera gestures track different pointers so both thumbs can work together.
export function bindTouchControls(walk,filming,cycleView,inspectTap) {
  const stick=document.getElementById('echo-touch-stick');
  const knob=stick.querySelector('i');
  const boost=document.getElementById('echo-touch-boost');
  const jump=document.getElementById('echo-touch-jump');
  const jumpIcon=jump.querySelector('svg');
  const jumpLabel=jump.querySelector('span');
  const view=document.getElementById('echo-touch-view');
  const axes=walk.touchAxes;
  let gesture, previousMode;
  const inputBlocked=()=>walk.inputPaused||Boolean(document.querySelector('dialog[open]:not([data-view=animal]), .social-sheet:not([hidden]), .wx-gate, .appearance-gate'));

  function steer(event) {
    const dx=event.clientX-gesture.x, dy=event.clientY-gesture.y;
    const radius=gesture.size*.34;
    const length=Math.hypot(dx,dy);
    if(length>8) gesture.moved=true;
    const scale=Math.max(radius,length);
    const magnitude=length>radius*.14?1:0;
    axes.r=dx/scale*magnitude;
    axes.f=-dy/scale*magnitude;
    axes.sprint=!filming.active&&!walk.passenger&&length>=gesture.size*.5;
    knob.style.transform=`translate(${axes.r*radius}px,${-axes.f*radius}px)`;
    stick.classList.toggle('is-sprinting',axes.sprint);
  }
  function center() {
    const active=gesture;
    gesture=null;
    if (active&&stick.hasPointerCapture(active.id)) {
      try {stick.releasePointerCapture(active.id);} catch { /* The browser already ended this pointer. */ }
    }
    axes.r=axes.f=0;
    axes.sprint=false;
    knob.style.transform='';
    stick.style.removeProperty('--stick-x');
    stick.style.removeProperty('--stick-y');
    stick.classList.remove('is-floating','is-sprinting');
  }
  function start(event) {
    if (event.button!==0||inputBlocked()) return;
    if (event.currentTarget===walk.canvas) {
      if (event.pointerType!=='touch'||filming.active||filming.photoActive||
          event.clientX>=innerWidth/2||event.clientY<innerHeight*.55) return;
      if (gesture) return;
      event.stopImmediatePropagation();
    }
    event.preventDefault();
    if (gesture) return;
    const size=stick.getBoundingClientRect().width;
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,size,scene:event.currentTarget===walk.canvas};
    stick.style.setProperty('--stick-x',`${event.clientX}px`);
    stick.style.setProperty('--stick-y',`${event.clientY}px`);
    stick.classList.add('is-floating');
    try {stick.setPointerCapture(event.pointerId);} catch {center();}
  }
  walk.canvas.addEventListener('pointerdown',start,true);
  stick.addEventListener('pointerdown',start);
  stick.addEventListener('pointermove',event=>{if(event.pointerId===gesture?.id) steer(event);});
  function finish(event) {
    if(event.pointerId!==gesture?.id) return;
    const {scene,moved,x,y}=gesture;
    center();
    if(event.type==='pointerup'&&scene&&!moved&&Math.hypot(event.clientX-x,event.clientY-y)<=8) inspectTap(event);
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) window.addEventListener(type,finish,true);

  for (const [button,code] of [[boost,'ShiftLeft'],[jump,'Space']]) {
    button.addEventListener('pointerdown',e=>{
      if(e.button!==0||inputBlocked()) return;
      e.preventDefault();
      try {button.setPointerCapture(e.pointerId);} catch {return;}
      if (!filming.active&&button===jump&&!walk.riding&&!walk.passenger) walk.jump();
      walk.keys.add(filming.active&&button===boost?'KeyC':code);
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']) {
      button.addEventListener(type,()=>{
        walk.keys.delete(code);
        if(button===boost) walk.keys.delete('KeyC');
      });
    }
  }
  view.addEventListener('click',cycleView);
  function reset() {
    center();
    walk.keys.delete('ShiftLeft');
    walk.keys.delete('KeyC');
    walk.keys.delete('Space');
  }
  window.addEventListener('blur',reset);
  window.addEventListener('pagehide',reset);
  window.addEventListener('message',event=>{
    if(event.source===window.parent&&event.origin===location.origin&&event.data==='campus-preview-viewport-change') reset();
  });
  window.addEventListener('pointerdown',event=>{
    if(event.pointerType==='touch'&&event.isPrimary&&gesture) reset();
  },true);
  for(const type of ['touchend','touchcancel']) {
    window.addEventListener(type,event=>{
      if(!event.touches.length&&gesture) reset();
    },{capture:true,passive:true});
  }
  matchMedia('(orientation: portrait)').addEventListener('change',reset);
  document.addEventListener('visibilitychange',()=>{if(document.hidden) reset();});
  return {
    reset,
    update() {
      const flying=filming.active;
      const mode=filming.photoActive?'photo':flying?'free':'play';
      if (mode!==previousMode||(gesture&&inputBlocked())) reset();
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
      jump.hidden=!flying&&Boolean(walk.waterMotion);
      if (view.hidden!==flying) view.hidden=flying;
    },
  };
}
