import { decodeGrid } from './route-worker.js';

const ns='http://www.w3.org/2000/svg';
const toSvg=(name,attrs={})=>{
  const item=document.createElementNS(ns,name);
  for(const [key,value] of Object.entries(attrs)) item.setAttribute(key,value);
  return item;
};
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const originalBounds=[-900,-700,1800,1400];
function pathData(points) {
  if(!points?.length) return '';
  const path=['M'+points[0].join(',')];
  for(let i=1;i<points.length-1;i++) {
    const corner=points[i];
    const before=points[i-1],after=points[i+1];
    const legIn=Math.hypot(before[0]-corner[0],before[1]-corner[1]);
    const legOut=Math.hypot(after[0]-corner[0],after[1]-corner[1]);
    const radius=Math.min(6,legIn/3,legOut/3);
    if(!radius) {path.push('L'+corner.join(','));continue;}
    const toward=(point,length)=>corner.map((value,axis)=>
      Math.round((value+(point[axis]-value)*radius/length)*100)/100).join(',');
    path.push('L'+toward(before,legIn),'Q'+corner.join(',')+' '+toward(after,legOut));
  }
  if(points.length>1) path.push('L'+points.at(-1).join(','));
  return path.join(' ');
}
export function createMinimap(onOpen, host) {
  const section=document.createElement('aside');
  section.className='echo-minimap';
  section.setAttribute('aria-label','校园小地图');
  const button=document.createElement('button');
  button.className='echo-map-button';button.type='button';button.setAttribute('aria-label','打开校园全图');
  button.addEventListener('click',onOpen);
  section.append(button);
  if (host) host.prepend(section);
  else document.body.append(section);

  let layers=null,bounds=originalBounds,pose=null,goal=null,route=null;
  let pattern='',series=0,sent=0,since=0,origin,pending=false,routeLine='';
  const views=[];
  let storyPoints=[];
  let teamPoints=[],teamSignature='';
  let thiefPoint=null;
  let worker, grid;
  function attach(host,overview=false) {
    const map=toSvg('svg',{viewBox:bounds.join(' '),'aria-hidden':'true',class:overview?'echo-vector-full':'echo-vector-map',preserveAspectRatio:overview?'xMidYMid meet':'xMidYMid slice'});
    const plane=toSvg('g');
    const land=toSvg('g');
    const lineBack=toSvg('path',{class:'echo-vector-line-back','vector-effect':'non-scaling-stroke'});
    const line=toSvg('path',{class:'echo-vector-line','vector-effect':'non-scaling-stroke'});
    const target=toSvg('g',{visibility:'hidden'});
    target.append(toSvg('path',{class:'echo-map-goal',d:'M0,-5 5,0 0,5 -5,0Z','vector-effect':'non-scaling-stroke'}));
    const pointer=toSvg('g',{visibility:'hidden'});
    pointer.append(toSvg('circle',{class:'echo-map-radar',r:7}),toSvg('path',{class:'echo-map-player',d:overview?'M0,-6 4.3,4 0,2 -4.3,4Z':'M0,-10 7,6 0,3 -7,6Z','vector-effect':'non-scaling-stroke'}));
    const mark=toSvg('circle',{class:'echo-map-selection',r:12,visibility:'hidden','vector-effect':'non-scaling-stroke'});
    const stories=toSvg('g',{'pointer-events':'none'});
    const dots=toSvg('g',{'pointer-events':'none'});
    const thiefDot=toSvg('g',{'pointer-events':'none',visibility:'hidden'});
    thiefDot.append(
      toSvg('circle',{class:'echo-map-thief-halo',r:10,fill:'#ef4444',opacity:'0.28'}),
      toSvg('circle',{class:'echo-map-thief',r:5.2,fill:'#ef4444',stroke:'#fffdf8','stroke-width':'1.6'})
    );
    plane.append(land,lineBack,line,stories,dots,thiefDot,target,pointer,mark);map.append(plane);
    host.prepend(map);
    const view={map,land,lineBack,line,target,pointer,mark,overview,stories,dots,thiefDot};
    if(layers) paint(view);
    views.push(view);
    paintStories(view);
    paintTeam(view);
    paintThief(view);
    draw(view);
    return map;
  }
  // 图标按「屏幕像素」定大小：小地图的 viewBox 是 260，全图的 viewBox 是整个校园，
  // 同一个世界尺寸在两张图上差出十倍，写死世界单位时全图里只剩 3~5 px，看着就像没画。
  function unitPerPx(view) {
    const box=(view.map.getAttribute('viewBox')||'').split(/\s+/).map(Number);
    const extent=Number.isFinite(box[2])&&box[2]>0?box[2]:(view.overview?(bounds?.[2]||1000):260);
    const rect=view.map.getBoundingClientRect?.();
    const px=(rect&&rect.width)||view.map.clientWidth||(view.overview?420:170);
    return extent/Math.max(1,px||1);
  }
  // 故事点图标按用户要求不再画在地图上（地图只留地形、路线、队友/好友）
  function paintStories(view) {
    view.stories.replaceChildren();
  }
  // 队友（绿）/ 好友（金）在全图上的位置，每 2 秒由服务端推一次
  function paintTeam(view) {
    const unit=unitPerPx(view);
    const nodes=teamPoints.map(point=>{
      return toSvg('circle',{
        cx:point.x,cy:point.z,r:unit*(point.mate?4.6:4.0),
        fill:point.mate?'#3ddc97':'#f2c14e',
        stroke:'#fffdf8','stroke-width':unit*1.2,
        opacity:point.mate?1:.92,
      });
    });
    // 名字只写在全图上：小地图只有 110px 宽，写上去会盖住半张地图
    const named=view.overview?teamPoints.filter(point=>point.name)
      .sort((a,b)=>(b.mate?1:0)-(a.mate?1:0)).slice(0,12):[];
    for(const point of named) {
      const label=toSvg('text',{
        class:'echo-map-peer-name',
        x:point.x,y:point.z-(view.overview?14:11),
        'text-anchor':'middle',
      });
      label.textContent=point.name;
      nodes.push(label);
    }
    view.dots.replaceChildren(...nodes);
  }
  function paintThief(view) {
    if(!view.thiefDot) return;
    if(!thiefPoint) {
      view.thiefDot.setAttribute('visibility','hidden');
      return;
    }
    const unit=unitPerPx(view);
    const [halo,dot]=view.thiefDot.children;
    halo.setAttribute('r',String(unit*(thiefPoint.hidden?6.5:9.5)));
    halo.setAttribute('opacity',thiefPoint.hidden?'0.16':'0.3');
    dot.setAttribute('r',String(unit*(thiefPoint.hidden?3.8:5.2)));
    dot.setAttribute('stroke-width',String(unit*1.4));
    view.thiefDot.setAttribute('transform',`translate(${thiefPoint.x} ${thiefPoint.z})`);
    view.thiefDot.setAttribute('visibility','visible');
  }
  function setThiefMarker(point) {
    thiefPoint=point&&Number.isFinite(point.x)&&Number.isFinite(point.z)?point:null;
    views.forEach(paintThief);
  }
  function setTeam(points) {
    const signature=points.map(point=>`${point.uid}:${Math.round(point.x)}:${Math.round(point.z)}:${point.mate?1:0}`).join('|');
    if(signature===teamSignature) return;
    teamSignature=signature;
    teamPoints=points;
    for(const view of views) paintTeam(view);
  }

  function setStoryPoints(points) {
    storyPoints=points;
    for(const view of views) paintStories(view);
  }
  function paint(v) {
    v.land.replaceChildren(...layers.map(layer=>layer.cloneNode(true)));
  }
  function draw(v) {
    const world=pose||{x:0,z:550,bearing:0};
    if(v.overview) {
      v.map.setAttribute('viewBox',bounds.join(' '));
    } else {
      const range=260;
      v.map.setAttribute('viewBox',[world.x-range/2,world.z-range/2,range,range].join(' '));
    }
    const extentKey=v.overview?'full':'near';
    if(v.extentKey!==extentKey||!v.unit) {
      v.extentKey=extentKey;
      v.unit=unitPerPx(v);
      paintStories(v);
      paintTeam(v);
    }
    v.line.setAttribute('d',routeLine);v.lineBack.setAttribute('d',routeLine);
    v.pointer.setAttribute('visibility',pose?'visible':'hidden');
    v.pointer.setAttribute('transform',`translate(${world.x} ${world.z}) rotate(${world.bearing}) scale(${v.overview?2.9:1})`);
    v.target.setAttribute('visibility',goal?'visible':'hidden');
    if(goal) v.target.setAttribute('transform',`translate(${goal.x} ${goal.z}) scale(${v.overview?2.45:1})`);
  }
  function render() {
    for(let i=views.length-1;i>=0;i--) {
      const view=views[i];
      if(!view.map.isConnected&&view.overview) views.splice(i,1);
      else draw(view);
    }
  }
  window.addEventListener('resize',()=>{
    for(const view of views) view.unit=null;
    render();
  },{passive:true});
  attach(button);
  fetch(new URL('../../assets/echo-campus-vector.svg?v=model-7d2b17d1',import.meta.url)).then(r=>{if(!r.ok)throw Error();return r.text();}).then(markup=>{
    const doc=new DOMParser().parseFromString(markup,'image/svg+xml');
    layers=[...doc.documentElement.children].filter(n=>n.localName==='path'||n.localName==='rect');
    if(!layers.length) throw Error('Missing map layers');
    for(const view of views) paint(view);
    render();
  }).catch(()=>{render();});
  fetch(new URL('../../assets/echo-map-grid.json?v=model-7d2b17d1',import.meta.url)).then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{
    bounds=data.bounds;
    grid=decodeGrid(data);
    worker=new Worker(new URL('./route-worker.js',import.meta.url),{type:'module'});
    worker.postMessage({type:'grid',config:data});
    worker.onmessage=({data})=>{
      if(data.id!==sent) return;
      pending=false;route=data.route;routeLine=pathData(route?.points);
      render();
    };
    worker.onerror=()=>{worker.terminate();worker=null;pending=false;render();};
    render();
  }).catch(()=>{render();});

  function update(current,target,cycling,now) {
    const next=target?`${target.x},${target.z},${cycling}`:'';
    const relocated=pose&&distance(pose,current)>80;
    const changed=next!==pattern||relocated;
    const shifted=!pose||distance(pose,current)>.08||Math.abs(pose.bearing-current.bearing)>.17;
    if(shifted) pose={...current};
    goal=target;
    if(changed) {
      pattern=next;series++;sent=series;route=null;routeLine='';origin=null;pending=false;
    }
    if(goal&&worker&&!pending&&(!origin||(now-since>1200&&distance(pose,origin)>7))) {
      since=now;origin=pose;
      pending=true;sent=++series;
      worker.postMessage({id:sent,from:pose,to:{x:goal.x,z:goal.z},cycling});
    }
    if(shifted||changed) render();
  }
  function turn(current) {
    if(!route?.points?.length) return goal;
    let index=0,best=Infinity;
    const points=route.points;
    for(let i=0;i+1<points.length;i++) {
      const [ax,az]=points[i],[bx,bz]=points[i+1];
      const dx=bx-ax,dz=bz-az,length=dx*dx+dz*dz;
      if(!length) continue;
      const t=Math.max(0,Math.min(1,((current.x-ax)*dx+(current.z-az)*dz)/length));
      const offset=Math.hypot(current.x-ax-t*dx,current.z-az-t*dz);
      if(offset<best) {index=i+1;best=offset;}
    }
    for(let i=index;i<points.length;i++) {
      const [x,z]=points[i];
      if(Math.hypot(current.x-x,current.z-z)>9) return {x,z};
    }
    return goal;
  }
  function walkableNear(point, radius) {
    if (!grid) return [];
    const {x,z,step,width,height,cells}=grid;
    const col=Math.round((point.x-x)/step), row=Math.round((point.z-z)/step);
    const reach=Math.ceil(radius/step);
    const candidates=[];
    for (let j=Math.max(0,row-reach);j<=Math.min(height-1,row+reach);j++) {
      for (let i=Math.max(0,col-reach);i<=Math.min(width-1,col+reach);i++) {
        if (!cells[j*width+i]) continue;
        const spot={x:x+i*step,z:z+j*step};
        const d=distance(spot,point);
        if (d<=radius) candidates.push({spot,d});
      }
    }
    return candidates.sort((a,b)=>a.d-b.d).map(({spot})=>spot);
  }

  function placePins(host, places, select, initial) {
    const upper=attach(host,true);
    const {mark}=views.at(-1);
    let selectedPin=null;
    function choose(place,pin=null) {
      selectedPin?.removeAttribute('aria-pressed');
      selectedPin=pin;
      pin?.setAttribute('aria-pressed','true');
      mark.setAttribute('cx',place.x);
      mark.setAttribute('cy',place.z);
      mark.setAttribute('visibility','visible');
      select(place);
    }
    const communities=new Set();
    const pins=places.map(place=>{
      const pin=document.createElement('button');
      pin.type='button';
      pin.className='echo-building-pin'+(place.landmark?' is-landmark':'');
      pin.setAttribute('aria-label',place.name);
      const community=place.category==='学生宿舍'&&place.name.match(/^第[一二三四]+社区/)?.[0];
      const landmark=place.landmark||['08_gym','sizheng_pavilion','zhixin_pavilion'].includes(place.id);
      const teaching=place.category==='教学科研'&&place.id!=='j02_photo_parking';
      let label;
      if (landmark||teaching||community&&!communities.has(community)) {
        if (community) communities.add(community);
        label=document.createElement('span');
        label.textContent=community||place.name;
        label.setAttribute('aria-hidden','true');
        pin.append(label);
      }
      pin.style.left=(100*(place.x-originalBounds[0])/originalBounds[2])+'%';
      pin.style.top=(100*(place.z-originalBounds[1])/originalBounds[3])+'%';
      pin.addEventListener('click',()=>choose(place,pin));
      pin.addEventListener('contextmenu',event=>{
        event.preventDefault();
        event.stopPropagation();
        choose(place,pin);
      });
      host.append(pin);
      return {place,pin,label};
    });
    // Every point remains selectable. Only hide text where two labels overlap.
    function layoutCaptions() {
      const occupied=[];
      for (const {pin,label} of pins) {
        if (!label) continue;
        const box=label.getBoundingClientRect();
        const overlap=occupied.some(r=>r.left<box.right+5&&r.right>box.left-5&&r.top<box.bottom+3&&r.bottom>box.top-3);
        pin.classList.toggle('label-crowded',overlap);
        if (!overlap) occupied.push(box);
      }
    }
    const captions=new ResizeObserver(()=>{
      if (!host.isConnected) {captions.disconnect();return;}
      if (host.hasAttribute('data-labels')) layoutCaptions();
    });
    captions.observe(host);
    if (initial) choose(initial,pins.find(item=>item.place===initial)?.pin);
    function dropMark(event) {
      const matrix=upper.getScreenCTM();
      if (!matrix) return;
      const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
      const building=pins.find(({place})=>{
        const bounds=place.footprint;
        return bounds&&point.x>=bounds.left&&point.x<=bounds.right&&point.y>=bounds.top&&point.y<=bounds.bottom;
      });
      if(building) {choose(building.place,building.pin);return;}
      choose({x:Math.round(point.x),z:Math.round(point.y),name:'自定义标点'});
    }
    upper.addEventListener('contextmenu',event=>{event.preventDefault();dropMark(event);});
    upper.addEventListener('click',dropMark);
    const toggleLabels=show=>{
      host.toggleAttribute('data-labels',show);
      if (show) layoutCaptions();
    };
    toggleLabels.pick=place=>choose(place);
    return toggleLabels;
  }
  return {element:section,update,turn,placePins,walkableNear,setStoryPoints,setTeam,setThiefMarker,routeDistance:()=>route?.distance};
}
