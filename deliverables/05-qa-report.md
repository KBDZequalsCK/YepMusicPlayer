# P0 验证报告（本机补验收口）

> 日期：2026-12-26｜基线：YesPlayMusic v0.4.11（mac-0.4.11 对应源码）
> 范围：U-001~U-011（图片修复、登录页仅扫码、多平台契约/骨架、验证脚本）
> 当前状态：精简高风险回归已按用户确认范围收口；已执行范围未发现新增阻塞缺陷，但 **P0 完整真机发布门禁未 100% 闭环**。P1 已按用户最新决定启动，P0 未验项作为遗留后补；本报告不构成“100% 通过/可发布”结论。
> 历史说明：首次独立 `code-reviewer` / `qa-verifier` 子任务因平台 429 限流中断，主理人曾基于实际命令输出与基线 diff 复核；当时未执行的项目明确标为“环境阻塞”，不写成通过。后续本机补验见第 8 节。

## 1. 首次复核环境与限制（历史记录）

- 工作区：`/Users/kbdz/Documents/YepMusicPlayer`，未初始化 Git。
- 本机 Node：`v22.23.4`；项目要求 Node 14/16（CI 使用 16）；`node_modules` 仍不存在。
- 多次依赖安装被沙箱 broker 限额/会话故障阻断，且离线缓存缺包；因此 **B 轨（lint、build、electron:serve、真机扫码与播放回归）未执行**。
- 结论口径：P0 代码与可自动验证项通过；真机/构建验收未闭环，不能宣称完整交付。

## 2. 已实际执行的验证（全部通过）

| 验证项 | 命令/方法 | 实际结果 |
|---|---|---|
| 图片工具单测 | `node --experimental-default-type=module tests/imageUrl.test.mjs` | **55/55 通过，0 失败**（含 MV 非方形尺寸新增的 2 条） |
| provider 契约冒烟 | `node --experimental-default-type=module scripts/provider-smoke.mjs` | **PASS 45 / FAIL 0** |
| 日志脱敏检查 | `node --experimental-default-type=module scripts/check-redaction.mjs` | 扫描 9 文件、日志调用 3 处、敏感值插值 **0 处**，PASS |
| Vue 脚本语法 | 抽取 20 个修改过的 `.vue` 的 `<script>`，逐个 `node --input-type=module --check` | **20/20 通过** |
| 独立边界用例 | 临时 Node 断言（非白名单 http 不升级、已有 query、stripParam 保留其他 query、data URI、MV 464y260、网格 512、详情 1024 保留、redact 字符串/对象） | **10/10 通过** |
| 冻结区基线比对 | 与 `/tmp/YesPlayMusic-0.4.11.tar.gz` 逐文件 `diff` | 下列冻结文件全部 **UNCHANGED** |
| 全源码基线比对 | 解压基线到临时目录，`diff -qr baseline/src src` | 改动仅限本报告第 5 节列出的文件，无额外源码被改 |

冻结区已确认未改：`src/utils/request.js`、`src/utils/auth.js`、`src/router/index.js`、`src/store/{index,state,mutations}.js`、`src/store/plugins/*`、`src/electron/{ipcMain,ipcRenderer}.js`、`src/views/login.vue`、`package.json`、`src/api/*.js`。

## 3. 复核发现并已修复的问题

| 编号 | 严重度 | 问题 | 修复与复验 |
|---|---|---|---|
| QA-01 | 阻塞（构建风险） | `Player.vue`、`FMCard.vue`、`lyrics.vue` 模板一度使用 `?.`；Vue 2 模板不经 Babel，webpack 4 会解析失败 | 改为模板安全写法（`x && x.picUrl` 守卫；歌词页复用 computed `imageUrl`）。Grep 复核：所有剩余 `?.` 仅在 `<script>` 内；20 个 Vue script 语法检查通过 |
| QA-02 | 重要（视觉回归） | MV 缩略图由 0.4.11 的 `param=464y260` 被改成 `464y464`，会改变裁剪比例 | `normalizeImageUrl` 增加可选 `height`；`MvRow` 与 `artist.vue latestMV` 改回 `464y260`；新增 2 条单测，55/55 通过 |
| QA-03 | 重要（P1 安全隐患） | `redact()` 对字符串原样返回，字符串日志脱敏失效 | 已在 `sessionStore.js` 增加字符串键值/Authorization 掩码；独立断言 `token=abc; MUSIC_U=xyz` → `token=***; MUSIC_U=***`，普通错误文案不变 |
| QA-04 | 重要（流量回归） | 网格封面若不带尺寸会下载全尺寸原图（实测原图 177KB vs 缩略图 13KB） | `Cover` 增加 `size` prop（默认 0），`CoverRow` 传 512；详情页默认 0 保留上游 1024；URL 构造层用例通过 |

## 4. 静态验收结果

- **登录页仅扫码**：`loginAccount.vue` 无 `<input>`、无手机号/邮箱/密码入口、无 `other-login`；`created` 仅调用 `getQrCodeKey()`，`?mode=phone` 不再生效。
- **扫码链路保留**：`loginQrCodeKey → QRCode.toString(192/#335eea/svg) → loginQrCodeCheck 轮询 800/801/802/803 → setCookies → loginMode='account' → fetchUserProfile → fetchLikedPlaylist → /library` 均在；`beforeDestroy` 清定时器。
- **提示层补丁**：800 文案「二维码已过期，正在刷新…」；取 key 失败/轮询连续失败 ≥3 次显示「网络异常，点击重试」与「重新获取二维码」；轮询不中断；刷新防连点；二维码容器常显、`min-height:240px`、`box-sizing:border-box`。
- **图片统一收口**：`src/components` / `src/views` 中无裸 `?param=` 拼接、无 `s4/p2.music.126.net` 硬编码默认图（`src/utils/staticData.js` 的 4 条首页业务数据封面保留，非占位兜底）。
- **未登录头像**：`Navbar` 空头像返回 `''`，`AppImage` 直接渲染内联 SVG，不发起外链请求；用户菜单仍为 设置 / 登录或退出 / GitHub。
- **P0 平台不可见**：`ProviderSwitcher.vue` 未被任何文件引用；`enabledSources` 默认 `['netease']`、`activeSource` 默认 `'netease'`；未新增路由、页面入口或设置项。
- **主进程最小改动**：`background.js` 相对基线只新增 2 个 import、`GET /providers/health`、`registerProviderIpc({store})`；NCM API、`/api` 代理、`/player`、`webPreferences`、单例锁未改。

## 5. 相对 0.4.11 的源码改动清单（基线 diff 实测）

修改 23 个文件：`background.js`；`components/{Cover,CoverRow,DailyTracksCard,FMCard,ModalAddTrackToPlaylist,MvRow,Navbar,Player,TrackList,TrackListItem}.vue`；`store/initLocalStorage.js`；`utils/{Player,db,filters}.js`；`views/{artist,artistMV,library,loginAccount,loginUsername,lyrics,playlist,settings}.vue`。

新增：`utils/imageUrl.js`、`components/AppImage.vue`、`components/ProviderSwitcher.vue`、`electron/providers/{types,sessionStore,httpClient,registry,ipc}.js`、`electron/providers/netease/index.js`、`services/music/{index,remote,capabilities}.js`、`tests/imageUrl.test.mjs`、`scripts/{diag-image-urls,provider-smoke,check-redaction}.mjs`。

## 6. 环境阻塞·首次复核时未执行（历史记录，补验见第 8 节）

1. `yarn lint`、Web 构建、`yarn electron:serve`、`yarn electron:build-mac`。
2. 真机扫码登录：801/802/803/800、断网恢复、重复点击、重启保持登录、退出登录。
3. 网易云 App「登录设备管理」登录前后截图对照（AC-LOGIN-03，必须由用户账号实测）。
4. 首页/音乐库/歌单/专辑/歌手/歌词页/底部播放器抽样 ≥20 张图 0 裂图；断网全部占位；失败不缓存、恢复可重载。
5. Network 复核：网格 `?param=512y512`、详情 `?param=1024y1024`、MV `?param=464y260`、未登录无头像请求。
6. 网易云核心回归：搜索、歌单/专辑/歌手、播放/切歌/队列、歌词、每日推荐、收藏、设置持久化、重启状态保持。

## 7. 当前结论

**精简高风险回归通过（仅限已执行范围），完整发布门禁未闭环。** electron:serve 的 Renderer/Main 编译、lint、自动契约/脱敏、health 登录前后及重启后、部分真实页面截图，以及主理人 Computer Use 实测每日推荐和私人 FM 播放/切下一首均取得正常证据；核心播放、进度、队列可见行为、收藏恢复、设置与登录持久化另有用户确认。已执行范围未发现新增阻塞缺陷，但不等于 P0 完整真机验收通过。P1 已按用户最新决定启动，P0 未验项作为遗留后补。

## 8. 2026-12-26 本机补验与最终收口

### 8.1 环境、依赖、lint 与最终代码修复

- 使用非全局临时 **Node 16.20.2 + Yarn 1.22.22**（npx 缓存路径 `/Users/kbdz/.npm/_npx/461087a5e22ca036/node_modules/.bin`）执行 `yarn install --frozen-lockfile`，成功，耗时 **352.96s**；已有 `.env` 未修改。Node 16 仅用于依赖安装、lint 和启动。
- Node 16 不支持 `--experimental-default-type=module`：开发复验图片/provider/脱敏脚本使用 **Node 20.19.0**；QA 独立复验使用 **Node 22.23.4**。三者不混写为同一运行环境。
- `package.json` 仅将 `scripts.lint` 改为 `vue-cli-service lint --ext .js,.vue,.mjs`。默认 `yarn lint` 与 `yarn lint --no-fix` 均退出 **0**，结果 **0 error、6 个基线 warnings**。`yarn.lock`、`vue.config.js` 未变。
- 9 个 P0 文件及 `tests/imageUrl.test.mjs` 仅做 Prettier 格式化；`src/background.js` second-instance 回调改无参、`src/electron/ipcMain.js` removeProxy 回调改无参、`src/electron/services.js` 删除未使用的 `checkAuthToken` import，均为无语义清理。
- `src/electron/providers/sessionStore.js` 一处与 `httpClient.js` 两处 `??` 改为显式 null/undefined 三元，保持 0、false、空串语义，解决 webpack 4 主进程解析失败。
- 最终新增修复范围仅为：上述 lint script、3 个基线文件无语义清理、provider/music/imageUrl/test 格式化、sessionStore/httpClient 共 3 处空值兼容；无其他最终业务改动。
- 开发复验（Node 20.19.0）：图片 **55/55**、provider **45/45**、脱敏 **PASS**；QA 独立复验（Node 22.23.4）再次全部通过。独立 code review 确认契约、断言、导出未变。

### 8.2 electron:serve 历史、最终启动与 health

1. 第一次 `electron:serve` 因主进程 `??` 语法编译失败。
2. 后续 Electron API 异常共同根因为继承 `ELECTRON_RUN_AS_NODE=1`。曾试改 createProtocol deep import；根因明确后已撤回，`src/background.js` MD5 回至已评审版本 `cd6df29810550b8d8578dce73f52e641`，deep import **不是最终改动**。
3. WorkBuddy 内 GUI 启动受 Seatbelt 权限限制，相关失败不写成通过。最终由用户在本机 macOS 终端使用 Node 16/Yarn 1、移除 `ELECTRON_RUN_AS_NODE` 后启动成功。
4. 登录前、扫码登录后、重启后三次请求 `/providers/health` 均为 **HTTP 200**，响应原文均为：

```json
{"ok":true,"data":[{"id":"netease","name":"网易云音乐","available":true,"session":{"known":false}}]}
```

三次响应均仅含 netease、`session.known=false`，无 `loggedIn`。

额外执行的 `electron:build --skipElectronBuild` 退出 **1**：safe-delete shim 拒绝清理 `dist_electron/bundled/css`（EISDIR），尚未进入 webpack；未删除或绕过保护，**不记为构建通过**。`electron:build-mac` 未执行。

### 8.3 精简高风险回归：实际证据

| 证据/执行者 | 已验行为 | 结果与边界 |
|---|---|---|
| QA 独立复验，Node 22.23.4 | 图片单测、provider 冒烟、脱敏 | 55/55、45/45、PASS |
| 本机 health | 登录前、扫码后、重启后 | 三次均 HTTP 200，精确满足上述契约 |
| `/tmp/ypm-qa-electron.png` | 首页可见 15 张封面 | 无裂图 |
| `/tmp/ypm-qa-post-login.png` | 惜116音乐库、真实头像；我喜欢 37 首，可见 12 张曲目封面 + 3 张歌单封面 | 无裂图 |
| 用户截图 `/Users/kbdz/.workbuddy/clipboard-images/clipboard-2026-12-26T05-34-17-259Z-d033efc3.jpg` | 头像菜单 | 仅设置/登出/GitHub，无平台入口 |
| 用户截图 `/Users/kbdz/.workbuddy/clipboard-images/clipboard-2026-12-26T05-37-45-198Z-ea89c115.jpg` | CK_list 631 首，大封面、6 张可见曲目封面、底部 One Call Away 封面与播放中状态 | 正常 |
| `/tmp/ypm-qa-settings-restart.png` | 设置页可见基线项 | 可见区域无新增 provider 切换/平台登录行；未入镜区域不作结论，既有 UNM/Joox/QQ cookie 不误判为 P0 新增 |
| `/tmp/ypm-qa-daily-fm.png`，主理人 Computer Use | 每日推荐与私人 FM 均实际播放并切下一首，检查封面/曲目/暂停状态 | 正常；不冒称 QA 独立 GUI，封面取色与预热 Network 未验 |

用户另行确认：单曲音频、下一首、歌词同步、进度拖动后音频歌词跟随、队列当前歌曲与顺序、收藏/取消后恢复、外观设置重启保持且已改回、重启仍登录。用户陈述网易云 App 登录设备管理前后数量无变化；因无 App 前后原始截图，LOG-08 仅记为**用户证言，证据未闭环**。

### 8.4 未验或证据未闭环（完整发布门禁遗留）

- 扫码 801/802/803 过程及 5 秒计时、800、扫码轮询断网、关闭二维码不写凭据、防连点单轮询、退出登录。
- 网易云 App 登录设备管理原始对照截图。
- 断网图片（用户明确跳过；`/tmp/ypm-qa-offline.png` 与 online_restored 仅作材料，不作通过证据）；403/404/超时/非图片及失败不缓存的真机路径。
- 搜索、专辑、歌手；播放全部、暂停、上一首、队列增删清空。
- 完整 7 处图片抽样、歌词封面背景、MV。
- 完整 Network 参数核验：512/1024/464、https、无重复 param、头像零外链。
- 全站全路由平台不可见。
- `electron:build-mac` 与打包产物。

> 总结：精简高风险回归已按用户确认范围收口，已执行范围未发现新增阻塞缺陷；但以上遗留意味着 P0 完整真机发布门禁仍未闭环。P1 的启动不改变本报告边界，不表示 P0 已 100% 通过或完整可发布。
