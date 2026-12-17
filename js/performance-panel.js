import * as lap from './perf-lap.mjs?v=20261216-lap1';
import {createUpload} from './perf-upload.js?v=20261216-metrics1';
import {comparisonText} from './perf-analysis.mjs?v=20261216-mobile1';
import {frameSummary as summary,bottleneck,STAGES,GAME_PARTS} from './perf-metrics.mjs?v=20261216-metrics1';
import * as T from 'three';
import { isBuildingMesh } from './campusBatches.js?v=20261217-jlu17';
// Temporary tests leave saved graphics preferences unchanged.
const names={grass:'草地',trees:'树木植被',buildings:'建筑',activities:'活动与服务',mirror:'水面倒影',waves:'波浪起伏',shadow:'阴影更新',lamps:'路灯',post:'后期处理',actors:'人物动物',floor:'地下底板'};
const defaults=['floor'];
const fmt=v=>Number.isFinite(v)?v.toFixed(1):'—';
const stageLabels={main:'主场景',shadow:'阴影',mirror:'倒影',post:'后期'};
const partLabels={actors:'人物',activities:'校园活动',live:'在线',animals:'动物',services:'服务/船',other:'其余'};

export function createMonitor({renderer,scene,model,plants,campusGrass,bottom,night,postfx,env,motion,lakeReflection,performanceSettings,requestRender,walk,twin}){
  const host=document.createElement('div');
  host.id='campus-monitor';
  host.style.cssText='position:fixed;top:max(8px,env(safe-area-inset-top));right:max(10px,env(safe-area-inset-right));z-index:2147483646;pointer-events:auto';
  document.body.append(host);
  const root=host.attachShadow({mode:'open'});
  root.innerHTML=`<style>
  *{box-sizing:border-box}section{width:min(318px,92vw);font:12px/1.5 system-ui;color:#ecf7ff;font-variant-numeric:tabular-nums;background:rgba(10,22,35,.95);border:1px solid #445768;border-radius:15px;box-shadow:0 8px 30px #0005;overflow:hidden;text-align:left;letter-spacing:0}
  header,.row{display:flex;align-items:center;gap:6px}header{padding:6px 9px;cursor:move;touch-action:none;background:#1a3042}strong{flex:1}i{font-style:normal;color:#79efc4}header i{font:bold 14px monospace}
  main{max-height:calc(100dvh - 76px);overflow:auto;overscroll-behavior:contain;touch-action:pan-y;padding:10px}
  button,select{appearance:none;background:#263f53;border:1px solid #466077;color:#f1f8ff;border-radius:8px;padding:7px 8px;font:inherit;cursor:pointer;min-height:34px;touch-action:manipulation}
  button:active{background:#46786d}button:disabled,select:disabled{opacity:.45}header button{min-width:34px;padding:2px}
  .row>*{flex:1}b{font:600 18px/1.3 ui-monospace,monospace;color:white;display:block}small{color:#9cb3c7;font-size:11px}
  canvas{display:block;width:100%;height:38px;margin:7px 0;background:#122839;border-radius:6px}
  pre{font:12px/1.6 system-ui;font-variant-numeric:tabular-nums;white-space:pre-wrap;margin:6px 0;color:#c8ddec}
  details{border-top:1px solid #324958;margin:7px 0}summary{padding:8px 0;cursor:pointer;color:#91e7ce}
  #checks{display:grid;grid-template-columns:1fr 1fr;gap:4px}
  label{display:flex;align-items:center;gap:6px;background:#1a3042;padding:6px;border-radius:7px;min-height:36px}
  input{accent-color:#6ce4bb;width:17px;height:17px}#auto{flex:1.6;background:#65e0b6;color:#08291e;font-weight:650}
  .mini{width:192px}.mini main{display:none}.mini strong{font-size:0}.mini strong:after{content:'性能';font-size:12px}
  #state{display:block;margin:6px 0;overflow-wrap:anywhere}#results{color:#98e5c9}#stop{color:#ffb6a7}
  #verdict{margin:6px 0 4px}#vlabel{font-weight:650}#verdict.ok #vlabel{color:#74e6b8}#verdict.warn #vlabel{color:#ffd166}#verdict.bad #vlabel{color:#ff8f80}#verdict.dim #vlabel{color:#9cb3c7}
  #bar{height:7px;margin:4px 0 2px;background:#122839;border-radius:4px;overflow:hidden}#fill{display:block;height:100%;width:0;background:#74e6b8;transition:width .18s linear}
  #verdict.warn #fill{background:#ffd166}#verdict.bad #fill{background:#ff8f80}#verdict.dim #fill{background:#6d879c}
  </style>
  <section><header><strong>校园回声 · 性能监测</strong><i id="fps">— FPS</i><button id="fold" aria-label="收起或展开">−</button></header>
  <main><div class="row"><div><small>帧耗时 ms</small><b id="ms">—</b></div><div><small>1% Low</small><b id="low">—</b></div><div><small>GPU ms</small><b id="gpu">—</b></div></div>
  <div class="row"><div><small>P95 ms</small><b id="p95">—</b></div><div><small>P99 ms</small><b id="p99">—</b></div><div><small>&gt;50ms</small><b id="slow">—</b></div></div>
  <div id="verdict" class="dim"><div class="row"><i id="vlabel" style="flex:1;font-size:12px">瓶颈 —</i><small id="budget">预算 —</small></div><div id="bar"><i id="fill"></i></div></div>
  <canvas width="570" height="76"></canvas><pre id="info"></pre>
  <div class="row"><button id="auto">内环稳定性测试</button><button id="rec">记录 60 秒</button><button id="save">导出报告</button></div>
  <div class="row" style="margin-top:6px"><i id="sync" style="flex:3;font-size:11px"></i><button id="upload">暂停上传</button></div><i id="state">实时监测 · 拖动标题可移位</i>
  <button id="stop" hidden>停止并恢复</button>
  <details open><summary>分项对比与开关</summary>
  <div class="row"><select aria-label="对比项目"></select><button id="compare">定点 ABAB</button></div>
  <button id="suite">高画质定点全测并上传</button><pre id="results"></pre><div id="checks"></div>
  <div class="row" style="margin-top:5px"><label><input type="checkbox" id="wire">场景线框</label><label><input type="checkbox" id="collider">附近简单碰撞体</label></div>
  <div class="row" style="margin:7px 0"><button id="all">全部关闭</button><button id="reset">恢复默认</button></div>
  <small>开关只影响绘制。内环只测稳定性。定点开关交替两轮，每段 1.5 秒。阴影项只测贴图更新。自动跳过本档未启用的阴影和后期。建筑按材质筛选，附近碰撞体仅显示简单形状。帧率受设备和游戏限帧影响。GPU 不支持时显示 —。</small></details>
  <details><summary>帧内耗时与场景数据</summary><pre id="cost"></pre><small>CPU 为主线程耗时。主场景/阴影/倒影/后期的绘制次数与面数逐帧精确拆分（主场景已扣除阴影）；GPU 按阶段轮流抽样、只包住对应的 render 调用，主场景 GPU 含阴影 pass，各阶段之和不必等于整帧。资源账本与画布环境每 5 秒随样本上报。</small></details>
  </main></section>`;
  const $=s=>root.querySelector(s),state=t=>$('#state').textContent=t;
  const off=new Set(defaults),checks={},history=[],results=[],records=[],undo=[];
  const gl=renderer.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const stageGpu={main:null,shadow:null,mirror:null,post:null};
  const stageZero=()=>({main:{calls:0,tris:0,ms:0},shadow:{calls:0,tris:0,ms:0},mirror:{calls:0,tris:0,ms:0},post:{calls:0,tris:0,ms:0}});
  let stagesRaw=stageZero(),recording=false,mirrorDepth=0,totalGpu=null,displayGPU=null;
  let activeGpu=null,pendingGpu=[],gpuPlan=null,gpuPlanFired=false,gpuRotate=0,gpuMiss=0,frameCount=0;
  let hiddenEvents=0,last=0,paint=0,lastCamera,run=null,recordAt=0,lockedCamera=null;
  const upload=createUpload({mobile:twin.touchMode,summary,status:$('#sync'),button:$('#upload'),quality:performanceSettings,renderer,
    disabled:()=>[...off,...['wire','collider'].filter(id=>$('#'+id).checked)],
    snapshot:()=>({env:envSnapshot(),mem:resources(true)})});
  function beginGpu(target){
    if(!ext||activeGpu||!recording||gpuPlan!==target)return null;
    if(pendingGpu.length>=18)return null;
    if(gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY))return null;
    const query=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
    activeGpu={query,target,born:frameCount};gpuPlanFired=true;return activeGpu;
  }
  function endGpu(){if(!activeGpu)return;gl.endQuery(ext.TIME_ELAPSED_EXT);pendingGpu.push(activeGpu);activeGpu=null;}
  function cancelGpu(){if(!activeGpu)return;try{gl.endQuery(ext.TIME_ELAPSED_EXT);}catch{}try{gl.deleteQuery(activeGpu.query);}catch{}activeGpu=null;}
  function pollGpu(){
    if(!ext||!pendingGpu.length)return;
    while(pendingGpu.length&&frameCount-pendingGpu[0].born>180){
      const old=pendingGpu.shift();try{gl.deleteQuery(old.query);}catch{}
    }
    if(!pendingGpu.length)return;
    if(gl.getParameter(ext.GPU_DISJOINT_EXT)){
      for(const p of pendingGpu)try{gl.deleteQuery(p.query);}catch{}
      pendingGpu.length=0;return;
    }
    while(pendingGpu.length){
      const p=pendingGpu[0];
      if(!gl.getQueryParameter(p.query,gl.QUERY_RESULT_AVAILABLE))break;
      const ms=gl.getQueryParameter(p.query,gl.QUERY_RESULT)/1e6;
      try{gl.deleteQuery(p.query);}catch{}
      pendingGpu.shift();
      if(!Number.isFinite(ms))continue;
      if(p.target==='total'){totalGpu=ms;displayGPU=ms;}
      else if(p.target in stageGpu)stageGpu[p.target]=ms;
    }
  }
  const info=renderer.info;
  const originalRender=renderer.render.bind(renderer);
  renderer.render=function(sceneArg,cameraArg,...rest){
    if(!recording)return originalRender(sceneArg,cameraArg,...rest);
    const stage=mirrorDepth>0?'mirror':sceneArg===scene?'main':'post';
    if(gpuPlan==='total')beginGpu('total');
    const token=gpuPlan===stage?beginGpu(stage):null;
    const s=performance.now(),c0=info.render.calls,t0=info.render.triangles;
    try{return originalRender(sceneArg,cameraArg,...rest);}
    finally{
      const st=stagesRaw[stage];
      st.calls+=info.render.calls-c0;st.tris+=info.render.triangles-t0;st.ms+=performance.now()-s;
      if(token&&token.target===stage)endGpu();
    }
  };
  const shadowMap=renderer.shadowMap,originalShadowRender=shadowMap.render.bind(shadowMap);
  shadowMap.render=function(...args){
    if(!recording)return originalShadowRender(...args);
    const token=gpuPlan==='shadow'?beginGpu('shadow'):null;
    const s=performance.now(),c0=info.render.calls,t0=info.render.triangles;
    try{return originalShadowRender(...args);}
    finally{
      const st=stagesRaw.shadow;
      st.calls+=info.render.calls-c0;st.tris+=info.render.triangles-t0;st.ms+=performance.now()-s;
      if(token)endGpu();
    }
  };
  let resourceCache={at:-1,data:null};
  function resources(force=false){
    const now=performance.now();
    if(!force&&resourceCache.data&&now-resourceCache.at<3000)return resourceCache.data;
    const memory=renderer.info.memory,materials=new Set();
    let objects=0,visible=0;
    scene.traverse(o=>{
      objects++;
      const m=o.material;if(!m)return;
      if(Array.isArray(m))for(const x of m)materials.add(x);else materials.add(m);
    });
    scene.traverseVisible(()=>{visible++;});
    const heap=performance.memory;
    resourceCache={at:now,data:{
      heapUsed:heap?heap.usedJSHeapSize/1048576:0,heapTotal:heap?heap.totalJSHeapSize/1048576:0,
      textures:memory.textures||0,geometries:memory.geometries||0,programs:renderer.info.programs?.length||0,
      materials:materials.size,objects,visible,
    }};
    return resourceCache.data;
  }
  function envSnapshot(){
    const c=renderer.domElement,w=c.width,h=c.height,dpr=globalThis.devicePixelRatio||1;
    const native=Math.max(1,Math.round(innerWidth*dpr)*Math.round(innerHeight*dpr));
    return {w,h,area:w*h,share:w*h/native,dpr,winW:innerWidth,winH:innerHeight,hidden:hiddenEvents,locked:(run||recordAt)?1:0};
  }
  const wake=()=>requestRender(2);
  for(const [key,label] of Object.entries(names)){
    $('select').add(new Option(label,key));
    const el=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';box.checked=!off.has(key);checks[key]=box;
    box.onchange=()=>{if(box.checked)off.delete(key);else off.add(key);wake();};
    el.append(box,label);$('#checks').append(el);
  }
  function set(keys){
    off.clear();for(const key of keys)off.add(key);
    for(const key in checks)checks[key].checked=!checks[key].dataset.unavailable&&!off.has(key);
    wake();
  }
  function fold(){const mini=$('section').classList.toggle('mini');$('#fold').textContent=mini?'+':'−';fit();}
  $('#fold').onclick=fold;
  let drag;
  function move(x,y){
    host.style.right='auto';
    host.style.left=Math.max(0,Math.min(x,innerWidth-host.offsetWidth))+'px';
    host.style.top=Math.max(0,Math.min(y,innerHeight-host.offsetHeight))+'px';
  }
  function fit(){move(host.offsetLeft,host.offsetTop);}
  window.addEventListener('resize',fit);
  const header=$('header');
  header.onpointerdown=e=>{if(e.target.closest('button'))return;drag=[e.clientX-host.offsetLeft,e.clientY-host.offsetTop];header.setPointerCapture(e.pointerId);};
  header.onpointermove=e=>{if(drag)move(e.clientX-drag[0],e.clientY-drag[1]);};
  header.onlostpointercapture=()=>drag=null;
  for(const type of ['pointerdown','pointerup','pointermove','touchstart','touchmove','touchend','click','wheel','keydown']) host.addEventListener(type,e=>e.stopPropagation());
  $('#reset').onclick=()=>{clearDebug();set(defaults);};
  $('#all').onclick=()=>{clearDebug();set(Object.keys(names));};
  const wire=new T.MeshBasicMaterial({wireframe:true,color:0x9adfc7});
  const lines=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:0x00ffb8,depthTest:false,transparent:true}));
  lines.frustumCulled=false;
  lines.renderOrder=150;
  lines.visible=false;
  lines.scale.copy(model.scale);
  lines.position.copy(model.position);
  scene.add(lines);
  let shapeTime=0;
  $('#wire').onchange=$('#collider').onchange=wake;
  function clearDebug(){
    $('#wire').checked=$('#collider').checked=false;
    lines.visible=false;
  }
  const enable=enabled=>{
    for(const elem of root.querySelectorAll('input,select,#auto,#suite,#rec,#compare,#all,#reset'))elem.disabled=!enabled||!!elem.dataset.unavailable;
    $('#stop').hidden=enabled;
  };
  function finish(message){
    if(run?.full){
      upload.end(run.keys.length?null:run.samples);
      performanceSettings.setMode(run.mode);postfx.setMode(run.fx);
      twin.updateWorld(true);twin.applyClimate();
    }
    if(run)set(run.saved);
    run=null;lockedCamera=null;recordAt=0;enable(true);state(message);wake();
  }
  $('#stop').onclick=()=>finish('已停止 · 已恢复原设置');
  document.addEventListener('visibilitychange',()=>{last=0;if(document.hidden){hiddenEvents++;if(run||recordAt)finish('切换应用，测试已停止');}});
  function begin(keys,suite=false){
    if(run||recordAt)return;
    if(!lastCamera)return;
    if($('#wire').checked||$('#collider').checked)clearDebug();
    const full=keys.length>1;
    if(full&&!upload.start(suite?'ab14':'ab13'))return;
    if(!full)keys=keys.filter(k=>!checks[k].dataset.unavailable);
    if(!keys.length){state('当前画质未启用该项');return;}
    if(keys.length===1 && keys[0]==='mirror' && !lakeReflection.stats.active && !off.has('mirror')){
      state('目前没有绘制倒影，请到湖边面向水面');return;
    }
    results.length=0;$('#results').textContent='';
    lockedCamera=lastCamera.clone();
    run={keys,anchor:lockedCamera.clone(),started:performance.now(),saved:[...off],phase:0,at:0,rows:[],size:renderer.domElement.width+'×'+renderer.domElement.height};
    if(full){
      Object.assign(run,{full,mode:performanceSettings.mode,fx:postfx.mode,samples:[],keys:lap.sections.map(s=>s[0]),index:0,meters:0,ready:performance.now()+3000});
      performanceSettings.setMode('high');
      run.suite=suite;
      if(suite&&!postfx.enabled)run.keys=run.keys.filter(k=>k!=='post');
      set(defaults);state(suite?'定点预热 · 保持前台':'内环预热 · 约 5 分 21 秒 · 请保持横屏和前台运行');
    }
    enable(false);wake();
  }
  $('#compare').onclick=()=>begin([$('select').value]);
  $('#suite').onclick=()=>begin(Object.keys(names),true);
  $('#auto').onclick=()=>begin(Object.keys(names));
  $('#rec').onclick=()=>{records.length=0;recordAt=performance.now();enable(false);state('开始记录，可自由移动');wake();};
  $('#save').onclick=()=>{
    const data={version:'shore15',resolution:performanceSettings.resolution,physics:walk?.physics?.stats,reflection:lakeReflection.stats,date:new Date().toISOString(),mode:performanceSettings.mode,disabled:[...off],summary:summary(history),results,frames:records.length?records:history};
    const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='campus-perf-'+Date.now()+'.json';host.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    state('已请求保存 JSON 报告');
  };
  function compare(row,now){
    if(run.full&&performanceSettings.mode!=='high'){finish('画质变化，请重新测试');return;}
    if(run.ready){
      if(now<run.ready)return;
      run.size=row.size;run.ready=0;run.previous=now;
    }
    if(run.size!==row.size){finish('画布尺寸变化，请重新测试');return;}
    const key=run.keys[0];
    if(run.full&&!run.suite){
      const m=run.meters;
      run.samples.push(row);
      if(now-paint>=350)state('内环 '+Math.floor(m)+' / 3662 米 · 剩余 '+Math.ceil((lap.length-m)/lap.speed)+' 秒');
      if(m>=lap.sections[run.index][1]){run.index++;run.keys.shift()}
      if(!run.keys.length)finish('内环一圈完成 · 已恢复原设置');
      return;
    }
    if(!run.groups){
      run.groups=[[],[]];run.phase=0;run.at=0;
      if(run.suite){
        run.meters={mirror:786,waves:786,lamps:205,trees:411,buildings:411,grass:185,shadow:400,post:411,floor:411}[key]??0;
        twin.time.set(['lamps','mirror','waves'].includes(key)?21:13);twin.applyClimate();
        if(key==='actors')lockedCamera.copy(run.anchor);
      }
      set(key==='floor'?[]:defaults);
      run.warm=now+1000;
    }
    if(now<run.warm)return;
    if(!run.at){
      run.at=now;
      const on=run.phase%2===0;
      set(key==='floor'?(on?[]:defaults):on?defaults:['floor',key]);
      state(names[key]+' · 定点 '+(on?'A 开':'B 关')+' · '+(run.phase+1)+'/4');
      return;
    }
    const elapsed=now-run.at;
    if(elapsed>150)run.groups[run.phase%2].push(row);
    if(elapsed<1500)return;
    run.at=0;
    if(++run.phase<4)return;
    if(run.groups.some(g=>g.length<4)){finish('采样不足，测试中断');return;}
    const [base,other]=run.groups.map(summary);
    base.mirrorActive=run.groups[0].some(r=>r.mirrorActive);
    if(run.full)run.samples.push(...run.groups.flat().sort((a,b)=>a.t-b.t));
    submit(key,base,other);
    run.keys.shift();run.groups=null;
    if(!run.keys.length)finish('定点 ABAB 完成 · 已恢复原设置');
  }

  function submit(key,base,result){
    const item={key,name:names[key],on:base,off:result,deltaMs:base.ms-result.ms};
    results.push(item);upload.result(item);
    $('#results').textContent='开启 → 关闭 FPS · 开关差值\n'+results.map(r=>r.key==='mirror'&&!r.on.mirrorActive?'水面倒影 · 未入镜，未计入':r.name+'  '+fmt(r.on.fps)+' → '+fmt(r.off.fps)+'   '+comparisonText(r.on,r.off)+(r.on.gpu!=null&&r.off.gpu!=null?'\nGPU '+fmt(r.on.gpu)+' → '+fmt(r.off.gpu)+' ms':'')).join('\n');
  }
  function change(obj,key,value){
    if(!obj||obj[key]===value)return;
    undo.push([obj,key,obj[key]]);obj[key]=value;
  }
  function before(cam){
    lastCamera=cam;
    pollGpu();
    if(activeGpu)cancelGpu();
    stagesRaw=stageZero();mirrorDepth=0;recording=true;
    frameCount++;gpuPlan=null;gpuPlanFired=false;
    if(ext&&!activeGpu&&pendingGpu.length<18){
      gpuPlan=frameCount%6===0?'total':STAGES[gpuRotate%STAGES.length];
    }
    for(const [key,available] of [['post',postfx.enabled],['shadow',env.sun.castShadow]]){
      const input=checks[key];
      if(Boolean(input.dataset.unavailable)===available){
        input.dataset.unavailable=available?'':'1';
        input.disabled=!!run||!available;
        input.checked=available&&!off.has(key);
        input.parentElement.lastChild.textContent=names[key]+(available?'':' · 档位关闭');
      }
    }
    if($('#wire').checked)change(scene,'overrideMaterial',wire);
    lines.visible=$('#collider').checked;
    if(lines.visible&&walk?.physics?.nearbyShapes&&performance.now()>shapeTime){
      const p=walk.pose(),points=walk.physics.nearbyShapes(p.x,p.height,p.z);
      lines.geometry.dispose();
      lines.geometry=new T.BufferGeometry();
      lines.geometry.setAttribute('position',new T.BufferAttribute(points,3));
      shapeTime=performance.now()+500;
    }
    change(renderer.info,'autoReset',false);
    renderer.info.reset();
    const grassGroup = g => /风动草地|lawn-blades|JLU 草簇/.test(g?.name || '');
    if(off.has('grass')){
      change(campusGrass?.group,'visible',false);
      change(scene.getObjectByName('JLU · 风动草地'),'visible',false);
      for(const p of plants)if(grassGroup(p.group))change(p.group,'visible',false);
    }
    if(off.has('trees'))for(const p of plants)if(!grassGroup(p.group))change(p.group,'visible',false);
    if(off.has('actors'))for(const name of ['校园回声人物','校园动物','JLU · 校园人流','JLU · 精工湖黑天鹅','校园电单车'])change(scene.getObjectByName(name),'visible',false);
    if(off.has('activities')){
      for(const name of ['campus-activities-world','校园服务点与交通','划船水波纹'])change(scene.getObjectByName(name),'visible',false);
      for(const child of scene.children)if(/^精工湖划艇 /.test(child.name))change(child,'visible',false);
    }
    if(off.has('buildings'))model.traverseVisible(o=>{
      if(!o.isMesh||o.userData.isWater)return;
      const m=o.material;
      if(o.userData.building===true||m?.defines?.IS_WINDOW_GLASS!==undefined||isBuildingMesh(o)||/砖墙|屋面|幕墙|墙面|窗框|学院楼|内嵌窗|玻璃|石材|金属 1/.test(m?.name))change(o,'visible',false);
    });
    if(off.has('lamps'))change(night?.group,'visible',false);
    if(off.has('shadow'))env.sun.shadow.needsUpdate=false;
    if(off.has('post'))change(postfx,'enabled',false);
    change(bottom,'visible',!off.has('floor'));
  }
  function after(start,draw,move,game,mirror,gameParts){
    if(activeGpu){
      if(activeGpu.target==='total')endGpu();
      else cancelGpu();
    }
    recording=false;mirrorDepth=0;
    pollGpu();
    if(gpuPlan&&gpuPlan!=='total'){
      if(gpuPlanFired){gpuRotate++;gpuMiss=0;}
      else if(++gpuMiss>=6){gpuRotate++;gpuMiss=0;}
    }
    while(undo.length){const [o,k,v]=undo.pop();o[k]=v;}
    const now=performance.now(),dt=last?now-last:0;last=now;
    if(dt>3000||dt<=0)return;
    const c=renderer.domElement,r=renderer.info.render;
    const stages={};
    for(const key of STAGES){const raw=stagesRaw[key];stages[key]={calls:raw.calls,tris:raw.tris,ms:raw.ms,gpu:stageGpu[key]};}
    stages.main.calls=Math.max(0,stages.main.calls-stages.shadow.calls);
    stages.main.tris=Math.max(0,stages.main.tris-stages.shadow.tris);
    stages.main.ms=Math.max(0,stages.main.ms-stages.shadow.ms);
    let breakdown=null;
    if(gameParts&&Number.isFinite(game)){
      const sum=GAME_PARTS.filter(k=>k!=='other').reduce((n,k)=>n+(gameParts[k]||0),0);
      breakdown={};
      for(const key of GAME_PARTS)breakdown[key]=key==='other'?Math.max(0,game-sum):(gameParts[key]||0);
    }
    const x=lastCamera?.position.x,z=lastCamera?.position.z;
    const row={dt,mirrorActive:lakeReflection.stats.active,cpu:now-start,draw:now-draw,move,game,mirror,gpu:totalGpu,
      triangles:r.triangles,calls:r.calls,size:c.width+'×'+c.height,t:now,stages,gameParts:breakdown,x,z,m:run?.meters??null};
    history.push(row);if(history.length>180)history.shift();
    if(!run?.ready)upload.frame(row,run?.full&&!run.suite?'record':run?'compare':recordAt?'record':'live',run?.keys[0]);
    if(run)compare(row,now);
    if(recordAt){
      records.push(row);
      if(now-recordAt>=60000){upload.record(records);finish('已记录 60 秒 · 平均 '+fmt(summary(records).fps)+' FPS，可导出');}
      else if(now-paint>300)state('记录中 · 剩余 '+Math.ceil((60000-now+recordAt)/1000)+' 秒');
    }
    if(now-paint<350)return;
    paint=now;
    const s=summary(history.slice(-60)),all=summary(history),v=bottleneck(s);
    $('#fps').textContent=Math.round(s.fps)+' FPS';
    $('#ms').textContent=fmt(s.ms);$('#low').textContent=fmt(all.low);$('#gpu').textContent=fmt(s.gpu);
    $('#p95').textContent=fmt(s.p95);$('#p99').textContent=fmt(s.p99);$('#slow').textContent=(s.over50*100).toFixed(0)+'%';
    $('#verdict').className=v.tone;$('#vlabel').textContent=v.label;
    $('#budget').textContent=Math.round(v.used)+'% · 16.7ms 预算';
    $('#fill').style.width=Math.min(100,Math.max(0,v.used))+'%';
    const ctx=$('canvas').getContext('2d');ctx.clearRect(0,0,570,76);
    ctx.strokeStyle='#314858';ctx.beginPath();ctx.moveTo(0,39);ctx.lineTo(570,39);ctx.stroke();
    ctx.strokeStyle='#68e4bf';ctx.lineWidth=3;ctx.beginPath();
    history.forEach((f,i)=>ctx.lineTo(569-(history.length-1-i)*3.15,74-Math.min(70,1166/f.dt)));ctx.stroke();
    const mem=renderer.info.memory,dist=walk?Math.round(twin.bankMeters??Infinity):Infinity,res=resources();
    $('#info').textContent=row.size+'  ·  '+Math.round(performanceSettings.resolution*100)+'%  ·  '+performanceSettings.mode+'\n'+(r.triangles/1e6).toFixed(2)+'M 面   '+r.calls+' 次绘制   '+mem.textures+' 纹理\n倒影 '+(lakeReflection.stats.active?'开启':'未绘制')+'   岸距 '+(dist<Infinity?dist+' m':'≥15 m')+'   CPU '+fmt(row.cpu)+' ms   P50 '+fmt(s.p50);
    const st=row.stages;
    const stageLine=k=>stageLabels[k]+' '+st[k].calls+' 次 / '+(st[k].tris/1e6).toFixed(2)+'M 面 / '+fmt(st[k].ms)+' ms'+(st[k].gpu!=null?' / GPU '+fmt(st[k].gpu)+' ms':' / GPU —');
    const gp=row.gameParts;
    const gameLine=gp?GAME_PARTS.map(k=>partLabels[k]+' '+fmt(gp[k])).join('  '):'—';
    const env=envSnapshot();
    $('#cost').textContent='移动与物理 '+fmt(move)+' ms   游戏逻辑 '+fmt(game)+' ms\n倒影提交 '+fmt(mirror)+' ms   全部提交 '+fmt(row.draw)+' ms\n'
      +stageLine('main')+'\n'+stageLine('shadow')+'\n'+stageLine('mirror')+'\n'+stageLine('post')+'\n'
      +'游戏细分 '+gameLine+'\n'
      +'资源 堆 '+(res.heapUsed?fmt(res.heapUsed)+'/'+fmt(res.heapTotal)+' MB':'—')+' · 纹理 '+res.textures+' · 几何体 '+res.geometries+' · 程序 '+res.programs+' · 材质 '+res.materials+' · 对象 '+res.visible+'/'+res.objects+'\n'
      +'环境 画布 '+env.w+'×'+env.h+' ('+(env.share*100).toFixed(0)+'% 像素) · DPR '+env.dpr+' · 窗口 '+env.winW+'×'+env.winH+' · 隐藏 '+env.hidden+' 次 · '+(env.locked?'测试锁定':'自由')+'\n'
      +'位置 '+(Number.isFinite(row.x)?row.x.toFixed(1)+', '+row.z.toFixed(1):'—')+(row.m!=null?' · 里程 '+Math.round(row.m)+' m':'')
      +'   水面 '+motion.triangles+' 面   底板 '+bottom.userData.triangles+' 面';
  }
  const eye=new T.Vector3(),target=new T.Vector3();
  function moveCamera(now){
    if(!run)return;
    if(!run.full||run.suite&&run.keys[0]==='actors')return;
    if(!run.ready&&!run.suite){
      const dt=Math.max(0,Math.min(125,now-run.previous));
      run.previous=now;
      run.meters=Math.min(lap.length,run.meters+lap.speed*dt/1000);
    }
    const [x,z,dx,dz]=lap.pose(run.meters);
    lockedCamera.position.copy(model.localToWorld(eye.set(x,1.85,z)));
    lockedCamera.lookAt(model.localToWorld(target.set(x+dx*16,1.15,z+dz*16)));
    lockedCamera.updateMatrixWorld();
  }
  function begin(name){if(name==='mirror')mirrorDepth++;}
  function end(name){if(name==='mirror')mirrorDepth=Math.max(0,mirrorDepth-1);}
  return {off,before,after,begin,end,moveCamera,toggle:fold,get measuring(){return !!run||!!recordAt;},get testing(){return !!run;},get lockedCamera(){return lockedCamera;}};
}
