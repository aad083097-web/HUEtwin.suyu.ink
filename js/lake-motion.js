import * as T from 'three';

// Only the drawing indices change. Rapier and bank queries already hold the original geometry.
export function separateUnderlay(model) {
  const bottom=new T.Group();
  bottom.name='地下兜底面 · 测试';
  bottom.visible=false;
  let count=0;
  model.updateWorldMatrix(true,true);
  const inverse=model.matrixWorld.clone().invert();
  model.traverse(o=>{
    if(!o.isMesh||o.isInstancedMesh||Array.isArray(o.material)) return;
    const g=o.geometry,p=g.attributes.position;
    if(!p||p.count<3) return;
    const local=inverse.clone().multiply(o.matrixWorld), e=local.elements;
    if(!g.boundingBox) g.computeBoundingBox();
    const box=g.boundingBox.clone().applyMatrix4(local);
    if(box.min.y > -3.54 || box.max.y < -3.60) return;
    const flat=i=>Math.abs(e[1]*p.getX(i)+e[5]*p.getY(i)+e[9]*p.getZ(i)+e[13]+3.57)<.035;
    const n=g.index?.count??p.count, at=i=>g.index?g.index.getX(i):i;
    const low=[];
    for(let i=0;i<n;i+=3) if(flat(at(i))&&flat(at(i+1))&&flat(at(i+2))) low.push(i);
    if(!low.length) return;
    const base=[],rest=[];
    for(let i=0,k=0;i<n;i+=3) {
      const off=i===low[k];
      if(off) k++;
      (off?base:rest).push(at(i),at(i+1),at(i+2));
    }
    const slice=indices=>{
      const part=new T.BufferGeometry();
      for(const [key,attr] of Object.entries(g.attributes)) part.setAttribute(key,attr);
      part.setIndex(indices);
      part.boundingBox=g.boundingBox.clone();
      part.boundingSphere=g.boundingSphere?.clone()??null;
      return part;
    };
    const layer=new T.Mesh(slice(base),o.material);
    layer.applyMatrix4(local);
    layer.userData.skipBatch=true;
    layer.raycast=()=>{};
    bottom.add(layer);
    count+=low.length;
    o.geometry=slice(rest);
    if(!rest.length) o.visible=false;
  });
  bottom.userData.triangles=count;
  model.add(bottom);
  return bottom;
}

// Split long lake triangles along their longest edge. Shared edges get identical midpoints.
function refine(g,step) {
  const p=g.attributes.position,xyz=[],ids=new Map(),idx=[],mid=new Map(),edges=new Set();
  function vertex(x,y,z) {
    const key=Math.round(x*10000)+','+Math.round(z*10000);
    if(!ids.has(key)){ids.set(key,xyz.length/3);xyz.push(x,y,z);}
    return ids.get(key);
  }
  const read=i=>{const j=g.index?g.index.getX(i):i;return vertex(p.getX(j),p.getY(j),p.getZ(j));};
  const key=(a,b)=>Math.min(a,b)*10000000+Math.max(a,b);
  const d=(a,b)=>(xyz[a*3]-xyz[b*3])**2+(xyz[a*3+2]-xyz[b*3+2])**2;
  const bank=new Set();
  function split(a,b,c) {
    const ab=d(a,b),bc=d(b,c),ca=d(c,a);
    if(Math.max(ab,bc,ca)<=step*step){idx.push(a,b,c);return;}
    if(bc>ab&&bc>=ca) [a,b,c]=[b,c,a];
    else if(ca>ab&&ca>bc) [a,b,c]=[c,a,b];
    const k=key(a,b);
    if(!mid.has(k)){
      const m=vertex((xyz[a*3]+xyz[b*3])/2,xyz[a*3+1],(xyz[a*3+2]+xyz[b*3+2])/2);
      mid.set(k,m);
      if(edges.has(k)){bank.add(m);edges.add(key(a,m));edges.add(key(m,b));}
    }
    const m=mid.get(k);
    split(a,m,c);split(m,b,c);
  }
  const triangles=[];
  for(let i=0;i<(g.index?.count??p.count);i+=3) {
    const a=read(i),b=read(i+1),c=read(i+2);
    triangles.push([a,b,c]);
    for(const k of [key(a,b),key(b,c),key(c,a)]) if(!edges.delete(k)) edges.add(k);
  }
  for(const k of edges){bank.add(Math.floor(k/10000000));bank.add(k%10000000);}
  for(const tri of triangles) split(...tri);
  const out=new T.BufferGeometry();
  out.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  out.setAttribute('waveWeight',new T.Float32BufferAttribute(Array.from({length:xyz.length/3},(_,i)=>bank.has(i)?0:1),1));
  out.setIndex(idx);out.computeVertexNormals();
  return out;
}

export function animateLake(model,mobile) {
  const phase={value:0},strength={value:1};
  let triangles=0;
  const surfaces=[];
  model.traverse(o=>{
    if(!o.isMesh||!/(QGIS.*水面.*精工湖|lake__校园湖水)/.test(o.userData.name||o.name)) return;
    const flat=o.geometry;
    o.geometry=refine(flat,mobile?2.55:1.9);
    surfaces.push({o,flat,wavy:o.geometry});
    triangles+=o.geometry.index.count/3;
    o.userData.skipBatch=true;
    const mat=o.material,compile=mat.onBeforeCompile,cache=mat.customProgramCacheKey();
    mat.onBeforeCompile=(shader,renderer)=>{
      compile(shader,renderer);
      Object.assign(shader.uniforms,{lakePhase:phase,lakeStrength:strength});
      shader.vertexShader='uniform float lakePhase,lakeStrength; attribute float waveWeight;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec2 qLake=position.xz;
        float swellA=dot(qLake,vec2(.72,.34))-lakePhase*1.86;
        float swellB=dot(qLake,vec2(-.46,.86))-lakePhase*2.43;
        transformed.y+=waveWeight*lakeStrength*(.045*sin(swellA)+.024*sin(swellB));
      `);
    };
    mat.customProgramCacheKey=()=>cache+'-wave';
    mat.needsUpdate=true;
  });
  return {triangles,update(t,ice,enabled){
    phase.value=t;
    strength.value=enabled?1-T.MathUtils.smoothstep(ice,.4,.92):0;
    for(const {o,flat,wavy} of surfaces)o.geometry=strength.value>0?wavy:flat;}};
}
