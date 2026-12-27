# P0 集成与交付说明（精简回归收口，完整门禁遗留）

> 基线：YesPlayMusic v0.4.11（mac-0.4.11 对应源码，version 0.4.11 未改）
> 当前状态：11/11 张 P0 任务卡代码完成；electron:serve 编译、lint、自动契约/脱敏、health 与精简高风险回归已按确认范围收口，已执行范围未发现新增阻塞缺陷。**P0 完整真机发布门禁未 100% 闭环，不能宣布完整发布。** P1 已按用户最新决定启动，P0 未验项作为遗留后补。首次复核历史与 2026-12-26 本机补验分别保留，详见第 7 节。

## 1. 本阶段交付内容

1. **图片加载修复**：全站图片 URL 归一化 + 统一 `AppImage` 失败重试与内置占位；默认头像不再依赖外网；修复空值、重复 `param`、http 老图床、隐藏容器懒加载与封面预热异常。
2. **登录页仅保留扫码**：删除手机号/邮箱/密码 UI 与入口；网易云网页扫码链路原样保留；增加过期/断网提示与幂等重试。
3. **多平台内置骨架（不可见）**：主进程 provider 注册表、会话存储、HTTP 客户端、IPC 契约、健康检查；渲染层 `activeSource`/capabilities/门面；`ProviderSwitcher` 组件已建但不挂载。P0 不含 QQ/酷狗业务代码。
4. **验证资产**：图片单测、provider 冒烟、脱敏检查、图片取证脚本；需求/架构/产品/任务卡/QA 文档全部落盘。

## 2. 每批修改：文件、目的、需验证行为

### A. 图片基础与核心组件

- 新增 `src/utils/imageUrl.js`：统一 https/协议相对/空值/重复尺寸参数处理；支持 MV `height` 保持 464y260；提供 3 类内联 SVG 占位。
- 新增 `src/components/AppImage.vue`：归一化 → 失败去参重试 1 次 → 占位；不写缓存、不死循环；`lazy/eager` 可控。
- 新增 `tests/imageUrl.test.mjs`、`scripts/diag-image-urls.mjs`：55 条断言与真实 CDN 抽样取证。
- 修改 `Cover.vue`：新增 `size` prop（默认 0），主图/阴影同尺寸；详情页 1024 不被覆盖。
- 修改 `CoverRow.vue`：网格统一传 512，删除硬编码默认图；验证网格缩略图而非全尺寸原图。
- 修改 `TrackListItem.vue`、`TrackList.vue`、`ModalAddTrackToPlaylist.vue`、`Navbar.vue`：曲目/右键/弹层/头像统一回退；验证截图中的曲目裂图与右上角头像裂图消失。

### B. 播放器、卡片与歌词

- 修改 `Player.vue`、`FMCard.vue`、`DailyTracksCard.vue`、`MvRow.vue`、`views/lyrics.vue`：底部播放器、私人 FM、每日推荐、MV、歌词封面统一处理；隐藏预加载图用 eager；Vibrant 无封面时提前返回。
- 修改 `utils/Player.js`：系统媒体信息封面归一化并补 `al?.picUrl` 容错；验证系统媒体封面与播放行为不变。
- 验证重点：播放/切歌/私人 FM/歌词同步/封面取色/MV 16:9 显示不回归。

### C. 页面与工具

- 修改 `utils/filters.js`：`resizeImage` 改为统一归一化，保留原过滤器签名。
- 修改 `utils/db.js`：封面预热归一化并捕获失败；Dexie 表结构、缓存 key、歌曲缓存流程未改。
- 修改 `views/{playlist,artist,artistMV,library,loginUsername,settings}.vue`：头像/页头图/MV 图迁移；`album.vue` 无需改（由 Cover 统一收口）。
- 验证重点：音乐库、歌单、歌手、设置页头像正常；无新设置项；缓存与收藏流程不回归。

### D. 登录页

- 修改 `views/loginAccount.vue`（491→230 行）：仅保留扫码；新增 `qrState`/失败计数/防连点与「重新获取二维码」；二维码容器常显 240px。
- 未改 `api/auth.js`、`utils/auth.js`、`request.js`、路由。
- 验证重点：默认二维码、801/802/803、800 自动刷新、断网恢复、关闭不写凭据、成功进入音乐库、登录设备管理前后对照。

### E. 多平台骨架

- 新增 `electron/providers/{types,sessionStore,httpClient,registry,ipc}.js` 与 `netease/index.js`：冻结 10 个错误码、action 白名单、参数校验、会话隔离、脱敏、健康检查。
- 修改 `background.js`：仅新增 `GET /providers/health` 与 provider IPC 注册。
- 新增 `services/music/{index,remote,capabilities}.js`：渲染层合并登录态（网易云仍由 `utils/auth.js` 判定）、非 Electron 安全降级。
- 修改 `store/initLocalStorage.js`：仅新增 `enabledSources:['netease']` 与 `activeSource:'netease'`。
- 新增 `components/ProviderSwitcher.vue`：P0 不挂载，单平台时不渲染。
- 新增 `scripts/{provider-smoke,check-redaction}.mjs`：45 条契约断言与日志脱敏检查。
- 验证重点：启动不受 provider 影响；health 不含伪造网易云 loggedIn；无平台入口/路由/设置项泄漏到 UI。

## 3. 首次集成复核结论（历史记录）

- 实际通过：图片单测 **55/55**、provider 冒烟 **45/45**、独立边界断言 **10/10**、20 个 Vue script 语法检查 **20/20**、脱敏检查 PASS。
- 基线 diff：23 个既有源码文件按预期修改；冻结区（请求、鉴权、API、路由、Vuex 核心、原 IPC、package.json）全部未改。
- 复核中修复：3 处模板可选链（构建风险）、MV 比例回归、redact 字符串失效、网格全尺寸图流量回归。
- 详细证据见 `deliverables/05-qa-report.md`。

## 4. 首次复核时尚未通过的发布门禁（历史记录，最新状态见第 7 节）

建议使用 **Node 16 + Yarn 1**（项目 `.nvmrc` 为 14、CI 为 16；不要直接用当前 Node 22 作为验收环境）：

```bash
cd /Users/kbdz/Documents/YepMusicPlayer
yarn install
cp .env.example .env
yarn lint
yarn electron:serve
# 应用启动后另开终端：
curl -s http://127.0.0.1:27232/providers/health
# 通过后再打包：
yarn electron:build-mac
```

真机必须核对：
1. 音乐库“我喜欢的音乐”曲目封面、右上角头像不再裂图；断网显示内置占位而非破图图标。
2. 网格封面请求为 `param=512y512`，详情页保持 `param=1024y1024`，MV 为 `param=464y260`。
3. 登录页只有二维码；扫码成功进入音乐库；重启仍登录；过期/断网可恢复。
4. 登录前后网易云 App「登录设备管理」无新增设备、原设备不掉线（需用户提供对照截图）。
5. 搜索、歌单/专辑/歌手、播放/切歌/队列、歌词、每日推荐、收藏、设置持久化全部回归。
6. P0 不出现平台切换入口；`/providers/health` 仅返回 netease 且 `session.known=false`。

## 5. 已知非阻塞遗留（未扩大 P0 范围）

- `src/electron/ipcMain.js` Discord RPC 仍有 `track.al.picUrl` 裸访问；该文件属本轮冻结区，未改，建议 P1 单列小修复。
- `src/utils/staticData.js` 首页业务数据包含网易云外链封面，非默认占位，保留。
- `loginAccount.vue` 的 `handleLoginResponse` else 分支仍保留旧“账号或密码错误”文案（扫码 803 强制 code=200，正常不可达）；`isElectron` computed 暂留未用。
- 工作区尚未初始化 Git；基线 tarball 在 `/tmp`，不作为长期备份。建议环境恢复后先初始化 Git 并提交基线/当前 P0 两个节点。

## 6. P1 入口（按用户最新决定）

用户已明确决定启动 P1，主理人据此调整为“P1 启动，P0 未验项作为遗留后补”。该决定不改变 P0 验收事实：完整真机发布门禁仍未闭环，本说明不写成 100% 通过或完整可发布。P1 技术范围仍按既定架构评审推进，不借 P1 名义补写或扩大 P0 通过证据。

## 7. 2026-12-26 本机补验与最终交付状态

### 7.1 环境、lint、复验与最终新增修复

- 非全局临时 **Node 16.20.2 + Yarn 1.22.22** 执行 `yarn install --frozen-lockfile` 成功，耗时 **352.96s**；已有 `.env` 未改。Node 16 仅用于构建/lint/启动。
- Node 16 不支持 `--experimental-default-type=module`：开发复验使用 **Node 20.19.0**，QA 独立复验使用 **Node 22.23.4**；不得混写。
- `package.json` 仅改 `scripts.lint` 为 `vue-cli-service lint --ext .js,.vue,.mjs`。默认 `yarn lint` 与 `yarn lint --no-fix` 均退出 **0**，为 **0 error、6 个基线 warnings**；`yarn.lock`、`vue.config.js` 未变。
- 9 个 P0 文件及 `tests/imageUrl.test.mjs` 仅 Prettier 格式化；`src/background.js` second-instance 回调与 `src/electron/ipcMain.js` removeProxy 回调改无参，`src/electron/services.js` 删除未使用 `checkAuthToken` import，均为无语义清理。
- `src/electron/providers/sessionStore.js` 一处与 `httpClient.js` 两处 `??` 改显式 null/undefined 三元，保持 0/false/空串语义，修复 webpack 4 主进程解析。
- 最终新增修复范围只包含：lint script、上述 3 个基线文件无语义清理、provider/music/imageUrl/test 格式化、sessionStore/httpClient 共 3 处空值兼容；无其他最终业务改动。
- 开发复验（Node 20.19.0）与 QA 独立复验（Node 22.23.4）均为图片 **55/55**、provider **45/45**、脱敏 **PASS**；独立 code review 确认契约、断言、导出未变。

### 7.2 electron:serve、health 与打包门禁

- 首次 `electron:serve` 因 `??` 主进程编译失败；后续 Electron API 异常共同根因为继承 `ELECTRON_RUN_AS_NODE=1`。曾试改 createProtocol deep import，根因明确后已撤回；`src/background.js` MD5 已回至已评审版本 `cd6df29810550b8d8578dce73f52e641`，deep import 不属于最终改动。
- WorkBuddy 内 GUI 受 Seatbelt 限制，失败记录保留。最终由用户在本机 macOS 终端使用 Node 16/Yarn 1 并移除 `ELECTRON_RUN_AS_NODE` 启动成功。
- 登录前、扫码后、重启后 `/providers/health` 均为 **HTTP 200**，响应原文均为：

```json
{"ok":true,"data":[{"id":"netease","name":"网易云音乐","available":true,"session":{"known":false}}]}
```

仅 netease、`session.known=false`、无 `loggedIn`。
- 额外 `electron:build --skipElectronBuild` 退出 **1**：safe-delete shim 拒绝清理 `dist_electron/bundled/css`（EISDIR），尚未进入 webpack；未删除或绕过，不记为构建通过。`electron:build-mac` 未执行，无打包产物验收结论。

### 7.3 精简高风险回归证据

| 证据/执行者 | 实际结果 |
|---|---|
| QA 独立 Node 22.23.4 复验 | 图片 55/55、provider 45/45、脱敏 PASS |
| 登录前/扫码后/重启后 health | 三次均 HTTP 200，精确满足上述契约 |
| `/tmp/ypm-qa-electron.png` | 首页可见 15 张封面无裂图 |
| `/tmp/ypm-qa-post-login.png` | 惜116音乐库、真实头像；我喜欢 37 首，可见 12 张曲目封面 + 3 张歌单封面无裂图 |
| `/Users/kbdz/.workbuddy/clipboard-images/clipboard-2026-12-26T05-34-17-259Z-d033efc3.jpg` | 头像菜单仅设置/登出/GitHub，无平台入口 |
| `/Users/kbdz/.workbuddy/clipboard-images/clipboard-2026-12-26T05-37-45-198Z-ea89c115.jpg` | CK_list 631 首，大封面、6 张可见曲目封面、底部 One Call Away 封面与播放中状态正常 |
| `/tmp/ypm-qa-settings-restart.png` | 设置页可见基线项，可见区域无新增 provider 切换/平台登录行；未入镜区域不结论，既有 UNM/Joox/QQ cookie 非 P0 新增 |
| `/tmp/ypm-qa-daily-fm.png`，主理人 Computer Use | 每日推荐与私人 FM 均实际播放并切下一首，封面/曲目/暂停状态正常；不冒称 QA 独立 GUI，封面取色与预热 Network 未验 |

用户确认：单曲音频、下一首、歌词同步、进度拖动后音频歌词跟随、队列当前歌曲与顺序、收藏/取消后恢复、外观设置重启保持且已改回、重启仍登录。用户陈述网易云 App 登录设备管理前后数量无变化；无 App 前后原始截图，LOG-08 只记用户证言，证据未闭环。

### 7.4 未闭环发布门禁

1. 801/802/803 过程及 5 秒计时、800、扫码轮询断网、关闭二维码不写凭据、防连点单轮询、退出登录。
2. 设备管理原始对照截图。
3. 断网图片（用户明确跳过；`/tmp/ypm-qa-offline.png` 与 online_restored 仅材料，不作通过证据）、403/404/超时/非图片及失败不缓存真机路径。
4. 搜索/专辑/歌手；播放全部/暂停/上一首/队列增删清空。
5. 完整 7 处图片抽样、歌词封面背景、MV。
6. 完整 Network 参数：512/1024/464、https、无重复 param、头像零外链。
7. 全站全路由平台不可见。
8. `electron:build-mac` 与打包产物。

### 7.5 当前交付判定

> 精简高风险回归已按用户确认范围收口：electron:serve 编译/lint、自动契约/脱敏、health 登录前后及重启后、部分真实页面截图，以及 Computer Use 实测每日推荐和私人 FM 播放/切下一首均取得正常证据；核心播放、进度、队列可见行为、收藏恢复、设置与登录持久化另有用户确认。已执行范围未发现新增阻塞缺陷，但不等于 P0 完整真机验收通过。完整发布门禁未闭环；P1 已按用户最新决定启动，P0 未验项作为遗留后补。

详细验证记录见 `deliverables/05-qa-report.md` 第 8 节。
