const GUEST_KEYS={story:'campus-echo-story-v1',play:'campus-echo-play',position:'campus-echo-position-v1'};
const GUEST_OWNER='campus-echo-guest-owner';
const accountKey=uid=>'campus-echo-save:'+uid;
const empty=()=>({story:null,play:null,position:null});
function read(key,fallback=null) {
  try {return JSON.parse(localStorage.getItem(key))??fallback;} catch {return fallback;}
}
function write(key,value) {
  try {localStorage.setItem(key,JSON.stringify(value));return true;} catch {return false;}
}
function guestSave() {
  const play=read(GUEST_KEYS.play);
  if(!play) return {story:read(GUEST_KEYS.story),position:read(GUEST_KEYS.position),play:null,photos:[]};
  const {photos=[],...progress}=play;
  return {story:read(GUEST_KEYS.story),position:read(GUEST_KEYS.position),play:progress,photos};
}

export function createAccountProgress(request,onConflict,onReplaced) {
  let {photos,...save}=guestSave();
  let uid='',revision=null,updatedAt=0,dirty=false,pending,timer,frozen=false,urgent=false,offline=false;
  let message='正在使用本机游客存档';
  const owner=()=>read(GUEST_OWNER,'');
  const canImport=id=>!owner()||owner()===id;
  function mirror() {
    if(offline) return true;
    if(uid) return write(accountKey(uid),{save,photos,updatedAt});
    const story=write(GUEST_KEYS.story,save.story);
    const play=write(GUEST_KEYS.play,{...save.play,photos});
    const position=write(GUEST_KEYS.position,save.position);
    return story&&play&&position;
  }
  function accept(current) {
    revision=current.revision;
    updatedAt=current.updatedAt;
    save=current.save;
  }
  function schedule(delay=650) {
    if(offline||!uid||!dirty) return;
    clearTimeout(timer);
    timer=setTimeout(()=>void flush(),delay);
  }
  async function send(keepalive) {
    if(revision===null) {
      const {current,replaced}=await request();
      if(offline) return;
      if(replaced) {onReplaced();return;}
      if(current) {dirty=false;frozen=true;accept(current);mirror();onConflict();return;}
      revision=0;
    }
    if(!dirty) return;
    dirty=false;
    const result=await request({revision,save},keepalive);
    if(offline) return;
    if(result.replaced) {onReplaced();return;}
    if(result.conflict) {
      if(result.current) {dirty=false;frozen=true;accept(result.current);mirror();onConflict();}
      else {revision=0;dirty=true;}
      return;
    }
    revision=result.current.revision;
    updatedAt=result.current.updatedAt;
    message='云存档已同步';
    mirror();
  }
  function flush(keepalive=false) {
    clearTimeout(timer);
    if(offline||!uid||!dirty||frozen) return pending;
    if(pending) {urgent ||= keepalive;return pending;}
    pending=send(keepalive).catch(()=>{
      if(offline) return;
      dirty=true;
      message='云存档暂未同步，已保存到本机';
    }).finally(()=>{
      pending=undefined;
      if(urgent) {urgent=false;void flush(true);}
      else schedule(message==='云存档暂未同步，已保存到本机'?7000:650);
    });
    return pending;
  }

  async function open(user,{inGame=false}={}) {
    if(offline||!user||user.uid===uid) return false;
    const id=user.uid;
    const cached=read(accountKey(id));
    let current;
    try {
      const result=await request();
      if(offline) return false;
      if(result.replaced) {onReplaced();return false;}
      current=result.current;
    }
    catch {
      if(offline) return false;
      if(inGame) throw Error('无法读取账号存档，稍后再试');
      uid=id;
      save=cached?.save||empty();
      photos=cached?.photos||[];
      message='云存档暂不可用，正在使用本机账号缓存';
      return false;
    }
    const carry=canImport(id);
    uid=id;
    if(carry&&!owner()) write(GUEST_OWNER,id);
    photos=cached?.photos||(carry?photos:[]);
    if(current) {
      accept(current);
      mirror();
      message='已恢复账号云存档';
      frozen=inGame;
      return inGame;
    }
    revision=0;
    save=cached?.save||(carry?save:empty());
    dirty=Object.values(save).some(Boolean);
    message='账号存档待同步';
    mirror();
    if(dirty) await flush();
    frozen=inGame&&(!carry||Boolean(cached?.save));
    return frozen;
  }

  return {
    open,flush,
    goOffline(cachedUid='') {
      if(offline) return;
      if(cachedUid&&!uid) {
        const cached=read(accountKey(cachedUid));
        save=cached?.save||empty();
        photos=cached?.photos||[];
      }
      offline=true;
      frozen=false;
      dirty=urgent=false;
      clearTimeout(timer);
      message='离线模式 · 进度不会保存';
    },
    resumeWrites(){frozen=false;},
    guestWallet() {
      if (!uid&&!offline) return read(GUEST_KEYS.play)?.life?.vitals;
    },
    get offline(){return offline;},
    get uid(){return uid;},
    get updatedAt(){return updatedAt;},
    get message(){return message;},
    get photos(){return photos;},
    get:key=>save[key],
    set(key,value) {
      if(frozen) return false;
      const encoded=JSON.stringify(value);
      if(JSON.stringify(save[key])===encoded) return true;
      save={...save,[key]:JSON.parse(encoded)};
      if(uid&&!offline) {dirty=true;schedule();}
      return mirror();
    },
    setPhotos(value) {
      if(frozen) return;
      const encoded=JSON.stringify(value);
      if(JSON.stringify(photos)===encoded) return;
      photos=JSON.parse(encoded);
      mirror();
    },
  };
}
