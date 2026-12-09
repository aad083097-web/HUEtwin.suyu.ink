import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';

const three = new URL('../libs/three/build/three.module.js', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === 'three' ? three : specifier, context);
  },
});

const { CAMPUS_TOUR_SHOTS } = await import('../js/echo/cinematic-tour.js');
const root = join(import.meta.dirname, '..');

test('电影巡游分镜覆盖全部指定校园地标且参数合法', () => {
  const names = CAMPUS_TOUR_SHOTS.map(s => s.cn);
  for (const required of ['图书馆', '行政楼', '第一社区', '第二社区', '第三社区', '第四社区', '精工湖', '有琴亭', '情人坡']) {
    assert.ok(names.includes(required), `缺少必选地标机位：${required}`);
  }
  for (const shot of CAMPUS_TOUR_SHOTS) {
    assert.ok(shot.dur >= 4 && shot.dur <= 15, `${shot.id} 时长异常`);
    assert.ok(shot.pos.length >= 2 && shot.tgt.length >= 2, `${shot.id} 轨迹控制点不足`);
    assert.equal(shot.fov.length, 2, `${shot.id} 焦段区间应为起止二元组`);
    assert.ok(shot.fov[0] >= 24 && shot.fov[1] <= 60, `${shot.id} FOV 超出电影焦段范围`);
  }
});

test('自由运镜面板接入电影巡游与短片录制入口', () => {
  const ui = readFileSync(join(root, 'js/echo/interface.js'), 'utf8');
  const cam = readFileSync(join(root, 'js/echo/free-camera.js'), 'utf8');
  assert.match(ui, /data-film="tour"/, '缺少电影巡游按钮');
  assert.match(ui, /data-film="record"/, '缺少录制短片按钮');
  assert.match(cam, /createCinematicTour/, 'free-camera 未接入电影巡游模块');
  assert.match(cam, /KeyM:'tour'/, '缺少 M 键巡游快捷键');
  assert.match(cam, /KeyR:'record'/, '缺少 R 键录制快捷键');
});
