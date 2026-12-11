// 自测系统 ②：网格分类规则（谁进碰撞、谁是贴花、谁是植被）。
//
// 这里钉的是历史事故：
//   · 「湖心岛植被」名字里有「植被」，却被当成树冠排除 → 人从岛顶掉进湖里
//   · 新模型里一大批「绿岛 / 补齐绿地 / 景观广场 / 贴地坐阶」名字对不上白名单 → 走上去掉底座
//   · 内环 1 米绿化带整块当实体 → 1 米宽的隐形墙横在人行道上
// 规则抽成了纯函数（js/campusPhysics.js 的 classifyStaticMesh），测试和线上跑同一份。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readGlb, hookThree } from './campus-model.mjs';

const hooks = hookThree();
const { classifyStaticMesh } = await import('../js/campusPhysics.js');
hooks.deregister();

const classify = (name, materials = ['沥青']) => classifyStaticMesh(name, materials);

test('地面类网格永远不会被当成贴花或植被丢掉', () => {
  const { gltf } = readGlb();
  const names = gltf.nodes.filter(node => node.mesh !== undefined).map(node => node.name).filter(Boolean);
  assert.ok(names.length > 1000, `模型里只有 ${names.length} 个命名网格，结构变了`);

  const GROUND = /操场|跑道|广场|草地|草坪|球场|道路|步道|铺装|栈道|木平台|看台|台阶|踏步|湖岸|石材|绿地|绿岛|地表|台地|停车/;
  // 名字里带「广场 / 道路 / 绿岛」的装饰件，本来就不该进碰撞：国旗、旗杆、斑马线、方向标识、灌木
  const DECOR = /国旗|旗杆|斑马线|虚线|标线|标识|方向牌|灌木/;
  const lost = names.filter(name => {
    if (DECOR.test(name)) return false;
    const { skip, veg, isWater } = classify(name, ['沥青']);
    return !isWater && (skip || veg) && GROUND.test(name);
  });
  assert.deepEqual(lost, [], `这些地面网格被判成了贴花/植被，走上去会掉：${lost.slice(0, 10).join(' / ')}`);
});

test('贴花、植被、水面各有明确归类', () => {
  // 贴花：有厚度就会挡人、会让人卡在半空，必须排除
  for (const name of ['斑马线', '过街标线', '宿舍浅灰窗台', '窗框', '盲道凸', '球场线', '草叶片', '道路改版 · 主干道自行车白色分隔线']) {
    assert.equal(classify(name).skip, true, name);
  }
  // 植被：树冠/绿篱一旦成实体，镜头贴树疯狂缩（草叶走上面的贴花分支）
  for (const name of ['香樟树冠', '绿篱A', '灌木丛', '竹叶']) {
    assert.equal(classify(name).veg, true, name);
  }
  // 但「湖心岛植被」是岛顶盖板，不是树
  assert.deepEqual(
    { skip: classify('lake_crescent_island__湖心岛植被').skip, veg: classify('lake_crescent_island__湖心岛植被').veg },
    { skip: false, veg: false },
  );
  // 水面单独归类：既不是可站地面，也不是障碍
  assert.equal(classify('QGIS 水面 · 精工湖').isWater, true);
  assert.equal(classify('QGIS 水面 · 精工湖', ['水面材质']).isWater, true);
  // 只用来撑场面的底座不参与碰撞
  assert.equal(classify('模型底座').skip, true);
});

test('内环绿化带只收路缘石那一圈', () => {
  const name = '道路改版 · 内环1米绿化带';
  assert.equal(classify(name, ['路缘石']).skip, true);
  assert.equal(classify(name, ['侧石']).skip, true);
  assert.equal(classify(name, ['沥青']).skip, false);
  assert.equal(classify(name, ['沥青']).veg, false);
});

test('分类结果的整体比例没有跑偏', () => {
  const { gltf } = readGlb();
  const names = gltf.nodes.filter(node => node.mesh !== undefined).map(node => node.name).filter(Boolean);
  let skip = 0, veg = 0, water = 0;
  for (const name of names) {
    const result = classify(name, ['沥青']);
    if (result.isWater) water++;
    else if (result.skip) skip++;
    else if (result.veg) veg++;
  }
  const share = value => value / names.length;
  assert.ok(share(skip) < .25, `被判成贴花的有 ${(100 * share(skip)).toFixed(0)}%，规则放太宽了`);
  assert.ok(share(veg) < .20, `被判成植被的有 ${(100 * share(veg)).toFixed(0)}%，规则放太宽了`);
  assert.ok(water >= 1 && share(water) < .05, `水面网格 ${water} 个，数量不对`);
});

test('没有材质名也不会抛异常', () => {
  assert.doesNotThrow(() => classify(undefined, []));
  assert.equal(classify('随便一块', []).road, false);
  assert.equal(classify('随便一块', [undefined, null]).skip, false);
});
