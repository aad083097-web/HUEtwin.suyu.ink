// 自测系统 ①：整校地面的「站得住」回归。
//
// 这条测的是踩过的坑，不是代码形状：新模型上线那会儿，人走两步就掉进底座、
// 大片草地穿模、操场下面是 4.37 米的隐形悬空地板。光看网格名（道路/草地/广场…）
// 判断不出来 —— 名字全对，几何是空的。
//
// 做法：把整校 glb 解成真几何 → 建真物理（Rapier）→ 按 8 米网格撒 3 万个点，
// 每个点问三次：脚下能不能站、脚下 1 米内还有没有更高的地面、从空中落下来会停在哪。
// 判据（对应踩过的三类症状）：
//   · 有地面却找不到落脚面        = 掉洞
//   · 脚上方 0.8 米以上还有地面    = 陷进地面（塌陷）
//   · 地标网格上站的不是它自己    = 隐形悬空地板
// 地标点不取包围盒中心（环形跑道、L 形广场的中心根本不在网格上），
// 而是取每块网格里面积最大的那个三角的重心 —— 一定在网格内部。
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCampusModel } from './campus-model.mjs';

const LANDMARKS = [
  '第一操场__第一操场蓝色跑道',
  '第一操场__草坪深色',
  '校区_04-05_8',
  '土木工程学院 · 落地圆角铺坪',
  '情人坡 · 山路接坡',
  '湿地栈道 · 贴地接路与跨水桩',
  '体育中心 · 西侧环路',
  '一二社区之间的篮球场和排球场__排球场深青绿铺装',
  '水岸亲水亭与台阶平台_1',
];

// 整校模型解一次，两个用例共用（解码 + 建几何约 1 秒）。
const ready = loadCampusModel();

// 世界坐标下的顶点。glb 的节点自带 translation/scale，直接用几何本地坐标会整体错位。
function worldPositions(mesh) {
  const source = mesh.geometry.attributes.position.array;
  const out = new Float32Array(source.length);
  const matrix = mesh.matrixWorld.elements;
  for (let i = 0; i < source.length; i += 3) {
    const x = source[i], y = source[i + 1], z = source[i + 2];
    out[i] = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
    out[i + 1] = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
    out[i + 2] = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
  }
  return out;
}

// 取这块网格里面积最大的三角的重心：一定是网格内部，不会落进 L 形/环形网格的空处。
function landmarkSpot(mesh) {
  const array = worldPositions(mesh);
  let best;
  for (let i = 0; i < array.length; i += 9) {
    const area = Math.abs((array[i + 3] - array[i]) * (array[i + 8] - array[i + 2])
      - (array[i + 5] - array[i + 2]) * (array[i + 6] - array[i]));
    if (!best || area > best.area) {
      best = {
        area,
        x: (array[i] + array[i + 3] + array[i + 6]) / 3,
        y: (array[i + 1] + array[i + 4] + array[i + 7]) / 3,
        z: (array[i + 2] + array[i + 5] + array[i + 8]) / 3,
      };
    }
  }
  return best;
}


test('整校地面：没有掉洞、没有塌陷，地标处站的就是它自己的表面', async () => {
  const { THREE, model, pick } = await ready;
  const { createCampusPhysics } = await import('../js/campusPhysics.js');
  const physics = await createCampusPhysics({ model, scale: 1, pick: { meshes: pick } }, []);
  assert.ok(physics.stats.colliders > 1000, `碰撞体只有 ${physics.stats.colliders} 个，模型没被注册进去`);

  // —— 1. 网格采样：掉洞 / 陷进地面 ——
  // 判据说明：support() 给的是「人能落脚的那层」，terrain() 给的是「地面层」。
  //   · 支撑面打空、但这一列明明有地面 → 掉洞（人直接掉穿）
  //   · 脚上方 1 米内还有一层地面 → 人陷到地面以下了（老模型出现过：支撑面比视觉地面低 2 米）
  const box = new THREE.Box3().setFromObject(model);
  const holes = [], buried = [];
  let sampled = 0, withTerrain = 0;
  for (let x = box.min.x + 2; x < box.max.x; x += 8) {
    for (let z = box.min.z + 2; z < box.max.z; z += 8) {
      sampled++;
      const terrain = physics.terrain(x, z, 120);
      if (terrain === undefined) continue;
      // Water sensors sit above steep submerged banks. Those banks are
      // swimming terrain, not a walkable floor. Test bridges above water.
      const water = physics.water(x,z,120,180);
      if (water !== undefined && terrain < water) continue;
      withTerrain++;
      const support = physics.support(x, z, 120);
      if (!Number.isFinite(support)) { holes.push([+x.toFixed(1), +z.toFixed(1), +terrain.toFixed(2)]); continue; }
      const above = physics.terrain(x, z, support + 1);
      if (above !== undefined && above - support > .8) {
        buried.push([+x.toFixed(1), +z.toFixed(1), +support.toFixed(2), +above.toFixed(2)]);
      }
    }
  }
  const rate = holes.length / Math.max(1, withTerrain);
  assert.deepEqual(buried, [], `有 ${buried.length} 个点陷到地面以下（前几个：[x, z, 支撑面, 头顶地面]）${JSON.stringify(buried.slice(0, 8))}`);
  assert.ok(rate < .01, `有 ${holes.length}/${withTerrain} 个点找不到落脚面（掉洞 ${(100 * rate).toFixed(2)}%），前几个：[x, z, 地面高度] ${JSON.stringify(holes.slice(0, 8))}`);

  // —— 2. 地标：取网格内部一点，站上去的必须是这块网格自己的表面 ——
  const failures = [];
  let checked = 0;
  for (const name of LANDMARKS) {
    const mesh = model.getObjectByName(name);
    if (!mesh) { failures.push(`${name}：模型里找不到这个网格`); continue; }
    const spot = landmarkSpot(mesh);
    if (!spot || !Number.isFinite(spot.x)) { failures.push(`${name}：这块网格没有可用的三角`); continue; }
    const { x, y: own, z } = spot;
    // 从这块网格上方 1.5 米往下打：走过去踩到的应该是它本身。
    // （从 40 米外打会先命中看台雨棚之类的上层结构，那是另一回事。）
    const near = physics.support(x, z, own + 1.5);
    const fromTop = physics.support(x, z, own + 40);
    checked++;
    if (!Number.isFinite(near)) { failures.push(`${name}：站不住（支撑面打空）`); continue; }
    if (Math.abs(near - own) > .6) {
      failures.push(`${name}：支撑面 ${near.toFixed(2)} 与自身表面 ${own.toFixed(2)} 差 ${(near - own).toFixed(2)} 米`);
      continue;
    }
    // 反面情形：地面之上糊了一块隐形地板（操场当年就是支撑面比视觉地面高 2.2 米）
    if (Number.isFinite(fromTop) && fromTop < own - .6) {
      failures.push(`${name}：从上方落下来的支撑面 ${fromTop.toFixed(2)} 比这块表面还低 ${(own - fromTop).toFixed(2)} 米`);
    }
  }
  assert.deepEqual(failures, [], failures.join('；'));
  assert.ok(checked >= 6, `只验到 ${checked} 个地标，样本太少`);
}, { timeout: 300000 });

test('手机和桌面连续跨过高处草地分块线、北岸与路肩，两端连廊门均拦住玩家', async () => {
  const {model,pick}=await ready;
  const {createCampusPhysics}=await import('../js/campusPhysics.js');
  for(const mobile of [true,false]){
    const physics=await createCampusPhysics({model,scale:1,pick:{meshes:pick},mobile},[]);
    for(const [x,z,dx,dz,top,steps] of [
      [-5,-516,.08,0,24,100],[35,-379,0,.08,1,265],[-53,-29,0,.08,1,65],
      [174,-24,0,.08,9,150],[174,-40,0,-.08,9,150],
      [60,-525,.06,0,24,155],[0,-510,.06,0,33,155],
    ]){
      const y=physics.support(x,z,top);
      assert.ok(Number.isFinite(y));
      if(top>10)assert.ok(y>15,'起点必须在山坡上');
      const p={x,y:y+1.705,z};
      let grounded=true,dy=-.01;
      for(let i=0;i<steps;i++){
        const delta=physics.move(p,1.68,dx,dy,dz,'walk',grounded);
        p.x+=delta.x;p.z+=delta.z;p.y+=delta.y;
        grounded=delta.grounded;dy=grounded?-.01:dy-.005;
        const floor=physics.upperAt(p.x,p.z,top+6,50);
        if(floor!==undefined)assert.ok(p.y-1.68>=floor-.06,JSON.stringify({mobile,x,z,i,p,floor}));
      }
      if(x===174){
        assert.ok(p.y>10);
        assert.ok(dz>0?p.z< -15.5&&p.z> -16.4:p.z> -48.5&&p.z< -47.5);
      }else assert.ok(Math.hypot(p.x-x,p.z-z)>.7*steps*Math.hypot(dx,dz));
    }
  }
});
