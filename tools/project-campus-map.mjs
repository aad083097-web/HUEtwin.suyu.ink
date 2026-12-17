// Pipe model-local triangles to build-campus-map.py. All material variants share this layout.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Matrix4, Quaternion, Vector3 } from '../libs/three/build/three.module.js';
import { gunzipSync } from 'node:zlib';

const read = path => readFileSync(new URL('../'+path,import.meta.url));
const base='models/campus-blocks/';
const manifest=JSON.parse(read(base+'manifest-campus-stream-original.json'));
const file=gunzipSync(read(base+manifest.model.gzip.file));
const size=file.readUInt32LE(12);
const g=JSON.parse(file.subarray(20,20+size));
const factory=createRequire(import.meta.url)('../libs/draco/draco_wasm_wrapper.js');
const d=await factory({wasmBinary:read('libs/draco/draco_decoder.wasm')});

function layer(name,mat) {
  if (/^QGIS 水面/.test(name)) return 'water';
  if (/湖心岛植被/.test(name)) return 'island';
  if (/^(思政亭|知心亭)__亭 · 深青灰瓦面/.test(name)) return 'pavilion';
  if (/^(第一操场|第三操场|体育中心)__球场绿色/.test(name)) return 'infield';
  if (/第一操场蓝色跑道|体育中心__蓝色跑道/.test(name)) return 'blue';
  if (/第三操场__红色跑道/.test(name)) return 'red';
  if (/浅灰屋面|平屋面|白色屋盖|金属屋盖|运动区小楼屋面|银白屋顶|基础[一二] · 屋面$|深灰防水屋面|铸新碑浅色纹理石材/.test(name)
    || /校门重做_深灰屋面|湿地小楼浅灰屋面|精工湖平房_浅灰平屋面/.test(mat)) return 'buildings';
  if (/^校园道路$|沥青路面|环道沥青/.test(mat) || name.includes('连续沥青车行面')) return 'roads';
  if (/土质步道|健身步道/.test(mat)) return 'trail';
  if (/浅砖红铺砖|淡黄地砖|中性灰水泥石子|浅色铺装|广场浅灰石砖|石碑淡红铺装|外环灰石铺装/.test(mat)) return 'footpaths';
}

function project(p, matrix, key) {
  const ext=p.extensions.KHR_draco_mesh_compression;
  const view=g.bufferViews[ext.bufferView];
  const buf=new d.DecoderBuffer(), dec=new d.Decoder(), mesh=new d.Mesh();
  const xyz=new d.DracoFloat32Array(), face=new d.DracoInt32Array();
  try {
    buf.Init(new Int8Array(file.buffer,file.byteOffset+28+size+(view.byteOffset??0),view.byteLength),view.byteLength);
    if(!dec.DecodeBufferToMesh(buf,mesh).ok()) throw Error(key);
    dec.GetAttributeFloatForAllPoints(mesh,dec.GetAttributeByUniqueId(mesh,ext.attributes.POSITION),xyz);
    const pts=Array.from({length:mesh.num_points()},(_,i)=>{
      const v=new Vector3(xyz.GetValue(i*3),xyz.GetValue(i*3+1),xyz.GetValue(i*3+2)).applyMatrix4(matrix);
      return [v.x,v.z];
    });
    const triangles=[];
    for(let i=0;i<mesh.num_faces();i++){
      dec.GetFaceFromMesh(mesh,i,face);
      triangles.push([pts[face.GetValue(0)],pts[face.GetValue(1)],pts[face.GetValue(2)]]);
    }
    process.stdout.write(JSON.stringify([key,triangles])+'\n');
  } finally {
    for(const item of [face,xyz,mesh,dec,buf]) d.destroy(item);
  }
}
function visit(id,parent) {
  const n=g.nodes[id];
  const local=n.matrix?new Matrix4().fromArray(n.matrix):new Matrix4().compose(
    new Vector3(...(n.translation??[])),new Quaternion(...(n.rotation??[])),new Vector3(...(n.scale??[1,1,1])));
  const matrix=parent.clone().multiply(local);
  for(const p of g.meshes[n.mesh]?.primitives??[]) {
    const key=layer(n.name,g.materials[p.material].name);
    if(key) project(p,matrix,key);
  }
  for(const child of n.children??[]) visit(child,matrix);
}
for(const id of g.scenes[g.scene??0].nodes) visit(id,new Matrix4());
