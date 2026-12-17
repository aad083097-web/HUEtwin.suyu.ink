// 输入 pack-integrated-campus.mjs --uncompressed 的盛夏整校包（已修复碑、窗洞和接缝）。
// node tools/build-voxel-campus.mjs <整校.glb> <输出目录>
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const cli = '/Users/suyu/.npm-global/lib/node_modules/@gltf-transform/cli/node_modules';
const { NodeIO } = await import(cli + '/@gltf-transform/core/dist/index.js');
const { ALL_EXTENSIONS } = await import(cli + '/@gltf-transform/extensions/dist/index.js');
const { prune, dedup, draco } = await import(cli + '/@gltf-transform/functions/dist/index.js');
const draco3d = (await import(cli + '/draco3dgltf/draco3dgltf.js')).default;
const sharp = (await import(cli + '/sharp/lib/index.js')).default;
const [source, out] = process.argv.slice(2);
if (!source || !out) throw new Error('请指定盛夏整校包和输出目录');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'draco3d.decoder': await draco3d.createDecoderModule(),
});
const doc = await io.read(source);
const root = doc.getRoot();
const scene = root.listScenes()[0];
const buffer = root.listBuffers()[0];
const attr = (type, values) => doc.createAccessor().setType(type).setArray(values).setBuffer(buffer);
const rgb = hex => [hex >> 16, hex >> 8 & 255, hex & 255];

// 原创平铺图案，每米 16 个像素。纹理跨过合并后的长面连续重复。
const palette = {
  brick: 0xbb6045, roof: 0x485468, stone: 0xb6ad9b, metal: 0x575b66,
  tile: 0xddd5bc, glass: 0x689bb3, grass: 0x71a941, dirt: 0xa37952, bank: 0x986b47,
  road: 0x60626b, walk: 0xcf927c, wood: 0x895736, red: 0xa93b28,
};
function pixel(kind, x, y) {
  const hash = (a,b) => {
    const r = Math.sin(a * 89.3 + b * 36.7) * 54321.76;
    return r - Math.floor(r);
  };
  let color = palette[kind];
  const u = x % 16, v = y % 16;
  const grain = hash(x,y) - .5;
  const cluster = hash(x >> 1, y >> 1) - .5;
  let light = 1 + grain * .13 + cluster * .09;
  if (kind === 'brick' || kind === 'walk') {
    const row = y >> 3, col = x + (row % 2) * 8;
    light += (hash(col >> 4, row) - .5) * .23;
    if (col % 16 === 0 || y % 8 === 0) light *= .72;
    else if (col % 16 === 1 || y % 8 === 1) light += .09;
  } else if (kind === 'glass') {
    if (u === 0 || v === 0) color = 0x354553;
    else if (u === 1 || v === 1) color = 0x9abac3;
    else if ([5,6,9].includes(u + v) || u + v === 22) color = 0xa9d9e2;
    light = 1.06 - v * .013;
  } else if (kind === 'grass' || kind === 'dirt' || kind === 'bank') {
    light += cluster * .21 + grain * .19 + .10 * (hash(x >> 3, y >> 3) - .5);
    if (kind === 'bank' && y%4 < 2 + (hash(x>>1,y>>2)>.58 ? 1 : 0)) color = 0x628e35;
    if (kind === 'grass' && hash(x >> 2, y >> 2) > .73) {
      if ((y % 4 === 1 && x % 4 === 2) || (y % 4 === 2 && x % 4 === 1)) color = 0xb1d560;
    }
    if (kind === 'dirt' && hash(x,y) > .945) color = 0xb9aa89;
  } else if (kind === 'wood') {
    light += (hash(x, y >> 3) - .5) * .34;
    if (!u || !v) light *= .75;
  } else if (kind !== 'road') {
    if (!u || !v) light *= .78;
    else if (u === 1 || v === 1) light *= 1.08;
    light += .12 * (hash(x >> 4, y >> 4) - .5);
  }
  return rgb(color).map(c => Math.min(255, Math.round(c * light)));
}
const textures = {};
for (const kind of Object.keys(palette)) {
  const data = Buffer.alloc(64 * 64 * 3);
  for (let i = 0; i < 4096; i++) data.set(pixel(kind, i % 64, i >> 6), 3 * i);
  const image = await sharp(data, {raw:{width:64,height:64,channels:3}}).webp({lossless:true}).toBuffer();
  textures[kind] = doc.createTexture('方块 · ' + kind).setImage(image).setMimeType('image/webp');
}
function textured(mat, kind) {
  mat.setBaseColorFactor([1,1,1,1]).setMetallicFactor(0).setRoughnessFactor(.91)
    .setBaseColorTexture(textures[kind]).setDoubleSided(true);
  mat.getBaseColorTextureInfo().setMagFilter(9728).setMinFilter(9986);
  return mat;
}
const labels = {
  brick:'砖墙 3', glass:'玻璃 2', roof:'方块 · 瓦顶', stone:'方块 · 基石', metal:'方块 · 铁灰',
  tile:'方块 · 米白面板', red:'方块 · 朱漆', wood:'方块 · 栋梁', grass:'航拍表面 · grass', dirt:'方块 · 泥土', bank:'方块 · 侧土',
};
const materials = new Map();
for (const [kind, name] of Object.entries(labels)) materials.set(kind, textured(doc.createMaterial(name),kind));

// 以建筑归属与材质共同标识方块，保留点击拾取与分区剔除。
const owners = new Map();
const surfaces = [null];
function surface(parent, kind) {
  if (!owners.has(parent)) owners.set(parent, new Map());
  const kinds = owners.get(parent);
  if (!kinds.has(kind)) {
    kinds.set(kind, surfaces.length);
    surfaces.push({ parent, kind, pos:[], norm:[], uv:[], indices:[] });
  }
  return kinds.get(kind);
}
const stats = {blocks:0, exposed:0, quads:0, groundCells:0};
function face(id, axis, sign, origin, width, height) {
  const dst = surfaces[id], base = dst.pos.length / 3;
  const u = (axis + 1) % 3, v = (axis + 2) % 3;
  const n = [0,0,0];
  n[axis] = sign;
  for (const [du,dv] of [[0,0],[width,0],[width,height],[0,height]]) {
    const p = origin.slice();
    p[u] += du;
    p[v] += dv;
    dst.pos.push(...p);
    dst.norm.push(...n);
    dst.uv.push((axis === 0 ? p[2] : p[0]) / 4, (axis === 1 ? p[2] : -p[1]) / 4);
  }
  if (sign > 0) dst.indices.push(base,base+1,base+2,base,base+2,base+3);
  else dst.indices.push(base,base+2,base+1,base,base+3,base+2);
  stats.quads++;
}
// Consume maximal equal rectangles in each slice. The sign encodes the face direction.
function rectangles(mask, size, emit) {
  for (let i = 0; i < mask.length; i++) {
    const id = mask[i];
    if (!id) continue;
    const x = i % size, y = Math.floor(i / size);
    let w = 1, h = 1;
    while (x + w < size && mask[i + w] === id) w++;
    rows: while (y + h < size) {
      for (let j = 0; j < w; j++) if (mask[i + h * size + j] !== id) break rows;
      h++;
    }
    for (let j = 0; j < h; j++) mask.fill(0, i + j * size, i + j * size + w);
    emit(id,x,y,w,h);
  }
}

// Project onto the dominant plane. Sampling at cell centres keeps fine trim
// from becoming a metre-thick slab. Winding can vary in the original export.
function raster(a,b,c,axis,step,visit) {
  const u = (axis + 1) % 3, v = (axis + 2) % 3;
  const du = b[u]-a[u], dv = b[v]-a[v], eu = c[u]-a[u], ev = c[v]-a[v];
  const det = du * ev - dv * eu;
  if (Math.abs(det) < 1e-7) return;
  const x0 = Math.ceil(Math.min(a[u],b[u],c[u])/step-.5);
  const y0 = Math.ceil(Math.min(a[v],b[v],c[v])/step-.5);
  const x1 = Math.floor(Math.max(a[u],b[u],c[u])/step-.5);
  const y1 = Math.floor(Math.max(a[v],b[v],c[v])/step-.5);
  for (let y=y0; y<=y1; y++) for (let x=x0; x<=x1; x++) {
    const dx=(x+.5)*step-a[u], dy=(y+.5)*step-a[v];
    const s=(dx*ev-dy*eu)/det, t=(dy*du-dx*dv)/det;
    if (s >= -1e-6 && t >= -1e-6 && s+t <= 1.000001)
      visit(x,y,a[axis]+s*(b[axis]-a[axis])+t*(c[axis]-a[axis]));
  }
}

const SIZE = 32;
const strides = [1,SIZE,SIZE*SIZE];
const key = (x,y,z) => x + y * 16384 + z * 16384 * 16384;
const buildings = new Map(), pavilions = new Map();
const priority = {metal:1,stone:2,tile:3,brick:4,roof:5,wood:6,red:7,glass:8};
function putBlock(chunks,x,y,z,id) {
  const origin = [x & -SIZE, y & -SIZE, z & -SIZE];
  const k = key(...origin);
  let chunk = chunks.get(k);
  if (!chunk) {
    chunk = {origin, cells:new Uint16Array(SIZE**3)};
    chunks.set(k,chunk);
  }
  const i = (x-origin[0]) + (y-origin[1])*SIZE + (z-origin[2])*SIZE*SIZE;
  const prev = chunk.cells[i];
  if (!prev) stats.blocks++;
  if (!prev || priority[surfaces[id].kind] > priority[surfaces[prev].kind]) chunk.cells[i]=id;
}
function meshBlocks(chunks,step) {
  const mask = new Int32Array(SIZE*SIZE);
  for (const {origin,cells} of chunks.values()) for (let axis=0; axis<3; axis++) {
    const u=(axis+1)%3, v=(axis+2)%3;
    const offset = strides[axis], neighbour = origin.slice();
    neighbour[axis] -= SIZE;
    const before = chunks.get(key(...neighbour))?.cells;
    neighbour[axis] += 2*SIZE;
    const after = chunks.get(key(...neighbour))?.cells;
    for (let slice=0; slice<=SIZE; slice++) {
      let any = false;
      for (let j=0; j<SIZE; j++) for (let i=0; i<SIZE; i++) {
        const k = slice*offset + j*strides[v] + i*strides[u];
        const a = slice ? cells[k-offset] : before?.[k+(SIZE-1)*offset];
        const b = slice < SIZE ? cells[k] : after?.[k-SIZE*offset];
        if (a && !b && slice>0) mask[j*SIZE+i] = a;
        else if (b && !a && slice<SIZE) mask[j*SIZE+i] = -b;
        else continue;
        stats.exposed++;
        any=true;
      }
      if (any) rectangles(mask,SIZE,(id,x,y,w,h)=>{
        const p=origin.slice();
        p[axis]+=slice; p[u]+=x; p[v]+=y;
        face(Math.abs(id),axis,Math.sign(id),p.map(value=>value*step),w*step,h*step);
      });
    }
  }
  chunks.clear();
}

// Hills: half-metre cells, 25 cm risers below the 32 cm walking limit.
// Keep surveyed shorelines, narrow road edges and the exact low ground.
const hills = new Map();
const tileSize = 128;
function hill(x,z,h,path) {
  if (h < .32) return;
  const ox = x & -tileSize, oz = z & -tileSize;
  const k = key(ox,0,oz);
  if (!hills.has(k)) hills.set(k,{ox,oz,levels:new Int32Array(tileSize**2)});
  const {levels} = hills.get(k), i=(x-ox)*tileSize+z-oz;
  const next = Math.max(2, Math.round(h*4));
  if (!levels[i]) stats.groundCells++;
  if (next > Math.abs(levels[i]) || (path && next === Math.abs(levels[i]))) levels[i] = path ? -next : next;
}
function levelAt(x,z) {
  const mask = tileSize-1;
  return Math.abs(hills.get(key(x & ~mask,0,z & ~mask))?.levels[(x & mask)*tileSize+(z & mask)] || 1);
}
function meshHills() {
  for (const {ox,oz,levels} of hills.values()) {
    const parent=doc.createNode('方块地形_' + ox + '_' + oz);
    scene.addChild(parent);
    const turf=surface(parent,'grass'), soil=surface(parent,'dirt'), bank=surface(parent,'bank');
    rectangles(levels.slice(),tileSize,(h,z,x,w,d)=>{
      face(h<0 ? soil : turf,1,1,[(ox+x)/2,Math.abs(h)/4,(oz+z)/2],w/2,d/2);
    });
    for (const axis of [0,2]) for (const sign of [-1,1]) {
      for (let row=0;row<tileSize;row++) {
        const wall = col => {
          const x=ox+(axis===0 ? row : col), z=oz+(axis===0 ? col : row);
          const top=levelAt(x,z), low=levelAt(x+(axis===0 ? sign : 0),z+(axis===2 ? sign : 0));
          return top>low ? top*1024+low : 0;
        };
        for (let col=0;col<tileSize;) {
          const id=wall(col);
          if (!id) {col++; continue;}
          let end=col+1;
          while (end<tileSize && wall(end)===id) end++;
          const low=id%1024, top=Math.floor(id/1024);
          const p=[ox/2,low/4,oz/2];
          p[axis]+=(row+(sign>0 ? 1 : 0))/2;
          p[2-axis]+=col/2;
          const span=(end-col)/2, rise=(top-low)/4;
          face(top-low===1 ? bank : soil,axis,sign,p,axis===0 ? rise : span,axis===0 ? span : rise);
          col=end;
        }
      }
    }
  }
}
function buildingKind(name) {
  if (/玻璃|内嵌窗|天窗|采光板|^校园材质 (52|63)$/.test(name)) return 'glass';
  if (/砖墙|陶砖|陶板|红窗套/.test(name)) return 'brick';
  if (/屋面|瓦面|脊瓦|筒瓦|彩钢瓦|防水卷材|压顶|封檐|^校园材质 (58|60)$/.test(name)) return 'roof';
  if (/朱红|红色饰面|红棕/.test(name)) return 'red';
  if (/檐板|木构|木色|梁枋/.test(name)) return 'wood';
  if (/金属|氧化铝|锌灰|石墨|窗框|门扇|^校园材质 (10|62)$/.test(name)) return 'metal';
  if (/石材|灰石|花岗岩|^校园材质 48$/.test(name)) return 'stone';
  if (/住宅墙面|铝板|瓷板|干挂板|暖白立柱|^校园材质 (0|61)$/.test(name)) return 'tile';
}
function groundKind(name) {
  if (/航拍表面 · grass|操场草坪|草球场 1/.test(name)) return 'grass';
  if (/精工湖土质步道/.test(name)) return 'dirt';
  if (/^道路 7$|^校园材质 47$/.test(name)) return 'road';
  if (/浅砖红铺砖/.test(name)) return 'walk';
  if (/栈道/.test(name)) return 'wood';
  if (/浅灰石砖|铺装 5|水泥石子|浅灰路缘|混凝土|石阶/.test(name)) return 'stone';
}
const districts = new Map();
function parentFor(node, x, z) {
  const parent=node.getParentNode();
  if (parent?.getName()) return parent;
  const group = [Math.floor(x/150),Math.floor(z/150)].join('_');
  if (!districts.has(group)) {
    const district=doc.createNode('方块校区_' + group);
    scene.addChild(district);
    districts.set(group,district);
  }
  return districts.get(group);
}
function planarUV(prim, positions) {
  const uv = new Float32Array(positions.length/3*2);
  const normals = prim.getAttribute('NORMAL')?.getArray();
  for (let i=0,j=0;i<positions.length;i+=3,j+=2) {
    const vertical=normals && Math.abs(normals[i+1])<.5;
    uv[j] = positions[vertical && Math.abs(normals[i])>.6 ? i+2 : i]/4;
    uv[j+1] = (vertical ? -positions[i+1] : positions[i+2])/4;
  }
  prim.setAttribute('TEXCOORD_0',attr('VEC2',uv));
}
for (const node of root.listNodes()) {
  const mesh=node.getMesh();
  if (!mesh) continue;
  if (mesh.listPrimitives().length !== 1 || node.getWorldMatrix().some((x,i)=>x!==(i%5===0 ? 1 : 0)))
    throw new Error('需要已应用变换的单材质网格 ' + node.getName());
  const prim=mesh.listPrimitives()[0], mat=prim.getMaterial(), name=mat.getName();
  const label=node.getName();
  if (/百叶横片|仅渲染用窗洞收边/.test(label) || /窗台 · 浅灰石|遮阳格栅|通风网|深铜百叶|空调外机外壳|瓦楞/.test(name)) {
    node.dispose();
    continue;
  }
  const pos=prim.getAttribute('POSITION'), points=pos.getArray();
  const min=pos.getMin([]), max=pos.getMax([]);
  const ground=groundKind(name);
  const hillSurface = (name==='航拍表面 · grass' || ground==='dirt') && max[1]>.55;
  const kind=buildingKind(name);
  const pavilion = /^(思政亭|知心亭)__/.test(label);
  const step = pavilion ? .25 : 1;
  const chunks = pavilion ? pavilions : buildings;
  // Protect the title stones, steps, railings, bridges and door clearances.
  // 南广场旗杆和顶帽直径只有 24 cm，保留原件以贴合旗面。
  const exact = /^校区_06-07_(?:p1_)?2$|校区_06-05_5$|东门景石|南门_|楼梯|台阶|连廊|平台|栈道|校名|国旗|校旗|护栏|踏步|封墙|门扇|水岸亲水亭|立柱|木柱|宝顶|梁枋|门楣|门侧砖墙/.test(label)
    || /护栏|门扇/.test(name) || max[1]<1.1 || max[2]<-820 || min[2]>1150 || min[0]>1250 || max[0]<-1250;
  if (ground || (kind && exact)) {
    textured(mat, ground || kind);
    planarUV(prim,points);
  }
  if (!hillSurface && (!kind || exact)) continue;
  const idx=prim.getIndices().getArray(), keep=[];
  const id=hillSurface ? null : surface(parentFor(node,(min[0]+max[0])/2,(min[2]+max[2])/2),kind);
  const a=[],b=[],c=[];
  for (let i=0;i<idx.length;i+=3) {
    for (let j=0;j<3;j++) {
      a[j]=points[idx[i]*3+j]; b[j]=points[idx[i+1]*3+j]; c[j]=points[idx[i+2]*3+j];
    }
    if (hillSurface) {
      if (Math.min(a[1],b[1],c[1])<=.4) keep.push(idx[i],idx[i+1],idx[i+2]);
      if (Math.max(a[1],b[1],c[1])>=.32) raster(a,b,c,1,.5,(z,x,h)=>hill(x,z,h,ground==='dirt'));
      continue;
    }
    // Small steps and low plinths remain walkable; do not extrude a floor into a wall.
    const upper = Math.max(a[1],b[1],c[1]);
    // The elevated Basic II walkway is exported across two unnamed grid
    // meshes. Its 8.42 m deck meets two unsnapped doors and a stair flight.
    const onBridge = upper > 5 && upper < 11.5 &&
      Math.max(a[0],b[0],c[0]) >= 170 && Math.min(a[0],b[0],c[0]) <= 179 &&
      Math.max(a[2],b[2],c[2]) >= -49 && Math.min(a[2],b[2],c[2]) <= -15;
    if (onBridge) {
      keep.push(idx[i],idx[i+1],idx[i+2]);
      continue;
    }
    if ((kind==='metal' || kind==='stone') && upper<5.6 &&
        Math.max(...a.map((value,j)=>Math.max(Math.abs(value-b[j]),Math.abs(value-c[j]))))<.28) continue;
    if (upper<.68 || (kind==='stone' && upper<5.6)) {
      keep.push(idx[i],idx[i+1],idx[i+2]);
      continue;
    }
    const dx=b[0]-a[0], dy=b[1]-a[1], dz=b[2]-a[2];
    const ex=c[0]-a[0], ey=c[1]-a[1], ez=c[2]-a[2];
    const nx=Math.abs(dy*ez-dz*ey), ny=Math.abs(dz*ex-dx*ez), nz=Math.abs(dx*ey-dy*ex);
    const axis=nx>ny && nx>nz ? 0 : ny>nz ? 1 : 2;
    if (!pavilion && kind==='metal' && Math.max(nx,ny,nz)<.38) continue;
    raster(a,b,c,axis,step,(u,v,h)=>{
      const d=Math.floor(h/step+1e-5);
      if (axis===0) putBlock(chunks,d,u,v,id);
      if (axis===1) putBlock(chunks,v,d,u,id);
      if (axis===2) putBlock(chunks,u,v,d,id);
    });
  }
  if (!keep.length) node.dispose();
  else {
    if (hillSurface) {
      for (let i=1;i<points.length;i+=3) points[i]=Math.min(points[i],.31);
    } else {
      textured(mat,kind);
      planarUV(prim,points);
    }
    prim.setIndices(attr('SCALAR',new Uint32Array(keep)));
  }
}
console.log('栅格化',stats, buildings.size, hills.size);
meshBlocks(buildings,1);
meshBlocks(pavilions,.25);
meshHills();
console.log('合并',stats);
for (const dst of surfaces.slice(1)) {
  if (!dst.indices.length) continue;
  const prim = doc.createPrimitive().setMaterial(materials.get(dst.kind))
    .setAttribute('POSITION',attr('VEC3',new Float32Array(dst.pos)))
    .setAttribute('NORMAL',attr('VEC3',new Float32Array(dst.norm)))
    .setAttribute('TEXCOORD_0',attr('VEC2',new Float32Array(dst.uv)))
    .setIndices(attr('SCALAR',new Uint32Array(dst.indices)));
  const label = dst.parent.getName() + ' · ' + (dst.kind==='grass' ? '方块草地' : labels[dst.kind]);
  const node = doc.createNode(label).setMesh(doc.createMesh().addPrimitive(prim));
  node.setExtras({voxel:dst.kind});
  dst.parent.addChild(node);
  dst.pos=dst.norm=dst.uv=dst.indices=null;
}
await doc.transform(prune(), dedup({keepUniqueNames:true}), draco({quantizePosition:16,quantizeNormal:8,quantizeTexcoord:13}));
const glb=Buffer.from(await io.writeBinary(doc));
const archive=gzipSync(glb,{level:9});
mkdirSync(out,{recursive:true});
function asset(data,ext) {
  const revision=createHash('sha256').update(data).digest('hex').slice(0,16);
  const file='campus-'+revision+ext;
  writeFileSync(join(out,file),data);
  return {file,revision,bytes:data.length};
}
const manifest = {
  version:2,style:'voxel',model:{...asset(glb,'.glb'),gzip:asset(archive,'.glb.gz')},
  terrain:[],buildingZones:[],referenceBounds:[-829,-3.6,-641.2,840,46.1,645.5],
};
writeFileSync(join(out,'manifest-campus-stream-voxel.json'),JSON.stringify(manifest,null,2)+'\n');
const triangles = root.listMeshes().reduce((n,m)=>n+m.listPrimitives()[0].getIndices().getCount()/3,0);
console.log({triangles, ...manifest.model});
