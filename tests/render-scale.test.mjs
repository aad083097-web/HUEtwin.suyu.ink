import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewportScale, drawScaleFor, drawMegapixels, DESKTOP_RATIO_CAP } from '../js/render-scale.mjs';

const px = (scale, w, h) => Math.round(scale * w) * Math.round(scale * h) / 1e6;

test('桌面高画质按内部 1080p 预算出图，不再随屏幕 dpr 膨胀', () => {
  const common = { mobile: false, level: 2, targetShortSide: 1080, forceShortSide: true };
  const retina = drawScaleFor({ ...common, shortSide: 900, dpr: 2 });      // 1440×900@2x
  const fourK = drawScaleFor({ ...common, shortSide: 2160, dpr: 1 });     // 3840×2160
  const fiveK = drawScaleFor({ ...common, shortSide: 1440, dpr: 2 });     // 2560×1440@2x
  const small = drawScaleFor({ ...common, shortSide: 800, dpr: 2 });      // 1280×800@2x

  assert.equal(retina, 1.2);
  assert.equal(fourK, 0.5);
  assert.equal(fiveK, 0.75);
  assert.equal(small, DESKTOP_RATIO_CAP);
  // 无论屏幕多大，内部都在 1.6~2.2MP 这一档，不会出现 4K 屏 8MP 那种情况
  for (const [scale, w, h] of [[retina, 1440, 900], [fourK, 3840, 2160], [fiveK, 2560, 1440], [small, 1280, 800]]) {
    const mp = px(scale, w, h);
    assert.ok(mp > 1.3 && mp < 2.3, `内部像素 ${mp.toFixed(2)}MP 超出预算`);
  }
});

test('桌面永远不超过设备像素比，不做无意义超采样', () => {
  for (const dpr of [1, 1.25, 1.5, 2, 3]) {
    for (const shortSide of [600, 800, 900, 1080, 1440, 2160]) {
      const scale = drawScaleFor({ shortSide, dpr, mobile: false, level: 2, targetShortSide: 1080, forceShortSide: true });
      assert.ok(scale <= dpr + 1e-9, `dpr=${dpr} short=${shortSide} → ${scale}`);
      assert.ok(scale <= DESKTOP_RATIO_CAP + 1e-9, `dpr=${dpr} short=${shortSide} → ${scale}`);
    }
  }
});

test('流畅/均衡按 480p / 720p 短边目标', () => {
  const at = target => drawScaleFor({ shortSide: 900, dpr: 2, mobile: false, level: 0, targetShortSide: target, forceShortSide: true });
  assert.equal(at(480), 0.534);    // 1440×900 → 769×480
  assert.equal(at(720), 0.8);      // → 1152×720
});

test('手机高画质顶到原生（长边 1440 封顶），其余按短边目标', () => {
  const high = drawScaleFor({ shortSide: 430, dpr: 3, mobile: true, level: 2, targetShortSide: 1080, forceShortSide: false });
  assert.ok(Math.abs(high - 3) < 1e-9, `手机高画质应顶到 dpr=3，实际 ${high}`);
  const balanced = drawScaleFor({ shortSide: 430, dpr: 3, mobile: true, level: 0, targetShortSide: 720, forceShortSide: true });
  assert.ok(Math.abs(balanced - 720 / 430) < 1e-3);
});

test('自适应分辨率是最后的乘数，下限 0.65 时仍是清晰可读的画面', () => {
  const full = drawScaleFor({ shortSide: 900, dpr: 2, mobile: false, level: 2, targetShortSide: 1080, forceShortSide: true, resolution: 1 });
  const low = drawScaleFor({ shortSide: 900, dpr: 2, mobile: false, level: 2, targetShortSide: 1080, forceShortSide: true, resolution: .65 });
  assert.ok(Math.abs(low / full - .65) < 1e-9);
  // 1440×900 窗口在 0.65 时是 0.79MP，仍然高于 720p 的一半
  assert.equal(drawMegapixels(low, 1440, 900), 0.79);
});

test('可见窗口短边 × 像素比与档位取小，横竖屏一致，超宽屏不限长边', () => {
  for (const [w,h,dpr,expected] of [
    [1307,1361,1.6,[480,720,1080,1440]],
    [393,852,3,[480,720,1080,1179]],
    [393,852,2,[480,720,786,786]],
    [396,412,1,[396,396,396,396]],
    [3840,1080,1,[480,720,1080,1080]],
    [3840,1600,1,[480,720,1080,1440]],
  ]) for (const [x,y] of [[w,h],[h,w]]) {
    assert.deepEqual([480,720,1080,1440].map(t=>Math.floor(Math.min(x,y)*viewportScale(x,y,dpr,t))),expected);
  }
  assert.equal(viewportScale(6000,1600,2,1440,4096),4096/6000);
});
