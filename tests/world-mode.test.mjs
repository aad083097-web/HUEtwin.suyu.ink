import assert from 'node:assert/strict';
import test from 'node:test';
import { entryWorldMode, worldSwitchCopy } from '../js/echo/world-mode.mjs';

test('normal game entry targets public world; explicit personal entry remains possible', () => {
  for (const query of ['echo=1','echo=1&online=1','echo=1&resume-public=1','echo=1&world=public']) {
    assert.equal(entryWorldMode(new URLSearchParams(query)),'public',query);
  }
  assert.equal(entryWorldMode(new URLSearchParams('echo=1&world=personal')),'personal');
});

test('each switch explains multiplayer visibility and the actual save account', () => {
  const open = worldSwitchCopy('public',{signedIn:true,firstPublic:true});
  assert.match(open.online,/联机开启.*昵称.*位置/);
  assert.match(open.progress,/当前微信账号.*不会公开/);
  assert.match(open.next,/图书馆广场/);
  const offline = worldSwitchCopy('personal',{signedIn:true});
  assert.match(offline.online,/联机关闭.*看不到你/);
  assert.equal(offline.progress,open.progress);
  const guest = worldSwitchCopy('public');
  assert.match(guest.progress,/首次登录.*已有.*云存档/);
  assert.match(guest.next,/游客也可以进入.*以云端为准/);
  assert.match(worldSwitchCopy('personal').progress,/浏览器的游客存档/);
  assert.match(worldSwitchCopy('personal',{signingOut:true}).progress,/游客存档.*下次登录/);
});
