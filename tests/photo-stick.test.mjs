import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = join(import.meta.dirname, '..');
const css = readFileSync(join(root, 'css/echo.css'), 'utf8');
const ui = readFileSync(join(root, 'js/echo/interface.js'), 'utf8');
const camera = readFileSync(join(root, 'js/echo/free-camera.js'), 'utf8');

// 取景框的网格是用 <i> 画的，摇杆的旋钮也是 <i>。
// `.echo-phone-view i` 会给旋钮加上 position:absolute;inset:0（外加满屏遮罩），
// 旋钮就被钉在圆心左上角：看着像「摇杆没居中」，推起来方向和手感全错。
test('取景框网格只作用于自己的 <i>，不能扫到摇杆旋钮', () => {
  assert.match(css, /\.echo-phone-view > i \{/, '网格改成子选择器了？旋钮会被一起绝对定位');
  assert.doesNotMatch(css, /^\.echo-phone-view i \{/m, '又写出了会命中摇杆旋钮的 `.echo-phone-view i`');
  const stickKnob = css.slice(css.indexOf('.touch-campus .echo-photo-stick i {'));
  assert.match(stickKnob, /position: static/, '旋钮必须显式回到静态定位（格子里居中）');
});

test('摇杆旋钮的位移带着圆盘半径，松手回中', () => {
  assert.match(camera, /const radius=Math\.max\(28,rect\.width\*\.34\)/, '半径口径变了，旋钮会跑出圆盘');
  assert.match(camera, /knob\.style\.transform=`translate\(\$\{walk\.touchAxes\.r\*radius\}px,\$\{-walk\.touchAxes\.f\*radius\}px\)`/,
    '移动摇杆的旋钮没有跟着轴向走');
  assert.match(camera, /walk\.touchAxes\.f=walk\.touchAxes\.r=0; knob\.style\.transform='';/, '松手后没有回中');
});

// 竖屏/横屏是同一颗切换键：两颗按钮在窄屏右边栏里会被压成「一个高亮一个像禁用」。
test('横竖屏只有一颗切换键', () => {
  assert.match(ui, /data-phone="format"/, '切换键没了');
  assert.doesNotMatch(ui, /data-phone="portrait"/, '竖屏还是一颗独立按钮');
  assert.doesNotMatch(ui, /data-phone="landscape"/, '横屏还是一颗独立按钮');
  assert.match(camera, /function toggleFormat\(\)/, '没有切换函数');
  assert.match(camera, /phone\.dataset\.format==='portrait'\?'landscape':'portrait'/, '切换方向不对');
});

// 故事卡片：照片永远填满画框（cover），比例夹在 0.72~1.9，超出的裁掉而不是留白。
test('故事照片铺满画框，比例被夹住', () => {
  const figure = css.slice(css.indexOf('.story-figure {'), css.indexOf('.story-figure--only'));
  assert.match(figure, /object-fit: cover/, '故事照片没有铺满，会留白边');
  assert.doesNotMatch(css.slice(css.indexOf('.story-figure--only'), css.indexOf('.story-title')), /object-fit: contain/,
    '纯照片故事还在用 contain（会留两条空白）');
  assert.match(css, /--story-photo-ratio/, '画框比例变量没了');
  const points = readFileSync(join(root, 'js/echo/story-points.js'), 'utf8');
  assert.match(points, /Math\.max\(\.72, Math\.min\(1\.9, ratio\)\)/, '照片比例没有夹在 0.72~1.9');
});
