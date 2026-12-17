// 「哪块几何能切出去」这条判断，直接决定人会不会走形 —— 值得单独钉住。
import test from 'node:test';
import assert from 'node:assert/strict';
import { isStreamableBuilding, softenRatio } from '../js/campus-stream-split.mjs';

test('楼体、幕墙、玻璃、屋顶、立面构件：可以切', () => {
  for (const name of [
    '社区 · 铝合金线脚', '会议服务中心__暖白铝板与线脚', '教学楼__白色屋盖',
    '社区宿舍 · 深灰铝合金百叶', 'c1_A · 补齐窗间百叶片', '第二社区 A 栋 · 实拍式窗台与百叶',
    '综合服务中心（行政楼）__幕墙玻璃', '教学楼 · 外墙石材',
  ]) {
    assert.equal(isStreamableBuilding(name, [], 50_000), true, `${name} 应该能切`);
  }
});

test('地面、道路、栈道、桥、台阶、水面、草坪：一律不切', () => {
  for (const name of [
    '01_library | 图书馆', '体育中心__体育中心白色屋盖', 'wetland_boardwalk__湿地栈道深红褐木', 'QGIS 道路 · 水泥', '第一操场__草坪深色',
    '道路改版 · 黄色圆角人行道', '图书馆南广场 · 铺装', 'west_lotus_footbridge__湖岸石材',
    '第一操场__第一操场蓝色跑道', 'QGIS 水面 · 精工湖', '体育中心__体育中心看台灰色通道',
    '精工湖北岸 · 知心亭连续缓坡', '图书馆 · 台阶',
  ]) {
    assert.equal(isStreamableBuilding(name, [], 50_000), false, `${name} 不能切`);
  }
});

test('太小的图元不切：切出去反而多一次请求', () => {
  assert.equal(isStreamableBuilding('院楼 · 遮阳格栅', [], 200), false);
  assert.equal(isStreamableBuilding('院楼 · 遮阳格栅', [], 800), true);
});

test('名字没语义时退回看材质：铺装 / 草地的材质不切', () => {
  assert.equal(isStreamableBuilding('未知网格', ['CG · paving'], 50_000), false);
  assert.equal(isStreamableBuilding('未知网格', ['航拍表面 · grass'], 50_000), false);
  assert.equal(isStreamableBuilding('未知网格', ['CG · wall'], 50_000), true);
});

test('主包里能降精度的只有成片地形，踩的地方一点不动', () => {
  assert.equal(softenRatio('精工湖北岸 · 知心亭连续缓坡', [], 200_000), 1);
  assert.equal(softenRatio('某块地', ['航拍表面 · grass'], 90_000), 1);
  for (const name of ['湿地栈道 · 贴地接路与跨水桩', 'west_lotus_footbridge__湖岸石材', '图书馆 · 台阶', 'QGIS 水面 · 精工湖']) {
    assert.equal(softenRatio(name, [], 50_000), 1, `${name} 不能简化`);
  }
  assert.equal(softenRatio('远景地形', ['CG · grass'], 90_000), .45);
  // 小件简化省不了字节，还容易缺胳膊少腿
  assert.equal(softenRatio('某块草地', [], 500), 1);
});
