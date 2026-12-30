# AGENTS.md

本文件给接手的 AI / 开发者提供项目实况与硬约定。用户使用中文交流，回复用中文。

## 项目概况

- **YepMusicPlayer** `0.4.12`（2026-12-30 起 `package.json` 版本升至 `0.4.12` 用于发新版 Release）：基于 YesPlayMusic 0.4.11 的跨平台桌面 / 网页音乐播放器（支持 macOS、Windows、Linux 桌面端与网页构建；Windows 支持已在当前二开代码上恢复）。
- 技术栈：Vue 2.6 + Vuex 3 + Vue Router 3 + vue-cli 4（webpack 4）+ Electron 13.6.9 + electron-builder 23 + Howler + Dexie（IndexedDB）。
- 已实现：网易云音乐（扫码登录、搜索、歌单、专辑、歌手、MV、云盘）、QQ 音乐（扫码登录、游客浏览、平台切换、搜索 / 歌单 / 详情、`track.playUrl` 播放、登录后喜欢与收藏到自建歌单）；网易云与 QQ 歌曲均支持喜欢/取消喜欢、收藏到歌单、加入当前播放列表与下一首播放（队列严格按平台隔离）；歌词、私人 FM、每日推荐、Last.fm Scrobble、外观与快捷键、Touch Bar（仅 macOS）/ 托盘。
- 仓库：`https://github.com/KBDZequalsCK/YepMusicPlayer`，分支 `master`。
- **核心卖点功能：QQ 音乐“看广告免费听”权益曲目播放（2026-12-29 用户真机实测确认）** —— 用户在**手机 QQ 音乐 App** 看完“看广告免费听”福利广告领取权益后，本播放器登录**同一 QQ 账号**即可播放原本需要付费的歌曲。实现路径：`track.playUrl` 已登录分支走持久会话 `CgiGetVkey`（`comm.uin` 真实 uin + 持久 Cookie `qm_keyst`/`qqmusic_key`），QQ 官方接口自动返回账号已获免费听权益曲目的播放地址，无需额外参数、无需在本机看广告；未登录/无权益曲仍按 `NO_PLAY_URL` 处理，付费曲无音源 toast 已同步提示会员或手机看广告领免费听两条路径。写文档/宣传时按“官方 App 看广告得权益、本播放器复用账号权益”表述，不要写成“本播放器内嵌看广告插件”。

## macOS 本机环境与命令（2026-12-27 原 Mac 实测）

- 本机：macOS x86_64（Intel），`node v22.20.0`、`npm 10.9.3`，没有全局 `yarn`；日常用 `npm run ...`。`.nvmrc` 为 14，`package.json engines` 为 `14 || 16`（README 同），但 Node 22 已验证可跑测试、lint 和打包。
- Node 22 下 webpack 4 构建需要：`NODE_OPTIONS=--openssl-legacy-provider`。
- 测试（当前 23 个文件 / 217 条；2026-12-29 加入 QQ 喜欢/收藏、双平台队列/交互、按钮可读性与页面缓存提速测试后，macOS Intel 本机 Node 22 实测 217 全过）：
  `node --experimental-vm-modules --test tests/*.test.mjs`
- Lint：`npm run lint`（0 error，7 条既有 warning 为基线）。
- 打包 macOS：`NODE_OPTIONS=--openssl-legacy-provider npm run electron:build-mac`
  - npm 10 若在生产依赖安装阶段因旧 ESLint peer 依赖报 `ERESOLVE`，使用 `npm_config_legacy_peer_deps=true NODE_OPTIONS=--openssl-legacy-provider npm run electron:build-mac`（2026-12-27 实测三套架构通过）。
  - `vue.config.js` 当前 `arch: ['x64']`（2026-12-28 起只给本机 Intel 用），只生成 x64 的 `dist_electron/mac/YepMusicPlayer.app` 和 `*-x64.dmg`，不再默认产出 arm64 / universal；需要多架构时临时改回 `arch` 配置。改前打三套架构约 3–4 分钟、共约 1.1GB（2026-12-29 本机实测单 x64 打包约 1–2 分钟、DMG 约 87MB）。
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
- QQ 未登录浏览打包 E2E 实测（Windows 打包程序 + CDP）：从网易云首页原地切到未登录 QQ 渲染 10 个 QQ 推荐歌单、发现页 12 个、推荐歌单详情 511 首全量渲染（首曲《江南》）、QQ 搜索“林俊杰”50 条（`共 1001 首`）；`?source=netease` 直达被拦截 `providerMismatch`、`/new-album` 拦截 `providerUnsupported`；浏览期间渲染进程发往网易云 API 代理 / `10754` / `music.163.com` 的请求为 0（QQ 数据由主进程请求 QQ 服务器）；切回网易云首页正常恢复；全程 0 未捕获异常。macOS 端最新 217 条测试已于 2026-12-29 在本机复跑通过（lint 同为 0 error / 7 条基线 warning）。
- 打包 Windows：`node node_modules\@vue\cli-service\bin\vue-cli-service.js electron:build -p never -w`（等价 `yarn electron:build-win`）实测通过，产出 `dist_electron/YepMusicPlayer Setup 0.4.11.exe`（NSIS）和 `dist_electron/YepMusicPlayer 0.4.11.exe`（portable），以及直启目录 `dist_electron/win-unpacked/YepMusicPlayer.exe`。
- 真机运行实测（先删除 `%TEMP%/anonymous_token` 模拟全新机器）：主窗口标题 `YepMusicPlayer`，自定义标题栏渲染 3 个 `codicon` 按钮且最小化 / 最大化 / 还原点击后系统窗口状态均实际改变；`27232` 与 `10754` 均监听；`/providers/health` 返回 `ok:true`；`/api/banner`、`/api/personalized`、`/api/search/suggest` 返回 `code=200`；首页正常加载真实歌单；渲染进程 0 未捕获异常。
- Husky `pre-commit` 在本机便携 Node 22 环境下会因钩子内 `npm`/`yarn` 调用报 engine 不匹配而中断；提交前已手动跑 `node node_modules/prettier/bin-prettier.js --check <改动文件>` 核验通过，提交时用 `git commit --no-verify` 跳过钩子。
- `scripts/provider-smoke.mjs` 的白名单断言已于 2026-12-29 同步当前 `track.playUrl` 与 QQ 喜欢/收藏 action，本机实测 `node scripts/provider-smoke.mjs` 为 **71 PASS / 0 FAIL**，`node scripts/check-redaction.mjs` PASS。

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
    - 适配器 `request(body, { allowGuest })`：仅 `playlist.recommend`、`playlist.detail`、`track.lyric`、`track.detail` 开启 `allowGuest`（登录态完全走原持久 client 与真实 `uin`；游客态复用内存 `guestClient`——`autoPersist: false`、`comm.uin = '0'`，**绝不写 `qq.json` 或读取过期 Cookie**；游客 401 映射为 `UPSTREAM_ERROR` 而非 `SESSION_EXPIRED`）。`playlist.detail` 的个人歌单 `dirId` 反查仅在已登录时跑（游客 `CgiGetDiss` 分页按 `total_song_num` 拉全所有曲目，无需 `track.detail`）。`playlist.list`、`user.profile` 仍要求登录；**`track.playUrl` 已登录走原 `musicu` 持久会话请求，未登录走 `zzcPost` PC 签名 `CgiGetVkey` 取游客免费曲音源（实测非 VIP 免费曲有 `purl`，VIP/付费曲空 `purl` 抛 `NO_PLAY_URL`，同样只走 `autoPersist:false` 内存 client 不写 `qq.json`）**。
    - **播放器跨平台队列与取流硬约定（2026-12-29 修复）**：
      - `replacePlaylist`（加载网易云列表）必须同时清空 `_qqQueue` 并重置 `_currentTrack = { id: 0 }`：防止旧 QQ 曲目的 `_currentTrack.source === 'qq'` 把新网易云队列劫持进空 QQ 队列 `_playQQQueueIndex` 静默 `return false`（上游 Bug，曾导致双击网易云歌零反应零提示且 localStorage 持久卡死）。
      - `_getAudioSourceFromNetease` 登录与游客统一走 `getMP3`（本地 `/song/url`）：网易云 `outer/url` 外链已废弃（实测 302 跳 `music.163.com/404` HTML 网页）；游客非 VIP 曲返回完整 MP3（转 `https:`），带 `freeTrialInfo` 的 45 秒试听片段返回 `null` 不当完整音源播放。
      - QQ 搜索结果（`search.vue`）`ReadOnlyTrackList` 已开启 `:playable="true"` + `@play="playQQTrackInSearch"`（双击触发）→ 仅调 `player.playQQTrack` 写入 QQ 队列，非 QQ 曲目/非 QQ 平台激活时拒绝执行，绝不调网易云接口。
      - `playQQTrack` 用 `UNPLAYABLE_CONDITION.NO_SKIP` 调 `_replaceCurrentTrackAudio`：显式双击无音源曲时只给一次明确提示（区分 VIP 会员曲与其他无音源曲）并 `_setPlaying(false, false)`，**不连环跳过整个列表**；`playNextTrack`/`playPrevTrack` 队列导航仍保留原有跳过不可用曲行为。
    - **QQ 搜索协议硬事实（已实测）**：`musicu.fcg` 的 `DoSearchForQQMusicDesktop` 匿名一律被上游过滤（`sum=0, is_filter=-2`），官方 `y.qq.com` 前端本身也有 `if (!isLogin()) openLogin()`；老 `soso` CGI 已下线返回 500。现 `search.tracks` 统一走 PC 客户端签名协议：`musics.fcg?sign=` + `zzcSign`（SHA-1 + 索引取位 + 异或 Base64 的纯函数，参考开源洛雪音乐 `lx-music-desktop` 算法），`comm` 为 `ct:'19', cv:'2151'` 等 PC 字段，顶层键直接用模块名 `music.search.SearchCgiService`，`param` 含 `grp:1`、`remoteplace:'txt.newclient.top'`、`searchid`（32 位大写 hex + 5 位随机数）。响应块解析顺序 `raw[SEARCH_KEY] || raw.req_0 || raw.req`，总数优先取 `data.meta.sum`。已登录 `comm.uin` 填真实 `uin`。临时网络/上游错误有界自动重试（最多 3 次，每次新 `searchid`/`sign`，间隔取 `options.retryDelay` 默认 250ms；`RATE_LIMITED` / HTTP 403、429 立即失败不重试）。游客态普通播放地址 `CgiGetVkey` 对 VIP 曲目返回空 `purl`（抛 `NO_PLAY_URL`），对非 VIP 免费曲目可返回有效 `purl`（由 `track.playUrl` 的游客分支提供）。
    - **顶部搜索输入框（`Navbar.vue` `doSearch`）**：中文输入法组合期间（`isComposing` / `keyCode === 229` / `Process` / `Unidentified`）的 Enter 用于候选字上屏，**禁止触发搜索**（否则 `v-model` 未更新导致拿空词直接 return，汉字上屏后却不搜索——网易云与 QQ 共用此框，曾表现为两平台搜索都没反应）；组合结束后回车或点击放大镜图标（`@click.native="doSearch"`）才触发搜索，关键词先 `trim()`，空词/同词不重复跳转。
    - 视图：`home.vue` / `explore.vue` 有 `watch.isQQ`（修复在网易云首页原地切到未登录 QQ 时路径同为 `/` 不触发 `activated` 的问题）；`playlist.list` 返回 `NOT_LOGGED_IN` 时展示 `/login/qq` 扫码提示链接，不遮挡上方 QQ 公开歌单。
  - **双平台歌曲交互契约（2026-12-29 需求变更，覆盖旧 P1“QQ 列表无右键/禁收藏/纯只读”条款）**：网易云与 QQ 歌曲都支持喜欢/取消喜欢、收藏（添加）到歌单、加入当前播放列表与下一首播放：
    - QQ 新增 4 个 P1 action（`types.js` 白名单 + `qq/index.js` `ACTIONS`/`switch` + `capabilities.js` 三处同步）：`track.like`（`{id, like}`）、`track.likeStatus`（`{ids}`，≤100 个 songmid，返回 `{likedIds}`）、`playlist.writable`（无参，分页 `GetPlaylistByUin` 自建歌单、排除 `dirId=201`、返回 `{id, dirId, name, coverImgUrl, trackCount}` 且封面转 `https:`）、`playlist.addTrack`（`{playlistId, id}`，主进程从 `GetPlaylistByUin` 解析并校验自有 `dirId`，拒绝非本人歌单）。
    - **QQ 写协议硬事实（已用真实账号可逆往返实测入库并回读确认，已还原）**：写模块 `music.musicasset.PlaylistDetailWrite`（喜欢/取消喜欢 `dirId:201` 对应 `AddSonglist`/`DelSonglist`，加歌单 `AddSonglist`），`v_songInfo:[{songId:number, songType:0}]` 要**数字 songid 而非 songmid**；数字 songid 由主进程用 `get_song_detail_yqq` 单曲参数 `{song_mid, song_type:0}` 换 `track_info.id`（**上游批量 `param.songinfo` 参数实测返回 `req_0.code=404` 不可用**；`track.detail` 的 `trackDetail(ids)` 也已改用同一单曲参数 `{song_mid, song_type:0}` 逐 mid 请求：并发 4 路、入参顺序去重并忽略空 id、`track_info` 经 `mapTrack` 映射（`track.id` 强制取 songmid）返回 `{tracks}`，只读游客 `allowGuest:true`；部分失败跳过失败项返回成功项，全部失败抛首个映射错误，`RATE_LIMITED`/`SESSION_EXPIRED` 停止派发新请求并整体抛出）。HTTP 通道必须走 `musics.fcg?sign=`（仓库 8 位索引 `zzcSign`）+ 网页 CSRF comm（`g_tk` 取发往 `u.y.qq.com` Cookie 子集的 `skey || qqmusic_key || qm_keyst`，`g_tk_new_20200303` 取 `qqmusic_key || p_skey || skey || qm_keyst`——注意本机 `p_skey`/`skey` domain 可能是 `graph.qq.com` 不会发给 `u.y.qq.com`，必须按 URL 过滤 `jar.all()` 再算 CSRF；comm 不含 `authst`/`tmeLoginType`），**`JSON.stringify` 后的同一字符串 body 原样发送**（`Content-Type: application/x-www-form-urlencoded;charset=UTF-8`，`Referer`/`Origin` 为 `https://y.qq.com`）。三层码检查：HTTP 401→`SESSION_EXPIRED`、403/429→`RATE_LIMITED`；`code`/`block.code`/`data.retCode` 中 `1000/104400/104401`→`SESSION_EXPIRED`、`2001`→`RATE_LIMITED`、`80092`/`200105` 重复码幂等成功、`retCode` 缺失视为未确认抛 `UPSTREAM_ERROR`。未登录在创建 client 与发 HTTP 前直接抛 `NOT_LOGGED_IN`，绝不写 `qq.json`。
    - 喜欢状态与动作分流（Vuex `actions.js`）：`liked.qqSongs` 存 QQ songmid（不落 localStorage、不写 `liked.songs`），`likeQQTrack`/`checkQQLikedTracks`/`toggleTrackLike`/`likeCurrentTrack`/`openAddTrackToPlaylist` 按 `track.source` 分流；底部播放栏红心（`Player.vue`）与歌词页红心（`lyrics.vue`）和 `like` IPC（菜单/全局快捷键/托盘/Touch Bar，`ipcRenderer.js`）统一 dispatch `likeCurrentTrack`，不再把 QQ songmid 发给网易云 `/like`。网易云 `likeATrack` 已修复不检查响应 `code===200`、被拦截器吞成 `undefined` 仍翻转红心以及原地 `push` 的问题。
    - 队列方法（`Player.js`）：`addTrackToQueue(trackOrId)` 追加当前队列末尾（QQ 操作 `_qqQueue` 并同步 `_list` 镜像，网易云操作 `_list`；空队列时建立对应来源队列并起播；当前队列与曲目来源不同则拒绝并 toast，禁止跨平台混播）；`addTrackToPlayNext(trackOrId, playNow)` 对 QQ 直接插入 `_qqQueue` 的 `_qqCurrent+1`（不再用 QQ 分支不消费的 `_playNextList`）；菜单“下一首播放”必须传 `playNow=false`（曾误传 `true` 变成立即播放），对网易云维持 `_playNextList`（改为新数组整体赋值，触发 `playerProxy` 立即持久化）；历史坏方法 `appendTrack`（`this.list.append`）已改为委托 `addTrackToQueue`。QQ 播放栏/歌词页/菜单进入点用 `$store.dispatch`，不给 `Player.js` 新增 import（会撞 `provider-switch-p1.test.mjs` 的模块表）。
    - **QQ 专辑/歌手详情（2026-12-29 新增，`album.detail`/`artist.detail`）**：`music.musicalbum.AlbumInfoServer` / `music.musician.MusicianInfoServer` 走 `musicu.fcg`（含登录态）与 `musics.fcg?sign=` 都实测返回 `code=500003` / `code=2000`，**这两个模块不可用**；改用公开网页 CGI（GET，游客可读，只读、绝不写 `qq.json`）：专辑详情 `https://c.y.qq.com/v8/fcg-bin/fcg_v8_album_info_cp.fcg?albummid=<mid>&format=json`（`data.name/mid/singermid/singername/desc/company/aDate/genre/total_song_num` + `data.list[]` 的 `songmid`/`songname`/`singer[]`/`albummid`/`albumname`/`interval`/`pay`，曲目直接过既有 `mapTrack`）；歌手专辑列表 `https://c.y.qq.com/v8/fcg-bin/fcg_v8_singer_album.fcg?singermid=<mid>&format=json&num=100&begin=0`（`data.singer_name/singer_mid/total` + `data.list[]` 的 `albumMID`/`albumName`/`albumtype`/`company`/`pubTime`/`latest_song.song_count`）。**上游没有歌手热门歌曲接口**（`fcg_v8_singer_song.fcg`/`fcg_v8_singer_info.fcg` 全部 404），故歌手页只列专辑。封面/头像按图床规则拼接：专辑 `T002R500x500M000{mid}_3.jpg`、歌手 `T001R300x300M000{mid}.jpg`。契约三处同步（`types.js` 白名单 phase P1、`qq/index.js` ACTIONS、`capabilities.js`）；渲染层为 QQ 专属路由 `/qq/album/:id`、`/qq/artist/:id`（`meta.provider='qq'`，非 QQ 平台直达判 `providerMismatch`，未登录可浏览），**绝不把 QQ mid 传进网易云 API 或 Dexie 数字 key**。**取值坑**：`invokeProvider` 返回信封 `{ok, data, error}`，视图必须先判 `ok` 再取 `data`，直接用返回值会拿到空对象（曾表现为页面空标题 / 0 首）。
    - UI 入口：网易云 `TrackList.vue`/`TrackListItem.vue`（`tracklist` 类型也显示行内红心，新增行尾“更多”按钮左键打开右键菜单，菜单含下一首播放与加入当前播放列表；`ModalAddTrackToPlaylist` 兼容 `data.code`/`data.body.code` 且打开时刷新歌单；`ModalNewPlaylist` 修复 `privatePlaylist` 与小写 `afterCreateAddTrackID` 复位两个既有 bug）。QQ 交互全部内聚在 `ReadOnlyTrackList.vue` 内部（右键菜单 + 行内红心/更多按钮，`search.vue`/`playlist.vue`/`next.vue` 模板只绑 `@play` 不变）；QQ 歌单弹窗 `ModalAddTrackToQQPlaylist.vue` 全局挂在 `App.vue`（不加网易云 `isAccountLoggedIn` `v-if`，内嵌登录/过期扫码引导）。
    - **QQ 自建歌单写协议（2026-12-30 新增，已用真实账号可逆往返实测）**：`music.musicasset.PlaylistBaseWrite` 走 **`musicu.fcg` 普通通道**（`comm: {ct:24,cv:0,format:'json',g_tk,platform:'yqq',uin}`，**不是** `musics.fcg?sign=` 签名通道——签名通道对这些方法直接返回 `raw.code=2000` 被拒）：
      - 新建 `AddPlaylist` `{dirName}`（`dirDesc` 可选）→ 从 `data.result.dirId` / `data.result.tid` 取新建歌单标识（`dirId` 是服务器自增目录号，`tid` 是对外 id）。
      - 改名/改简介 `EditPlaylist` `{dirId, mask, dirNewName, dirNewDesc}`，**`mask`：1=名称、2=简介（实测 `mask=1|2` 即 3 可同时改）**；字段名是 `dirNewName`/`dirNewDesc`（不是 `dirName`/`dirDesc`，用错会返回 `code=1101` 空结果）。
      - 删歌单 `DelPlaylist` `{dirId}`。
      - 歌单内删歌 `music.musicasset.PlaylistDetailWrite` / `DelSonglist` `{dirId, tid, bFmtUtf8:true, v_songInfo:[{songId, songType:0}]}`（`dirId` 传自建歌单目录号，**不是** 201；`songId` 是数字 songid，由单曲 `get_song_detail_yqq` 换取）。
      - **所有歌单写操作必须先经 `fetchOwnedPlaylistRows()` 解析本人歌单的 `dirId`**，只能写自己账号的自建歌单，绝不能碰 `dirId=201` 的我喜欢列表、绝不能改/删他人歌单；上游普通通道返回的中文是 **GBK**，响应里的 `dirName`/`dirDesc` 不可直接透传，名称一律用自己发出的值。
      - 新增 action：`playlist.create` / `playlist.update` / `playlist.delete` / `playlist.removeTrack`（`types.js` 白名单、`qq/index.js` ACTIONS、`capabilities.js` 三处同步）。
    - **QQ 音质 TDZ 硬约束**：`_getAudioSourceFromQQ` 在启动恢复播放时于 `new Player()` 期间（`store/index.js` 初始化 `@/store` 之前）被调用，**里面严禁引用 `store`**（曾因此 `Cannot read property 'state' of undefined` 导致整个 Vue 挂不上、白屏，已实机复现并修复），音质设置从 `localStorage` 的 `settings.musicQuality` 读取。
- **QQ 音质档位（2026-12-30）**：`track.playUrl` 新增可选 `quality` 参数（`standard`/`higher`/`flac`），上游 filename 依次为 `M500{mediaMid}.mp3`、`M800{mediaMid}.mp3`、`F000{mediaMid}.flac`（flac 档位附带 M800/M500 降级链，实际可用地址以上游签发的 `purl` 为准）；渲染层把 `settings.musicQuality`（`128000`→standard、`320000`→higher、`flac`→flac）映射后传给 provider。
    - **QQ 歌词翻译（2026-12-30）**：`track.lyric` 已返回 `trans`（base64 LRC），歌词页 QQ 分支改为 `lyricParser({lrc:{lyric}, tlyric:{lyric:trans}})`，有翻译时 `lyricType='translation'`。
    - **QQ 与网易云的双平台对齐项（2026-12-29 补齐）**：`ReadOnlyTrackList.vue` 增加序号位悬停播放按钮、正在播放高亮（`--color-primary` / `--color-primary-bg` + `volume` 图标）、右键菜单顶部歌曲信息卡（复用 `AppImage`）、菜单项「复制链接」（QQ 公开歌曲页 `https://y.qq.com/n/ryqq/songDetail/<songmid>`）、歌手名/专辑名跳转 `/qq/artist/:id`、`/qq/album/:id`；`views/playlist.vue` 的 QQ 分支头部补「播放」按钮与封面点击起播（`player.playQQTrack(tracks[0], tracks, routeId)`）；`ModalAddTrackToQQPlaylist.vue` 的 `show` setter 补 `enableScrolling` 与网易云弹窗一致。`artistsOf()` 改为返回 `{id,name}[]`、`albumOf()` 改为返回 `{id,name}`（旧实现返回拼接字符串，改后调用方需同步）。
      - **共享行组件 `src/components/TrackRow.vue`（2026-12-30 抽出，双平台行内版式唯一来源）**：模板的列顺序（2026-12-30 按用户指定）为 **序号/播放/小喇叭 → 封面 → 标题+歌手 → 专辑名 → 时长 → 红心/更多**（两个平台一致，改行版式只改本文件），纯 props/events 驱动（`track`/`type`/`showIndex`/`showAlbumName`/`linkPrefix`/`coverClickable` 等；事件 `play`/`toggleLike`/`openMenu`/`openAlbum`/`dblclick`），不依赖 `$parent`、不调接口。`TrackListItem.vue` 只是包装它并绑定网易云动作（`playThisList`/`likeATrack`/`openMenu`/`/album/:id`），`ReadOnlyTrackList.vue` 也直接渲染它并传 `link-prefix="qq/"`（歌手链接经 `ArtistsInLine` 的 `linkPrefix` prop 指向 `/qq/artist/:id`）。**注意**：网易云原 `showOrderNumber` 只对 `type==='album'` 为真（歌单页原本没有序号/播放/小喇叭列），统一后**所有列表类型都显示该列**；封面点击在歌单页也统一跳专辑页。改行内版式只能改 `TrackRow.vue`。
      - **界面统一原则（2026-12-30，用户明确要求）**：两个平台必须共用同一套 UI 与操作逻辑，**不允许出现“换个平台像换了个软件”**。QQ 分页不得另起一套版式：歌单页复用网易云同款 `Cover`（悬停播放三角 + 点击封面起播）、`ButtonTwoTone`（播放 / 更多）、`.playlist-info` / `.info` / `.title` / `.artist` / `.date-and-count` / `.description` / `.buttons` 同一套 class，歌单介绍用同一个 `Modal`，歌单内搜索用同一个 `.search-box` + 同一个防抖搜索词（`inputSearchKeyWords` → `searchKeyWords`）与同一个「从右键菜单打开」的入口；`Cover` 的 `id` prop 已放宽为 `[Number, String]`（QQ 歌单 id 是字符串）。新增页面时先照抄网易云分支的结构，再补 QQ 的数据来源。
      - **QQ 搜索已支持多类型（2026-12-30 实测）**：PC 签名搜索 `DoSearchForQQMusicDesktop` 的 `search_type` 实测可用 `0` 单曲 / `1` 歌手 / `2` 专辑 / `3` 歌单 / `4` MV / `8` 用户；新增 `search.albums`、`search.artists`、`search.playlists` 三个 action（白名单 / QQ ACTIONS / capabilities 三处同步），渲染层 QQ 搜索页与网易云同款分「艺人 / 专辑 / 歌曲 / 歌单」四区（`CoverRow` 加 `linkPrefix`/`linkQuery` 以指向 `/qq/album/:id`、`/qq/artist/:id`）。歌曲先渲染、其余分区随后补齐，分区失败不影响歌曲结果。注意上游签名搜索会偶发 `code=2000`，必须保留有界重试（换新 searchid/sign）。
      - 歌单内搜索框在两个平台的歌单页**常驻显示**（不再需要先点「更多 → 歌单内搜索」）；网易云列表是分页加载的，搜索时补拉一批曲目再过滤。
      - 追加：QQ 搜索结果「加载更多」（`search.tracks` 的 `offset` 续取 + 按 id 去重 + `qqHasMore`）、QQ 歌单页「歌单内搜索」过滤框（数据全在内存，直接 computed 过滤）、QQ 播放队列支持「从队列中删除」与「清除后续队列」（`Player.removeQQTrackFromQueue` / `clearQQQueueAfterCurrent`，只动 `_qqQueue` 并同步 `_qqCurrent` 与 `_list`）、QQ 歌单页右键菜单（编辑歌单信息 / 删除歌单 / 歌单内搜索）与 QQ 音乐库的「新建歌单」入口、网易云的「编辑歌单信息」由占位提示改为真实改名（`/playlist/name/update` + `/playlist/desc/update`）。
    - QQ 登录图标：`public/img/logos/qq-music.svg`（512 viewBox 矢量，`rx=128` 圆角底 + 黄圆 + 绿音符）+ 同名 512×512 RGBA 透明 PNG，登录页用 `src="/img/logos/qq-music.svg"` + `.provider-logo`（`72px`、`border-radius:18px`）。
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
  - 图标按钮显式设 `color`：全局 `button` 重置不设 `color`，原生 `<button>` 默认黑色会被 `SvgIcon` 的 `fill: currentColor` 继承（暗色下爱心/三点变黑看不清）；列表行内爱心与 `more-btn` 必须显式 `color: var(--color-text)`，喜欢态用高对比色（当前两列表红心统一 `#f24957`），三点按钮常驻浅底胶囊且不隐藏。
  - **页面切换性能与缓存契约（2026-12-29 优化）**：根因包括主动绕过 NCM 缓存、每次 `activated` 清空列表重拉、QQ 歌单串行分页、`getAlbum` 孤儿请求、串行替换特殊歌单详情。
    - **NCM 自带 2 分钟 apicache 按完整 URL（含 query）缓存**：无 `timestamp` 重复请求实测 3–10ms，带新 `timestamp` 必穿透缓存（~600ms）。读接口默认**不要加 `timestamp`**（已从 `getPlaylistDetail` 默认、`dailyRecommendPlaylist`、`getArtist`、`albumDynamicDetail`、`mvDetail` 及 `user.js` 的读接口移除（**`userLikedSongsIDs`(`/likelist`) 例外保留 `timestamp`**，防旧缓存回滚红心）；`playlist.vue` 普通加载调 `getPlaylistDetail(id)` 不传 `true`）；写接口、`/like`、登录/鉴权保留 `timestamp`；需要强制刷新时显式传参（`getPlaylistDetail(id, true)`、`fetchLikedPlaylist(true)`——新建歌单后已传 `true`）。
    - `src/api/album.js` `getAlbum` 已删除无条件执行的孤儿 `fetchLatest()`（原先缓存未命中并发请求 2 次）；`src/utils/playList.js` `replaceRecommendResult` 改为 `Promise.all` 并行且用 `getPlaylistDetail(r.id)`（不再 `true` 强制穿透）。
    - **QQ provider 缓存放在组件实例内而非 `api.js`**（避免全局 Map 跨测试污染与撞 `qq-adapter-p1` HTTP 次数断言）；`api.js` `playlistDetail` 第 1 页拿到 `total_song_num` 后剩余页按 `song_num=100`、并发 4 路 worker 拉取（按页下标保序组装、去重；`total` 未知回退原串行到短页），615 首实测从 ~1717ms 降至 ~600–1000ms。
    - `httpClient.js` 共享 `https.Agent`/`http.Agent` `keepAlive:true`（Electron 13 主进程是 Node 14，默认 Agent 不 keep-alive），`persistCookies` 在 cookie 与磁盘一致时跳过同步写盘 rename。
    - `playlist` 路由已加 `meta.keepAlive:true`（`<router-view>` 无 `:key`，按组件类型只缓存 1 个实例）。**`playlist.vue` `handleSourceChange` 必须先判 `this.$route.name` 为 `playlist`/`likedSongs` 再 `resetQQ()`**：keepAlive 离场后 `$route.query.source` 变化仍会触发 watcher，曾先清空 `qqTracks` 再判断 `!lifecycleActive` 且冗余 watcher 提前递增 `generation` 作废 `nextTick` 加载，导致缓存丢失/返回重拉/漏加载（已改为用 `lastRouteKey` 去重并在确认重拉时才递增 `generation`，加回归测试）。`ReadOnlyTrackList`/`ReadOnlyPlaylistGrid` 只在 `loading && 列表为空` 时显示加载占位，有数据时继续显示原列表。
    - 各页 QQ `activated` 走 `ensureQQData()`：同一对象 30s 内已成功加载且无错误则直接复用不重拉；否则后台刷新（`playlist.vue`/`library.vue` 同对象刷新不清空已有 `qqTracks`/`qqPlaylists`）。`explore.vue` 的 `beforeRouteUpdate` QQ 分支在目标数据已有时只切 `activeCategory` 本地渲染、零网络请求；`home.vue`/`explore.vue` `loadQQData` 推荐歌单与我的歌单各自独立 `.then` 更新，不再被较慢的 `playlist.recommend`（~600ms）拖住我的歌单。
    - **启动/切歌红心及时同步（2026-12-29 修复重启后长时间空心）**：`Player.js` `_syncCurrentTrackLikeStatus()` 在 `_init` 结束后的微任务里（无论 `_enabled`/`autoplay`，含暂停态重启）以及 `playQQTrack`/`_playQQQueueIndex`/`_replaceCurrentTrack`/`_replaceCurrentTrackAudio` 设置当前曲时调用。**TDZ 硬约束**：`store/index.js` 在第 57 行 `export default` 前 `new Player()`，故 `_init` 同步阶段严禁触碰 `store` import（`_initializing` 守卫 + `_init` 末尾微任务延迟首次同步，曾因此抛出 `Cannot access 'store' before initialization` 导致整个 Vue 无法挂载，已有循环图 TDZ 回归测试）。QQ 按非枚举 `_qqLikeSyncingId` 在途去重 dispatch `checkQQLikedTracks([String(id)])`（原先只在 `_playAudioSource` 的 `if (autoplay)` 里同步，暂停态重启永远不拉导致红心一直空心）；网易云当 `liked.songs` 为空时按非枚举 `_ncmLikedSyncing` 去重 dispatch `fetchLikedSongs`（不依赖 `App.vue` `activeSource==='netease'` 的首屏 fetch）。同步标志位均 `enumerable:false` 不写入 localStorage。收到喜欢状态后 `updateLikedXXX` 已同步原生托盘/Touch Bar 红心。
    - **底部播放条封面点击契约（2026-12-29 需求变更）**：`Player.vue` 封面 `AppImage` 加 `class="player-cover"` + `@click.native.stop="onCoverClick"`（`onCoverClick` 为空方法），删除 `goToAlbum` 与跳转绑定，`.playing img` 为 `cursor: default`；`handleClick` 也忽略 `.player-cover` 内点击——点封面既不跳专辑也不切换全屏歌词（保留点播放条其他非交互空白处切换歌词的原行为）。

    - **红心防回滚/防乱序（2026-12-29 修复，切页爱心“来回变”的根因修复）**：根因不是播放条 DOM 重渲染（`MutationObserver` 证实 liked 布尔不变时 `.like-button` 内 0 次 DOM 变更），而是 ①早于 `likeQQTrack` 发起的 `checkQQLikedTracks` 旧快照晚到覆盖刚喜欢结果；②`likeATrack` 后 `library.vue` `activated` 触发 `fetchLikedSongs` 拉到 NCM 2 分钟旧缓存 `/likelist`（或旧在途响应）把刚喜欢的歌抹掉。修复：`actions.js` 按 `state` WeakMap 隔离 `likeWriteFences`（`likeQQTrack`/`likeATrack` 发起时分配写序号 `fence.qq`/`fence.ncm`），`mergeLikedWithLocalWrites` 合并时写序号 `>= startSeq` 的曲目一律以本地最新状态为准；同曲旧写响应若已被新写取代（`fence.get(id) !== mySeq`）直接忽略；数组成员无变化（`hasSameMembers`）时不 commit 新数组。`fetchLikedSongs` 改传数字 `state.data.user.userId`（原先误传 `{ uid }` 对象），`/likelist` 保留 `timestamp` 绕过缓存。

    - `search.vue` 保持原 `needsReload`（在途/往返补拉）与 generation 语义不变（`search-qq-p1` 测试锁定），仅 `getData` 在“已有当前关键词结果”时不再设 `show=false`（后台用 NCM 缓存秒回并原位更新）。
  - 界面与文档使用中文。

## 文档地图

- `README.md`：面向用户的功能 / 开发 / 构建说明，当前有效。
- `deliverables/01-requirements.md`：需求与已确认决策（D-1~D-4）。
- `deliverables/02-tech-architecture.md`：技术方案与冻结契约；P1 看 §G（权威）。
- `deliverables/03-product-design.md`：产品 / UI 设计（P1 见 §10）。
- `deliverables/04-feature-plan.md`：任务卡（P0 历史 + P1 15 张卡）。
- 原 P0 阶段历史 QA / 发布记录（`deliverables/05-qa-report.md`、`06-release-report.md`）已从工作树移除，可在 Git 历史中查看。

## 构建 / 发布注意

- `dist/`、`dist_electron/` 均在 `.gitignore`；macOS 可运行 app 在 `dist_electron/mac/YepMusicPlayer.app`、dmg 在 `dist_electron/*.dmg`；Windows 直启 exe 在 `dist_electron/win-unpacked/YepMusicPlayer.exe`，安装版 / 便携版在 `dist_electron/*.exe`。
- **永远禁止删除 `dist_electron/mac/YepMusicPlayer.app`（包括整个 `dist_electron/mac/` 目录），也不得通过删除整个 `dist_electron/` 把它一并删掉。** 用户硬约定（2026-12-28）：本机日常运行的就是这个 Intel x64 app，且 `/Applications/YepMusicPlayer.app` 是指向它的 macOS 替身，删掉会打断运行并让替身失效。任何清理临时产物 / 旧版本产物的操作只能删除 `dist_electron/` 下除 `mac/` 以外的内容（如 `mac-arm64/`、`mac-universal/`、`win-unpacked/`、`bundled/`、`.icon-icns/`、`*.dmg`、`*.blockmap`、`*.yml`）。
- 重新打包不碰用户数据（macOS `~/Library/Application Support/yepmusicplayer`，Windows `%APPDATA%\yepmusicplayer`），但会下载 Electron 运行时到缓存（macOS `~/Library/Caches/electron`）。注意 NSIS 配置含 `deleteAppDataOnUninstall: true`，卸载 NSIS 安装版可能清除对应应用数据目录。
- Windows 平台差异提示：Windows 窗口 `frame: false` 配自定义 `Win32Titlebar.vue`（位于 `Navbar.vue` 内）。在 `lastfmCallback` 路由 `Navbar` 被 `v-show` 隐藏时，或歌词全屏遮罩（`z-index: 200`）打开时，标题栏会暂时不可见——这是上游原有的布局方式，此时仍可用系统托盘右键菜单、歌词页收起按钮或 `Alt+F4` 操作窗口；未实测 Windows 物理安装到系统目录的完整 UAC 安装流程。
- GitHub Release `v0.4.11`：x64、arm64、universal 三套 DMG 均已用 Touch Bar 时序修复构建覆盖；`v0.4.11` tag 已强制移动到 `3939180`（2026-12-27），远端 SHA-256 与本地最终构建一致。
- **应用图标网格约定（2026-12-29 修正）**：macOS 启动台 / Dock 的图标大小由画布留白决定，图形撑满画布会比别的应用大。源文件 `build/icons/icon.svg` 必须按 Apple 标准网格绘制——1024×1024 画布内白色圆角块占 **824×824**（四边留白 100px、圆角半径 185），与系统图标 / 网易云音乐 / QQ 音乐同尺寸；改图时不要改回 864×864 那种撑满画布的画法。产物链路：`build/icons/icon.svg` → sharp 渲染 `build/icons/icon.png` → `npm run electron:buildicon`（electron-icon-builder，`--output=build --flatten`）生成 `build/icons/` 下各尺寸 PNG + `icon.icns` + `icon.ico`；mac 打包未显式配 `mac.icon`，由 app-builder 在 `--root build` 下自动搜到 `build/icons/icon.png` 生成 icns，Windows 用 `build/icons/icon.ico`，Linux 用 `build/icons` 目录（`vue.config.js` `linux.icon`，**原先写的 `./build/icon.icns` 不存在，会退回 Electron 默认图标，已修正**）。应用内 logo `public/img/logos/yepmusicplayer.png` 同样由该 SVG 按 512×512 渲染，保持 0.805 可见占比。
- **Linux 打包已去掉 `snap` target**（2026-12-30，`vue.config.js` `linux.target`）：上游 `snapcraft push` 命令已废弃且仓库未配置 `snapcraft_token`，此前每次 tag 构建都在最后一步 `snap` 失败（AppImage/deb/rpm/pacman/tar.gz 均已上传成功），导致 electron-builder 把 Release 留成草稿需手动发布（`v0.4.12` 即如此处理并正式发布）。去掉 `snap` 后 `linux.target` 为 `AppImage` / `tar.gz`（x64+arm64）/ `deb` / `rpm` / `pacman`，tag 构建可全自动完成并自动发布 Release。workflow 里对应的 `Install Snapcraft` 步骤与 `SNAPCRAFT_STORE_CREDENTIALS` 环境变量也一并删除，否则会误导后来人以为还支持 snap。
- **`v0.4.12` tag 已移动到去掉 snap 之后的提交**（2026-12-30，`0e51955`）：原 tag 指向 `d9bff96`，其 `vue.config.js` 仍含 `snap` target，重跑该 tag 必然在最后一步失败。移动后重跑 tag 构建，三个平台全绿。两提交之间 `src/` `public/` `package.json` `yarn.lock` 完全一致，差异只有 `vue.config.js`（去 snap）、workflow 与文档，因此已发布的 15 个 Release 资产仍是等价的，electron-builder 重跑时因同名同尺寸而跳过覆盖（`updatedAt` 仍为原始构建时间）。
- **Last.fm 凭据改用仓库 secret**（2026-12-30）：`VUE_APP_LASTFM_API_KEY` / `VUE_APP_LASTFM_API_SHARED_SECRET` 原先硬编码在 `.github/workflows/build.yaml` 与 `.env.example` 里，公开仓库的每次 CI 运行都会把它们打印进日志。现已移入仓库 Settings → Secrets（`VUE_APP_LASTFM_API_KEY` / `VUE_APP_LASTFM_API_SHARED_SECRET`），workflow 改用 `${{ secrets.* }}`，`.env.example` 留空占位。**注意**：这两个值仍会被 webpack 内联进打包产物（桌面端 Last.fm 集成无法避免），所以旧版本二进制里依然能提取到；要彻底失效必须在 Last.fm 后台轮换密钥。注意仓库里曾存在过 `snapcraft_token` / `github_token` 两个引用，但实际**从未配置过**，现已随 snap 一并移除；`github_token` 改用 `${{ secrets.GITHUB_TOKEN }}`。
- `.github/workflows/build.yaml`：已在 workflow 顶层声明 `permissions: contents: write` 与 matrix `fail-fast: false`（2026-12-30 修复：仓库默认 GITHUB_TOKEN 权限为 `read`，tag 发布创建 Release 时 electron-builder 报 `403 Resource not accessible by integration`，导致 `v0.4.12` 首轮 tag 构建失败）。push 到 `master` 或 `v*` tag 会触发 GitHub Actions `Release`，matrix 包含 `macos-26-intel`、`windows-latest`、`ubuntu-22.04`（macOS 保留 `macos-26-intel` 以避免 `macos-latest` arm64 池排队超时）；tag 触发时 `release: true`，可能向该 tag 的 Release 上传 / 覆盖资产。macOS 构建 arch 跟随 `vue.config.js`（当前仅 `x64`），对应 macOS `upload-artifact` 路径已改为 `dist_electron/*-x64.dmg`（Windows / Linux 分别上传 `*Setup*.exe` / `*.AppImage`）。push 前先确认影响。
- 提交信息风格：简短英文祈使句（如 `Fix userData path to yepmusicplayer`）。

## 改动前 / 完成前检查

- 改主进程 / provider：跑 `node --experimental-vm-modules --test tests/*.test.mjs` 与 `npm run lint`；涉及语法 / 构建在 Windows 上再跑 `electron:build -w`，在 macOS 上跑 `NODE_OPTIONS=--openssl-legacy-provider npm run electron:build-mac`。
- 改登录 / 会话相关：注意 `<userData>/providers/*.json` 与渲染层 localStorage 的边界；可跑 `node scripts/check-redaction.mjs`、`node scripts/provider-smoke.mjs`。
- 不要提交 `.env`、`node_modules/`、`dist/`、`dist_electron/`、`.workbuddy/`。
- 未实测的内容如实说明，不要把未验项写成通过。
