# 校园回声 · 河北工程大学

《校园回声》是一款以河北工程大学为原型的 3D 浏览器校园冒险游戏。你将在报到日从南门出发，认识校园里的同学，沿着旧广播留下的线索完成任务，并决定校园的下一段回声。

[立即游玩](https://twin.suyu.ink/) · [操作指南](docs/player-guide.md) · [反馈与玩法建议](https://github.com/aad083097-web/HUEtwin.suyu.ink/issues)

- **剧情与挑战**。跟随五章主线、校园委托和骑行挑战，也可以自己规划路线。
- **自由探索**。步行、骑车或乘接驳车，和搭档麦芽一起逛校园。支持拍照、手记、工坊和自由运镜。
- **校园环境**。体验共享的昼夜、季节和天气。白天走进树丛有机会听见合成鸟鸣，夏夜靠近草坪偶尔能听见蟋蟀。
- **设备支持**。电脑支持键鼠游玩。手机和平板横屏后可用摇杆移动、拖动视角，进入剧情和骑行，也可浏览校园地图和建筑。

## 本地启动

使用支持 `node:sqlite` 的 Node.js，建议 Node.js 24。项目的浏览器依赖已随工程提供。克隆后在仓库根目录运行：

```sh
node serve.mjs 8765
node --test tests/*.test.mjs
```

然后打开 [进入游戏](http://127.0.0.1:8765/model-v2/?echo=1) 或 [校园地图](http://127.0.0.1:8765/model-v2/?view=overview)。本地数据库默认位于 `state/echo.sqlite`，可用 `ECHO_DB` 指定其他路径。无 AI 配置时仍可探索、推进主线和骑行。

## 项目文档

从 [文档索引](docs/README.md) 查找开发、接口、运维和模型编辑文档。首次参与开发可读 [开发指南](docs/development.md) 和 [技术规范](docs/technical-spec.md)。

欢迎在 [Issues](https://github.com/aad083097-web/HUEtwin.suyu.ink/issues) 提交问题与玩法建议，也欢迎 Fork 后发 Pull Request。反馈请附上校园位置、操作步骤和浏览器。
