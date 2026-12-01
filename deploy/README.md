# 校园回声 4.0 发布

## 预发布

1. 在解压的应用目录运行 `node --test tests/*.test.mjs`。
2. 使用暂存数据运行 `ECHO_DB=/path/to/staging/echo.sqlite node serve.mjs 8768`。
3. 验证电脑版开场能进入南门并通过 F 与老周交谈。检查 M、J、P、V、静音、读档、雨夜演练结束和午夜换日。完成一次接驳上车和到站下车，并做一次工坊交接。
4. 用手机竖屏打开开场与 `?echo=1`，确认两处都能提示横屏，旋转后分别进入开场与游戏。检查摇杆、拖动视角、点按对话、骑行、地图和拍照，再验证旋回竖屏后能暂停并恢复。
5. 确认 `/model-v2/js/campus-clock.mjs` 返回 JavaScript MIME，`/model-v2/echo-api/health` 返回 `ok: true`。

## 发布

将 `index.html`、`404.html`、`privacy.html`、`js/`、`css/`、`libs/`、`assets/` 和 `models/` 同版本放进站点的 `model-v2/`。部署后端时，`world.mjs` 与 `echo-server.mjs` 放在同一目录。服务和 SQLite 继续使用已配置的生产路径和环境变量。

`nginx-twin.conf` 是反代和缓存参考片段。检查 `.mjs` 类型、站点根目录的跳转和现有 `/model-v2/echo-api/` 反代，再使用 `nginx -t` 验证配置。站点根目录下的 `robots.txt`、`sitemap.xml` 可以继续使用现有版本。

## 回退

恢复上一版静态文件及与其对应的后端文件。保留数据库目录和生产环境变量。新日历使用独立的浏览器存储键，故事和骑行继续使用既有存档键。
