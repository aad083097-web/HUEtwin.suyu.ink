// Movement and camera gestures track different pointers so both thumbs can work together.
export function bindTouchControls(walk,filming,cycleView) {
  const stick=document.getElementById('echo-touch-stick');
  const knob=stick.querySelector('i');
  const boost=document.getElementById('echo-touch-boost');
  const jump=document.getElementById('echo-touch-jump');
  const view=document.getElementById('echo-touch-view');
  const axes=walk.touchAxes;
  let pointer=null, previousMode;

  function steer(e) {
    const box=stick.getBoundingClientRect(), radius=box.width*.34;
    const dx=e.clientX-box.left-box.width*.5, dy=e.clientY-box.top-box.height*.5;
    const length=Math.hypot(dx,dy);
    const scale=Math.max(radius,length);
    const magnitude=length>radius*.14?1:0;
    axes.r=dx/scale*magnitude;
    axes.f=-dy/scale*magnitude;
    knob.style.transform=`translate(${axes.r*radius}px,${-axes.f*radius}px)`;
  }
  function center() {
    const active=pointer;
    pointer=null;
    if (active!==null&&stick.hasPointerCapture(active)) stick.releasePointerCapture(active);
    axes.r=axes.f=0;
    knob.style.transform='';
  }
  stick.addEventListener('pointerdown',e=>{
    if (pointer!==null||e.button!==0) return;
    e.preventDefault();
    pointer=e.pointerId;
    stick.setPointerCapture(pointer);
    steer(e);
  });
  stick.addEventListener('pointermove',e=>{if(e.pointerId===pointer) steer(e);});
  stick.addEventListener('lostpointercapture',e=>{if(e.pointerId===pointer) center();});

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
      const nextBoost=flying?'下降':walk.riding?'加速':'跑步';
      const nextJump=flying?'上升':walk.riding?'刹车':'跳跃';
      if (boost.textContent!==nextBoost) boost.textContent=nextBoost;
      if (jump.textContent!==nextJump) jump.textContent=nextJump;
      const blocked=walk.passenger||filming.photoActive;
      if (boost.disabled!==blocked) boost.disabled=jump.disabled=blocked;
      if (view.hidden!==flying) view.hidden=flying;
    },
  };
}
