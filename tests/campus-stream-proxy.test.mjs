// 分块后的主包必须「还站得住」。
//
// 拆分做的是：主包里建筑换成简化替身、地形轻微降精，明细切进 building-*.bin 走近再换。
// 这时候最怕两件事：
//   · 地形被简化后出现缝隙 → 人直接掉穿（主包几何就是物理碰撞体）
//   · 该原样留的东西被切走 → 走近前脚下是空的
// 这里拿真几何 + 真 Rapier 采样一遍，再核对「不许动的」有没有被动。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { loadCampusModel } from './campus-model.mjs';

const DIR = new URL('../models/campus-blocks/', import.meta.url);
const VARIANTS = ['original', 'cg', 'mg'];
const manifestPath = id => `models/campus-blocks/manifest-campus-stream-${id}.json`;
const readManifest = id => JSON.parse(readFileSync(new URL(manifestPath(id), new URL('../', import.meta.url)), 'utf8'));

test('三套主包都登记了建筑区块，且分块文件齐全、体积对得上', () => {
  for (const id of VARIANTS) {
    const manifest = readManifest(id);
    assert.ok(manifest.buildingZones.length >= 20, `${id} 只有 ${manifest.buildingZones.length} 个区块`);
    for (const zone of manifest.buildingZones) {
      assert.match(zone.revision, /^[a-f0-9]{16}$/, `${id} 区块 revision 格式不对`);
      assert.equal(zone.file, `building-${zone.revision}.bin`);
      const file = new URL(zone.file, DIR);
      assert.ok(existsSync(file), `${id} 缺 ${zone.file}`);
      const raw = readFileSync(file);
      assert.equal(raw.length, zone.bytes, `${zone.file} 字节数与清单不符`);
      assert.equal(raw.subarray(0, 4).toString('ascii'), 'CZD1', `${zone.file} 头不是 CZD1`);
      assert.equal(zone.bounds.length, 6);
      assert.ok(zone.bounds.slice(0, 3).every((low, index) => low <= zone.bounds[index + 3]));
    }
    // 主包必须带 gzip 那份 —— 线上只传 .glb.gz
    assert.equal(manifest.model.gzip.file, `campus-${manifest.model.gzip.revision}.glb.gz`);
    assert.ok(existsSync(new URL(manifest.model.gzip.file, DIR)), `${id} 缺 gzip 主包`);
  }
});

test('主包里的建筑带着流式标记，栈道 / 桥 / 台阶 / 水面一个都没被切走', async () => {
  const { model, gltf } = await loadCampusModel(manifestPath('original'));
  const flagged = gltf.nodes.filter(node => node.mesh !== undefined && node.extras?.streamNode !== undefined);
  assert.ok(flagged.length > 200, `带 streamNode 的节点只有 ${flagged.length} 个，拆分没写进主包`);
  for (const node of flagged) {
    assert.ok(Number.isSafeInteger(node.extras.streamNode), `${node.name} 的 streamNode 不是整数`);
    assert.ok(node.extras.streamParts > 0 && node.extras.streamParts < 2 ** 16, `${node.name} 的 streamParts 越界`);
  }

  // 这些是踩上去的地方，简化/切走都会让人走形 —— 必须留在主包且没有流式标记。
  const WALKABLE = /栈道|栈桥|台阶|踏步|楼梯|坐阶|盲道|水面|湖面|footbridge|boardwalk/i;
  const walked = model.children.filter(mesh => WALKABLE.test(mesh.name || ''));
  assert.ok(walked.length > 5, `只找到 ${walked.length} 个可走面，命名假设不成立了`);
  const streamed = model.children.filter(mesh => WALKABLE.test(mesh.name || '') && mesh.userData.streamNode !== undefined);
  assert.deepEqual(streamed.map(mesh => mesh.name), [], '这些几何被切进 bin 了，走近前脚下会空');
});

test('简化后的主包仍然站得住：没有掉洞、没有陷进地面', async () => {
  const { THREE, model, pick } = await loadCampusModel(manifestPath('original'));
  const { createCampusPhysics } = await import('../js/campusPhysics.js');
  const physics = await createCampusPhysics({ model, scale: 1, pick: { meshes: pick } }, []);
  assert.ok(physics.stats.colliders > 1000, `碰撞体只有 ${physics.stats.colliders} 个`);

  const box = new THREE.Box3().setFromObject(model);
  const holes = [], buried = [];
  let sampled = 0;
  for (let x = box.min.x + 2; x < box.max.x; x += 10) {
    for (let z = box.min.z + 2; z < box.max.z; z += 10) {
      sampled++;
      const terrain = physics.terrain(x, z, 120);
      if (terrain === undefined) continue;
      const support = physics.support(x, z, 120);
      if (!Number.isFinite(support)) { holes.push([+x.toFixed(1), +z.toFixed(1)]); continue; }
      // 阈值取 1.2 而不是 0.8：体育中心看台是 0.8~1.0 米一级的大台阶，
      // 站在下一级时头顶正好有上一级，0.8 会把它当成「陷进地面」误报。
      // 真正陷到地下的情况是几米级落差，1.2 足够分开。
      const above = physics.terrain(x, z, support + 1.2);
      if (above !== undefined && above - support > 1.2) buried.push([+x.toFixed(1), +z.toFixed(1), +support.toFixed(2), +above.toFixed(2)]);
    }
  }
  assert.ok(sampled > 10000, `只采样了 ${sampled} 个点`);
  assert.deepEqual(holes.slice(0, 8), [], `主包有 ${holes.length} 处掉洞（地形简化把面删穿了）`);
  assert.deepEqual(buried.slice(0, 8), [], `主包有 ${buried.length} 处陷入地面（支撑面比地面低）`);
});
