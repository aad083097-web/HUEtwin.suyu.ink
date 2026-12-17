import * as T from 'three';

// Only the drawing indices change. Rapier and bank queries already hold the original geometry.
// 地底那层平的兜底底板整块丢掉：它只在相机贴地/看穿地面时露出来，留着既占显存又会被面板重新打开。
export function separateUnderlay(model) {
  const bottom=new T.Group();
  bottom.name='地下兜底面 · 已移除';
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
    const rest=[];
    for(let i=0,k=0;i<n;i+=3) {
      const off=i===low[k];
      if(off) { k++; continue; }
      rest.push(at(i),at(i+1),at(i+2));
    }
    const slice=indices=>{
      const part=new T.BufferGeometry();
      for(const [key,attr] of Object.entries(g.attributes)) part.setAttribute(key,attr);
      part.setIndex(indices);
      part.boundingBox=g.boundingBox.clone();
      part.boundingSphere=g.boundingSphere?.clone()??null;
      return part;
    };
    count+=low.length;
    o.geometry=slice(rest);
    if(!rest.length) o.visible=false;
  });
  bottom.userData.triangles=0;
  bottom.userData.removed=count;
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

// 水面多边形比岸线内收了一圈，近看会露出一条湖底。把水面边界顶点沿水平外法线推出去，
// 让水压进岸坡下面（岸比水面高，多出来的一圈藏在草坡里，不会盖到岸上）。
const SHORE_OVERLAP = .45;
function pushShoreOut(source, distance) {
  const position = source.attributes.position;
  if (!position || position.count < 3) return source;
  const index = source.index;
  const at = i => (index ? index.getX(i) : i);
  const total = index ? index.count : position.count;
  const base = position.count + 1;
  const edges = new Map();
  for (let i = 0; i + 2 < total; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = at(i + k), b = at(i + (k + 1) % 3);
      const key = a < b ? a * base + b : b * base + a;
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  }
  let cx = 0, cz = 0;
  for (let i = 0; i < position.count; i++) { cx += position.getX(i); cz += position.getZ(i); }
  cx /= position.count; cz /= position.count;
  const ox = new Float32Array(position.count), oz = new Float32Array(position.count);
  const nudge = (a, x, z) => { ox[a] += x; oz[a] += z; };
  for (const [key, count] of edges) {
    if (count !== 1) continue;               // 只动海岸线（只被一个三角用到的边）
    const a = Math.floor(key / base), b = key % base;
    const tx = position.getX(b) - position.getX(a), tz = position.getZ(b) - position.getZ(a);
    const len = Math.hypot(tx, tz);
    if (len < 1e-6) continue;
    let nx = tz / len, nz = -tx / len;
    const mx = (position.getX(a) + position.getX(b)) * .5 - cx;
    const mz = (position.getZ(a) + position.getZ(b)) * .5 - cz;
    if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
    nudge(a, nx, nz);
    nudge(b, nx, nz);
  }
  const widened = source.clone();
  const out = widened.attributes.position;
  let touched = 0;
  for (let i = 0; i < out.count; i++) {
    if (!ox[i] && !oz[i]) continue;
    const len = Math.hypot(ox[i], oz[i]);
    if (len < 1e-6) continue;
    out.setX(i, out.getX(i) + (ox[i] / len) * distance);
    out.setZ(i, out.getZ(i) + (oz[i] / len) * distance);
    touched++;
  }
  if (touched) out.needsUpdate = true;
  return widened;
}

// simplify（可选）：把细划后的波面再做一次体素压缩。动画每帧会把 geometry 换回 wavy/flat，
// 所以减面必须在建 surfaces 之前做，放在外面改 mesh.geometry 会被下一帧覆盖回去。
export function animateLake(model,mobile,simplify) {
  const phase={value:0},strength={value:1};
  let triangles=0;
  const surfaces=[];
  model.traverse(o=>{
    if(!o.isMesh||!/(QGIS.*水面.*精工湖|lake__校园湖水)/.test(o.userData.name||o.name)) return;
    const flat=pushShoreOut(o.geometry,SHORE_OVERLAP);
    const wavy=refine(flat,mobile?2.55:1.9);
    o.geometry=simplify?simplify(wavy,2.4):wavy;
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
