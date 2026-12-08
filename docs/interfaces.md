# 接口与数据

## HTTP

接口前缀为 `/model-v2/echo-api/`。健康和时钟接口可直接读取。主 API 的访客身份由 `echo_session` Cookie 提供，首次调用访客接口时按需创建。生产部署应通过 HTTPS，并由代理传递原始协议。主 API 的写入请求以 JSON 发送，后端校验来源、请求大小和字段。

| 方法与相对路径 | 用途 |
| --- | --- |
| `GET health`、`GET clock` | 服务状态和服务端时间 |
| `GET bootstrap` | 访客、公开留言板、公开路线和当前访客的手记。`since` 传毫秒时间戳时，按增量结果合并 |
| `POST profile`、`POST transfer` | 更新昵称，创建或领取换设备存档码 |
| `POST boards`、`POST routes`、`POST journal` | 创建公开留言板、公开路线或个人手记 |
| `GET item/:id`、`PATCH item/:id`、`DELETE item/:id` | 读取条目，作者编辑留言板或撤回自己的条目。撤回请求同样发送 JSON |
| `POST item/:id/replies` | 回复公开条目 |
| `POST ai`、`POST event` | AI 对话和游戏事件上报 |
| `GET wx/status`、`GET wx/start`、`GET wx/poll` | 登录配置状态、发起扫码、查询票据状态 |
| `GET/POST wx/callback`、`GET wx/oauth` | 微信回调与授权 |
| `GET wx/me`、`POST wx/profile` | 读取微信身份与更新在线资料 |

主 API 成功响应的结构随路由定义，错误一般返回 `{"error":"…"}`。微信路由有独立处理逻辑，也可能返回回调或授权所需的 HTML。修改响应字段时同步检查调用方和接口出错时的页面状态。测试微信登录使用实际测试配置，`wx/status` 可用只代表路由正常。

## WebSocket

浏览器侧由 `js/echo/live.js` 建立 `/model-v2/echo-api/live` 连接。`echo-server/live.mjs` 处理 Upgrade，发送 `t: "w"` 欢迎消息，并通过 JSON 的 `t` 字段区分状态、动作、聊天、好友、公告等消息。可用 `ping` 和 `pong` 检查消息往返。当前微信会话或本机在线令牌会参与连接，线上代理应保留 Upgrade 请求且避免记录带令牌的查询串。

## 状态归属

| 数据 | 所在位置 |
| --- | --- |
| 任务、骑行、设置和触屏偏好 | 浏览器本地存储 |
| 访客、公开条目、个人手记、回复和存档码 | SQLite，路径由 `ECHO_DB` 指定 |
| 在线用户资料、好友、聊天和公告 | JSON，路径由 `LIVE_STORE` 指定 |
| 在线连接与位置快照 | 服务进程内存，断线后由客户端重新连接 |
| 微信与 AI 配置 | 服务环境及发放配置，发布时沿用目标环境的配置 |

SQLite 访客与在线账号是两套身份。微信会话用于在线功能，访客条目依赖 HTTP Cookie 及访客存档码。修改登录或存档时，分别验证浏览器本地进度、访客内容和在线资料。

## 微信账号云存档

微信身份通过 Bearer 会话访问 `GET/PUT wx/progress`。写入附上最近读取的版本号。服务器在 SQLite 中按账号保存剧情、成就、资源和最近安全落点。并发写入收到 `409` 后恢复服务器版本。首次登录时，仅在账号还没有云档且游客存档可以归属于该账号的情况下迁入游客进度。照片文件和音效偏好仍在设备上。

`GET wx/home` 使用本机微信登录 Cookie 展示个人中心。浏览器继续链接有效期为五分钟，凭证位于 URL 片段中，仅可兑换一次。宿舍用于本账号的游戏地点偏好，不进入公开玩家资料。
