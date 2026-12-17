# 校园回声技术规范

## 运行结构

浏览器从 `/model-v2/` 获取游戏页面、ES 模块和 3D 资源。手机进入同一地址时自动打开 `landscape.html`，复用游戏入口并按手机方向调整画面，桌面直接显示。Three.js 负责渲染，Rapier 负责场景物理。浏览器通过同源 `/model-v2/echo-api/` 调用 Node.js 服务，其中 `/echo-api/live` 使用 WebSocket。生产由 nginx 提供静态文件和反代，本地由 `serve.mjs` 启动同一后端并提供静态文件。

## 目录和职责

| 路径 | 职责 |
| --- | --- |
| 根目录 HTML 与 `manifest.json` | 公开 URL 和 PWA 清单。`index.html` 是正常入口，`index-game.html` 是维护模式使用的备用直达入口，`map.html` 是加载失败时可用的平面图，`online.html` 承载在线入口，`404.html` 和 `privacy.html` 分别负责错误页与隐私说明 |
| `js/main.js`、`js/model.js`、`js/campusPhysics.js` | 页面主装配、分块加载和物理场景 |
| `js/echo/` | 玩法与界面。`game.js` 组装玩法，`interface.js` 搭建 HUD，`story*` 维护主线，`service-routes.mjs` 与 `shuttle-loop.mjs` 维护交通线路，`live.js`、`social.js` 和 `wxlogin.js` 管理在线交互 |
| `js/data/`、`js/echo/world.mjs`、`echo-server/world.mjs` | 场景数据与客户端、服务端各自的地点或时间定义。变更地点和坐标时核对静态数据、导航、任务与后端校验 |
| `css/`、`libs/` | 游戏样式和仓库内浏览器依赖。游戏组件样式主要位于 `css/echo.css` |
| `assets/`、`models/campus-blocks/` | 网页运行资源、砖红人行道 GLB 和四个地形分块。生效的模型清单由 `js/model.js` 指定 |
| `tools/` | 素材处理工具。可编辑 Blender 分块工程已存入网站源码的备份目录 |
| `echo-server/`、`state/` | 服务端源码与本地运行数据。`state/` 已由 Git 忽略 |
| `tests/`、`docs/`、`deploy/` | 自动化用例、项目文档、运维手册及配置示例 |

## 代码和数据约定

- 页面使用相对链接加载静态文件与同源接口，保留 `/model-v2/` 前缀、`?echo=1` 和 `?view=overview` 的入口语义。入口变更要对照备用游戏页、平面图回退以及 PWA 的 `start_url` 和 `scope`。
- 用 ES 模块衔接现有功能。游戏逻辑放在负责其生命周期的模块，DOM 渲染和输入留在游戏界面层，服务端负责校验、权限与持久化。复用现有函数和数据结构，在修改处沿用附近代码风格。
- 地图标识使用现有地点 ID。改动地图坐标时保留原有比例和方向，并同步核对导航网格、碰撞体、公交服务和任务触发点。一个 GLB 的更新应同时检查对应清单项的 `bytes` 和 `revision`。
- 读写浏览器存档时兼容已有键和字段，新增字段要给旧记录一个默认值。修改 API 或 WebSocket 消息时同步客户端消费者，先明确缺字段、连接中断和旧数据的处理方式。
- 用户输入在服务端校验。维持现有身份与内容权限，前端输入校验补充用户反馈。凭证由运行环境提供，截图和日志应省略会话、登录票据与用户内容。
- 新资源记录来源与适用许可。授权草甸资源随对应发布版本提供，仓库内使用基础植被。部署产物使用分块清单、允许发布的资源库和已确认的目标文件清单。

## 验收

现有套件覆盖校园历、档案结局、接驳服务和环境生物。接口和存储改动另跑隔离服务，HTML 和样式改动检查实际视口，模型和路线改动在场景中验证可走性。验收项以关联功能的实际入口和操作为准。具体流程见 [开发指南](development.md) 和 [部署与回滚](../deploy/README.md)。
