# 迭代 185（#518）验收证据：反向代理子路径部署

管理界面挂在反向代理子路径下（网关剥离前缀后转发、不改写响应体）时，页面按自身所在路径发请求：接口、连接状态灯、三类安装包的下载链接与二维码全部落在子路径内，不再漏到站点根；三类包下载端点对 `HEAD` 返回与 `GET` 相同的响应头且不带响应体；根路径部署零回归。全部在本机取证，地址均为回环或构造值，不含任何现场信息。

## 测试环境

| 项 | 说明 |
|---|---|
| 服务端 | 本分支源码构建的 `LabelFrame.Server`（net10.0，Debug），监听 `127.0.0.1:53981`；数据库、日志、三类包目录与管理界面目录全部用 `LABELFRAME_SERVER_*` 环境变量指到临时目录（脚本 `scripts/run-server.sh`），不触碰本机已安装的 LabelFrame |
| 管理界面 | 本分支 `pnpm build:server` 产物 `web/dist-server`；「修复前」对照用基线提交 `914a58d` 的构建产物（与现场出问题的包同哈希 `index-Be5fU5uK.js`） |
| 反向代理 | 容器化 nginx 1.28.3，监听容器 80、映射到宿主 `127.0.0.1:53990`；配置见 `nginx-gateway.conf`——`proxy_pass` 末尾带斜杠剥离 `/labelframe/` 前缀，**没有任何响应体改写指令**；`location /` 返回一个「入口站点」HTML 兜底页（模拟统一入口下其他系统的首页），任何漏到站点根的请求都会拿到它而不是 404 |
| 浏览器 | 系统 Microsoft Edge，经 playwright-core 驱动无头运行（脚本 `scripts/e2e.mjs`、`scripts/root-static.mjs`）；下载走浏览器真实下载事件 |
| 安装包样本 | 随机字节文件：`LabelFrame-Client-0.0.0-e2e.msi`（26,214,400 字节）、`LabelFrame-AndroidHost-0.0.0-e2e.apk`（10,485,760 字节），直接放入沙箱包目录 |
| 容器端口映射的处理 | nginx 的 `return 301` 默认生成绝对地址，在容器端口映射下会丢掉宿主侧端口，测试配置加了 `absolute_redirect off;` 让跳转为相对地址；nginx 直接监听 80 / 443 的真实部署不需要 |

2026-12-30 取证。

## 结果总览

| 场景 | 结果 | 证据文件 |
|---|---|---|
| 修复前产物经子路径打开（对照） | 白屏：脚本与样式请求落到站点根 `/assets/…`，拿到入口站点首页 | `browser-gateway-baseline-before-fix.txt` |
| 修复后经网关子路径 `/labelframe/` | 14 / 14 通过 | `browser-gateway-subpath.txt`、`requests-gateway-subpath.txt`、`gateway-subpath-download-center.png` |
| 经网关子路径 + 服务端通告 `PUBLIC_BASE_URL` | 14 / 14 通过；二维码改为通告地址，下载按钮仍为页面基路径 | `browser-gateway-announced-base-url.txt` |
| 直连服务端根路径（管理界面 server 构建） | 13 / 13 通过，零回归 | `browser-root-server-ui.txt` |
| 客户端构建 `web/dist` 静态托管于站点根 | 4 / 4 通过，资源无 404 | `browser-root-client-ui-static.txt` |
| `HEAD` 三类包下载端点 | 200 + 完整响应头、无响应体；不存在 → 404 | `http-head-direct.txt`、`http-via-gateway.txt` |
| 入口 `/labelframe`（无尾斜杠） | 301 → `/labelframe/` | `http-via-gateway.txt` |

## 逐条验收标准

| AC | 结论 | 证据 |
|---|---|---|
| AC-01 基路径推导（`/`、`/labelframe/`、`/labelframe`、`/labelframe/index.html`） | 通过 | `client.test.ts`（四种 pathname 与请求落点断言）、`connection.test.ts`；真实浏览器里页面在 `/labelframe/` 下所有请求都落在该前缀内（`requests-gateway-subpath.txt`） |
| AC-02 三类包下载链接 | 通过 | 浏览器：「下载」按钮 href = `/labelframe/api/client-packages/…`；client 构建链接不变（`client.test.ts`） |
| AC-03 下载二维码两种口径 | 通过 | 未通告：`http://127.0.0.1:53990/labelframe/api/client-packages/…`；通告：`http://10.0.0.5:53961/api/client-packages/…`（不带页面前缀）；组件测试覆盖两种口径与连接信息卡行为不变 |
| AC-04 产物相对资源路径 + 根路径零回归 | 通过 | 两份 `index.html` 引用 `./assets/…`（`local-checks.txt`）；根路径下 server 构建与 client 构建均无资源 404，favicon 三件 200 |
| AC-05 状态栏地址 | 通过 | 截图右下角 `http://127.0.0.1:53990/labelframe · 服务端管理界面`；`App.server.test.tsx` |
| AC-06 下载端点 `HEAD` | 通过 | `PackageDownloadHeadTests`（6 例，TestServer 下 HEAD 无响应体）；真实 Kestrel 直连与经网关的 `curl -I` 输出 |
| AC-07 端到端（剥前缀网关、不改写响应体） | 通过 | 见上表；点「下载」经浏览器下载事件得到 26,214,400 字节文件，页内切页与刷新后仍可用，无 4xx / 5xx、无控制台错误 |
| AC-08 / AC-09 / AC-10 | 文档、回归门禁与结项 | 见 PR 与 Issue；本机全量检查结果（前端双模式、全解决方案构建与全量测试 1631 通过 / 1 跳过）及过程记录见 `local-checks.txt` |

## 网关子路径下的请求落点（修复后，浏览器实际发出）

```
GET /labelframe/                                   页面
GET /labelframe/assets/index-CjFkd5K4.js            脚本
GET /labelframe/assets/index-DCG1A7Rj.css           样式
GET /labelframe/healthz                             连接状态灯
GET /labelframe/api/server/info
GET /labelframe/api/server/ipv4-candidates
GET /labelframe/api/client-packages
GET /labelframe/api/pda-packages
GET /labelframe/api/templates
GET /labelframe/api/devices
GET /labelframe/api/client-packages/LabelFrame-Client-0.0.0-e2e.msi   下载
GET /labelframe                                     入口（无尾斜杠）→ 301
```

修复前同一页面发出的请求是 `/assets/index-Be5fU5uK.js` 与 `/assets/index-DCG1A7Rj.css`（站点根），拿到的是入口站点首页，页面因此白屏。

## HEAD 响应（直连服务端）

```
HTTP/1.1 200 OK
Content-Length: 26214400
Content-Type: application/octet-stream
Content-Disposition: attachment; filename=LabelFrame-Client-0.0.0-e2e.msi; filename*=UTF-8''LabelFrame-Client-0.0.0-e2e.msi
```

## 未覆盖

- 现场真实网关（带鉴权、带既有响应体改写规则）的验证随下一发行版进行：现场需先移除改写规则、入口恢复为子路径，再按 `docs/DEPLOY.md`「反向代理与子路径部署」核对。
- 保留前缀转发的网关形态（Traefik `PathPrefix` 不加 `StripPrefix`、YARP 等）不在本轮范围。
- PDA 真机扫码下载未验证；二维码内容以页面 `title` 属性取证。
