// 草坪面识别：CG / MG 两套复修模型只有通用材质名（CG · grass / MG · turf），
// 老模型靠 IS_LAWN 标记。这里固定两条：真正的草坪要认出来（否则草坪上不长 3D 草、看着没铺满），
// 硬地不能误判成草坪（否则路面长草）。纯函数，不依赖 three，可以直接测。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const { looksLawn } = await import('../js/lawn-surface.mjs');

test('通用材质名也要认出草坪（CG / MG 复修模型）', () => {
  assert.equal(looksLawn('第一操场__草坪深色', 'CG · grass'), true);
  assert.equal(looksLawn('情人坡__校园草地', 'MG · grass'), true);
  assert.equal(looksLawn('南门片区__草球场 1', 'CG · turf'), true);   // 「草球场」是草，名字里有球场也要认
  assert.equal(looksLawn('第一操场__球场绿色', 'CG · turf'), false);  // 刷了漆的球场地面不种草
  assert.equal(looksLawn('校园草地 · 剩余地表', 'CG · grass'), true);
});

test('中文语义材质名照旧认（老模型）', () => {
  assert.equal(looksLawn('图书馆__图书馆屋顶压缝', '全校草坪'), true);
  assert.equal(looksLawn('某块地', '湖畔连体草坡'), true);
  // 老模型里「湖心岛自然土岸」靠 IS_LAWN 标记走，不靠名字
  assert.equal(looksLawn('某块地', '湖心岛自然土岸'), false);
});

test('硬地不会被当成草坪（「绿地硬化路」「球场绿色」）', () => {
  assert.equal(looksLawn('QGIS 分区沥青 · 南门内侧绿地硬化路', 'CG · asphalt'), false);
  assert.equal(looksLawn('停车区10 · 南门西侧生态车位', 'CG · paving'), false);
  assert.equal(looksLawn('中央广场__铺装', 'CG · paving'), false);
});

test('立体植被不算地被', () => {
  assert.equal(looksLawn('library_square__夏季树冠 · hedge', 'CG · foliage'), false);
  assert.equal(looksLawn('library_square__竹叶墨绿', 'CG · foliage'), false);
  assert.equal(looksLawn('湿地__灌木丛', 'CG · grass'), false);
});

test('草地分层只看水平距离：源码里不能再出现 length(eye) 判远近', async () => {
  const source = readFileSync(new URL('../js/campus-grass.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /smoothstep\(\$\{FAR_DENSITY_START[^)]*length\(eye\)/,
    '稀疏化仍用三维距离：相机飞高会把整片草判成远景');
  assert.match(source, /smoothstep\(\$\{FAR_DENSITY_START\.toFixed\(1\)\}, \$\{FAR_DENSITY_END\.toFixed\(1\)\}, distanceToGrass\)/);
  // 俯视交接：必须有俯角判断，不能只按高度
  assert.match(source, /float overhead=smoothstep/);
  assert.match(source, /groundDetail=\(1\.-smoothstep\(6\./);
});
