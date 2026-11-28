# 河北工程大学 · 校园数字孪生

## 启动

```bash
cd hebeu-twin
node serve.mjs          # 打开 http://127.0.0.1:8765/  （端口被占用：node serve.mjs 9000）
```

不要双击 index.html，浏览器会拦截 file:// 下的模型加载。其它静态服务（nginx、`npx serve` 等）也可以。

URL 参数可以直接打开指定状态：`?weather=rainy&season=autumn&view=01_library&pick=01_library`
- weather：sunny / cloudy / rainy / snowy / foggy
- season：spring / summer / autumn / winter
- view：overview / top / 01_library / lake / sports_center / first_field / j01
- time：北京时间，如 `?time=18.5` 或 `?time=18:30`（太阳位置按邯郸北纬 36.6° 计算）

坐标方向：+x 为东，-z 为北，+z 为南（南门、图书馆南广场在 +z 一侧）。

## 第一人称漫游

在视角区点击「第一人称漫游」，从南门内朝北出发。鼠标转向，WASD 或方向键移动，Shift 奔跑，空格跳跃。Esc 退出并恢复之前的观察视角。触屏端滑动转向，用屏幕上的方向键和跳跃键移动。

## 文件结构

```
index.html            页面骨架 + import map（three.js 本地模块）
css/style.css         深色面板样式、手机适配
js/main.js            入口：渲染器、相机、按需渲染循环、把各模块串起来
js/model.js           模型加载、修复、居中缩放接地、拾取映射
js/materialFx.js      给所有材质注入积雪 / 湿润 / 植被季节色 / 去饱和的 shader 补丁
js/environment.js     物理天空（云、星空、月亮）、高原草原地形、远处雪山、日月光、雾、环境反射
js/daytime.js         昼夜系统：太阳位置、昼长、时间播放
js/weather.js         天气状态与渐变
js/season.js          季节状态与渐变
js/climate.js         季节 × 天气 → 最终画面参数
js/blend.js           参数平滑过渡工具
js/particles.js       雨 / 雪 / 落叶粒子（对象池）
js/interaction.js     OrbitControls、点击拾取、高亮、视角预设与相机飞行
js/ui.js              面板按钮与信息面板
js/data/presets.js    天气、季节参数表（调效果改这里）
js/data/buildings.js  拾取映射表：节点 id → 名称、分类、介绍（介绍文案是占位，改这里）
libs/draco/           Draco 解码器（本地放置，不依赖 Google CDN）
models/hebeu-campus.glb  日漫轻量版 v94 模型（13.7 MB，Draco）
js/trees.js、js/grass.js  按 v94 道路和地形生成植被，接入季节颜色
tools/split-veg.mjs   模型压缩时拆分植被材质的脚本
serve.mjs             零依赖本地静态服务
```

## 原模型压缩流程（历史参考）

原始 238 MB，主要是未压缩的几何体（235 MB），贴图只有 2 MB。

```bash
# 1. 去重、焊接、调色板合并材质、贴图转 WebP，不合并 mesh、不压缩几何
gltf-transform optimize hebeu-campus.glb p1.glb --compress false --texture-compress webp \
  --simplify false --flatten false --join false
# 2. 植被 mesh 单独拆出材质（名称加 “· veg”），再合并同材质 mesh、Draco 压缩
node tools/split-veg.mjs p1.glb models/hebeu-campus.glb
```

没有删面（三角面 465 万 → 458 万，只去掉了重复面），与原模型渲染像素差 0.11%。
