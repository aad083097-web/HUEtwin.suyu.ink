from pathlib import Path
def change(file,*pairs):
 p=Path(file);s=p.read_text()
 for a,b in pairs:
  assert a in s,(file,a)
  s=s.replace(a,b,1)
 p.write_text(s)
change('js/main.js',
('season.label, weather.label,','season.label, morningFog||weather.values.denseFog>.35 ? "雾" : weather.label,'),
('now-lastMotion>=450','now-lastMotion>=1200'),
("idle&&performanceSettings.mode!=='low'","idle&&!touchMode&&performanceSettings.mode!=='low'"),
("const label = performanceSettings.mode === 'auto' ? `画质 ${name}（自动）` : `画质 ${name}`;","const label = name;"),
("`\${drawnFps} FPS`","`帧率 \${drawnFps}`") if False else ('`\${drawnFps} FPS`'.replace('\\',''),'`帧率 \${drawnFps}`'.replace('\\','')))
change('js/echo/interface.js',('      <div class="echo-performance"','    </nav>`}\n      <div class="echo-performance"'),('    </nav>`}\n    <button type="button" class="echo-icon-button"','    <button type="button" class="echo-icon-button"'),('<span id="echo-fps" title="静止时按需绘制">— FPS</span>','<span id="echo-fps" title="静止时按需绘制">帧率 —</span>'),
('aria-label="游戏菜单" hidden>','aria-label="游戏菜单" hidden>\n          <button type="button" id="echo-menu-login" data-tab="login">微信登录</button>'))
change('js/echo/game.js',
("import { ensureProfile, saveProfile }","import { ensureProfile, saveProfile }"),
('  async function authorizePublicEntry({automatic=false}={}) {','  async function loginAccount() {'),
('    if(!automatic) audio.unlock();','    audio.unlock();'),
("return await auth.ensure({online:true,autoWechat:!automatic})&&await adoptAccount(auth.getUser());","return await auth.ensure({panel:'mine',resumePublic:isPublicWorld()})&&await adoptAccount(auth.getUser());"),
('beforeOnline:async()=>await authorizePublicEntry()&&await preparePublicEntry(),','beforeOnline:()=>!progress.offline&&preparePublicEntry(),'),
("      let joined=false;\n      if(initialWorld==='public') {\n        try {\n          if((!loginEntry||auth.isLogged())&&await authorizePublicEntry({automatic:true})) {\n            live.connect();\n            joined=true;\n          }\n        } catch(error) {reportError(error);}\n        if(!joined) say('未进入公共世界 · 你可以先在个人世界游玩，或从地图旁重试登录。');\n      }\n      if(!joined&&!auth.getUser()) {\n        await ensureProfile({onSave:profile=>{actors.setAppearance(profile.model);live.setProfile(profile);}});\n      }","      if(initialWorld==='public') live.connect();"),
('    progress,wallet,isPublicWorld,','    progress,wallet,isPublicWorld,loginAccount,'),
('  const openMenuItem=id=>{','''  const menuLogin=byId('echo-menu-login');
  menuLogin.hidden=Boolean(auth.getUser())||progress.offline;
  const openMenuItem=id=>{
    if(id==='login') {
      closeMenu();
      void loginAccount().then(()=>{menuLogin.hidden=Boolean(auth.getUser());menus.open('mine');}).catch(reportError);
      return;
    }'''))
change('js/echo/menus.js',
("else await auth.ensure({panel:'mine',resumePublic:game.isPublicWorld()});","else await game.loginAccount();"),
("const quality=el('select');","const quality=el('select');\n    quality.setAttribute('aria-label','画质');"),
("    session.append(fields);","    session.append(fields);\n    if(!auth.getUser()&&!game.progress.offline) session.append(button('绑定微信',async()=>{dialog.close();await game.loginAccount();pauseMenu();}));"),
("const CODEX_TABS=[['places','校园'],['animals','生灵'],['volume','副本'],['titles','称号'],['challenges','挑战']];","const CODEX_TABS=[['places','六处地标'],['fish','钓鱼']];"),
("  function fishDex() {\n    const p=show('鱼类图鉴','fish-dex');","  function fishDex() {codexPage('fish');}\n  function renderFishDex(p) {"),
("    if(next) codexTab=next;","    if(next) codexTab=next==='fish'?'fish':'places';"),
("    const stats=game.codex.stats();\n    const p=show('校园图鉴','codex');","    const p=show('校园图鉴','codex');\n    codexTabs(p);\n    if(codexTab==='fish') renderFishDex(p);\n    else codexPlaces(p,data);\n  }\n\n  function oldCodexPage(p,data) {\n    const stats=game.codex.stats();"),
("    for(const place of game.atlasPlaces) {\n      const key=place.landmark?'地标':place.category||'其他建筑';","    for(const place of game.atlasPlaces.filter(place=>place.landmark)) {\n      const key='地标';"))
p=Path('js/echo/menus.js');s=p.read_text();a=s.index('  function oldCodexPage(');b=s.index('  function codexPlaces(',a);p.write_text(s[:a]+s[b:])
p=Path('css/echo.css');s=p.read_text();a=s.index('.echo-performance {');b=s.index('\n}',a)+2;s=s[:a]+'''.echo-performance {
  position:fixed;right:calc(env(safe-area-inset-right) + 8px);bottom:calc(env(safe-area-inset-bottom) + 4px);
  z-index:4;display:flex;gap:8px;pointer-events:none;color:#fff;font-size:.66rem;
  font-variant-numeric:tabular-nums;text-shadow:0 1px 3px #182633;
}'''+s[b:];p.write_text(s)
change('echo-server/live.mjs',("  if (!user && process.env.LIVE_REQUIRE_LOGIN === '1') {","  if (!user && process.env.LIVE_REQUIRE_LOGIN === 'strict') {"))
import re
for file in ['index.html','index-game.html']:
 p=Path(file);p.write_text(re.sub(r'(main.js|echo.css)\?v=[\w-]+',r'\1?v=20261206-guest-settings',p.read_text()))
