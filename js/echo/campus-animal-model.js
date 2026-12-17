import { makeContentModel } from './campus-content-model.js?v=20261217-jlu16';
import * as T from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { gunzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js';

export const ANIMAL_SIZE_MULTIPLIER=1.5;

const assets=new URL('../../assets/campus-animals/',import.meta.url);
const cache=new Map(), variants=['Black_D','Gray_D','Red_D','White'];
const manager=new T.LoadingManager();
manager.setURLModifier(url=>{
  if(url.endsWith('cu_cat2_a.psd')) return new URL('cu_cat2_a_low.webp',assets).href;
  if(url.endsWith('cu_cat2_puppy_a.tga')) return new URL('cu_cat2_puppy_a.webp',assets).href;
  return url;
});
const loader=new FBXLoader(manager);
const textures=new T.TextureLoader();
function fetchAsset(file) {
  return fetch(new URL(file,assets)).then(response=>{
    if(!response.ok) throw Error('动物素材加载失败 HTTP '+response.status);
    return response;
  });
}
function cached(key,task) {
  if(!cache.has(key)) cache.set(key,task().catch(error=>{cache.delete(key);throw error;}));
  return cache.get(key);
}
function motion(rig,part) {
  return cached(rig+'-'+part,async()=>{
    const response=await fetchAsset(rig+'-'+part+'.json.gz?v=2');
    const bytes=new Uint8Array(await response.arrayBuffer());
    return JSON.parse(strFromU8(gunzipSync(bytes)));
  });
}
const actions={
  natural:{idle:'A_idle',walk:'A_walk',run:'A_run',feed:'A_eat',treat:'A_eat',fish:'A_eat',
    pet:'B_play',greet:'A_smell',sit:'B_idle',lie:'C_idle',wash:'B_wash',sleep:'C_sleep',play:'B_play',call:'A_cry',fight:'A_punch_R',
    wag:'B_play',spin:'C_wiggle',bow:'A_smell',hop:'A_jump_start'},
  low:{idle:'Base',walk:'Walk_F',run:'Run_F',feed:'Eat_D',treat:'Eat_D',fish:'Eat_D',
    pet:'Pet',greet:'Look',sit:'Sit_Idle',wash:'Licking_sit',sleep:'Sleep_idle',play:'Stretching',call:'Yaw',fight:'Paw_R',jump:'InPlace'},
};
// Standing gestures use the idle pose for the torso and paws.
const headTracks=/^cu_cat_(?:neck2?|head|jaw|tongue\d*|nose|[LR]_(?:ear|eye_\w+|muzzle|mouth|blow))_joint\./;
const tailTracks=/^cu_cat_tail\d*_joint\./;
const companionGestures={
  restStand:{clip:'A_idle',moves:/^cu_cat_[LR]_(?:eye_\w+|ear)_joint\./},
  restSniff:{clip:'A_smell',moves:headTracks},
  restWag:{clip:'B_play',moves:tailTracks},
  restCall:{clip:'A_cry',moves:headTracks},
};
const motionLabels={
  A_idle:'站立', A_walk:'走路', A_run:'跑步', A_eat:'进食', A_smell:'嗅闻', A_cry:'叫声',
  A_dig:'刨地', A_jump_start:'起跳', A_jump_loop:'腾空', A_jump_end:'落地', A_jump_down:'往下跳',
  A_swim_idle:'漂浮', A_swim_swim:'游泳', A_swim_walk:'涉水', B_idle:'坐着', B_play:'坐着玩耍',
  B_wash:'洗脸', B_wash_b:'舔爪', C_sleep:'睡觉', C_idle:'趴着', C_play:'趴着玩', C_wiggle:'翻动',
  Base:'站立', Walk_F:'走路', Run_F:'跑步', Trot_F:'小跑', Look:'张望', Sleep_idle:'睡觉',
  Sit_Idle:'坐着', Sit_to:'坐下', Lie_idle:'趴着', Eat_D:'进食', Eat_U:'抬头吃食', Drink_D:'喝水',
  Pet:'被摸', Pet_sit:'坐着被摸', Licking_sit:'舔毛', Stretching:'伸懒腰', InPlace:'原地跳跃',
  Digging:'刨地', SharpensClaws:'磨爪', Shaking:'抖毛', Swim_F:'游泳',
};

export function makeCampusAnimal(kind,coat,{companion=false,requestRender=()=>{},custom}={}) {
  const dog=kind==='dog';
  const dogActions={spin:'A_walk',hop:'A_jump_start'};
  const rig=!dog&&coat>=15?'low':'natural';
  const file=dog?'husky.fbx':rig==='low'?'Cat_L.fbx':'real-cat.fbx';
  const texture=dog?'cu_cat2_puppy_a.webp':rig==='low'?'Cat_'+variants[coat-15]+'.png':
    'cu_cat2_'+String.fromCharCode(97+coat)+'_low.webp';
  const root=new T.Group();let mixer, source, actor, loading, playing, last, demo, extra, loadingExtra, retryAt=0;
  const compiled=new Map();
  let customActor, customFailed=false;
  async function prepare() {
    if(mixer||performance.now()<retryAt) return;
    if(loading) return loading;
    if (custom&&!customFailed) {
      loading=makeContentModel(custom).then(({root:model,animations})=>{
        root.add(model);
        mixer=new T.AnimationMixer(model);
        customActor={model,animations,playing:null};
        requestRender();
      }).catch(error=>{
        customFailed=true;
        loading=undefined;
        console.warn('自定义动物使用内置模型',error);
        return prepare();
      });
      return loading;
    }
    loading=Promise.all([
      cached(file,()=>loader.loadAsync(new URL(file,assets).href)),
      cached(texture,async()=>{
        const map=await textures.loadAsync(new URL(texture,assets).href);
        map.colorSpace=T.SRGBColorSpace;
        map.anisotropy=4;
        return new T.MeshStandardMaterial({map,roughness:.9});
      }),
      motion(rig,'core'),
    ]).then(([prototype,material,clips])=>{
      actor=clone(prototype);
      actor.traverse(node=>{
        if(!node.isMesh) return;
        node.material=material;
        node.frustumCulled=false;
        node.castShadow=false;
      });
      const bounds=new T.Box3().setFromObject(actor);
      const center=bounds.getCenter(new T.Vector3());
      const size=bounds.getSize(new T.Vector3());
      const length=(dog ? (companion ? .88 : .80) : .62)*ANIMAL_SIZE_MULTIPLIER;
      const scale=length/Math.max(size.x,size.y,size.z);
      const mount=new T.Group();
      mount.scale.setScalar(scale);
      mount.position.set(center.x*scale,-bounds.min.y*scale,center.z*scale);
      mount.rotation.y=Math.PI;
      mount.add(actor);
      root.add(mount);
      source=clips;
      mixer=new T.AnimationMixer(actor);
      requestRender();
    }).catch(error=>{
      loading=undefined;
      retryAt=performance.now()+10000;
      console.warn('[校园动物]',error.message);
    });
    return loading;
  }
  function compiledClip(key,clipData) {
    if(compiled.has(key)) return compiled.get(key);
    const clip=T.AnimationClip.parse(clipData);
    // The exported clips omit UUIDs. Without one, the mixer reuses the first action for every clip.
    clip.uuid=T.MathUtils.generateUUID();
    const gesture=companion?companionGestures[key]:null;
    if(gesture) {
      const animated=new Map(clip.tracks.filter(track=>gesture.moves.test(track.name)).map(track=>[track.name,track]));
      const stance=T.AnimationClip.parse(source.A_idle);
      clip.tracks=stance.tracks.map(track=>animated.get(track.name)||
        new track.constructor(track.name,[0],track.values.slice(0,track.getValueSize())));
    }
    clip.tracks=clip.tracks.filter(track=>T.PropertyBinding.findNode(actor,T.PropertyBinding.parseTrackName(track.name).nodeName));
    // 校园移动由可走地面驱动，去掉动画自带的水平根节点位移，保留上下起伏。
    for(const track of clip.tracks) if(/^(?:Cat|Root|cu_cat_spine_joint)\.position$/.test(track.name)) {
      const x=track.values[0],z=track.values[2];
      for(let i=0;i<track.values.length;i+=3) {
        track.values[i]=x;
        track.values[i+2]=z;
      }
    }
    compiled.set(key,clip);
    return clip;
  }
  // 待机循环需要知道每个动作原片的时长，才能保证「完整播完 N 遍」不被中途切走
  function actionDuration(action) {
    if(!source||!action) return 0;
    const settled=companion&&(action==='call'?'restCall':action==='idle'?'restStand':action)||action;
    const key=companionGestures[settled]?.clip||actions[rig][settled]||settled;
    const data=source[key]||extra?.[key];
    return data?.duration>0?data.duration*1000:0;
  }
  function animate(now,_phase,speed,action) {
    if(!mixer) {void prepare();return;}
    const gait=speed>1.8?'run':speed>.12?'walk':'idle';
    if(customActor) {
      const current=(demo&&now<demo.until?demo.clip:null)??customActor.animations.find(clip=>clip.name.toLowerCase().includes(gait))??customActor.animations[0];
      if(current&&customActor.playing!==current) {
        mixer.stopAllAction();
        mixer.clipAction(current).play();
        customActor.playing=current;
      }
      if(last!==undefined) mixer.update(Math.min(.1,Math.max(0,(now-last)/1000)));
      last=now;
      return;
    }
    const activeDemo=demo&&now<demo.until;
    const settledAction=companion&&speed<=.12&&(
      action==='call'?'restCall':action==='idle'?'restStand':action
    );
    const gesture=settledAction&&companionGestures[settledAction];
    const requested=activeDemo?demo.key:gesture?settledAction:(dog&&dogActions[action])||actions[rig][action];
    if(dog&&requested==='A_jump_start'&&!extra&&!loadingExtra) {
      loadingExtra=motion(rig,'extra').then(clips=>{extra=clips;requestRender();},()=>{}).finally(()=>{loadingExtra=null;});
    }
    const wanted=activeDemo||gesture||source[requested]||extra?.[requested]
      ?requested:companion&&gait==='idle'?'restStand':actions[rig][gait];
    const data=activeDemo?demo.data:source[companionGestures[wanted]?.clip||wanted]||extra?.[wanted];
    if(data&&wanted!==playing?.key) {
      const clip=compiledClip(wanted,data);
      const next=mixer.clipAction(clip).reset();
      next.enabled=true;
      next.setEffectiveWeight(1).setEffectiveTimeScale(1);
      const stopping=companion&&!activeDemo&&speed<=.12&&(playing?.key==='A_walk'||playing?.key==='A_run');
      const fade=stopping?.12:.16;
      if(playing) {
        if(stopping) playing.action.setEffectiveTimeScale(0);
        playing.action.fadeOut(fade);
      }
      next.fadeIn(fade).play();
      playing={key:wanted,action:next};
    }
    if(dog&&playing) {
      const walking=playing.key==='A_walk',running=playing.key==='A_run';
      const rate=speed>.12&&(walking||running)?T.MathUtils.clamp(speed/(walking?1.35:3.8),.65,1.85):1;
      playing.action.setEffectiveTimeScale(rate);
    }
    mixer.update(last===undefined?.05:T.MathUtils.clamp((now-last)/1000,0,.1));
    last=now;
  }
  async function listActions() {
    if(custom) await prepare();
    if(customActor) return customActor.animations.map(clip=>({key:clip.name,name:clip.name}));
    const list=await cached('clips.json',async()=>(await fetchAsset('clips.json')).json());
    const keys=dog?['A_idle','A_walk','A_run','A_eat','A_smell','A_cry','B_idle','B_play','B_wash','C_idle','C_sleep','A_jump_start']:list[rig];
    return keys.map(key=>({key,name:motionLabels[key]||key}));
  }
  async function showAction(key,now) {
    await prepare();
    if(!mixer) return 0;
    if(customActor) {
      const clip=customActor.animations.find(item=>item.name===key);
      if(!clip) return 0;
      const duration=Math.max(1200,clip.duration*1000);
      demo={clip,until:now()+duration};
      requestRender();
      return duration;
    }
    const data=source[key]||(await motion(rig,'extra'))[key];
    if(!data) return 0;
    const duration=Math.max(2200,data.duration*1000+(data.duration<1.5?1800:350));
    demo={key,data,until:now()+duration};
    requestRender();
    return duration;
  }
  return {root,prepare,animate,actionDuration,listActions,showAction,get ready(){return Boolean(mixer);},get clip(){return playing?.key;}};
}
