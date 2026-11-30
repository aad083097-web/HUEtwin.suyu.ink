# 校园回声 · 河北工程大学

生产入口为 [twin.suyu.ink](https://twin.suyu.ink/)，默认进入图书馆飞行预览。常用链接为 [校园回声](https://twin.suyu.ink/model-v2/?echo=1&view=library-preview)。

## 本地运行

在这个目录运行 `node serve.mjs`，然后打开 [本地校园回声](http://127.0.0.1:8765/)。
可以用 `node serve.mjs 8795` 指定端口。需要支持 `node:sqlite` 的 Node.js（当前使用 22）。本地游戏数据保存在 `state/echo.sqlite`。

## 开发目录

- `js/` 包含 Three.js 场景、Rapier WebAssembly 角色碰撞和校园回声玩法。
- `echo-server/` 提供存档、路线、留言及搭档 API，路径为 `/model-v2/echo-api/`。
- `assets/` 和 `models/campus-blocks/` 存放运行资源。
- `Blender分块工程/` 存放地图源文件。修改后运行里面的 `导出单块.command`，网页 GLB 和清单会更新到本项目。

静态发布资源为 `index.html`、`css/`、`js/`、`libs/`、`assets/` 和 `models/campus-blocks/`。生产 API 使用现有服务和数据库。
