# 开发指南

## 本地运行

使用 Node.js 24，浏览器运行依赖已随仓库提供。从仓库根目录执行：

```sh
node serve.mjs 8765
```

- [游戏入口](http://127.0.0.1:8765/model-v2/?echo=1)
- [校园地图](http://127.0.0.1:8765/model-v2/?view=overview)
- [服务状态](http://127.0.0.1:8765/model-v2/echo-api/health)

`serve.mjs` 读取可选端口参数。日常验证可用 `?echo=1&debug=1` 在浏览器控制台访问 `window.twin`。关闭测试实例时在启动它的终端按 Ctrl+C。若端口被占用，选择另一个空闲端口。

测试留言、账号或存档时，从仓库根目录用隔离目录启动：

```sh
test_state="$(mktemp -d)"
ECHO_DB="$test_state/echo.sqlite" LIVE_STORE="$test_state/live.json" node serve.mjs 8765
```

应用可在没有 AI 和微信配置时启动。健康检查应返回 `ok: true`，微信状态页会报告登录是否已配置。默认 SQLite 在 `state/echo.sqlite`，默认在线存储在运行目录下的 `state/live.json`。

## 开发与验证

1. 用 `git status -sb` 检查当前分支和本地改动。如果改到线上独有的功能，先比对线上文件和本地代码，再确定需要回收的差异。
2. 跨模块功能先写清用户操作、页面状态、数据归属和验收示例，把改动集中到同一主题。涉及多个提交时分开提交可独立回退的改动。
3. 运行 `node --test tests/*.test.mjs`。可用 `node --check 路径` 对修改过的服务模块做语法检查。
4. 界面变更用桌面 1440×850 和触屏横屏 880×400 检查开场、起名、HUD 和底栏。涉及横竖屏切换时加测竖屏提示、旋转恢复和真实触屏。
5. 服务改动检查对应 HTTP 路由、错误提示和一次重连。在线功能用两个独立会话，确认在线状态、消息交互与重入。需要实测微信时使用获授权的测试环境和账号。
6. 模型改动预览整块与相邻接缝，确认加载、通行、导航和碰撞。资源更新说明应列出 GLB、模型清单及本轮实际变更的贴图。

## 素材工具

| 工具 | 输入和输出 |
| --- | --- |
| `Blender分块工程/导出单块.command` | 旧地图的分块导出工具，随 Blender 工程归档，操作见 [Blender 分块说明](<../../twin.suyu.ink 备份版/20261205-建模源工程/Blender分块工程/使用说明.md>) |
| `tools/convert-night.mjs` | 从 Unity 的 `Realism/Resources` 读取两份夜景 CSV，重写 `js/data/night.json` |
| `tools/mobile-campus-textures.py` | 使用 ImageMagick 的 `magick` 重打包 J01 贴图及清单，运行前核对脚本目标 |
| `tools/split-veg.mjs` | 历史植被处理脚本依赖原机器的 glTF Transform 路径，本地服务与发布流程无需运行 |
