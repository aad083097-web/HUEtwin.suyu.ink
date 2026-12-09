import { createHash } from 'node:crypto';
import { CAT_COATS } from '../js/echo/campus-cats.mjs';
import { animalCatalog, storyCatalog, storyFieldIds } from '../js/echo/campus-content.mjs';

const kinds = new Set(['tree','lamp','prop','cat','dog','bicycle','scooter','npc','text']);
const treeSpecies = ['broad','bush','cherry','crabapple','ginkgo','golden','maple','plane','willow'];
const stockAnimals = new Map(animalCatalog.map(animal=>[animal.id,animal.kind]));
const stockById = new Map(animalCatalog.map(animal=>[animal.id,animal]));
const blank = {placements:[], animals:[], story:[], types:[], sceneEdits:{trees:{}, lamps:{}}};
const json = (res,status,data) => {
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
  return res.end(JSON.stringify(data));
};
const fail = (status,message) => Object.assign(Error(message),{status});

// 单次上传上限。前端会先在浏览器里压一遍，正常只有几 MB；这里留足余量。
const MODEL_LIMIT = 32 * 1024 * 1024;
// three 自带的 GLTFLoader 能认的扩展。除此之外的 required 扩展游戏端读不了，直接挡掉。
const ALLOWED_REQUIRED = new Set(['EXT_texture_webp','KHR_mesh_quantization']);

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
  const placements=checkedList(input.placements,400,({id,kind,x,y,z,yOffset,scale,aspectX,aspectY,aspectZ,name,species,variant,bearing,type,path,speed,loop,sit,radius,area,nx,ny,nz,text,color,fontSize,direction,bg})=>{
    if (!kinds.has(kind)||!(/^placement-[a-f0-9-]{36}$/.test(id)||stockAnimals.get(id)===kind)) throw fail(400,'投放编号或类别有误');
    if (!Number.isFinite(x)||x< -900||x>900||!Number.isFinite(z)||z< -700||z>700) throw fail(400,'请在游戏底图内标点');
    bearing??=0;
    if (!Number.isFinite(bearing)||bearing<0||bearing>=360) throw fail(400,'朝向需在 0 到 359 度之间');
    if (type&&customTypes.get(type)!==kind) throw fail(400,'类型和投放物不匹配');
    const row={id,kind,x:Math.round(x*100)/100,z:Math.round(z*100)/100,name:cleanText(name,36,{required:true}),bearing};
    if (type) row.type=type;
    // 通用变换：高度微调、整体缩放、长宽比
    if (Number.isFinite(yOffset)&&yOffset>=-5&&yOffset<=40&&Math.abs(yOffset)>=0.005) row.yOffset=Math.round(yOffset*100)/100;
    if (Number.isFinite(scale)&&scale>=0.1&&scale<=10&&Math.abs(scale-1)>=0.005) row.scale=Math.round(scale*100)/100;
    if (Number.isFinite(aspectX)&&aspectX>=0.2&&aspectX<=5&&Math.abs(aspectX-1)>=0.005) row.aspectX=Math.round(aspectX*100)/100;
    if (Number.isFinite(aspectY)&&aspectY>=0.2&&aspectY<=5&&Math.abs(aspectY-1)>=0.005) row.aspectY=Math.round(aspectY*100)/100;
    if (Number.isFinite(aspectZ)&&aspectZ>=0.2&&aspectZ<=5&&Math.abs(aspectZ-1)>=0.005) row.aspectZ=Math.round(aspectZ*100)/100;
    // 能坐的摆件：游戏里走近会多一个「坐下」，坐下位置按模型外框算
    if (sit === true) row.sit = true;
    if (kind==='tree') {
      if (!treeSpecies.includes(species)) throw fail(400,'请选择已有树种');
      row.species=species;
    } else if (kind==='lamp') {
      if (!['street','path'].includes(variant ?? 'street')) throw fail(400,'请选择路灯款式');
      row.variant=variant ?? 'street';
    } else if (kind==='text') {
      row.text=cleanText(text ?? name,60,{required:true});
      row.color=/^#[0-9a-fA-F]{6}$/.test(color || '')?color:'#ffffff';
      row.fontSize=Number.isFinite(fontSize)?Math.round(Math.min(15,Math.max(0.3,fontSize))*100)/100:1.6;
      row.direction=direction==='v'?'v':'h';
      row.bg=['dark','light'].includes(bg)?bg:'none';
      if (Number.isFinite(y)&&y>=-5&&y<=120) row.y=Math.round(y*100)/100;
      if (Number.isFinite(nx)&&Number.isFinite(ny)&&Number.isFinite(nz)) {
        row.nx=Math.round(nx*1000)/1000;
        row.ny=Math.round(ny*1000)/1000;
        row.nz=Math.round(nz*1000)/1000;
      }
    } else if (kind==='cat'||kind==='dog') {
      const coat=variant ?? 0;
      if (!Number.isInteger(coat)||coat<0||coat>(kind==='cat'?18:0)) throw fail(400,'宠物款式无效');
      row.variant=coat;
      // 活动范围：半径（米）与片区名，后台「猫咪档案」在改，游戏里用来决定它逛多大一圈
      if (Number.isFinite(radius)) row.radius=Math.min(80,Math.max(4,radius));
      if (typeof area==='string'&&area.trim()) row.area=cleanText(area,24);
      draftAnimals.add(id);
    } else if (kind==='npc') {
      // NPC：一个落点 + 一串巡逻路径点。路线点也必须在底图范围内，免得人走到地图外面
      if (!Array.isArray(path)||path.length>40) throw fail(400,'NPC 路线点格式有误');
      row.path=path.map(node=>{
        if (!node||!Number.isFinite(node.x)||!Number.isFinite(node.z)||
            node.x<-900||node.x>900||node.z<-700||node.z>700) throw fail(400,'NPC 路线点超出底图');
        return {x:Math.round(node.x*100)/100,z:Math.round(node.z*100)/100};
      });
      row.speed=Number.isFinite(speed)?Math.min(6,Math.max(.2,speed)):1.1;
      row.loop=['loop','pingpong','once'].includes(loop)?loop:'loop';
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
  // 内置树木/路灯修改覆盖层（支持在地图投放工作台中修改或删除每一棵已有树与每一盏已有灯）
  const rawEdits=input.sceneEdits&&typeof input.sceneEdits==='object'?input.sceneEdits:{};
  const cleanTreeEdits={};
  if (rawEdits.trees&&typeof rawEdits.trees==='object') {
    for (const [k,v] of Object.entries(rawEdits.trees).slice(0,5000)) {
      if (!/^\d{1,5}$/.test(k)||!v||typeof v!=='object') continue;
      const item={};
      if (v.deleted) { item.deleted=true; cleanTreeEdits[k]=item; continue; }
      if (Number.isFinite(v.x)&&v.x>=-900&&v.x<=900) item.x=Math.round(v.x*100)/100;
      if (Number.isFinite(v.z)&&v.z>=-700&&v.z<=700) item.z=Math.round(v.z*100)/100;
      if (typeof v.species==='string'&&treeSpecies.includes(v.species)) item.species=v.species;
      if (Number.isFinite(v.height)&&v.height>=0.8&&v.height<=28) item.height=Math.round(v.height*100)/100;
      if (Number.isFinite(v.bearing)) item.bearing=((Math.round(v.bearing)%360)+360)%360;
      if (Object.keys(item).length) cleanTreeEdits[k]=item;
    }
  }
  const cleanLampEdits={};
  if (rawEdits.lamps&&typeof rawEdits.lamps==='object') {
    for (const [k,v] of Object.entries(rawEdits.lamps).slice(0,2000)) {
      if (!/^\d{1,5}$/.test(k)||!v||typeof v!=='object') continue;
      const item={};
      if (v.deleted) { item.deleted=true; cleanLampEdits[k]=item; continue; }
      if (Number.isFinite(v.x)&&v.x>=-900&&v.x<=900) item.x=Math.round(v.x*100)/100;
      if (Number.isFinite(v.z)&&v.z>=-700&&v.z<=700) item.z=Math.round(v.z*100)/100;
      if (typeof v.type==='string'&&v.type.length<=32) item.type=v.type;
      if (Number.isFinite(v.bearing)) item.bearing=((Math.round(v.bearing)%360)+360)%360;
      if (Object.keys(item).length) cleanLampEdits[k]=item;
    }
  }
  return {placements,animals,story,types,sceneEdits:{trees:cleanTreeEdits,lamps:cleanLampEdits}};
}

const hashId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);

/** 读一遍 GLB 头，能读就当合法，读不了就带原因返回 —— 前端要能把原因直接显示出来 */
function inspectModel(bytes) {
  if (bytes.length < 20) return {ok:false, reason:'文件太短，不是完整的 GLB'};
  if (bytes.toString('ascii',0,4) !== 'glTF') return {ok:false, reason:'这不是 GLB。导出时选「glTF 二进制 (.glb)」，别选 .gltf'};
  if (bytes.readUInt32LE(4) !== 2) return {ok:false, reason:'只支持 glTF 2.0'};
  if (bytes.readUInt32LE(8) !== bytes.length) return {ok:false, reason:'GLB 头里写的长度和文件实际大小不一致，可能没传完'};
  if (bytes.readUInt32LE(16) !== 0x4e4f534a) return {ok:false, reason:'GLB 结构异常（第一个数据块不是 JSON）'};
  const end = 20 + bytes.readUInt32LE(12);
  if (end > bytes.length) return {ok:false, reason:'GLB 结构异常（JSON 块越界）'};
  let data;
  try { data = JSON.parse(bytes.toString('utf8',20,end)); }
  catch { return {ok:false, reason:'GLB 里的 JSON 读不出来，文件可能损坏'}; }
  const meshes = data.meshes ?? [];
  if (!Array.isArray(meshes) || !meshes.length) return {ok:false, reason:'模型里没有网格，导出时检查一下是否选中了物体'};
  if (meshes.length > 2000) return {ok:false, reason:`网格太多了（${meshes.length} 个），先在 Blender 里合并成几个再导`};
  const extBuffer = (data.buffers ?? []).find(item => item.uri !== undefined);
  if (extBuffer) return {ok:false, reason:'模型引用了外部 .bin 文件，导出时把「数据」设成内嵌'};
  const extImage = (data.images ?? []).find(item => item.uri !== undefined);
  if (extImage) return {ok:false, reason:`贴图指向了外部文件（${extImage.uri}），导出时把图片设成内嵌`};
  const blocked = (data.extensionsRequired ?? []).filter(name => !ALLOWED_REQUIRED.has(name));
  if (blocked.length) return {ok:false, reason:`用了游戏端读不了的扩展：${blocked.join(', ')}（Draco 压缩请关掉再导）`};
  return {ok:true, data};
}

/** 从 GLB 里的 JSON 抠一点能显示的信息：三角面、顶点、贴图数、包围盒 */
function modelMeta(data) {
  let triangles = 0, vertices = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const mesh of data.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      const posIndex = primitive.attributes?.POSITION;
      const accessor = posIndex !== undefined ? data.accessors?.[posIndex] : null;
      if (accessor) {
        vertices += accessor.count ?? 0;
        if (Array.isArray(accessor.min) && Array.isArray(accessor.max)) {
          minX = Math.min(minX, accessor.min[0]); minY = Math.min(minY, accessor.min[1]); minZ = Math.min(minZ, accessor.min[2]);
          maxX = Math.max(maxX, accessor.max[0]); maxY = Math.max(maxY, accessor.max[1]); maxZ = Math.max(maxZ, accessor.max[2]);
        }
      }
      const idxIndex = primitive.indices;
      const idxAccessor = idxIndex !== undefined ? data.accessors?.[idxIndex] : null;
      triangles += Math.round((idxAccessor?.count ?? accessor?.count ?? 0) / 3);
    }
  }
  const bounds = Number.isFinite(minX)
    ? {min:[minX,minY,minZ], max:[maxX,maxY,maxZ], size:[maxX-minX, maxY-minY, maxZ-minZ]}
    : null;
  return {
    meshes: (data.meshes ?? []).length,
    materials: (data.materials ?? []).length,
    images: (data.images ?? []).length,
    triangles, vertices, bounds,
  };
}

const imageTypes={
  'image/jpeg':bytes=>bytes.length>=4 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255 && bytes.at(-2)===255 && bytes.at(-1)===217,
  'image/png':bytes=>bytes.length>=33 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && bytes.toString('ascii',12,16)==='IHDR',
  'image/webp':bytes=>bytes.length>=20 && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP',
};

export function createCampusContent(db,authorize) {
  db.exec(`CREATE TABLE IF NOT EXISTS campus_content (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS campus_content_images (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS campus_models (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'prop',
      size REAL NOT NULL DEFAULT 2, bytes INTEGER NOT NULL, original INTEGER,
      source TEXT, note TEXT, meta TEXT, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS campus_activity_props (
      id TEXT PRIMARY KEY, name TEXT, sub TEXT, color TEXT,
      x REAL, z REAL, yaw REAL, updated INTEGER NOT NULL);`);
  db.prepare('INSERT OR IGNORE INTO campus_content VALUES (1,0,?)').run(JSON.stringify(blank));
  const current=db.prepare('SELECT revision,data FROM campus_content WHERE id=1');
  const update=db.prepare('UPDATE campus_content SET revision=revision+1,data=? WHERE id=1 AND revision=?');
  const lookup=db.prepare('SELECT mime,data FROM campus_content_images WHERE id=?');
  const exists=db.prepare('SELECT mime FROM campus_content_images WHERE id=?');
  const insert=db.prepare('INSERT OR IGNORE INTO campus_content_images VALUES (?,?,?)');
  const removeAsset=db.prepare('DELETE FROM campus_content_images WHERE id=?');
  const listModels=db.prepare('SELECT id,name,kind,size,bytes,original,source,note,meta,created FROM campus_models ORDER BY created DESC, name ASC');
  const getModel=db.prepare('SELECT id,name,kind,size,bytes,original,source,note,meta,created FROM campus_models WHERE id=?');
  const upsertModel=db.prepare(`INSERT INTO campus_models (id,name,kind,size,bytes,original,source,note,meta,created)
    VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, size=excluded.size, original=COALESCE(excluded.original, campus_models.original),
      source=COALESCE(excluded.source, campus_models.source), meta=excluded.meta`);
  const patchModel=db.prepare('UPDATE campus_models SET name=COALESCE(?,name), size=COALESCE(?,size), note=COALESCE(?,note) WHERE id=?');
  const dropModel=db.prepare('DELETE FROM campus_models WHERE id=?');
  const listActivityProps=db.prepare('SELECT id,name,sub,color,x,z,yaw,updated FROM campus_activity_props');
  const upsertActivityProp=db.prepare(`INSERT INTO campus_activity_props (id,name,sub,color,x,z,yaw,updated)
    VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, sub=excluded.sub, color=excluded.color,
      x=excluded.x, z=excluded.z, yaw=excluded.yaw, updated=excluded.updated`);
  const deleteActivityProp=db.prepare('DELETE FROM campus_activity_props WHERE id=?');
  const activityPropsMap=()=>{
    const out={};
    for (const row of listActivityProps.all()) out[row.id]=row;
    return out;
  };

  function snapshot() {
    const {revision,data}=current.get();
    return {revision,...JSON.parse(data)};
  }

  const modelRow=row=>row ? {...row, meta: row.meta ? safeParse(row.meta) : null} : null;

  function usedModels() {
    const {types}=snapshot();
    return new Set((types??[]).map(type=>type.model).filter(Boolean));
  }

  async function saveModel(req,name,size,source,original) {
    const bytes=await read(req,MODEL_LIMIT);
    const checked=inspectModel(bytes);
    if (!checked.ok) throw fail(400,checked.reason);
    const id=createHash('sha256').update(bytes).digest('hex');
    const meta=modelMeta(checked.data);
    insert.run(id,'model/gltf-binary',bytes);
    const row=getModel.get(id);
    const finalName=(name||'').trim().slice(0,48) ||
      (source ? String(source).replace(/\.glb$/i,'').slice(0,48) : '') ||
      row?.name || `模型 ${id.slice(0,6)}`;
    upsertModel.run(id,finalName,'prop',Number.isFinite(size)?Math.min(30,Math.max(.1,size)):2,
      bytes.byteLength,Number.isFinite(original)?original:null,String(source||'').slice(0,160),
      null,JSON.stringify(meta),Date.now());
    return getModel.get(id);
  }

  /**
   * 猫狗档案的合并视图：库存名录 ∪ 档案（名字/简介/照片）∪ 投放（活动范围）。
   * 图上没标过的动物就用库存的窝，标过的以投放为准。
   */
  function catRows() {
    const {animals=[], placements=[]}=snapshot();
    const profiles=new Map(animals.map(animal=>[animal.id,animal]));
    const placed=new Map(placements.filter(point=>point.kind==='cat'||point.kind==='dog').map(point=>[point.id,point]));
    const rows=[];
    const build=(stock,point,profile)=>({
      id:point?.id ?? stock?.id,
      kind:point?.kind ?? stock?.kind ?? 'cat',
      name:profile?.name || point?.name || stock?.name || '校园猫',
      stockName:stock?.name ?? '',
      intro:profile?.intro ?? '',
      image:profile?.image ?? '',
      area:point?.area ?? stock?.area ?? '校园投放',
      stockArea:stock?.area ?? '',
      x:Number.isFinite(point?.x)?point.x:(stock?.x ?? 0),
      z:Number.isFinite(point?.z)?point.z:(stock?.z ?? 0),
      radius:Number.isFinite(point?.radius)?point.radius:(stock?.radius ?? 15),
      coat:Number.isInteger(point?.variant)?point.variant:(stock?.coat ?? 0),
      placed:Boolean(point),
    });
    for (const stock of animalCatalog) {
      const point=placed.get(stock.id);
      placed.delete(stock.id);
      rows.push(build(stock,point,profiles.get(stock.id)));
    }
    // 后台/地图上额外加的猫狗
    for (const point of placed.values()) rows.push(build(null,point,profiles.get(point.id)));
    return rows;
  }

  /** 改一只猫的档案与活动范围；库存猫第一次改范围会顺手建一条投放 */
  function patchCat(id,body) {
    for (let attempt=0; attempt<3; attempt++) {
      const view=snapshot();
      const {revision, ...rest}=view;
      const animals=[...(rest.animals??[])];
      const placements=[...(rest.placements??[])];
      const stock=stockById.get(id);
      const index=placements.findIndex(point=>point.id===id);
      if (!stock&&index<0) throw fail(404,'没有这只猫');
      const kind=placements[index]?.kind ?? stock?.kind;
      if (kind!=='cat'&&kind!=='dog') throw fail(400,'只支持猫和狗');
      const prev=animals.find(animal=>animal.id===id);
      const name=body.name===undefined?undefined:cleanText(String(body.name),36,{required:true});
      const intro=body.intro===undefined?undefined:cleanText(String(body.intro),1200);
      let image;
      if (body.image!==undefined) {
        image=String(body.image);
        if (image!==''&&(!hashId(image)||!exists.get(image)?.mime.startsWith('image/'))) throw fail(400,'这张图片还没传上来，重新传一次');
      }
      const profile={
        id,
        name: name ?? prev?.name ?? stock?.name ?? '校园猫',
        intro: intro ?? prev?.intro ?? '',
        image: image===undefined?(prev?.image ?? ''):image,
      };
      const at=animals.findIndex(animal=>animal.id===id);
      if (at>=0) animals[at]=profile; else animals.push(profile);

      const touchesRange=['x','z','radius','area'].some(key=>body[key]!==undefined);
      if (index>=0||touchesRange) {
        const base=index>=0?{...placements[index]}:{
          id, kind, x:stock.x, z:stock.z, bearing:0, variant:stock?.coat ?? 0,
        };
        if (body.x!==undefined) base.x=Number(body.x);
        if (body.z!==undefined) base.z=Number(body.z);
        if (!Number.isFinite(base.x)||base.x<-900||base.x>900||!Number.isFinite(base.z)||base.z<-700||base.z>700) throw fail(400,'坐标要落在校园底图内');
        base.x=Math.round(base.x*100)/100;
        base.z=Math.round(base.z*100)/100;
        if (body.radius!==undefined) {
          const radius=Number(body.radius);
          if (!Number.isFinite(radius)) throw fail(400,'活动半径要是数字');
          base.radius=Math.min(80,Math.max(4,Math.round(radius)));
        }
        if (body.area!==undefined) {
          const area=cleanText(String(body.area),24);
          if (area) base.area=area; else delete base.area;
        }
        base.name=profile.name;
        if (index>=0) placements[index]=base; else placements.push(base);
      }

      const next={...rest, animals, placements};
      if (update.run(JSON.stringify(next), revision).changes) return catRows().find(row=>row.id===id);
    }
    throw fail(409,'保存冲突，刷新后再试一次');
  }

  return async function handle(req,res,path,url) {
    if (path==='/echo-api/content'&&req.method==='GET') return json(res,200,snapshot());
    if (path==='/echo-api/content/activity-props'&&req.method==='GET') return json(res,200,{props:activityPropsMap()});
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

    // ---- 猫狗档案（图鉴用的名字、简介、真实照片、活动范围）----
    if (path==='/echo-api/content/admin/cats'&&req.method==='GET') {
      const rows=catRows();
      return json(res,200,{cats:rows.filter(row=>row.kind==='cat'),dogs:rows.filter(row=>row.kind==='dog')});
    }
    const oneCat=/^\/echo-api\/content\/admin\/cats\/([A-Za-z0-9_-]{1,40})$/.exec(path);
    if (oneCat&&req.method==='PATCH') {
      if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415,'需要 JSON 请求');
      const raw=await read(req,64*1024);
      let payload; try {payload=JSON.parse(raw);} catch {throw fail(400,'无法读取内容');}
      return json(res,200,patchCat(oneCat[1],payload??{}));
    }

    // ---- 内置活动/设施 3D 模型位置与顶部招牌配置 ----
    if (path==='/echo-api/content/admin/activity-props'&&req.method==='GET') {
      return json(res,200,{props:activityPropsMap()});
    }
    const oneProp=/^\/echo-api\/content\/admin\/activity-props\/([a-z0-9-]{2,48})$/.exec(path);
    if (oneProp&&req.method==='PUT') {
      if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415,'需要 JSON 请求');
      const raw=await read(req,8*1024);
      let payload; try {payload=JSON.parse(raw);} catch {throw fail(400,'无法读取内容');}
      const id=oneProp[1];
      const name=payload.name===undefined?null:cleanText(String(payload.name),40);
      const sub=payload.sub===undefined?null:cleanText(String(payload.sub),64);
      const color=typeof payload.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(payload.color.trim())?payload.color.trim():null;
      const numOrNull=v=>v===undefined||v===null||v===''?null:(Number.isFinite(Number(v))?Math.max(-2000,Math.min(2000,Number(v))):null);
      const x=numOrNull(payload.x);
      const z=numOrNull(payload.z);
      const yaw=numOrNull(payload.yaw);
      const updated=Date.now();
      upsertActivityProp.run(id,name,sub,color,x,z,yaw,updated);
      return json(res,200,{id,name,sub,color,x,z,yaw,updated});
    }
    if (oneProp&&req.method==='DELETE') {
      deleteActivityProp.run(oneProp[1]);
      return json(res,200,{ok:true});
    }

    // ---- GLB 模型库 ----
    if (path==='/echo-api/content/admin/models'&&req.method==='GET') {
      const used=usedModels();
      return json(res,200,{limit:MODEL_LIMIT, models:listModels.all().map(row=>({...modelRow(row), used:used.has(row.id)}))});
    }
    const oneModel=/^\/echo-api\/content\/admin\/models\/([a-f0-9]{64})$/.exec(path);
    if (oneModel&&req.method==='PATCH') {
      if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415,'需要 JSON 请求');
      const raw=await read(req,8*1024);
      let payload; try {payload=JSON.parse(raw);} catch {throw fail(400,'无法读取内容');}
      if (!getModel.get(oneModel[1])) throw fail(404,'模型不存在');
      const name=payload.name===undefined?null:cleanText(String(payload.name),48,{required:true});
      const size=payload.size===undefined?null:(Number.isFinite(Number(payload.size))?Math.min(30,Math.max(.1,Number(payload.size))):null);
      const note=payload.note===undefined?null:cleanText(String(payload.note),160);
      patchModel.run(name,size,note,oneModel[1]);
      return json(res,200,modelRow(getModel.get(oneModel[1])));
    }
    if (oneModel&&req.method==='DELETE') {
      if (usedModels().has(oneModel[1])) throw fail(409,'这个模型还在投放清单里用着，先把它从地图上删掉');
      dropModel.run(oneModel[1]);
      removeAsset.run(oneModel[1]);
      return json(res,200,{ok:true});
    }
    // 旧入口：POST /model，直接按 GLB 原始字节丢过来；新的库里也留一条记录
    if (path==='/echo-api/content/admin/model'&&req.method==='POST') {
      // 中文名字走不了 HTTP 头（头只有 latin1），所以优先读查询串，头只为兼容旧调用
      const query=url.searchParams;
      const num=(a,b)=>{const raw=a??b; return raw===undefined||raw===null||raw===''?NaN:Number(raw);};
      const name=query.get('name') ?? req.headers['x-model-name'];
      const size=num(query.get('size'), req.headers['x-model-size']);
      const source=query.get('source') ?? req.headers['x-model-source'];
      const original=num(query.get('original'), req.headers['x-model-original']);
      const row=await saveModel(req,name,size,source,original);
      return json(res,201,modelRow(row));
    }
    throw fail(404,'没有这个入口');
  };
}

function safeParse(text) { try { return JSON.parse(text); } catch { return null; } }
