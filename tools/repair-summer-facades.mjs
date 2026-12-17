// Operate on the integrated summer export, before Draco and zone splitting.
import { BoxGeometry } from '../libs/three/build/three.module.js';

export function repairSummer(doc, scene, groundFaces=[], seamFaces=[]) {
  const root=doc.getRoot(), buffer=root.listBuffers()[0];
  const nodes=new Map(root.listNodes().map(n=>[n.getName(),n]));
  if(!nodes.has('第二公共教学楼_4') || !nodes.has('校区_05-05_13')) return;
  const material=name=>root.listMaterials().find(m=>m.getName()===name);
  const solid=(name,color)=>doc.createMaterial(name).setBaseColorFactor([...color,1]).setDoubleSided(true);
  const trim=solid('窗洞铝框',[.112,.137,.166]);
  const door=solid('门扇深蓝灰',[.042,.075,.118]);
  const inset=solid('门扇磨砂面板',[.18,.29,.36]);
  // The covered walk faces away from the sun. Keep the opaque inserts legible in shade.
  inset.setEmissiveFactor([.04,.068,.085]);
  door.setEmissiveFactor([.013,.023,.035]);
  const handle=solid('门扇拉手',[.59,.61,.64]).setEmissiveFactor([.19,.2,.2]);
  function emit(name,mat,xyz,norm,idx,uv){
    if(!idx.length)return;
    const attr=(type,array)=>doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    const p=doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION',attr('VEC3',new Float32Array(xyz)))
      .setAttribute('NORMAL',attr('VEC3',new Float32Array(norm)))
      .setIndices(attr('SCALAR',new Uint32Array(idx)));
    if(uv)p.setAttribute('TEXCOORD_0',attr('VEC2',new Float32Array(uv)));
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)));
  }
  // Triangulated negative space only. Keep each group local to minimise
  // Draco quantisation error; rendering and Rapier use these same faces.
  for(const [faces,kind] of [[groundFaces,"表层闭合"],[seamFaces,"分区边缘"]]){
  const cells=new Map();
  for(const tri of faces){
    const [a,b,c]=tri;
    const cell=Math.floor(a[0]/120)+'_'+Math.floor(a[2]/120);
    if(!cells.has(cell))cells.set(cell,{xyz:[],uv:[],idx:[],normal:[]});
    const {xyz,uv,idx,normal}=cells.get(cell);
    const ny=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]);
    if(Math.abs(ny)<.000001)continue;
    for(const [x,h,z] of ny>0?tri:[a,c,b]){
      idx.push(xyz.length/3);
      xyz.push(x,h,z);
      normal.push(0,1,0);uv.push(x/6,z/6);
    }
  }
  for(const [cell,g] of cells)
    emit('校园草地 · '+kind+'_'+cell,material('航拍表面 · grass'),g.xyz,g.normal,g.idx,g.uv);
  }
  let seq=0;
  function box(label,mat,x,y,z,w,h,d){
    const g=new BoxGeometry(w,h,d).translate(x,y,z);
    const {position,normal,uv}=g.attributes;
    for(let i=0;i<uv.count;i++){
      uv.setXY(i,uv.getX(i)*(Math.abs(normal.getX(i))>.5?d:w)/3,uv.getY(i)*h/3);
    }
    emit(label+'_'+(++seq),mat,position.array,normal.array,g.index.array,uv.array);
    g.dispose();
  }
  const label='第二公共教学楼 · 连廊';
  const wall=(a,b,lo,hi,mat)=>box(label+'封墙',material(mat),(a+b)/2,(lo+hi)/2,-48.61,b-a,hi-lo,.34);
  wall(171.40,177.15,-.45,4.2,'石材 4');
  wall(171.40,177.15,4.2,7.84,'砖墙 3');
  wall(171.40,173.22,8.40,16.20,'砖墙 3');
  wall(175.16,177.15,8.40,16.20,'砖墙 3');
  wall(173.22,175.16,10.85,16.20,'砖墙 3');
  wall(171.40,177.15,17.13,21.76,'砖墙 3');
  function entrance(name,x,y,z,dir){
    function piece(mat,u,v,depth,w,h,d){
      const a=dir===0;
      box(name,mat,x+(a?depth:u),y+v,z+(a?u:depth*dir),a?d:w,h,a?w:d);
    }
    piece(door,0,1.215,0,1.96,2.45,.13);
    piece(trim,0,2.395,.085,2.04,.12,.10);
    for(const s of [-1,1]){
      piece(trim,s*.956,1.195,.085,.095,2.39,.10);
      piece(inset,s*.468,1.48,.071,.776,1.50,.025);
      piece(trim,s*.468,.36,.071,.776,.50,.025);
      piece(handle,s*.115,1.16,.132,.038,.52,.055);
      for(const v of [.93,1.39])piece(handle,s*.115,v,.103,.038,.038,.072);
    }
  }
  entrance(label+'北门',174.19,8.415,-48.55,1);
  entrance(label+'南门',174.19,8.415,-15.38,-1);
  const slab=nodes.get('校区_05-05_13');
  const sp=slab.getMesh().listPrimitives()[0];
  if(sp.getMaterial().getName()!=='校园材质 47'||sp.getIndices().getCount()!==36)throw Error('Check stair landing geometry');
  slab.dispose();
  // Replace the central two lights of the window band with a recessed doorway.
  // Masonry jambs meet the surviving side lights at their existing mullions.
  for(const z of [-10.65,-8.17])
    box('第一公共教学楼 · 门侧砖墙',material('砖墙 3'),-92.20,5.49,z,.36,2.68,.56);
  box('第一公共教学楼 · 门楣',material('砖墙 3'),-92.20,6.77,-9.41,.36,.38,2.02);
  box('第一公共教学楼 · 门槛',material('石材 4'),-91.99,4.16,-9.41,.83,.10,2.78);
  entrance('第一公共教学楼 · 平台门',-92.035,4.19,-9.41,0);
  // On the east facade, screen right is -Z. Reflect only the letters.
  const sign=nodes.get('校区_05-05_10').getMesh().listPrimitives()[0];
  const p=sign.getAttribute('POSITION').getArray(),n=sign.getAttribute('NORMAL').getArray(),indices=sign.getIndices().getArray();
  const letters=new Set();
  for(let i=0;i<p.length;i+=3)if(p[i]>-92&&p[i]<-91&&p[i+1]>19&&p[i+1]<21&&p[i+2]>-15&&p[i+2]<-5)letters.add(i/3);
  if(letters.size<1000)throw Error('Check sign coordinates');
  for(const i of letters){p[i*3+2]=-20-p[i*3+2];n[i*3+2]*=-1;}
  for(let i=0;i<indices.length;i+=3)if(letters.has(indices[i]))[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
  // Trace open edges only. The reveal spans the recess and the narrow outer
  // return overlaps the glass. No opaque backing over the illuminated pane.
  let count=0;
  for(const [name,node] of nodes){
    if(!/^(校区_|第一公共|第二公共|\d+_)/.test(name))continue;
    for(const prim of node.getMesh()?.listPrimitives()??[]){
      if(prim.getMaterial()?.getName()!=='玻璃 2')continue;
      const pos=prim.getAttribute('POSITION').getArray(),id=prim.getIndices().getArray();
      const edges=new Map(),xyz=[],norm=[],idx=[];
      const point=i=>Array.from(pos.subarray(3*i,3*i+3));
      for(let i=0;i<id.length;i+=3){
        const tri=[point(id[i]),point(id[i+1]),point(id[i+2])];
        const [a,b,c]=tri, u=b.map((v,k)=>v-a[k]),v=c.map((s,k)=>s-a[k]);
        const nx=u[1]*v[2]-u[2]*v[1],nz=u[0]*v[1]-u[1]*v[0],len=Math.hypot(nx,nz);
        if(len<.003||Math.abs(u[2]*v[0]-u[0]*v[2])>.06*len)continue;
        const keys=tri.map(q=>q.map(t=>Math.round(t*500)).join(','));
        for(let j=0;j<3;j++){
          const k=(j+1)%3,key=[keys[j],keys[k]].sort().join('/');
          if(edges.has(key)){edges.set(key,null);continue;}
          edges.set(key,[tri[j],tri[k],nx/len,nz/len]);
        }
      }
      function quad(a,b,c,d,N){
        const j=xyz.length/3;
        xyz.push(...a,...b,...c,...d);norm.push(...N,...N,...N,...N);idx.push(j,j+1,j+2,j,j+2,j+3);
      }
      for(const edge of edges.values()){
        if(!edge)continue;
        const [a,b,x,z]=edge,dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],l=Math.hypot(dx,dy,dz);
        if(l<.35||l>10||Math.min(Math.abs(dy),Math.hypot(dx,dz))>.045||Math.min(a[1],b[1])<.25)continue;
        const N=[x,0,z],V=[-z*dy/l,(z*dx-x*dz)/l,x*dy/l];
        const pt=(q,t,r)=>q.map((s,k)=>s+t*N[k]+r*V[k]);
        const depth=Math.abs(dy)<.05 ? .19 : .155;
        quad(pt(a,-.03,0),pt(b,-.03,0),pt(b,depth,0),pt(a,depth,0),V);
        quad(pt(a,depth,-.044),pt(b,depth,-.044),pt(b,depth,.044),pt(a,depth,.044),N);
        count++;
      }
      emit(name+' · 仅渲染用窗洞收边',trim,xyz,norm,idx);
    }
  }
  console.log('Window edges:',count,'sign vertices:',letters.size);
}
