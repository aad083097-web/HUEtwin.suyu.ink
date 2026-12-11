# 部署与回滚

## 发布前确认

1. 在本地主线检查待发布的提交和文件清单。对照线上同一文件的哈希，记录线上独有的差异和依赖文件。
2. 检查当前环境对应的 nginx 站点和 `model-v2` 软链，用 `readlink -f` 解析实际生效的发布目录。后端以 `campus-echo.service` 的 `WorkingDirectory` 和 `ExecStart` 为准，可用 `systemctl show -p WorkingDirectory -p ExecStart campus-echo` 查看。
3. 运行自动测试和本次涉及的浏览器检查。服务验证使用隔离的 `ECHO_DB` 与 `LIVE_STORE`。检查实际发布文件列表，指定可回退版本和备份位置。

## 静态文件

生产通过 nginx 从 release 目录提供 `/model-v2/` 下的页面和资源。补丁发布按文件清单备份并传输，同步后对照本地和线上 SHA-256。完整版本可以在新目录中组装并验收，通过软链切换上线。生产专属资源和未随 Git 提供的美术素材要纳入版本验收。

可发布的运行文件包括根目录的公开 HTML、PWA 清单和 `assets/`、`css/`、`js/`、`libs/`、`models/` 下的相应发布文件。入口与相关静态依赖按同一版本发布。部署时只拷发布文件，保持 `state/`、`echo-server/`、`docs/`、`tools/` 和 Blender 源工程在 web root 之外。

**模型目录只发布压缩文件**：`models/campus-blocks/` 上传 `.glb.gz`、Draco 压缩的 `building-*.bin`，以及确实没有 gzip 版本的 `turf-*.glb`；清单里 `model.file` 指向的裸 `.glb` 只是本地构建产物，**不要上传**（前端在 `DecompressionStream` 可用时走 `.glb.gzip`，裸文件仅作老浏览器回退，线上不留）。同理，历史版本的 `campus-*.glb`、`campus-*.glb.gz`、多余的 `building-*.bin` 一律不进 release。当前三套模型（original / cg / mg）都按建筑区块拆过，`models/campus-blocks/` 应有：3 个 `campus-*.glb.gz`（主包）+ 3 份 `manifest-campus-stream-*.json` + 77 个 `building-*.bin`（三套区块，部分同名共用，实际约 72 个文件），外加 `map.html` 用的 `campus-270296ab4652af4b.glb`（它没有 gz）与 `manifest-f07a2286…-brick-sidewalks.json`，合计约 **58MB**。裸 `.glb` 上传后要删掉，历史 `building-*.bin` 也要删。同步后用清单白名单核对一遍（`model.file` 的兄弟 gz、每份清单的 `buildingZones[].file`），再切软链。

入口发布单独确认首页和维护行为。维护提示页属于界面行为，直接进入 `index-game.html` 仍能加载游戏。若需要访问限制，需落实到服务器路由或访问策略。

## 后端

1. 对照当前服务目录备份将要更换的模块。按照 import 依赖核对 `echo-server.mjs`、`world.mjs`、`live.mjs`、`live-store.mjs` 和 `wx-login.mjs`。
2. 定点同步变更文件，保持生产已有环境配置。当前有两类持久数据，分别由 `ECHO_DB` 和 `LIVE_STORE` 指定。如果改数据格式，先分别建立可恢复备份。运行中的 WAL 模式 SQLite 使用 SQLite 备份机制，例如 `sqlite3 "$db_path" ".backup '$backup_path'"`，在线 JSON 使用明确记录的原文件备份或存储快照。
3. 按服务现有启动方式重启后端。若环境使用一次性 AI provider 配置，先确认服务的启动流程会重新生成它。
4. 用 `systemctl is-active campus-echo` 和 `journalctl -u campus-echo -n 50` 检查运行状态，再通过公网域名复验接口。

[nginx 参考片段](nginx-twin.conf)包含入口跳转、MIME、普通 HTTP 反代和在线 WebSocket 升级。生产需核对 WebSocket 的实际转发目标及 HTTPS 配置。生产由面板版 nginx 提供服务。合并后用 `/www/server/nginx/sbin/nginx -c /www/server/nginx/conf/nginx.conf -t` 校验，再用 `systemctl reload nginx` 重载。

## 线上验收

| 层 | 核对项 |
| --- | --- |
| 静态 | 首页跳转、游戏入口、平面图、模型清单、实际变更文件哈希。浏览器确认 `.mjs` 可作为 JavaScript 加载 |
| HTTP | `/model-v2/echo-api/health` 返回 `ok: true`。按变更范围检查微信状态、访客数据、业务接口和错误分支 |
| WebSocket | 在线连接收到欢迎消息。两独立会话复验在线状态、重连或受影响的社交操作 |
| 游戏 | 桌面与手机横屏确认进入游戏、角色控制和涉及的界面。上线改了模型或路线时检查对应地点的通行与交互 |

## 回滚

- 静态发布切回前一个经过验收的 release，或恢复本轮备份的对应文件，然后复查入口和资源。
- 后端恢复本轮备份的模块并重启，复验健康和受影响接口。
- 应用回滚时保留当前持久数据。只有需要恢复数据时，才根据独立的数据恢复计划处理 SQLite、在线 JSON 及回滚期间的新写入。
