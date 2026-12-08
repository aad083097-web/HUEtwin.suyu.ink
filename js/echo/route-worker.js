export function decodeGrid(config) {
  return {...config,cells:Uint8Array.from(atob(config.grid),char=>char.charCodeAt(0))};
}
function closest(grid,point) {
  const {x,z,step,width,height,cells}=grid;
  const cx=Math.round((point.x-x)/step),cz=Math.round((point.z-z)/step);
  let result=-1,score=Infinity;
  for(let row=Math.max(0,cz-10);row<=Math.min(height-1,cz+10);row++) {
    for(let col=Math.max(0,cx-10);col<=Math.min(width-1,cx+10);col++) {
      const i=row*width+col;
      if(!cells[i]) continue;
      const distance=Math.hypot(x+col*step-point.x,z+row*step-point.z);
      if(distance<score){result=i;score=distance;}
    }
  }
  return result;
}
class Queue {
  constructor(){this.items=[];}
  push(item) {
    let i=this.items.length;this.items.push(item);
    while(i) {
      const parent=(i-1)>>1;
      if(this.items[parent][0]<=item[0]) break;
      this.items[i]=this.items[parent];i=parent;
    }
    this.items[i]=item;
  }
  take() {
    const first=this.items[0],last=this.items.pop();
    if(!this.items.length) return first;
    let at=0;
    while(at*2+1<this.items.length) {
      let child=at*2+1;
      if(child+1<this.items.length&&this.items[child+1][0]<this.items[child][0]) child++;
      if(this.items[child][0]>=last[0]) break;
      this.items[at]=this.items[child];at=child;
    }
    this.items[at]=last;
    return first;
  }
}
const choices=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[-1,1],[1,-1]];
export function campusPath(grid,start,end,cycling=false) {
  const from=closest(grid,start),to=closest(grid,end);
  if(from<0||to<0) return null;
  const {width:w,height:h,step,cells,x,z}=grid;
  const column=i=>i%w,row=i=>Math.floor(i/w);
  const desiredX=column(to),desiredZ=row(to);
  const estimate=(cx,cz)=>Math.hypot(cx-desiredX,cz-desiredZ);
  const distances=new Float32Array(cells.length);distances.fill(Infinity);
  const done=new Uint8Array(cells.length);
  const parent=new Int32Array(cells.length);parent.fill(-1);
  const queue=new Queue();
  const weight=cycling?[Infinity,1,2.6,10]:[Infinity,1,1.04,7.5];
  distances[from]=0;queue.push([estimate(column(from),row(from)),from]);
  while(queue.items.length) {
    const [,index]=queue.take();
    if(done[index]) continue;
    done[index]=1;
    if(index===to) break;
    const cx=column(index),cz=row(index);
    for(const [dx,dz] of choices) {
      const nx=cx+dx,nz=cz+dz;
      if(nx<0||nx>=w||nz<0||nz>=h) continue;
      const other=nz*w+nx;
      if(!cells[other]||done[other]) continue;
      if(dx&&dz&&(!cells[cz*w+nx]||!cells[nz*w+cx])) continue;
      const length=dx&&dz?Math.SQRT2:1;
      const cost=distances[index]+length*(weight[cells[index]]+weight[cells[other]])*.5;
      if(cost>=distances[other]) continue;
      distances[other]=cost;parent[other]=index;
      queue.push([cost+estimate(nx,nz),other]);
    }
  }
  if(!done[to]) return null;
  const ids=[to];
  while(ids.at(-1)!==from) ids.push(parent[ids.at(-1)]);
  ids.reverse();
  const corners=ids.filter((i,n)=>n===0||n===ids.length-1||i-ids[n-1]!==ids[n+1]-i);
  const points=corners.map(i=>[x+column(i)*step,z+row(i)*step]);
  points.unshift([start.x,start.z]);points.push([end.x,end.z]);
  let length=0;
  for(let i=1;i<points.length;i++) length+=Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]);
  return {points,distance:Math.round(length)};
}
if(typeof self!=='undefined'&&typeof document==='undefined') {
  let grid;
  self.addEventListener('message',({data})=>{
    if(data?.type==='grid') {grid=decodeGrid(data.config);return;}
    if(!grid) return;
    const {id,from,to,cycling}=data;
    self.postMessage({id,route:campusPath(grid,from,to,cycling)});
  });
}
