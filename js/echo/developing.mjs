import { DEVELOPING_CAST, DEVELOPING_ENDINGS, DEVELOPING_NEXT, DEVELOPING_ROUTES, DEVELOPING_SCENES } from './developing-data.mjs';

const matches = (values, conditions = {}) => Object.entries(conditions).every(([key,value]) => values[key] === value);
const pickVariant = (variants, flags) => Object.entries(variants ?? {})
  .map(([key,values]) => values[flags[key]]).find(Boolean);
const arrivalStep = {type:'arrival'};
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);

export function createDeveloping({load,save,available,canStart,canInteract=()=>true,show,sceneChanged,environment,readSky,say,
  openCamera,automaticPhoto,listen,showEnding,retry,travelNeeded=()=>{}}) {
  let run, wait, photoPending;
  const scene = () => DEVELOPING_SCENES[run.scene];
  const current = () => scene()?.steps[run.step];
  const active = () => available() && Boolean(scene()) && !run.paused && !run.ending;

  function reload() {
    const saved = load();
    const known = DEVELOPING_SCENES[saved?.scene]?.steps[saved.step];
    run = {
      scene:known?saved.scene:null, step:known?saved.step:0, route:DEVELOPING_ROUTES[saved?.route]?saved.route:null,
      ending:known&&DEVELOPING_ENDINGS[saved.ending]?saved.ending:null, paused:known&&Boolean(saved.paused),
      flags:known?{...saved.flags}:{}, sky:known?{startedAt:Date.now(),...saved.sky}:null,
      nextScene:known&&Object.hasOwn(DEVELOPING_SCENES,saved.nextScene)?saved.nextScene:null,
      endings:Array.isArray(saved?.endings)?saved.endings.filter(id=>DEVELOPING_ENDINGS[id]):[],
      photos:Array.isArray(saved?.photos)?saved.photos.filter(entry=>entry?.id&&entry.label).slice(-6):[],
    };
    wait = photoPending = null;
  }
  reload();
  const persist=()=>save(run);
  const sky=()=>active()?{...scene().sky,...run.sky}:null;

  function enter(id,{initial=false}={}) {
    Object.assign(run,{scene:id,step:0,sky:{startedAt:Date.now()},nextScene:null});
    wait = photoPending = null;
    persist();
    environment(sky(),{transition:!initial});
    sceneChanged(goal(),scene(),{initial});
  }
  function headTo(id) {
    run.nextScene=id;
    wait=photoPending=null;
    persist();
    const next=goal();
    travelNeeded(next);
    say(next.objective);
  }
  function start() {
    if(!available()||!canStart()) return false;
    Object.assign(run,{route:null,ending:null,paused:false,flags:{}});
    enter('opening',{initial:true});
    return true;
  }
  function restore({travel=true}={}) {
    environment(sky());
    if(active()&&travel&&!run.nextScene) sceneChanged(goal(),scene());
  }
  function resume() {
    if(!available()||!canStart()) return false;
    if(!scene()) return start();
    if(run.ending) return false;
    run.paused=false;
    persist();
    restore();
    return true;
  }
  function pause() {
    if(!active()) return;
    run.paused=true;
    wait = photoPending = null;
    persist();
    restore({travel:false});
  }
  function finish(id) {
    run.ending=id;
    if(!run.endings.includes(id)) run.endings.push(id);
    persist();
    environment(null);
    showEnding(DEVELOPING_ENDINGS[id]);
  }
  function advance(step) {
    if(!active()||run.nextScene||current()!==step) return;
    if(step.ending) return finish(step.ending);
    if(step.next) return headTo(step.next);
    const steps=scene().steps;
    let next=run.step+1;
    while(next<steps.length&&!matches(run.flags,steps[next].requires)) next++;
    if(next===steps.length) {
      if(DEVELOPING_NEXT[run.scene]) headTo(DEVELOPING_NEXT[run.scene]);
      return;
    }
    run.step=next;
    persist();
  }
  function goal() {
    if(!active()) return null;
    if(run.nextScene) {
      const next=DEVELOPING_SCENES[run.nextScene];
      return {...next.at,r:3.4,step:arrivalStep,arrival:true,label:'开始下一章',
        objective:'前往'+next.at.name+'，继续「'+next.title+'」'};
    }
    const step=current();
    const point=pickVariant(step.atBy,run.flags)||step.at||scene().at;
    return {...point,r:7,step,set:scene().set,display:run.flags.display,escortFrom:step.escortFrom,label:step.label,objective:step.text||step.label};
  }
  function actionAt(pose,actorPoint) {
    const target=goal();
    if(wait||photoPending||!canInteract()||!target||pose.flying) return null;
    if(target.escortFrom&&actorPoint&&distance(actorPoint,target)>1.5) return null;
    if(distance(pose,target.escortFrom?target:actorPoint??target)>target.r) return null;
    if(target.arrival) {
      const next=run.nextScene;
      return {label:target.label,run:()=>{
        if(active()&&canInteract()&&run.nextScene===next) enter(next);
      }};
    }
    return {label:target.label,run:()=>interact(target.step)};
  }
  function choose(step,option) {
    if(!active()||run.nextScene||current()!==step||!matches(run.flags,option.requires)) return;
    if(option.retry) {
      retry();
      return;
    }
    Object.assign(run.flags,option.set);
    if(option.route) run.route=option.route;
    if(option.ending) finish(option.ending);
    else if(option.next) headTo(option.next);
    else advance(step);
  }
  async function fallbackPhoto(step) {
    if(!active()||run.nextScene||current()!==step||photoPending) return;
    const token = photoPending = {};
    try {
      const photo=await automaticPhoto(step);
      if(photoPending===token&&active()&&current()===step) completePhoto(step,photo);
    } catch {
      if(photoPending===token&&active()&&current()===step) {
        say('这一张只留下了拍摄记录。');
        completePhoto(step,null);
      }
    } finally {
      if(photoPending===token) photoPending=null;
    }
  }
  function completePhoto(step, photo) {
    if(!active()||run.nextScene||current()!==step) return false;
    if(photo) run.photos=[...run.photos,{id:photo,label:step.label,date:scene().sky.date}].slice(-6);
    advance(step);
    return true;
  }
  function photoStep(pose) {
    const target=goal();
    return canInteract()&&target?.step.type==='photo'&&distance(pose,target)<18?target.step:null;
  }
  function interact(step) {
    if(!active()||!canInteract()||run.nextScene||current()!==step) return;
    const menus=show();
    switch(step.type) {
      case 'talk': {
        const first=pickVariant(step.openingBy,run.flags);
        menus.storyScene(DEVELOPING_CAST[step.who].name,first?[first,...step.lines]:step.lines,()=>advance(step));
        break;
      }
      case 'choice': {
        const options=step.options.filter(option=>matches(run.flags,option.requires))
          .map(option=>option.prefer&&matches(run.flags,option.prefer)?{...option,note:option.note+' 沿用你上次的排法。'}:option);
        menus.storyChoice(step.text,options,option=>choose(step,option));
        break;
      }
      case 'puzzle':
        menus.storyPuzzle(step,()=>advance(step));
        break;
      case 'wait':
        if(!wait) {
          const skyNow=readSky?.()??sky();
          wait={step,elapsed:0,from:skyNow.hours,to:Math.max(step.hours,skyNow.hours),weather:skyNow.weather};
          if(step.listen) listen();
          say(step.text);
        }
        break;
      case 'photo':
        menus.storyChoice(step.text,[
          {label:'打开取景器',note:'转动镜头后按快门。'},
          {label:step.fallback,note:'沿目前的机位继续。'},
        ],option=>{
          if(!active()||run.nextScene||current()!==step) return;
          if(option.label==='打开取景器') openCamera(step);
          else void fallbackPhoto(step);
        });
        break;
      default:
        advance(step);
    }
  }
  function tick(dt) {
    if(!wait||!active()||!canInteract()) return;
    wait.elapsed+=dt;
    const {step,elapsed,from,to,weather}=wait;
    const fraction=Math.min(1,elapsed/step.seconds);
    environment({...sky(),hours:from+(to-from)*fraction,weather,fixed:true});
    if(fraction<1) return;
    run.sky={...run.sky,hours:to,weather:step.weather??weather,startedAt:Date.now()};
    wait=null;
    environment(sky());
    advance(step);
  }
  function page() {
    return {active:active(),started:Boolean(scene()),route:DEVELOPING_ROUTES[run.route],title:scene()?.title,
      date:scene()?.sky.date,goal:goal(),step:run.step,count:scene()?.steps.length,
      loadingPhoto:Boolean(photoPending),ending:DEVELOPING_ENDINGS[run.ending],
      endings:run.endings.map(id=>DEVELOPING_ENDINGS[id]),photos:run.photos};
  }
  return {active,actionAt,completePhoto,goal,page,pause,photoStep,reload,restore,resume,start,tick};
}
