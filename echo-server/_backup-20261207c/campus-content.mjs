import { createHash } from 'node:crypto';
import { CAT_COATS } from '../js/echo/campus-cats.mjs';
import { animalCatalog, storyCatalog, storyFieldIds } from '../js/echo/campus-content.mjs';

const kinds = new Set(['tree','lamp','prop','cat','dog','bicycle','scooter']);
const treeSpecies = ['broad','bush','cherry','crabapple','ginkgo','golden','maple','plane','willow'];
const stockAnimals = new Map(animalCatalog.map(animal=>[animal.id,animal.kind]));
const blank = {placements:[], animals:[], story:[], types:[]};
const json = (res,status,data) => {
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
  return res.end(JSON.stringify(data));
};
const fail = (status,message) => Object.assign(Error(message),{status});

async function read(req,limit) {
  const parts = [];
  let bytes = 0;
  for await (const part of req) {
    bytes += part.length;
    if (bytes > limit) throw fail(413,'文件或内容太大');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

function cleanText(value,max,{required=false}={}) {
  if (typeof value !== 'string' || value.length > max || (required&&!value.trim())) throw fail(400,'文字为空或超出长度');
  return value.trim();
}

function checkedList(value,max,parse) {
  if (!Array.isArray(value)||value.length>max) throw fail(400,'记录格式或数量有误');
  const used=new Set();
  return value.map(item=>{
    if (!item || typeof item.id!=='string'||used.has(item.id)) throw fail(400,'记录编号缺失或重复');
    used.add(item.id);
    return parse(item);
  });
}

function cleanContent(input, assetExists) {
  const types=checkedList(input.types ?? [],80,({id,kind,name,model,size})=>{
    if (!/^type-[a-f0-9-]{36}$/.test(id)||!kinds.has(kind)||!hashId(model)||!assetExists(model,'model/gltf-binary')||
      !Number.isFinite(size)||size<.1||size>30) throw fail(400,'自定义类型、模型或尺寸有误');
    return {id,kind,name:cleanText(name,36,{required:true}),model,size};
  });
  const customTypes=new Map(types.map(type=>[type.id,type.kind]));
  const draftAnimals=new Set(stockAnimals.keys());
  const placements=checkedList(input.placements,400,({id,kind,x,z,name,species,variant,bearing,type})=>{
    if (!kinds.has(kind)||!(/^placement-[a-f0-9-]{36}$/.test(id)||stockAnimals.get(id)===kind)) throw fail(400,'投放编号或类别有误');
    if (!Number.isFinite(x)||x< -900||x>900||!Number.isFinite(z)||z< -700||z>700) throw fail(400,'请在游戏底图内标点');
    bearing??=0;
    if (!Number.isFinite(bearing)||bearing<0||bearing>=360) throw fail(400,'朝向需在 0 到 359 度之间');
    if (type&&customTypes.get(type)!==kind) throw fail(400,'类型和投放物不匹配');
    const row={id,kind,x:Math.round(x*100)/100,z:Math.round(z*100)/100,name:cleanText(name,36,{required:true}),bearing};
    if (type) row.type=type;
    if (kind==='tree') {
      if (!treeSpecies.includes(species)) throw fail(400,'请选择已有树种');
      row.species=species;
    } else if (kind==='lamp') {
      if (!['street','path'].includes(variant ?? 'street')) throw fail(400,'请选择路灯款式');
      row.variant=variant ?? 'street';
    } else if (kind==='cat'||kind==='dog') {
      const coat=variant ?? 0;
      if (!Number.isInteger(coat)||coat<0||coat>(kind==='cat'?18:0)) throw fail(400,'宠物款式无效');
      row.variant=coat;
      draftAnimals.add(id);
    }
    return row;
  });
  const animals=checkedList(input.animals,480,({id,name,intro,image})=>{
    if (!draftAnimals.has(id)|| (image!==''&&(!hashId(image)||!assetExists(image,'image/')))) throw fail(400,'动物或图片不存在');
    return {id,name:cleanText(name,36,{required:true}),intro:cleanText(intro,1200),image};
  });
  const story=checkedList(input.story,2000,({id,text})=>{
    if (!storyFieldIds.has(id)) throw fail(400,'剧情字段不存在');
    return {id,text:cleanText(text,1600,{required:true})};
  });
  return {placements,animals,story,types};
}

const hashId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
function validModel(bytes) {
  if (bytes.length<20||bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||
      bytes.readUInt32LE(8)!==bytes.length||bytes.readUInt32LE(16)!==0x4e4f534a) return false;
  const end=20+bytes.readUInt32LE(12);
  if(end>bytes.length) return false;
  try {
    const data=JSON.parse(bytes.toString('utf8',20,end));
    return Array.isArray(data.meshes)&&data.meshes.length>0&&data.meshes.length<=120&&
      [...(data.buffers??[]),...(data.images??[])].every(item=>item.uri===undefined)&&
      !(data.extensionsRequired??[]).length;
  } catch {return false;}
}
const imageTypes={
  'image/jpeg':bytes=>bytes.length>=4 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255 && bytes.at(-2)===255 && bytes.at(-1)===217,
  'image/png':bytes=>bytes.length>=33 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && bytes.toString('ascii',12,16)==='IHDR',
  'image/webp':bytes=>bytes.length>=20 && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP',
};

export function createCampusContent(db,authorize) {
  db.exec(`CREATE TABLE IF NOT EXISTS campus_content (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS campus_content_images (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL);`);
  db.prepare('INSERT OR IGNORE INTO campus_content VALUES (1,0,?)').run(JSON.stringify(blank));
  const current=db.prepare('SELECT revision,data FROM campus_content WHERE id=1');
  const update=db.prepare('UPDATE campus_content SET revision=revision+1,data=? WHERE id=1 AND revision=?');
  const lookup=db.prepare('SELECT mime,data FROM campus_content_images WHERE id=?');
  const exists=db.prepare('SELECT mime FROM campus_content_images WHERE id=?');
  const insert=db.prepare('INSERT OR IGNORE INTO campus_content_images VALUES (?,?,?)');

  function snapshot() {
    const {revision,data}=current.get();
    return {revision,...JSON.parse(data)};
  }

  return async function handle(req,res,path,url) {
    if (path==='/echo-api/content'&&req.method==='GET') return json(res,200,snapshot());
    const image=/^\/echo-api\/content\/(images|models)\/([a-f0-9]{64})$/.exec(path);
    if (image&&(req.method==='GET'||req.method==='HEAD')) {
      const row=lookup.get(image[2]);
      if (!row||row.mime.startsWith('image/')!==(image[1]==='images')) throw fail(404,'图片不存在');
      res.writeHead(200,{'content-type':row.mime,'content-length':row.data.byteLength,'cache-control':'public, max-age=31536000, immutable'});
      return res.end(req.method==='HEAD'?undefined:row.data);
    }
    if (!path.startsWith('/echo-api/content/admin')) throw fail(404,'没有这个入口');
    authorize(req,new URL(url.origin)); // new endpoints accept the token header only
    if (path==='/echo-api/content/admin'&&req.method==='GET') {
      return json(res,200,{...snapshot(),catalog:{animals:animalCatalog, story:storyCatalog, trees:treeSpecies,coats:CAT_COATS}});
    }
    if (path==='/echo-api/content/admin'&&req.method==='PUT') {
      if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415,'需要 JSON 请求');
      const raw=await read(req,512*1024);
      let payload;
      try {payload=JSON.parse(raw);} catch {throw fail(400,'无法读取内容');}
      if (!Number.isSafeInteger(payload?.revision)||payload.revision<0) throw fail(400,'修订号有误');
      const data=cleanContent(payload,(id,kind)=>exists.get(id)?.mime.startsWith(kind));
      if (!update.run(JSON.stringify(data),payload.revision).changes) throw fail(409,'已有人更新，保留本稿并重新载入服务器版本');
      return json(res,200,snapshot());
    }
    if (path==='/echo-api/content/admin/image'&&req.method==='POST') {
      const type=req.headers['content-type'];
      if (!Object.hasOwn(imageTypes,type)) throw fail(415,'请选择 JPEG、PNG 或 WebP 图片');
      const bytes=await read(req,2*1024*1024);
      if (!imageTypes[type](bytes)) throw fail(400,'图片内容与格式不符');
      const id=createHash('sha256').update(bytes).digest('hex');
      insert.run(id,type,bytes);
      return json(res,201,{id});
    }
    if (path==='/echo-api/content/admin/model'&&req.method==='POST') {
      const bytes=await read(req,8*1024*1024);
      if (!validModel(bytes)) throw fail(400,'请选择自包含的标准 GLB 模型（图片内嵌，无外部纹理或必需解码扩展）');
      const id=createHash('sha256').update(bytes).digest('hex');
      insert.run(id,'model/gltf-binary',bytes);
      return json(res,201,{id});
    }
    throw fail(404,'没有这个入口');
  };
}
