# 校园回声 · 河北工程大学

《校园回声》是基于河北工程大学校园模型的浏览器游戏。入口只有「进入游戏」和「只看地图」。电脑版采用第三人称游玩，可探索校园、修复广播、参加骑行和使用自由运镜。手机与平板进入地图，可看建筑信息及镜头预设。

## 本地启动

在这个目录运行 `node serve.mjs 8768`，打开 [本地校园回声](http://127.0.0.1:8768/)。
需要支持 `node:sqlite` 的 Node.js，已在 Node 24 验证。默认本地数据库为 `state/echo.sqlite`。可用 `ECHO_DB` 按环境指定数据文件。

- [电脑版游戏](http://127.0.0.1:8768/model-v2/?echo=1)
- [校园模型](http://127.0.0.1:8768/model-v2/?view=overview)
- [玩家操作和游戏时间](校园回声.md)

## 工程

- `js/echo/` 实现第三人称、自由运镜、人物、校园接驳、巡检车、任务、挑战与游戏界面。背景声和提示音由 Web Audio 生成。
- `js/campus-clock.mjs` 管理游戏日历、每日天气和夜骑演练。
- `echo-server/` 提供留言、寻宝、私密日记及 AI 接口。主线和骑行可以在关闭 AI 时完成。
- `assets/`、`models/campus-blocks/` 存放运行资源。`Blender分块工程/` 存放校园源模型，网页发布包可使用导出的 GLB 独立运行。

运行 `node --test tests/*.test.mjs` 检查主支线、旧存档、结局、骑行结算、跨日天气、演练隔离、接驳循环和服务点可达性。

## 发布

生产域名为 [twin.suyu.ink](https://twin.suyu.ink/)。发布 `index.html`、`privacy.html`、`404.html`、`css/`、`js/`、`libs/`、`assets/` 和 `models/` 到静态目录。清理旧静态资源时，仅清理站点应用目录中的已移除文件。现有 SQLite 数据和 `ECHO_DB` 位于单独的数据目录。

后端部署包需使用相同版本的 `echo-server/world.mjs`。部署后分别验证电脑版开场、手机浏览、`/model-v2/echo-api/health` 和 `/model-v2/js/campus-clock.mjs` 的 JavaScript MIME。nginx 参考配置位于 `deploy/nginx-twin.conf`。
