import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fitPhotoSize, PHOTO_LONG_EDGE, PHOTO_SHORT_EDGE, PHOTO_MAX_BYTES,
} from '../js/echo/image-compress.js';

test('1080P 目标是长边 1920、短边 1080、100 KB', () => {
  assert.equal(PHOTO_LONG_EDGE, 1920);
  assert.equal(PHOTO_SHORT_EDGE, 1080);
  assert.equal(PHOTO_MAX_BYTES, 102400);
});

test('横图、竖图都压到 1080P 框内', () => {
  assert.deepEqual(fitPhotoSize(3840, 2160).width, 1920);
  assert.deepEqual(fitPhotoSize(3840, 2160).height, 1080);
  assert.equal(fitPhotoSize(2160, 3840).height, 1920);
  assert.equal(fitPhotoSize(2160, 3840).width, 1080);
  const ultrawide = fitPhotoSize(4000, 1000);
  assert.equal(ultrawide.width, 1920, '超宽图按长边收');
  assert.equal(ultrawide.height, 480);
});

test('方图按短边收到 1080，小图不放大', () => {
  const square = fitPhotoSize(2000, 2000);
  assert.equal(square.width, 1080);
  assert.equal(square.height, 1080);
  const small = fitPhotoSize(800, 600);
  assert.equal(small.width, 800);
  assert.equal(small.height, 600);
  assert.equal(small.scale, 1);
});

test('异常尺寸不会炸', () => {
  assert.deepEqual(fitPhotoSize(0, 0), { width: 1, height: 1, scale: 1 });
  assert.deepEqual(fitPhotoSize(undefined, 12), { width: 1, height: 1, scale: 1 });
});
