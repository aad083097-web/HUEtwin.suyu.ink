# 校园模型：接入、拆分与替换指南

> 一句话：模型不是「丢个 glb 进 `models/` 就完事」。
> 它先被压成 **Draco + WebP 的主包**（可再切出 **建筑区块分包**），进游戏后还要过一遍
> **按节点名/材质名驱动的修复**、**包围盒归一化**、**三角网格碰撞**和**材质补丁**。
> 这份文档按「一个 glb 从进仓库到进画面」的顺序写，改模型照着走就行。

相关代码：`js/model.js`（加载与修复）、`js/campus-building-stream.js`（建筑区块流式）、
`js/campusPhysics.js`（碰撞）、`js/campusBatches.js`（合批）、`tools/build-campus-variant.mjs`（压缩打包）。

---

## 1. 现在游戏里有哪几套模型

模型文件都在 `models/campus-blocks/`，清单是 `manifest-campus-stream*.json`，
切换入口在游戏里：**设置 → 画面与声音 → 模型**（也支持 `?campus=` 参数）。

| 变体 id | 名称 | 清单 | 主包 | gz 传输 | 三角形 | 材质 | 建筑区块分包 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `original` | 原版 · 实拍材质（**默认**） | `manifest-campus-stream-original.json` | 10.24MB | 6.65MB | 2,706,661 | 323 | 无 |
| `cg` | CG · 卡通渲染 | `manifest-campus-stream-cg.json` | 13.80MB | 9.48MB | 2,706,661 | 56 | 无 |
| `mg` | MG · 手绘渲染 | `manifest-campus-stream-mg.json` | 10.01MB | 6.46MB | 2,706,661 | 56 | 无 |

三套**几何与包围盒完全一致**（`min[-829, -3.6, -641.2] max[840, 46.1, 645.5]`），差别只在材质。
**20261211-triple 起「改造版 · 当前」（旧 `default`，带 32 块建筑区块流式分包、1.09M 三角）已下线**：
新交付的「湿地栈道贴地修复」是整模直出（2.71M 三角），默认变体换成 `original`，老存档里的 `default`
认不出、自动回落到第一项。流式分包机制仍在代码里（`campus-building-stream.js`），但当前三套都没启用。
三套的 `.glb.gz` 都在 10MB 以内（9.48 / 6.65 / 6.46）。

---

## 2. 从 glb 到画面：完整链路

```
Blender 导出 glb（未压缩，100~180MB）
   │  ① 压缩打包  tools/build-campus-variant.mjs
   ▼
campus-<rev>.glb（Draco+WebP，8~13MB） + campus-<rev>.glb.gz + manifest-campus-stream-<id>.json
   │  ② 下载 + 缓存 + gz 解压（浏览器 DecompressionStream）
   ▼
GLTFLoader + DRACOLoader 解析
   │  ③ 修复 fixModel()：删隐藏节点 / unlit→受光 / 窗玻璃 / polygonOffset / 材质补丁
   │  ④ 归一化 normalize()：包围盒 → 最大边 1000，XZ 居中，底面贴 y=0
   │  ⑤ 拾取映射 buildPickMap()：根节点 id → 建筑介绍
   │  ⑥ 建筑区块流式 registerBuildingTargets/createBuildingStream()（可选）
   ▼
③~⑥ 之后交出去的东西：campus.model / campus.scale / campus.pick / campus.stats
   │  ⑦ 运行时：碰撞(Rapier) + 可见性剔除 + 合批(仅远区) + 草地/树/夜景/水面补丁
   ▼
画面
```

### 2.1 建模导出（Blender）的硬约束

| 项目 | 要求 | 为什么 |
| --- | --- | --- |
| 单位 | 1 glTF 单位 = 1 米，y 轴向上 | 物理、眼高、视距都按米写死（眼高 1.68m、步行台阶 0.32m） |
| 朝向 | 与现有模型同一坐标系，不要整体旋转、镜像或平移 | 出生点、任务点、小地图、路灯位置都是按现有坐标标定的 |
| 包围盒 | 必须与现有 `min[-829,-3.6,-641.2] max[840,46.1,645.5]` 基本一致 | 见下方「包围盒陷阱」 |
| 根节点命名 | `英文id \| 中文名`，例如 `south_gate \| 南门` | 拾取、导航、物理都靠左侧 id 认楼 |
| 网格命名 | `根id__构件名`，例如 `南门 · 红砖翼墙和门柱` | 材质补丁、贴花过滤、窗玻璃识别按名字匹配 |
| 材质命名 | 中文语义名（`浅色铺装`、`图书馆蓝灰幕墙`…） | 碰撞分类（道路/水/贴花）与材质特效按材质名判断 |
| 不要带 | 天空球、摄像机、灯光、10km 展示地面、远处杂物 | 会撑大包围盒 → 整校被缩小（见坑 3） |

> **包围盒陷阱**：`normalize()` 用「可见网格的包围盒最大边」把模型缩到 `TARGET_SIZE = 1000`。
> 多一个飞到 2km 外的杂物，整校就缩成一半，玩家会立刻发现「学校变小了」。

### 2.2 压缩打包（`tools/build-campus-variant.mjs`）

```bash
node tools/build-campus-variant.mjs <输入.glb> <变体id> "显示名" [--out models/campus-blocks]
```

脚本做的事（顺序不能乱）：

| 步骤 | 做了什么 | 踩过的坑 |
| --- | --- | --- |
| `dedup()` | 合并完全相同的 accessor / 材质 | 无（只合真重复的，不改外观） |
| `prune({ keepAttributes: true })` | 删空节点、无用 accessor | **默认 `prune()` 会连 `TEXCOORD_1` 一起删**。CG 有 21 个材质用 `texCoord: 1` 采样铺装，删了地面整片发黑（按 uv0 采到单个纹素）。必须显式 `keepAttributes: true` |
| `textureCompress({ targetFormat: 'webp', resize: [1024, 1024] })` | 贴图转 WebP、最长边压到 1024 | 与现有模型的 `EXT_texture_webp` 一致 |
| `draco({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 })` | 几何 Draco 压缩 | 量化位数太低会让楼角发圆；14/10/12 是现有模型的等效档 |
| 命名 | `revision = sha256(glb) 前 16 位`，文件 `campus-<rev>.glb` | 清单会校验 `file === 'campus-' + revision + '.glb'`，手改名字直接报「模型清单无效」 |
| gzip | `level 9`，再取 `sha256(gz) 前 16 位` 命名 `campus-<rev>.glb.gz` | 清单校验 `gzip.file === 'campus-' + gzip.revision + '.glb.gz'` |
| 清单 | 写 `manifest-campus-stream-<id>.json` | `style` 不能乱填，见 2.3 |
| 自检 | 打印三角形数与包围盒 | 包围盒变了就说明导出或预处理动了几何，先停下来查 |

### 2.3 清单（manifest）字段表

```jsonc
{
  "version": 2,
  "style": "brick-sidewalks",     // 见下方「style 语义」
  "model": {
    "file": "campus-<rev>.glb",
    "bytes": 4861840,             // 解压后字节数（浏览器会校验）
    "revision": "<rev>",
    "gzip": { "file": "campus-<rev>.glb.gz", "bytes": 3001244, "revision": "<gz rev>" }
  },
  "terrain": [],                  // 可选：单独分包的地形块，每项 {id:1..34, file:"block-XX.glb", bytes, revision, nodes:[...]}
  "facades": null,                // 可选：实拍窗台百叶分包 {file:"facades-<rev>.glb", materials:[...]}
  "turf": { "file": "turf-<rev>.glb", "bytes": 464912, "revision": "...", "modelRevision": "<主包 rev>" },
  "roads": null,                  // 可选：道路精确补面 {file:"roads-<rev>.glb", modelRevision:"<主包 rev>"}
  "buildingZones": [              // 可选：建筑区块分包，空数组 = 整模直出
    { "file": "building-<rev>.bin", "revision": "<rev>", "bytes": 84902, "cell": "0,0",
      "bounds": [-71.6, -0.55, -72.5, 265.6, 45.26, 257.2], "shells": [[lowY, highY, x1, z1, x2, z2, ...]] }
  ],
  "deferred": [],                 // 可选：远区整块 glb，首屏之后后台追加（会额外做合批）
  "grassLayout": { "add": "<base64>", "remove": "<base64>" }   // 可选：草地种植增删
}
```

| 字段 | 谁用 | 不给会怎样 |
| --- | --- | --- |
| `model` + `gzip` | `loadCampus()` 下载与解压 | 必须给（`gzip` 可选，给了就省一半流量） |
| `style` | `loadCampus()` | `'brick-sidewalks'` / `'paper'` 会走「纸模调色板 + 草坪重着色 + 旧砖人行道处理」；其它值（新模型用 `authored-materials`）表示**材质照作者导出原样用** |
| `terrain` | `reuseTerrain()` | 空数组即全部在主包里 |
| `facades` | `reuseFacadeDetails()` | 不给就没有实拍窗台/百叶这些贴片 |
| `turf` | `applyFittedTurf()` | 草地补面缺失 → 湖岸/土坡用主包自带地表，近看会薄一点 |
| `roads` | `restoreRoadGeometry()` | 道路用主包几何，接缝可能没完全对齐 |
| `buildingZones` | `registerBuildingTargets()` + `createBuildingStream()` | 空数组 = 全部常驻，帧率略低但简单可靠 |
| `deferred` | `streamDeferred()` | 空数组即无后台追加 |
| `grassLayout` | `campusGrass` 种植覆盖 | 用默认撒草，可能与新地表错位 |

### 2.4 下载与缓存

- 缓存：CacheStorage 库名 `echo-campus-glb-v1`，键是**带 `?v=<revision>` 的完整 URL**。
  也就是说：**文件名换了 revision，缓存自动失效**，不用手动清。
- 解压：`.glb.gz` 由页面用 `DecompressionStream('gzip')` 解开，并校验解压后字节数等于 `model.bytes`。
- 并发：桌面 6 路、手机 2 路；**按文件字节升序**发请求，小文件先到，进度条不会卡在 0。
- 进度：`total` 累加的是**传输字节**（主包取 `gzip.bytes`），不是解压后大小。
- 部署：nginx 里 `/model-v2/models/` 是 `expires 30d`。**换模型必须换文件名（新 revision）**，
  否则老用户 30 天内一直看旧模型。另外 `.glb.gz` 是「浏览器里再解压」的，别开 `gzip_static`、
  别把 `application/gzip` 加进 `gzip_types`，否则会双重解压。

### 2.5 解析后的修复 `fixModel()`

按顺序跑，全部**按节点名/材质名匹配**，所以改名 = 改行为：

1. 删掉名字含「仅渲染用地面」的节点（建模时的 10km 浅色展示地面就在这里面，留着会撑大包围盒）、
   `HIDDEN_NODES` 名单里的 5 个节点（深色草坪、图书馆广场砖细缝、灌木等），以及砖人行道风格下的旧广场草坪。
2. 缩放异常（0 / NaN / 负数）归一为正数（负缩放会让面反）。
3. `library_flower_meadow__图书馆西南花草地` 隐藏（保留边界当种植参照）、`LIBRARY_HEDGE_BED` 抬高 3.5cm。
4. 缺法线则重算；所有 mesh 打开 `castShadow / receiveShadow`。
5. 水面材质克隆（好做「不积雪 / 冬天结冰」），`site_base` 材质克隆（好做深度偏移）。
6. 幕墙/图书馆广场等节点材质独立克隆（保留各自的楼层与夜灯配置）。
7. `KHR_materials_unlit` 的砖墙换成受光的 `MeshStandardMaterial`（贴图同时当凹凸）。
8. `paperAppearance` 时套调色板 + 草坪重着色（只在 `style` 是 paper / brick-sidewalks 时）。
9. 窗玻璃：`addWindowCharts()` 生成窗格图表，`roughness ≤ 0.2`、`metalness 0`、`envMapIntensity 1.25`。
10. `metalness === 1` 且没有金属度贴图的材质把金属度清零（否则没有环境反射会发黑）。
11. 贴图 `anisotropy = 4`。
12. **polygonOffset 分层**：`site_base` 4 / `landscape` 2 / 植被 1~2；图书馆幕墙与广场砖用负偏移压在上面。修的是「几层几乎重合的地面在远处闪烁」。
13. `patchMaterial(m, materialKind)`：按名字把材质分成 `water / glass / civicGlass / plaza / lawn / verge / matteCurb / veg / grass / base`，分别挂水面、玻璃反射、草地等 shader 补丁。
14. 清理没有 mesh 后代的空节点。

### 2.6 归一化与拾取

- `normalize(model)`：`scale = 1000 / max(bbox 三边)`，位置设为 `-center.x*z, -min.y*z, -center.z*z`。
  之后 `campus.scale` 会被物理、雾、水面判定复用，**不要自己再改 model.scale**。
- `buildPickMap(model)`：从根节点 `userData.id`（或名字 `| ` 左边）查 `js/data/buildings.js`，
  建立「射线 → 建筑介绍」。新模型沿用同一套 id 就自动可用。

### 2.7 运行时系统（模型进来之后才起作用）

| 系统 | 文件 | 对新模型的要求 |
| --- | --- | --- |
| 碰撞 | `js/campusPhysics.js` | 每个可见 mesh 建 Rapier trimesh；`DECAL`（标线/接缝/窗框/百叶…）和 `VEGETATION`（树冠/绿篱/花草）不进碰撞；水是 sensor；路灯杆另加圆柱 |
| 可见性 | `js/sceneVisibility.js` | 按距离剔除小件；远区批次的挂载/卸载 |
| 合批 | `js/campusBatches.js` | **只对 `deferred` 远区块做**（主包不合批，所以主包 draw call 就是 1300~1600） |
| 草地/树 | `js/campus-grass.js`、`js/pureNaturePlants.js` | 需要节点名里带 `草地/草坪/绿岛/绿化带` 之类；种植点由 `assets/` 与清单 `grassLayout` 给 |
| 夜景 | `js/night.js` | 窗帘/幕墙按材质名识别（`libraryGlass` 等），CG/MG 的通用材质名不会挂灯 |
| 材质特效 | `js/materialFx.js` | 由 `materialKind()` 决定，规则同上 |
| 碰撞分类单测 | `tests/physics-classify.test.mjs` | 规则改了要同步跑；它和线上共用同一份纯函数 |

---

## 3. 「两个包」到底是什么：主包 + 建筑区块

三套模型都按同一套方式拆过（`tools/build-campus-stream.mjs`）：

| 顺序 | 文件 | 作用 |
| --- | --- | --- |
| 1 | `manifest-campus-stream-<id>.json` | 清单，几 KB，决定后面拉什么 |
| 2 | `campus-<rev>.glb.gz` | **主包**：建筑是简化替身，地面/栈道/水/植被原样 |
| 3 | `building-<rev>.bin` × N | **建筑区块明细**，走近才下载、解码、换上 |

实测（整模 270 万三角 · 1841 个图元）：

| 变体 | 主包 glb | 主包 gz | 主包三角 | 区块数 | 区块合计 |
| --- | --- | --- | --- | --- | --- |
| 原版 · 实拍材质 | 5.78MB | **3.80MB** | 1.07M | 26 | 6.19MB |
| CG · 卡通渲染 | 8.96MB | **6.47MB** | — | 25 | 6.26MB |
| MG · 手绘渲染 | 5.55MB | **3.63MB** | 1.07M | 26 | 6.15MB |

拆之前主包是 10.24 / 13.80 / 10.01MB（gz 6.65 / 9.48 / 6.46）。**首屏只等主包**，
主包三角少一半，解析和 Rapier 建碰撞都跟着快；区块走低优先级预热，不挡首帧。

| 项目 | 数值 |
| --- | --- |
| 预取 | 相机进入 **380m** 才解码 |
| 释放 | 离开 **535m** 且持续 **8 秒** 才退回替身 |
| 更新节流 | **100ms**，同时只解 1 块，空闲时按缓存预热下一块 |
| 退场后 | 换回主包里的替身几何（`createShell` 外壳只在清单给了 `shells` 时才立，现在不给） |

要点：**建筑区块只换渲染几何，不参与碰撞**。碰撞在启动时用主包里的替身一次性建好，
所以「近景明细」不会让人走上去掉下来。

### 3.1 构造：`tools/build-campus-stream.mjs`

```bash
node tools/build-campus-stream.mjs <源.glb> <变体id> <显示名> \
  [--cell 300] [--ratio .12] [--soften .45] [--min-tris 800]
```

流程：拆共享 mesh → 逐图元分类（切 / 不切）→ 拍完整几何快照 → 主包里的那份 weld + 简化 →
按 300 单位网格分区块 → 每块 Draco 编码写 `building-<rev>.bin` → 主包贴图转 WebP + 几何 Draco →
gzip → 写清单。

分类规则在 `js/campus-stream-split.mjs`（纯函数，有单测）：

| 判定 | 处理 |
| --- | --- |
| 栈道 / 桥 / 台阶 / 楼梯 / 水面 / 盲道 | **一点不动**（踩上去的地方，简化就浮空） |
| 标线 / 贴花 | 不动 |
| 成片地形（草坡、缓丘、景观） | 轻简化到 45%，不切块 |
| 楼体 / 幕墙 / 玻璃 / 屋顶 / 窗框 / 百叶 / 雨棚 | 切成区块，主包留 12% 的替身 |
| 三角形 < 800 的小件 | 不动（切开只是多一次请求） |
| 属性超出 position/normal/uv/uv1/color | 不动（bin 头只有 5 个槽，CG 的 `TEXCOORD_2` 就卡在这，24 万三角） |

### 3.2 `.bin` 格式

```
偏移            内容
0                uint32  Magic = 0x31445a43（小端，即 ASCII "CZD1"）
4                ── 之后是连续记录，直到文件结束 ──
+0   uint32      id        = streamNode * 16 + partIndex
+4   uint32      size      = 后面 Draco 数据块的字节数
+8   uint8×5     属性 id   依次是 position, normal, uv, uv1, color；255 表示该图元没有这个属性
+16  bytes[size] Draco 压缩的几何块
```

- `id` 必须对得上主包里节点的 `extras.streamNode / streamParts`：`partIndex` 是「该节点下第几个
  mesh（0 起）」，`streamParts` 是要流式化的 part 位掩码，**最多 16 位**（超过 16 个 primitive 的
  节点整体留在主包）。
- `cell` 只给日志看；`bounds` 决定预取/释放距离。
- 构建脚本已做自检：命名、`bounds` 单调、字节数、`CZD1` 头，任一条不对就退出码非 0。

### 3.3 这套几何必须「先焊再简化」

源模型是**三角形汤**：每个三角形三个顶点各存一份，位置完全相同的顶点也不共享。
meshoptimizer 靠 collapse 共享边化简，碰到这种网格一步都走不动（实测 13.9 万三角的围墙只少 14 个）。
所以脚本先按位置（1mm 量化）weld，再 simplify —— 之后同样的 ratio 能压到 12~20%。

焊接会丢掉硬边的法线/UV 差异，但这一份只是远景替身，走近就换成明细了。

---

## 4. 「名字是契约」

下面这些名字被代码写死，改名必须同步改代码（不然会出现「楼能走但不能点」「地面掉下去」这类怪事）：

| 名字 / 模式 | 用在哪 |
| --- | --- |
| 根节点 `xxx \| 中文名` 的左侧 id | 拾取（`js/data/buildings.js`）、导航、宿舍定位 |
| `校园草地 · 剩余地表`、`校园地表 · 连续底面`、`校园地表 · 陆地支撑` | 草地补面替换、湖底下沉 |
| `QGIS 水面 · *` / 或材质名匹配 `PURE_WATER` | 水面判定（游泳、结冰、水下雾） |
| `道路改版 · *`、`QGIS 分区沥青 · *`、`QGIS 道路 · *` + 材质名含 `沥青/水泥/黄砖/路缘/侧石/盲道` | 道路判定（滑步参数、车铃、冰面） |
| `DECAL` 正则里的（标线、斑马线、接缝、压缝、窗框、窗扇、百叶、盲道…） | 不进碰撞、贴地偏移 |
| `VEGETATION` 正则里的（树冠、绿篱、灌木、花丛、草叶…） | 不进碰撞、不投影 |
| `图书馆__图书馆蓝灰幕墙` / `__蓝灰玻璃` / `__航拍玻璃` | 幕墙玻璃反射、夜景逐层点灯 |
| `site_base` / `landscape__` | polygonOffset 深度分层 |
| 材质名含 `· veg` / `· grass · veg` | 植被专用材质分支 |

补充：CG / MG 两套用的是通用材质名（`CG · glass`、`MG · paving`），所以上面这些**按材质名**挂的
附加效果（窗玻璃图表、夜景幕墙通电）不会生效——纯装饰差异，不影响建筑、通行和碰撞。
如果以后要让它们也吃这些效果，办法是导出时把材质名改成与现有模型同名（几何相同，可以逐个对应）。

---

## 5. 三种替换场景

### A. 只换材质（几何不变）——最常见，10 分钟

适合「同一份几何，做了几套配色/CG/MG 风」。

1. 三个（或更多）glb 分别跑打包：
   ```bash
   node tools/build-campus-variant.mjs ~/Desktop/交付/xxx_原版.glb original "原版 · 实拍材质"
   node tools/build-campus-variant.mjs ~/Desktop/交付/xxx_CG.glb   cg       "CG · 卡通渲染"
   ```
2. 在 `js/model.js` 的 `CAMPUS_VARIANTS` 里登记新变体（id → 显示名 → 清单文件名）。
3. 跑测试 + 本地看：
   ```bash
   node --test tests/campus-variants.test.mjs tests/build-integrity.test.mjs
   node serve.mjs 8765   # 然后打开 ?echo=1&campus=<id>
   ```
4. 发布时把 `models/campus-blocks/` 里新增的 `campus-*.glb(.gz)` 与清单一起上传。

### B. 换整套新几何（整模直出）

同上，但多三道核对（打包脚本已经会打印，肉眼对一下）：

- **包围盒**必须与 `min[-829,-3.6,-641.2] max[840,46.1,645.5]` 一致（差 >0.5m 就别发）。
- **三角形数**量级合理（现在是 2.4M；如果突然涨到 10M，先查是不是把渲染辅助物也导出了）。
- **uv1**：如果源文件有材质用 `texCoord: 1`，务必确认 `prune` 用的是 `keepAttributes: true`。

### C. 恢复「主包 + 建筑区块」流式拆分

只有需要把常驻三角形从 2.4M 压回 1.1M 时才值得做。需要：

1. 在 Blender/脚本里决定哪些 part 走明细（现在是 408 个节点 / 572 个 part），
   给主包节点写 `extras: { streamNode, streamParts, streamEmpty }`，粗模型里留一份低模。
2. 用 Draco 编码器把每块明细压成 2.2 节里的记录格式，按 135m 网格分 cell，算 `bounds`/`shells`。
3. 主包与 bin 的 revision 都按「sha256 前 16 位」命名，清单里引用。
4. 验收：`node --test tests/campus-variants.test.mjs`（哈希、gzip、包围盒、Draco/WebP）。

> 这套流式机制在 20261211 之后没有模型在用：三套变体都是整模直出（`buildingZones: []`），
> 原来的 `campus-stream-assets.test.mjs` 随之删除。要把某一套重新拆成「主包 + 建筑区块」，
> 按本节做，并同时恢复那份 bin 级校验。

---

## 6. 验收清单

```bash
# 1) 资产与清单自洽（哈希、gzip、包围盒、Draco/WebP、三套都登记了）
node --test tests/campus-variants.test.mjs

# 2) 版本号与 import 指向（改模型常顺手改坏 main.js 的 ?v=）
node --test tests/build-integrity.test.mjs

# 3) 碰撞规则（改名后尤其要跑）
node --test tests/physics-classify.test.mjs

# 4) 整校几何 + 真物理：有没有掉洞、隐形悬空地板（改几何必跑，约 3 秒）
node --test tests/ground-standability.test.mjs

# 5) 真浏览器自测：地面、灯杆碰撞、标线 polygonOffset、帧率
node tools/selftest.mjs --url "http://127.0.0.1:8765/model-v2/index-game.html?campus=<id>"

# 6) 全量
node --test tests/*.test.mjs
```

看效果时至少走一遍：`?echo=1&campus=<id>` → 出生点看南门 → 走进一栋楼（近景明细/碰撞）→
上湖岸木栈道（水面 sensor）→ 夜里看幕墙（材质特效）→ 设置里切三套对比。

---

## 7. 常见坑

1. **`prune()` 删掉 `TEXCOORD_1`** → 用 uv1 的铺装整片发黑。必须 `keepAttributes: true`。
2. **合并/去重改变材质数** → 306 vs 354 是正常的（完全相同的材质合并），但如果少了「水面」材质名，水就不结冰了。
3. **包围盒被杂物撑大** → 整校被 `normalize()` 缩小，玩家一眼看出「学校变小」。
4. **文件名不换 = 30 天缓存**（`/model-v2/models/` 是 30d），必须换 revision。
5. **`.glb.gz` 被 nginx 二次 gzip** → 前端解压失败，报「解压后模型大小不符」。别开 `gzip_static`。
6. **`style` 填成 `paper` / `brick-sidewalks`** → 会套纸模调色板，把作者的材质覆盖掉。换材质模型必须用别的值。
7. **材质名不对齐** → 窗玻璃/幕墙/水面/道路这些特效与判定全部失效（不报错，只是效果没了）。
8. **`?v=` 版本号忘了改** → 浏览器拿旧 JS，改了模型但画面没变（`tests/build-integrity.test.mjs` 会拦）。
9. **建筑区块只影响画面，不影响碰撞**：觉得「人卡在半空」时先看碰撞（主包），不是 bin。
10. **手机上三套常驻会吃内存**：CG 那套主包 9MB + 各区块，低端机建议默认留在原版。
11. **Draco 的 wasm 对象不销毁会把堆吃光**：`Encoder / MeshBuilder / Mesh / DracoInt8Array` 每次编码后必须
    `encoderModule.destroy()`。不销毁时前面几十段编码正常，之后 `EncodeToDracoBuffer` 一律返回 0，
    报出来是「Draco 编码失败」但看不出跟内存有关。
12. **抓完整几何和简化主包必须分两遍**：写在一个循环里时，某个图元的 weld 会把与它共享 accessor 的
    邻居一起改掉，后拍的快照就拿到已经被压过的索引（明细比替身还少，编码直接失败）。
13. **`MeshoptSimplifier.simplify` 第三个参数是分量数 3，不是字节 stride**：传 12 会在 wasm 堆上越界
    （`memory access out of bounds`）。glTF-Transform 内部也是传 3。

---

## 8. 代码索引

| 文件 | 职责 |
| --- | --- |
| `tools/build-campus-variant.mjs` | 压缩打包 + 生成清单（本文档第 2.2 节） |
| `tools/build-campus-stream.mjs` | 整模拆成「主包简化替身 + 建筑区块 bin」（第 3 节） |
| `js/campus-stream-split.mjs` | 「哪块几何能切」的判定（纯函数，有单测） |
| `js/model.js` | 清单校验、下载、`fixModel`、`normalize`、`buildPickMap`、变体解析（`CAMPUS_VARIANTS` / `resolveCampusVariant`） |
| `js/campus-building-stream.js` | 建筑区块 bin 的解码、预取/释放、外壳（`createShell`） |
| `js/campusPhysics.js` | `classifyStaticMesh`（碰撞分类）+ Rapier trimesh 建体 |
| `js/campusBatches.js` | 远区块合批（cell 135m/105m，顶点预算 50000/28000） |
| `js/sceneVisibility.js` | 距离剔除、视域挂载 |
| `js/materialFx.js` | 材质补丁（水/玻璃/草坪/路缘） |
| `js/data/buildings.js` | 根节点 id → 建筑介绍（拾取） |
| `tests/campus-variants.test.mjs` | 三套模型的资产自洽、包围盒一致、默认落在 original |
| `tests/ground-standability.test.mjs` | 整校几何 + 真物理站得住 |
| `tests/campus-stream-proxy.test.mjs` | 主包拆分后仍站得住、该原样留的没被切走 |
| `tests/campus-stream-split.test.mjs` | 「能切/不能切」的判定不被改坏 |
| `tools/selftest.mjs` | 真浏览器自测跑批 |
