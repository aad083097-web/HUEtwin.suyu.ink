import * as auth from './wxlogin.js';
import { createPreview, loadProfile } from './appearance.js';
import { CAT_FOLLOW_POINTS, CAT_ADOPT_POINTS, CAT_COATS } from './campus-cats.mjs';
import { VOLUME, TITLES, ALL_TITLES, PHOTO_CHALLENGES, COAT_COLORS, TITLE_COLORS, seasonText } from './codex.mjs';
import { SEASONS, WEATHERS } from '../data/presets.js';
import { PLACES, PLACE, KINDS } from './world.mjs';
import { activities, fishingRound } from './life.js';
import { fishTiers, fishTypes, fishingTotals } from './fish-catalog.mjs';
import { SPEAKERS, ARCHIVE_ECHOES } from './story-data.js';
import { BIKE_POWER, CHALLENGES, FORKS } from './challenge.mjs';
import { icon, pages as menuPages } from './interface.js';
import { HUBS, STOPS } from './service-routes.mjs';

const el=(tag,value,cls)=>{
  const node=document.createElement(tag);
  if(value!==undefined) node.textContent=value;
  if(cls) node.className=cls;
  return node;
};
const button=(label,callback,cls)=>{
  const node=el('button',label,cls);
  node.type='button';
  node.addEventListener('click',callback);
  return node;
};
const field=(name,node)=>{
  const label=el('label',name,'echo-field');
  label.append(node);
  return label;
};
const entry=(tag,limit,value='')=>{
  const node=el(tag);
  node.maxLength=limit;
  node.value=value;
  return node;
};
const PROJECT_GITHUB='https://github.com/aad083097-web/HUEtwin.suyu.ink';
const date=(value)=>new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',timeZone:'Asia/Shanghai'}).format(value);

export function createMenus(game) {
  const {state,dialog,world,api,sync,resync,say,go,startMission,startRoute,stopMission,persist,twin,life,story}=game;
  const contents=document.getElementById('echo-content');
  const close=document.getElementById('echo-close');
  const tabs=dialog.querySelector('.echo-tabs');
  const note=el('p','','echo-form-status');note.setAttribute('role','status');
  let pane;
  let view=0;
  let closeKey=null, dialogueKey=null, exitFishing=null;
  let atlasSelection=null, photoUrl, profilePreview, animalTarget;
  function clearProfilePreview() {
    profilePreview?.dispose();
    profilePreview=undefined;
  }
  function clearPhotoUrl() {
    if (!photoUrl) return;
    URL.revokeObjectURL(photoUrl);
    photoUrl=undefined;
  }
  dialog.addEventListener('close',()=>{
    if(!dialog.open) {clearPhotoUrl();clearProfilePreview();}
  });
  const npcHistory=new Map();
  const convey=(text,isError=false)=>{
    if(!dialog.open) {say(text);return;}
    note.textContent=text;note.classList.toggle('error',isError);
  };
  const action=(title,fn,cls)=>{
    const node=button(title,async()=>{
      node.disabled=true;
      node.setAttribute('aria-busy','true');
      try {await fn(node);}
      catch(error) {convey(error.message||'操作未完成，请再试一次',true);}
      finally {node.disabled=false;node.removeAttribute('aria-busy');}
    },cls);
    return node;
  };
  const row=(...nodes)=>{
    const node=el('div',undefined,'echo-row');node.append(...nodes.filter(Boolean));return node;
  };
  const subhead=(s)=>el('h3',s);
  const caption=(s)=>el('p',s,'echo-caption');
  let npcTarget;
  function show(title,kind='') {
    if(kind!=='animal') animalTarget=undefined;
    npcTarget=undefined;
    exitFishing?.();
    clearPhotoUrl();
    clearProfilePreview();
    view++;
    note.textContent='';
    dialogueKey=null;
    const keepMouse=['scene','choice','broadcast','npc','fork','board','dispatch','puzzle','animal','pet','ending'].includes(kind);
    dialog.toggleAttribute('data-keep-mouse',keepMouse);
    pane=el('div',undefined,'echo-pane');
    contents.replaceChildren(pane,note);
    const page=menuPages.find(([id])=>id===kind);
    document.getElementById('echo-dialog-title').textContent=page?'菜单 · '+page[1]:title;
    dialog.dataset.view=kind;
    dialog.classList.toggle('echo-dialog-pages',Boolean(page));
    const tabKey=page?.[3];
    closeKey=tabKey?(/^[0-9]$/.test(tabKey)?'Digit':'Key')+tabKey
      : ({place:'KeyM'})[kind]||null;
    tabs.hidden=!dialog.classList.contains('echo-dialog-pages');
    for(const tab of tabs.querySelectorAll('button')) {
      if(tab.dataset.panel===kind) tab.setAttribute('aria-current','page');
      else tab.removeAttribute('aria-current');
    }
    if(!keepMouse) twin.walk.releaseLock();
    game.suspendInteraction();
    twin.walk.actorFishing=false;
    twin.walk.actorReading=['board','place','journal'].includes(kind);
    game.focusSpeaker(kind==='scene'&&!twin.touchMode?true:null);
    twin.requestRender();
    world.preview(null);
    world.fishingCast(false);
    if(dialog.open&&dialog.matches(':modal')===keepMouse) dialog.close();
    if(!dialog.open) {
      if(keepMouse) dialog.show();
      else dialog.showModal();
    }
    contents.scrollTop=0;
    tabs.querySelector('[aria-current]')?.scrollIntoView({block:'nearest',inline:'nearest'});
    if(!twin.touchMode) close.focus({preventScroll:true});
    return pane;
  }
  function columns(p, leftLabel, rightLabel) {
    if (!twin.touchMode) return [p,p];
    p.classList.add('echo-page-columns');
    const column=label=>{
      const section=el('section',undefined,'echo-page-column');
      section.setAttribute('aria-label',label);
      p.append(section);
      return section;
    };
    return [column(leftLabel),column(rightLabel)];
  }
  function dialogueButtons(p,buttons,{numbered=false,numbersOnly=false,numberButtons=buttons}={}) {
    const keys=['1','2','3','4'];
    const numberedKeys=new Map();
    if(numbered&&!twin.touchMode) numberButtons.slice(0,keys.length).forEach((node,index)=>{
      const key=keys[index];
      if(!node.hasAttribute('aria-keyshortcuts')) {
        const badge=el('kbd',key);
        badge.setAttribute('aria-hidden','true');
        node.prepend(badge);
      }
      node.setAttribute('aria-keyshortcuts',key);
      numberedKeys.set('Digit'+key,node);
      numberedKeys.set('Numpad'+key,node);
    });
    const hint=caption(numberedKeys.size?'F 确认 · J 切换选项 · 数字键直接选择':buttons.length>1?'F 确认 · J 切换选项':'F 继续');
    hint.classList.add('echo-dialog-key-hint');
    p.querySelector('.echo-dialog-key-hint')?.remove();
    if (!twin.touchMode&&!numbersOnly) p.append(hint);
    const available=()=>buttons.filter(node=>node.isConnected&&!node.disabled);
    let current;
    const mark=node=>{
      p.querySelector('.echo-dialog-choice-current')?.classList.remove('echo-dialog-choice-current');
      current=node;
      current?.classList.add('echo-dialog-choice-current');
    };
    if(!numbersOnly) mark(available()[0]);
    dialogueKey=code=>{
      const direct=numberedKeys.get(code);
      if(direct) {
        if(direct.isConnected&&!direct.disabled) direct.click();
        return true;
      }
      if (numbersOnly||code!=='KeyF'&&code!=='KeyJ') return false;
      const options=available();
      const index=options.indexOf(current);
      if (code==='KeyF') (options[index]||options[0])?.click();
      else if (options.length) {
        mark(options[(index+1)%options.length]);
        current.focus();
      }
      return true;
    };
  }
  const ready=async()=>{if(!state.visitor) await sync();};
  close.addEventListener('click',event=>{
    event.preventDefault();
    event.stopPropagation();
    dialog.close();
  });
  function placeMenu(selected=state.closest.id) {
    const node=el('select');
    for(const p of PLACES) node.add(new Option(p.name,p.id,p.id===selected,p.id===selected));
    return node;
  }
  const pause=()=>Boolean(state.quest||state.route);
  function share(item) {
    const url=new URL('./',location.href);url.searchParams.set('echo','1');
    url.searchParams.set(item.type==='route'?'trail':'board',item.id);
    const place=item.type==='route'?item.stops[0]:item.place;
    if(place) url.searchParams.set('place',place);
    return url.href;
  }
  function shareField(item) {
    return copyLink(share(item),'试玩分享链接');
  }
  function copyLink(url,label) {
    const input=entry('input',500,url);
    input.readOnly=true;input.setAttribute('aria-label',label);
    input.addEventListener('focus',()=>input.select());
    return row(input,action('复制链接',async()=>{
      try {await navigator.clipboard.writeText(input.value);convey('链接已复制');}
      catch {input.focus();input.select();convey('已选中链接，按复制即可分享');}
    }));
  }
  function environmentSettings() {
    const controls=twin.environmentControls;
    const layout=el('div',undefined,'echo-environment');
    const timePanel=el('section');
    const weatherPanel=el('section',undefined,'echo-environment-options');
    const dial=el('div',undefined,'echo-time-dial');
    const reading=el('output',undefined,'echo-time-reading');
    const knob=el('span',undefined,'echo-time-knob');
    knob.setAttribute('aria-hidden','true');
    const input=el('input');
    input.type='range';input.min='0';input.max='1435';input.step='5';
    input.setAttribute('aria-label','校园时间，24 小时');
    const labels=el('div',undefined,'echo-time-labels');
    labels.setAttribute('aria-hidden','true');
    for(const hour of ['00','06','12','18']) labels.append(el('span',hour));
    dial.append(labels,knob,reading,input);
    timePanel.append(subhead('时间'),dial);

    function drawTime(minutes) {
      input.value=String(minutes);
      const hour=String(Math.floor(minutes/60)).padStart(2,'0');
      const minute=String(minutes%60).padStart(2,'0');
      const label=hour+':'+minute;
      reading.textContent=label;
      input.setAttribute('aria-valuetext',label);
      dial.style.setProperty('--dial-angle',String(minutes/4)+'deg');
    }
    function syncTime(hours=twin.environmentControls?.target ?? twin.time.hours) {
      drawTime((Math.round(hours*12)*5+1440)%1440);
    }
    function commitTime() {
      twin.environmentControls.setTime(Number(input.value)/60,twin.time.hours);
    }
    let pointer=null;
    function moveTime(event) {
      const bounds=dial.getBoundingClientRect();
      const dx=event.clientX-bounds.left-bounds.width/2;
      const dy=event.clientY-bounds.top-bounds.height/2;
      if(Math.hypot(dx,dy)<10) return;
      const fraction=(Math.atan2(dx,-dy)/(2*Math.PI)+1)%1;
      drawTime((Math.round(fraction*288)*5)%1440);
    }
    dial.addEventListener('pointerdown',event=>{
      if(pointer!==null||event.button!==0) return;
      pointer=event.pointerId;
      input.focus({preventScroll:true});
      dial.setPointerCapture(pointer);
      moveTime(event);
    });
    dial.addEventListener('pointermove',event=>{if(event.pointerId===pointer) moveTime(event);});
    dial.addEventListener('pointerup',event=>{
      if(event.pointerId!==pointer) return;
      moveTime(event);
      pointer=null;
      commitTime();
    });
    dial.addEventListener('lostpointercapture',event=>{
      if(event.pointerId!==pointer) return;
      pointer=null;
      syncTime();
    });
    input.addEventListener('input',()=>drawTime(Number(input.value)));
    input.addEventListener('change',commitTime);

    const presetGroup=(key,label,presets,keys)=>{
      const options=el('div',undefined,'echo-environment-presets');
      options.setAttribute('role','group');
      options.setAttribute('aria-label',label);
      const buttons=new Map();
      const sync=()=>{
        const active=twin.environmentControls?.[key] ?? '';
        for(const [id,node] of buttons) node.setAttribute('aria-pressed',String(id===active));
      };
      for(const id of ['',...keys]) {
        const node=button(id?presets[id].label:'自动',()=>{twin.environmentControls[key]=id;sync();});
        buttons.set(id,node);
        options.append(node);
      }
      sync();
      weatherPanel.append(subhead(label),options);
      return sync;
    };
    const pauseTime=timePauseButton(()=>syncTime());
    const syncSeason=presetGroup('season','季节',SEASONS,Object.keys(SEASONS));
    const syncWeather=presetGroup('weather','天气',WEATHERS,['sunny','clear','clouds','cloudy','overcast','rainy','snowy','foggy']);
    const restore=button('恢复自动',()=>{
      // 「恢复自动」= 一切回到自动：先退出剧情给的时间锁定，再清掉手选的时间/季节/天气。
      // 之前只清季节天气、但没有解开剧情时间，所以在个人世界里点了没反应。
      twin.setStoryEnvironment?.(null);
      twin.clock.resumeWorld();
      const calendar=twin.automaticEnvironment();
      twin.environmentControls.restore(twin.time.hours,calendar.hours);
      syncTime(calendar.hours);
      pauseTime.sync();
      syncSeason();
      syncWeather();
      twin.updateWorld();
      twin.requestRender();
    },'echo-auto-restore');
    syncTime();
    // 暂停时间和「恢复自动」并排放在最底下一行，左右各占一半
    const actions=el('div',undefined,'echo-environment-actions');
    actions.append(pauseTime.control,restore);
    layout.append(timePanel,weatherPanel,actions);
    return layout;
  }
  function timePauseButton(onChange=()=>{}) {
    const clock=twin.clock;
    const control=button('',()=>{
      clock.setPaused(!clock.paused);
      twin.updateWorld();
      twin.requestRender();
      sync();
      onChange();
    },'echo-time-pause');
    function sync() {
      control.textContent=clock.paused?'继续时间':'暂停时间';
      control.setAttribute('aria-pressed',String(clock.paused));
    }
    sync();
    return {control,sync};
  }
  function timeMenu() {
    const p=show('时间与环境','time');
    if (twin.clock.sample().drill) p.append(caption('结束夜骑演练后可以调整时间、季节和天气。'));
    else if(twin.environmentControls) p.append(environmentSettings());
  }
  function offlineNotice(message) {
    const p=show('已切换到离线模式','offline');
    const text=caption(message);
    text.setAttribute('role','alert');
    p.append(text,button('继续离线游玩',()=>dialog.close(),'echo-primary'));
  }
  function about() {
    const p=show('关于校园回声','about');
    const externalLink=(title,url)=>{
      const link=el('a',title);
      link.href=url;
      link.target='_blank';
      link.rel='noopener';
      return link;
    };
    p.append(el('h3','校园回声 · 河北工程大学','echo-title'),
      caption('《校园回声》是一款以河北工程大学为原型的浏览器校园冒险游戏。以新生的身份探索校园，从《显影》的一台旧相机出发，沿着照片认识同学，在校园里寻找三个不同的故事。'),
      caption('课余可以骑行、坐接驳车、挑战路线、拍照写手记，也可以带着麦芽一起逛校园。'),
      subhead('参与开发'),
      caption('欢迎提交问题、玩法建议或代码贡献。你可以从一个校园故事、一段路线，或一个能复现的小问题开始。'),
      row(externalLink('GitHub 仓库',PROJECT_GITHUB),externalLink('反馈与建议',PROJECT_GITHUB+'/issues')),
      row(button('返回设置',pauseMenu,'echo-primary')));
  }
  function mine() {
    const p=show('我的校园','mine');
    const user=auth.getUser();
    const profile=el('section',undefined,'echo-mine-profile');
    const info=story.page();
    const completed=info.progress.reduce((sum,chapter)=>sum+chapter.done,0);
    const total=info.progress.reduce((sum,chapter)=>sum+chapter.total,0);
    const earned=info.achievements.filter(item=>item.got);
    const player={...loadProfile(),...game.playerProfile()};
    const campusNo=user?.no||player.no;
    const identity=el('div',undefined,'echo-mine-identity');
    const details=el('div');
    details.append(subhead(user?.name||player.name||'游客'),
      caption(campusNo?'校园号 '+campusNo:'校园号 · 未同步'),
      caption((player.college||'学院未填')+' · '+(player.major||'专业未填')),
      caption(player.year?player.year+' 级':'入学年级未填'),
      caption('我的宿舍 · '+(user?.dorm||'未设置')));
    if(player.quote) details.append(caption('“'+player.quote+'”'));
    if(!user&&!game.progress.offline) details.append(caption('登录后在不同设备继续游玩'));
    const portrait=!twin.touchMode&&el('canvas',undefined,'echo-mine-portrait');
    if(portrait) {
      portrait.setAttribute('aria-label','当前角色形象');
      identity.append(portrait);
    }
    identity.append(details);
    profile.append(identity);
    const dormPoint=user?.dorm&&game.atlasPlaces.find(item=>item.category==='学生宿舍'&&item.name===user.dorm);
    const edit=!game.progress.offline&&button(user?'编辑资料与宿舍':'微信登录',async()=>{
      dialog.close();
      if(user) await auth.openProfile(user);
      else await game.loginAccount();
      mine();
    },'echo-primary');
    const dorm=dormPoint&&button('导航到宿舍',()=>{
      const error=game.mapAction(dormPoint,false);
      if(error) convey(error,true);
    });
    const equipped=game.equippedTitle?.()||game.animals.title()?.name||player.title;
    if(equipped) profile.append(caption('当前称号 · '+equipped));
    profile.append(caption(game.progress.offline?'离线模式':game.isPublicWorld()?'公共世界 · 在线 '+player.online+' 人':'个人世界'));
    const editGuest=!game.progress.offline&&!user&&button('编辑角色资料',async()=>{
      dialog.close();
      await game.editGuestProfile();
      mine();
    });
    profile.append(row(edit,editGuest,dorm,button('成语与称号',()=>codexPage('titles')),button('我的猫咪',catRecords),button('背包',fishBag),button('鱼类图鉴',fishDex)));
    const records=el('section',undefined,'echo-mine-records');
    records.append(subhead('游戏进度'),caption('主线显影 · '+(game.developingPage().ending?'已完成':game.developingPage().started?'进行中':'待开始')+' · 旧磁带 '+completed+' / '+total+' · 成就 '+earned.length+' / '+info.achievements.length));
    if(earned.length) {
      const list=el('ul',undefined,'echo-mine-achievements');
      for(const item of earned) list.append(el('li',item.title));
      records.append(list);
    }
    records.append(row(button('查看任务与成就',storyPage),button('游戏设置',pauseMenu)));
    const status=caption(game.progress.message);
    status.setAttribute('role','status');
    records.append(status);
    if(game.progress.uid&&!game.progress.offline) records.append(row(action('立即同步',async()=>{
      await game.saveProgress();
      status.textContent=game.progress.message;
    }),action('退出登录',async()=>{
      if(!await game.confirmLogout()) return;
      await game.saveProgress();
      await auth.logout();
      location.replace(new URL('./?echo=1&world=personal',location.href));
    })));
    p.append(profile);
    if(portrait) {
      profilePreview=createPreview(portrait);
      profilePreview.show(player.model);
    }
    if(life.data.petMode!=='follow'&&!pause()&&!game.services.passenger&&!state.bike&&!state.utility) {
      p.append(row(button('叫回'+life.data.petName,()=>{
        game.petMode('follow');
        mine();
      })));
    }
    p.append(records);
  }
  function pauseMenu() {
    const p=show('设置','pause');
    const layout=el('div',undefined,'echo-pause-layout');
    const controls=el('section');
    const guide=el('dl',undefined,'echo-controls');
    const guideItems=twin.touchMode?[
      ['左半屏拖动','移动；向任意方向拖出摇杆外圈即可冲刺'],
      ['右半屏拖动','转动视角'],
      ['跳跃 / 刹车','步行时跳跃，骑车时按住刹车'],
      ['骑行加速','骑车时按住右侧加速按钮'],
      ['互动提示','点按与人物对话或上下车'],
    ]:[
      ['WASD / 方向键','走路移动 / 骑行踩踏、倒车与转向'], ['Shift / 空格','步行冲刺 / 跳跃，骑行时空格刹车'], ['F / G / H','对话下一步 / 上一步 / 跳过'], ['F / J','确认对话选项 / 切换选项'],
      ['右键','锁定 / 释放视角'], ['I','进入或退出自由运镜'], ['M / J','打开或关闭地图 / 任务'], ['V','切换远距、近距与第一人称视角'], ['T','快速跳转（冷却 10 秒）'],
      ['F / B','单车上下车 / 车铃'], ['H','湖岸垂钓'], ['P / Enter','打开或关闭手机相机 / 按下快门'], ['空格 / Esc','关闭窗口（在场景中空格跳跃，Esc 打开菜单）'],
    ];
    for(const [key,text] of guideItems) {
      const dt=el('dt'),dd=el('dd',text);
      dt.append(el('kbd',key));guide.append(dt,dd);
    }
    controls.append(subhead(twin.touchMode?'触屏操作':'按键'),guide);
    const session=el('section');
    session.append(subhead('画面与声音'));
    const quality=el('select');
    quality.setAttribute('aria-label','画质');
    for(const [value,label] of [['low','流畅'],['balanced','均衡'],['high','高画质']]) {
      quality.add(new Option(label,value,value===twin.performance.mode,value===twin.performance.mode));
    }
    quality.addEventListener('change',()=>twin.changeQuality(quality.value,quality));
    const gallery=el('a','只看地图');gallery.href='?view=overview';
    const sound=button(game.audio.muted?'打开声音':'声音静音',()=>{
      sound.textContent=game.audio.toggle()?'打开声音':'声音静音';
    });
    const fields=el('div',undefined,'echo-pause-fields');
    fields.append(field('画质',quality));
    // 称号颜色：色板点一下就换，头顶的称号小字立即跟着变（存进图鉴存档）。
    // 样式全部内联：对话框里 button/input 的全局规则特异性很高（还会随主题变），
    // 走 CSS 类会被覆盖成白底方块，内联最稳。
    const dotSize=twin.touchMode?30:26;
    const colorRow=el('div',undefined,'echo-title-colors');
    const dots=[];
    const custom=el('input');
    const paintColors=()=>{
      const current=game.titleColor||'';
      for(const dot of dots) {
        const on=dot.dataset.color===current||(!current&&!dot.dataset.color);
        dot.dataset.on=on?'1':'0';
        dot.setAttribute('aria-pressed',on?'true':'false');
        dot.textContent=on?'✓':'';
        dot.style.boxShadow=on
          ? 'inset 0 0 0 2px rgba(255,255,255,.55), 0 0 0 2px #c45a30'
          : 'inset 0 0 0 2px rgba(255,255,255,.5)';
      }
      custom.style.background=current||'conic-gradient(from 0deg,#ff8a8a,#ffd43b,#4dd4ac,#74c0fc,#c0a6ff,#ff9db5,#ff8a8a)';
      custom.value=current||'#fffdf8';
    };
    for(const preset of TITLE_COLORS) {
      const dot=button('',()=>{game.setTitleColor?.(preset.id);paintColors();},'echo-title-color');
      dot.dataset.color=preset.id;
      dot.title=preset.name;
      dot.setAttribute('aria-label','称号颜色 · '+preset.name);
      Object.assign(dot.style,{
        width:dotSize+'px',height:dotSize+'px',minHeight:dotSize+'px',padding:'0',flex:'0 0 auto',
        display:'grid',placeItems:'center',borderRadius:'50%',
        border:'1px solid rgba(20,28,38,.22)',background:preset.hex,
        fontSize:'13px',lineHeight:'1',fontWeight:'700',color:'#1d2733',
        textShadow:'0 1px 0 rgba(255,255,255,.85)',cursor:'pointer',appearance:'none',
      });
      dots.push(dot);
      colorRow.append(dot);
    }
    Object.assign(custom.style,{
      width:dotSize+'px',height:dotSize+'px',minHeight:dotSize+'px',padding:'0',flex:'0 0 auto',
      borderRadius:'50%',border:'1px dashed rgba(20,28,38,.4)',appearance:'none',cursor:'pointer',
    });
    custom.type='color';
    custom.className='echo-title-color-custom';
    custom.setAttribute('aria-label','自定义称号颜色');
    custom.addEventListener('input',()=>{game.setTitleColor?.(custom.value);paintColors();});
    colorRow.append(custom);
    paintColors();
    fields.append(field('称号颜色',colorRow));
    if (twin.touchMode) {
      quality.title='画质设置会自动保存。';
      const look=el('input');
      look.type='range';look.min='0.3';look.max='3';look.step='0.1';
      look.value=String(twin.walk?.touchLook ?? 1);
      look.setAttribute('aria-label','右手转视角灵敏度');
      const formatLook=value=>Number(value).toFixed(2).replace(/0$/,'')+'×';
      const mark=el('span',formatLook(look.value),'echo-range-value');
      look.addEventListener('input',()=>{
        const v=twin.walk?.setTouchLook(look.value) ?? Number(look.value);
        mark.textContent=formatLook(v);
      });
      const slider=el('div',undefined,'echo-range');
      slider.append(look,mark);
      look.setAttribute('aria-description','默认 2.0×');
      fields.append(field('转视角灵敏度',slider));
    }
    session.append(fields);
    if(!auth.getUser()&&!game.progress.offline) session.append(button('绑定微信',async()=>{dialog.close();await game.loginAccount();pauseMenu();}));
    if(!twin.touchMode) session.append(caption('画质设置会自动保存。'));
    const actions=row(sound,button('自由运镜',game.film),
      twin.environmentControls&&button('时间与环境',timeMenu),gallery,
      button('分享',shareMenu),twin.touchMode&&button('我的',mine));
    actions.classList.add('echo-pause-actions');
    session.append(actions);
    layout.append(session,controls);
    const footer=row(button('返回校园',()=>dialog.close(),'echo-primary'),button('关于',about));
    footer.classList.add('echo-pause-footer');
    p.append(layout,footer);
  }
  function dispatch() {
    const p=show('接驳站台','dispatch');
    const status=caption(game.services.info());
    status.setAttribute('role','status');
    const board=button('上接驳车',()=>{
      if(!game.services.board()) convey('靠近一辆接驳车后即可上车。');
    },'echo-primary');
    p.append(el('h3','内环接驳','echo-title'),
      caption(STOPS.map(stop=>stop.name).join(' → ')+' → '+STOPS[0].name),
      status,board);
    dialogueButtons(p,[board]);
    function update() {
      if(!p.isConnected||!dialog.open) return;
      status.textContent=game.services.info();
      setTimeout(update,450);
    }
    update();
  }
  function watchJump(control,place,blocked=()=>false) {
    const label=control.querySelector('span')??control;
    function paint() {
      if(!control.isConnected||!dialog.open) return;
      const availability=game.jumpStatus(place,'临时跳转');
      if(label.textContent!==availability.text) label.textContent=availability.text;
      control.disabled=blocked()||availability.blocked;
      setTimeout(paint,240);
    }
    paint();
  }
  function placeDetails(place) {
    const p=show(place.name,'place');
    const [left,right]=columns(p,'地点与导航','分享地点');
    const url=new URL('./',location.href);
    url.searchParams.set('echo','1');
    url.searchParams.set('place',place.id);
    const run=jump=>{
      const error=game.mapAction(place,jump);
      if (error) convey(error,true);
    };
    const jump=button('临时跳转',()=>run(true),'echo-primary');
    left.append(caption(place.hint),
      row(jump,
        button('从当前位置导航',()=>run(false)),button('返回地图',explore)));
    right.append(copyLink(url.href,'地点分享链接'));
    watchJump(jump,place);
  }
  function explore() {
    const p=show('校园地图','explore');
    const map=el('div',undefined,'echo-map');
    const viewport=el('div',undefined,'echo-map-viewport');
    viewport.tabIndex=0;
    viewport.setAttribute('aria-label','校园地图，可滚动查看');
    viewport.append(map);
    const layout=el('div',undefined,'echo-map-layout');
    if (twin.touchMode) p.classList.add('echo-mobile-atlas');
    const locations=el('section',undefined,'echo-location-list');
    const selected=el('div',undefined,'echo-map-destination');
    selected.setAttribute('aria-live','polite');
    const status=caption('');
    status.setAttribute('role','status');
    let navigateShortcut,jumpShortcut;
    function mapShortcut(control,key,showBadge=true) {
      control.setAttribute('aria-keyshortcuts',key);
      if(showBadge&&!twin.touchMode) {
        const badge=el('kbd',key);
        badge.setAttribute('aria-hidden','true');
        control.prepend(badge,' ');
      }
      return control;
    }
    function pickDestination(place) {
      atlasSelection=place;
      const detail=place.hint||place.category||'自定义地图坐标';
      const run=jump=>{status.textContent=game.mapAction(place,jump)||'';};
      const navigate=navigateShortcut=mapShortcut(button('开始导航',()=>run(false),'echo-primary'),'F');
      const jump=jumpShortcut=mapShortcut(button('',()=>run(true)),'G');
      jump.append(el('span','临时跳转'));
      navigate.disabled=pause()||game.services.passenger;
      status.textContent=navigate.disabled?'请结束当前挑战或到站下车后再使用。':'';
      selected.replaceChildren(subhead(place.name),caption(detail),row(navigate,jump));
      watchJump(jump,place,()=>navigate.disabled);
      if (place.landmark) selected.append(button('地点详情与分享',()=>placeDetails(PLACE[place.id])));
    }
    let zoom=1;
    const zoomOut=button('−',()=>resize(-.5));
    const zoomIn=button('＋',()=>resize(.5));
    zoomOut.setAttribute('aria-label','缩小地图');
    zoomIn.setAttribute('aria-label','放大地图');
    const scale=el('output','100%');
    function resize(delta) {
      const horizontal=(viewport.scrollLeft+viewport.clientWidth/2)/map.offsetWidth;
      const vertical=(viewport.scrollTop+viewport.clientHeight/2)/map.offsetHeight;
      zoom=Math.min(3,Math.max(1,zoom+delta));
      map.style.setProperty('--map-zoom',zoom);
      viewport.scrollLeft=horizontal*map.offsetWidth-viewport.clientWidth/2;
      viewport.scrollTop=vertical*map.offsetHeight-viewport.clientHeight/2;
      scale.textContent=Math.round(zoom*100)+'%';
      zoomOut.disabled=zoom===1;
      zoomIn.disabled=zoom===3;
    }
    zoomOut.disabled=true;
    selected.append(subhead('选择目的地'),caption('点建筑选地点，或点空白处自定义标点。'));
    locations.append(selected,status,row(zoomOut,scale,zoomIn));
    const atlas=el('section',undefined,'echo-atlas');
    const legend=el('ul',undefined,'echo-map-legend');
    legend.setAttribute('aria-label','地图图例');
    for(const [kind,label] of [['building','建筑'],['green','绿地'],['water','水域'],['route','导航路线']]) {
      const item=el('li',label);
      item.dataset.kind=kind;
      legend.append(item);
    }
    const north=el('span','↑ 北','echo-atlas-north');
    map.append(north);
    const mapFrame=el('div',undefined,'echo-map-frame');
    mapFrame.append(viewport);
    atlas.append(mapFrame);
    (twin.touchMode?locations:atlas).append(legend);
    const mapColumn=el('div',undefined,'echo-map-column');
    const {here,away,plans}=mapSchedule();
    mapColumn.append(atlas,here,away);
    if(!twin.touchMode&&plans) locations.append(plans);
    layout.append(mapColumn,locations);p.append(layout);
    const showLabels=game.minimap.placePins(map,game.atlasPlaces,pickDestination,atlasSelection);
    const labels=button('',()=>setLabels(labels.getAttribute('aria-pressed')!=='true'),'echo-map-label-toggle');
    mapShortcut(labels,'L',false);
    function setLabels(show) {
      labels.setAttribute('aria-pressed',String(show));
      labels.setAttribute('aria-label',show?'隐藏地图地名':'显示地图地名');
      labels.title=(show?'隐藏':'显示')+'地图地名（L）';
      labels.innerHTML=icon(show?'eye':'eyeClosed');
      showLabels(show);
    }
    setLabels(false);
    mapFrame.append(labels);
    dialogueKey=code=>{
      const control={KeyF:navigateShortcut,KeyG:jumpShortcut,KeyL:labels}[code];
      if(!control) return false;
      if(!control.disabled) control.click();
      return true;
    };
    const routeControls=twin.touchMode?locations:p;
    if(!pause()&&game.destination()) routeControls.append(button('结束导航',()=>{game.navigate(null);explore();}));
    if(state.route) routeControls.append(row(button('显示下一站提示',game.routeHint),button('结束路线',()=>{stopMission('已回到探索');dialog.close();})));
    let extras=p;
    if(twin.touchMode) {
      const tools=el('details',undefined,'echo-map-tools');
      extras=el('div',undefined,'echo-map-tools-body');
      tools.append(el('summary','更多校园功能'),extras);
      locations.append(tools);
    }
    if(!pause()) extras.append(row(button('校园手账',campusLife),button(life.data.petName,pet),button('水边垂钓',fish),
      button('追踪接驳站台',()=>game.markHub('dispatch'))));
    const collect=button('拾取附近材料',()=>{
      const here=state.closest;
      const pose=twin.walk.pose();
      if(Math.hypot(pose.x-here.x,pose.z-here.z)>32) return convey('靠近地点入口后可以拾取',true);
      if(state.collected.has(here.id)) return convey('这里的材料已经拾取过了');
      state.collected.add(here.id);state.resources.wood++;state.resources.parts++;persist();convey('拾取木料和零件各一份');
    });
    const challengePhoto=button('猜地点',quiz);challengePhoto.disabled=pause();
    extras.append(row(collect,button('拍照 / 相册',photos),challengePhoto));
    extras.append(subhead('校园故事和路线'));
    const items=[...state.boards,...state.routes].slice(0,15);
    if(!items.length) extras.append(caption('还没有故事。到创造面板放一块留言板。'));
    for(const item of items) extras.append(button(item.title+' · '+(item.type==='route'?'寻宝路线':PLACE[item.place].name),()=>{
      if(item.type==='route') route(item);else board(item);
    },'echo-list-item'));
  }
  function campusLife() {
    const p=show('校园手账','life');
    const [left,right]=columns(p,'今天的校园生活','精工湖渔获');
    const {date:stamp,done}=life.today();
    const list=el('ul',undefined,'echo-daily');
    for(const [id,label] of activities) {
      const item=el('li');item.append(el('span',id==='pet'?'陪'+life.data.petName+'玩一下':label),el('span',done[id]?'已完成':'待体验',done[id]?'done':undefined));list.append(item);
    }
    left.append(subhead('今天的校园生活'),caption(stamp),list,
      row(button(life.data.petName,pet),button('去垂钓',fish)));
    right.append(subhead('精工湖渔获'),row(button('背包',fishBag),button('鱼类图鉴',fishDex)));
  }
  function fishCard(type,record,stock=false) {
    const card=el('li',undefined,'echo-species-card');
    const mark=el('span',undefined,'echo-fish-portrait');
    mark.innerHTML=icon('fishShape');
    mark.style.setProperty('--fish-tone',record?'#'+type.color.toString(16).padStart(6,'0'):'#75808a');
    const detail=el('div');
    detail.append(el('strong',record?type.name:'未发现'),caption(stock?('背包 × '+record.count):type.habitat));
    if(record&&!stock) {
      detail.append(caption(type.detail),el('small',`累计 ${record.caught} 条`+(record.stamp?` · 首次于${date(record.stamp)}`:'')));
    }
    card.append(mark,detail);
    return card;
  }
  function fishBag() {
    const p=show('背包','bag');
    const stock=fishTypes.filter(fish=>life.data.fish[fish.id]?.count>0);
    p.append(row(button('鱼类图鉴',fishDex),button('返回我的',mine)));
    p.append(subhead('渔获 · '+stock.reduce((total,fish)=>total+life.data.fish[fish.id].count,0)+' 条'));
    if(!stock.length) {p.append(caption('在精工湖钓到的鱼会放进这里。'),button('去垂钓',fish));return;}
    const list=el('ul',undefined,'echo-species echo-fish-cards');
    for(const fish of stock) list.append(fishCard(fish,life.data.fish[fish.id],true));
    p.append(list);
  }
  function fishDex() {codexPage('fish');}
  function renderFishDex(p) {
    const records=life.data.fish;
    const discovered=fishTypes.filter(fish=>records[fish.id]?.caught>0).length;
    const progress=el('progress');
    progress.max=fishTypes.length;progress.value=discovered;
    progress.setAttribute('aria-label','鱼类图鉴收集进度');
    p.append(row(button('打开背包',fishBag),button('返回我的',mine)),subhead(`已收集 ${discovered} / ${fishTypes.length} 种`),progress);
    if(discovered===fishTypes.length) p.append(caption('精工湖鱼类图鉴已集齐。'));
    for(const tier of fishTiers) {
      const group=fishTypes.filter(fish=>fish.tier===tier.id);
      const found=group.filter(fish=>records[fish.id]?.caught>0).length;
      const category=el('details',undefined,'echo-fish-tier');
      category.open=tier.id==='common';
      category.append(el('summary',`${tier.name} · ${found} / ${group.length}`));
      const list=el('ul',undefined,'echo-species echo-fish-cards');
      for(const fish of group) list.append(fishCard(fish,records[fish.id]));
      category.append(list);
      p.append(category);
    }
  }
  function pet() {
    if (pause()||game.services.passenger||state.bike||state.utility) {
      say('请结束当前挑战或下车后再打开小狗面板。');
      return;
    }
    const {petName,petMode,bond}=life.data;
    const p=show('小狗 · '+petName,'pet');
    const modeLabels={follow:'正在跟随',stay:'原地等待',home:'在南门休息',hidden:'已收起'};
    const [left,right]=columns(p,'小狗状态和昵称','跟随设置和互动动作');
    const info=el('dl',undefined,'echo-pet-status');
    for (const [label,value] of [['状态',modeLabels[petMode]],['好感度',bond+' 点'],['陪伴记录',bond+' 天']]) {
      const pair=el('div');
      pair.append(el('dt',label),el('dd',value));
      info.append(pair);
    }
    const name=entry('input',12,petName);
    const rename=event=>{
      event.preventDefault();
      const updated=name.value.trim();
      if (!updated) {convey('给小狗填一个名字吧。',true);name.focus();return;}
      game.renamePet(updated);
      pet();
      convey('名字已更新');
    };
    const names=el('form',undefined,'echo-row');
    const saveName=el('button','保存名字');
    saveName.type='submit';
    names.append(field('小狗昵称',name),saveName);
    names.addEventListener('submit',rename);

    const modes=row();
    for (const [mode,label] of [['follow',petMode==='hidden'?'放出小狗':'叫来跟随'],['stay','待在原地'],['home','回家'],['hidden','暂时收起']]) {
      const option=button(label,()=>{
        if (!game.petMode(mode)) {convey('请先把小狗叫到身边。',true);return;}
        if(mode==='hidden'||mode==='home') dialog.close();
        else pet();
      },petMode===mode?'echo-primary':undefined);
      option.disabled=petMode===mode||(mode==='stay'&&!game.canPet());
      modes.append(option);
    }
    const play=button('摸摸'+petName,()=>{
      const counted=life.pet();
      dialog.close();
      game.playPet();
      say(counted?petName+'摇起尾巴，好感度 +1。':petName+'开心地摇了摇尾巴。');
    },'echo-primary');
    play.disabled=!game.canPet();
    left.append(info,names);
    right.append(subhead('跟随设置'),modes,
      caption('每天第一次摸摸小狗，好感度 +1，并记入校园手账。'),
      row(play,button('查看校园手账',campusLife)));
    const tricks=row();
    for (const [kind,label] of [['wag','摇尾巴'],['spin','转个圈'],['bow','趴低邀请玩耍'],['hop','跳一下']]) {
      const trick=button(label,()=>{
        dialog.close();
        game.playPet(kind);
      });
      trick.disabled=!game.canPet();
      tricks.append(trick);
    }
    right.append(subhead('互动动作'),tricks);
  }
  function fish() {
    const walk=twin.walk;
    if(pause()||walk.actorFishing) return;
    const spot=world.fishingTarget();
    const iceFishing=world.fishingIceNearby();
    const blocked=state.bike||state.utility||walk.flying||walk.passenger||walk.swimming||!walk.grounded;
    if(!spot&&iceFishing&&!blocked) {
      convey('附近没有水面，可以去破个洞');
      return;
    }
    if(!spot||blocked) {
      const p=show('水边垂钓','fish');
      p.append(caption(blocked?'停好车，站稳后再抛竿。':'走到附近的水边，站在岸上就能抛竿。'),
        row(button('返回手账',campusLife)));
      return;
    }
    if(dialog.open) dialog.close();
    const wasLocked=document.pointerLockElement===walk.canvas;
    walk.keys.clear();
    game.suspendInteraction();
    walk.inputPaused=true;
    walk.actorFishing=true;
    const desktop=!twin.touchMode;
    world.setFishingTarget(spot);
    document.body.classList.add('echo-fishing-active');

    const panel=el('section',undefined,'echo-fishing');
    panel.setAttribute('aria-label','水边垂钓');
    const mark=el('span',undefined,'echo-fishing-mark');
    mark.innerHTML=icon('fish');
    const status=el('p',iceFishing?'鱼饵会自动抛向附近的冰洞':'抛竿后留意浮标');
    status.setAttribute('role','status');
    const action=el('button',undefined,'echo-fishing-action');
    const actionLabel=el('span','抛竿');
    action.type='button';
    action.innerHTML=icon(twin.touchMode?'fish':'mouse');
    action.append(actionLabel);
    const meter=el('div',undefined,'echo-fishing-track');
    const band=el('i',undefined,'echo-fishing-bar');
    const marker=el('i',undefined,'echo-fishing-target');
    meter.append(band,marker);
    const progress=el('progress');
    progress.max=1;
    progress.setAttribute('aria-label','收线进度');
    const heading=el('div',undefined,'echo-fishing-heading');
    heading.append(mark,status);
    const stage=el('div',undefined,'echo-fishing-stage');
    stage.append(heading,meter,progress);

    const history=el('aside',undefined,'echo-fishing-history');
    history.setAttribute('aria-label','累计钓鱼清单');
    const totals=el('p','','echo-fishing-total');
    const catches=el('ul',undefined,'echo-fishing-catches');
    const empty=el('p','还没有钓到鱼');
    history.append(el('h3','累计钓鱼'),totals,catches,empty);
    function updateHistory() {
      const {species,total}=fishingTotals(life.data.fish);
      totals.textContent=`${total} 尾 · ${species.length} 种`;
      empty.hidden=species.length>0;
      catches.hidden=!species.length;
      catches.replaceChildren(...species.map(({name,count})=>{
        const entry=el('li');
        entry.append(el('span',name),el('span','×'+count));
        return entry;
      }));
    }
    updateHistory();
    const dock=el('div',undefined,'echo-fishing-center');
    panel.append(history,dock,action);
    const finish=()=>{
      exitFishing=null;
      round.stop();
      panel.remove();
      document.body.classList.remove('echo-fishing-active');
      walk.actorFishing=false;
      walk.inputPaused=false;
      world.setFishingTarget(null);
      if(!wasLocked) walk.releaseLock();
      walk.canvas.focus();
      twin.requestRender();
    };
    const exit=button('退出钓鱼',()=>round.requestExit(),'echo-fishing-exit');
    const footer=el('div',undefined,'echo-fishing-footer');
    // 挂机钓鱼：必须在线（已微信登录）。每竿 30% 上鱼，自动重复抛竿，随时可以接管。
    const afkButton=button('挂机钓鱼',()=>{},'echo-fishing-afk');
    afkButton.setAttribute('aria-pressed','false');
    const syncAfkButton=()=>{
      const on=Boolean(round?.afk);
      afkButton.textContent=on?'停止挂机 · 手动接管':'挂机钓鱼';
      // 这行说明原来是一段灰绿色小字，夜里几乎看不见；现在给它加底色，并且跟着挂机状态变
      if(afkHint) afkHint.textContent=on
        ? '挂机中：自动抛竿、30% 上鱼、收杆后自动再抛。想自己玩就点上面的按钮接管。'
        : (auth.getUser()
          ? '挂机钓鱼：每次自动抛竿 30% 上鱼，钓上来会自动再抛，随时可以手动接管。'
          : '挂机钓鱼需要先微信登录（保持在线）；提示会显示在下方状态行。');
      afkButton.setAttribute('aria-pressed',on?'true':'false');
      afkButton.classList.toggle('is-on',on);
    };
    afkButton.addEventListener('click',async()=>{
      if(round?.afk) {round.setAfk(false);syncAfkButton();return;}
      if(!auth.getUser()) {
        if(!auth.isLogged()) convey('挂机钓鱼需要先微信登录，保持在线才能挂机。');
        const ok=await game.loginAccount().catch(()=>false);
        if(!ok||!auth.getUser()) {convey('登录没有完成，暂时不能挂机钓鱼。');return;}
      }
      round.setAfk(true);
      syncAfkButton();
    });
    const afkHint=caption(auth.getUser()
      ?'挂机钓鱼：每次自动抛竿 30% 上鱼，钓上来会自动再抛，随时可以手动接管。'
      :'挂机钓鱼需要先微信登录（保持在线）；提示会显示在下方状态行。');
    afkHint.classList.add('echo-fishing-caption');   // 深色底 + 正常字号，夜里也读得清
    const hint=el('div',undefined,'echo-fishing-keys');
    if(desktop) {
      exit.setAttribute('aria-keyshortcuts','Escape Q');
      action.setAttribute('aria-keyshortcuts','Space');
      const mouse=el('span','鼠标左键');
      mouse.insertAdjacentHTML('afterbegin',icon('mouse'));
      hint.append(mouse,el('span','或'),el('kbd','空格'),el('span','抛竿 / 收线'),
        el('kbd','右键'),el('span','释放鼠标'),el('kbd','Esc'),el('span','/'),el('kbd','Q'),el('span','退出'));
    } else {
      hint.textContent='点圆钮抛竿，咬钩后按住收线';
    }
    footer.append(row(afkButton),afkHint,hint);
    panel.append(exit);
    dock.append(stage,footer);
    document.body.append(panel);
    const round=fishingRound({panel,action,actionLabel,status,meter,marker,band,score:progress,
      canvas:walk.canvas,lock:desktop,exit:finish,
      prepareCast:()=>{
        const target=world.fishingTarget();
        if(!target) return world.fishingIceNearby()?'附近没有水面，可以去破个洞':'附近没有可抛竿的水面';
        world.setFishingTarget(target);
      },
      castEffect:world.fishingCast,
      motion:(phase,caught)=>{
        world.fishingMotion(phase,caught);
        twin.audio?.fishingSound?.(phase);
      },
      catchFish:()=>{
        const caught=life.catchFish({hours:twin.time.hours,season:twin.season.key,weather:twin.weather.key});
        if(game.legacyTracked()) story?.notify('fish',caught);
        updateHistory();
        return caught;
      }});
    syncAfkButton();
    exitFishing=finish;
    walk.canvas.focus();
    twin.requestRender();
  }
  function statusPage() {
    const p=show('钱包','status');
    const {data}=game.wallet;
    const wallet=el('section',undefined,'echo-status-card');
    const balance=el('p',undefined,'echo-wallet-balance');
    const feedback=caption('');
    feedback.setAttribute('role','status');
    const historyHeading=subhead('最近收支');
    const history=el('ul',undefined,'echo-wallet-history');
    const checkIn=button('签到 · 领 100 校园币',async()=>{
      checkIn.disabled=true;
      let result;
      try {result=await game.checkIn();}
      catch {result='unsaved';}
      refresh();
      feedback.textContent=result==='granted'?'签到成功，已领取 100 校园币。'
        :result==='claimed'?'今天已经签过到。':'签到暂时无法保存，请稍后再试。';
    },'echo-primary');
    function refresh() {
      const available=game.wallet.canCheckIn();
      checkIn.textContent=available?'签到 · 领 100 校园币':'今日已签到';
      checkIn.disabled=!available;
      balance.textContent=data.coins+' 校园币';
      history.replaceChildren(...data.history.map(entry=>
        el('li',entry.label+' · '+(entry.amount>0?'+':'')+entry.amount+' 校园币')));
      historyHeading.hidden=history.hidden=!data.history.length;
    }
    wallet.append(balance,checkIn,feedback,historyHeading,history);
    p.append(wallet);
    refresh();
  }
  function animal(creature) {
    const isCat=creature.kind==='cat';
    const animalName=record=>isCat&&!record.profile&&!creature.placed&&!record.adopted&&!record.following?'与猫互动':creature.name;
    const p=show(animalName(game.animals.info(creature)),'animal');
    animalTarget=creature;
    const status=caption('');
    status.setAttribute('role','status');
    const refresh=(message='',isError=false)=>{
      p.replaceChildren();
      const record=game.animals.info(creature);
      document.getElementById('echo-dialog-title').textContent=animalName(record);
      game.codex.recordAnimal(isCat?record.coat:'校园狗');
      if(record.profile?.image) {
        const photo=el('img');
        photo.src=new URL('echo-api/content/images/'+record.profile.image,location.href).href;
        photo.alt=creature.name;
        photo.style.cssText='max-width:100%;max-height:240px;object-fit:contain;border-radius:8px';
        p.append(photo);
      }
      if(record.profile?.intro) p.append(caption(record.profile.intro));
      if(isCat) {
        const summary=el('div',undefined,'echo-cat-bond');
        const meter=el('progress');
        meter.max=record.max;
        meter.value=record.points;
        meter.setAttribute('aria-label','猫咪好感度');
        summary.append(el('strong',record.current.name),meter,el('span',record.points+' / '+record.max));
        p.append(caption(record.coat+' · '+creature.area),summary,caption(
          record.next?'下一档「'+record.next.name+'」 · '+record.next.points+' 点 · '+record.next.perk:
          '家人 · '+(record.adopted?'已经住在你的宿舍附近':'可以领回自己设置的宿舍')
        ));
        if(record.favorite) p.append(caption('最爱 · '+record.favorite));
      }
      const interact=key=>{
        const result=game.animals.interact(creature,key);
        refresh(result.error||result.message,Boolean(result.error));
      };
      const actions=[button('摸摸',()=>interact('pet'),'echo-primary'),
        button(isCat?'猫粮 · 2 币':'狗粮 · 2 币',()=>interact('feed')),
        isCat&&button('猫条 · 5 币',()=>interact('treat')),
        isCat&&button('喂鱼',()=>interact('fish'))].filter(Boolean);
      p.append(row(...actions));
      if(isCat) dialogueButtons(p,actions,{numbered:true,numbersOnly:true});
      if(isCat) {
        p.append(companionButtons(creature,record,(err,text)=>refresh(err||text,Boolean(err))));
        if(record.points>=CAT_FOLLOW_POINTS) {
          const name=entry('input',8,record.nick);
          name.placeholder='最多 8 字';
          const saveName=button('保存',()=>{
            const error=game.animals.setCompanion(creature,'nick',name.value);
            refresh(error||'专属昵称已保存。',Boolean(error));
          });
          const nick=el('details',undefined,'echo-cat-details');
          nick.append(el('summary','专属昵称'),row(field('名字',name),saveName));
          p.append(nick);
        }
      }
      const controls=el('details',undefined,'echo-cat-details');
      const picker=el('select');
      picker.setAttribute('aria-label','动作');
      picker.disabled=true;
      const preview=action('播放动作',async()=>{
        const duration=await game.animals.previewAction(creature,picker.value);
        if(!p.isConnected||!dialog.open) return;
        if(!duration) return convey('动作暂不可用',true);
        dialog.close();
        say(animalName(record)+' · '+picker.selectedOptions[0].textContent);
      });
      preview.disabled=true;
      controls.addEventListener('toggle',async()=>{
        if(!controls.open||picker.options.length) return;
        try {
          const clips=await game.animals.listActions(creature);
          for(const item of clips) picker.add(new Option(item.name,item.key));
          picker.disabled=false;
          preview.disabled=false;
        } catch(error) {convey(error.message,true);}
      });
      controls.append(el('summary','看动作'),row(picker,preview));
      p.append(controls);
      status.textContent=message;
      status.classList.toggle('error',isError);
      p.append(status);
    };
    refresh(isCat?'慢慢熟悉后，它会愿意跟你逛校园。':'它在附近的道路边活动。');
  }
  function companionButtons(creature,record,onChange) {
    const apply=(key,text)=>{
      const error=game.animals.setCompanion(creature,key);
      onChange(error,text);
    };
    return row(record.points>=CAT_FOLLOW_POINTS&&button(record.following?'结束跟随':'跟着我',()=>{
      apply(record.following?'stop':'follow',record.following?'它回自己的活动范围了。':'它会跟在你身后。');
    }),record.points>=CAT_ADOPT_POINTS&&button(record.adopted?'送回原来的地方':'领回宿舍',()=>{
      apply(record.adopted?'release':'adopt',record.adopted?'它回原来的活动范围了。':'它会在你设置的宿舍附近活动。');
    }));
  }
  function catRecords() {
    const p=show('我的猫咪','cat-records');
    p.append(row(button('返回我的校园',mine),button('猫咪称号',catTitlePage)));
    const records=game.animals.records();
    if(!records.length) p.append(caption('还没认识小猫，先在校园里摸摸或喂一只。'));
    for(const record of records) {
      const creature=record.animal;
      const card=el('section',undefined,'echo-cat-record');
      const status=[record.current.name,record.points+' 点',record.following?'跟随中':record.adopted?'住在宿舍附近':creature.area];
      card.append(subhead(creature.name),caption(status.join(' · ')));
      card.append(row(button('查看位置',()=>{
        const error=game.mapAction({x:creature.x,z:creature.z,name:creature.name},false);
        if(error) convey(error,true);
      }),companionButtons(creature,record,(error,message)=>{
        if(error) {convey(error,true);return;}
        catRecords();
        convey(message);
      })));
      p.append(card);
    }
  }
  function catTitlePage() {
    const p=show('猫咪称号','cat-titles');
    p.append(row(button('返回我的猫咪',catRecords)));
    const current=game.animals.title()?.id;
    for(const title of game.animals.titles()) {
      const line=el('section',undefined,'echo-cat-record');
      line.append(subhead(title.name),caption(title.hint));
      if(title.earned) {
        const wear=button(title.id===current?'取消佩戴':'佩戴',()=>{
          game.wearCatTitle(title.id===current?'':title.id);
          catTitlePage();
        });
        wear.setAttribute('aria-pressed',String(title.id===current));
        line.append(wear);
      } else line.append(caption('未解锁'));
      p.append(line);
    }
  }
  function survival() {
    const p=show('校园挑战','survival');
    const [left,right]=columns(p,'骑行挑战','计时赛与当前挑战管理');
    if(state.quest) {
      const q=state.quest;
      left.append(subhead(q.name),caption(q.index?'面板开启时暂停计时。':'借车之后开始计时。'));
      if(!q.race) {
        left.append(caption('踏车会消耗体力，冲刺消耗更多。停下可以恢复；体力过低时无法冲刺。'));
        left.append(row(
          q.battery>0&&button(q.lit?'关闭手电':'开启手电',()=>{game.toggleLamp();survival();}),
          button('用零件充电',()=>{
            if(!state.resources.parts) return convey('没有零件，可从校园地点或者首次完赛中获得。',true);
            if(q.battery>=100) return convey('手电电量已满');
            state.resources.parts--;
            q.battery=Math.min(100,q.battery+BIKE_POWER.repair);
            persist();survival();convey('已用一份零件给手电充电');
          })));
      }
      right.append(row(button('继续本局',()=>dialog.close(),'echo-primary'),
        button('重新出发',()=>startMission(q.kind))),
        button('退出挑战',()=>{
          stopMission('已退出挑战 · 本局不计入进度');
          dialog.close();
        },'echo-exit'),
        caption('退出后本局不计入进度，已经拿到的奖章和记录都保留。'));
      return;
    }
    const descriptions={
      rain:'南门借车，精工湖选路，去 J01 取件，再到图书馆交付。',
      snow:'路线相同。雪夜电量下降更快，走近路前要多留一些电量。',
      race:'骑过图书馆、精工湖和 J01，按顺序打卡。',
    };
    const clock=seconds=>countdown(seconds*1000);
    for(const [kind,config] of Object.entries(CHALLENGES)) {
      const card=el('section',undefined,'echo-challenge-card');
      card.append(subhead(config.name),caption(descriptions[kind]),
        caption(`时限 ${clock(config.seconds)} · 银章 ${clock(config.silver)} · 金章 ${clock(config.gold)}`));
      const paths=kind==='race'?[['course','个人纪录']]:Object.entries(FORKS).map(([id,path])=>[id,path.name]);
      for(const [path,label] of paths) {
        const best=state.challengeRecords[kind]?.[path];
        if(best) card.append(caption(label+' · '+clock(best)+' · '+(best<=config.gold?'金章':best<=config.silver?'银章':'完赛章')));
      }
      card.append(button('开始'+(kind==='race'?'计时骑行':config.name),()=>startMission(kind),'echo-primary'));
      (kind==='race'?right:left).append(card);
    }
  }

  // ---------- 校园图鉴 ----------
  let codexTab='places';
  const CODEX_TABS=[['places','六处地标'],['titles','成语与称号'],['fish','钓鱼'],['cats','猫咪']];
  const weatherName=key=>WEATHERS[key]?.label||'';
  const shortDate=value=>value?date(new Date(value)):'';

  function codexMeter(have,need) {
    const wrap=el('div',undefined,'echo-codex-meter');
    const bar=el('progress');
    bar.max=Math.max(1,need);
    bar.value=Math.max(0,Math.min(have,need));
    wrap.append(bar,el('span',`${Math.max(0,Math.min(have,need))} / ${Math.max(need,0)}`));
    return wrap;
  }
  function codexTabs(p) {
    const tabs=el('div',undefined,'echo-codex-tabs');
    tabs.setAttribute('role','tablist');
    for(const [id,label] of CODEX_TABS) {
      const node=button(label,()=>codexPage(id),codexTab===id?'is-on':'');
      node.setAttribute('role','tab');
      node.setAttribute('aria-selected',String(codexTab===id));
      tabs.append(node);
    }
    p.append(tabs);
  }
  function codexShotImage(id,img) {
    game.codex.readShot(id).then(value=>{
      if(!img.isConnected) return;
      if(typeof value==='string') {img.src=value;return;}
      if(value instanceof Blob) {
        img.src=URL.createObjectURL(value);
        img.addEventListener('load',()=>URL.revokeObjectURL(img.src),{once:true});
      }
    }).catch(()=>{});
  }
  function codexCard({name,sub,state,onClick,shotId}) {
    const card=button('',onClick);
    card.className='echo-codex-card';
    card.dataset.state=state;
    const thumb=el('span',undefined,'echo-codex-thumb');
    if(shotId) {
      const img=el('img');
      img.alt='';
      img.decoding='async';
      thumb.append(img);
      codexShotImage(shotId,img);
    } else thumb.append(el('span','？','echo-codex-blank'));
    card.append(thumb,el('strong',name,'echo-codex-name'),el('small',sub,'echo-codex-sub'));
    return card;
  }

  function codexPage(next) {
    if(next) codexTab=['places','titles','fish','cats'].includes(next)?next:'places';
    const data=game.codex.data;
    const p=show('校园图鉴','codex');
    codexTabs(p);
    if(codexTab==='titles') codexTitles(p,data);
    else if(codexTab==='fish') renderFishDex(p);
    else if(codexTab==='cats') codexCats(p,data);
    else codexPlaces(p,data);
  }

  function codexTitles(p,data) {
    const stats=game.codex.stats();
    const m=stats.metrics;
    const catTitle=game.animals.title();
    const equippedId=data.equippedTitle;
    const equippedName=game.equippedTitle?.()||'暂未佩戴';
    const unlockedCount=ALL_TITLES.filter(t=>Boolean(data.titles[t.id])).length+(catTitle?1:0);
    const totalCount=ALL_TITLES.length+(catTitle?1:0);

    const summary=el('section',undefined,'echo-codex-group');
    const mins=Math.floor((m.playSeconds||0)/60);
    const meters=Math.round(stats.totalMeters||0);
    summary.append(
      subhead(`当前佩戴 · ${equippedName}`),
      caption(`已解锁 ${unlockedCount} / ${totalCount} 项 · 累计漫游 ${mins} 分钟 · 总里程 ${meters} m`),
      row(equippedId?button('卸下当前称号',()=>{game.equipTitle?.(null);codexPage('titles');}):null),
    );
    p.append(summary);

    const groups=new Map();
    if(catTitle) {
      groups.set('猫咪专属称号',[{
        id:'cat:'+catTitle.name,
        name:catTitle.name,
        desc:'与校园流浪猫互动解锁的专属称号',
        unlocked:true,
        have:1,need:1,
      }]);
    }
    for(const item of ALL_TITLES) {
      const key=item.group||'校园称号';
      if(!groups.has(key)) groups.set(key,[]);
      const [have,need]=item.goal(stats);
      groups.get(key).push({
        id:item.id,
        name:item.name,
        desc:item.desc,
        unlocked:Boolean(data.titles[item.id]),
        have,need,
      });
    }

    for(const [groupName,items] of groups.entries()) {
      const done=items.filter(item=>item.unlocked).length;
      const section=el('section',undefined,'echo-codex-group');
      section.append(el('h3',`${groupName} · ${done} / ${items.length}`));
      const grid=el('div',undefined,'echo-codex-grid');
      for(const item of items) {
        const isEquipped=equippedId===item.id||(!equippedId&&item.id.startsWith('cat:'));
        const card=el('div',undefined,'echo-codex-card');
        card.dataset.state=item.unlocked?'captured':'locked';
        card.style.cssText='display:flex;flex-direction:column;gap:6px;padding:12px;text-align:left;cursor:'+(item.unlocked?'pointer':'default')+';'+(isEquipped?'outline:2px solid #c45a30;background:rgba(196,90,48,.08);':'');
        card.append(
          el('strong',item.name+(isEquipped?' · 已佩戴':''),'echo-codex-name'),
          el('small',item.desc,'echo-codex-sub'),
        );
        if(item.unlocked) {
          const btn=button(isEquipped?'点击卸下':'点击佩戴',()=>{
            game.equipTitle?.(isEquipped?null:item.id);
            codexPage('titles');
          },isEquipped?'':'echo-primary');
          btn.style.marginTop='auto';
          card.append(btn);
        } else {
          card.append(codexMeter(item.have,item.need));
        }
        grid.append(card);
      }
      section.append(grid);
      p.append(section);
    }
  }

  function codexPlaces(p,data) {
    if(!game.atlasPlaces.length) return p.append(caption('校园模型还在加载，稍后再打开图鉴看看。'));
    const groups=new Map();
    for(const place of game.atlasPlaces.filter(place=>place.landmark)) {
      const key='地标';
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(place);
    }
    const order=['地标','图书馆','教学科研','食堂','学生宿舍','综合服务','浴室','校门','其他建筑'];
    const rank=key=>order.includes(key)?order.indexOf(key):order.length;
    for(const key of [...groups.keys()].sort((a,b)=>rank(a)-rank(b))) {
      const items=groups.get(key);
      const done=items.filter(place=>data.shots[place.id]).length;
      const section=el('section',undefined,'echo-codex-group');
      section.append(el('h3',`${key} · ${done} / ${items.length}`));
      const grid=el('div',undefined,'echo-codex-grid');
      for(const place of items) {
        const shot=data.shots[place.id];
        grid.append(codexCard({
          name:place.name,
          sub:shot?'已拍到 · '+shortDate(shot.at):'还没拍到',
          state:shot?'captured':'locked',
          shotId:shot?place.id:'',
          onClick:()=>codexPlace(place),
        }));
      }
      section.append(grid);
      p.append(section);
    }
  }

  function codexPlace(place) {
    const data=game.codex.data;
    const shot=data.shots[place.id];
    const p=show(place.name,'codex-place');
    p.append(el('p',place.category||'校园地标','echo-kicker'));
    const frame=el('div',undefined,'echo-codex-shot');
    if(shot) {
      const img=el('img');
      img.alt=place.name;
      frame.append(img);
      codexShotImage(place.id,img);
    } else {
      frame.append(el('p','还没有拍到','echo-codex-empty'),caption(twin.touchMode?
        '走到楼下，打开相机，把这栋楼放进取景框再按快门。':
        '走到楼下，按 P 打开相机，把这栋楼放进取景框再按快门。'));
    }
    p.append(frame);
    if(shot) p.append(caption([
      '最近一次 '+shortDate(shot.at),
      shot.season?seasonText(shot.season)+'季':'',
      shot.weather?weatherName(shot.weather):'',
      Number.isFinite(shot.hours)?String(Math.floor(shot.hours)).padStart(2,'0')+':00':'',
    ].filter(Boolean).join(' · ')));
    p.append(realBlock('place:'+place.id,place.name,()=>codexPlace(place)));
    p.append(row(
      button('导航过去',()=>{const text=game.mapAction(place,false);if(text) convey(text);},'echo-primary'),
      button('回到图鉴',()=>codexPage('places'))));
  }

  function realBlock(key,label,rerender) {
    const saved=game.codex.data.real[key];
    const section=el('section',undefined,'echo-codex-real');
    section.append(subhead('现实对照'),caption('上传现实里拍的'+label+'，和校园里的放在一起看。'));
    const img=el('img');
    img.alt='现实里的'+label;
    img.hidden=true;
    const empty=caption('还没有上传过。');
    section.append(img,empty);
    if(saved) {
      game.codex.readReal(key).then(blob=>{
        if(!blob||!img.isConnected) return;
        clearPhotoUrl();
        photoUrl=URL.createObjectURL(blob);
        img.src=photoUrl;
        img.hidden=false;
        empty.hidden=true;
      }).catch(()=>{});
    }
    const input=document.createElement('input');
    input.type='file';
    input.accept='image/*';
    input.hidden=true;
    const pick=button(saved?'换一张现实照片':'上传现实照片',()=>input.click());
    input.addEventListener('change',async()=>{
      const file=input.files?.[0];
      if(!file) return;
      if(!/^image\//.test(file.type)) return convey('请选择图片文件。',true);
      const stored=await game.codex.recordReal(key,file);
      if(!stored) return convey('这张图没能存下来，换一张试试。',true);
      convey('已存进图鉴 · 1080P · '+Math.max(1,Math.round(stored.size/1024))+' KB');
      rerender();
    });
    const actions=row(pick,saved?button('删掉对照',async()=>{await game.codex.clearReal(key);rerender();}):null);
    section.append(input,actions);
    return section;
  }

  // ---------- 图鉴 · 校园流浪猫 ----------
  const catPhotoSrc=image=>new URL('echo-api/content/images/'+image,location.href).href;
  function catThumb(cat,profile,fallback) {
    const thumb=el('span',undefined,'echo-codex-thumb');
    if(profile?.image) {
      const img=el('img');
      img.alt=cat.name;
      img.loading='lazy';
      img.decoding='async';
      img.src=catPhotoSrc(profile.image);
      thumb.append(img);
    } else {
      const dot=el('span',undefined,'echo-cat-dot');
      dot.style.background=fallback;
      thumb.append(dot);
    }
    return thumb;
  }
  const catCoat=cat=>cat.kind==='cat'?(COAT_COLORS[CAT_COATS[cat.coat]]||'#b9b3a8'):'#c9a06a';

  function codexCats(p) {
    const roster=game.animals.roster();
    const met=game.animals.met();
    const cats=roster.filter(item=>item.kind==='cat');
    const dogs=roster.filter(item=>item.kind==='dog');
    p.append(caption('校园里的流浪猫，按它们活动的地方分好了。走近它会打开它的卡片，摸熟了会愿意跟着你走。'));
    p.append(caption(`已认识 ${cats.filter(cat=>met.has(cat.id)).length} / ${cats.length} 只，照片是后台给它们拍的那张。`));
    const groups=new Map();
    for(const cat of cats) {
      const key=cat.area||'校园';
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(cat);
    }
    for(const [area,items] of groups) {
      const done=items.filter(cat=>met.has(cat.id)).length;
      const section=el('section',undefined,'echo-codex-group');
      section.append(el('h3',`${area} · ${done} / ${items.length}`));
      const grid=el('div',undefined,'echo-codex-grid');
      for(const cat of items) {
        const profile=game.animals.profile(cat.id);
        const known=met.has(cat.id);
        const card=button('',()=>codexCat(cat,profile,known));
        card.className='echo-codex-card';
        card.dataset.state=known?'captured':'locked';
        card.append(catThumb(cat,profile,catCoat(cat)),
          el('strong',cat.name,'echo-codex-name'),
          el('small',known?'已认识 · 半径 '+Math.round(cat.radius)+' 米':'还没遇见','echo-codex-sub'));
        grid.append(card);
      }
      section.append(grid);
      p.append(section);
    }
    if(dogs.length) {
      const section=el('section',undefined,'echo-codex-group');
      section.append(el('h3',`狗 · ${dogs.filter(dog=>met.has(dog.id)).length} / ${dogs.length}`));
      const grid=el('div',undefined,'echo-codex-grid');
      for(const dog of dogs) {
        const profile=game.animals.profile(dog.id);
        const known=met.has(dog.id);
        const card=button('',()=>codexCat(dog,profile,known));
        card.className='echo-codex-card';
        card.dataset.state=known?'captured':'locked';
        card.append(catThumb(dog,profile,catCoat(dog)),
          el('strong',dog.name,'echo-codex-name'),
          el('small',known?'已认识':'还没遇见','echo-codex-sub'));
        grid.append(card);
      }
      section.append(grid);
      p.append(section);
    }
  }

  function codexCat(cat,profile,known) {
    const p=show(cat.name,'codex-cat');
    const frame=el('div',undefined,'echo-codex-shot echo-codex-cat-photo');
    if(profile?.image) {
      const img=el('img');
      img.alt=cat.name;
      img.src=catPhotoSrc(profile.image);
      frame.append(img);
    } else {
      const swatch=el('div',undefined,'echo-cat-dot-big');
      swatch.style.background=catCoat(cat);
      frame.append(swatch);
    }
    p.append(frame);
    p.append(caption([cat.kind==='cat'?CAT_COATS[cat.coat]:'校园狗',known?'已经认识':'还没遇见'].join(' · ')));
    if(profile?.intro) p.append(caption(profile.intro));
    p.append(subhead('活动范围'),caption(`${cat.area}一带，半径约 ${Math.round(cat.radius)} 米。`));
    const record=game.animals.records().find(item=>item.animal.id===cat.id);
    if(record) p.append(caption([record.current.name,record.points+' 点',
      record.following?'跟着你':record.adopted?'住在宿舍附近':''].filter(Boolean).join(' · ')));
    p.append(row(
      button('导航过去',()=>{
        const text=game.mapAction({x:cat.x,z:cat.z,name:cat.name},false);
        if(text) convey(text);
      },'echo-primary'),
      button('回到图鉴',()=>codexPage('cats'))));
  }

  function codexAnimals(p,data) {
    p.append(caption('在校园里打开一只猫的卡片就算「遇见」。现实里拍的猫狗可以传上来对照。'));
    const seen=Object.keys(data.animals);
    p.append(el('h3',`猫 · ${CAT_COATS.filter(coat=>seen.includes(coat)).length} / ${CAT_COATS.length}`));
    const grid=el('div',undefined,'echo-codex-grid');
    for(const coat of CAT_COATS) {
      const at=data.animals[coat];
      const card=button('',()=>codexAnimal(coat,at));
      card.className='echo-codex-card';
      card.dataset.state=at?'captured':'locked';
      const thumb=el('span',undefined,'echo-codex-thumb echo-codex-swatch');
      thumb.style.setProperty('--coat',COAT_COLORS[coat]||'#b9b3a8');
      card.append(thumb,el('strong',coat,'echo-codex-name'),el('small',at?'已遇见 · '+shortDate(at):'还没遇见','echo-codex-sub'));
      grid.append(card);
    }
    p.append(grid);
    const dog=data.animals['校园狗'];
    p.append(el('h3',`狗 · ${dog?1:0} / 1`));
    const dogs=el('div',undefined,'echo-codex-grid');
    const card=button('',()=>codexAnimal('校园狗',dog));
    card.className='echo-codex-card';
    card.dataset.state=dog?'captured':'locked';
    const thumb=el('span',undefined,'echo-codex-thumb echo-codex-swatch');
    thumb.style.setProperty('--coat','#c9a06a');
    card.append(thumb,el('strong','校园狗','echo-codex-name'),el('small',dog?'已遇见 · '+shortDate(dog):'还没遇见','echo-codex-sub'));
    dogs.append(card);
    p.append(dogs);
  }

  function codexAnimal(coat,at) {
    const p=show(coat,'codex-animal');
    const swatch=el('div',undefined,'echo-codex-swatch-big');
    swatch.style.setProperty('--coat',COAT_COLORS[coat]||'#b9b3a8');
    p.append(swatch,caption(at?'第一次遇见 · '+shortDate(at):'还没有在校园里遇见。宿舍区、图书馆南广场和湖边都能碰到。'));
    p.append(realBlock('coat:'+coat,coat,()=>codexAnimal(coat,at)));
    p.append(button('回到图鉴',()=>codexPage('animals'),'echo-primary'));
  }

  function codexVolume(p,data,stats) {
    const lit=Boolean(data.volume);
    p.append(el('p',VOLUME.name,'echo-kicker'),caption(VOLUME.note));
    const reel=el('div',undefined,'echo-codex-reel');
    reel.dataset.lit=String(lit);
    VOLUME.frames.forEach((frame,index)=>{
      const slot=el('figure',String(index+1));
      const shot=data.shots[frame.id];
      if(shot) {
        const img=el('img');
        img.alt=frame.name;
        slot.append(img);
        codexShotImage(frame.id,img);
      } else slot.append(el('span',frame.hint,'echo-codex-frame-empty'));
      slot.append(el('figcaption',frame.name));
      reel.append(slot);
    });
    p.append(reel,codexMeter(stats.landmarks,stats.volume));
    p.append(lit?el('p','副本已点亮 · '+shortDate(data.volume),'echo-codex-lit'):
      caption('还差 '+(stats.volume-stats.landmarks)+' 格。拍齐六栋，这一卷才会显影。'));
  }

  function codexChallenges(p,data) {
    const q=state.quest;
    if(q) {
      const active=el('section',undefined,'echo-codex-active');
      active.append(subhead('进行中 · '+q.name),caption('面板打开时暂停计时。'),
        row(button('继续本局',()=>dialog.close(),'echo-primary'),
          button('退出挑战',()=>{stopMission('已退出挑战 · 本局不计入进度');dialog.close();},'echo-exit')),
        caption('退出后本局不计入进度。'));
      p.append(active);
    }
    p.append(el('h3','拍摄挑战'));
    const list=el('ul',undefined,'echo-codex-challenges');
    for(const challenge of PHOTO_CHALLENGES) {
      const done=data.challenges[challenge.id];
      const item=el('li');
      item.dataset.state=done?'earned':'';
      item.append(el('strong',challenge.name),caption(challenge.hint),
        el('small',done?'已完成 · '+shortDate(done):'未完成','echo-caption'));
      list.append(item);
    }
    p.append(list);
    p.append(el('h3','骑行挑战'),caption('在南门借车开始，面板打开时计时暂停。'));
    for(const [kind,config] of Object.entries(CHALLENGES)) {
      const card=el('section',undefined,'echo-challenge-card');
      card.append(subhead(config.name));
      const records=state.challengeRecords[kind];
      if(records) card.append(caption('个人记录 · '+Object.entries(records)
        .map(([path,seconds])=>path+' '+countdown(Math.max(1,seconds)*1000)).join(' · ')));
      card.append(button('开始'+config.name,()=>startMission(kind),'echo-primary'));
      p.append(card);
    }
  }

  function fork() {
    const q=state.quest;
    if(!q||q.race||q.index!==1) return;
    const p=show('精工湖路标','fork');
    p.append(el('h3','你走哪条路？','echo-title'),
      caption(`剩余时间 ${countdown(q.seconds*1000)} · 体力 ${Math.ceil(q.energy)}% · 手电 ${Math.ceil(q.battery)}%`));
    const cost=CHALLENGES[q.kind].darkCost;
    const short=el('section',undefined,'echo-challenge-card');
    short.append(subhead(FORKS.shortcut.name+' · 近路'),
      caption(`抄近路能节省路程。经过暗段消耗 ${FORKS.shortcut.energyCost} 点体力和 ${cost} 点电量；没开灯或电量不足时再扣 ${BIKE_POWER.darkEnergyCost} 点体力。`),
      button('走近路',()=>game.fork('shortcut')));
    const safe=el('section',undefined,'echo-challenge-card');
    safe.append(subhead(FORKS.lit.name+' · 补给'),
      caption(`多骑一段，补给点会补满体力并恢复 ${FORKS.lit.charge} 点电量。`),
      button('走有灯的路',()=>game.fork('lit')));
    p.append(short,safe);
    dialogueButtons(p,[short.querySelector('button'),safe.querySelector('button')]);
  }

  function challengeEnd(q,failure,result) {
    if(!failure) game.codex.recordChallenge(q.kind);
    const p=show(failure?'挑战结束':q.race?'骑行完成':'送件成功','completed');
    if(failure) p.append(el('h3',failure,'echo-title'),caption(q.index?'你可以从南门立刻重试。':''));
    else {
      const path=q.race?'计时赛道':FORKS[q.choice].name;
      p.append(el('p',q.name+' · '+path,'echo-kicker'),el('h3',result.grade,'echo-title'),
        caption('用时 '+countdown(result.used*1000)+(result.personalBest?' · 该路线个人最佳':'')),
        caption(result.first?'首次完赛获得木料和零件各一份。':'成绩已记入挑战档案。'));
    }
    p.append(row(button('再来一局',()=>startMission(q.kind),'echo-primary'),
      button('挑战档案',survival),button('回到校园',()=>dialog.close())));
  }
  function create() {
    const p=show('工坊','create');
    const [left,right]=columns(p,'创造道具和路线','材料和公开作品');
    left.append(caption('把道具放进校园，或做一条可以分享的寻宝路线。'),
      button('摆放留言板或道具',()=>editBoard(),'echo-primary'),
      button('制作三站寻宝路线',()=>editRoute()));
    right.append(caption('材料袋 · 木料 '+state.resources.wood+' · 零件 '+state.resources.parts+'。摆放长椅、营灯或宝箱需要材料。'));
    if(!state.visitor) return;
    const own=[...state.boards,...state.routes].filter(item=>item.owner===state.visitor.id);
    right.append(subhead('我的公开作品'));
    if(!own.length) right.append(caption('发布后的板子和路线会显示在这里。'));
    for(const item of own) right.append(button(item.title,()=>item.type==='board'?board(item):route(item),'echo-list-item'));
  }
  function editBoard(existing,locationId=state.closest.id,initial='') {
    const p=show(existing?'编辑摆放':'摆放道具','placement');
    const [left,right]=columns(p,'道具内容','位置、朝向与发布');
    const where=placeMenu(existing?.place||locationId);
    const kind=el('select');
    for(const [value,label] of Object.entries(KINDS)) kind.add(new Option(label,value,value===existing?.kind,value===existing?.kind));
    const title=entry('input',34,existing?.title||'');title.placeholder='给这块板起个名字';
    const body=entry('textarea',360,existing?.text||initial);body.placeholder='留句话、指个方向，或写一条寻宝线索';
    const turn=el('input');turn.type='range';turn.min='0';turn.max='359';turn.value=existing?.angle||'0';
    const offset=existing?[existing.x-PLACE[existing.place].spot[0],existing.z-PLACE[existing.place].spot[1]]:[0,0];
    function item() {
      const place=PLACE[where.value];
      return {place:where.value,kind:kind.value,title:title.value,text:body.value,
        x:Math.round((place.spot[0]+offset[0])*100)/100,z:Math.round((place.spot[1]+offset[1])*100)/100,angle:Number(turn.value)};
    }
    const preview=()=>{
      const data=item();
      world.preview(data);
      if(!pause()&&world.canPlace(data.x,data.z)) {
        const forward=Number(turn.value)*Math.PI/180;
        twin.walk.landAt({x:data.x+Math.sin(forward)*5,z:data.z+Math.cos(forward)*5,bearing:Number(turn.value)+360,pitch:-4});
      }
    };
    for(const control of [kind,turn]) control.addEventListener('input',preview);
    where.addEventListener('change',()=>{offset[0]=offset[1]=0;preview();});
    const step=(label,x,z)=>button(label,()=>{
      if(Math.hypot(offset[0]+x,offset[1]+z)>5) return convey('已到摆放区域边缘');
      offset[0]+=x;offset[1]+=z;preview();
    });
    left.append(row(field('地点',where),field('道具',kind)),field('标题',title),field('留言',body));
    right.append(field('朝向',turn),row(step('向西',-1,0),step('向北',0,-1),step('向南',0,1),step('向东',1,0)),
      action('确认并公开',async()=>{
        const data=item();
        if(!world.canPlace(data.x,data.z)) throw Error('道具要摆在平整的陆地，请挪一下');
        if(state.boards.some(b=>b.id!==existing?.id&&b.id!=='intro'&&Math.hypot(b.x-data.x,b.z-data.z)<1.4)) throw Error('这里已有道具，再挪一点');
        const cost={bench:'wood',lantern:'parts',chest:'wood'}[data.kind];
        const craft=cost&&(!existing||existing.kind!==data.kind);
        if(craft&&!state.resources[cost]) throw Error('材料不足。在探索菜单拾取附近材料，或完成一局挑战。');
        await ready();
        const response=await api(existing?'item/'+existing.id:'boards',{method:existing?'PATCH':'POST',data});
        if(craft) {state.resources[cost]--;persist();}
        await sync();board(response.item);
      },'echo-primary'));
    preview();
  }
  async function appendReplies(panel,item) {
    const stamp=view;
    const result=await api('item/'+item.id);
    if(view!==stamp||!dialog.open) return;
    const box=el('div',undefined,'echo-replies');
    box.append(subhead('回应'));
    for(const reply of result.replies) box.append(caption(reply.author+' · '+date(reply.date)),el('p',reply.text));
    if(!result.replies.length) box.append(caption('还没有回应。留一句话给作者。'));
    const input=entry('textarea',220);input.placeholder='写一句回应';
    box.append(field('你的回应',input),action('发送回应',async()=>{
      await api('item/'+item.id+'/replies',{method:'POST',data:{text:input.value}});
      box.remove();appendReplies(panel,item).catch(error=>convey(error.message,true));
    }));
    panel.append(box);
  }
  function remove(item,then) {
    return action('撤回',async()=>{
      if(!confirm('撤回这条内容？')) return;
      await api('item/'+item.id,{method:'DELETE'});
      await sync();then();
    });
  }
  function board(item) {
    const p=show(item.title,'board');
    const [left,right]=columns(p,'留言板内容','分享与回应');
    left.append(caption(PLACE[item.place].name+' · '+KINDS[item.kind]+(item.author?' · '+item.author:'')),el('p',item.text,'echo-story'));
    const done=button('看完了',()=>dialog.close(),'echo-primary');
    left.append(done);
    dialogueButtons(p,[done]);
    if(item.id==='intro') {
      if(twin.touchMode) right.append(button('返回校园地图',explore));
      return;
    }
    if(!pause()) left.append(button('到留言板旁',()=>go({...PLACE[item.place],x:item.x,z:item.z+4})));
    right.append(shareField(item));
    if(state.visitor?.id===item.owner) right.append(row(button('编辑',()=>editBoard(item)),remove(item,create)));
    appendReplies(right,item).catch(error=>convey(error.message,true));
  }
  function route(item) {
    const p=show(item.title,'route');
    const [left,right]=columns(p,'路线与第一站线索','分享与回应');
    left.append(caption('三站寻宝'+(item.author?' · '+item.author:'')),el('p',item.clues[0],'echo-story'),
      button('开始探索路线',()=>startRoute(item),'echo-primary'));
    right.append(shareField(item));
    if(state.visitor?.id===item.owner) right.append(remove(item,create));
    appendReplies(right,item).catch(error=>convey(error.message,true));
  }
  function editRoute() {
    const p=show('制作寻宝路线','route-editor');
    const [left,right]=columns(p,'路线草稿与发布','站点和终点留言');
    const title=entry('input',34);title.placeholder='这条路线叫什么';
    const stops=['gate','lake','j01'].map(placeMenu);
    const clues=['从校门出发。','到水边看岛。','找到有红砖步桥的教学楼。'].map(value=>entry('input',100,value));
    const ending=entry('textarea',200);ending.placeholder='完成后才能看到的留言';
    const prompt=entry('textarea',800);prompt.placeholder='从南门出发，第二站看湖，终点去 J01。留一句话给室友。';
    const setDraft=draft=>{
      title.value=draft.title;ending.value=draft.ending||'';
      for(let i=0;i<3;i++) {stops[i].value=draft.stops[i];clues[i].value=draft.clues[i];}
    };
    if(state.routeDraft) setDraft(state.routeDraft);
    left.append(field('想做怎样的寻宝',prompt),action('让 AI 起草路线',async()=>{
      await ready();const stamp=view;
      convey('搭档正在起草，可以等一会儿…');
      const {draft}=await api('ai',{method:'POST',data:{action:'route',text:prompt.value}});
      if(view!==stamp) return;
      setDraft(draft);convey('草稿已写好。检查每站地点和线索后再发布。');
    }),field('路线标题',title));
    for(let i=0;i<3;i++) right.append(row(field('第 '+(i+1)+' 站',stops[i]),field('线索',clues[i])));
    const draft=()=>({title:title.value,ending:ending.value,stops:stops.map(e=>e.value),clues:clues.map(e=>e.value)});
    const walkDraft=()=>{
      const q=draft();
      if(new Set(q.stops).size!==3||q.clues.some(c=>!c.trim())) return convey('先选三个不同地点并填好线索',true);
      state.routeDraft=q;persist();
      startRoute({...q,title:q.title||'未发布的路线',unpublished:true});
    };
    right.append(field('终点留言',ending));
    left.append(row(button('试玩草稿',walkDraft),action('发布路线',async()=>{
      await ready();const result=await api('routes',{method:'POST',data:draft()});
      state.routeDraft=null;persist();await sync();route(result.item);
    },'echo-primary')));
  }
  function journal() {
    const p=show('我的地点日记','journal');
    const [left,right]=columns(p,'写日记和未来信','已有日记');
    left.append(caption('日记只显示在你的账号里。也可以在某个地点放一封未来信。'),
      row(button('写新日记',()=>writeJournal(),'echo-primary'),button('写未来信',()=>writeJournal('',true))),
      row(button('换设备继续',()=>transfer())));
    if(!state.journal.length) right.append(caption('还没有记录。先把今天的一小段留在这里。'));
    for(const item of state.journal) right.append(button(item.title+' · '+PLACE[item.place].name+(item.unlock>Date.now()?' · '+date(item.unlock)+'开启':''),()=>readJournal(item),'echo-list-item'));
    right.append(subhead('回声时间线'));
    const events=story.timeline();
    if(!events.length) right.append(caption('这里会记下你不在场时，校园发生了什么。'));
    for(const event of events.slice(0,12)) right.append(el('p',`第 ${event.day} 天 ${event.clock} · ${event.text}`,'echo-caption'));
  }
  function transfer() {
    const p=show('换设备继续','transfer');
    const [left,right]=columns(p,'从这台设备转出','在这台设备认领');
    const out=el('p','','echo-story');
    const code=entry('input',6);
    code.placeholder='六位码';
    code.setAttribute('autocapitalize','characters');
    left.append(caption('换手机、换浏览器的时候用它把游客身份带过去。存档码只管身份，不含日记内容，24 小时内有效，用一次就作废。'),
      row(action('生成存档码',async()=>{
        try{
          const result=await api('transfer',{method:'POST',data:{action:'create'}});
          out.textContent='这台设备的存档码：'+result.code+'（24 小时内有效，用过一次就失效）';
          if(out.parentNode!==left) left.prepend(out);
        }catch(error){convey(error.message);}
      },'echo-primary')));
    right.append(row(field('已有存档码',code),action('认领',async()=>{
        try{
          await api('transfer',{method:'POST',data:{action:'claim',code:code.value}});
          out.textContent='已经换到这台设备，正在重新读取记录…';
          if(out.parentNode!==right) right.prepend(out);
          await resync();
          journal();
        }catch(error){convey(error.message);}
      })));
  }
  function writeJournal(initial='',capsule=false) {
    const p=show(capsule?'给未来的自己':'写日记','journal-editor');
    const [left,right]=columns(p,'日记信息','正文与保存');
    const place=placeMenu();
    const title=entry('input',34);title.placeholder=capsule?'这封信的名字':'今天这一段的标题';
    const body=entry('textarea',900,initial);body.placeholder='今天在这里发生了什么？';
    const when=el('input');when.type='date';
    left.append(row(field('地点',place),field('标题',title)));
    if(capsule && twin.touchMode) left.append(field('开启日期',when));
    right.append(field('正文',body));
    if(capsule && !twin.touchMode) right.append(field('开启日期',when));
    right.append(row(action('请 AI 整理原话',async()=>{
      await ready();const stamp=view;
      convey('搭档正在整理原话…');
      const {draft,draftTitle}=await api('ai',{method:'POST',data:{action:'journal',text:body.value,place:place.value}});
      if(view===stamp) {
        body.value=draft;
        if(!title.value.trim()&&draftTitle) title.value=draftTitle;
        convey('已建议标题和分段。确认后再保存。');
      }
    }),action(capsule?'封存私信':'私密保存',async()=>{
      await ready();
      if(capsule&&!when.value) throw Error('请选择开启日期');
      const unlock=capsule?Date.parse(when.value+'T08:00:00+08:00'):0;
      await api('journal',{method:'POST',data:{title:title.value,text:body.value,place:place.value,unlock,season:twin.season.key,weather:twin.weather.key,hours:twin.time.hours,pose:twin.walk.pose()}});
      await sync();journal();
    },'echo-primary')));
  }
  function readJournal(item) {
    const p=show(item.title,'journal-entry');
    const [left,right]=columns(p,'日记内容','地点与分享');
    left.append(caption(PLACE[item.place].name+' · '+date(item.date)));
    if(item.unlock>Date.now()) {
      left.append(el('p','这封信在 '+date(item.unlock)+' 开启。'));
      right.append(remove(item,journal));return;
    }
    left.append(el('p',item.text,'echo-story'));
    if(!pause()) right.append(button('前往记录地点',()=>{
      const where={...PLACE[item.place],...item.pose};
      if(!world.canPlace(where.x,where.z)) go(PLACE[item.place]);else go(where);
    }));
    const pick=entry('textarea',360);pick.placeholder='粘贴你愿意公开的一句话';
    right.append(field('只分享选中的片段',pick),row(button('用这一句做故事板',()=>{
      if(!pick.value.trim()) return convey('先填一句愿意分享的话',true);
      editBoard(undefined,item.place,pick.value);
    }),remove(item,journal)));
  }
  function partner() {
    const p=show('AI 搭档','partner');
    p.append(caption('AI 角色回复 · 内容为虚构'));
    const log=el('div',undefined,'echo-chat');
    log.setAttribute('role','log');
    const draw=()=>{
      log.replaceChildren(...state.conversation.map(line=>el('p',line.content,'echo-chat-'+line.role)));
      log.scrollTop=log.scrollHeight;
    };
    draw();
    const talk=entry('textarea',800);talk.placeholder='跟搭档说说今天的事';
    const listen=el('input');listen.type='checkbox';
    const check=el('label','只想说说','echo-check');check.prepend(listen);
    p.append(log,field('你想说的话',talk),
      row(action('发给搭档',async()=>{
        await ready();
        if(!talk.value.trim()) throw Error('先写下你想说的那一句');
        const stamp=view,original=talk.value;
        const recent=state.conversation.slice(-4);
        state.conversation.push({role:'user',content:original});draw();
        convey('搭档正在听…');
        try {
          const result=await api('ai',{method:'POST',data:{action:'chat',place:state.closest.id,text:original,recent,listen:listen.checked,quest:state.quest&&{name:state.quest.name,index:state.quest.index,battery:state.quest.battery}}});
          state.conversation.push({role:'assistant',content:result.answer});
          if(stamp!==view) return;
          talk.value='';draw();convey('');
          if(result.memory) {
            const m=state.journal.find(item=>item.id===result.memory.id);
            if(m) log.after(button('查看这次带入的记忆 · '+date(m.date),()=>readJournal(m),'echo-list-item'));
          }
        } catch(error) {
          const index=state.conversation.findLastIndex(line=>line.role==='user'&&line.content===original);
          if(index>=0) state.conversation.splice(index,1);
          if(stamp===view) draw();
          throw error;
        }
      },'echo-primary'),button('整理成日记',()=>writeJournal(talk.value||state.conversation.filter(m=>m.role==='user').slice(-2).map(m=>m.content).join('\n'))),check));
  }
  function npc(character) {
    const p=show(character.name,'npc');
    npcTarget=character.id;
    const context=[character.job,PLACE[character.place].name];
    if(state.ai) context.push('AI 角色回复');
    p.append(caption(context.join(' · ')));
    const log=el('div',undefined,'echo-chat');
    log.setAttribute('role','log');
    if(!npcHistory.has(character.id)) npcHistory.set(character.id,[]);
    const history=npcHistory.get(character.id);
    const draw=()=>{
      log.replaceChildren(...history.map(line=>el('p',line.content,'echo-chat-'+line.role)));
      if(!history.length) log.append(caption('打个招呼，或者问问这个地方。'));
      log.scrollTop=log.scrollHeight;
    };
    draw();
    const bye=button('结束交流',()=>dialog.close());
    const greet=button('打招呼',()=>{
      const replies={
        he:'刚检查完车架。有空一起骑一圈？',lin:'湖面有风的时候，拍倒影得等几秒。',
        zhao:'下午图书馆外的人少，看一会儿校园也不错。',wen:'红砖步桥底下，路过的人说话会有回声。',
        xu:'再绕半圈我就收工。你来散步？',lan:'从坡上能看见云往哪边走。',
        song:'先猜一猜。哪条路能同时看见水和湖心岛？',qiao:'我在找块平整的木头，能做一只小音箱。',
      };
      history.push({role:'assistant',content:replies[character.id]||character.bio});draw();
      dialogueButtonsForReply();
    },'echo-primary');
    const askRoute=button('问附近的路',()=>{
      history.push({role:'assistant',content:PLACE[character.place].hint});draw();
      dialogueButtonsForReply();
    });
    const work={an:['archive','追踪录音机'],lu:['lake','追踪湖畔采样点'],ran:['stadium','追踪操场采样点'],gu:['workshop','追踪巡检车']};
    const help=work[character.id];
    const waypoint=help&&button(help[1],()=>game.markHub(help[0]));
    const actions=[greet,askRoute,waypoint,bye].filter(Boolean);
    p.append(log,row(...actions));
    dialogueButtons(p,actions,{numbered:true});
    function dialogueButtonsForReply() {
      dialogueButtons(p,[bye,askRoute,waypoint,greet].filter(Boolean),{numbered:true,numberButtons:actions});
      bye.focus();
    }
    if(!state.ai) return;
    const ask=entry('textarea',800);
    ask.placeholder='想和 '+character.name+' 聊什么？';
    const send=action('发送',async()=>{
      await ready();
      if(!ask.value.trim()) throw Error('先写下想聊的话');
      const text=ask.value,stamp=view;
      const recent=history.slice(-4);
      history.push({role:'user',content:text});draw();
      convey(character.name+' 正在回复…');
      try {
        const result=await api('ai',{method:'POST',data:{action:'npc',npc:character.id,text,recent}});
        history.push({role:'assistant',content:result.answer});
        if(view===stamp) {ask.value='';draw();convey('');}
      } catch(error) {
        if(history.at(-1)?.role==='user'&&history.at(-1)?.content===text) history.pop();
        if(view===stamp) draw();
        throw error;
      }
    },'echo-primary');
    const composer=row(field('对 '+character.name+' 说',ask),send);
    composer.classList.add('echo-npc-composer');
    p.append(composer);
  }
  // 把当前机位拍成一张卡片：上面是画面，下面是地点、季节、天气和时间
  function makePoster(shot) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const W = 1080, H = 1350;
        const canvas = document.createElement('canvas');
        canvas.width = W; canvas.height = H;
        const x = canvas.getContext('2d');
        x.fillStyle = '#fff9ef'; x.fillRect(0, 0, W, H);
        const scale = Math.max(W / img.width, 1080 / img.height);
        const dw = img.width * scale, dh = img.height * scale;
        x.drawImage(img, (W - dw) / 2, (1080 - dh) / 2, dw, dh);
        const fade = x.createLinearGradient(0, 690, 0, 1080);
        fade.addColorStop(0, 'rgba(255,249,239,0)');
        fade.addColorStop(1, 'rgba(255,249,239,1)');
        x.fillStyle = fade; x.fillRect(0, 690, W, 390);
        x.fillStyle = '#a74352';
        x.font = '600 26px -apple-system,"PingFang SC",sans-serif';
        x.fillText('河北工程大学 · 校园数字孪生', 64, 1178);
        x.fillStyle = '#28374c';
        x.font = '700 62px -apple-system,"PingFang SC",sans-serif';
        x.fillText(shot.place||shot.name.split(' · ')[0], 64, 1252);
        x.fillStyle = '#53647c';
        x.font = '400 26px -apple-system,"PingFang SC",sans-serif';
        x.fillText(shot.meta||'', 64, 1296);
        x.textAlign = 'right';
        x.fillStyle = '#a74352';
        x.font = '700 30px -apple-system,"PingFang SC",sans-serif';
        x.fillText('校园回声', W - 64, 1252);
        x.textAlign = 'left';
        resolve(canvas.toDataURL('image/jpeg', .86));
      };
      img.src = shot.data;
    });
  }
  function photoPreview(blob,filename,{back,message}={}) {
    const p=show('校园照片','photo-preview');
    photoUrl=URL.createObjectURL(blob);
    const image=el('img',undefined,'echo-photo-preview');
    image.src=photoUrl;image.alt='校园照片预览';
    let share;
    const file=new File([blob],filename,{type:blob.type});
    const data={files:[file]};
    if (navigator.share&&navigator.canShare?.(data)) {
      share=button('分享照片',async()=>{
        game.savePosition();
        try {
          await navigator.share(data);
          if (dialog.open&&p.isConnected) convey('已回到照片预览。');
        } catch(error) {
          if (dialog.open&&p.isConnected&&error.name!=='AbortError') convey('也可以长按图片保存或分享。');
        }
      });
    }
    // 快捷保存：手机上长按图片有的浏览器会把「存储图像」藏起来，直接给一个下载按钮最省事。
    const save=el('a','保存到设备');
    save.href=photoUrl;
    save.download=/\.\w{2,5}$/.test(filename)?filename:filename+'.jpg';
    save.className='echo-photo-save';
    const hint=[message,'点「保存到设备」，或长按图片存下原图。'].filter(Boolean).join(' ');
    if (twin.touchMode) {
      // 单栏：照片居中占满可用宽度，按钮排在下面 —— 原来左右分栏把照片挤到右边，左边一大片空。
      p.classList.add('echo-photo-preview-page');
      p.append(image,row(save,share,button('返回游戏',()=>dialog.close())),
        caption(back?'也可以回相册里挑一张。':hint));
    } else {
      // 桌面才有左右分栏：手机单栏居中，不要在 p 上开两列（会空出一半）
      const [left,right]=columns(p,'保存、分享和返回','照片预览');
      left.append(row(button('返回游戏',()=>dialog.close(),'echo-primary'),back&&button('返回相册',back),share,save),
        caption([message,'也可以长按图片保存。'].filter(Boolean).join(' ')));
      right.append(image);
    }
  }

  function photos() {
    const p=show('拍照与相册','photos');
    const [left,right]=columns(p,'打开相机','本机校园相册');
    left.append(row(button('打开校园相机',game.openPhoto)));
    left.append(caption(twin.touchMode
      ?'照片自动保存到本机校园相册，可在游戏内预览和分享。'
      :'按 P 打开相机。按下快门会下载照片，并在本机校园相册保留最近 8 张。'));
    if(twin.touchMode&&!state.photos.length) right.append(caption('拍下第一张照片后，会在这里显示。'));
    for(const shot of state.photos) {
      const img=el('img');img.alt=shot.name;img.src=shot.data;
      const bar=el('div',undefined,'echo-list');
      const a=el('a','下载照片');a.href=shot.data;a.download=shot.name+'.jpg';
      const original=twin.touchMode?button('查看 / 分享',async()=>{
        try {
          const blob=shot.id?await game.readOriginal(shot).catch(()=>null):null;
          const image=blob??await fetch(shot.data).then(response=>response.blob());
          if(dialog.open&&p.isConnected) photoPreview(image,shot.filename||shot.name+'.jpg',{back:photos});
        } catch {if(dialog.open&&p.isConnected) convey('本机相册暂时无法读取这张照片。',true);}
      }):shot.id?button('下载照片',async()=>{
        try {await game.downloadOriginal(shot);}
        catch {convey('本机相册暂时无法读取这张照片。',true);}
      }):a;
      bar.append(original,button('存成卡片',async()=>{
        const data=await makePoster(shot);
        if(!dialog.open||!p.isConnected) return;
        const filename='校园回声 · '+shot.name+'.jpg';
        if(twin.touchMode) {
          const blob=await fetch(data).then(response=>response.blob());
          if(dialog.open&&p.isConnected) photoPreview(blob,filename,{back:photos});
          return;
        }
        const link=el('a','保存卡片');link.href=data;link.download=filename;
        document.body.append(link);link.click();link.remove();
        convey('已生成分享卡片');
      }));
      if (twin.touchMode) {
        const figure=el('figure',undefined,'echo-album-shot');
        figure.append(img,el('figcaption',shot.name),bar);
        right.append(figure);
      } else right.append(img,bar);
    }
  }
  const clockText=hours=>{
    if (!Number.isFinite(hours)) return '';
    const wrapped=((hours%24)+24)%24, h=Math.floor(wrapped), m=Math.floor((wrapped-h)*60/5)*5;
    return String(h).padStart(2,'0')+':'+String(m).padStart(2,'0');
  };
  const placeIdOf=name=>PLACES.find(p=>p.name===name)?.id||state.closest.id;
  function mapSchedule() {
    const info=story.now();
    const here=el('details',undefined,'echo-now');
    here.append(el('summary','此刻'),el('p',`${info.clock} · ${info.shift} · 第 ${info.day} 天`,'echo-now-clock'));
    const byPlace=new Map();
    for(const person of info.people) {
      if(!byPlace.has(person.place)) byPlace.set(person.place,[]);
      byPlace.get(person.place).push(person);
    }
    if(byPlace.size) {
      const list=el('ul',undefined,'echo-now-list');
      for(const [place,people] of byPlace) {
        const item=el('li');
        const link=button('',()=>game.mapAction(PLACE[place],false));
        link.append(el('strong',PLACE[place].name),el('span',people.map(p=>p.name+(p.doing.startsWith('在')?p.doing:'在'+p.doing)).join('，')));
        item.append(link);
        list.append(item);
      }
      here.append(list);
    } else here.append(caption('这个点，校园里几乎没有人。'));
    const away=el('details',undefined,'echo-now');
    away.append(el('summary','不在场'));
    const absent=(info.away||[]).slice(0,6);
    if(absent.length) {
      const list=el('ul',undefined,'echo-now-list echo-now-away');
      for(const person of absent) {
        const item=el('li');
        item.append(el('strong',person.name),el('span',`${person.shiftName} · ${person.placeName}`));
        list.append(item);
      }
      away.append(list);
    } else away.append(caption('当前没有不在场的人。'));

    const upcoming=info.plans.filter(plan=>!plan.done);
    const plans=upcoming.length?el('section',undefined,'echo-now echo-map-plans'):null;
    if(plans) {
      plans.append(subhead('今天的约定'));
      for(const plan of upcoming) {
        const line=button('',()=>game.mapAction(PLACE[plan.place],false),'echo-plan');
        line.append(el('strong',`${clockText(plan.from)} · ${plan.title}`),el('span',plan.placeName,'echo-caption'));
        plans.append(line);
      }
      if(info.conflict) plans.append(el('p','两件事撞在一起了，只能去一个。','echo-now-warn'));
    }
    return {here,away,plans};
  }
  function quiz() {
    const answer=PLACES[Math.floor(Math.random()*PLACES.length)];
    go(answer);
    const p=show('猜猜这是哪里','quiz');
    p.append(caption('看看窗后的校园，选出你脚下的位置。'));
    for(const place of PLACES) p.append(button(place.name,()=>{
      if(place!==answer) {convey('再看一下周围的建筑和道路');return;}
      convey('答对了。这里是 '+answer.name+'。');p.append(button('再猜一个',quiz));
    },'echo-list-item'));
  }
  function completed(title,text,at,unpublished=false) {
    const p=show(title,'completed');
    p.append(el('p',text,'echo-story'),row(button('继续探索',()=>dialog.close(),'echo-primary'),
      at&&button('在这里放块留言板',()=>editBoard(undefined,at.id)),
      unpublished&&button('返回编辑并发布',editRoute)));
  }
  // ---------------- 剧情 ----------------
  const statBar=(label,value,max=100)=>{
    const bar=el('div',undefined,'echo-stat');
    const fill=el('i');fill.style.width=Math.round(clampPercent(value,max))+'%';
    bar.append(el('span',label),fill,el('b',max===100?String(Math.round(value)):value+' / '+max));
    return bar;
  };
  const clampPercent=(v,max)=>Math.max(0,Math.min(100,(v/max)*100));
  const countdown=ms=>{
    const left=Math.max(0,Math.ceil(ms/1000));
    return String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');
  };
  function developingStoryPage(d) {
    const p=show('主线 · 显影','story');
    document.getElementById('echo-dialog-title').textContent='主线 · 显影';
    const [left,right]=columns(p,'当前剧情','照片和结局');
    left.append(el('h3',d.ending?'已完成 · '+d.ending.title:d.title||'那一卷还在吗','echo-title'),
      caption([d.date,d.route?.name??'序章'].filter(Boolean).join(' · ')));
    if(d.goal) {
      left.append(caption(d.goal.objective),
        row(button('回到剧情',()=>dialog.close(),'echo-primary'),
          button(d.goal.arrival?'跳转到下一章地点':'前往当前任务',game.jumpToDeveloping)));
    } else if(d.ending) {
      left.append(caption(d.ending.text),row(
        button('从序章选另一条线',game.restartDeveloping,'echo-primary'),
        button('回到校园',()=>dialog.close())));
    } else {
      left.append(caption(d.started?'主线进度已保留。':'去精工湖找程野，翻开那卷没拍完的胶片。'),
        row(button(d.started?'继续《显影》':'开始《显影》',game.openDeveloping,'echo-primary')));
    }
    if(d.started&&!d.ending) left.append(row(button('从序章重走',()=>{
      if(window.confirm('要从头体验《显影》吗？当前路线的章节进度将重置。')) game.restartDeveloping();
    })));
    const legacy=el('section',undefined,'echo-task-card');
    legacy.append(subhead('支线 · 旧磁带'),
      caption('从南门报到开始，调查随身听和旧广播的来历。'),
      row(button('查看旧磁带任务',()=>storyPage(true))));
    right.append(legacy);
    if(d.endings.length) {
      right.append(subhead('已解锁结局'),row(...d.endings.map(ending=>el('span',ending.title,'echo-badge'))));
    }
    if(d.photos.length) {
      right.append(subhead('这卷胶片'));
      const gallery=el('div',undefined,'echo-developing-photos');
      right.append(gallery);
      for(const photo of d.photos) {
        const shot=el('figure');
        shot.append(el('figcaption',photo.label+' · '+photo.date));
        gallery.append(shot);
        void game.readOriginal(photo).then(blob=>{
          if(!blob||!shot.isConnected) return;
          const url=URL.createObjectURL(blob), img=el('img');
          img.alt=photo.label;
          for(const event of ['load','error']) img.addEventListener(event,()=>URL.revokeObjectURL(url),{once:true});
          img.src=url;
          shot.prepend(img);
        }).catch(()=>{});
      }
    }
  }

  function storyPage(legacy=false) {
    if(!legacy) return developingStoryPage(game.developingPage());
    const p=show('支线 · 旧磁带','story');
    document.getElementById('echo-dialog-title').textContent='支线 · 旧磁带';
    const [left,right]=columns(p,'旧磁带剧情','校园委托与档案');
    const d=story.page();
    left.append(row(button('返回主线《显影》',()=>storyPage())));
    left.append(el('p',d.chapter.no+' · '+d.chapter.title,'echo-kicker'),
      el('h3',d.finished?'旧磁带已完成':(d.quest?.title||'还站在校门口'),'echo-title'),
      caption(d.finished?'广播已经结束。可以继续探索、接支线或刷新骑行纪录。':(d.quest?.summary||'跟着老周，从南门开始。')));

    if(!pause()) {
      const work=state.fieldwork;
      const panel=el('section',undefined,'echo-task-card');
      const recordings=Number(work.lake||false)+Number(work.stadium||false);
      const recordTarget=!work.recording||recordings===2?'archive':!work.lake?'lake':'stadium';
      const deliverTarget=state.utility?'delivery':'workshop';
      panel.append(subhead('校园委托'),
        caption(work.archiveDone?'校园声音档案 · 已归档':`校园声音档案 · ${recordings}/2 处录音`),
        caption(work.deliveryDone?'工坊补给 · 已签收':'工坊补给 · 借巡检车把器材送到图书馆'),
        row(!work.archiveDone&&button(HUBS[recordTarget].label,()=>game.markHub(recordTarget)),
          !work.deliveryDone&&button(HUBS[deliverTarget].label,()=>game.markHub(deliverTarget))));
      right.append(panel);
    }
    const stats=el('div',undefined,'echo-stats');
    stats.append(statBar('体力',d.stats.stamina),statBar('心情',d.stats.mood),statBar('声望',d.stats.rep));
    const extra=el('div',undefined,'echo-stats-note');
    const completed=d.progress.reduce((n,c)=>n+c.done,0);
    const heard=d.fragments.filter(f=>f.got).length;
    extra.textContent=`回声档案 ${heard} / ${d.fragments.length} · 学分 ${d.stats.credits} · 旧磁带 ${completed} / ${d.mainTotal}`;
    if (!twin.touchMode) left.append(stats,extra);

    if(!d.quest&&!d.finished) {
      left.append(caption('序章会带你认识门卫老周、校史社的赵知夏，还有那台还能响的旧随身听。'),
        button('开始报到',game.beginStory,'echo-primary'));
    }
    const goal=game.legacyGoal();
    if (goal) {
      const current=el('section',undefined,'echo-task-card');
      current.append(el('p',goal.side?'校园委托':'旧磁带当前任务','echo-kicker'),
        el('h3',story.hud().objective));
      if(!pause()) current.append(row(
        game.canWaitForStars()&&button('在坡上等到晴夜',()=>game.waitForStars()),
        goal.step.t==='mission' ? button('前往挑战',()=>{game.trackLegacy();startMission(goal.step.kind);},'echo-primary') :
          button('前往任务地标',game.travelToTask,'echo-primary'),
        button('追踪旧磁带',()=>{game.trackLegacy();dialog.close();}),
        d.tracking==='side'&&d.quest&&button('切回旧磁带章节',()=>{game.trackLegacy();story.track('main');storyPage(true);})
      ));
      left.append(current);
    }
    if (twin.touchMode) left.append(stats,extra);
    if(d.quest) {
      left.append(subhead('支线章节进度'));
      const list=el('ol',undefined,'echo-steps');
      d.quest.steps.forEach((step,index)=>{
        const item=el('li',step.text);
        if(index<d.stepIndex) item.classList.add('done');
        if(index===d.stepIndex) item.classList.add('now');
        list.append(item);
      });
      left.append(list);
    }
    if(d.eventTasks.length) {
      right.append(subhead('临时任务'));
      for(const t of d.eventTasks) right.append(el('p',`${t.title} · 剩 ${countdown(t.until-Date.now())}`, 'echo-caption'));
    }

    right.append(subhead('回声与称号'));
    const badges=el('div',undefined,'echo-badges');
    if(!d.badges.length) badges.append(el('span','还没有称号','echo-tag locked'));
    for(const b of d.badges) badges.append(el('span',b,'echo-badge'));
    right.append(badges);
    if(d.ending) right.append(subhead('结局 · '+d.ending.title),caption(d.ending.text));
    const book=el('details',undefined,'echo-evidence-log');
    book.append(el('summary',`回声档案 · ${heard} / ${d.fragments.length}`));
    d.fragments.forEach((frag,index)=>{
      const no=String(index+1).padStart(2,'0');
      if(frag.got) book.append(el('strong',no+' · '+frag.title),caption(frag.text));
      else book.append(el('strong',no+' · 未收录'),caption(frag.where+' · 去那儿待一会儿'));
    });
    book.append(caption(`把 ${ARCHIVE_ECHOES} 段回声收进档案、完成 4 条支线，才能把母带留在校史社做成常设展。`));
    right.append(book);
    const shelf=el('div',undefined,'echo-achievements');
    for(const a of d.achievements) {
      const chip=el('span',a.title,'echo-ach'+(a.got?' got':''));
      chip.title=a.note;
      shelf.append(chip);
    }
    right.append(shelf);

    if(d.puzzles.length) {
      const notes=el('details',undefined,'echo-evidence-log');
      notes.append(el('summary',`线索笔记 · ${d.puzzles.length}`));
      for(const clue of d.puzzles) notes.append(subhead(clue.label),caption(clue.evidence.join(' ')));
      right.append(notes);
    }
    if(Object.keys(d.inventory).length) {
      const collected=el('details',undefined,'echo-evidence-log');
      collected.append(el('summary','收集的物件'),
        caption(Object.entries(d.inventory).map(([item,count])=>item+' × '+count).join(' · ')));
      right.append(collected);
    }

    const side=el('div',undefined,'echo-story-side');
    right.append(subhead('支线'));
    const visible=d.side.filter(item=>item.state!=='locked');
    const locked=d.side.length-visible.length;
    for(const item of (visible.length?visible:d.side.slice(0,2))) {
      const card=el('section',undefined,'echo-story-card');
      card.append(el('strong',item.title,''),caption(`${item.giver} · ${item.summary}`));
      if(item.state==='done') card.append(el('span','已完成','echo-tag done'));
      else if(item.state==='doing') {
        const step=item.steps[item.step];
        card.append(el('span','进行中','echo-tag'),caption(step?.text||''));
        if(d.tracking!=='side') card.append(button('追踪支线',()=>{story.track('side');game.trackLegacy();storyPage(true);}));
      } else if(item.state==='open'||item.state==='paused') {
        card.append(button(item.state==='paused'?'继续这条支线':'接下这条支线',()=>{
          if(story.acceptSide(item.id)) {game.trackLegacy();storyPage(true);}
        }));
      } else {
        card.append(el('span','后续章节开放','echo-tag locked'));
      }
      side.append(card);
    }
    right.append(side);
    if(locked) right.append(caption(visible.length?`还有 ${locked} 条支线，随章节推进解锁。`:`共 ${d.side.length} 条支线，随章节推进解锁。`));

    right.append(subhead('章节进度'));
    const line=el('div',undefined,'echo-timeline');
    for(const c of d.progress) {
      const row=el('div',undefined,'echo-timeline-row'+(c.state==='current'?' now':'')+(c.state==='done'?' done':''));
      row.append(el('span',c.no,'echo-timeline-no'),el('strong',c.title),el('b',c.done+' / '+c.total,'echo-timeline-count'));
      line.append(row);
    }
    right.append(line);

    if(d.log.length) {
      right.append(subhead('最近发生'));
      const log=el('ul',undefined,'echo-log');
      for(const item of d.log.slice(0,6)) log.append(el('li',item.text));
      right.append(log);
    }

    right.append(subhead('存档'));
    right.append(row(button('关闭',()=>dialog.close()),button('重走旧磁带',()=>{
      if(window.confirm('清掉旧磁带进度，从报到日重新开始？')) story.reset();
    })));
    right.append(caption('故事、人物与事件均为虚构，用于校园导览互动，不影射真实院系、师生或事件。'));
  }

  function storyScene(title,lines,onDone) {
    const p=show('对话','scene');
    p.classList.add('echo-scene');
    let index=0,fired=false;
    const done=()=>{
      if(fired) return;
      fired=true;
      if(dialog.open) dialog.close();
      onDone?.();
    };
    const identity=el('div',undefined,'echo-speaker');
    const badge=el('span',undefined,'echo-speaker-mark');
    badge.innerHTML=icon('chat');
    const speaker=el('p','','echo-scene-speaker');
    identity.append(badge,speaker);
    const text=el('p','','echo-scene-text');
    const hint=el('p','','echo-scene-hint');
    const nextLabel=el('span','下一步');
    const next=button('',()=>{
      if(fired) return;
      index++;
      if(index>=lines.length) return done();
      render();
    },'echo-primary');
    const previous=button(twin.touchMode?'上句':'上一步',()=>{
      if(fired||index===0) return;
      index--;
      render();
      if(index===0) next.focus();
    });
    next.append(nextLabel);
    const skip=button(twin.touchMode?'跳过':'跳过对话',done);
    const shortcuts={KeyF:next,KeyG:previous,KeyH:skip};
    if(!twin.touchMode) for(const [code,control] of Object.entries(shortcuts)) {
      const key=code.slice(3);
      const badge=el('kbd',key);
      badge.setAttribute('aria-hidden','true');
      control.prepend(badge,' ');
      control.setAttribute('aria-keyshortcuts',key);
    }
    const render=()=>{
      const line=lines[index]||{who:'sys',text:'……'};
      speaker.textContent=SPEAKERS[line.who]||line.who||title;
      text.textContent=line.text||'';
      hint.textContent=(index+1)+' / '+lines.length;
      nextLabel.textContent=index+1>=lines.length?'结束':twin.touchMode?'下句':'下一步';
      speaker.classList.toggle('is-you',line.who==='you');
      previous.disabled=index===0;
      contents.scrollTop=0;
    };
    const footer=el('div',undefined,'echo-dialogue-footer');
    footer.append(hint,row(previous,skip,next));
    p.append(identity,text,footer);
    dialogueKey=code=>{
      const control=shortcuts[code];
      if(!control) return false;
      if(!control.disabled) control.click();
      return true;
    };
    render();
    next.focus();
  }

  function storyChoice(prompt,options,onPick) {
    const p=show('剧情对话','choice');
    let picked=false;
    const choices=[];
    p.append(el('p',prompt,'echo-story'));
    for(const option of options) {
      const node=button('',()=>{
        if(picked||option.locked) return;
        picked=true;
        dialog.close();
        onPick(option);
      },'echo-choice');
      node.append(el('span',option.label));
      node.disabled=Boolean(option.locked);
      if(option.note) node.append(el('small',option.note));
      p.append(node);choices.push(node);
    }
    dialogueButtons(p,choices,{numbered:true});
  }

  function storyPuzzle(st,onDone) {
    const p=show(st.label,'puzzle');
    p.append(el('p',st.text,'echo-story'));
    const evidence=el('ul',undefined,'echo-evidence');
    evidence.append(...st.evidence.map(line=>el('li',line)));
    const steps=el('ol',undefined,'echo-puzzle-steps');
    const feedback=el('p','根据信息按顺序操作。','echo-caption');
    feedback.setAttribute('role','status');
    const options=el('div',undefined,'echo-puzzle-options');
    let index=0,misses=0;
    const choices=st.options.map((name,i)=>button(name,()=>{
      if(index>=st.answer.length) return;
      if(i!==st.answer[index]) {
        misses++;
        feedback.textContent=misses>=2?'提示：这一步要先「'+st.options[st.answer[index]]+'」。':'顺序对不上。保留已完成的步骤，再看看线索。';
        return;
      }
      const stage=steps.children[index++];
      stage.textContent=name;
      stage.classList.add('done');
      choices[i].disabled=true;
      misses=0;
      if(index===st.answer.length) {
        feedback.textContent='顺序正确。已写入线索笔记。';
        const done=button('收起笔记，继续',()=>{dialog.close();onDone();},'echo-primary');
        p.append(done);
        dialogueButtons(p,[done],{numbered:true,numberButtons:[...choices,done]});
        done.focus();
      } else feedback.textContent='正确，继续下一步。';
    }));
    for(let i=0;i<st.answer.length;i++) steps.append(el('li','待完成'));
    options.append(...choices);
    p.append(evidence,steps,options,feedback);
    dialogueButtons(p,choices,{numbered:true});
  }

  function storyBroadcast(st,onDone) {
    const p=show(st.label,'broadcast');
    let index=0,finished=false;
    const transcript=el('p',st.segments[0],'echo-scene-text');
    const count=el('p',`1 / ${st.segments.length}`,'echo-caption');
    transcript.setAttribute('aria-live','polite');
    const next=button('下一段',()=>{
      if(finished) return;
      if(index+1===st.segments.length) {
        finished=true;
        dialog.close();onDone();return;
      }
      transcript.textContent=st.segments[++index];
      count.textContent=`${index+1} / ${st.segments.length}`;
      if(index+1===st.segments.length) next.textContent='听完，继续';
    },'echo-primary');
    p.append(el('p','旧校园广播 · 录音转写','echo-kicker'),transcript,count,row(next));
    dialogueButtons(p,[next]);
    next.focus();
  }

  function storyEnding(ending) {
    const p=show(ending.title,'ending');
    p.append(el('p','结局','echo-kicker'),el('h3',ending.title,'echo-title'),
      el('p',ending.text,'echo-story'),
      el('p','称号 · '+ending.badge,'echo-badge'),
      row(button('继续留在校园',()=>dialog.close(),'echo-primary'),button('打开剧情档案',()=>storyPage())));
  }

  function shareMenu() {
    const p=show('分享校园回声','share');
    const url='https://twin.suyu.ink/model-v2/';
    p.append(copyLink(url,'校园回声正式版链接'));
    if(navigator.share) p.append(button('系统分享',async()=>{
      try {await navigator.share({title:'校园回声 · 河北工程大学',url});}
      catch(error) {if(error.name!=='AbortError') convey('可以复制链接分享');}
    },'echo-primary'));
    if(/MicroMessenger/i.test(navigator.userAgent)) p.append(caption('也可以点微信右上角的「···」转发。'));
  }
  const views={legacyStory:()=>storyPage(true),developing:()=>developingStoryPage(game.developingPage()),bag:fishBag,status:statusPage,pause:pauseMenu,share:shareMenu,mine,time:timeMenu,explore,story:storyPage,survival,codex:()=>codexPage(),create,journal,partner};
  tabs.addEventListener('click',event=>{
    const tab=event.target.closest('[data-panel]');
    if(tab) views[tab.dataset.panel]?.();
  });
  return {open:kind=>views[kind]?.(),handleDialogueKey:code=>dialogueKey?.(code),closeKey:()=>closeKey,setCloseKey:key=>{closeKey=key;},dispatch,completed,fork,route,board,npc,pet,fish,activeAnimal:()=>dialog.open&&dialog.dataset.view==='animal'?animalTarget:null,activeNpc:()=>dialog.open&&dialog.dataset.view==='npc'?npcTarget:null,endFishing:()=>exitFishing?.(),animal,placeDetails,photoPreview,offlineNotice,toggleLamp:game.lamp,storyScene,storyChoice,storyPuzzle,storyBroadcast,storyEnding,challengeEnd};
}
