# 校园回声 · 上线清单

这一轮改动分两半：**前端文件**（跟着静态资源走）和**服务端文件**（要重启 Node 才生效）。
按下面顺序做，一步一测，出问题能立刻知道是哪一步。

## 一、要传的文件

静态资源（传到服务器站点目录，例如 `/www/wwwroot/twin/model-v2/`）：

```
index.html            重写：落地层、加载屏、社交分享标签
privacy.html          新增
404.html              新增
css/style.css         追加落地层/加载屏/404 样式
js/main.js            启动流程、WebGL 兜底、弱网降级、埋点
js/model.js           分块按体积排序下载 + 字节进度
js/analytics.js       新增
js/echo/game.js       顶栏出口、增量同步、轮询降到 60s
js/echo/menus.js      换设备、分享卡片、AI 标识、隐私入口、剧情页
js/echo/story.js      新增：剧情引擎（主线 / 支线 / 随机事件 / 属性）
js/echo/story-data.js 新增：5 章 23 主线、8 支线、12 事件、3 结局
assets/og-cover.jpg   新增：社交分享封面 1200×630
```

服务端（覆盖后重启服务）：

```
echo-server/echo-server.mjs
```

域名根目录（注意是**站点根**，不是 model-v2 子目录）：

```
deploy/robots.txt   ->  /www/wwwroot/twin/robots.txt
deploy/sitemap.xml  ->  /www/wwwroot/twin/sitemap.xml
```

nginx：

```
deploy/nginx-twin.conf  参考片段，按自己服务器路径改 root 和 proxy_pass 再合并
```

## 二、顺序

1. 传 `echo-server.mjs`，重启 `campus-echo`（`systemctl restart campus-echo`），
   先 `curl -s https://twin.suyu.ink/model-v2/echo-api/health` 确认 `{"ok":true}`。
2. 传前端静态文件。先只传 `js/` 和 `css/` 之外的 HTML 也没关系，脚本加了 ETag，刷新即生效。
3. 放 `robots.txt`、`sitemap.xml` 到站点根。
4. 改 nginx（缓存分级 + 安全头 + 404 + 反代头），`nginx -t && nginx -s reload`。
5. 打开站点，按下面的清单逐条点一遍。

## 三、验收清单

页面层：

- [ ] 打开 `https://twin.suyu.ink/` 会跳到 `/model-v2/`，先看到封面加载屏，再看到落地层
- [ ] 落地层点「进入校园」进游戏，点「只看建筑」进纯浏览
- [ ] 加载进度显示 `x.x / 19.0 MB`，数字在动（不是卡在 95%）
- [ ] 手机竖屏能正常显示，底部按钮不被安全区挡住
- [ ] 打开 `https://twin.suyu.ink/model-v2/privacy.html` 正常
- [ ] 随便输一个不存在的地址，看到自己的 404 页而不是 nginx 那行字
- [ ] 分享链接到微信/QQ，卡片有标题、描述、封面图

接口层：

- [ ] 游戏里放一块留言板，刷新页面后还在（说明写库正常）
- [ ] 桌面顶栏「回图书馆」「只看建筑」都能跳出游戏（手机上「回图书馆」按设计隐藏，只留「只看建筑」）
- [ ] 换设备：A 设备生成六位码，B 设备输入后名字和存档跟过来
- [ ] 断网再恢复，页面不白屏（`webglcontextlost` 有提示）

缓存与安全头（命令行验证）：

```bash
curl -sI https://twin.suyu.ink/model-v2/ | grep -iE 'cache-control|content-security|x-frame'
# 期望：cache-control: no-cache / content-security-policy: ... / x-frame-options: SAMEORIGIN

curl -sI https://twin.suyu.ink/model-v2/models/campus-blocks/block-19.glb | grep -i cache
# 期望：max-age=2592000（一个月）

curl -s -o /dev/null -w '%{http_code}\n' https://twin.suyu.ink/robots.txt   # 200
curl -s -o /dev/null -w '%{http_code}\n' https://twin.suyu.ink/sitemap.xml  # 200
```

## 四、必须在服务器上确认的一件事

限流按 IP 分桶。如果前面挂了 CDN / 宝塔反代，`x-real-ip` 或 `x-forwarded-for` 里可能是
代理 IP 而不是真实用户 IP，那样所有用户会共用一个桶。

上服务器看一眼：

```bash
curl -s https://twin.suyu.ink/model-v2/echo-api/health -H 'X-Forwarded-For: 1.2.3.4'
```

再看 nginx 日志里 `$http_x_forwarded_for` 有没有值。代码里已经优先读 `x-forwarded-for`
的第一跳、再退回 `x-real-ip`，但**是否可信取决于 nginx 有没有覆盖这两个头**。
如果发现是代理 IP，就在 nginx 里显式写：

```nginx
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $remote_addr;   # 覆盖而不是追加
```

## 五、回滚

```bash
git checkout pre-agent-20261201 -- .      # 全部回滚
git checkout pre-agent-20261201 -- js/main.js   # 只回滚某个文件
```

服务端回滚同理，回滚后记得重启 Node。

## 六、还没做的

- 模型 block-17 那块 9.2 MB 的 height 贴图没动，要压缩得重新导出 GLB，得单独开一轮。
- 埋点只写库，没有后台页面看，需要时直接查 `events` 表。
