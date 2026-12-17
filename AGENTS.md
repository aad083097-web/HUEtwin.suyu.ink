# 校园回声协作约定

- 开工先读 [文档索引](docs/README.md) 和 [技术规范](docs/technical-spec.md)，查看当前分支与未提交改动。以当前主线为日常开发基线，保留同一工作区里的其他改动。
- 优先沿用现有页面、模块、资源清单与存储边界。涉及公开 URL、存档键、数据格式或通信协议时，核对现有调用方、旧存档和部署配置。
- 本地服务从仓库根目录运行 `node serve.mjs 8765`。验证写入功能时给 `ECHO_DB` 和 `LIVE_STORE` 分配独立测试路径。
- 改动后运行 `node --test tests/*.test.mjs`。接口接线补服务冒烟，界面改动检查键鼠桌面与触屏横屏，模型改动检查对应板块和相邻接缝。
- 自测分两层：单测里有 `ground-standability`（整校几何 + 真物理，查掉洞/塌陷/隐形悬空地板）、`physics-classify`（网格该不该进碰撞）、`build-integrity`（三处版本号、import 是否指向存在的文件）；真浏览器里再跑 `node tools/selftest.mjs`（headless Chrome 打开 `?selftest=1`，验地面、灯杆碰撞、标线 polygonOffset、帧率）。改模型、改碰撞、改标线材质后两层都要过。
- 换模型/加材质变体先看 [模型接入与替换指南](docs/campus-model-pipeline.md)：压缩打包用 `tools/build-campus-variant.mjs`，变体在 `js/model.js` 的 `CAMPUS_VARIANTS` 登记，`node --test tests/campus-variants.test.mjs` 校验哈希/包围盒/Draco+WebP。
- 以文件清单发布，发布前确认服务器当前目录和目标版本。发布与回滚见 [运行手册](deploy/README.md)。
