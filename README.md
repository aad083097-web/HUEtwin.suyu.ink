# 校园回声 · 河北工程大学

《校园回声》是一款以河北工程大学为原型的 3D 浏览器校园冒险游戏。你将在报到日从南门出发，认识校园里的同学，沿着旧广播留下的线索完成任务，并决定校园的下一段回声。

[立即游玩](https://twin.suyu.ink/) · [操作指南](docs/player-guide.md) · [反馈与玩法建议](https://github.com/aad083097-web/HUEtwin.suyu.ink/issues)

- **剧情与挑战**。跟随五章主线、校园委托和骑行挑战，也可以自己规划路线。
- **自由探索**。步行、骑车或乘接驳车，和搭档麦芽一起逛校园。支持拍照、手记、工坊和自由运镜。
- **校园环境**。体验共享的昼夜、季节和天气。白天走进树丛有机会听见合成鸟鸣，夏夜靠近草坪偶尔能听见蟋蟀。
- **设备支持**。电脑支持键鼠游玩。手机和平板横屏后可用摇杆移动、拖动视角，进入剧情和骑行，也可浏览校园地图和建筑。

## 开发约定：每改完一步就更新日志

> [!IMPORTANT]
> **任何一次代码修改、修复或调优完成后，必须立刻更新日志，再继续下一步。** 这是本项目的强制流程，不是可选项。日志是交接、回滚和复盘的唯一依据，换工具或换人接手时全靠它续上进度。

每完成一步改动，按顺序做两件事：

1. **写日志**。在下面两个文件里追加本次改动（只追加、不覆盖历史）：
   - `性能优化日志-20261216.md`：涉及性能、绘制调用、三角面、内存、画质档位、合批/实例化/剔除等改动时，更新「目标进度表」和「实测数据」，写明改动前后的数字与所改文件。
   - `修改日记与避坑记录-20261216.md`：任何改动都写，尤其是踩过的坑、根因、修复方式和教训。新坑并入文末的「工程与发布避坑清单」。
2. **递增版本标签**。若改动了 `js/` 下的代码，同步递增 `index.html`、`index-game.html` 和相关 `import` 路径里的 `?v=2026xxxx-xxx`，避免浏览器命中旧缓存。

一条改动对应一条日志；不要攒到最后一起补。日志里要写清：改了什么、为什么改、改在哪些文件、实测数字或验证方式、是否上线。

## 本地启动

使用支持 `node:sqlite` 的 Node.js，建议 Node.js 24。项目的浏览器依赖已随工程提供。克隆后在仓库根目录运行：

```sh
node serve.mjs 8765
node --test tests/*.test.mjs
```

然后打开 [进入游戏](http://127.0.0.1:8765/model-v2/?echo=1) 或 [校园地图](http://127.0.0.1:8765/model-v2/?view=overview)。本地数据库默认位于 `state/echo.sqlite`，可用 `ECHO_DB` 指定其他路径。无 AI 配置时仍可探索、推进主线和骑行。

## 更换校园模型（打包与流式分区）

> [!IMPORTANT]
> **换模时只替换南门文化石碑。精工湖边的石头保留原模型、底座和正面碑文。** 背面由 `js/model.js` 的 `addStoneInscription()` 叠加竖排红字「崇德尚善，精工铸新」。改字只需修改该函数中的文字，无需重做石头或贴整张照片。若新版 GLB 改了节点名或位置，请核对 `校区_06-05_5`、`校区_06-05_13` 和背面刻字的位置，避免漏字、重影或悬空。

从 Blender 导出新版整校 `.glb` 后，**不要直接覆盖 `models/campus-blocks/`**。按下方流程完成南门石碑替换、共面几何净修、WebP 贴图压缩、Draco 压缩与流式分区拆分。分区数量以本次生成的清单为准。

### 1. 准备路径
- 新版整校模型：`NEW_GLB`（例如 `/Users/suyu/Desktop/校园回声·盛夏版-xxx.glb`）
- 原版石碑参考模型（用于自动注入高清贴图南门文化石碑）：`STELE_REF="/Users/suyu/Desktop/河北工程大学_模型交付/河北工程大学_原版湿地栈道贴地修复.glb"`

### 2. 一键打包与流式拆分
在仓库根目录执行：

```sh
set -e
NEW_GLB="/Users/suyu/Desktop/你的新版模型.glb"
STELE_REF="/Users/suyu/Desktop/河北工程大学_模型交付/河北工程大学_原版湿地栈道贴地修复.glb"

# 1) 整合净修（替换南门文化石碑、剥离盖窗实心金属板、修复南门假山旧路与校外公路叠草/共面、WebP 1024px）
node tools/pack-integrated-campus.mjs "$NEW_GLB" models/campus-blocks "$STELE_REF" --uncompressed

# 2) 读取临时未压缩整包文件名
RAW_GLB=$(node -e 'const m=JSON.parse(require("fs").readFileSync("models/campus-blocks/manifest-campus-stream-original.json","utf8")); console.log("models/campus-blocks/"+m.model.file);')
RAW_GZ=$(node -e 'const m=JSON.parse(require("fs").readFileSync("models/campus-blocks/manifest-campus-stream-original.json","utf8")); console.log("models/campus-blocks/"+m.model.gzip.file);')

# 3) 拆出近景精细构件到按需流式分区（--empty-proxy 保证未加载分区 0 替身三角，主包做 Draco 压缩）
node tools/build-campus-stream.mjs "$RAW_GLB" original "盛夏版 · 校园主体" \
  --out models/campus-blocks --cell 300 --ratio .12 --min-tris 800 --empty-proxy

# 4) 写回固定校园对齐边界 referenceBounds，并清理临时未压缩文件
node -e '
const fs = require("fs");
const p = "models/campus-blocks/manifest-campus-stream-original.json";
const m = JSON.parse(fs.readFileSync(p, "utf8"));
m.referenceBounds = [-829, -3.6, -641.2, 840, 46.1, 645.5];
fs.writeFileSync(p, JSON.stringify(m, null, 2) + "\n");
console.log("DONE:", m.model.file, "gzip:", m.model.gzip?.file, "zones:", m.buildingZones.length);
'
rm -f "$RAW_GLB" "$RAW_GZ"
```

> 说明：
> - 打包日志出现 `[KHR_draco_mesh_compression]: Error applying Draco compression. Skipping primitive compression.` 属于 `--empty-proxy` 1 三角空占位跳过 Draco 的正常提示，只要末尾 `"problems": []` 即无异常。
> - 如新版模型新增了**外墙、玻璃、校外高层、道路/铺装**等材质名，需确认是否加入 `js/campus-stream-split.mjs` 的 `FLAT_MATERIAL`（防止被误抽面导致远楼粘连或路面开裂），以及 `js/model.js` 中的玻璃/窗框识别规则。
> - 如本次同步修改了 `js/` 代码，记得把 `index.html`、`index-game.html` 及对应 `import` 路径里的 `?v=2026xxxx-xxx` 版本参数一并递增，避免浏览器命中旧缓存。

### 3. 本地启动与自动验收

```sh
# 终端 1：启动本地服务
node serve.mjs 8765

# 终端 2：跑核心单测 + 浏览器 6 项实机自检（物理碰撞、地面 0 掉洞/陷落、灯杆、标线、帧率、0 报错）
node --test tests/entry-integrity.test.mjs tests/lake-reflection.test.mjs tests/grass-tier-density.test.mjs
node tools/selftest.mjs "http://127.0.0.1:8765/model-v2/index-game.html?campus=original&echo=1&debug=1"
```

确认输出 `6 项通过，0 项失败，0 条页面异常` 后，在浏览器打开 `http://127.0.0.1:8765/model-v2/index-game.html?campus=original&echo=1&debug=1` 目测检查重点区域（窗户、湖面夕阳、校外公路、南门假山、远景高层）。

---

### 4. 换模后进游戏复查

- **精工湖石碑**　绕到背面确认红字贴合石面，再从正面检查原碑文和底座。
- **图书馆北侧**　切到夜间查看分层亮窗，沿馆后道路检查鹅卵石铺装。若效果消失，先核对 `js/model.js` 中 `separateLibraryWindows()` 和 `restoreNorthRoad()` 匹配的网格及材质。
- **路灯与座椅**　绕灯杆走动并转动镜头，确认暖色光斑固定在地面。坐到桌椅组合两侧，侧看人物臀腿是否贴合座板。
- **岸边水声**　电脑和手机都要试。湖岸附近应能听到轻柔水声，离岸 15 米及以外完全静音，原地停留至少 20 秒，确认每阵渐入渐出 4～6 秒，安静 3～4 秒后再次响起。
- **骑行提示**　小黄车和电单车各试一次。上车、下车各播放一次「河北工程大学提醒您」完整反诈播报。下车后离开车辆，声音应随距离减弱。

### 5. 手机和电脑性能测试

用手机横屏打开 [实时性能面板](https://twin.suyu.ink/model-v2/?echo=1&stats=1)。拖动标题移动面板，点减号收起。电脑可点右下角「性能测试 · F8」或按 F8。普通入口不会自动加载面板。

- 在湖边面向水面，切到夜间，观察对岸灯光倒影和水面起伏。面板显示「倒影 开启」后再对比倒影开关。
- [手机和电脑高画质测试](https://twin.suyu.ink/model-v2/?echo=1&stats=1&quality=high) 有两个独立入口。手机高画质保留湖面倒影，关闭环境反射，短边最多 720，长边最多 1248，细节分区最多同时驻留 4 个。
- 「内环稳定性测试」按电单车常速跑完 3662 米，预热后不切换画质、环境或开关。约 5 分 21 秒，慢帧时可能延长。等到「内环已上传」。这组只看持续性能。
- 「高画质定点全测并上传」在各自固定机位做 ABAB，每轮开关各 1.5 秒，跳过每段前 150 毫秒。手机跳过后期，电脑保留 GPU 时间。阴影只测试贴图更新。单独测试可选项目后点「定点 ABAB」。保持前台和画布尺寸不变。
- 「记录 60 秒」适合边走边测，结束后点「导出报告」保存 JSON。GPU 时间不支持时显示横线。静止时游戏本身会限帧。
- 地下约 -3.57 米的兜底平面默认不绘制，保留碰撞。上层封缝底板保持原样。测试开关不改存档。

### 6. 后台读取性能记录

进入 [性能记录](https://twin.suyu.ink/model-v2/admin-performance.html)，使用内容管理口令。按设备筛选，用面板显示的 8 位场次编号核对记录。打开面板后每 5 秒同步汇总，切换测试项目和结束跑分时也会同步。收起面板继续上传，点「暂停上传」可停止。未打开测试面板时不上传。全测按钮会恢复上传并生成独立场次，新版内环场次以 ab13 开头，定点以 ab14 开头，显示末 8 位。超过 30 秒未收到新采样且没有汇总时标红并暂停评分，网络中断或手动停止也可能触发。旧版 ab12 移动开关数据不再排名。后续分析优先读取后台，无需手动传 JSON。

- 接口为 `/model-v2/echo-api/performance`。GET 需要 `x-admin-token` 请求头，按 `?session=完整场次ID` 查询详情。不得把口令放进链接。
- 独立的 `performance.sqlite` 与 `ECHO_DB` 同目录，滚动保留 30 天、约 10 万条。记录来自客户端，GPU 不可用时留空。
- 发布时保留生产专属的管理模块，后端入口与 `perf-store.mjs` 一起校验。前端同步 `admin-performance.html`、后台入口、`js/perf-upload.js`、性能面板和游戏入口。

## 同步桌面工程副本与部署上线

> 完整运维与后端部署细则见 [deploy/README.md](deploy/README.md)；日常踩坑与修复记录见 [修改日记与避坑记录-20261216.md](修改日记与避坑记录-20261216.md)。

### 1. 同步到桌面完整工程副本（保持 1:1 一致）
> **注意**：macOS 自带 `openrsync` 不支持 GNU `/./` 路径锚点，执行 `rsync -R` 前**必须先 `cd "$SRC"`**。

```sh
set -e
SRC="/Users/suyu/Desktop/网站源码/01-网站/twin.suyu.ink"
DST="/Users/suyu/Desktop/校园回声·盛夏版完整工程"

cd "$SRC"
# 如改了代码文件，按实际改动列表同步（示例）：
# rsync -av --checksum -R index.html index-game.html js/main.js js/model.js "$DST/"
rsync -av --checksum --delete --exclude '.bak-*' models/campus-blocks/ "$DST/models/campus-blocks/"
```

### 2. 部署到线上生产（不可变版本目录 + SHA-256 校验 + 原子切换）
线上通过 `ssh kuaikuai` 部署到 `/www/wwwroot/model-v2.suyu.ink/<release>`，并由软链 `/www/wwwroot/twin.suyu.ink/model-v2` 指向当前生效版本（**严禁直接覆盖正在服务的旧目录，也严禁改动线上 `state/` 数据库**）：

```sh
set -e
SRC="/Users/suyu/Desktop/网站源码/01-网站/twin.suyu.ink"
PREV="/www/wwwroot/model-v2.suyu.ink/release-上一版本名"
REL="/www/wwwroot/model-v2.suyu.ink/release-新版本名"

# 本次修改的代码文件清单（仅换模型且未改代码时可留空）
FILES=(
  index.html
  index-game.html
  js/main.js
  js/model.js
)

# 1) 在服务器上从上一版硬链接克隆新版本目录，并断链待替换的文件和模型目录
ssh kuaikuai "rm -rf '$REL' && cp -al '$PREV' '$REL' && cd '$REL' && rm -f ${FILES[*]} && rm -rf models/campus-blocks && mkdir -p models/campus-blocks"

# 2) 上传修改后的代码文件与新版模型分块目录
cd "$SRC"
[ ${#FILES[@]} -gt 0 ] && rsync -avz --checksum -R "${FILES[@]}" "kuaikuai:$REL/"
rsync -avz --checksum --delete --exclude '.bak-*' models/campus-blocks/ "kuaikuai:$REL/models/campus-blocks/"

# 3) 校验本地与远端 SHA-256 100% 一致 + 分块数量一致
GLB_FILE=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("models/campus-blocks/manifest-campus-stream-original.json","utf8")).model.file)')
GZ_FILE=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("models/campus-blocks/manifest-campus-stream-original.json","utf8")).model.gzip.file)')
CHECK_FILES=("${FILES[@]}" "models/campus-blocks/manifest-campus-stream-original.json" "models/campus-blocks/$GLB_FILE" "models/campus-blocks/$GZ_FILE")
diff -u <(shasum -a 256 "${CHECK_FILES[@]}" | sort) <(ssh kuaikuai "cd '$REL' && sha256sum ${CHECK_FILES[*]} | sort")
test "$(ls models/campus-blocks/building-*.bin | wc -l | tr -d ' ')" = "$(ssh kuaikuai "ls '$REL'/models/campus-blocks/building-*.bin | wc -l | tr -d ' '")"

# 4) 设置权限并原子切换软链上线
ssh kuaikuai "chmod -R a+rX '$REL' && ln -sfn '$REL' /www/wwwroot/twin.suyu.ink/model-v2"

# 5) 线上复验 HTTP 200 与新清单
curl -sSI https://twin.suyu.ink/model-v2/ | head -n 5
curl -sS https://twin.suyu.ink/model-v2/models/campus-blocks/manifest-campus-stream-original.json | head -n 12
```

### 3. 秒级回滚
若上线后发现异常，直接把软链切回上一版目录即可（零停机、不影响数据库）：

```sh
ssh kuaikuai "ln -sfn '$PREV' /www/wwwroot/twin.suyu.ink/model-v2"
```

---

## 项目文档

从 [文档索引](docs/README.md) 查找开发、接口、运维和模型编辑文档。首次参与开发可读 [开发指南](docs/development.md)、[技术规范](docs/technical-spec.md)、[部署与回滚](deploy/README.md)、[修改日记与避坑记录](修改日记与避坑记录-20261216.md) 和 [性能优化日志](性能优化日志-20261216.md)。**开始前请先读本文开头的「开发约定：每改完一步就更新日志」。**

欢迎在 [Issues](https://github.com/aad083097-web/HUEtwin.suyu.ink/issues) 提交问题与玩法建议，也欢迎 Fork 后发 Pull Request。反馈请附上校园位置、操作步骤和浏览器。
