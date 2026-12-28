# AGENTS.md

本文件给接手的 AI / 开发者提供项目实况与硬约定。用户使用中文交流，回复用中文。

## 项目概况

- **YepMusicPlayer** `0.4.11`：基于 YesPlayMusic 0.4.11 的 macOS 桌面 / 网页音乐播放器，当前只面向并发布 macOS 构建；Windows/Linux 平台代码（标题栏、托盘分支、MPRIS/OSDLyrics、win/linux 打包目标与脚本）已移除。
- 技术栈：Vue 2.6 + Vuex 3 + Vue Router 3 + vue-cli 4（webpack 4）+ Electron 13.6.9 + electron-builder 23 + Howler + Dexie（IndexedDB）。
- 已实现：网易云音乐（扫码登录、搜索、歌单、专辑、歌手、MV、云盘）、QQ 音乐（扫码登录、平台切换、只读搜索 / 歌单 / 详情）、播放队列、歌词、私人 FM、每日推荐、Last.fm Scrobble、外观与快捷键、Touch Bar / 托盘。
- 仓库：`https://github.com/KBDZequalsCK/YepMusicPlayer`，分支 `master`。

## 本机环境与命令（2026-12-27 实测）

- 本机：macOS x86_64（Intel），`node v22.20.0`、`npm 10.9.3`，没有全局 `yarn`；日常用 `npm run ...`。`.nvmrc` 为 14，`package.json engines` 为 `14 || 16`（README 同），但 Node 22 已验证可跑测试、lint 和打包。
- Node 22 下 webpack 4 构建需要：`NODE_OPTIONS=--openssl-legacy-provider`。
- 测试（18 个文件 / 151 条，Node 22 实测 151 通过）：
  `node --experimental-vm-modules --test tests/*.test.mjs`
- Lint：`npm run lint`（0 error，7 条既有 warning 为基线）。
- 打包 macOS：`NODE_OPTIONS=--openssl-legacy-provider npm run electron:build-mac`
  - npm 10 若在生产依赖安装阶段因旧 ESLint peer 依赖报 `ERESOLVE`，使用 `npm_config_legacy_peer_deps=true NODE_OPTIONS=--openssl-legacy-provider npm run electron:build-mac`（2026-12-27 实测三套架构通过）。
  - 约 3–4 分钟；按 `vue.config.js` 配置生成 x64、arm64、universal 三套 `.app` + `.dmg`，输出在 `dist_electron/`，共约 1.1GB。
- Web 构建：`npm run build`（输出 `dist/`）。
- Electron 开发：`npm run electron:serve`（dev server 端口取 `.env` 的 `DEV_SERVER_PORT`，`.env.example` 为 `20201`）。
- 独立启动网易云 API：`npm run netease_api:run`。
- 本地环境变量：`.env`（已 gitignore，来自 `.env.example`），不要提交。

## 关键路径与运行时事实

- 主进程入口 `src/background.js`：
  - `app.setPath('userData', path.join(app.getPath('appData'), 'yepmusicplayer'))`（`src/background.js:35`）→ macOS 下用户数据在 `~/Library/Application Support/yepmusicplayer`。**不要随意改 userData 名或服务端口，会丢登录态 / 设置**。
  - `app.setName('YepMusicPlayer')`；单实例锁。
  - 启动 NCM API（`src/electron/services.js`，端口 `10754`）。
  - Express 监听 `127.0.0.1:27232`：托管前端、`/api` 代理到 NCM API、`/player`、`GET /providers/health`。
  - 生产加载 `http://localhost:27232`，开发加载 `WEBPACK_DEV_SERVER_URL`。
  - `BrowserWindow`：`nodeIntegration: true`、`webSecurity: false`、`contextIsolation: false`（历史遗留；改安全配置需评估）。
  - IPC：`initIpcMain` + `registerProviderIpc`。
- TouchBarPlayer 本地桥接（`src/utils/Player.js`）：
  - 写入 `~/Library/Application Support/TouchBarPlayer/project-playback.json`（目录 0700、文件 0600），包含位置、播放状态、媒体身份与 `action`（`track` / `play` / `pause` / `seek` / `restore` / `state`）。
  - 播放 / 暂停淡出为 80ms；暂停只在用户动作时发布一次锚点，淡出结束不重复推进 Touch Bar；周期进度定时器不发布桥接锚点。
  - 启动断点恢复期间由 `_restorePending` 暂停发布，完成后使用明确恢复位置；`restore` 的无效零点由 TouchBarPlayer 保留现有进度，真实切歌与 seek 归零仍须生效。
- 登录态存储：
  - 网易云：渲染层 cookie / localStorage（`MUSIC_U`、`__csrf`、`cookie-*`），由 `src/utils/auth.js` 判定；登录页只保留扫码。
  - QQ：主进程 `src/electron/providers/sessionStore.js` 落盘 `<userData>/providers/qq.json`（0600，`cookies` / `tokens` / `state`），渲染层不接触凭据；`localStorage` 的 `providerUsers.qq` 只存展示资料。
  - 日志 / 错误必须脱敏（`sessionStore.redact`、`SENSITIVE_KEY`），不要打印 cookie / token。
- 多平台 provider（P1）：
  - 主进程 `src/electron/providers/`：`types.js`（错误码 / action 白名单 / 参数表）、`sessionStore.js`、`httpClient.js`、`registry.js`（懒加载适配器）、`ipc.js`（`provider:invoke` / `provider:health`）、`netease/`、`qq/{auth,api,endpoints,index}.js`。
  - 渲染层门面 `src/services/music/{index,remote,capabilities,switch}.js`；业务请求统一走 `provider:invoke`。
  - QQ 当前仅只读内容（搜索 / 歌单 / 详情），`track.playUrl` 未启用；不支持跨平台混播、音质、酷狗、插件运行时。
  - 平台切换语义：暂停并清空当前队列、不跨平台混播、不自动回退网易云；退出只清该平台会话。
  - provider 模块顶层禁止 `require('electron')`（纯 Node 冒烟测试要能 import）；新增平台需改 `registry.js` 的静态 require 与 `types.js` 白名单。
- 有意保留的历史命名，不要“顺手改名”：
  - `window.yesplaymusic.player`（`src/utils/Player.js:132`、`src/background.js:102`）
  - Dexie IndexedDB 数据库名 `yesplaymusic`（`src/utils/db.js:7`、`src/main.js:18`）
  - 原因：缓存 / 历史数据兼容，`deliverables/02` 明确冻结。
- 图片：统一走 `src/utils/imageUrl.js`（`normalizeImageUrl`）与 `src/components/AppImage.vue`（失败重试 + 占位），不要裸拼 `?param=`。
- 代码约束：
  - Vue 2 模板不能使用可选链 `?.`（acorn 6 解析失败），放到 `<script>` 的 computed / method。
  - 主进程经 webpack 4 打包；新增语法（如 `??`）必须实际跑 `electron:build-mac` 验证（历史坑）。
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

- `dist/`、`dist_electron/` 均在 `.gitignore`；可运行的打包 app 在 `dist_electron/mac/YepMusicPlayer.app`，dmg 在 `dist_electron/*.dmg`。删除 `dist_electron` 后需重新打包才能得到 app。
- 重新打包不碰用户数据（`~/Library/Application Support/yepmusicplayer`），但会下载 Electron 运行时到 `~/Library/Caches/electron`。
- GitHub Release `v0.4.11`：x64、arm64、universal 三套 DMG 均已用 Touch Bar 时序修复构建覆盖；`v0.4.11` tag 已强制移动到 `3939180`（2026-12-27），远端 SHA-256 与本地最终构建一致。
- `.github/workflows/build.yaml`：push 到 `master` 或 `v*` tag 会触发 GitHub Actions `Release`，现只跑 `macos-26-intel` 单个 job（Intel x64 标准免费 runner；原 Windows/Linux matrix 已移除。`macos-latest` 现为 arm64，曾因 arm64 池容量不足排队满 15 分钟未分到 runner 被平台取消）；tag 触发时 `release: true`，可能向该 tag 的 Release 上传 / 覆盖资产。push 前先确认影响。
- 提交信息风格：简短英文祈使句（如 `Fix userData path to yepmusicplayer`）。

## 改动前 / 完成前检查

- 改主进程 / provider：跑 `node --experimental-vm-modules --test tests/*.test.mjs` 与 `npm run lint`；涉及语法 / 构建再跑 `NODE_OPTIONS=--openssl-legacy-provider npm run electron:build-mac`。
- 改登录 / 会话相关：注意 `<userData>/providers/*.json` 与渲染层 localStorage 的边界；可跑 `node scripts/check-redaction.mjs`、`node scripts/provider-smoke.mjs`。
- 不要提交 `.env`、`node_modules/`、`dist/`、`dist_electron/`、`.workbuddy/`。
- 未实测的内容如实说明，不要把未验项写成通过。
