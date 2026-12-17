const kinds={tree:'树木',lamp:'路灯',cat:'流浪猫',dog:'流浪狗',bicycle:'自行车',scooter:'电单车'};
const treeNames={broad:'阔叶树',bush:'灌木',cherry:'樱花',crabapple:'海棠',ginkgo:'银杏',golden:'金叶树',maple:'枫树',plane:'法桐',willow:'柳树'};
const colors={tree:'#237456',lamp:'#b96e09',cat:'#a33e66',dog:'#8b532f',bicycle:'#276ec5',scooter:'#624ec4'};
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
  // 三维投放视图：跨面板重建保留同一个 WebGL 场景，落点写回当前表单
  let map3d=null, map3dHost=null, mapView='3d', flatRedraw=null, pickInto=()=>{}, syncDraft=()=>{}, mapWindow=null;
  const layers={trees:true,hedges:true,lamps:true,animals:true,placements:true};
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

  // 三维视图只在第一次需要时创建，之后每次面板重建只同步数据
  function mountMap3d() {
    if(!map3d) {
      import('./campus-map-3d.js').then(({createCampusMap3d})=>{
        if(map3d||!map3dHost) return;
        map3d=createCampusMap3d(map3dHost,{
          onPick:(x,z)=>pickInto(x,z),
          onSelect:id=>{selected=id;render();},
          onStatus:text=>{status.textContent=text;},
        });
        map3d.setPlacements(data.placements,selected);
        map3d.setAnimals(catalog.animals??[]);
        map3d.setTypes(data.types??[]);
        map3d.setLayers(layers);
        syncDraft();
      }).catch(error=>{status.textContent='三维视图未能加载：'+error.message+'，可切回平面图投放';});
      return;
    }
    map3d.setPlacements(data.placements,selected);
    map3d.setAnimals(catalog.animals??[]);
    map3d.setTypes(data.types??[]);
    map3d.setLayers(layers);
    syncDraft();
  }

  // 地图投放做成一个独立窗口：三维视图在里面自由飞行，表单就在旁边
  function contentWindow() {
    if(mapWindow) return mapWindow;
    const dialog=el('dialog');dialog.className='content-map-window';
    const bar=el('header');bar.className='content-map-window-bar';
    const title=el('strong','地图投放窗口');
    const tip=el('span','点地图落点 · X/Z/朝向在这里改 · F 自由飞行');
    tip.className='content-map-window-tip';
    const close=button('关闭',()=>dialog.close());
    close.classList.add('window-close');
    bar.append(title,tip,close);
    const inner=el('div');inner.className='content-map-window-body';
    dialog.append(bar,inner);
    dialog.addEventListener('close',()=>{map3d?.setFly?.(false);});
    root.append(dialog);
    mapWindow={dialog,body:inner};
    return mapWindow;
  }

  function mapPage() {
    const layout=el('div');layout.className='content-map-layout';
    const mapBox=el('div');mapBox.className='content-map-box';
    const panel=el('div');panel.className='content-form';
    const canvas=document.createElementNS(svgNS,'svg');
    canvas.setAttribute('aria-label','游戏校园地图');
    canvas.setAttribute('viewBox','-900 -700 1800 1400');
    const base=document.createElementNS(svgNS,'image');
    for(const [key,value] of Object.entries({href:map,x:-900,y:-700,width:1800,height:1400})) base.setAttribute(key,value);
    const marks=document.createElementNS(svgNS,'g');
    canvas.append(base,marks);
    const toolbar=el('div');toolbar.className='content-actions map-toolbar';
    const kind=select(Object.entries(kinds));
    const points=select([['','新建投放'],...data.placements.map(p=>[p.id,kinds[p.kind]+' · '+p.name])]);
    points.value=selected??'';
    const point=activePoint();
    if(point) kind.value=point.kind;
    const name=el('input');name.maxLength=36;name.placeholder='显示名称';name.value=point?.name??'';
    const bearing=el('input');bearing.type='number';bearing.min=0;bearing.max=359;bearing.step=1;bearing.value=point?.bearing??'0';
    const nameInput=(n)=>{const i=el('input');i.type='number';i.step='.01';i.value=point?.[n]??'';return i;};
    const x=nameInput('x'),z=nameInput('z');
    const stock=select([['','新投放一只'],...catalog.animals.filter(a=>a.kind===kind.value).map(a=>[a.id,a.name])]);
    if(point&&catalog.animals.some(a=>a.id===point.id)) stock.value=point.id;
    const type=select([]);
    const typeWrap=field('类型',type), stockWrap=field('现有动物',stock);
    const options=()=>{
      const k=kind.value;
      const builtin=k==='tree'?catalog.trees.map(id=>[id,treeNames[id]??id]):
        k==='lamp'?[['street','道路灯'],['path','步道灯']]:
        k==='cat'?Array.from({length:19},(_,i)=>[String(i),catalog.coats?.[i]??('猫咪外观 '+(i+1))]):[['default',kinds[k]]];
      type.replaceChildren(...select([...builtin,...data.types.filter(t=>t.kind===k).map(t=>[t.id,t.name])]).children);
      if(point) type.value=point.type??(k==='tree'?point.species:k==='lamp'?point.variant??'street':k==='cat'?String(point.variant??0):'default');
      stock.replaceChildren(...select([['','新投放一只'],...catalog.animals.filter(a=>a.kind===k).map(a=>[a.id,a.name])]).children);
      if(point&&catalog.animals.some(a=>a.id===point.id)) stock.value=point.id;
      stockWrap.hidden=k!=='cat'&&k!=='dog';
    };
    let centerX=0, centerZ=0;
    if(point) {centerX=point.x;centerZ=point.z;}
    // 表单坐标 → 三维预览上的半透明预告标记
    const draftPoint=()=>{
      const dx=Number(x.value), dz=Number(z.value);
      if(x.value===''||z.value===''||!Number.isFinite(dx)||!Number.isFinite(dz)) return null;
      return {x:dx,z:dz,bearing:Number(bearing.value)||0,kind:kind.value};
    };
    syncDraft=()=>map3d?.setDraft(draftPoint());
    pickInto=(px,pz)=>{
      x.value=px.toFixed(2);z.value=pz.toFixed(2);centerX=px;centerZ=pz;
      syncDraft();flatRedraw?.();changed('已在地图上落点，填好名称即可投放');
    };
    const frame=()=>canvas.setAttribute('viewBox',`${centerX-900/zoom} ${centerZ-700/zoom} ${1800/zoom} ${1400/zoom}`);
    const marker=(p,ghost=false)=>{
      const group=document.createElementNS(svgNS,'g');
      group.setAttribute('transform',`translate(${p.x} ${p.z}) rotate(${p.bearing??0}) scale(${1/zoom})`);
      const icon=document.createElementNS(svgNS,'path');
      icon.setAttribute('d','M0 -16 7 6 0 3 -7 6Z');
      icon.setAttribute('fill',colors[p.kind]);icon.setAttribute('stroke',ghost?'#ffda71':'#fff');icon.setAttribute('stroke-width','2');
      group.append(icon);
      if(!ghost) group.addEventListener('click',event=>{event.stopPropagation();selected=p.id;render();});
      marks.append(group);
    };
    const redraw=()=>{
      frame();
      marks.replaceChildren();
      for(const item of data.placements) marker(item,item.id===selected);
      if(x.value!==''&&z.value!==''&&(Number(x.value)!==point?.x||Number(z.value)!==point?.z||Number(bearing.value)!==point?.bearing)) {
        marker({x:Number(x.value),z:Number(z.value),kind:kind.value,bearing:Number(bearing.value)},true);
      }
    };
    toolbar.append(button(mapView==='3d'?'切到平面图':'切到三维投放',()=>{mapView=mapView==='3d'?'flat':'3d';render();}));
    if(mapView==='3d') {
      toolbar.append(button('拉近',()=>map3d?.dolly(.6)),button('拉远',()=>map3d?.dolly(1.7)),button('复位',()=>map3d?.resetView()));
      const flyBtn=button('自由飞行',()=>{const on=!map3d?.isFly?.();map3d?.setFly?.(on);flyBtn.setAttribute('aria-pressed',String(on));});
      flyBtn.setAttribute('aria-pressed','false');
      toolbar.append(flyBtn);
      for(const [key,label] of [['trees','树木'],['hedges','绿篱'],['lamps','路灯'],['animals','猫狗'],['placements','已有投放']]) {
        const toggle=button(label,()=>{layers[key]=!layers[key];toggle.setAttribute('aria-pressed',String(layers[key]));map3d?.setLayers(layers);});
        toggle.setAttribute('aria-pressed',String(layers[key]));
        toolbar.append(toggle);
      }
    } else {
      toolbar.append(button('放大',()=>{zoom=Math.min(8,zoom*1.5);redraw();}),button('缩小',()=>{zoom=Math.max(1,zoom/1.5);if(zoom===1)centerX=centerZ=0;redraw();}),button('全图',()=>{zoom=1;centerX=centerZ=0;redraw();}));
    }
    canvas.addEventListener('click',event=>{
      const p=canvas.createSVGPoint();p.x=event.clientX;p.y=event.clientY;
      const location=p.matrixTransform(canvas.getScreenCTM().inverse());
      if(Math.abs(location.x)>900||Math.abs(location.y)>700) return;
      x.value=location.x.toFixed(2);z.value=location.y.toFixed(2);
      centerX=location.x;centerZ=location.y;redraw();
    });
    points.onchange=()=>{selected=points.value||null;render();};
    kind.onchange=()=>{options();redraw();syncDraft();};
    stock.onchange=()=>{
      const item=catalog.animals.find(a=>a.id===stock.value);
      if(!item) return;
      name.value=item.name;x.value=item.x;z.value=item.z;redraw();syncDraft();
    };
    for(const input of [x,z,bearing]) input.addEventListener('input',()=>{redraw();syncDraft();});
    const apply=button('记录投放',()=>{
      if(x.value===''||z.value===''||!name.value.trim()||!Number.isFinite(Number(bearing.value))||Number(bearing.value)<0||Number(bearing.value)>=360) {
        status.textContent='请填写名称、地图坐标和 0 至 359 度朝向';return;
      }
      const k=kind.value,id=stockWrap.hidden||!stock.value?(point?.id??numberedId('placement')):stock.value;
      const item={id,kind:k,name:name.value.trim(),x:Number(x.value),z:Number(z.value),bearing:Number(bearing.value)};
      if(type.value.startsWith('type-')) item.type=type.value;
      if(k==='tree') item.species=item.type?'broad':type.value;
      if(k==='lamp') item.variant=item.type?'street':type.value;
      if(k==='cat'||k==='dog') item.variant=k==='cat'&&!item.type?Number(type.value):0;
      data.placements=replace(data.placements,item);
      selected=id;changed();render();
    });
    apply.classList.add('primary');
    panel.append(field('投放记录',points),field('类别',kind),stockWrap,typeWrap,field('名称',name),field('X',x),field('Z',z),field('朝向 · 0° 朝北',bearing),apply);
    if(point) panel.append(button('撤销此投放',()=>{
      if(point.id.startsWith('placement-')) data.animals=data.animals.filter(a=>a.id!==point.id);
      data.placements=data.placements.filter(p=>p.id!==point.id);selected=null;changed();render();
    }));
    if(mapView==='flat') {
      flatRedraw=redraw;
      mapBox.append(toolbar,canvas);
    } else {
      // 容器只创建一次，面板重建时把它挪过来，WebGL 场景和镜头位置都不丢
      if(!map3dHost) {map3dHost=el('div');map3dHost.className='content-map3d-host';}
      mapBox.append(toolbar,map3dHost);
      mountMap3d();
    }
    layout.append(mapBox,panel);
    const win=contentWindow();
    win.body.replaceChildren(layout);
    const card=el('div');card.className='content-map-launcher';
    const openWin=button('打开三维投放窗口',()=>win.dialog.showModal());
    openWin.classList.add('primary');
    const summary=el('p');summary.className='content-map-summary';
    summary.textContent=point
      ? `当前：${kinds[point.kind]} · ${point.name}　X ${point.x}　Z ${point.z}`
      : '还没有选中投放。打开窗口，在真实校园里点一下就是坐标。';
    card.append(openWin,summary);
    body.append(card);
    options();redraw();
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
