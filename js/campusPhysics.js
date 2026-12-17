import * as THREE from 'three';
import RAPIER from '../libs/rapier/rapier.mjs';
import { roadKind, ROAD_MARKING } from './road-surfaces.js?v=20261216-midsummer4';
import { createLakeIce, ICE_SURFACE_OFFSET } from './lake-ice.mjs';
import { PURE_WATER } from './pureNatureSurfaces.js?v=20261216-midsummer3';
import { BICYCLE_STEP_HEIGHT } from './ride-tuning.mjs';

const SURFACE = /墙|幕墙|玻璃|屋[面顶盖]|地[面砖形毯]|铺装|铺面|台阶|踏步|楼梯|基座|侧石|栏杆|护栏|扶手|围网|雨棚|过梁|道路|路网|步道|草[坪地坡面]|土坡|栈道|桥|停车|球场|硬化|石材|护岸|岸坡|围栏|石台|立柱|柱身|构件|门扇|车库|广场|绿岛|绿地|绿格|坐阶|地雕|木平台|补草|草球场|场地|台地|^南门片区__南门(?:门柱|门卫室|隔离石墩|中央校名石|交通岛)|landscape|site_base|road|paving|boardwalk/i;
const DECAL = /车位标线|车道黄|道路黄色虚线|斑马线|接缝|压缝|窗框|窗扇|窗台板|宿舍浅灰窗台|百叶|盲道凸|过街标线|踏步鼻口|球场线|雪|灯泡|草叶|国旗|校旗|校名字符|标牌文字|^道路改版 · (?:主干道自行车白色分隔线|路口方向标识|黄色中心虚线)/;
// 植被不进碰撞：树冠、绿篱、花丛这些薄片一旦成实体，镜头贴着树就疯狂缩，而且人也上不去。
const VEGETATION = /树冠|树[枝叶干]|竹叶|竹秆|绿篱|灌木|花[丛瓣卉]|藤|草叶|grove|hedge|leaf|foliage/i;
// 纯规则：一个静态网格要不要进碰撞、算不算水/植被/道路。
// 单独抽出来是给自测用的（tests/physics-classify.test.mjs）—— 测试里再抄一遍正则，
// 规则一改测试就假绿，比没有测试更坏。
export function classifyStaticMesh(name = '', materialNames = []) {
  const names = materialNames.filter(Boolean);
  const isWater = PURE_WATER.test(name) || names.some(material => PURE_WATER.test(material));
  // 内环绿化带只有路缘石那一圈：整块当实体的话，人会被 1 米宽的隐形墙拦住。
  const vergeCurb = name === '道路改版 · 内环1米绿化带' && names.every(material => /路缘|侧石/.test(material));
  // 宿舍房间的天花板只用来挡视线，不能当可站立面：从上方落下会站在天花板上（实测过）
  const ceiling = name === '宿舍房间 · ceiling';
  const decalMaterial = names.length > 0 && names.every(material => /^标线(?:\s+\d+)?$/.test(material));
  const skip = !isWater && (ceiling || vergeCurb || decalMaterial || DECAL.test(name) || /模型底座|仅渲染用/.test(name));
  const veg = !isWater && !skip && (VEGETATION.test(name) || names.some(material => /^树木及木材(?:\s+\d+)?$/.test(material)));
  const road = !isWater && !skip && names.length > 0 && names.every(material => roadKind(name, material)
    || ROAD_MARKING.test(material) || /路缘|侧石|盲道/.test(material));
  return {isWater, skip, veg, road};
}
const CENTER = .88, EYE = 1.68, SKIN = .025, WALK_STEP_HEIGHT = .32;
const IDENTITY = {x: 0, y: 0, z: 0, w: 1};
// 落地判定的补测点（模型本地米）：单射线打空时按这四个方向再找一次落脚面。
const SUPPORT_PROBES = [[.35, 0], [-.35, 0], [0, .35], [0, -.35], [.5, .5], [-.5, -.5], [.5, -.5], [-.5, .5]];

export async function createCampusPhysics(campus, treeRows = [], groundAt, onIceImpact) {
  await RAPIER.init();
  const mobile=!!campus.mobile;
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const model = campus.model;
  const picked = new Set(campus.pick.meshes);
  const origin = model.position.clone();
  const scale = campus.scale;
  const inv = model.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  const upperGround = new Set();
  const floors = new Set(), lawns = new Set(), water = new Set(), roads = new Set();
  const waterBounds = [];
  const stepSurfaces = new Map();
  let colliders = 0, triangles = 0, campusLake, iceHandle, lakeMesh, lampPosts = 0;
  let iceBottom = Infinity, iceTop = -Infinity;
  let continuousBase;
  const drySupport = model.children.find(mesh => mesh.userData.dryTurfSupport);
  function addMesh(mesh, isWater, isRoad = false) {
    const a = mesh.geometry.attributes.position, idx = mesh.geometry.index;
    if (a.count < 3) return;
    matrix.multiplyMatrices(inv, mesh.matrixWorld);
    let vertices = new Float32Array(a.count * 3);
    // Fitted turf supplies the dry ground. The continuous export base is the
    // fallback lake bed and must sit far enough below the water for swimming.
    const bedDrop = drySupport &&
      (mesh.userData.name || mesh.name) === '校园地表 · 连续底面' ? 2 : 0;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < a.count; i++) {
      point.fromBufferAttribute(a, i).applyMatrix4(matrix);
      point.y -= bedDrop;
      point.toArray(vertices, i * 3);
      if (point.x < minX) minX = point.x; if (point.x > maxX) maxX = point.x;
      if (point.z < minZ) minZ = point.z; if (point.z > maxZ) maxZ = point.z;
    }
    // 远景外围背景块（距离校园中心 > 1.3km）只做视觉地平线，不进物理碰撞，大幅节省手机内存与建树耗时。
    if (!isWater && (maxX < -1300 || minX > 1300 || maxZ < -1200 || minZ > 1200)) return;
    let indices;
    if (idx) {
      indices = idx.array instanceof Uint32Array ? idx.array : new Uint32Array(idx.array);
    } else {
      indices = new Uint32Array(a.count);
      for (let i = 0; i < a.count; i++) indices[i] = i;
    }
    if (indices.length < 3 || indices.length % 3) return;
    // Keep all walkable surfaces. For tall mixed tiles retain the lower shell,
    // without uploading unused roof and facade vertices to the WASM heap.
    if(mobile && !isWater && (!isRoad || mesh.material?.name==="石材 4") && mesh.parent && !mesh.userData.dryTurfSupport){
      const tag=(mesh.userData.name||mesh.name)+' '+(mesh.material?.name||'');
      // Decorative glazing belongs to the off-campus skyline. Keep its walls.
      if (minZ > 645.5 && mesh.material?.name === '住宅玻璃 59') return;
      const keepWalkable = /水岸亭_|航拍表面 · grass|校园材质 (?:16|17|62)$|连廊|平台门|门槛|封墙|楼梯|第一公共教学楼|第二公共教学楼|校区_0[567]-0[56]_.*石材 4/.test(tag);
      if(!keepWalkable && /栅栏|铁艺|百叶|格栅|装饰条|窗台 · 浅灰石|窗洞 · 背阴陶砖|座椅|座席|筒瓦|线脚|遮阳板|围网|窗框|栏杆|扶手|看台座/.test(tag))return;
      const terrain=/地表|道路|台阶|楼梯|草地|草坪|草坡|山体|桥|栈道|步道|广场|铺装|屋顶平台|坡道|看台.*通道|跑道|球场|湿地|操场|岛|宿舍房间|地形/.test(tag);
      if(!terrain && !keepWalkable){
        const remap=new Uint32Array(a.count),compact=new Float32Array(vertices.length);
        const used=new Uint32Array(indices.length);
        let n=0,k=0;
        for(let j=0;j<indices.length;j+=3){
          const i=indices[j]*3,b=indices[j+1]*3,c=indices[j+2]*3;
          if(Math.min(vertices[i+1],vertices[b+1],vertices[c+1])>3.4)continue;

          for(let t=j;t<j+3;t++){
            const old=indices[t];
            if(!remap[old]){
              compact.set(vertices.subarray(old*3,old*3+3),n*3);
              remap[old]=++n;
            }
            used[k++]=remap[old]-1;
          }
        }
        if(!k)return;
        indices=used.subarray(0,k);vertices=compact.subarray(0,n*3);
      }
    }
    if(mobile){
      // Exact vertex welding: UV seams and split normals don't affect collision.
      const map=new Uint32Array(vertices.length/3);
      const slots=new Uint32Array(2**Math.ceil(Math.log2(map.length*2))),mask=slots.length-1;
      const bits=new Uint32Array(vertices.buffer,vertices.byteOffset,vertices.length);
      let count=0;
      for(let i=0;i<vertices.length;i+=3){
        let slot=(Math.imul(bits[i],73856093)^Math.imul(bits[i+1],19349663)^Math.imul(bits[i+2],83492791))>>>0;
        slot=(slot^(slot>>>16))&mask;
        while(slots[slot]){
          const offset=(slots[slot]-1)*3;
          if(vertices[i]===vertices[offset]&&vertices[i+1]===vertices[offset+1]&&vertices[i+2]===vertices[offset+2])break;
          slot=(slot+1)&mask;
        }
        let index=slots[slot]-1;
        if(index<0){
          index=count++;slots[slot]=index+1;
          vertices.copyWithin(index*3,i,i+3);
        }
        map[i/3]=index;
      }
      vertices=vertices.subarray(0,count*3);
      // Welding can collapse UV seams onto one point. Discard only triangles
      // with a repeated vertex, keeping every non-zero walkable face intact.
      const welded = new Uint32Array(indices.length);
      let used = 0;
      for (let i = 0; i < indices.length; i += 3) {
        const a = map[indices[i]], b = map[indices[i+1]], c = map[indices[i+2]];
        if (a === b || b === c || c === a) continue;
        welded[used++] = a;
        welded[used++] = b;
        welded[used++] = c;
      }
      if (!used) return;
      indices = welded.subarray(0, used);
    }
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices, mobile?0:RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED);
    if (isWater) desc.setSensor(true);
    const collider = world.createCollider(desc);
    if (!drySupport && (mesh.userData.name || mesh.name) === '校园地表 · 连续底面') {
      continuousBase = collider.handle;
    }
    if (isWater) {
      water.add(collider.handle);
      const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
      for (let i = 0; i < vertices.length; i += 3) {
        bounds.minX = Math.min(bounds.minX, vertices[i]);
        bounds.maxX = Math.max(bounds.maxX, vertices[i]);
        bounds.minZ = Math.min(bounds.minZ, vertices[i+2]);
        bounds.maxZ = Math.max(bounds.maxZ, vertices[i+2]);
      }
      waterBounds.push(bounds);
      if ((mesh.userData.name || mesh.name) === 'lake__校园湖水' || /QGIS.*精工湖/.test(mesh.userData.name || mesh.name)) {
        campusLake = collider.handle;
        lakeMesh = mesh;
        const raised = vertices.slice();
        for (let i = 1; i < raised.length; i += 3) {
          raised[i] += ICE_SURFACE_OFFSET;
          iceBottom = Math.min(iceBottom, raised[i]);
          iceTop = Math.max(iceTop, raised[i]);
        }
        // Only queried where there is solid ice; water still has its own sensor.
        iceHandle = world.createCollider(RAPIER.ColliderDesc.trimesh(
          raised, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED)).handle;
      }
    }
    if (isRoad) roads.add(collider.handle);
    // A secondary foot probe must not snap to roofs, bridges, the deep
    // export base or the flat underlay underneath the actual slopes.
    const surfaceName = mesh.userData.name || mesh.name;
    if (!isWater && !/底板|补缺|连续底面|屋顶|平台|栈道|桥/.test(surfaceName)
        && /航拍表面 · grass|精工湖土质步道|^道路 7$|浅砖红铺砖|广场浅灰石砖|中性灰水泥石子|^铺装 5$/.test(mesh.material?.name || '')) {
      upperGround.add(collider.handle);
    }
    // 这块网格是不是「地面」：按三角形法线的面积加权，平均 |ny| 高 = 平平地铺在地上。
    // 不能用包围盒厚度判：2 米高的围墙厚度也只有 2 米，会被误当成地面（骑车直接穿墙）。
    let groundLike = false;
    {
      let up = 0, total = 0;
      for (let i = 0; i + 2 < indices.length; i += 3) {
        const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
        const ux = vertices[b] - vertices[a], uy = vertices[b + 1] - vertices[a + 1], uz = vertices[b + 2] - vertices[a + 2];
        const vx = vertices[c] - vertices[a], vy = vertices[c + 1] - vertices[a + 1], vz = vertices[c + 2] - vertices[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz);
        if (len < 1e-9) continue;
        total += len; up += Math.abs(ny);
      }
      groundLike = !isWater && total > 0 && up / total > .55;
    }
    // 场地/铺面兜底：这些面是 Draco 压缩的薄片大三角，trimesh 偶尔撑不住（人直接陷进去）。
    // 额外补一个水平 cuboid，顶面取这块包围盒的顶 —— 站上去一定是平的、不穿。
    // 但只给「真正的地面薄片」补：围网、铝板线脚、石材这类装饰件的包围盒能高到 4 米，
    // 一补就是一块盖住整个场地、悬在空中 2 米多的隐形地板（人浮在半空、路面看着陷下去）。
    const padName = mesh.userData.name || mesh.name;
    if (!model.userData.fittedTurf && !isWater && /操场|跑道|铺面|球场|场地/.test(padName) &&
        !/围网|钢丝|立柱|横杆|铝板|线脚|石材|看台|座席|桌|灯|架|杆|棚|墙|门|网/.test(padName)) {
      const fieldBox = new THREE.Box3();
      for (let vi = 0; vi < vertices.length; vi += 3) fieldBox.expandByPoint(point.set(vertices[vi], vertices[vi + 1], vertices[vi + 2]));
      // 只给真正的地面薄片兜底：装饰件的包围盒能高到 4 米，一补就是悬空 2 米的隐形地板。
      if (fieldBox.max.y - fieldBox.min.y <= .6) {
        const hx = Math.max(.1, (fieldBox.max.x - fieldBox.min.x) / 2);
        const hz = Math.max(.1, (fieldBox.max.z - fieldBox.min.z) / 2);
        const pad = world.createCollider(RAPIER.ColliderDesc.cuboid(hx, .6, hz)
          .setTranslation((fieldBox.min.x + fieldBox.max.x) / 2, fieldBox.max.y - .6, (fieldBox.min.z + fieldBox.max.z) / 2));
        floors.add(pad.handle);
      }
    }
    if (!isWater) {
      const name=mesh.userData.name||mesh.name;
      const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
      const surface=materials.some(m=>roadKind(name,m.name)==='asphalt')?'asphalt'
        : materials.some(m=>roadKind(name,m.name)==='paving')?'paving'
        : materials.some(m=>m.userData.paperLawn||m.name==='积雪 11'||m.name==='校园材质 45'||/草[坪地坡面]|草皮|混合草|土岸/.test(m.name))
          ||/草[坪地坡面]|草皮|自然岸坡|湖心岛自然土岸/.test(name)?'grass'
        : 'paving';
      stepSurfaces.set(collider.handle,surface);
    }
    const floorName = mesh.userData.name || mesh.name;
    if (/草[地坪坡面]|草皮|草坪|lawn/i.test(floorName)) lawns.add(collider.handle);
    if (/^宿舍房间 · (?:floor)$/.test(floorName)
        || /^(landscape__|site_base|学院湖畔连体草坡__|lake_natural_bank__|lake_crescent_island__)/.test(floorName)
        || /操场|跑道|铺面|铺装|球场|草坪|沥青|水泥|草地|地表|绿地|绿岛|广场|场地|道路|步道|台地|栈道|铺地/.test(floorName)) floors.add(collider.handle);
    // floors 是「地面」集合：heightAt / walkableGround / 落地判定全靠它。
    // 老模型靠名字（landscape__ / 操场 / 跑道…）就够，新模型的草地直接叫「校园草地 · 剩余地表」、
    // 广场叫「入口景观广场」，名字对不上就整块判成没有地面 —— 人行上去找不到落脚点，直接掉进底座。
    // 所以再按几何补一条：竖直厚度不超过 2.2 米的薄面都当「地面」（屋顶也薄，但它本来就在天上）。
    if (groundLike) floors.add(collider.handle);
    triangles += indices.length / 3;
    colliders++;
  }
  // 植被不进碰撞：树冠、绿篱、花丛这些薄片一旦成实体，镜头贴着树就疯狂缩，而且人也上不去。
  // Node 单测里没有 location，取不到就当关掉诊断
  const DEBUG = (() => {
    try { return new URLSearchParams(globalThis.location?.search || '').has('debug'); } catch { return false; }
  })();
  const audit = DEBUG ? { total: 0, added: 0, skipDecal: 0, skipVeg: 0, skipGeom: 0, skipNames: new Map() } : null;
  function collectStaticMeshes(root) {
    root.updateMatrixWorld(true);
    const items = [];
    root.traverse(mesh => {
      if (!mesh.isMesh || !mesh.visible) return;
      const name = mesh.userData.name || mesh.name;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const classified = classifyStaticMesh(name, materials.map(material => material?.name));
      const isWater = Boolean(mesh.userData.isWater) || classified.isWater;
      const {skip, veg, road: hasRoad} = classified;
      if (audit) audit.total++;
      if (!isWater && skip) { if (audit) { audit.skipDecal++; audit.skipNames.set(name, 'decal'); } return; }
      if (!isWater && veg) { if (audit) { audit.skipVeg++; audit.skipNames.set(name, 'veg'); } return; }
      items.push({ mesh, name, isWater, hasRoad });
    });
    return items;
  }
  function addCollectedItem({ mesh, name, isWater, hasRoad }) {
    const before = colliders;
    addMesh(mesh, isWater, isWater ? false : hasRoad);
    if (audit) {
      if (colliders > before) audit.added++;
      else { audit.skipGeom++; audit.skipNames.set(name, 'geom'); }
    }
  }
  function registerStaticGroup(root) {
    for (const item of collectStaticMeshes(root)) addCollectedItem(item);
  }
  // 手机端分片让出主线程，避免一次性构建近两百万三角碰撞树触发浏览器卡死超时。
  {
    const initial = collectStaticMeshes(model);
    let sliceAt = performance.now() + 20;
    for (let i = 0; i < initial.length; i++) {
      addCollectedItem(initial[i]);
      if ((i & 15) === 15 && performance.now() >= sliceAt) {
        await new Promise(resolve => setTimeout(resolve, 0));
        sliceAt = performance.now() + 20;
      }
    }
  }
  if (drySupport) addMesh(drySupport, false);
  let trunks = 0;
  for (const [x, z, y, width, height, , reference = 1.8] of treeRows) {
    const ground = groundAt?.(x, z);
    const h = y + height - reference;
    if (ground === undefined || h < 3) continue;
    const radius = THREE.MathUtils.clamp(width * .038, .13, .36);
    const trunk = Math.min(2.3, h * .40);
    world.createCollider(RAPIER.ColliderDesc.cylinder(trunk * .5, radius).setTranslation(x, ground + trunk * .5, z));
    trunks++;
  }
  const player = world.createCollider(RAPIER.ColliderDesc.capsule(.55, .33).setTranslation(0, 200, 0));
  const controller = world.createCharacterController(SKIN);
  const cameraBall = new RAPIER.Ball(.23);
  const bicycleNose = new RAPIER.Ball(.13);
  const shoeShapes = new Map();
  controller.setMaxSlopeClimbAngle(Math.PI * .255);
  controller.setMinSlopeSlideAngle(Math.PI * .30);
  world.step();
  let movementMode;
  const toX = x => (x - origin.x) / scale;
  const toY = y => (y - origin.y) / scale;
  const toZ = z => (z - origin.z) / scale;
  const solid = c => !water.has(c.handle) && c.handle !== iceHandle;
  const allSolid = c => !water.has(c.handle);
  const iceCovers = (x, z) => iceHandle !== undefined && ice.covers(toX(x), toZ(z));
  const solidAt = (x, z) => iceCovers(x, z) ? allSolid : solid;
  const isWater = c => water.has(c.handle);
  const notFrozenWater = c => water.has(c.handle) && c.handle !== campusLake;
  const waterFilterAt = (x,z) => iceCovers(x,z) ? notFrozenWater : isWater;
  function nearFishingWater(x,z,range=0) {
    const localX=toX(x), localZ=toZ(z), r=range/scale;
    return waterBounds.some(b=>localX>=b.minX-r&&localX<=b.maxX+r&&localZ>=b.minZ-r&&localZ<=b.maxZ+r);
  }
  function fishingWater(x,z,top,depth) {
    if(!nearFishingWater(x,z)) return;
    const level=rayY(x,z,top,depth,waterFilterAt(x,z));
    if(level===undefined) return;
    // Some shoreline solids and bridges overlap the water sensor in plan view.
    // Only offer water with no solid surface masking it from above.
    if(rayY(x,z,top,top-level-.045*scale,solidAt(x,z))===undefined) return level;
  }
  function blocked(a,b,filter=solid) {
    const dx=b.x-a.x, dy=b.y-a.y, dz=b.z-a.z;
    const distance=Math.hypot(dx,dy,dz);
    if (!distance) return false;
    const ray=new RAPIER.Ray(a,{x:dx/distance,y:dy/distance,z:dz/distance});
    return world.castRay(ray,distance,false,excludeSensors,undefined,player,undefined,filter)!==null;
  }
  function fishingArcClear(start,x,y,z) {
    // Give the cast some lift to clear a low bank or rail, not a building.
    const from={x:toX(start.x),y:toY(start.y),z:toZ(start.z)};
    const dest={x:toX(x),y:toY(y)+.13,z:toZ(z)};
    const arc={x:(from.x+dest.x)*.5,y:Math.max(from.y+1.25,dest.y+1.7),z:(from.z+dest.z)*.5};
    return !blocked(from,arc)&&!blocked(arc,dest);
  }
  const blocksBike = c => solid(c) && !roads.has(c.handle) && !floors.has(c.handle);
  const blocksOnLawn = c => solid(c) && !roads.has(c.handle) && !lawns.has(c.handle);
  const excludeSensors = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
  const levelAt = (x,z) => rayY(x,z,origin.y+8*scale,24*scale,c=>c.handle===campusLake);
  // 湖面网格在岸边直接截断。沿八个方向找最近的岸线，在约三米内渐变至游泳深度。
  const shoreDirs = Array.from({length:8}, (_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)]);
  function shoreBed(x,z,surface) {
    let radius=3;
    for (const [dx,dz] of shoreDirs) {
      const wet = r => levelAt(x+dx*r*scale,z+dz*r*scale)!==undefined;
      if (wet(radius)) continue;
      let lo=0;
      for (let i=0;i<6;i++) {
        const mid=(lo+radius)*.5;
        if (wet(mid)) lo=mid;
        else radius=mid;
      }
    }
    if (radius<3) return surface - radius*.32*scale;
  }
  let storage;
  try { storage = globalThis.localStorage; } catch { /* session only */ }
  const ice = createLakeIce({ storage, onImpact: onIceImpact, waterAt: (x,z) =>
    levelAt(origin.x+x*scale,origin.z+z*scale) });
  function iceSurface(x,z) {
    if (!iceCovers(x,z)) return;
    return rayY(x,z,origin.y+(iceTop+.10)*scale,(iceTop-iceBottom+.20)*scale,
      c=>c.handle===iceHandle,true);
  }
  function iceFooting(x,z,foot) {
    if (toY(foot) < iceBottom-.12 || toY(foot) > iceTop+.12) return false;
    const surface = iceSurface(x,z);
    return surface !== undefined && Math.abs(foot-surface) <= .12*scale;
  }
  const lakeIce = {
    mesh: lakeMesh,
    get active() { return ice.active; },
    setWinter: ice.setWinter,
    snapshot: ice.snapshot,
    footing: iceFooting,
    surface: iceSurface,
    land(x,z,foot) {
      return iceFooting(x,z,foot) && ice.land(toX(x),toZ(z));
    },
    castTarget(x,z) {
      const target = ice.castTarget(toX(x),toZ(z));
      return target && { x: origin.x+target.x*scale, y: target.y, z: origin.z+target.z*scale };
    },
    near(x,z) {
      if (levelAt(x,z) !== undefined) return true;
      for (const distance of [6,12,18,24]) for (let i=0;i<12;i++) {
        const angle = i * Math.PI / 6;
        if (levelAt(x+Math.cos(angle)*distance*scale,z+Math.sin(angle)*distance*scale) !== undefined) return true;
      }
      return false;
    },
  };

  function rayY(x, z, y, depth, filter, walkable = false) {
    if (depth <= 0) return;
    const ray = new RAPIER.Ray({x: toX(x), y: toY(y), z: toZ(z)}, {x: 0, y: -1, z: 0});
    const args = [ray, depth / scale, false];
    const hit = world.castRayAndGetNormal(...args, undefined, undefined, player, undefined, filter);
    if (!hit) return;
    if (!walkable || hit.normal.y > .54) return y - hit.timeOfImpact * scale;
    // 找到斜面边缘时继续检查下方地面。
    let closest = Infinity;
    world.intersectionsWithRay(...args, next => {
      if (next.normal.y > .54) closest = Math.min(closest, next.timeOfImpact);
      return true;
    }, undefined, undefined, player, undefined, filter);
    if (closest < Infinity) return y - closest * scale;
  }

  const isUpperGround = collider => upperGround.has(collider.handle);
  function upperAt(x,z,top,depth) {
    const y = rayY(x,z,top,depth,isUpperGround,true);
    return y !== undefined && toY(y) > -2.55 ? y : undefined;
  }

  function onlyFloorContacts() {    const count = controller.numComputedCollisions();
    if (!count) return false;
    for (let i = 0; i < count; i++) {
      if (controller.computedCollision(i).normal1.y < .96) return false;
    }
    return true;
  }

  function climbBikeLip(eyePosition, eye, center, wanted) {
    const distance=Math.hypot(wanted.x,wanted.z);
    if (distance<.002) return;
    const ux=wanted.x/distance, uz=wanted.z/distance;
    const footY=eyePosition.y-eye*scale;
    const floor=rayY(eyePosition.x,eyePosition.z,footY+.04*scale,.19*scale,solid,true);
    if (floor===undefined) return;
    const top=floor+(BICYCLE_STEP_HEIGHT+.004)*scale;
    let lip;
    // Probe just ahead of the capsule. A wall has no walkable surface within the wheel height.
    for (const reach of [.30,.38,.46,.54]) {
      const support=rayY(eyePosition.x+ux*reach*scale,eyePosition.z+uz*reach*scale,
        top,(BICYCLE_STEP_HEIGHT+.004)*scale,solid,true);
      if (support!==undefined&&support-floor>.035*scale) {lip=support;break;}
    }
    if (lip===undefined) return;
    const lift=(lip-footY)/scale+SKIN;
    if (lift<=0||lift>BICYCLE_STEP_HEIGHT+SKIN) return;
    const cast=(from,motion)=>world.castShape(from,IDENTITY,motion,player.shape,SKIN*.4,1,true,excludeSensors,undefined,player,undefined,solid);
    if (cast(center,{x:0,y:lift,z:0})) return;
    const raised={x:center.x,y:center.y+lift,z:center.z};
    // Move just beyond the contact skin so crawling speed can clear the leading edge.
    const across=Math.max(distance,.065);
    const motion={x:ux*across,y:0,z:uz*across};
    if (cast(raised,motion)) return;
    const waterLevel=rayY(eyePosition.x+motion.x*scale,eyePosition.z+motion.z*scale,
      lip+.10*scale,.24*scale,isWater);
    if (waterLevel!==undefined&&waterLevel>=lip-.08*scale) return;
    return {...motion,y:lift};
  }

  function followGroundSurface(eyePosition, eye, center, wanted, onLawn = false) {
    const distance = Math.hypot(wanted.x, wanted.z);
    if (distance < .001) return;
    const foot = eyePosition.y - eye * scale - SKIN * scale;
    const step = onLawn ? WALK_STEP_HEIGHT : BICYCLE_STEP_HEIGHT;
    const top = foot + (step + .015) * scale;
    const nextX = eyePosition.x + wanted.x * scale;
    const nextZ = eyePosition.z + wanted.z * scale;
    const support = rayY(nextX, nextZ, top, (step + .22) * scale, solidAt(nextX,nextZ), true);
    if (support === undefined) return;
    const rise = (support - foot) / scale;
    if (rise < -.19 || rise > step) return;
    // 用脚下高度跨过铺装或草地接缝，同时扫掠胶囊，保留墙体和其他障碍物。
    const cast = (from, motion) => world.castShape(from, IDENTITY, motion, player.shape,
      SKIN * .4, 1, true, excludeSensors, undefined, player, undefined, onLawn ? blocksOnLawn : blocksBike);
    const raised = { ...center, y: center.y + Math.max(0, rise) };
    if (rise > .001 && cast(center, { x: 0, y: rise, z: 0 })) return;
    if (cast(raised, { x: wanted.x, y: 0, z: wanted.z })) return;
    if (rise < -.001 && cast({ ...raised, x: raised.x + wanted.x, z: raised.z + wanted.z },
      { x: 0, y: rise, z: 0 })) return;
    return { x: wanted.x, y: rise, z: wanted.z };
  }

  // ---- 动态障碍：投放的摆件、NPC、停着的车 ----
  // 坐标一律用「模型本地米」，和 root.position.set(x,y,z) 同一套，不用再换算。
  const obstacleHandles = new Map();
  const dynamicObstacles = new Set();
  function setObstacle(key, spec) {
    if (!key || !spec) return;
    clearObstacle(key);
    const { x, y, z, hx, hy, hz, radius, halfHeight, yaw = 0 } = spec;
    if (![x, y, z].every(Number.isFinite)) return;
    const desc = radius !== undefined
      ? RAPIER.ColliderDesc.cylinder(Math.max(halfHeight ?? .5, .05), Math.max(radius, .05))
      : RAPIER.ColliderDesc.cuboid(Math.max(hx ?? .1, .04), Math.max(hy ?? .1, .04), Math.max(hz ?? .1, .04));
    desc.setTranslation(x, y, z);
    if (yaw) desc.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    const collider = world.createCollider(desc);
    obstacleHandles.set(key, collider);
    dynamicObstacles.add(collider.handle);
    // 广相只在 step() 里刷新；不步进的话射线和扫掠都看不到新加的碰撞体
    world.step();
  }
  function clearObstacle(key) {
    const collider = obstacleHandles.get(key);
    if (!collider) return;
    obstacleHandles.delete(key);
    dynamicObstacles.delete(collider.handle);
    world.removeCollider(collider, true);
    world.step();
  }

  return {
    setObstacle,
    clearObstacle,
    // 路灯灯杆：程序化生成的 InstancedMesh，不在 model 里，registerStaticGroup 收不到，
    // 所以人能从杆子里穿过去。这里按 night 给出的本地坐标逐根补圆柱碰撞体。
    // 进 dynamicObstacles：不会被当成可站立面（support 会忽略），但物理上照样挡人。
    addLampPosts(list = []) {
      let added = 0;
      for (const lamp of list) {
        if (!lamp || lamp.hidden) continue;
        const { x, y, z } = lamp;
        if (![x, y, z].every(Number.isFinite)) continue;
        const height = Math.max(1.6, lamp.height || 6.55);
        const radius = lamp.radius || (lamp.style === 'avenue' ? .16 : .19);
        const collider = world.createCollider(RAPIER.ColliderDesc.cylinder(height / 2, radius)
          .setTranslation(x, y + height / 2, z));
        dynamicObstacles.add(collider.handle);
        obstacleHandles.set('lamp:' + (lamp.id ?? added), collider);
        added++;
      }
      if (added) world.step();
      lampPosts += added;
      return added;
    },
    addStaticGroup(root) {
      if (!root) return;
      registerStaticGroup(root);
      world.step();
    },
    get obstacleCount() { return obstacleHandles.size; },
    get lampPosts() { return lampPosts; },
    shelteredAt(x,y,z) {
      const ray=new RAPIER.Ray({x:toX(x),y:toY(y),z:toZ(z)},{x:0,y:1,z:0});
      return world.castRay(ray,40,false,excludeSensors,undefined,player,undefined,solid)!==null;
    },
    stats: { colliders, triangles, trunks },
    // Debug panel only. The complete campus triangle soup is too large for mobile debug buffers.
    nearbyShapes(x,y,z) {
      const handles=new Set();
      world.collidersWithAabbIntersectingAabb({x,y,z},{x:22,y:12,z:22},c=>{
        if(c.shapeType()!==RAPIER.ShapeType.TriMesh)handles.add(c.handle);
        return true;
      });
      return world.debugRender(0,c=>handles.has(c.handle)).vertices;
    },
    debugRay(x, z, top, depth = 400 * scale) {
      const ray = new RAPIER.Ray({x: toX(x), y: toY(top), z: toZ(z)}, {x: 0, y: -1, z: 0});
      const hit = world.castRayAndGetNormal(ray, depth / scale, false);
      if (!hit) return null;
      return { y: top - hit.timeOfImpact * scale, ny: +hit.normal.y.toFixed(3), handle: hit.collider.handle,
        water: water.has(hit.collider.handle), floor: floors.has(hit.collider.handle) };
    },
    debugIntersections(x, z, top, depth = 400 * scale) {
      const ray = new RAPIER.Ray({x: toX(x), y: toY(top), z: toZ(z)}, {x: 0, y: -1, z: 0});
      const list = [];
      world.intersectionsWithRay(ray, depth / scale, false, (h) => {
        list.push({ y: +(top - h.timeOfImpact * scale).toFixed(2), ny: +h.normal.y.toFixed(2), handle: h.collider.handle });
        return true;
      });
      return list;
    },
    ...(audit ? { audit, auditSkip: Object.fromEntries(audit.skipNames), auditSkipped: [...audit.skipNames.keys()] } : {}),
    upperAt,
    terrain(x, z, top) { return rayY(x, z, top, top - origin.y + 60 * scale, c => floors.has(c.handle)); },
    support(x, z, top, depth = 240 * scale, waterSurface) {
      const base = solidAt(x, z);
      // 整校模型的连续底面在水下仅 7cm。只在精工湖测水深时排除它。
      const ignoreBase = waterSurface !== undefined && continuousBase !== undefined &&
        Math.abs(levelAt(x, z) - waterSurface) < .01 * scale;
      const filter = c => base(c) && !dynamicObstacles.has(c.handle) &&
        (!ignoreBase || c.handle !== continuousBase);
      const direct = rayY(x, z, top, depth, filter, true);
      if (direct !== undefined) return direct;
      if (ignoreBase) {
        const bed=shoreBed(x,z,waterSurface);
        return bed<=top && bed>=top-depth ? bed : undefined;
      }
      // Draco 压缩出来的大三角在个别方向上会漏判（点状空腔）：单射线打空，人就直接掉下去。
      // 落地点判定补打相邻 4 个点，取最高的有效落点，掉洞的概率从点状降到零。
      let best;
      for (const [ox, oz] of SUPPORT_PROBES) {
        const y = rayY(x + ox * scale, z + oz * scale, top, depth, filter, true);
        if (y !== undefined && (best === undefined || y > best)) best = y;
      }
      return best;
    },
    topSolid(x,z,top,depth) { return rayY(x,z,top,depth,solidAt(x,z)); },
    water(x, z, top, depth) { return rayY(x, z, top, depth, waterFilterAt(x,z)); },
    stepSurface(x,z,foot) {
      const base=solidAt(x,z);
      const origin={x:toX(x),y:toY(foot)+.18,z:toZ(z)};
      const ray=new RAPIER.Ray(origin,{x:0,y:-1,z:0});
      const hit=world.castRayAndGetNormal(ray,.65,false,excludeSensors,undefined,player,undefined,base);
      if (!hit) return 'paving';
      if (hit.collider.handle===iceHandle) return 'ice';
      const surf=stepSurfaces.get(hit.collider.handle)||'paving';
      // 道路边缘与草皮常共面（仅差几厘米），若脚下紧贴着硬质路面则优先按路面发声，不误播草地声
      if (surf==='grass') {
        const hardHit=world.castRayAndGetNormal(ray,.65,false,excludeSensors,undefined,player,undefined,
          c=>base(c)&&(stepSurfaces.get(c.handle)==='asphalt'||stepSurfaces.get(c.handle)==='paving'));
        if (hardHit && Math.abs(hardHit.timeOfImpact - hit.timeOfImpact) <= .08) {
          return stepSurfaces.get(hardHit.collider.handle)||'paving';
        }
      }
      return surf;
    },
    nearFishingWater,
    fishingWater,
    fishingArcClear,
    lakeIce,
    lakeWater(x,z,top,depth) { return rayY(x,z,top,depth,c=>c.handle===campusLake); },
    clearAt(x, floor, z, waterSurface) {
      const center = {x: toX(x), y: toY(floor) + CENTER + SKIN * 2, z: toZ(z)};
      const base = solidAt(x, z);
      const wading=waterSurface!==undefined && continuousBase!==undefined && levelAt(x,z)!==undefined;
      return !world.intersectionWithShape(center, IDENTITY, player.shape, undefined, undefined, player, undefined,
        c => base(c) && !dynamicObstacles.has(c.handle) && !(wading && c.handle===continuousBase));
    },
    bikeObstacle(eyePosition, eyeHeight, dx, dz, reach) {
      const distance=Math.hypot(dx,dz)/scale;
      if (distance<.001) return false;
      const start={x:toX(eyePosition.x),y:toY(eyePosition.y)-eyeHeight+.77,z:toZ(eyePosition.z)};
      const length=reach+distance;
      const motion={x:dx/scale/distance*length,y:0,z:dz/scale/distance*length};
      return Boolean(world.castShape(start,IDENTITY,motion,bicycleNose,.01,1,false,
        excludeSensors,undefined,player,undefined,blocksBike));
    },
    move(eyePosition, eyeHeight, dx, dy, dz, mode, wasGrounded=false) {
      if (movementMode !== mode) {
        movementMode = mode;
        if (mode === 'flight') {
          controller.disableAutostep();
          controller.disableSnapToGround();
        } else {
          const step=mode==='ride'?BICYCLE_STEP_HEIGHT:mode==='cart'?.18:WALK_STEP_HEIGHT;
          const width=mode==='cart'?.26:.18;
          controller.enableAutostep(step,width,false);
          controller.enableSnapToGround(mode==='ride'?.27:mode==='cart'?.12:.19);
        }
      }
      const eye = eyeHeight ?? EYE;
      const center = {x: toX(eyePosition.x), y: toY(eyePosition.y) - eye + CENTER, z: toZ(eyePosition.z)};
      const wanted = {x: dx / scale, y: dy / scale, z: dz / scale};
      player.setTranslation(center);
      if (mode === 'ride' && wasGrounded && dy <= 0) {
        const support = followGroundSurface(eyePosition, eye, center, wanted);
        if (support) return { x: dx, y: support.y * scale, z: dz, grounded: true, ceiling: false };
      }
      const movementFilter = solidAt(eyePosition.x+dx,eyePosition.z+dz);
      controller.computeColliderMovement(player, wanted, excludeSensors, undefined, movementFilter);
      let result = controller.computedMovement();
      let grounded = controller.computedGrounded();
      const distanceSq = wanted.x ** 2 + wanted.z ** 2;
      const progress = result.x * wanted.x + result.z * wanted.z;
      if (mode === 'walk' && (grounded || wasGrounded) && dy <= 0 && distanceSq > .000025 &&
          progress < distanceSq * .8) {
        for (let i = 0; i < controller.numComputedCollisions(); i++) {
          const contact = controller.computedCollision(i);
          if (!lawns.has(contact.collider?.handle)) continue;
          // 草地边缘的侧面可能卡住胶囊，确认有落脚点再跨过接缝。
          const support = followGroundSurface(eyePosition, eye, center, wanted, true);
          if (support) { result = support; grounded = true; }
          break;
        }
      }
      if ((mode === 'ride' || mode === 'walk') && (grounded||wasGrounded) && dy <= 0 && distanceSq > .000025 &&
          progress < distanceSq * .8 && onlyFloorContacts()) {
        // 接触法线全朝上时，接缝的微小误差也可能清掉一整步的水平位移。
        // 从接缝上方重算，向上先扫胶囊，最后仍须落回原来高度附近。
        const lift = .055;
        const hit = world.castShape(center, IDENTITY, {x: 0, y: lift, z: 0}, player.shape,
          SKIN * .5, 1, true, excludeSensors, undefined, player, undefined, movementFilter);
        if (!hit) {
          player.setTranslation({x: center.x, y: center.y + lift, z: center.z});
          controller.computeColliderMovement(player, {x: wanted.x, y: wanted.y - lift, z: wanted.z}, excludeSensors, undefined, movementFilter);
          const retry = controller.computedMovement();
          retry.y += lift;
          const retryGrounded=controller.computedGrounded();
          if (retryGrounded && Math.abs(retry.y) < .035 &&
              retry.x * wanted.x + retry.z * wanted.z > progress) {
            result=retry;
            grounded=true;
          }
          player.setTranslation(center);
        }
      }
      if (mode==='ride'&&(grounded||wasGrounded)&&dy<=0&&distanceSq>.000004&&
          result.x*wanted.x+result.z*wanted.z<distanceSq*.70) {
        const step=climbBikeLip(eyePosition,eye,center,wanted);
        if (step) {result=step;grounded=true;}
      }
      // After the capsule sweep, correct small downward penetrations at
      // triangle boundaries. Keep XY and never step through a ceiling.
      if ((mode === 'walk' || mode === 'ride') && dy <= 0 && (wasGrounded || grounded)) {
        const x=eyePosition.x+result.x*scale, z=eyePosition.z+result.z*scale;
        const start=eyePosition.y-eye*scale;
        const floor=upperAt(x,z,start+.32*scale,.76*scale);
        if (floor!==undefined && floor > start+(result.y+.015)*scale &&
            floor <= start+.32*scale && this.clearAt(x,floor,z)) {
          result.y=(floor-start)/scale+SKIN;
          grounded=true;
        }
      }
      let ceiling = false;
      if (dy > 0) {
        for (let i = 0; i < controller.numComputedCollisions(); i++) {
          if (controller.computedCollision(i).normal1.y < -.45) { ceiling = true; break; }
        }
      }
      let wallImpact=false;
      if (mode==='ride'&&distanceSq>.000004&&result.x*wanted.x+result.z*wanted.z<distanceSq*.58) {
        for (let i=0; i<controller.numComputedCollisions(); i++) {
          const {normal1}=controller.computedCollision(i);
          if (Math.abs(normal1.y)<.55&&-(normal1.x*wanted.x+normal1.z*wanted.z)>.45*Math.sqrt(distanceSq)) {
            wallImpact=true;
            break;
          }
        }
      }
      return { x: result.x * scale, y: result.y * scale, z: result.z * scale, grounded, ceiling, wallImpact };
    },
    soleCorrection(center, rotation, worldScale) {
      const stature = Math.round(worldScale / scale * 1000) / 1000;
      if (!shoeShapes.has(stature)) {
        shoeShapes.set(stature, new RAPIER.Cuboid(.061 * stature, .006 * stature, .136 * stature));
      }
      const start = {x: toX(center.x), y: toY(center.y) + .34, z: toZ(center.z)};
      const hit = world.castShape(start, rotation, {x: 0, y: -1, z: 0}, shoeShapes.get(stature),
        .005, .60, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, player, undefined, solidAt(center.x,center.z));
      if (hit) return (.34 - hit.time_of_impact) * scale;
    },
    lineBlocked(from,to) {
      return blocked({x:toX(from.x),y:toY(from.y),z:toZ(from.z)},
        {x:toX(to.x),y:toY(to.y),z:toZ(to.z)},
        c=>solid(c) && !dynamicObstacles.has(c.handle));
    },
    clipCamera(from, desired) {
      const start = {x: toX(from.x), y: toY(from.y), z: toZ(from.z)};
      const motion = {x: (desired.x - from.x) / scale, y: (desired.y - from.y) / scale, z: (desired.z - from.z) / scale};
      const hit = world.castShape(start, IDENTITY, motion, cameraBall, .05, 1, true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, player, undefined, solidAt(desired.x,desired.z));
      if (hit) desired.lerp(from, 1 - Math.max(0, hit.time_of_impact - .02));
      return desired;
    },
  };
}
