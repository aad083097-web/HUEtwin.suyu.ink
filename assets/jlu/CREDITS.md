# JLU Campus 素材与代码移植说明

本目录素材来自 **JLU Campus v2.8.0（御风）** 开源项目：

- 作者：张凯玄（ZhangKX5522）
- 原项目：https://github.com/ZhangKX5522/JLU-Summer-Game
- 对应源码提交：`a8638d794093c1d40fbebcc8ffe128a02ed98ee2`（tag `v2.8.0`，树 `007c7bc873575c476ac24a3a1bba7915471ac78f`）
- 原许可：
  - 原创代码（GDScript、着色器、Python 脚本与构建工具）：**GPL-3.0-only**，全文见同目录 `LICENSE`。
  - 原创模型与美术：**CC BY 4.0**（https://creativecommons.org/licenses/by/4.0/deed.zh-hans）。
  - 第三方素材（Godot、字体、Poly Haven 等）遵循各自许可。

## 本目录文件（已转换/压缩）

| 本目录文件 | 来源原文件 | 处理 |
| --- | --- | --- |
| `grass-albedo.webp` | `game/world/leafy_grass_Diffuse.jpg` | 缩到 1024×1024、WebP 压缩 |
| `grass-normal.webp` | `game/world/lawn_normal.png` | 缩到 1024×1024、WebP 压缩 |
| `asphalt-albedo.webp` | `game/world/aerial_asphalt_01_Diffuse.jpg` | 缩到 1024×1024、WebP 压缩 |
| `road-normal.webp` | `game/world/road_normal.png` | 缩到 1024×1024、WebP 压缩 |
| `paving-albedo.webp` | `game/world/concrete_pavement_02_Diffuse.jpg` | 缩到 1024×1024、WebP 压缩 |
| `paving-normal.webp` | `game/world/paving_normal.png` | 缩到 1024×1024、WebP 压缩 |
| `granite-albedo.webp` / `granite-normal.webp` / `granite-rough.webp` | `game/world/materials/granite_tile_03_*_1k.*` | 1K 原尺寸 WebP 压缩 |
| `sky-sunset.webp` | `game/world/sunset.hdr` | 8192×4096 HDR 缩到 2048×1024 并压成 WebP（已色调映射） |
| `trunk.webp` | `game/nature/trunk.jpg` | 缩到 1024×1024、WebP 压缩 |
| `reeds.png` / `zinnia.png` | `game/nature/sedge.png`、`game/nature/zinnia.png` | 原样复制 |
| `swan.wav` | `game/sound/swan.wav` | 原样复制 |
| `npc/jlu-student.glb` | `game/actor/student.res` | 用 Godot 4.7.2 无头导出器（GLTFDocument）转为 glTF 二进制，保留 21 根骨骼、蒙皮、顶点色 |
| `npc/student-fiber.png` | `student.res` 内嵌的 `fiber` ImageTexture | 导出为 PNG 备用 |

## 已移植的代码/渲染方式

以下实现参考或移植自原项目对应文件，均按 GPL-3.0-only 许可使用：

- `js/echo/jlu-swans.js`：黑天鹅放样网格、游水/上岸/回应招呼逻辑与尾迹着色器，对应 `game/world/swans.gd`、`swans_mesh.gd`、`swans.gdshader`；路径改用当前校园湖面实时探测。
- `js/echo/jlu-student.js`：学生骨骼姿态算法，对应 `game/actor/student.gd` 的 `pose()`。
- `js/echo/jlu-crowd.js`：校园人流分组思路（步行/骑行/手机/读书/操场/食堂），对应 `game/actor/ambience.gd`、`routes.gd`。
- `js/jlu-meadow.js`：多叶片草簇几何与风浪/透光着色，对应 `game/world/meadow.gd`、`blade.gdshader`。
- `js/windowGlass.js`、`js/materialFx.js`：玻璃反射采样日落全景、路面/铺装贴图混入，参考 `game/facade/architect21.gdshader` 与 `game/world/city.gdshader`。
- `js/echo/jlu-folio.js`：手册的集章/照片寻迹/相册记忆地图玩法结构，参考 `game/ui/folio/*.gd` 与 `game/ui/memories.gd`；文案、地标、图片均为本项目自写/自制，未使用原项目地标照片（`ui/folio/art`、`prints` 未搬运）。
- `js/echo/jlu-ride-ui.js`：扫码开锁与上下车/落座过渡，参考 `student.gd` 的 `scan` / `mount` / `sit` 相位概念。

## 未搬运的内容

- 原游戏的地标插图、旧照图片、信件原文、校徽校名、学生服饰纹理（`student.res` 内嵌 fiber 纹理仅保留备用）、音乐与音效（仅复制天鹅叫声 `swan.wav`）。
- 原游戏 PCK/可执行文件。

如需再分发本项目，请同时保留原项目署名与本说明，并遵守 GPL-3.0-only（代码）与 CC BY 4.0（美术）的条款；第三方权利不因本移植而改变。
