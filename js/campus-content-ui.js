const kinds={tree:'树木',lamp:'路灯',prop:'摆件',cat:'流浪猫',dog:'流浪狗',bicycle:'自行车',scooter:'电单车',npc:'巡逻 NPC'};
const treeNames={broad:'阔叶树',bush:'灌木',cherry:'樱花',crabapple:'海棠',ginkgo:'银杏',golden:'金叶树',maple:'枫树',plane:'法桐',willow:'柳树'};
const colors={tree:'#237456',lamp:'#b96e09',prop:'#7a5c3e',cat:'#a33e66',dog:'#8b532f',bicycle:'#276ec5',scooter:'#624ec4'};
const svgNS='http://www.w3.org/2000/svg';
function el(tag,text) {
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  return node;
}
function button(label,action) {
  const node=el('button',label);
  node.type='button';
  node.className='btn small';
  node.addEventListener('click',action);
  return node;
}
function select(options) {
  const node=el('select');
  for(const [value,text] of options) {
    const option=el('option',text);
    option.value=value;
    node.append(option);
  }
  return node;
}
function field(label,control) {
  const node=el('label',label);
  control.setAttribute('aria-label',label);
  node.append(control);
  return node;
}
const numberedId=prefix=>prefix+'-'+crypto.randomUUID();
const snapshot=data=>Object.fromEntries(['revision','placements','animals','story','types'].map(key=>[key,key==='revision'?(data[key]??0):(data[key]??[])]));
const replace=(list,row)=>[...list.filter(item=>item.id!==row.id),row];

export function mountCampusContent(root,{api,map,images,token,local=false}) {
  let data=snapshot({}), catalog={animals:[],story:[],trees:Object.keys(treeNames)}, view='map', dirty=false;
  let selected=null, storyScene='', animalId='', zoom=1;
  const head=el('div'), tabs=el('nav'), status=el('p'), body=el('section');
  head.className='content-actions';
  tabs.className='content-actions';
  status.className='content-status';
  status.setAttribute('role','status');
  root.classList.add('campus-content');
  root.replaceChildren(head,tabs,status,body);
  let busy=false;
  async function call(path='',method='GET',value,type='application/json') {
    const headers={};
    if(token()) headers['x-admin-token']=token();
    if(value!==undefined) headers['content-type']=type;
    const result=await fetch(api+path,{method,headers,body:value===undefined?undefined:type==='application/json'?JSON.stringify(value):value,
      signal:AbortSignal.timeout(20000)});
    const payload=await result.json().catch(()=>null);
    if(!result.ok) throw Error(payload?.error??'请求失败');
    return payload;
  }
  function changed(message='草稿已修改') {dirty=true;status.textContent=message;}
  function run(action) {
    return async()=>{
      if(busy) return;
      busy=true;
      try {await action();}
      catch(error){status.textContent=error.message;}
      finally {busy=false;}
    };
  }
  async function load(force=false) {
    if(dirty&&!force&&!confirm('重新载入将替换未同步的编辑，继续吗？')) return;
    const result=await call('');
    data=snapshot(result);
    catalog=result.catalog??catalog;
    selected=null;
    dirty=false;
    render();
    status.textContent='已载入服务器修订 '+data.revision;
  }
  const reload=button('载入服务器',run(()=>load()));
  const saveDraft=button('保存本地草稿',run(async()=>{
    await call('/draft','PUT',{...snapshot(data),catalog});
    status.textContent='已保存到工作台工程，尚待同步';
  }));
  const sync=button(local?'同步到游戏数据库':'保存到数据库',run(async()=>{
    // Reflect edits in a focused field before sending.
    document.activeElement?.blur();
    const response=await call('','PUT',snapshot(data));
    data=snapshot(response);
    dirty=false;
    if(local) await call('/draft','PUT',{...data,catalog});
    status.textContent='已同步到数据库 · 修订 '+data.revision;
    render();
  }));
  sync.classList.add('primary');
  head.append(reload,...(local?[saveDraft]:[]),sync);
  const tabNames={map:'地图投放',types:'模型类型',animals:'猫狗资料',story:'剧情文案'};
  for(const [id,label] of Object.entries(tabNames)) {
    const tab=button(label,()=>{view=id;render();});
    tab.dataset.view=id;
    tabs.append(tab);
  }

  function animalOptions() {
    const items=new Map(catalog.animals.map(item=>[item.id,item]));
    for(const point of data.placements) if(point.kind==='cat'||point.kind==='dog') {
      items.set(point.id,{...items.get(point.id),...point});
    }
    return [...items.values()];
  }
  function activePoint() {
    return data.placements.find(point=>point.id===selected);
  }

  // 投放工作台已经独立成页：这里只留入口和投放概况
  function mapPage() {
    const total=data.placements.length;
    const counted=new Map();
    for(const point of data.placements) counted.set(point.kind,(counted.get(point.kind)??0)+1);
    const card=el("div");card.className="content-map-launcher";
    const open=button("打开投放工作台",()=>{
      window.open("./admin-map.html","echo-map-workbench","width=1600,height=1000");
    });
    open.classList.add("primary");
    const summary=el("p");summary.className="content-map-summary";
    summary.textContent=total
      ? "已投放 "+total+" 项 · "+[...counted].map(([kind,count])=>(kinds[kind]??kind)+" "+count).join("　")
      : "还没有投放。工作台支持真实视角和正式图两种模式，点地图就能落点。";
    const hint=el("p");hint.className="content-map-summary";
    hint.textContent="投放的树和路灯会立刻长出来，改完在工作台里点一次保存即可。";
    card.append(open,summary,hint);
    body.append(card);
  }

  function typesPage() {
    const current=select([['','新增类型'],...data.types.map(t=>[t.id,kinds[t.kind]+' · '+t.name])]);
    const kind=select(Object.entries(kinds)), name=el('input'), size=el('input'), file=el('input');
    name.maxLength=36;size.type='number';size.min=.1;size.max=30;size.step=.1;size.value=2;
    file.type='file';file.accept='.glb,model/gltf-binary';
    current.onchange=()=>{
      const type=data.types.find(t=>t.id===current.value);
      if(type){kind.value=type.kind;name.value=type.name;size.value=type.size;}
      else {name.value='';size.value=2;}
      file.value='';
    };
    const upload=button('保存类型',run(async()=>{
      const previous=data.types.find(t=>t.id===current.value);
      if(!name.value.trim()||!(Number(size.value)>=.1&&Number(size.value)<=30)||(!file.files[0]&&!previous)) throw Error('请填写名称、尺寸和 GLB 文件');
      if(previous&&previous.kind!==kind.value&&data.placements.some(p=>p.type===previous.id)) throw Error('请先修改引用该类型的投放点');
      const result=file.files[0]?await call('/model','POST',file.files[0],'model/gltf-binary'):null;
      data.types=replace(data.types,{id:previous?.id??numberedId('type'),kind:kind.value,name:name.value.trim(),size:Number(size.value),model:result?.id??previous.model});
      changed();render();
    }));
    const form=el('div');form.className='content-form compact';
    form.append(field('类型记录',current),field('适用类别',kind),field('类型名称',name),field('场景尺寸（米）',size),field('GLB 文件 · 最大 8 MB',file),upload,
      button('删除选中类型',()=>{
        if(!current.value) return;
        if(data.placements.some(p=>p.type===current.value)){status.textContent='请先修改引用该类型的投放点';return;}
        data.types=data.types.filter(t=>t.id!==current.value);changed();render();
      }));
    body.append(form);
  }

  function animalsPage() {
    const items=animalOptions();
    if(!items.length){body.append(el('p','请先载入服务器资料，或在地图上投放一只动物。'));return;}
    const choice=select(items.map(a=>[a.id,kinds[a.kind]+' · '+(data.animals.find(r=>r.id===a.id)?.name??a.name)]));
    if(items.some(a=>a.id===animalId)) choice.value=animalId;
    animalId=choice.value;
    const original=items.find(a=>a.id===animalId);
    const profile=data.animals.find(a=>a.id===animalId);
    choice.onchange=()=>{animalId=choice.value;render();};
    const name=el('input');name.value=profile?.name??original.name;name.maxLength=36;
    const intro=el('textarea');intro.value=profile?.intro??'';intro.maxLength=1200;intro.rows=5;
    const file=el('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';
    let image=profile?.image??'';
    const preview=el('img');preview.className='content-photo';preview.alt='当前图片';
    if(image) preview.src=images+'/'+image;
    else preview.hidden=true;
    const form=el('div');form.className='content-form compact';
    form.append(field('猫狗',choice),field('名称',name),field('介绍',intro),field('照片 · 最大 2 MB',file),preview,
      button('移除照片',()=>{image='';preview.hidden=true;file.value='';}),
      button('记录资料',run(async()=>{
        if(!name.value.trim()) throw Error('请填写名称');
        if(file.files[0]) image=(await call('/image','POST',file.files[0],file.files[0].type)).id;
        data.animals=replace(data.animals,{id:original.id,name:name.value.trim(),intro:intro.value.trim(),image});
        changed();render();
      })));
    body.append(form);
  }

  function storyPage() {
    if(!catalog.story.length){body.append(el('p','请载入服务器剧情目录。'));return;}
    const chapters=select(catalog.story.map(item=>[item.id,item.label]));
    if(catalog.story.some(item=>item.id===storyScene)) chapters.value=storyScene;
    storyScene=chapters.value;
    chapters.onchange=()=>{storyScene=chapters.value;render();};
    const chapter=catalog.story.find(item=>item.id===storyScene);
    const list=el('div');list.className='content-form';
    for(const item of chapter.fields) {
      const input=el('textarea');input.rows=item.text.length>100?4:2;input.maxLength=1600;
      input.value=data.story.find(row=>row.id===item.id)?.text??item.text;
      input.onchange=()=>{
        const text=input.value.trim();
        if(!text){input.value=data.story.find(row=>row.id===item.id)?.text??item.text;return;}
        data.story=data.story.filter(row=>row.id!==item.id);
        if(text!==item.text) data.story.push({id:item.id,text});
        changed();
      };
      list.append(field(item.label,input));
    }
    body.append(chapters,list);
  }

  function render() {
    for(const tab of tabs.children) tab.setAttribute('aria-pressed',String(tab.dataset.view===view));
    body.replaceChildren();
    ({map:mapPage,types:typesPage,animals:animalsPage,story:storyPage})[view]();
  }
  render();
  if(local) {
    void run(async()=>{
      const draft=await call('/draft');
      if(draft) {data=snapshot(draft);catalog=draft.catalog??catalog;render();status.textContent='已恢复本地草稿';}
      else status.textContent='可先绘制地图草稿，或输入管理口令载入服务器资料';
    })();
  } else void run(()=>load(true))();
}
