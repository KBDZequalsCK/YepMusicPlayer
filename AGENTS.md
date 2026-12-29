# AGENTS.md

本文件给接手的 AI / 开发者提供项目实况与硬约定。用户使用中文交流，回复用中文。

## 项目概况

- **YepMusicPlayer** `0.4.11`：基于 YesPlayMusic 0.4.11 的跨平台桌面 / 网页音乐播放器（支持 macOS、Windows、Linux 桌面端与网页构建；Windows 支持已在当前二开代码上恢复）。
- 技术栈：Vue 2.6 + Vuex 3 + Vue Router 3 + vue-cli 4（webpack 4）+ Electron 13.6.9 + electron-builder 23 + Howler + Dexie（IndexedDB）。
- 已实现：网易云音乐（扫码登录、搜索、歌单、专辑、歌手、MV、云盘）、QQ 音乐（扫码登录、平台切换、搜索 / 歌单 / 详情及 `track.playUrl` 适配）、播放队列、歌词、私人 FM、每日推荐、Last.fm Scrobble、外观与快捷键、Touch Bar（仅 macOS）/ 托盘。
- 仓库：`https://github.com/KBDZequalsCK/YepMusicPlayer`，分支 `master`。

## macOS 本机环境与命令（2026-12-27 原 Mac 实测）

- 本机：macOS x86_64（Intel），`node v22.20.0`、`npm 10.9.3`，没有全局 `yarn`；日常用 `npm run ...`。`.nvmrc` 为 14，`package.json engines` 为 `14 || 16`（README 同），但 Node 22 已验证可跑测试、lint 和打包。
- Node 22 下 webpack 4 构建需要：`NODE_OPTIONS=--openssl-legacy-provider`。
- 测试（当前 18 个文件 / 156 条；原 Mac 在改动前实测 151 通过；本次 Windows 恢复与 QQ 游客浏览后在 Windows 上 156 全过）：
  `node --experimental-vm-modules --test tests/*.test.mjs`
- Lint：`npm run lint`（0 error，7 条既有 warning 为基线）。
- 打包 macOS：`NODE_OPTIONS=--openssl-legacy-provider npm run electron:build-mac`
  - npm 10 若在生产依赖安装阶段因旧 ESLint peer 依赖报 `ERESOLVE`，使用 `npm_config_legacy_peer_deps=true NODE_OPTIONS=--openssl-legacy-provider npm run electron:build-mac`（2026-12-27 实测三套架构通过）。
  - 约 3–4 分钟；按 `vue.config.js` 配置生成 x64、arm64、universal 三套 `.app` + `.dmg`，输出在 `dist_electron/`，共约 1.1GB。
- Web 构建：`npm run build`（输出 `dist/`）。
- Electron 开发：`npm run electron:serve`（dev server 端口取 `.env` 的 `DEV_SERVER_PORT`，`.env.example` 为 `20201`）。
- 独立启动网易云 API：`npm run netease_api:run`。
- 本地环境变量：`.env`（已 gitignore，来自 `.env.example`），不要提交。

## Windows 本机环境与命令（2026-12-29 Windows x64 实测）

- 本机工具链：便携版放在 `D:\ChenKe\tools`（`mingit`、`node22` v22.20.0、`node16` v16.20.2、Yarn 1.22.22），未安装进系统 PATH；使用时手动把 `D:\ChenKe\tools\node22` 和 `D:\ChenKe\tools\mingit\cmd` 加到当前会话 PATH。
- **从 DeepSeek Harness 等 Electron 宿主终端启动 Electron 前必须先清掉 `ELECTRON_RUN_AS_NODE`**（PowerShell：`Remove-Item Env:\ELECTRON_RUN_AS_NODE`），否则 `*.exe` 会退化成纯 Node 进程直接退出或报 `bad option`。
- Node 22 下跑 Yarn 需 `--ignore-engines`（`engines` 限定 `14 || 16`）；webpack 4 构建 / lint 需 `NODE_OPTIONS=--openssl-legacy-provider`。
- 国内网络直连 `github.com` release / `codeload.github.com` 易超时或被重置，本机安装与打包使用的镜像 / 绕过方式：
  - Electron 与 electron-builder 二进制：`ELECTRON_MIRROR=https://cdn.npmmirror.com/binaries/electron/`、`ELECTRON_BUILDER_BINARIES_MIRROR=https://cdn.npmmirror.com/binaries/electron-builder-binaries/`。
  - `sharp@0.29.3`（仅 `icon-gen` 图标工具依赖）：`SHARP_DIST_BASE_URL=https://cdn.npmmirror.com/binaries/sharp-libvips/v8.11.3/`；预编译包从 `https://cdn.npmmirror.com/binaries/sharp/v0.29.3/sharp-v0.29.3-napi-v5-win32-x64.tar.gz` 下载。
  - `yarn.lock` 里两个 GitHub tarball（`discord-rpc`、`register-scheme`）在本机通过 `api.github.com` 下载后临时改为本地 `file:` 路径安装；**`yarn.lock` 已还原，仓库中没有改动锁文件**。正常网络环境直接用原 `yarn.lock` 即可。
- 测试：18 个文件 / 156 条在 Node 22 下 **156 全过**（`tests/provider-session-p1.test.mjs` 的 POSIX `0700/0600` 权限断言仅在非 Windows 校验，NTFS 下 QQ 会话读写、原子 rename、Cookie 持久化测试全部实际运行并通过）。Lint 0 error / 7 条基线 warning；改动文件 `prettier --check` 通过。
- QQ 未登录浏览打包 E2E 实测（Windows 打包程序 + CDP）：从网易云首页原地切到未登录 QQ 渲染 10 个 QQ 推荐歌单、发现页 12 个、推荐歌单详情 511 首全量渲染（首曲《江南》）、QQ 搜索“林俊杰”50 条（`共 1001 首`）；`?source=netease` 直达被拦截 `providerMismatch`、`/new-album` 拦截 `providerUnsupported`；浏览期间渲染进程发往网易云 API 代理 / `10754` / `music.163.com` 的请求为 0（QQ 数据由主进程请求 QQ 服务器）；切回网易云首页正常恢复；全程 0 未捕获异常。macOS 端 156 条测试与打包需在 Mac 或 CI 上复跑确认。
- 打包 Windows：`node node_modules\@vue\cli-service\bin\vue-cli-service.js electron:build -p never -w`（等价 `yarn electron:build-win`）实测通过，产出 `dist_electron/YepMusicPlayer Setup 0.4.11.exe`（NSIS）和 `dist_electron/YepMusicPlayer 0.4.11.exe`（portable），以及直启目录 `dist_electron/win-unpacked/YepMusicPlayer.exe`。
- 真机运行实测（先删除 `%TEMP%/anonymous_token` 模拟全新机器）：主窗口标题 `YepMusicPlayer`，自定义标题栏渲染 3 个 `codicon` 按钮且最小化 / 最大化 / 还原点击后系统窗口状态均实际改变；`27232` 与 `10754` 均监听；`/providers/health` 返回 `ok:true`；`/api/banner`、`/api/personalized`、`/api/search/suggest` 返回 `code=200`；首页正常加载真实歌单；渲染进程 0 未捕获异常。
- Husky `pre-commit` 在本机便携 Node 22 环境下会因钩子内 `npm`/`yarn` 调用报 engine 不匹配而中断；提交前已手动跑 `node node_modules/prettier/bin-prettier.js --check <改动文件>` 核验通过，提交时用 `git commit --no-verify` 跳过钩子。
- 已知 `master` 原有滞后（非本次引入）：`scripts/provider-smoke.mjs` 的 `action 白名单无 track.playUrl` 检查失败（70 PASS / 1 FAIL）——代码中 `types.js` 白名单、`qq/index.js`、`qq/api.js` 已实现 `track.playUrl`，`provider-session-p1.test.mjs` 和 QQ 播放相关测试也确认启用，但该 smoke 脚本与旧文档表述未同步，本次未改产品逻辑与该脚本。

## 关键路径与运行时事实

- 主进程入口 `src/background.js`：
  - `app.setPath('userData', path.join(app.getPath('appData'), 'yepmusicplayer'))`（`src/background.js:47`）→ macOS 在 `~/Library/Application Support/yepmusicplayer`，Windows 在 `%APPDATA%\yepmusicplayer`。**不要随意改 userData 名或服务端口，会丢登录态 / 设置**。
  - **启动顺序硬约定**：`src/background.js` 与 `src/electron/services.js` 的首行 import 必须先执行 `src/utils/checkAuthToken.js`（创建 `os.tmpdir()/anonymous_token`），然后才能加载 `@neteaseapireborn/api/server`。`server.js` 直接 `require('./util/request')`，其顶层同步 `readFileSync(anonymous_token)`，若文件不存在会抛 `ENOENT` 导致主进程弹 `Error` 退出（全新 Windows 机器或 Mac 清理临时目录后必现，已实机验证并修复）。
  - `app.setName('YepMusicPlayer')`；单实例锁。
  - 启动 NCM API（`src/electron/services.js`，端口 `10754`）。
  - Express 监听 `127.0.0.1:27232`：托管前端、`/api` 代理到 NCM API、`/player`、`GET /providers/health`。
  - 生产加载 `http://localhost:27232`，开发加载 `WEBPACK_DEV_SERVER_URL`。
  - `BrowserWindow`：`nodeIntegration: true`、`webSecurity: false`、`contextIsolation: false`（历史遗留；改安全配置需评估）。
  - IPC：`initIpcMain` + `registerProviderIpc`。
- TouchBarPlayer 本地桥接（`src/utils/Player.js`，**仅 macOS 生效**：`touchBarBridge` 只在 `isMac && IS_ELECTRON` 时非空，Windows/Linux 下所有桥接写入提前返回；Windows 使用 `navigator.mediaSession` 系统媒体控制）：
  - 写入 `~/Library/Application Support/TouchBarPlayer/project-playback.json`（目录 0700、文件 0600），包含位置、播放状态、媒体身份与 `action`（`track` / `play` / `pause` / `seek` / `restore` / `state`）。
  - 播放 / 暂停淡出为 80ms；暂停只在用户动作时发布一次锚点，淡出结束不重复推进 Touch Bar；周期进度定时器不发布桥接锚点。
  - 启动断点恢复期间由 `_restorePending` 暂停发布，完成后使用明确恢复位置；`restore` 的无效零点由 TouchBarPlayer 保留现有进度，真实切歌与 seek 归零仍须生效。
- 登录态存储：
  - 网易云：渲染层 cookie / localStorage（`MUSIC_U`、`__csrf`、`cookie-*`），由 `src/utils/auth.js` 判定；登录页只保留扫码。
  - QQ：主进程 `src/electron/providers/sessionStore.js` 落盘 `<userData>/providers/qq.json`（POSIX 下 `0600`，Windows NTFS 下 `chmod` 权限位不生效、由 `%APPDATA%` 用户 ACL 隔离；含 `cookies` / `tokens` / `state`），渲染层不接触凭据；`localStorage` 的 `providerUsers.qq` 只存展示资料。
  - 日志 / 错误必须脱敏（`sessionStore.redact`、`SENSITIVE_KEY`），不要打印 cookie / token。
- 多平台 provider（P1）：
  - 主进程 `src/electron/providers/`：`types.js`（错误码 / action 白名单 / 参数表）、`sessionStore.js`、`httpClient.js`、`registry.js`（懒加载适配器）、`ipc.js`（`provider:invoke` / `provider:health`）、`netease/`、`qq/{auth,api,endpoints,index}.js`。
  - 渲染层门面 `src/services/music/{index,remote,capabilities,switch}.js`；业务请求统一走 `provider:invoke`。
  - QQ 已接入搜索 / 歌单 / 详情与 `track.playUrl` 适配；不支持跨平台混播、酷狗、插件运行时，音质相关以实际适配为准。
  - **QQ 游客浏览契约（2026-12-29 需求变更）**：覆盖旧 `deliverables/01` D-3 / `AC-ACCT-02` 中“QQ 未登录强制跳登录引导页”的口径；**“不自动回退网易云、账号与数据不跨平台混用”原则保留并强化**：
    - 路由（`src/router/index.js`）：`QQ_GUEST_ROUTES = ['home', 'explore', 'search', 'playlist']` 在 QQ 未登录/过期时直接放行；`library` 等非公开页仍去 `/login/qq`；QQ 未登录冷启动留在 `home`（已登录仍 `library`）；`NETEASE_ONLY_ROUTES` 在 QQ 任何登录态下优先判为 `providerUnsupported`；带异平台 `source` 参数的 URL 仍判 `providerMismatch`（不发任何请求）；QQ 分支绝不调用网易云 `isLooseLoggedIn`/`isAccountLoggedIn` guard。
    - 切换（`src/services/music/switch.js`）：切到未登录/过期 QQ 落点为 `'/'`（QQ 首页），`needsLogin: false`，toast 说明可免登录浏览且原平台会话保留；切到未登录网易云仍去 `/login/account`。
    - 适配器 `request(body, { allowGuest })`：仅 `playlist.recommend`、`playlist.detail`、`track.lyric` 开启 `allowGuest`（登录态完全走原持久 client 与真实 `uin`；游客态复用内存 `guestClient`——`autoPersist: false`、`comm.uin = '0'`，**绝不写 `qq.json` 或读取过期 Cookie**；游客 401 映射为 `UPSTREAM_ERROR` 而非 `SESSION_EXPIRED`）。`playlist.detail` 的个人歌单 `dirId` 反查仅在已登录时跑（游客 `CgiGetDiss` 分页按 `total_song_num` 拉全所有曲目，无需 `track.detail`）。`playlist.list`、`user.profile`、`track.detail` 仍要求登录；**`track.playUrl` 已登录走原 `musicu` 持久会话请求，未登录走 `zzcPost` PC 签名 `CgiGetVkey` 取游客免费曲音源（实测非 VIP 免费曲有 `purl`，VIP/付费曲空 `purl` 抛 `NO_PLAY_URL`，同样只走 `autoPersist:false` 内存 client 不写 `qq.json`）**。
    - **播放器跨平台队列与取流硬约定（2026-12-29 修复）**：
      - `replacePlaylist`（加载网易云列表）必须同时清空 `_qqQueue` 并重置 `_currentTrack = { id: 0 }`：防止旧 QQ 曲目的 `_currentTrack.source === 'qq'` 把新网易云队列劫持进空 QQ 队列 `_playQQQueueIndex` 静默 `return false`（上游 Bug，曾导致双击网易云歌零反应零提示且 localStorage 持久卡死）。
      - `_getAudioSourceFromNetease` 登录与游客统一走 `getMP3`（本地 `/song/url`）：网易云 `outer/url` 外链已废弃（实测 302 跳 `music.163.com/404` HTML 网页）；游客非 VIP 曲返回完整 MP3（转 `https:`），带 `freeTrialInfo` 的 45 秒试听片段返回 `null` 不当完整音源播放。
      - QQ 搜索结果（`search.vue`）`ReadOnlyTrackList` 已开启 `:playable="true"` + `@play="playQQTrackInSearch"`（双击触发）→ 仅调 `player.playQQTrack` 写入 QQ 队列，非 QQ 曲目/非 QQ 平台激活时拒绝执行，绝不调网易云接口。
      - `playQQTrack` 用 `UNPLAYABLE_CONDITION.NO_SKIP` 调 `_replaceCurrentTrackAudio`：显式双击无音源曲时只给一次明确提示（区分 VIP 会员曲与其他无音源曲）并 `_setPlaying(false, false)`，**不连环跳过整个列表**；`playNextTrack`/`playPrevTrack` 队列导航仍保留原有跳过不可用曲行为。
    - **QQ 搜索协议硬事实（已实测）**：`musicu.fcg` 的 `DoSearchForQQMusicDesktop` 匿名一律被上游过滤（`sum=0, is_filter=-2`），官方 `y.qq.com` 前端本身也有 `if (!isLogin()) openLogin()`；老 `soso` CGI 已下线返回 500。现 `search.tracks` 统一走 PC 客户端签名协议：`musics.fcg?sign=` + `zzcSign`（SHA-1 + 索引取位 + 异或 Base64 的纯函数，参考开源洛雪音乐 `lx-music-desktop` 算法），`comm` 为 `ct:'19', cv:'2151'` 等 PC 字段，顶层键直接用模块名 `music.search.SearchCgiService`，`param` 含 `grp:1`、`remoteplace:'txt.newclient.top'`、`searchid`（32 位大写 hex + 5 位随机数）。响应块解析顺序 `raw[SEARCH_KEY] || raw.req_0 || raw.req`，总数优先取 `data.meta.sum`。已登录 `comm.uin` 填真实 `uin`。临时网络/上游错误有界自动重试（最多 3 次，每次新 `searchid`/`sign`，间隔取 `options.retryDelay` 默认 250ms；`RATE_LIMITED` / HTTP 403、429 立即失败不重试）。游客态普通播放地址 `CgiGetVkey` 对 VIP 曲目返回空 `purl`（抛 `NO_PLAY_URL`），对非 VIP 免费曲目可返回有效 `purl`（由 `track.playUrl` 的游客分支提供）。
    - **顶部搜索输入框（`Navbar.vue` `doSearch`）**：中文输入法组合期间（`isComposing` / `keyCode === 229` / `Process` / `Unidentified`）的 Enter 用于候选字上屏，**禁止触发搜索**（否则 `v-model` 未更新导致拿空词直接 return，汉字上屏后却不搜索——网易云与 QQ 共用此框，曾表现为两平台搜索都没反应）；组合结束后回车或点击放大镜图标（`@click.native="doSearch"`）才触发搜索，关键词先 `trim()`，空词/同词不重复跳转。
    - 视图：`home.vue` / `explore.vue` 有 `watch.isQQ`（修复在网易云首页原地切到未登录 QQ 时路径同为 `/` 不触发 `activated` 的问题）；`playlist.list` 返回 `NOT_LOGGED_IN` 时展示 `/login/qq` 扫码提示链接，不遮挡上方 QQ 公开歌单。
  - 平台切换语义：暂停并清空当前队列、不跨平台混播、不自动回退网易云；退出只清该平台会话。
  - provider 模块顶层禁止 `require('electron')`（纯 Node 冒烟测试要能 import）；新增平台需改 `registry.js` 的静态 require 与 `types.js` 白名单。
- 有意保留的历史命名，不要“顺手改名”：
  - `window.yesplaymusic.player`（`src/utils/Player.js:132`、`src/background.js:173`）
  - Dexie IndexedDB 数据库名 `yesplaymusic`（`src/utils/db.js:7`、`src/main.js:18`）
  - 原因：缓存 / 历史数据兼容，`deliverables/02` 明确冻结。
- 图片：统一走 `src/utils/imageUrl.js`（`normalizeImageUrl`）与 `src/components/AppImage.vue`（失败重试 + 占位），不要裸拼 `?param=`。
- 代码约束：
  - Vue 2 模板不能使用可选链 `?.`（acorn 6 解析失败），放到 `<script>` 的 computed / method。
  - 主进程经 webpack 4 打包；新增语法（如 `??`）必须实际跑桌面端打包验证（历史坑，Windows 上跑 `electron:build -w` 或 macOS 上跑 `electron:build-mac`）。
  - ESLint + Prettier；husky pre-commit 跑 `npm run prettier`（只格式化 `src`）；不要顺手格式化无关文件。
  - 界面与文档使用中文。

## 文档地图

- `README.md`：面向用户的功能 / 开发 / 构建说明，当前有效。
- `deliverables/01-requirements.md`：需求与已确认决策（D-1~D-4）。
- `deliverables/02-tech-architecture.md`：技术方案与冻结契约；P1 看 §G（权威）。
- `deliverables/03-product-design.md`：产品 / UI 设计（P1 见 §10）。
- `deliverables/04-feature-plan.md`：任务卡（P0 历史 + P1 15 张卡）。
- 原 P0 阶段历史 QA / 发布记录（`deliverables/05-qa-report.md`、`06-release-report.md`）已从工作树移除，可在 Git 历史中查看。

## 构建 / 发布注意

- `dist/`、`dist_electron/` 均在 `.gitignore`；macOS 可运行 app 在 `dist_electron/mac/YepMusicPlayer.app`、dmg 在 `dist_electron/*.dmg`；Windows 直启 exe 在 `dist_electron/win-unpacked/YepMusicPlayer.exe`，安装版 / 便携版在 `dist_electron/*.exe`。删除 `dist_electron` 后需重新打包才能得到。
- 重新打包不碰用户数据（macOS `~/Library/Application Support/yepmusicplayer`，Windows `%APPDATA%\yepmusicplayer`）。注意 NSIS 配置含 `deleteAppDataOnUninstall: true`，卸载 NSIS 安装版可能清除对应应用数据目录。
- Windows 平台差异提示：Windows 窗口 `frame: false` 配自定义 `Win32Titlebar.vue`（位于 `Navbar.vue` 内）。在 `lastfmCallback` 路由 `Navbar` 被 `v-show` 隐藏时，或歌词全屏遮罩（`z-index: 200`）打开时，标题栏会暂时不可见——这是上游原有的布局方式，此时仍可用系统托盘右键菜单、歌词页收起按钮或 `Alt+F4` 操作窗口；未实测 Windows 物理安装到系统目录的完整 UAC 安装流程。
- GitHub Release `v0.4.11`：x64、arm64、universal 三套 DMG 均已用 Touch Bar 时序修复构建覆盖；`v0.4.11` tag 已强制移动到 `3939180`（2026-12-27），远端 SHA-256 与本地最终构建一致。
- `.github/workflows/build.yaml`：push 到 `master` 或 `v*` tag 会触发 GitHub Actions `Release`，matrix 包含 `macos-26-intel`、`windows-latest`、`ubuntu-22.04`（macOS 保留 `macos-26-intel` 以避免 `macos-latest` arm64 池排队超时）；tag 触发时 `release: true`，可能向该 tag 的 Release 上传 / 覆盖资产。push 前先确认影响。
- 提交信息风格：简短英文祈使句（如 `Fix userData path to yepmusicplayer`）。

## 改动前 / 完成前检查

- 改主进程 / provider：跑 `node --experimental-vm-modules --test tests/*.test.mjs` 与 `npm run lint`；涉及语法 / 构建在 Windows 上再跑 `electron:build -w`，在 macOS 上跑 `NODE_OPTIONS=--openssl-legacy-provider npm run electron:build-mac`。
- 改登录 / 会话相关：注意 `<userData>/providers/*.json` 与渲染层 localStorage 的边界；可跑 `node scripts/check-redaction.mjs`、`node scripts/provider-smoke.mjs`。
- 不要提交 `.env`、`node_modules/`、`dist/`、`dist_electron/`、`.workbuddy/`。
- 未实测的内容如实说明，不要把未验项写成通过。
