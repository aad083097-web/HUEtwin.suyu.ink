import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const audio = readFileSync(join(import.meta.dirname, '..', 'js/echo/audio.js'), 'utf8');

// 别人的脚步 / 车链 / 水声是「一次性触发」，每次触发时已经按距离算过音量，
// 它们会连到这条总线（voice.gain）上。总线要是被写成 .0001，等于把别人全静音。
// 只有发动机是持续振荡器，才需要靠总线电平控制远近。
test('附近玩家的脚步/车链/水声总线必须是开着的（只有发动机走 .0001 渐入）', () => {
  assert.match(audio, /gain\.gain\.value = kind === 'car' \? \.0001 : 1;/,
    '远程音效总线被写死成静音了');
  const bus = audio.slice(audio.indexOf('function remoteVoice('), audio.indexOf('function dropVoice('));
  assert.match(bus, /kind === 'car'/, '只有 car 分支可以给总线 .0001');
  assert.doesNotMatch(bus, /^\s*gain\.gain\.value = \.0001;$/m, '不能再无条件把总线压到 .0001');
});

test('一次性音效确实连到远程总线，而不是全局混音（否则不会按方位/距离衰减）', () => {
  const moves = audio.slice(audio.indexOf('function remoteMoves('));
  assert.match(moves, /kind === 'foot'|else \{\n\s*\/\/ 脚步/, '脚步分支丢了');
  assert.match(moves, /voice\.gain\)/, '一次性音效没有连到 voice.gain');
  assert.match(moves, /near \* near/, '距离衰减公式不在');
});
