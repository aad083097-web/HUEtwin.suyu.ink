import { PLACES, PLACE, KINDS } from './world.mjs';
import { activities, fishingRound, lakeBank } from './life.js';
import { SPEAKERS } from './story-data.js';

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
const placeAliases={
  gate:'校门 南校门 出入口',
  library:'图书 馆 自习 看书 借书',
  lake:'湖 湖边 湖岸 水边',
  j01:'教学楼 教室 上课 01 一号楼',
  stadium:'体育 运动 操场 跑步 体育场',
  hill:'山坡 坡 草坡',
};
const searchKey=value=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const date=(value)=>new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',timeZone:'Asia/Shanghai'}).format(value);

export function createMenus(game) {
  const {state,dialog,world,api,sync,resync,say,go,selectMode,startMission,startRoute,stopMission,persist,updateClimate,twin,life,story}=game;
  const contents=document.getElementById('echo-content');
  const close=document.getElementById('echo-close');
  const note=el('p','','echo-form-status');note.setAttribute('role','status');
  let pane;
  let view=0;
  const npcHistory=new Map();
  const convey=(text,isError=false)=>{
    if(!dialog.open) {say(text);return;}
    note.textContent=text;note.classList.toggle('error',isError);
  };
  const action=(title,fn,cls)=>{
    const node=button(title,async()=>{
      node.disabled=true;
      try {await fn(node);}
      catch(error) {convey(error.message||'操作未完成，请再试一次',true);}
      finally {node.disabled=false;}
    },cls);
    return node;
  };
  const row=(...nodes)=>{
    const node=el('div',undefined,'echo-row');node.append(...nodes.filter(Boolean));return node;
  };
  const subhead=(s)=>el('h3',s);
  const caption=(s)=>el('p',s,'echo-caption');
  function show(title,kind='') {
    view++;
    note.textContent='';
    pane=el('div',undefined,'echo-pane');
    contents.replaceChildren(pane,note);
    document.getElementById('echo-dialog-title').textContent=title;
    dialog.dataset.view=kind;
    close.hidden=kind==='choice';
    document.getElementById('campus-map').close();
    twin.explore.setEnvironment(false);
    twin.walk.releaseLock();twin.walk.keys.clear();twin.walk.inputPaused=true;
    twin.walk.actorPreview=kind==='placement'||kind==='quiz';
    twin.walk.actorFishing=false;
    twin.requestRender();
    world.preview(null);
    world.fishingCast(false);
    if(!dialog.open) dialog.showModal();
    contents.scrollTop=0;
    if(close.hidden) setTimeout(()=>dialog.querySelector('.echo-choice')?.focus(),30);
    else close.focus();
    return pane;
  }
  const ready=async()=>{if(!state.visitor) await sync();};
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('cancel',event=>{if(dialog.dataset.view==='choice') event.preventDefault();});
  function placeMenu(selected=state.closest.id) {
    const node=el('select');
    for(const p of PLACES) node.add(new Option(p.name,p.id,p.id===selected,p.id===selected));
    return node;
  }
  const pause=()=>Boolean(state.quest||state.route);
  function share(item) {
    const url=new URL('./',location.href);url.searchParams.set('echo','1');
    url.searchParams.set(item.type==='route'?'trail':'board',item.id);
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
  function welcome() {
    const p=show('校园回声','welcome');
    p.append(el('p','河北工程大学 · 开放校园','echo-kicker'),el('h3','先报到，再逛校园。','echo-title'),
      caption('序章从南门开始：一台坏掉的随身听，一段没播完的广播。跟着老周和赵知夏，把十三年前的声音接上。'),
      caption(twin.walk.coarse?'用方向键移动，拖动画面看四周。靠近物件后点交互按钮。':'WASD 移动，鼠标或拖动画面转向。靠近物件后按 Q 交互。'),
      caption('左上角是当前目标；T 打开剧情页接支线、看成就；不想推主线就随便逛，开始报到后随机事件会自己找上来。'),
      row(button(story.hud().finished?'剧情档案':(story.state.started?'继续剧情':'开始报到'),()=>{
        dialog.close();
        if(story.hud().finished) storyPage();
        else if(story.state.started) story.resume();
        else story.start();
      },'echo-primary'),button('随便逛逛',()=>dialog.close())),
      row(button('试试雨夜送件',()=>startMission('rain')),button('玩法地图',()=>explore())));
    const privacy=el('a','隐私说明');privacy.href='./privacy.html';
    const browse=el('a','只想看建筑');browse.href='?view=overview';
    p.append(row(privacy,browse));
  }
  function placeDetails(place,query='') {
    const p=show(place.name,'place');
    const url=new URL('./',location.href);
    url.searchParams.set('echo','1');
    url.searchParams.set('place',place.id);
    p.append(caption(place.hint),
      row(button('在校园里前往',()=>go(place),'echo-primary'),
        button('从当前位置导航',()=>game.navigate(place)),button('返回地点目录',()=>explore(query))),
      copyLink(url.href,'地点分享链接'));
  }
  function explore(query='') {
    if(!pause()) selectMode('explore');
    const p=show('探索校园','explore');
    const list=el('div',undefined,'echo-list');
    const status=caption('');
    status.setAttribute('role','status');
    const search=entry('input',40,query);
    search.type='search';search.placeholder='如图书馆、J01、操场';search.autocomplete='off';
    const renderPlaces=()=>{
      const term=searchKey(search.value);
      const results=PLACES.filter(place=>[place.name,place.id,...placeAliases[place.id].split(' ')]
        .some(name=>searchKey(name).includes(term)));
      list.replaceChildren(...results.map(place=>{
        const name=place.name+(state.visited.has(place.id)?' · 已到访':'');
        const item=button(name,()=>placeDetails(place,search.value));
        item.disabled=pause();
        return item;
      }));
      status.textContent=results.length?'找到 '+results.length+' 个地点':'未找到地点，试试图书馆、J01 或操场。';
    };
    search.addEventListener('input',renderPlaces);
    renderPlaces();
    const map=el('div',undefined,'echo-map');
    p.append(subhead('校园地点'),field('搜索地点',search),status,list);
    if(!pause()) p.append(row(button(game.overview()?'回到第三人称':'俯视漫游',game.changeOverview),
      button('校园手账',campusLife),button('麦芽',pet),button('精工湖垂钓',fish)));
    p.append(caption('已到访 '+state.visited.size+' / '+PLACES.length+' 个地点'),map);
    game.minimap.placePins(map,place=>placeDetails(place,search.value),pause());
    if(!pause()&&game.destination()) p.append(button('结束导航',()=>{game.navigate(null);explore(search.value);}));
    if(state.route) p.append(row(button('显示下一站提示',game.routeHint),button('结束路线',()=>{stopMission('已回到探索');dialog.close();})));
    const collect=button('拾取附近材料',()=>{
      const here=state.closest;
      const pose=twin.walk.pose();
      if(Math.hypot(pose.x-here.x,pose.z-here.z)>32) return convey('靠近地点入口后可以拾取',true);
      if(state.collected.has(here.id)) return convey('这里的材料已经拾取过了');
      state.collected.add(here.id);state.resources.wood++;state.resources.parts++;persist();convey('拾取木料和零件各一份');
    });
    const challengePhoto=button('猜地点',quiz);challengePhoto.disabled=pause();
    p.append(row(collect,button('拍照 / 相册',photos),challengePhoto));
    p.append(subhead('校园故事和路线'));
    const items=[...state.boards,...state.routes].slice(0,15);
    if(!items.length) p.append(caption('还没有故事。到创造面板放一块留言板。'));
    for(const item of items) p.append(button(item.title+' · '+(item.type==='route'?'寻宝路线':PLACE[item.place].name),()=>{
      if(item.type==='route') route(item);else board(item);
    },'echo-list-item'));
  }
  function campusLife() {
    const p=show('校园手账','life');
    const {date:stamp,done}=life.today();
    const list=el('ul',undefined,'echo-daily');
    for(const [id,label] of activities) {
      const item=el('li');item.append(el('span',label),el('span',done[id]?'已完成':'待体验',done[id]?'done':undefined));list.append(item);
    }
    p.append(subhead('今天的校园生活'),caption(stamp),list,
      row(button('麦芽',pet),button('去垂钓',fish)),subhead('精工湖观察记录'));
    const collection=el('div',undefined,'echo-species');
    for(const type of life.fishTypes) {
      const record=life.data.fish[type.id];
      const card=el('section',undefined,'echo-species-card');
      card.append(el('strong',record?type.name:'尚未发现'),caption(record?type.detail:'在不同时间到湖边试试。'));
      if(record) card.append(el('small',`记录 ${record.count} 次 · 首次于${date(record.stamp)}`));
      collection.append(card);
    }
    p.append(collection);
  }
  function pet() {
    if(pause()) return;
    const p=show('麦芽','pet');
    const bond=el('p','陪伴记录 '+life.data.bond+' 天','echo-story');
    p.append(bond,caption('它在前面停下来，回头看着你。每天第一次互动会记入手账。'),
      row(button('摸摸麦芽',()=>{
        const counted=life.pet();
        dialog.close();game.playPet();
        say(counted?'麦芽摇起尾巴。今天的陪伴已记入手账。':'麦芽摇起尾巴，跟了上来。');
      },'echo-primary'),button('查看校园手账',campusLife)));
  }
  function fish() {
    if(pause()) return;
    const p=show('精工湖垂钓','fish');
    if(game.fishingRange()>24||state.bike||twin.walk.flying) {
      p.append(caption('走到精工湖南岸，停好车再抛竿。'),
        row(button('导航到精工湖南岸',()=>game.navigate(lakeBank),'echo-primary'),button('返回手账',campusLife)));
      return;
    }
    twin.walk.actorFishing=true;
    twin.requestRender();
    const meter=el('div',undefined,'echo-reel');meter.hidden=true;meter.setAttribute('aria-hidden','true');
    const band=el('i',undefined,'echo-reel-band'),marker=el('i',undefined,'echo-reel-marker');
    meter.append(band,marker);
    const status=el('p','在湖边抛竿，观察浮标和水面。','echo-story');status.setAttribute('role','status');
    const progress=el('output','准备好了吗？','echo-reel-score');
    const action=button('抛竿',()=>{},'echo-primary');
    p.append(status,meter,row(action,progress),button('查看观察记录',campusLife));
    fishingRound({panel:p,dialog,action,status,meter,marker,band,score:progress,
      castEffect:world.fishingCast,catchFish:()=>{
        const caught=life.catchFish(twin.time.hours);
        story?.notify('fish',caught);
        return caught;
      }});
  }
  function survival() {
    const p=show('挑战','survival');
    if(state.quest) {
      p.append(subhead(state.quest.name),caption('完成当前目标后会自动指向下一站。打开菜单期间暂停计时。'),
        row(!state.quest.race&&button(state.quest.lit?'关闭手电':'开启手电',()=>{game.lamp();survival();}),button('结束本局',()=>{stopMission('已回到探索');dialog.close();})));
      if(!state.quest.race) p.append(button('用零件修手电',()=>{
        if(!state.resources.parts) return convey('去探索地点拾取零件，或在任务里领补给。',true);
        if(state.quest.battery>=100) return convey('手电电量已满');
        state.resources.parts--;state.quest.battery=Math.min(100,state.quest.battery+30);persist();
        convey('已用一份零件恢复手电电量');
      }));
    } else {
      p.append(subhead('雨夜送件'),caption('借车、读路标、选一条路，到 J01 取件，再把包裹送到图书馆。'),
        button('开始雨夜送件',()=>startMission('rain'),'echo-primary'));
      p.append(subhead('雪夜送件'),caption('在校园雪景中完成同一条接力。手电和体力仍会消耗。'),
        button('开始雪夜送件',()=>startMission('snow')));
      p.append(subhead('校园计时骑行'),caption(state.best?'个人最好纪录 '+Math.floor(state.best/60)+' 分 '+state.best%60+' 秒。':'骑过图书馆、精工湖和 J01，留下自己的最快成绩。'),
        button('开始计时骑行',()=>startMission('race')));
    }
  }
  function fork() {
    const p=show('精工湖路标','fork');
    p.append(caption('前面有两条能到 J01 的路。选好以后，地图会指向对应的检查点。'),
      subhead('樱花大道近路'),caption('直奔 J01，经过一段较暗的校园小路。'),
      button('走近路',()=>game.fork('shortcut'),'echo-primary'),
      subhead('绕有路灯的大路'),caption('多骑一段路，在亮灯的路口可以补充电量和体力。'),
      button('走有灯的路',()=>game.fork('lit')));
  }
  function create() {
    const p=show('创造','create');
    if(!pause()) selectMode('create');
    p.append(caption('把道具放进校园，或做一条可以分享的寻宝路线。'),
      button('摆放留言板或道具',()=>editBoard(),'echo-primary'),
      button('制作三站寻宝路线',()=>editRoute()),
      caption('材料袋 · 木料 '+state.resources.wood+' · 零件 '+state.resources.parts+'。摆放长椅、营灯或宝箱需要材料。'));
    if(!state.visitor) return;
    const own=[...state.boards,...state.routes].filter(item=>item.owner===state.visitor.id);
    p.append(subhead('我的公开作品'));
    if(!own.length) p.append(caption('发布后的板子和路线会显示在这里。'));
    for(const item of own) p.append(button(item.title,()=>item.type==='board'?board(item):route(item),'echo-list-item'));
  }
  function editBoard(existing,locationId=state.closest.id,initial='') {
    const p=show(existing?'编辑摆放':'摆放道具','placement');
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
    p.append(row(field('地点',where),field('道具',kind)),field('标题',title),field('留言',body),
      field('朝向',turn),row(step('向西',-1,0),step('向北',0,-1),step('向南',0,1),step('向东',1,0)),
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
    p.append(caption(PLACE[item.place].name+' · '+KINDS[item.kind]+(item.author?' · '+item.author:'')),el('p',item.text,'echo-story'));
    if(item.id==='intro') return;
    if(!pause()) p.append(button('到留言板旁',()=>go({...PLACE[item.place],x:item.x,z:item.z+4})));
    p.append(shareField(item));
    if(state.visitor?.id===item.owner) p.append(row(button('编辑',()=>editBoard(item)),remove(item,create)));
    appendReplies(p,item).catch(error=>convey(error.message,true));
  }
  function route(item) {
    const p=show(item.title,'route');
    p.append(caption('三站寻宝'+(item.author?' · '+item.author:'')),el('p',item.clues[0],'echo-story'),
      button('开始探索路线',()=>startRoute(item),'echo-primary'),shareField(item));
    if(state.visitor?.id===item.owner) p.append(remove(item,create));
    appendReplies(p,item).catch(error=>convey(error.message,true));
  }
  function editRoute() {
    const p=show('制作寻宝路线','route-editor');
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
    p.append(field('想做怎样的寻宝',prompt),action('让 AI 起草路线',async()=>{
      await ready();const stamp=view;
      convey('搭档正在起草，可以等一会儿…');
      const {draft}=await api('ai',{method:'POST',data:{action:'route',text:prompt.value}});
      if(view!==stamp) return;
      setDraft(draft);convey('草稿已写好。检查每站地点和线索后再发布。');
    }),field('路线标题',title));
    for(let i=0;i<3;i++) p.append(row(field('第 '+(i+1)+' 站',stops[i]),field('线索',clues[i])));
    const draft=()=>({title:title.value,ending:ending.value,stops:stops.map(e=>e.value),clues:clues.map(e=>e.value)});
    const walkDraft=()=>{
      const q=draft();
      if(new Set(q.stops).size!==3||q.clues.some(c=>!c.trim())) return convey('先选三个不同地点并填好线索',true);
      state.routeDraft=q;persist();
      startRoute({...q,title:q.title||'未发布的路线',unpublished:true});
    };
    p.append(field('终点留言',ending),row(button('试玩草稿',walkDraft),action('发布路线',async()=>{
      await ready();const result=await api('routes',{method:'POST',data:draft()});
      state.routeDraft=null;persist();await sync();route(result.item);
    },'echo-primary')));
  }
  function journal() {
    const p=show('我的地点日记','journal');
    p.append(caption('日记只显示在你的账号里。也可以在某个地点放一封未来信。'),
      row(button('写新日记',()=>writeJournal(),'echo-primary'),button('写未来信',()=>writeJournal('',true))),
      row(button('换设备继续',()=>transfer())));
    if(!state.journal.length) p.append(caption('还没有记录。先把今天的一小段留在这里。'));
    for(const item of state.journal) p.append(button(item.title+' · '+PLACE[item.place].name+(item.unlock>Date.now()?' · '+date(item.unlock)+'开启':''),()=>readJournal(item),'echo-list-item'));
  }
  function transfer() {
    const p=show('换设备继续','transfer');
    const out=el('p','','echo-story');
    const code=entry('input',6);
    code.placeholder='六位码';
    code.setAttribute('autocapitalize','characters');
    p.append(caption('换手机、换浏览器的时候用它把游客身份带过去。存档码只管身份，不含日记内容，24 小时内有效，用一次就作废。'),
      row(action('生成存档码',async()=>{
        try{
          const result=await api('transfer',{method:'POST',data:{action:'create'}});
          out.textContent='这台设备的存档码：'+result.code+'（24 小时内有效，用过一次就失效）';
          if(!out.isConnected) p.prepend(out);
        }catch(error){convey(error.message);}
      },'echo-primary')),
      row(field('已有存档码',code),action('认领',async()=>{
        try{
          await api('transfer',{method:'POST',data:{action:'claim',code:code.value}});
          out.textContent='已经换到这台设备，正在重新读取记录…';
          if(!out.isConnected) p.prepend(out);
          await resync();
          journal();
        }catch(error){convey(error.message);}
      })));
  }
  function writeJournal(initial='',capsule=false) {
    const p=show(capsule?'给未来的自己':'写日记','journal-editor');
    const place=placeMenu();
    const title=entry('input',34);title.placeholder=capsule?'这封信的名字':'今天这一段的标题';
    const body=entry('textarea',900,initial);body.placeholder='今天在这里发生了什么？';
    const when=el('input');when.type='date';
    p.append(row(field('地点',place),field('标题',title)),field('正文',body));
    if(capsule) p.append(field('开启日期',when));
    p.append(row(action('请 AI 整理原话',async()=>{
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
    p.append(caption(PLACE[item.place].name+' · '+date(item.date)));
    if(item.unlock>Date.now()) {
      p.append(el('p','这封信在 '+date(item.unlock)+' 开启。'),remove(item,journal));return;
    }
    p.append(el('p',item.text,'echo-story'));
    if(!pause()) p.append(button('回到写下这一刻的地方',()=>{
      const where={...PLACE[item.place],...item.pose};
      if(!world.canPlace(where.x,where.z)) go(PLACE[item.place]);else go(where);
      updateClimate({season:item.season,weather:item.weather,hours:item.hours});
    }));
    const pick=entry('textarea',360);pick.placeholder='粘贴你愿意公开的一句话';
    p.append(field('只分享选中的片段',pick),row(button('用这一句做故事板',()=>{
      if(!pick.value.trim()) return convey('先填一句愿意分享的话',true);
      editBoard(undefined,item.place,pick.value);
    }),remove(item,journal)));
  }
  function partner() {
    const p=show('同行搭档','partner');
    p.append(caption('我们在 '+state.closest.name+'。你可以聊一会儿，也可以只说给搭档听。'));
    if(state.provider==='aliyun') p.append(caption('AI 生成 · 阿里云百炼。内容为虚构角色即兴回复，不代表学校或真实同学。'));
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
    p.append(log,field('你想说的话',talk),check,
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
            if(m) p.append(button('查看这次带入的记忆 · '+date(m.date),()=>readJournal(m),'echo-list-item'));
          }
        } catch(error) {
          const index=state.conversation.findLastIndex(line=>line.role==='user'&&line.content===original);
          if(index>=0) state.conversation.splice(index,1);
          if(stamp===view) draw();
          throw error;
        }
      },'echo-primary'),button('整理成日记',()=>writeJournal(talk.value||state.conversation.filter(m=>m.role==='user').slice(-2).map(m=>m.content).join('\n')))));
  }
  function npc(character) {
    const p=show('和 '+character.name+' 对话','npc');
    p.append(caption(character.job+' · '+PLACE[character.place].name));
    if(state.provider==='aliyun') p.append(caption('AI 生成 · 阿里云百炼。内容为虚构角色即兴回复，不代表学校或真实同学。'));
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
    const ask=entry('textarea',800);
    ask.placeholder='想和 '+character.name+' 聊什么？';
    p.append(log,field('对 '+character.name+' 说',ask),action('发送',async()=>{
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
    },'echo-primary'));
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
        x.fillStyle = '#0a0f17'; x.fillRect(0, 0, W, H);
        const scale = Math.max(W / img.width, 1080 / img.height);
        const dw = img.width * scale, dh = img.height * scale;
        x.drawImage(img, (W - dw) / 2, (1080 - dh) / 2, dw, dh);
        const fade = x.createLinearGradient(0, 690, 0, 1080);
        fade.addColorStop(0, 'rgba(10,15,23,0)');
        fade.addColorStop(1, 'rgba(10,15,23,.94)');
        x.fillStyle = fade; x.fillRect(0, 690, W, 390);
        x.fillStyle = '#4fc3ff';
        x.font = '600 26px -apple-system,"PingFang SC",sans-serif';
        x.fillText('河北工程大学 · 校园数字孪生', 64, 1178);
        x.fillStyle = '#ffffff';
        x.font = '700 62px -apple-system,"PingFang SC",sans-serif';
        x.fillText(shot.place||shot.name.split(' · ')[0], 64, 1252);
        x.fillStyle = '#9fb4c9';
        x.font = '400 26px -apple-system,"PingFang SC",sans-serif';
        x.fillText(shot.meta||'', 64, 1296);
        x.textAlign = 'right';
        x.fillStyle = '#4fc3ff';
        x.font = '700 30px -apple-system,"PingFang SC",sans-serif';
        x.fillText('校园回声', W - 64, 1252);
        x.textAlign = 'left';
        resolve(canvas.toDataURL('image/jpeg', .86));
      };
      img.src = shot.data;
    });
  }
  function photos() {
    const p=show('拍照与相册','photos');
    const choose=el('select');
    for(const [key,value] of Object.entries({spring:'春',summer:'夏',autumn:'秋',winter:'冬'})) choose.add(new Option(value,key,key===twin.season.key,key===twin.season.key));
    choose.disabled=pause();
    choose.addEventListener('change',()=>updateClimate({season:choose.value,weather:choose.value==='winter'?'snowy':'clear'}));
    p.append(row(field('选择季节',choose),button('拍下当前机位',()=>{
      const canvas=document.createElement('canvas');
      canvas.width=960;canvas.height=Math.round(960*twin.renderer.domElement.height/twin.renderer.domElement.width);
      twin.renderer.render(twin.scene,twin.echo?.viewCamera()||twin.camera);
      canvas.getContext('2d').drawImage(twin.renderer.domElement,0,0,canvas.width,canvas.height);
      const seasonText=choose.options[choose.selectedIndex].text;
      state.photos.unshift({
        name:state.closest.name+' · '+seasonText,
        place:state.closest.name,
        meta:`${seasonText}季 · ${twin.weather.label} · ${twin.time.label}`,
        data:canvas.toDataURL('image/jpeg',.8),
      });
      state.photos=state.photos.slice(0,8);persist();photos();
    })));
    p.append(caption('在同一机位切换四季，照片存在当前设备。「存成卡片」会合成一张带地点和天气的图，适合发朋友圈。'));
    for(const shot of state.photos) {
      const img=el('img');img.alt=shot.name;img.src=shot.data;
      const bar=el('div',undefined,'echo-list');
      const a=el('a','下载原图');a.href=shot.data;a.download=shot.name+'.jpg';
      bar.append(a,button('存成卡片',async()=>{
        const data=await makePoster(shot);
        const link=el('a','保存卡片');link.href=data;link.download='校园回声 · '+shot.name+'.jpg';
        document.body.append(link);link.click();link.remove();
        convey('已生成分享卡片');
      }));
      p.append(img,bar);
    }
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
  function storyPage() {
    const p=show('剧情','story');
    const d=story.page();
    p.append(el('p',d.chapter.no+' · '+d.chapter.title,'echo-kicker'),
      el('h3',d.finished?'主线已通关':(d.quest?.title||'还站在校门口'),'echo-title'),
      caption(d.finished?'故事讲完了，校园还在。可以继续接支线、刷成就。':(d.quest?.summary||'跟着老周，从南门开始。')));

    const stats=el('div',undefined,'echo-stats');
    stats.append(statBar('体力',d.stats.stamina),statBar('心情',d.stats.mood),statBar('声望',d.stats.rep));
    const extra=el('div',undefined,'echo-stats-note');
    const completed=d.progress.reduce((n,c)=>n+c.done,0);
    extra.textContent=`回声碎片 ${d.stats.echoes} / 12 · 学分 ${d.stats.credits} · 主线 ${completed} / ${d.mainTotal}`;
    p.append(stats,extra);

    if(!d.quest&&!d.finished) {
      p.append(caption('序章会带你认识门卫老周、校史社的赵知夏，还有那台还能响的旧随身听。'),
        button('开始报到',()=>{dialog.close();story.start();},'echo-primary'));
    }
    if(d.quest) {
      p.append(subhead('当前任务'));
      const list=el('ol',undefined,'echo-steps');
      d.quest.steps.forEach((step,index)=>{
        const item=el('li',step.text);
        if(index<d.stepIndex) item.classList.add('done');
        if(index===d.stepIndex) item.classList.add('now');
        list.append(item);
      });
      p.append(list,button('关掉面板，继续走',()=>dialog.close(),'echo-primary'));
    }
    if(d.eventTasks.length) {
      p.append(subhead('临时任务'));
      for(const t of d.eventTasks) p.append(el('p',`${t.title} · 剩 ${countdown(t.until-Date.now())}`, 'echo-caption'));
    }

    p.append(subhead('回声与称号'));
    const badges=el('div',undefined,'echo-badges');
    if(!d.badges.length) badges.append(el('span','还没有称号','echo-tag locked'));
    for(const b of d.badges) badges.append(el('span',b,'echo-badge'));
    p.append(badges);
    if(d.ending) p.append(subhead('结局 · '+d.ending.title),caption(d.ending.text));
    const shelf=el('div',undefined,'echo-achievements');
    for(const a of d.achievements) {
      const chip=el('span',a.title,'echo-ach'+(a.got?' got':''));
      chip.title=a.note;
      shelf.append(chip);
    }
    p.append(shelf);

    const side=el('div',undefined,'echo-story-side');
    p.append(subhead('支线'));
    const visible=d.side.filter(item=>item.state!=='locked');
    const locked=d.side.length-visible.length;
    for(const item of (visible.length?visible:d.side.slice(0,2))) {
      const card=el('section',undefined,'echo-story-card');
      card.append(el('strong',item.title,''),caption(`${item.giver} · ${item.summary}`));
      if(item.state==='done') card.append(el('span','已完成','echo-tag done'));
      else if(item.state==='doing') {
        const step=item.steps[item.step];
        card.append(el('span','进行中','echo-tag'),caption(step?.text||''));
        if(step?.t==='mission') card.append(button('去挑战',()=>{dialog.close();startMission(step.kind);}));
        if(step?.t==='fish') card.append(button('去湖边',()=>{dialog.close();fish();}));
      } else if(item.state==='open') {
        card.append(button('接下这条支线',()=>{
          if(!story.acceptSide(item.id)) { convey('先完成手头这条支线，再接新的。'); return; }
          storyPage();
        }));
      } else {
        card.append(el('span','后续章节开放','echo-tag locked'));
      }
      side.append(card);
    }
    p.append(side);
    if(locked) p.append(caption(visible.length?`还有 ${locked} 条支线，随章节推进解锁。`:`共 ${d.side.length} 条支线，随章节推进解锁。`));

    p.append(subhead('章节进度'));
    const line=el('div',undefined,'echo-timeline');
    for(const c of d.progress) {
      const row=el('div',undefined,'echo-timeline-row'+(c.state==='current'?' now':'')+(c.state==='done'?' done':''));
      row.append(el('span',c.no,'echo-timeline-no'),el('strong',c.title),el('b',c.done+' / '+c.total,'echo-timeline-count'));
      line.append(row);
    }
    p.append(line);

    if(d.log.length) {
      p.append(subhead('最近发生'));
      const log=el('ul',undefined,'echo-log');
      for(const item of d.log.slice(0,6)) log.append(el('li',item.text));
      p.append(log);
    }

    p.append(subhead('存档'));
    p.append(row(button('关闭',()=>dialog.close()),button('重走主线',()=>{
      if(window.confirm('清掉剧情进度，从报到日重新开始？')) story.reset();
    })));
    p.append(caption('故事、人物与事件均为虚构，用于校园导览互动，不影射真实院系、师生或事件。'));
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
    dialog.addEventListener('close',done,{once:true});
    const speaker=el('p','','echo-scene-speaker');
    const text=el('p','','echo-scene-text');
    const hint=el('p','','echo-scene-hint');
    const next=button('继续',()=>{
      index++;
      if(index>=lines.length) return done();
      render();
    },'echo-primary');
    const skip=button('跳过',done);
    const render=()=>{
      const line=lines[index]||{who:'sys',text:'……'};
      speaker.textContent=SPEAKERS[line.who]||line.who||title;
      text.textContent=line.text||'';
      hint.textContent=(index+1)+' / '+lines.length;
      next.textContent=index+1>=lines.length?'结束':'继续';
      speaker.classList.toggle('is-you',line.who==='you');
      p.scrollTop=0;
    };
    p.append(speaker,text,hint,row(next,skip));
    render();
  }

  function storyChoice(prompt,options,onPick) {
    const list=options?.length?options:[{key:'ok',label:'知道了',note:''}];
    const p=show('选择','choice');
    p.classList.add('echo-scene');
    let picked=false;
    const pick=option=>{
      if(picked) return;
      picked=true;
      dialog.close();
      onPick?.(option);
    };
    dialog.addEventListener('close',()=>{if(!picked) pick(list[0]);},{once:true});
    p.append(el('p',prompt,'echo-story'));
    for(const option of list) {
      const node=button(option.label,()=>pick(option),'echo-choice');
      if(option.note) node.append(el('small',option.note));
      p.append(node);
    }
    p.append(caption('选定之后，故事才会继续。'));
  }

  function storyEnding(ending) {
    const p=show(ending.title,'ending');
    p.append(el('p','结局','echo-kicker'),el('h3',ending.title,'echo-title'),
      el('p',ending.text,'echo-story'),
      el('p','称号 · '+ending.badge,'echo-badge'),
      row(button('继续留在校园',()=>dialog.close(),'echo-primary'),button('打开剧情档案',()=>storyPage())));
  }

  const pages={welcome,explore,story:storyPage,survival,create,journal,partner};
  return {open:kind=>pages[kind]?.(),completed,fork,route,board,npc,pet,fish,placeDetails,toggleLamp:game.lamp,storyScene,storyChoice,storyEnding};
}
