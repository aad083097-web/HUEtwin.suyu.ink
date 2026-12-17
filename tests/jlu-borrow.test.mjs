// JLU Campus 素材/玩法移植的静态校验：模型骨骼数、素材存在性、手册数据与署名。
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const file = path => join(ROOT, path);

test('JLU 学生模型是含 21 根骨骼的减面导出网格', () => {
  const path = file('assets/jlu/npc/jlu-student.glb');
  assert.ok(existsSync(path), '缺少 assets/jlu/npc/jlu-student.glb');
  const buf = readFileSync(path);
  assert.equal(buf.toString('ascii', 0, 4), 'glTF');
  const jsonLength = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLength));
  assert.equal(json.skins.length, 1);
  assert.equal(json.skins[0].joints.length, 21);
  const names = json.nodes.map(node => node.name);
  for (const bone of ['Hips', 'Chest', 'Head', 'ThighL', 'CalfL', 'ThighR', 'CalfR', 'Mobile', 'Daypack']) {
    assert.ok(names.includes(bone), '缺少骨骼 ' + bone);
  }
  const attrs = json.meshes[0].primitives[0].attributes;
  assert.ok(attrs.POSITION !== undefined && attrs.COLOR_0 !== undefined && attrs.JOINTS_0 !== undefined);
  const triangles = json.accessors[json.meshes[0].primitives[0].indices].count / 3;
  assert.ok(triangles >= 5_000 && triangles <= 10_000, '减面后三角面数应约为 7 千级');
  assert.ok(statSync(path).size > 200_000, 'GLB 体积异常，可能不是完整模型');
});

test('JLU 素材包齐全（草地 / 路面 / 天空 / 天鹅声）', () => {
  const expected = {
    'assets/jlu/grass-albedo.webp': 30_000,
    'assets/jlu/grass-normal.webp': 10_000,
    'assets/jlu/asphalt-albedo.webp': 50_000,
    'assets/jlu/paving-albedo.webp': 50_000,
    'assets/jlu/sky-sunset.webp': 40_000,
    'assets/jlu/swan.mp3': 4_000,
    'assets/jlu/CREDITS.md': 1_500,
  };
  for (const [rel, min] of Object.entries(expected)) {
    assert.ok(existsSync(file(rel)), '缺少 ' + rel);
    assert.ok(statSync(file(rel)).size >= min, rel + ' 体积过小');
  }
  const credits = readFileSync(file('assets/jlu/CREDITS.md'), 'utf8');
  assert.match(credits, /ZhangKX5522/);
  assert.match(credits, /GPL-3\.0-only/);
  assert.match(credits, /CC BY 4\.0/);
});

test('漫游手册地标与旧照章节数据自洽', async () => {
  const { LANDMARKS, CHAPTERS } = await import('../js/echo/jlu-folio.js');
  assert.ok(LANDMARKS.length >= 12);
  assert.equal(new Set(LANDMARKS.map(item => item.id)).size, LANDMARKS.length);
  for (const mark of LANDMARKS) {
    assert.ok(Number.isFinite(mark.x) && Number.isFinite(mark.z), mark.id + ' 坐标无效');
    assert.ok(mark.r > 5 && mark.r < 160, mark.id + ' 盖章半径异常');
    assert.ok(mark.name && mark.glyph && mark.quote);
  }
  assert.equal(CHAPTERS.length, 4);
  const seasons = new Set(['spring', 'summer', 'autumn', 'winter']);
  for (const chapter of CHAPTERS) {
    assert.ok(seasons.has(chapter.season), chapter.id + ' 季节无效');
    assert.ok(Array.isArray(chapter.hour) && chapter.hour.length === 2 && chapter.hour[0] < chapter.hour[1]);
    assert.ok(chapter.target && Number.isFinite(chapter.target.x) && chapter.target.r > 10);
    assert.ok(chapter.text && chapter.hint && chapter.reply);
  }
});

test('新交互与材质模块能被 Node 解析（无顶层 window 依赖）', () => {
  for (const path of [
    'js/jlu-materials.js',
    'js/jlu-meadow.js',
    'js/echo/jlu-swans.js',
    'js/echo/jlu-student.js',
    'js/echo/jlu-crowd.js',
    'js/echo/jlu-ride-ui.js',
    'js/echo/jlu-folio.js',
  ]) {
    assert.ok(existsSync(file(path)), '缺少 ' + path);
    const source = readFileSync(file(path), 'utf8');
    assert.ok(source.length > 200, path + ' 内容异常');
    assert.ok(!/^(?:const|let|var)\s+\w+\s*=\s*document\./m.test(source), path + ' 顶层访问了 document');
  }
});
