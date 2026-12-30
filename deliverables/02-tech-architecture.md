# 技术方案 · YepMusicPlayer 多平台支持与图片加载修复（基于 YesPlayMusic 0.4.11）

> 架构师：高见远
> **版本：v1.4.1 —— P1 内置优先 + 条件式插件路线重评**（§G 为 P1 实施依据；§5、§E 等 P0 内容保留作历史基线，冲突时按 §G.0 的优先级执行）
> 修订记录：
> - **v1.1**（已确认决策轮）：分期/范围、`loginAccount.vue` 冻结边界、切换/退出语义、provider status 契约 + 新增 §5 冻结契约。
> - **v1.2**（功能计划契约细则裁决）：`normalizeImageUrl(raw, { size = 0, source = 'netease', stripParam = false })` —— `size=0` 保留原 `param`（脏值含 `?` 强制删）、`size>0` 先删再按来源追加一组、`stripParam:true` 删尺寸参数（供 `AppImage` 失败重试原图）、`data:`/`blob:` URI 原样返回。仅改本文档，未改代码。
> - **v1.3**（dev-a U-007 实现裁决）：① `Cover` 增加可选 prop `size`（默认 `0`），网格封面由 `CoverRow` 传 `512`；**不得在 `Cover.vue` 内写死 512**（`playlist.vue`/`album.vue` 以 `resizeImage(1024)` 传入 + `fixed-size="288"`，写死会把大封面降质）。② `placeholderImage()` 返回的 data URI 必须对 CSS `url()` 安全：不得含 `(`、`)`、单/双引号（`encodeURIComponent` 不编码圆括号，`rgba(...)` 会截断 `background-image: url(...)`）→ 用 `#808080` + `fill-opacity` 等替代。③ Vue 2 模板表达式**禁止**可选链 `?.`（模板表达未经 babel，webpack 4/acorn 6 解析会 `Unexpected token`），一律放 `<script>`（computed/method）；现有 37 处 `?.` 全在 script、模板 0 处可作旁证。仅改本文档，未改代码。
> - **v1.3.1**（dev-a 实现反馈补录，不改 v1.3 判定，仅补充三处实现层口径）：④ `Cover.shadowStyles` 的归一化必须带 `{ size: this.size }`（**不得写死 `size:0`**，否则网格阴影会去下全尺寸原图 177KB）；⑤ `placeholderImage(kind = 'cover')` 允许可选 `kind: 'cover' | 'avatar' | 'mv'`（无参默认 `'cover'`，向后兼容）；⑥ `AppImage.source` 可留空，组件内部按图床域名推断（`music.126.net` / `nosdn.127.net` 视为 `netease`），未知域名返回 `''`（不追加尺寸参数）。
> - **v1.4**（P1 冻结）：新增 §G。QQ 扫码改不透明 `attemptId`、临时凭据不落盘、长期会话原子提交；新增 active 生命周期 IPC 与 QQ 三态；删除正常流程自动回退网易云；固定只读 NCM-shape、切换 epoch、公开资料隔离、参数校验与脱敏；外部 QQ endpoint/码值/长期 cookie 名仍须 spike 实测。
> - **v1.4.1**（条件式备选路线，不改当前内部契约）：内置路线仍为唯一当前实施路径；只有多种真实、合规且有实质差异的内置实现路径均在关键门禁留下失败记录，才停止其继续扩张，并调研触发时原项目最新版的插件式多平台机制。插件路线属于新的架构变更，必须重新评审并告知用户，禁止在 §G 内静默引入。详见 §G.0 第 5 条、§G.10.1。

> 配套文档：需求侧见 `deliverables/01-requirements.md`（v1.1，已记录用户确认决策 D-1~D-4）。本文为其技术落地版本；本文 §E.5 决策记录与需求 D-1~D-4 一一对应（D-1↔分期/平台范围、D-2↔登录页仅保留扫码、D-3↔切换/退出语义、D-4↔"不占设备数"审慎口径）。P0 以 §5 为编码依据，P1 以 §G 为编码依据；如与需求冲突，先回报主理人同步，禁止开发口头改契约。
> 事实基线：工作区 `/Users/kbdz/Documents/YepMusicPlayer`，version 0.4.11；Vue 2 + Vuex + Vue Router 3 + vue-cli 4(webpack 4) + Electron 13；Howler 播放；Dexie(IndexedDB) 缓存；主进程 `src/background.js` 内置 `@neteaseapireborn/api`(10754) 与 Express(27232)。
> 标注约定：**【待实测】**＝未接触真实账号/抓包前无法确认；**【已确认】**＝用户已拍板；**冻结**＝不得口头变更。本轮只落盘文档，不改任何代码。

---

## 0. 结论摘要（先看这里）

1. **方案＝主进程内置「数据源适配层」（built-in provider adapters），不做插件运行时。** 与用户"最好不要通过插件实现"一致；0.4.11 已有同构先例（`background.js` 内置 NCM API；`electron/ipcMain.js:139` 已有 `ipcMain.handle('unblock-music')` 的主进程取数模式）。
2. **网易云默认路径行为冻结**：`views/loginAccount.vue` 的**扫码链路**、`utils/auth.js` 的登录态判定、`utils/request.js`、`api/*` 一律不动。**【已确认】`loginAccount.vue` 仅允许移除手机号/邮箱密码登录的 UI 与入口（P0 单独一个小任务卡，需回归扫码全流程）**。
3. **内部统一模型 ＝ 网易云数据结构（NCM-shape）＋ `source`/`uid` 字段。** 不引入中性领域模型、不重写 20+ 展示组件——这是本项目最大成本分水岭（见 B.3）。该项用户本次未提出变更，**按原推荐执行**；若后续要求中性模型，工期与影响面需重新评估。
4. **分期【已确认】**：P0＝图片修复 + 契约/骨架 + 网易云冻结（含登录页精简）；P1＝QQ 音乐扫码登录与平台切换 + 只读内容（`track.playUrl` 默认关）；酷狗先做 ≤1 人日 spike，**通过才进 P2**；播放/音质整体后置。
5. **切换语义【已确认】**：切换平台即暂停并清空当前播放队列、**不跨平台混播**、**不自动回退网易云**；退出登录仅清该平台会话。
6. **图片裂图最可能根因**：URL 拼接缺陷（已有 query 再裸拼 `?param=`、`undefined`/空串参与拼接、写死 `http://s4.music.126.net/...` 老头像）叠加 lazy-load 与本地代理/网络因素；修复＝统一 `normalizeImageUrl` + 统一失败回退（组件/内联占位），一次性替换 9 类拼接点；取证不依赖用户账号（D.4）。
7. **契约修订【已确认】**：主进程 `provider:health/status` **只反映"适配器可用性 + 主进程持有的本地会话状态"**，**不伪造网易云的 `loggedIn`**（网易云登录态仍由渲染层 `utils/auth.js` 的 cookie 判定，主进程不读 renderer 的 `localStorage`/`document.cookie`）。最终 P0 冻结契约见 **§5**。

---

## A. 方案对比与推荐

### A.1 三方案对比

| 维度 | 方案1 内置 provider 适配层（推荐） | 方案2 参考新版插件体系 | 方案3 外置代理服务 |
|---|---|---|---|
| 形态 | main 进程 `src/electron/providers/*`，按 provider 隔离 session/cookie，IPC 白名单 action | 主进程加载第三方 provider 包（清单/入口/权限/生命周期/版本协商） | 独立 Node 服务（每平台端口或一服务多路由），renderer 走 HTTP |
| 开发量 | 中：契约+注册表+HTTP 客户端+cookie 存储+IPC 分发，骨架 1 迭代内；每平台只写 adapter | 高：先建插件运行时（加载/沙箱/权限/崩溃隔离/版本兼容/UI 声明），再写平台 | 中高：服务端工程+打包分发+进程/端口守护+两套网络路径 |
| 稳定性 | 好：单进程，单平台异常用 try/catch + lazy require 隔离，可整体关闭 | 最好（隔离彻底）但复杂度换稳定性，插件崩溃/SDK 漂移成本高 | 中：多一个进程要守护，端口冲突/防火墙/未启动都是故障源 |
| 维护成本 | 低-中：平台改版只改对应 adapter 一个文件 | 高：插件契约本身要长期维护，还要维护"官方插件"一致性 | 中：两处发版，服务端可热修 |
| 安全面 | 中：主进程已是 `nodeIntegration:true` + `webSecurity:false` 的既有高信任面；新增"主进程发起第三方请求"，用 **action 白名单 + 参数校验 + 禁通用 fetch** 收敛；新平台 cookie 只在主进程，**不进 renderer**（优于现状） | 最大：动态加载外部代码进有完整 Node 能力的主进程，等于把机器交给第三方 | 中：凭证在外部服务或本地端口，需 token 鉴权 |
| 对 0.4.11 侵入度 | 低：以新增目录为主；改动点少（background.js、store、Navbar、新登录页） | 高：改启动流程、构建（webpack 外部依赖/asar）、升级链路 | 高：请求层与登录态改成远端会话模型，发版流程也改 |
| 与"网页扫码、不占设备数"匹配度 | **完全匹配**：网易云扫码原样保留；QQ 同用网页端 cookie 会话，不引客户端 SDK/协议登录 | 匹配，但为"将来第三方接入"付出的代价远大于当前收益 | 差：登录会话落在外部服务，用户对凭证的可控性无法保证 |
| 结论 | ✅ **推荐（已采用）** | ❌ 过度设计，且与用户偏好相反 | ❌ 引入部署负担，与桌面单应用定位冲突 |

**推荐理由（一句话）**：用户要的是**多平台能力**，不是**插件生态**；当前只有 1 个代码库、新增 2 个平台、无第三方开发者接入诉求 → 插件体系是为"将来可能"付全价，违反"不过度设计"。

### A.2 已否决的折中方案（记录理由，避免回头再议）
- **"NCM 形状兼容网关"**（主进程把 QQ 接口伪装成 `/search`、`/song/detail` 等网易云形状，renderer 完全不动）：要模拟网易云响应语义（字段/错误码/分页/privilege），出错时静默语义错配（如把"无版权"伪装成"空列表"），调试成本高。**否决**。
- **"改 request.js 做多平台路由"**：`utils/request.js` 已与 `withCredentials`、realIP、proxy、301 登出跳转耦合（request.js:7-95），改它等于改所有页面的隐式行为，回归面过大。**否决**。

---

## B. 内置多平台架构设计

### B.1 总体分层

```
┌──────────────────────── Renderer (Vue2 / Vuex) ────────────────────────┐
│ 既有页面/组件（activeSource='netease' 时行为与 0.4.11 完全一致）          │
│   ├─ 既有 src/api/*.js ──(原样)──▶ utils/request.js ──▶ /api ──┐        │
│   └─ 新/改页面 ──▶ services/music/index.js（门面）               │        │
│         ├─ netease 实现 = 直接复用 src/api/*（不写第二套）       │        │
│         └─ 其他平台 = services/music/remote.js ──IPC──────┐    │        │
│  store.state.data.activeSource（UI 镜像，localStorage 持久化）│   │        │
│  网易云登录态判定仍由 utils/auth.js（cookie）负责，主进程不参与   │   │        │
└────────────────────────────────────────────────────────────┼──┼─────────┘
                                                             │  │
┌──────────────────────── Main (Electron 13 / Node) ──────────┼──┼─────────┐
│ Express 27232 ──/api──▶ NCM API 10754（原样不动）◀────────────┼──┘         │
│ providers/registry.js     注册表 + lazy require + health + action 白名单   │
│ providers/sessionStore.js per-provider cookie 落盘（userData，0600）      │
│ providers/httpClient.js   每 provider 独立 axios + cookiejar + UA/Referer │
│ providers/netease/        占位：仅 available=true + session.known=false   │
│ providers/qq/             P1：auth / endpoints / api                      │
│ providers/kugou/          P2：spike 通过才实现                             │
│ providers/ipc.js          provider:invoke / provider:health                │
│ electron-store: providers.active（主进程为准）                             │
└──────────────────────────────────────────────────────────────────────────┘
```

**为何用 IPC 而非"每平台再来一个本地 HTTP 端口"**：10754 是历史包袱（第三方 NCM API 自带 HTTP server）；每平台复制会引入端口冲突、多个 express 实例、renderer 多 baseURL 分支与 CORS/凭证语义；IPC 已在用（`ipcMain.handle('unblock-music')`），请求/响应结构化、易约束。**只有网易云保留原 HTTP 链路**（冻结要求）。

### B.2 会话与登录抽象

```js
// src/electron/providers/types.js（JSDoc 契约，冻结，全文见 §5.5）
/**
 * @typedef {Object} Provider
 * @property {string} id
 * @property {string} name
 * @property {string[]} actions
 * @property {() => Promise<ProviderStatus>} status
 * @property {(action: string, params: object) => Promise<any>} invoke
 */
```
- **Cookie/会话隔离**：`providers/sessionStore.js` 读写 `app.getPath('userData')/providers/<id>.json`（0600），结构 `{ cookies:[{name,value,domain,path,expires,httpOnly}], tokens, updatedAt }`；`httpClient.js` 为每个 provider 建独立 axios 实例 + 自写 cookiejar（约 40 行：get/set/domain/path/expires），**与 renderer 的 `document.cookie`/`localStorage` 完全无关**。
- **安全现状说明**：Electron 13 **无 `safeStorage`**（该 API 自 Electron 15 起，本机版本【待实测确认】），故 MVP 明文落盘 + 0600；P2 选项：升级 Electron 后换 `safeStorage`/系统钥匙串。日志与 IPC 错误载荷**禁止**含 cookie/token（新增脱敏工具）。
- **对比现状净收益**：网易云 cookie 现在明文写 `document.cookie` + `localStorage['cookie-*']`（`utils/auth.js:5-16`）；新平台**不复制**此做法，renderer 永不接触第三方凭证。
- **登录抽象**：`auth.qr.create` / `auth.qr.poll` 由主进程持有 key 与轮询节奏（建议 1.5~2s，【待实测】），renderer 只消费状态机；把各平台状态对齐成统一 `state` 枚举（`waiting_scan | scanned | confirmed | expired | success`），屏蔽平台差异。
  **网易云不接入该抽象**：其扫码链路留在 `loginAccount.vue`，登录态判定仍由 `utils/auth.js`（`MUSIC_U` cookie + `loginMode`）负责，主进程不读也不复制这套判定。
- **健康检查语义（【已确认】修订）**：`status()` **不发起上游请求**（避免启动即打接口），且**不得伪造任何平台的 `loggedIn`**。主进程只回报"适配器是否加载成功/是否被开关禁用"与"主进程自己持有的会话是否存在（`session.known=true` 时才有 `loggedIn`）"。网易云由渲染层判定 → 主进程返回 `session:{known:false}`，renderer 侧用 `utils/auth.js:isAccountLoggedIn()` 合并出展示用登录态。**主进程永不读取 renderer 的 `localStorage`/`document.cookie`。**

### B.3 统一数据模型（冻结）

采用 **NCM-shape + `source`/`uid`**，目的：让 `TrackListItem.vue`（读 `track.al.picUrl`/`track.ar[]`/`track.dt`/`track.privilege`）、`Player.js`（读 `track.al.picUrl`/`track.ar[0].name`/`track.dt`）等既有代码**零改写**。

```jsonc
// Track
{ "id": 123456, "uid": "qq:123456", "source": "qq",
  "name": "歌曲名", "dt": 240000,
  "al": { "id": 1, "name": "专辑", "picUrl": "https://..." },
  "ar": [{ "id": 2, "name": "歌手" }],
  "alia": [], "tns": [],
  "privilege": { "pl": 128000, "st": 0, "fee": 1 },  // 平台无此概念时按可播性填充
  "playable": true }                                  // 适配层显式可播判定（新增字段）
// Playlist / User / Album / Artist：沿用现有字段名 + source/uid
```
- `id` 保持各平台原生数字；跨平台唯一键 `uid = "<source>:<id>"`，**只**用于路由参数、Vue key、Map 键。
- **缓存策略（冻结，避免动 Dexie 迁移）**：现有 Dexie `yesplaymusic` v4 三张表（`trackDetail`/`lyric`/`album`）及数字 `&id` Key **完全不动**，网易云继续用；非网易云结果 P0/P1 仅内存缓存（`Map` + TTL 30min），P2 再评估 v5 迁移加 `source` 复合 key。原因：`utils/db.js` 多处 `Number(id)`（如 `getTrackSource` 129、`cacheAlbum` 183），改 key 会牵连缓存命中与历史数据，高风险非必要。

### B.4 激活平台与切换/退出语义（【已确认】，冻结）

- **权威源**：主进程 electron-store 的 `providers.active`；renderer `store.state.data.activeSource` 为 UI 镜像（复用 `data` 的 localStorage 持久化，**不新增 store 模块**）。启动时以主进程校正 renderer；若目标平台不可用 → 回落 `netease` 并 toast 说明。
- **切换流程（固定顺序，不可调换）**：
  1. 暂停并销毁当前 Howl、清空 `_list`/`_currentTrack`/进度（**禁止跨平台混播**，避免"QQ 的歌配网易云的封面"）；
  2. 写入 `providers.active`（主进程）+ 回写 `data.activeSource`（renderer）；
  3. 目标平台未登录 → `/login/<source>`；已登录 → `/library`；
  4. **不登出原平台**（各平台会话并存）。
- **退出语义**：退出登录**仅清该平台**会话（网易云＝既有 `doLogout()`；其他平台＝`auth.logout` + 清 `providers/<id>.json`），不得影响其他平台。
- **降级策略**：运行中 `SESSION_EXPIRED` → toast + 跳该平台登录页，**不自动回退网易云**（静默回落会造成状态错乱）；**仅**启动期或用户手动切换时允许回落 `netease`，且必须提示。不可用平台在切换器置灰并显示 `reason`。
- **Feature flag**：`settings.enabledSources`（默认 `['netease']`）+ 分级开关 `enableProviderQQ`/`enableProviderKugou`；出问题改配置即可关闭，UI 据此隐藏入口。

### B.5 需新增/修改的关键文件（基于 0.4.11 实际路径）

**新增（主进程）**
| 文件 | 职责 |
|---|---|
| `src/electron/providers/types.js` | Provider / ProviderStatus / 错误码 typedef（契约文档化） |
| `src/electron/providers/registry.js` | 注册表、lazy `require`（try/catch 隔离）、action/params 校验、active 读写 |
| `src/electron/providers/sessionStore.js` | 每平台 cookie/session 落盘、读取、清理、脱敏 |
| `src/electron/providers/httpClient.js` | 独立 axios + 自写 cookiejar + 超时/UA/Referer + 错误码映射 |
| `src/electron/providers/netease/index.js` | 仅 `status()` 返回 `available:true, session:{known:false}`；所有 action 返回 `UNSUPPORTED` |
| `src/electron/providers/qq/index.js`（+ `auth.js` / `endpoints.js`） | QQ 适配器（P1，全部【待实测】） |
| `src/electron/providers/kugou/index.js` | P2 占位（spike 通过才实现） |
| `src/electron/providers/ipc.js` | 注册 `provider:invoke` / `provider:health`，统一信封与异常捕获（返回 ok:false 而非 throw） |

**修改（主进程，均小改）**
| 文件 | 改动 | 风险控制 |
|---|---|---|
| `src/background.js` | `init()` 里注册 provider IPC（与 `initIpcMain` 同处，background.js:399）；`createExpressApp` 增加只读 `GET /providers/health`（仍绑 127.0.0.1:27232，background.js:170 已限本机）；**窗口 `webPreferences` 不动** | 不动 NCM API 启动与 `/api` 代理（105-108、152-171）；安全债另立专项 |
| `src/electron/ipcMain.js` | 不新增逻辑（provider IPC 由 `background.js` 调 `providers/ipc.js` 注册，避免 ipcMain.js 继续膨胀） | 不动既有 handler |
| `package.json` | 预期**不新增运行时依赖**（现有 axios ^0.26.1 + 自写 cookiejar）；若确需 `tough-cookie` 需单独说明 | Electron 13 / Node 14-16 兼容性 |
| `.env.example` | 不新增任何外部服务地址 | — |

**新增（渲染层）**
| 文件 | 职责 |
|---|---|
| `src/services/music/index.js` | 门面：合并 provider 状态与网易云登录态、能力声明、错误统一；`source==='netease'` 时**不走 IPC**，由调用方继续用 `@/api/*` |
| `src/services/music/remote.js` | 封装 `ipcRenderer.invoke('provider:invoke')`，解包信封，按 code 抛业务错误供页面 catch |
| `src/services/music/capabilities.js` | 每平台支持哪些 action（页面据此隐藏入口，避免"点了报 UNSUPPORTED"） |
| `src/components/ProviderSwitcher.vue` | 平台切换器（Navbar 用户菜单 + 设置页各一处引用），显示登录态（网易云＝renderer 合并判定）与不可用原因 |
| `src/views/loginProvider.vue` | QQ/酷狗扫码登录页（复用 `loginAccount.vue` 的 `qrcode` 依赖与样式模式）；路由 `/login/:source` |
| `src/utils/imageUrl.js` | `normalizeImageUrl(raw,{size,source,stripParam})` + `placeholderImage()`（详见 §5.6） |
| `src/components/AppImage.vue` | 统一图片组件：归一化 + 二次重试 + 占位 + dev 失败日志 |
| `scripts/diag-image-urls.mjs` | 图片 URL 抽样取证脚本（见 D.4 / F.3） |

**修改（渲染层，逐个小改）**
| 文件 | 改动 |
|---|---|
| `src/views/loginAccount.vue` | **P0 单独任务卡**：仅移除手机号/邮箱密码登录的 **UI 与入口**（模板中 `mode==='phone'/'email'` 区块、`other-login` 里的切换链接、`data` 中 `mode/email/password/countryCode/phoneNumber/smsCode/inputFocus` 与 `validatePhone/validateEmail/login/changeMode` 等仅密码登录用到的成员与 `loginWithPhone/loginWithEmail` import）。**扫码链路原样保留**：`getQrCodeKey`、`checkQrCodeLogin`、`handleLoginResponse`、`setCookies`、`QRCode.toString(...)`、轮询 800/801/802/803 判定、`fetchUserProfile/fetchLikedPlaylist` 跳转。`utils/auth.js`、`api/auth.js` 的导出**不动**（保留导出避免其它引用断裂） |
| `src/components/Navbar.vue` | 用户菜单加"平台切换/平台登录"入口；头像改 `AppImage`，默认头像 `http➜https` 或改本地占位（115 行） |
| `src/store/state.js` / `src/store/initLocalStorage.js` | `data` 增加 `activeSource: 'netease'`（无新 store 模块、无新 mutation） |
| `src/router/index.js` | 增加 `/login/:source`（`loginProvider`），既有 `/login` 路由不动 |
| `TrackListItem.vue`(122-128)、`CoverRow.vue`(109-115)、`Cover.vue`(19/69)、`MvRow.vue`(55)、`FMCard.vue`(65/96)、`DailyTracksCard.vue`(43)、`views/lyrics.vue`(359/362/714)、`utils/Player.js`(623/628)、`utils/filters.js`(63-70)、`views/artist.vue`(5/259)、`components/TrackList.vue`(6)、`views/playlist.vue`(9/144)、`views/library.vue`(6)、`views/album.vue`(6)、`views/loginUsername.vue`(36) | 全部走 `normalizeImageUrl` / `AppImage`，去掉裸 `?param=` 拼接 |
| `src/utils/db.js`(100-106) | 三行封面"预热" `axios.get` 改为 `normalizeImageUrl` 并 `catch(()=>{})`（现状无 catch，失败会产生 unhandled rejection 噪音） |
| `src/utils/request.js` / `utils/auth.js` / `api/*` | **不改**（冻结区） |

### B.6 如何保证"默认仍是网易云、0.4.11 行为不变"
1. `activeSource` 默认 `'netease'`、`enabledSources` 默认 `['netease']` → 骨架上线后**用户可见行为零变化**（切换器可默认隐藏）。
2. 网易云登录/请求/播放入口完全不经过新增代码路径（`request.js`、`loginAccount.vue` 扫码链路、`api/*`、`Player.js` 的网易云逻辑不动）。
3. 新增代码全部 fail-safe：`provider:invoke` 永不 reject；registry lazy require 失败只影响该平台；`AppImage` 失败只换占位不影响交互。
4. 改动面限于"图片 URL 生成"与"登录页移除密码入口"两个确定性变更（P0 纯收益），不动业务数据流。

---

## C. 各平台扫码登录可行性初评

> 声明：以下均为**非官方网页端接口**，可能违反平台用户协议/条款，受风控、验证码、签名与改版影响；本文不提供也不在代码固化任何逆向得到的密钥/签名算法；接口细节以实测抓包为准（标【待实测】）。产品保留"仅网易云"可用状态，避免平台封禁导致整套不可用。

### C.1 网易云（已实现，P0 保留）
- 现状链路：`loginAccount.vue:235-296` → `/login/qr/key` → 前端 `qrcode` 渲染 `https://music.163.com/login?codekey=xxx` → 1s 轮询 `/login/qr/check`（801/802/803/800）→ `setCookies` → `loginMode='account'` → `fetchUserProfile`。**扫码链路与登录态判定冻结保留**；P0 仅按已确认决策移除密码登录 UI/入口。
- **"不占设备数"语义须向用户澄清**：该流程拿的是**网页端**登录 cookie（`MUSIC_U`），不启用客户端 SDK 协议登录，因此不占用手机端/桌面客户端的登录名额；但网易云账号侧仍有"登录设备管理"，网页端登录是否计入、计入上限多少 **【待实测，需用户用自己的账号在「账号安全-登录设备」对照确认】**。**不要承诺"绝对不占任何设备数"**，准确表述是"与网页版登录方式一致"。
- **会话维护**：现状无任何续期，只有 301 → `doLogout()`（request.js:78-95）。`api/auth.js:94` 已有 `refreshCookie()`（`/login/refresh`）但**从未调用**。建议 P2 评估"启动/临期静默刷新"，需实测是否触发风控；MVP 不做自动刷新，仅保留"过期可感知 + 跳登录页"（已实现）。
- **退出**：`doLogout()`（auth.js:46-56）已调 `/logout` 并清 cookie/localStorage，保留；多平台后补一条规则：**切平台不得触发 `doLogout`**（否则把网易云踢掉）；退出仅清当前平台。

### C.2 QQ 音乐（P1，【已确认】分期）
- 结论：**可行性中，成本中等偏高，必须实测；P1 只做"扫码登录 + 账号态 + 平台切换 + 只读检索/歌单"，`track.playUrl` 默认关，播放与音质后置。**
- 大致链路（社区常见路线，**所有 URL/参数名必须实测确认，勿直接抄**）：
  1. 申请二维码：调 `y.qq.com` 域二维码接口，返回二维码图片 + 设置 `qrsig` 类 cookie【待实测】；
  2. 由响应 cookie 计算 `ptqrtoken` 类校验参数，并携带 `uin`/`aid` 等参数【待实测：字段名与算法】；
  3. 轮询扫码状态接口（`ptqrlogin` 形态），返回 `ptuiCB('状态码', ...)` 文本；成功时给出含 `uin`/`p_skey` 的跳转地址【待实测：状态码全集与失效/重试语义】；
  4. 用返回凭证换取 `qqmusic_key`（`qm_keyst`）、`skey`、`p_skey`、`p_uin`、`uin` 等会话 cookie【待实测】；
  5. 业务接口（`u.y.qq.com` / `c.y.qq.com` 形态，返回 `req_0.data`）多数需 `format=json`、`uin`、`g_tk`（由 `skey`/`p_skey` 经固定哈希算出）【待实测：哪些接口需要 g_tk / sign】。
- 关键风险：**风控/验证码**（轮询过快、UA/Referer 异常、指纹参数不足会返回"需验证码/二维码失效"→ 映射 `CAPTCHA_REQUIRED`，MVP 明确不支持验证码流程）；**签名与改版**（`g_tk`/`sign`、域名、字段均未公开且会变 → 集中于 `endpoints.js` 单点修复 + `PARSE_ERROR` 兜底）；**播放地址**（多数返回试听/空，且有 IP 绑定与时效，**不得伪造可播** → `NO_PLAY_URL` + UI 置灰；P1 默认关开关）；**合规**（非官方接口，登录页需明确提示"非官方方式、存在失效可能"）。
- 分期：`auth.qr.create/poll` + `auth.session.status/logout` + `user.profile` 先通（验证"网页扫码"核心诉求）→ `playlist.list/detail` + `search.tracks` + `track.detail`（只读展示）→ `track.playUrl` 独立开关默认关 → 播放/音质 P2 之后。

### C.3 酷狗音乐（先 spike，通过才进 P2）
- 结论：**可行性低-中，不确定性最高；不直接进 P1/P2 排期。先做 ≤1 人日 spike，通过才进 P2，不通过直接砍并向用户说明。**
- 不确定点（均需实证）：网页端是否有可用扫码登录入口（网页侧以手机号/验证码、微信为主，PC 客户端扫码链路的域名与参数与网页域不同）；token 体系（`token`/`userid`/`dfid` 等字段名）与请求签名（`signature`/`clienttime`/`mid`/`appid` 形态）需逆向且风控更严；返回字段与网易云差异大，适配成本高。
- **Spike 验收标准（任一不满足即砍）**：① ≤5 步跑通"取二维码 → 轮询 → 拿到可用 cookie → 拉到用户信息"；② cookie 有效期内稳定调用 ≥1 个列表接口；③ 不依赖注入浏览器 JS 环境。否则平台不做（选择器里不出现或显示"暂不支持"）。

### C.4 风险隔离（跨平台）
- 平台适配器**默认关闭**（`enabledSources` 白名单），单平台可独立关闭，不影响网易云。
- 平台特有接口集中在 `providers/<id>/endpoints.js`，一处失效一处修。
- 全链路只认 `{ok, error.code}`；上游改版 → `PARSE_ERROR` + 降级文案，不白屏、不崩播放。
- 不引入任何第三方逆向签名/代理服务；不内置他人 API 密钥；不做验证码绕过；**不承诺 VIP 与版权受限内容**。

---

## D. 图片加载失败：根因假设与最小修复设计（P0）

### D.1 根因假设（按概率排序，含代码位置）

| # | 假设 | 证据锚点 | 概率 | 判定方法 |
|---|---|---|---|---|
| H1 | **`?param=` 裸拼接撞上"已有 query 的 URL"→ 非法 URL**（`...jpg?param=300y300?param=512y512`）；网易云部分接口直接返回带尺寸 query 的封面/头像 | `filters.js:63-70`（`imgUrl + ?param=`）；`CoverRow.vue:114`；`TrackListItem.vue:127`；`Navbar.vue:114`；`Player.js:623/628`；`lyrics.vue:359/362/714`；`DailyTracksCard.vue:43`；`FMCard.vue:67/98`；`artist.vue:259` | 高 | 抽样打印真实响应 URL 看是否含 `?`；`curl -I` 对比两种拼接的 HTTP 码 |
| H2 | **`undefined`/空串参与拼接**：`al` 缺失、`picUrl` 为空串（`??` 不拦空串）、`al` 为 undefined 时 `TrackList.vue:6` 直接抛错 | `TrackListItem.vue:122-128`（`??` + `''` → `'?param=224y224'` 指回当前页）；`CoverRow.vue:109-115`（全字段缺失 → `undefined?param=512y512`）；`Player.js:623`（无 `?.`）；`TrackList.vue:6` | 高 | 在 `normalizeImageUrl` 前打印入参；看 Network 是否出现 `http://localhost:27232/undefined?param=...` |
| H3 | **写死的 `http://s4.music.126.net/...` 老默认头像/默认封面**（可能已下线或被拦截，对得上"右上角头像裂图"） | `Navbar.vue:115`；`CoverRow.vue:110`（另一硬编码 `p2.../18686200114669622.jpg`）；`TrackListItem.vue:126` | 中高 | `curl -I` 这两个硬编码地址；看 Network 状态码 |
| H4 | **`loading="lazy"` + 容器/`v-show`/`transition` 导致图从未触发加载**（"部分歌曲封面裂图"典型特征：滚动后或隐藏面板内出现） | `TrackListItem.vue:13`、`Cover.vue:19`、`CoverRow`、`Navbar.vue:49`、`ModalAddTrackToPlaylist.vue:20` 等大量 `loading="lazy"` | 中 | 把失败元素改 eager 对比；**Network 里完全没有该请求 = H4**，有请求但失败 = H1/H2/H3/H5/H6 |
| H5 | **网络/代理/DNS**：用户设了 `settings.proxyConfig`，或 `s4/p2.music.126.net` 被本地网络污染/拦截 | `ipcMain.js:263-280`（setProxy）、`background.js:402-407`、`request.js:52-55` | 中 | 看 DevTools 错误类型：`ERR_NAME_NOT_RESOLVED`/`ERR_PROXY_CONNECTION_FAILED`/`ERR_BLOCKED_BY_CLIENT`；关代理重试 |
| H6 | **缓存里的旧 `picUrl` 已 404**（Dexie 历史缓存）；且 `db.js:104-106` 三行预热请求无 catch | `utils/db.js:100-106`、`:138-145` | 中低 | 清 IndexedDB 后对比；Network 看 404 |
| H7 | **协议升级逻辑对 `//host` 协议相对 URL 拼坏**（`'https'+url.slice(4)`），当前少见、多平台后必现 | `filters.js:66-68`（slice(0,5)/slice(4)）；`MvRow.vue:55`；`CoverRow.vue:114` | 低 → 高(P1) | 单测喂 `//p1.music.126.net/x.jpg` |
| H8 | 图床对超大尺寸 `?param=1024y1024` 偶发 403/限流 | `lyrics.vue:359`、`db.js:106`、`playlist.vue:9`、`artist.vue:5` | 低 | 大尺寸 URL 批量 HEAD 抽样 |

> 排除项：`webSecurity:false`（background.js:192）意味着 CORS/混合内容**不是**根因；生产实际加载 `http://localhost:27232`（background.js:258-263），`app://` 协议未真正用于页面，故"源/协议"问题可排除。

### D.2 最小修复设计

**1) 新增单一入口工具 `src/utils/imageUrl.js`（冻结签名，见 §5.6）**
```js
/**
 * 归一化任意来源的图片地址：协议、已有 query、尺寸参数、平台差异统一处理。
 * @param {string|undefined|null} raw
 * @param {{size?: number, source?: 'netease'|'qq'|'kugou'|string, stripParam?: boolean}} [opts]
 *        size 默认 0；source 默认 'netease'；stripParam 默认 false（语义见 §5.6，v1.2 冻结）
 * @returns {string|null} 可直接用于 <img src>；无法得到有效地址返回 null（调用方走占位）
 */
export function normalizeImageUrl(raw, opts = {}) { /* ... */ }
export function placeholderImage() { /* 内联 data:image/svg+xml 占位，不新增二进制资源 */ }
```
规则（实现时关键处中文注释，按顺序；幂等：`normalize(normalize(x)) === normalize(x)`；完整冻结语义见 §5.6）：
1. 空值/非字符串/`'undefined'`/`'null'` → `null`（**根治 H2**）；`data:`/`blob:` 原样返回；
2. 协议相对 `//host/...` → `https:` 拼接（**根治 H7**）；`http:` → `https:` 仅对已知支持 https 的图床白名单（未知域名保留原协议，防"升级反而全挂"）；
3. `stripParam:true` → 删除尺寸参数（`AppImage` 失败重试原图用）；`size>0` → 先删已有 `param` 再按来源追加一组 `param=<size>y<size>`（仅 netease 追加，未知来源不追加，**根治 H1**）；`size=0`/缺省 → **保留**原 `param`（避免 `Cover.vue` 这类上游已带尺寸的入参被剥成全尺寸原图），但 `param` 值含 `?` 的脏值强制删除；
4. 解析失败 → 原样返回（不抛错）；
5. 不再把 `s4.music.126.net` 等老地址作为唯一兜底（**处理 H3**）。

**2) 统一失败回退：`src/components/AppImage.vue`**
- props：`src`（原始串）、`size`、`source`、`fallback`、`lazy`（默认 `true`；列表外/`v-show` 内传 `false`）。
- 行为：首次 `normalizeImageUrl(src, { size, source })` → onerror 第 1 次重试 `normalizeImageUrl(src, { size, source, stripParam: true })`（去掉尺寸参数的原图）→ 仍失败用 `placeholderImage()` 内联 SVG（计数器上限 2，绝不死循环）→ dev 下 `console.debug('[img-fallback]', raw, err)` 供取证。
- 替换范围：`TrackListItem`/`CoverRow`/`Cover`/`MvRow`/`FMCard`/`DailyTracksCard`/`Navbar`(avatar)/`ModalAddTrackToPlaylist`/`playlist.vue`/`album.vue`/`artist.vue`/`library.vue`/`loginUsername.vue` 的封面与头像；`Cover.vue` 的 `shadowStyles`（69 行 CSS `background-image`）也要过一次 `normalizeImageUrl`（CSS 无法监听 error，失败仅无模糊光影，可接受）。

**3) 关键注意点**
- **懒加载**：`loading="lazy"` 只给长列表项；`v-show`/`transition`/横向容器内用 eager（H4）。这是最易"看起来好了其实是巧合"的点，验收矩阵单列一项。
- CSS `background-image` 无法兜底；凡内联 `url(...)` 处先经归一化。
- **`Player.js:623/628` 是热点**（进入系统媒体信息/通知）：只做 `normalizeImageUrl(track.al?.picUrl)`，**不加错误处理**（不在 DOM，无法监听 error）；顺带修 `track.al.picUrl` 无 `?.` 的潜在 TypeError。
- **不要整体去掉网易云 `param`**：它是缩略图机制，去掉会让列表加载几十倍数据量；只处理"已有 query / 空值"。
- **跨域/Referer**：当前 `webSecurity:false` 不拦 CORS，但**不要依赖**；QQ/酷狗图床若校验 Referer，需主进程代取（P2 评估，属新增 action，P0 不做，先实测）。
- **验收口径**：网络正常时封面/头像 100% 有图；失败时 100% 有占位；控制台无 unhandled rejection。

### D.3 修复优先级
P0 必做（低风险纯收益、与多平台解耦）：`imageUrl.js` + `AppImage.vue` + 9 类拼接点替换 + 默认头像 https/占位 + `db.js` 加 catch。多平台封面差异（D.2 规则 4）随 P1 QQ 接入补齐。

### D.4 无用户账号条件下的取证与验收
1. **本地缓存取样（不需要账号）**：用户本机 IndexedDB `yesplaymusic` 已有 `trackDetail`/`album` 缓存，含历史真实 `picUrl`。给用户一段**只读** Console 片段（实现阶段随 `scripts/diag-image-urls.mjs` 一起提供）导出 URL 列表回贴。
2. **匿名接口抽样（不需要账号）**：`scripts/diag-image-urls.mjs` 直接请求 `http://127.0.0.1:10754` 的匿名可用接口（公开搜索/榜单/推荐类，具体可用性【待实测】）取 ≥200 条样本，每条生成 4 变体 `{原件, +param, 去param, https化}` 批量 HEAD/GET，输出 `{200/403/404/other}` 分布、`content-type` 是否 `image/*`、字节数，以及命中 H1/H2/H3 的占比。
3. **DevTools 三问（用户 30 秒可答，最关键）**：失败封面在 Network 中 ① 有没有请求？② 状态码/错误类型（403/404/`ERR_*`）？③ 请求 URL 长什么样？——三问即可唯一锁定 H1~H6 中哪一类，比猜快得多。
4. **自动化**：`normalizeImageUrl` 单测（不引框架，覆盖 H1/H2/H7 + `size=0`/`size>0`/`stripParam:true`/`data:`直通 + 幂等性，用例清单见 §5.6）；页面级手工矩阵（见 F.2）。

---

## E. 分阶段实施建议（【已确认】）

### E.1 P0（1 个迭代内，不含 QQ/酷狗任何业务逻辑）
1. **图片修复全量**（D.2）+ 单测 + 取证脚本；
2. **契约冻结**：`types.js` + 信封/错误码/action 白名单 + `registry.js` + `sessionStore.js` + `httpClient.js` + `netease` 占位适配器 + `ipc.js`（契约见 §5）；
3. **登录页精简（单独小任务卡）**：`loginAccount.vue` 移除手机号/邮箱密码登录 UI 与入口，**扫码全流程回归**（`getQrCodeKey → QRCode 渲染 → loginQrCodeCheck 轮询 → 803 → setCookies → loginMode='account' → fetchUserProfile → 跳 /library`）；
4. **renderer 骨架**：`data.activeSource`、`ProviderSwitcher.vue`（仅网易云，可默认隐藏）、`/login/:source` 路由骨架、`services/music/*` 门面与状态合并、`GET /providers/health`；
5. **回归**：网易云扫码→library→播放→歌词→登出全链路行为不变；`yarn serve`（web 模式）不坏。
> P0 目的：**把接口契约定死**，P1 才能并行开发。禁止 P0 上线 QQ 功能。

### E.2 P1（QQ 音乐，灰度）
1. QQ `auth.qr.create/poll` + `auth.session.status/logout` 打通（先只验证登录态＝用户核心诉求的证明点）；
2. 平台切换器接入 QQ，落实 §B.4 切换语义（停播清队列 / 不自动回退 / 退出只清该平台）；
3. 再开只读：`user.profile` → `playlist.list/detail` → `search.tracks` → `track.detail`；
4. `track.playUrl` 独立开关（**默认 off**），`NO_PLAY_URL` 正常化 + UI 置灰；播放与音质整体后置；
5. 页面接入按功能单元逐个推进，未接入处显示"该页面暂仅支持网易云"而非报错；
6. 风控退避（`RATE_LIMITED` 指数退避 ≤2 次）+ 日志脱敏；`enabledSources` 白名单 + 单平台开关；
7. 验收：切到 QQ → 扫码 → 显示昵称/头像 → library 显示 QQ 歌单 → 切回网易云仍登录可用（互不踢）。

### E.3 P2（不确定性最高，可砍）
1. **酷狗 spike（≤1 人日，通过才进 P2 排期）**，按 C.3 标准决定去留；
2. 非网易云缓存落 Dexie v5（`source` 复合 key）——仅当非网易云使用频次高、内存缓存不够时；
3. 网易云 cookie 临期静默刷新（`/login/refresh` 已有，需实测风控）；
4. 跨平台聚合搜索 / 歌单互导入 / 跨平台播放队列（**默认不做**，除非用户明确要求）；
5. 播放与音质（VIP/高码率/本地解码）——**整体后置**，且不承诺版权受限内容；
6. cookie 加密（升级 Electron 换 safeStorage）、`webSecurity:false` 安全债专项。

### E.4 主要技术风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| QQ/酷狗为非官方接口，随时改版或封禁 | 功能不可用，甚至牵连账号风控 | 默认可关闭、单平台开关、契约只用 `error.code`、`endpoints.js` 单点集中、文案标注"非官方"；**不承诺 VIP/版权内容** |
| 逆向细节开发前无法确定（签名/风控/验证码） | P1 工期不确定，可能"连登录都过不去" | 先做 ≤2 人日 spike 验证"只登录取 cookie"；不过则 P1 重排，先交付 P0 骨架+图片修复 |
| 新旧两套网易云实现分叉 | 状态不一致、Bug 双份修 | 网易云适配器只做 `status()`（`session.known=false`），其余 `UNSUPPORTED`；登录态仍归 `utils/auth.js`；禁止开发自行接第二套 |
| 主进程伪造/缓存 `loggedIn` 造成"假登录" | 状态错乱、UI 骗用户 | 已确认：`session.known=false` 必须如实上报，由 renderer 合并；主进程禁止读 renderer 存储 |
| `activeSource` 双写不一致 | UI 与请求不同源 | 主进程为权威；启动时校正；切换只走单一函数（切换器→IPC→写主进程→回写 renderer） |
| 跨平台混播/封面错配/缓存 key 冲突 | 数据串台，用户信任崩塌 | 切换先停播清队列（已确认）；`uid = source:id`；非网易云不落 Dexie |
| Electron 13 / Node 14-16 ABI 与依赖兼容 | 打包失败或运行时报错 | 优先零新增依赖；必须引依赖需验证 ABI；`electron:build-mac` 必须过 |
| cookie 明文落盘（Electron 13 无 safeStorage【待实测】） | 本机凭证泄露面 | 0600 + 不进 renderer + 日志脱敏 + UI 说明；P2 换 safeStorage |
| 图片修复改成"全部 eager"导致长列表性能回退 | 滚动卡顿 | long list 保留 lazy，仅修 `v-show`/容器内；Performance 面板对比 |
| 移除密码登录 UI 时误删扫码共享逻辑 | 打挂登录入口（最高危） | 单独任务卡 + 最小 diff + 扫码全流程回归（F.2 首三项）+ 不允许改 `utils/auth.js`、`api/auth.js` |
| 并行开发手改契约 | 多人冲突返工 | 见 §5 / F.4 冻结声明 |

### E.5 决策记录（本轮确认结果）
| # | 取舍 | 状态 | 结论 |
|---|---|---|---|
| 1 | MVP 平台范围与分期 | **【已确认】** | P0＝图片修复 + 契约/骨架 + 网易云冻结（含登录页精简）；P1＝QQ 扫码登录/切换 + 只读内容（`track.playUrl` 默认关）；酷狗 ≤1 人日 spike，通过才进 P2；播放/音质后置 |
| 2 | 统一数据模型 | 按原推荐执行（用户本次未提出变更） | NCM-shape + `source`/`uid`；若改中性模型需重评工期（20+ 组件改写） |
| 3 | 平台切换与退出语义 | **【已确认】** | 切换＝暂停并清空当前播放队列、不跨平台混播、不自动回退网易云；退出仅清该平台 |
| 4 | 合规与承诺边界 | 按原推荐落实 | 只做网页端扫码会话、不做验证码绕过、不接第三方逆向签名服务、不承诺 VIP/版权受限可播（`track.playUrl` 默认关，播放/音质后置）；QQ/酷狗默认可关闭 |

---

## F. 验证方式

### F.1 构建与静态检查
- `yarn lint`（husky 已配 prettier/lint，沿用既有风格）；
- `yarn serve`（**web 模式**，确认新增代码不破坏纯 web；凡 `IS_ELECTRON` 分支必须判空）；
- `yarn electron:serve`：主进程启动日志确认 NCM API 10754 + Express 27232 + providers 注册成功；
- `yarn electron:build-mac`：打包通过、无新增 native 依赖 ABI 问题；
- 控制台零新增 warning/error、无 unhandled rejection（`db.js:104-106` 修复后应消失）。

### F.2 手工测试矩阵
| 场景 | 步骤 | 期望 |
|---|---|---|
| **登录页精简** | 打开登录页 | 只有扫码入口与二维码；**不存在**手机号/邮箱密码输入与切换链接 |
| **扫码全流程回归** | 打开登录页 → 手机扫码 → 确认 | 二维码渲染正常；文案 801 待扫码 / 802 已扫描待确认 / 803 登录成功 / 800 失效自动刷新；成功后写入 cookie、`loginMode='account'`、`fetchUserProfile`、跳 `/library` |
| 默认路径不变 | 清 localStorage 冷启动 → 登录页 | 默认渲染网易云二维码；登录成功进 library；无多余入口 |
| 平台选择器 | 用户菜单/设置页 | P0 仅网易云（可默认隐藏开关）；P1 显示 QQ 登录/切换态；关闭的平台不出现或置灰带原因 |
| **网易云登录态来源** | P0 登录后打开切换器 | 网易云登录态来自 renderer `isAccountLoggedIn()`，与 `/providers/health` 的 `session.known=false` 不冲突、不出现"假未登录/假已登录" |
| 切换平台 | 网易云播放中切 QQ | 立即停播、队列清空、无封面/进度残留；未登录→`/login/qq`，已登录→library |
| 切回 | QQ → 网易云 | 网易云**仍登录**（未被登出），可继续播放 |
| 会话过期 | 删除 `providers/qq.json` 或改坏 cookie 后触发 QQ 请求 | `SESSION_EXPIRED` → toast + 跳 QQ 登录页；**不自动回退网易云**；不崩 |
| 平台不可用 | 临时破坏 qq adapter 语法后启动 | 应用正常启动、网易云可用、QQ 置灰并显示原因 |
| 图片-正常 | library/搜索/歌单/专辑/歌词/全屏播放器 | 封面头像 100% 有图；无 `?param=..?param=..` 形态 URL；**网格封面（Home/CoverRow）请求 URL 必须带 `?param=512y512`（不可退回全尺寸原图）**，详情页（playlist/album）封面保持 `?param=1024y1024` |
| 图片-失败 | 断网浏览 + 塞非法 URL | 全部显示占位 SVG，布局不塌，dev 日志有 fallback，无死循环 |
| 图片-懒加载 | 长列表快滚 + 隐藏面板内封面 | 无"该出图却空白"；能区分真假失败（Network 有无请求） |
| 播放回归 | 网易云播放/切歌/私人 FM/歌词/封面 | 与 0.4.11 完全一致 |
| 退出登录 | 网易云退出（P1 后：QQ 退出） | 清 cookie/localStorage、`/logout` 被调；**只清该平台**，其它平台会话不受影响 |

### F.3 脚本与接口健康检查
- **健康检查**：`curl -s http://127.0.0.1:27232/providers/health`
  期望（P0，默认仅网易云）：
  `{"ok":true,"data":[{"id":"netease","name":"网易云音乐","available":true,"session":{"known":false}}]}`
  P1 开启 QQ 但未登录时追加：`{"id":"qq","name":"QQ音乐","available":true,"session":{"known":true,"loggedIn":false,"state":"logged_out"}}`；已标记失效时 state 为 `expired`；未启用时为 `available:false,"reason":"disabled"`。P1 完整三态以 §G.4 为准。
  **注意**：网易云 `loggedIn` 不在本接口出现（`session.known=false`），由 renderer 用 `utils/auth.js` 合并。
  验的是"provider 初始化不阻塞启动、失败可降级、上报不造假"。
- **图片取证**：`node scripts/diag-image-urls.mjs`（服务在跑时执行），输出 4 变体状态码分布；验收阈值：抽样 ≥200 条，`normalizeImageUrl` 后 `image/*` 200 率 ≥99%，裸拼 `+param` 对照组应出现明显失败样本（若对照组无失败，说明本机复现不到，请按 D.4 第 3 条做 DevTools 三问）。
- **适配器冒烟**：`node scripts/provider-smoke.mjs qq`（纯 Node 直跑 adapter，不经 Electron）→ 输出 `auth.session.status`（不触网）/ `auth.qr.create`（触网，需用户允许时手动跑一次），用于回归"接口改了没有"。
- **单测**：`node tests/imageUrl.test.mjs`（不引框架，覆盖 H1/H2/H7 + 幂等性）。
- **脱敏检查**：grep 新增代码 `console`，确认无 cookie/token 明文。

### F.4 契约冻结与变更流程
- 冻结内容＝**§5 全部**（P0 冻结契约）。
- **变更流程**：任何变更必须更新本文件 §5 + 团队内通知全部受影响开发（渲染层/主进程/验收）并同步任务描述与 `deliverables/01-requirements.md`；**禁止口头约定**、禁止只在代码里改契约。
- **完全冻结区**：`utils/request.js`、`utils/auth.js`、`api/*` 既有行为，以及 `views/loginAccount.vue` 的**扫码链路与登录态判定**（`getQrCodeKey`/`checkQrCodeLogin`/`handleLoginResponse`/`setCookies`/轮询码值判定）。该文件仅授权"移除密码登录 UI 与入口"这一项变更（P0 单任务卡），其它任何修改需用户明示同意。

---

## 5. P0 冻结契约（最终版）

> 本节为 P0 冻结的唯一权威描述；§B/§D 中与此重复的表述如有差异，以本节为准。

### 5.1 IPC 通道
| 通道 | 方向 | 载荷 | 说明 |
|---|---|---|---|
| `provider:invoke` | `ipcRenderer.invoke` | `{ source, action, params }` → `{ ok, data?, error? }` | 唯一业务调用入口，action 白名单 |
| `provider:health` | `ipcRenderer.invoke` | 无 → `{ ok, data: ProviderStatus[] }` | 只读探测，不触网 |
| `provider:session-changed` | main → renderer 主动推送 | `{ source, status, reason? }` | 主进程持有的会话变化（如 QQ 过期/被踢）时通知 renderer |

约束：
- `provider:invoke` **永不 reject**（统一 `{ok:false}`），避免 renderer unhandled rejection；
- 主进程**不读取** renderer 的 `localStorage`/`document.cookie`，**不代为判定网易云登录态**；
- 主进程**不提供通用网络能力**：没有 `http.get`/`fetch.url` 之类 action；`params` 不得含 `url`/`headers`/`cookie`/`referer`；
- `provider:invoke` 的 `source` 必须命中白名单（当前 `['netease']`；P1 加 `'qq'`），否则 `PROVIDER_UNAVAILABLE`；
- 现有 `ipcMain.handle('unblock-music')` 等既有通道不受影响。

### 5.2 信封
```jsonc
// 成功
{ "ok": true, "data": { /* 由 action 定义 */ } }
// 失败
{ "ok": false, "error": { "code": "SESSION_EXPIRED", "message": "登录已过期，请重新扫码", "retryable": false } }
```
`message` 仅用于展示/日志，**不得**包含 cookie/token/手机号等敏感信息；`retryable` 为 true 时 renderer 才允许自动重试（≤2 次，指数退避）。

### 5.3 错误码表（10 个，新增需升版本）
| code | 含义 | renderer 应对 |
|---|---|---|
| `UNSUPPORTED` | 该平台未实现此 action | 隐藏/禁用入口（配合 `capabilities.js`） |
| `NOT_LOGGED_IN` | 未登录 | 跳 `/login/<source>` |
| `SESSION_EXPIRED` | 会话失效/被踢 | toast + 跳 `/login/<source>`；**不自动回退网易云** |
| `RATE_LIMITED` | 上游限流/风控 | 指数退避重试 ≤2 次 + 提示 |
| `CAPTCHA_REQUIRED` | 需要验证码/二次验证 | 明确提示"该平台暂不支持验证码流程"（MVP 不做） |
| `UPSTREAM_ERROR` | 上游返回非预期码 | toast + 保留上屏数据 |
| `NETWORK_ERROR` | 网络/超时 | 重试按钮 |
| `PARSE_ERROR` | 响应结构变化（上游改版） | 记日志 + "平台接口可能已变更" |
| `NO_PLAY_URL` | 无版权/VIP/仅试听 | 置灰该曲，**不伪造可播** |
| `PROVIDER_UNAVAILABLE` | 适配器未加载/被开关关闭/未在白名单 | 切换器置灰 + 显示 `reason` |

### 5.4 action 白名单（按分期启用）
| action | params（类型/上限） | data | 分期 |
|---|---|---|---|
| `auth.qr.create` | `{}` | `{ key, qrContent, expiresIn }` | P1(QQ) |
| `auth.qr.poll` | `{ key: string }` | `{ state: 'waiting_scan'\|'scanned'\|'confirmed'\|'expired'\|'success', message?: string }` | P1 |
| `auth.session.status` | `{}` | `{ loggedIn: boolean, user?: User }` | P1 |
| `auth.logout` | `{}` | `{ ok: true }` | P1 |
| `user.profile` | `{}` | `User` | P1 |
| `playlist.list` | `{ limit?: number (≤100) }` | `Playlist[]` | P1 |
| `playlist.detail` | `{ id: string \| number }` | `{ playlist: Playlist, tracks: Track[] }` | P1 |
| `search.tracks` | `{ keywords: string (≤100), limit?: number (≤100), offset?: number }` | `{ tracks: Track[], total: number }` | P1 |
| `track.detail` | `{ ids: string[] (≤100) }` | `{ tracks: Track[] }` | P1 |
| `track.playUrl` | `{ id: string \| number, quality?: number }` | `{ url, bitrate, expiresAt }`；无版权/VIP 时返回 `NO_PLAY_URL`（正常结果） | P1，**默认关** |
| `album.detail` / `artist.detail` | `{ id: string \| number }` | 对象 | P2 |

注：`netease` 对所有 action 一律返回 `UNSUPPORTED`（其登录与请求走既有 `api/*` + `request.js` + `loginAccount.vue`，不经过本契约）。

### 5.5 Provider / ProviderStatus typedef（`src/electron/providers/types.js`）
```js
/**
 * @typedef {Object} ProviderSession
 * @property {boolean} known        // 主进程是否掌握该平台会话状态；true 才可读 loggedIn
 * @property {boolean} [loggedIn]   // 仅 known=true 时提供，必须如实反映本地会话，不得伪造
 */

/**
 * @typedef {Object} ProviderStatus
 * @property {string} id
 * @property {string} name
 * @property {boolean} available               // 适配器加载成功且开关启用
 * @property {string} [reason]                 // available=false 时给出：'disabled' | 'load_failed' | ...
 * @property {ProviderSession} session         // 网易云固定 {known:false}
 * @property {string} [lastErrorCode]          // 最近一次 invoke 的 error.code（供诊断）
 */

/**
 * @typedef {Object} Provider
 * @property {string} id            // 'netease' | 'qq' | 'kugou'
 * @property {string} name
 * @property {string[]} actions     // 白名单，registry 校验
 * @property {() => Promise<ProviderStatus>} status   // 只读本地状态，禁止发起上游请求
 * @property {(action: string, params: object) => Promise<any>} invoke // 失败抛 ProviderError{code}
 */
```
- **网易云示例（P0 实际返回值）**：`{ id:'netease', name:'网易云音乐', available:true, session:{ known:false } }`。
- **renderer 合并规则（`services/music/index.js`）**：`loggedIn = status.session.known ? !!status.session.loggedIn : isAccountLoggedIn()`（网易云分支走 `utils/auth.js`）。UI 一律读合并结果，不直接读 provider 原始字段。

### 5.6 `normalizeImageUrl` / `AppImage` / `Cover`（P0 冻结，v1.2 / v1.3 修订）

**签名（v1.2 冻结）**
```js
/**
 * @param {string|undefined|null} raw
 * @param {{size?: number, source?: 'netease'|'qq'|'kugou'|string, stripParam?: boolean}} [opts]
 *   - size: 默认 0（0/缺省 = 保留原 param）；>0 = 设定目标尺寸
 *   - source: 默认 'netease'
 *   - stripParam: 默认 false；true = 删除尺寸参数（供失败重试原图）
 * @returns {string|null}
 */
export function normalizeImageUrl(raw, { size = 0, source = 'netease', stripParam = false } = {}) {}
```
**规则（按执行顺序，冻结）**
1. **空值防护**：`raw` 非字符串 / 空串 / `'undefined'` / `'null'` / 纯空白 → 返回 `null`（调用方用 `placeholderImage()`）；
2. **特殊 URI 直通**：`data:`、`blob:` 开头 → **原样返回**，不做任何加工；
3. **协议归一**：协议相对 `//host/...` → `https:` + 原串；`http:` → `https:` **仅对白名单图床域名**（未知域名保留原协议，防"升级反而全挂"）；
4. **尺寸参数三分支**：
   - `stripParam === true`：删除已有的 `param`（尺寸）查询参数，其余 query 保留 → 用于 `AppImage` 失败后的原图重试；
   - `size > 0`：**先删除已有 `param`**，再**仅当 `source === 'netease'`** 追加一组 `param=<size>y<size>`；未知来源/QQ/酷狗（尺寸形态【待实测】）**不追加**，保持原 URL；
   - `size === 0`（或缺省）：**保留原有 `param`**（避免 `Cover.vue` 这类上游已带尺寸的入参被剥成全尺寸原图）；但若 `param` 值本身含 `?`（历史脏值，如 `?param=300y300?param=512y512`）→ **强制删除**该脏 `param`；
5. **解析失败不抛异常**：`URL` 解析失败时原样返回 `raw`（仅做前 3 步的字符串级处理）；
6. **兜底**：不再把 `s4.music.126.net` 等老地址作为唯一兜底。
**兜底性质（保持 v1.1 承诺）**：**幂等**（`normalize(normalize(x)) === normalize(x)`）；**不抛异常**；`null` 仅表示无有效地址。

- `placeholderImage()`：返回内联 `data:image/svg+xml` 占位（不新增二进制资源文件）；**必须 CSS `url()` 安全**（禁 `(`/`)`/引号，见下方 v1.3 补充）。
- `AppImage.vue` props：`src`（原始串，**传原始值**，组件内部归一化）、`size`、`source`、`fallback`、`lazy`（默认 `true`，容器/`v-show` 内传 `false`）；失败策略：`normalizeImageUrl(src,{size,source})` → 失败重试 1 次 `normalizeImageUrl(src,{size,source,stripParam:true})` → 仍失败显示占位，重试计数上限 2。
- 单测需覆盖：`size=0` 保留原 param、`size=0` 且 param 脏值（含 `?`）被删、`size>0` 仅 netease 追加、`stripParam:true` 删 param 保留其它 query、`data:`/`blob:` 直通、`//`→`https:`、空值→`null`、幂等性。

**v1.3 裁决补充（冻结）**
- **`Cover` 尺寸语义**：`Cover.vue` 新增可选 prop `size`（默认 `0`），透传给 `AppImage`；`CoverRow` 传 `:size="512"`（对应 U-007 之前 `CoverRow` 的 `512y512` 语义）。**严禁在 `Cover.vue` 内写死 512**：`playlist.vue:9` / `album.vue:6` 以 `| resizeImage(1024)` 传入且 `fixed-size="288"`（288pt 在 2x 屏 ≈576px），写死 512 会让详情页大封面降质；`size=0` 分支正是为这两处保留上游 1024 `param`。
  - 量化依据（`scripts/diag-image-urls.mjs` 200 条网易云真实样本）：原始串平均 **177KB**，带 `?param=224y224` 平均 **13KB**（≈13.6×）。故网格封面（Home/newsong/top/playlist/artist/album 列表）必须带 `size`，不得回退到"原始串不追加"。
- **上表 `Cover` 相关写法替代 v1.1 备注**：§D.2 早期备注"`Cover.vue` 传参不要给 `size`"**仅适用于 `playlist.vue`/`album.vue`/`artist.vue` 三个详情入口**（它们已自带 `param`）；`CoverRow`（网格）必须传 `size`。
- **`placeholderImage()` 必须对 CSS `url()` 安全**：返回的 data URI 中**不得**出现 `(`、`)`、单引号、双引号（`encodeURIComponent` 不编码圆括号，`rgba(...)` 会把 `Cover.vue` 的 `background-image: url(...)` 截断）。要求：用 `fill="#808080" fill-opacity="0.35"` 之类写法替代 `rgba()`，并在单测中断言占位串不含 `(` `)` `'` `"`。
- **Vue 2 模板表达式禁止可选链 `?.`**：模板表达式不经过 babel（webpack 4 / acorn 6 解析会在构建期 `Unexpected token`）。`?.` 只能出现在 `<script>`（computed/method/data）中，模板改为绑定 computed 结果。已按此落地：`TrackList.vue` 用 computed `rightClickedTrackPicUrl() { return this.rightClickedTrackComputed?.al?.picUrl ?? '' }`、模板 `:src="rightClickedTrackPicUrl"`（H2 同样根治，语义不变）。此约束适用于全部新增/修改模板。

**v1.3.1 实现反馈补录（冻结，不改上列判定）**
- **`Cover.shadowStyles` 必须带 `{ size: this.size }`**：`normalizeImageUrl(this.imageUrl, { size: this.size }) || placeholderImage(...)`；**不得写死 `size: 0`**——按 (b) 之后 `CoverRow` 传的是裸 picUrl（无 `param`），写死 0 会让网格的模糊阴影去下全尺寸原图（实测 177KB/张），而带 `this.size` 后网格=512 档、详情页（`size=0`）保留上游 1024，主图与阴影同 URL 复用浏览器缓存，只下一份。
- **`placeholderImage(kind = 'cover')` 可选参数**：`kind: 'cover' | 'avatar' | 'mv'`，无参默认 `'cover'`（向后兼容原签名）；`Cover` 按 `type === 'artist'` 传 `'avatar'`，`MvRow` 类封面传 `'mv'`。
- **`AppImage.source` 可为空串 + `inferImageSource(raw)` 导出**：`imageUrl.js` 导出 `inferImageSource(raw): 'netease' | ''`（`typeof raw === 'string'` 且 `URL` 解析成功、hostname 命中 `NETEASE_IMAGE_HOSTS` 才返回 `'netease'`；空值/脏串/未知域名/`data:`/`blob:` 一律 `''`）；`AppImage.resolvedSource = this.source || inferImageSource(this.src)`，`source` 为 `''` 时按契约"未知来源不追加尺寸参数"原样返回；`source === 'qq'|'kugou'` 等显式传入时以显式值为准（P1 再补其尺寸规则）。**`NETEASE_IMAGE_HOSTS` 是 http→https 白名单与来源推断共用的唯一域名常量**，加域名只改这一处（禁止在 AppImage 内再写内联正则）。

**v1.3.2 P0 验收修正补录（冻结，不改上列判定）**
- **`normalizeImageUrl` 增加可选 `height`（默认 `0`）**：`size>0` 且 `height>0` 时生成 `param=<size>y<height>`，否则仍为 `param=<size>y<size>`。用途仅限 MV 这类非方形缩略图，保持 0.4.11 的 `464y260`（`MvRow.getUrl` 与 `artist.vue latestMV.coverUrl` 均传 `{size:464,height:260}`）；对应 `AppImage` 传 `size=0` 保留已生成的非方形 param，避免二次归一化覆盖比例。
- **模板可选链复核修正**：`Player.vue`、`FMCard.vue`、`lyrics.vue` 一度把 `?.` 写进模板，已改为模板安全表达式（前两者恢复 `x && x.picUrl` 守卫；歌词页主图直接复用 computed `imageUrl` 并 `size=0`）。全部剩余 `?.` 仅在 `<script>` 内，符合 v1.3 约束。

### 5.7 切换 / 退出语义（冻结）
1. 切平台：暂停并销毁 Howl → 清空 `_list`/`_currentTrack`/进度 → 写 `providers.active` 与 `data.activeSource` → 目标平台未登录跳 `/login/<source>`，已登录跳 `/library`；**不登出原平台**。
2. **不跨平台混播**：任何情况下播放队列只含单一 `source` 的曲目；切换即清空。
3. **不自动回退网易云**：运行期为 `SESSION_EXPIRED`/`PROVIDER_UNAVAILABLE` 时只做提示与引导，不切换 activeSource；仅启动期校正或用户手动切换时可回落并提示。
4. 退出登录：只清该平台会话与 `providers/<id>.json`，不影响其它平台。
5. 权威源：主进程 `providers.active`；renderer `data.activeSource` 为镜像，冲突时以主进程为准。

---

## 附：本轮已核实的代码事实（供交叉验证，免重复读代码）
- `utils/filters.js:63-70` `resizeImage` 用 `slice(0,5)/slice(4)` 拼 https 且裸拼 `?param=`；调用方含 `playlist.vue:9/144`、`library.vue:6`、`album.vue:6`、`artist.vue:5/51`、`artistMV.vue:6`、`loginUsername.vue:36`、`Player.vue:29`、`FMCard.vue:6`、`TrackList.vue:6`、`ModalAddTrackToPlaylist.vue:20`。
- `TrackListItem.vue:122-128` `??` 后 `+ '?param=224y224'`；`CoverRow.vue:109-115` 全字段缺失时产出 `undefined?param=512y512`；`Navbar.vue:112-116` 默认头像 `http://s4.music.126.net/...`。
- `utils/db.js:100-106` 三行裸 `axios.get` 封面预热（无 catch）；Dexie 为 `yesplaymusic` v4，数字 `&id`；`getTrackSource`/`cacheAlbum` 用 `Number(id)`。
- `utils/auth.js:5-16` 同时写 `document.cookie` 与 `localStorage['cookie-*']`；`doLogout`(46-56) 调 `/logout` 并清 `MUSIC_U`/`__csrf`/user/loginMode；`isAccountLoggedIn` 依赖 `MUSIC_U` + `loginMode==='account'`。
- `api/auth.js:94` 已有 `refreshCookie()`（`/login/refresh`）未使用；`loginQrCodeKey/Check` 与 `loginAccount.vue:235-296` 轮询一致；同文件还导出 `loginWithPhone`/`loginWithEmail`/`loginQrCodeCreate`（移除 UI 时不删导出）。
- `views/loginAccount.vue`：`data.mode` 默认 `'qrCode'`（130-144），密码登录 UI 为 `mode==='phone'/'email'` 区块（9-71、82-109）与 `other-login` 切换链接（92-104），方法 `login/validatePhone/validateEmail/handleLoginResponse/changeMode`（160-296），`qrCodeSvg`/`qrCodeInformation`/`qrCodeCheckInterval` 为扫码专用。
- `background.js:105-108` 启动顺序：单例锁 → NCM API → Express → 注册 app 协议；`152-171` 静态 + `/api` 代理 10754 + `/player`；`191-196` `webSecurity:false/nodeIntegration:true/contextIsolation:false`；`249-264` 生产实际加载 `http://localhost:27232`；`399` 调 `initIpcMain`。
- `electron/ipcMain.js:139-199` 已有 `ipcMain.handle('unblock-music')` 先例（主进程做第三方取数的现成模式）。
- `utils/Player.js:623/628` 裸 `track.al.picUrl + '?param=...'`；`lyrics.vue:359/362/714` 同型；`Player.js` 顶部已引 `@/api/*` 与 Howler。
- `store/index.js` 用 Proxy 包装 Player 并自动 `saveSelfToLocalStorage`/`sendSelfToIpcMain` → 新增 `activeSource` 挂 `data` 即可复用现有持久化插件，无需新 store 模块。

---

## G. P1 QQ 内置 provider 冻结契约（v1.4）

> 本节只冻结**应用内部契约、状态机、文件边界和验收口径**。QQ 外部接口仍是【待 spike 实测】，不得把 §C.2 的社区候选路线当作已证实事实。本节不写业务代码，不追加上运行时依赖。

### G.0 适用范围与冲突优先级

1. P1 只实现 QQ：网页扫码、账号态、平台切换、只读搜索/歌单/详情；**不声明、不实现 `track.playUrl`**，不做音质，不接酷狗，不引入插件运行时。
2. 优先级为：需求 D-1~D-4 与 C-1~C-3 → 本 §G → §5 的 P0 冻结契约 → §A~§F 的说明性文字。P0 历史不删除；下列早期表述自 v1.4 起不再作为 P1 编码依据：
   - §B.2/§5.4 的 `{key,qrContent}`、Promise status；
   - §B.3 的数字 QQ id、`playable:true` 与 `privilege.pl:128000`；
   - §B.4/§5.7 中启动期或手动切换允许自动回落 netease；
   - §B.4 的额外 `enableProviderQQ`/`enableProviderKugou` 开关设计；
   - §E.2/§C.2 的 P1 `track.playUrl` 开关和 NO_PLAY_URL UI。
3. 网易云链路继续冻结：`utils/request.js`、`utils/auth.js`、`src/api/**`、`views/loginAccount.vue` 的扫码与登录态均不改，不新增网易云登录方式。主进程网易云仍返回 `session:{known:false}`，绝不读取 renderer cookie/localStorage。
4. P0 的构建/lint通过、health 仅 netease、精简回归结果，不代表完整 P0 真机发布门禁已全部完成；P1 验收不得反写或补造 P0 结论。
5. **当前仍是内置 provider 优先，禁止安装插件或引入插件运行时。** 只有满足 §G.10 的“多种真实内置路径有记录地失败”触发条件，才进入插件机制调研；调研不等于批准实施。插件路线将改变扩展边界与信任模型，必须另行评审数据/IPC 契约、文件边界、登录与安全、平台切换影响和发布门禁并告知用户，在新的架构版本冻结前，§G.1~§G.11 仍按内置路线执行，任何开发不得静默改用插件。

### G.1 文件边界与公共模块

**主进程允许修改**
| 文件 | P1 改动边界 |
|---|---|
| `src/electron/providers/types.js` | 加 QQ 白名单、P1 action 参数规则、同步 ProviderStatus typedef、三态 session；错误码仍保持现有 10 个 |
| `src/electron/providers/registry.js` | 静态 lazy require QQ、enabledSources 主进程门禁、参数 min/minLength/integer 校验、active 读写、成功后清理过期诊断状态 |
| `src/electron/providers/sessionStore.js` | 原子写、权限、三态、幂等 clear、扩充 redact；不新建第二套存储 |
| `src/electron/providers/httpClient.js` | 增加 `autoPersist` 等必要选项；复用现有 cookiejar，不变成通用 URL 代理 |
| `src/electron/providers/ipc.js` | 在现有幂等注册中追加 `provider:active` / `provider:activate`；保留 health/invoke/session-changed |
| `src/electron/providers/qq/{index,auth,endpoints,api}.js` | 新增 QQ 内置 adapter；endpoints 集中外部常量和 spike 注释，不散落各页面 |

**渲染层允许修改/新增**
| 文件 | P1 改动边界 |
|---|---|
| `src/services/music/{index,remote,capabilities}.js`、`switch.js` | 状态合并、生命周期 IPC、唯一 switchProvider 流程、能力声明；网易云业务数据仍由原 `@/api/*` 调用 |
| `src/views/loginProvider.vue` | QQ 通用扫码页；不复制网易云登录实现 |
| `src/components/{ReadOnlyTrackList,ReadOnlyPlaylistGrid}.vue` | 新增纯展示组件，无播放/右键/收藏/编辑动作 |
| `src/views/{library,search,playlist}.vue` | 按 activeSource 分支；QQ 不发 NCM 请求，原 netease 分支保持原行为 |
| `src/components/{Navbar,ProviderSwitcher}.vue`、`src/views/settings.vue` | 两处挂载同一切换器；确认、切换、退出全走公共流程，QQ 退出不得调用 `doLogout()` |
| `src/utils/Player.js` | 只新增公共 reset/epoch 防旧异步恢复；不改网易云取音源、收藏、歌词逻辑 |
| `src/router/index.js`、`src/App.vue`、`src/main.js` | activeSource 启动校正与路由/guard/fetch 分支；loginProvider 不显示底部播放器 |
| `src/store/initLocalStorage.js` | enabledSources 迁移与公开资料字段；不新增 Vuex 模块 |

禁止：新增 provider HTTP 端口、可安装插件、新的 cookie 存储框架、QQ Dexie v5 迁移、为“将来平台”增加抽象层。`package.json` 默认不变。

### G.2 配置迁移与公开资料隔离

- 新装默认：`settings.enabledSources=['netease','qq']`、`settings.providerListVersion=2`、`data.activeSource='netease'`。
- P0 老配置首次进入 P1 时执行一次**加法迁移**：若 `providerListVersion!==2`，合并合法已有项与 `['netease','qq']`，再写 `providerListVersion=2`；不得清空用户其它设置。迁移完成后用户/紧急开关移除 QQ，不得每次启动重新加回。
- 主进程 invoke/activate 同样检查 enabledSources；disabled 返回 `PROVIDER_UNAVAILABLE`，不能只在 UI 隐藏。当前平台即使 disabled 也保留可手动选回其他平台的入口。
- `data.providerUsers` 仅缓存各平台公开资料：`{qq?:User}`；QQ 不得覆盖 `data.user`、`liked`、网易云歌单或 Dexie。公开资料允许为空并使用本地头像占位。
- cookies、tokens、qrsig、ptqrtoken、上游换票 URL 均不得进入 providerUsers、renderer localStorage 或 IPC 日志。

### G.3 IPC 与参数校验

保留 §5.1~§5.3 的统一信封、错误码、永不 reject 和禁通用网络参数规则，新增两个**生命周期**通道（不是 provider 业务 action）：

| 通道 | 请求 | 成功 data | 失败/约束 |
|---|---|---|---|
| `provider:active` | 无 | `{activeSource:'netease'|'qq'}` | 只读 electron-store；不触网，不自动修改有效但不可用的 active |
| `provider:activate` | `{source:'netease'|'qq'}` | `{activeSource:source}` | 先校验白名单、enabledSources、adapter available；失败返回 `PROVIDER_UNAVAILABLE`，不得写 active |

`provider:health` 仍返回 `ProviderStatus[]`，不得为了 active 改变既有数组形状。`provider:session-changed` 载荷仍为 `{source,status,reason?}`，不得附 session 文件内容。

参数校验在 adapter invoke 前完成：
- `limit` 必须为 integer，`playlist.list` 默认 50、范围 1..100；`search.tracks` limit 1..100、offset 为 >=0 integer。
- `keywords` trim 后长度 1..100；`attemptId` 必须为非空字符串且有长度上限。
- `track.detail.ids` 为 1..100 个非空字符串；playlist id 为非空 string|number。
- 负数、NaN、Infinity、小数 limit/offset、空 keywords、额外字段均拒绝为 `UNSUPPORTED`；禁止 url/headers/cookie/referer 的规则不变。

### G.4 ProviderStatus 与账号三态

```js
// status() 为同步、本地、无网络；registry 不接受 Promise status。
Provider = { id, name, actions, status() => ProviderStatus, invoke(action, params) }
ProviderSession =
  | { known:false } // netease 唯一合法形态
  | { known:true, loggedIn:boolean, state:'logged_out'|'logged_in'|'expired' } // QQ
```

- `loggedIn` 仅在 `state==='logged_in'` 时为 true。`logged_in` 表示“本地长期会话存在且未被本应用标记失效”，**不等于服务端刚刚验活**。
- 无文件/文件损坏按 `logged_out` 处理；已在业务响应中确认未授权则写 `expired`，保留本地内容缓存并引导重新扫码；成功重登覆盖为 `logged_in`。
- `auth.session.status` 只读本地，返回 `{loggedIn,state,user?}`；`user.profile` 与内容请求负责上游验活。检测到 `SESSION_EXPIRED` 后推送 session-changed，renderer 映射 `reason='SESSION_EXPIRED'`。
- 成功 invoke 后清除该 source 已恢复的错误诊断，避免重登后仍永久显示 expired。
- 网易云 renderer 合并规则不变；UI 不直接伪造主进程网易云 loggedIn。

### G.5 QQ 扫码 action 契约

#### G.5.1 `auth.qr.create`

请求 `{}`，成功 data：

```jsonc
{
  "attemptId": "主进程生成的随机不透明ID",
  "qrContent": "可选：用于本地 qrcode 库渲染的文本",
  "qrImage": "可选：上游直接返回的 PNG/JPEG data URI",
  "expiresIn": 120 // number 秒；上游未知时为 null，不伪造倒计时
}
```

- `qrContent` 与 `qrImage` **必须且只能存在一个**。上游图片仅允许受限大小的 PNG/JPEG data URI；可信 SVG 只能由本地既有 qrcode 库生成，不渲染上游 SVG/HTML。
- `attemptId` 不得等于或编码 qrsig、ptqrtoken、cookie、token、换票 URL。renderer 只能看到扫码挑战和公开状态，长期/临时凭据均留主进程。
- 每个 QQ provider 同时最多一个 pendingAttempt；create 新 attempt 会使旧 attempt 失效，旧 poll 返回 `expired`。失败重登不得提前删除已有长期 QQ 会话。

#### G.5.2 `auth.qr.poll`

请求 `{attemptId:string}`，成功 data：

```jsonc
{ "state":"waiting_scan|scanned|confirmed|expired|success", "message":"可选固定安全中文文案" }
```

| state | 内部含义 | renderer 行为 |
|---|---|---|
| `waiting_scan` | 二维码有效，等待扫码 | 保持当前码，串行等待下一次 poll |
| `scanned` | 已扫码，等待手机确认 | 更新唯一状态文案，继续串行 poll |
| `confirmed` | 已确认但换票/提交尚未完成；上游无此阶段可不出现 | 不宣告登录成功，不写公开资料 |
| `expired` | 二维码过期、attempt 不存在/被替换 | 停止当前轮询，提供重新获取；不清其它平台会话 |
| `success` | 长期会话已原子落盘 | 停止轮询，拉取资料 best-effort，进入当前 source 的 library |

- `cancelled` **不在冻结枚举中**；只有 spike 证实上游确有取消状态后，才能升文档版本追加。未知 ptuiCB/响应结构不得猜成 cancelled 或 success。
- renderer 每页只保留一个串行 `setTimeout` 链：必须等上一次 poll 返回再安排下一次；禁止 setInterval 重叠请求。beforeDestroy 清 timer 并以本地 generation 忽略迟到响应；create/refresh 同样使旧 generation 失效。
- 主进程保存 `{attemptId,client,state,expiresAt,terminalResult}`。success 对同 attempt 幂等，直到新 create/logout 或终态清理；任何磁盘提交失败均不得返回 success。
- 离开页面在 terminal success 前不得产生长期会话；已经返回/完成 success 后再离开属于已登录，不能伪称未登录。

#### G.5.3 `auth.session.status` / `auth.logout` / `user.profile`

- status 见 §G.4，无上游请求。
- logout 请求 `{}`，成功 `{ok:true}`；清 pendingAttempt、内存 client 和 `qq.json`，重复调用/文件不存在均成功。未实测前不承诺上游全端登出；无论上游 logout 是否存在，本地清理必须完成。
- user.profile 返回 §G.7 的 User。扫码成功后的资料拉取失败不回滚已落盘会话，头像/昵称用占位并允许重试。

### G.6 会话落盘、临时凭据与脱敏

1. 扫码 client 必须 `autoPersist:false`，使用独立内存 cookiejar。创建/轮询期间的 qrsig、ptqrtoken、临时换票 cookie **永不落盘**；成功换票后仅筛选 spike 证实的长期 cookie/token，一次显式提交。业务 client 才允许自动持久化长期 cookie，登录/退出后重建，避免继续携带临时扫码 cookie。
2. `<userData>/providers/qq.json` 结构为 `{cookies,tokens,state,updatedAt}`。写临时文件后 rename 原子替换；目录 0700、文件 0600（已存在文件也 chmod）。clear 对 ENOENT 幂等成功。
3. `expired` 可写入 state 以保留已知失效态；只有 logout 清文件。文件权限不是加密，本机同 OS 用户仍可能读取；不得宣称 safeStorage/钥匙串已使用。
4. redact 至少覆盖对象键、JSON 字符串和 `key=value` 文本中的：`qrsig|ptqrtoken|p_skey|skey|p_uin|uin|qqmusic_key|qm_keyst|g_tk|sign|authorization|cookie|set-cookie|token`。必须为这些样例写单测，不能只靠 grep。
5. 禁止记录上游响应体、Set-Cookie、完整 URL/query、qrContent、成功换票 URL；日志只保留 source/action/error.code 与脱敏摘要，IPC message 使用 registry 固定文案。
6. QQ adapter 仅访问 endpoints.js 中固定 HTTPS 白名单域名，不关闭 TLS 校验，不把 renderer URL 当请求目标，不向未验证重定向域发送 cookie。

### G.7 action 与 NCM-shape

> 2026-12-29 需求修订（覆盖原 P1 只读冻结）：QQ 已开放 `track.playUrl`（见 §G.7 下方说明与 `AGENTS.md` 播放器契约）并新增收藏/喜欢 action；本节下方原 `track.playUrl` 禁用表述随之作废，其余 Track/Playlist 模型字段与“`id` 为 songmid 字符串、不写网易云队列”边界不变。

当前 QQ actions 包含：`auth.qr.create/poll`、`auth.session.status/logout`、`user.profile`、`playlist.recommend`、`playlist.list`、`playlist.detail`、`search.tracks`、`track.detail`、`track.playUrl`、`track.lyric`，以及 2026-12-29 新增的收藏/喜欢写读 action：`track.like`（`{id:string, like:boolean}`，操作「我喜欢」`dirId=201`）、`track.likeStatus`（`{ids:string[]}`，`IsSongFanByMid` 批量查询，最多 100 个）、`playlist.writable`（无参数，分页返回自建可写歌单并排除 `dirId=201`，每项 `{id, dirId, name, coverImgUrl, trackCount}`）、`playlist.addTrack`（`{playlistId:string|number, id:string}`，主进程按当前用户 `GetPlaylistByUin` 自建列表解析数字 `dirId` 并校验归属，非自有歌单拒绝写入）。QQ `ERROR_CODES` 保持 10 个不变。

上述喜欢/歌单写操作使用网页签名通道：`musics.fcg?sign=`（`zzcSign` 作用于最终发送的 JSON 字符串 body）+ 网页 CSRF comm（`g_tk` 与 `g_tk_new_20200303` 均按**实际发往 `u.y.qq.com` 域的 Cookie 子集**计算，优先级分别为 `skey→qqmusic_key→qm_keyst` 与 `qqmusic_key→p_skey→skey→qm_keyst`；comm 不混入 `authst`/`tmeLoginType`），POST body 为参与签名的同一字符串，模块 `music.musicasset.PlaylistDetailWrite` 的 `AddSonglist`/`DelSonglist`（`v_songInfo:[{songId:number, songType:0}]`）。必须同时检查 HTTP 状态、外层 `code`/`block.code` 与 `data.retCode`（`0` 成功，`80092`/`200105` 重复码幂等成功，`1000/104400/104401` → `SESSION_EXPIRED`，`2001` 与 HTTP 429 → `RATE_LIMITED`）。数字 `songId` 由主进程用 `get_song_detail_yqq` 单曲参数 `{song_mid, song_type:0}` 解析（实测批量 `songinfo` 参数上游返回 404），不信任渲染层传入数字 songid 或 `dirId`。

```jsonc
// User：公开资料，可缓存于 providerUsers；不携带任何秘密。
{ "userId":"原生公开ID字符串", "uid":"qq:公开ID", "source":"qq", "nickname":"", "avatarUrl":"" }

// Track：id 使用稳定字符串 songmid，不做 Number 转换。
{ "id":"songmid", "uid":"qq:songmid", "source":"qq", "name":"", "dt":0,
  "al":{"id":"", "name":"", "picUrl":""},
  "ar":[{"id":"", "name":""}], "alia":[], "tns":[],
  "playable":false, "privilege":{"pl":0,"st":0,"fee":0} }

// Playlist：id 允许字符串，trackIds/tracks 均使用上述 Track id 语义。
{ "id":"原生歌单ID", "uid":"qq:原生歌单ID", "source":"qq", "name":"",
  "coverImgUrl":"", "description":"", "creator":{},
  "trackCount":null, "trackIds":[], "subscribed":false }
```

- `search.tracks` 返回 `{tracks:Track[],total:number|null}`；`playlist.detail` 返回 `{playlist,tracks}`；`track.detail` 返回 `{tracks}`。未知 total/trackCount 用 null 并隐藏对应文案，不把已加载条数伪称总数。
- `dt` 为毫秒；未知文本给空串、列表给空数组。不得捏造 VIP、版权、可播性、歌手/专辑链接。
- 所有列表 Vue key/跨平台键使用 uid；QQ 内容只存内存，不写现有 Dexie 数字 key，不进入网易云 Player 队列。

### G.8 切换、退出、启动与路由状态机

#### G.8.1 唯一 switchProvider 流程

1. 同 source no-op，不清队列；busy 防连点。目标先通过 health/status 做 enabledSources 与 adapter available 的**只读预检**，disabled/load_failed 时不切换、不清队列、不自动回退；`provider:activate` 只能在第 5 步提交，禁止把它当预检提前调用。
2. 正在播放或 `_list`/`_shuffledList`/`_playNextList`/FM 队列任一非空才 confirm；取消无任何副作用。
3. 确认后先执行同步、不可抛的 `player.resetForSourceSwitch()`：立即 stop/unload（不是 200ms fade pause），清 `_list/_shuffledList/_playNextList/_currentTrack/_current/_shuffledCurrent/_progress`、FM track/loading 状态、媒体元数据与播放时间，并令 player disabled。
4. Player 增加 playback epoch。reset 时递增；切换前已发出的 getTrackDetail/getAudioSource/FM Promise 返回后必须比对 epoch，失配直接丢弃，禁止重新填 currentTrack、重建 Howl 或起播。
5. reset 成功后调用 `provider:activate`，再回写 `data.activeSource`；目标未登录/expired → `/login/qq`，logged_in → `/library`。不得登出原平台。
6. 若 active 存储提交失败，保持原 active、不跳目标页；因为第 3 步已执行，错误文案必须是“切换失败，播放队列已清空”，不得显示“队列未清”。不可用预检失败仍在第 1 步返回，队列不动。

#### G.8.2 退出与启动

- 退出当前 QQ：先 reset，再 auth.logout，停留 `/login/qq`；退出非当前 QQ 不动播放器。任何 QQ 退出不得调用网易云 `doLogout()`。
- 首次启动默认 netease。挂载/首屏数据请求前用 provider:active 校正 mirror；web/IPC 不可用才回退本地 mirror。
- 上次 active 为 QQ：logged_in → QQ library；logged_out/expired → `/login/qq`；adapter disabled/unavailable → QQ 不可用页。**均不自动回退 netease**，由用户手动选择。
- 仅存储值不是已知 source 的损坏场景可恢复首次默认 netease并提示；这不是正常平台失败回退。

#### G.8.3 Router / App / 页面请求边界

- `/login/:source` 注册在 `/login/account`、`/login/username` 之后；netease 重定向 `/login/account`，P1 仅 qq 有业务实现，其它 source 显示未接入。
- 非当前 source 的直达内容路由不得发另一平台请求或偷偷切换 active；显示来源不匹配/不可用提示。
- `router/index.js` 的 `isLooseLoggedIn/isAccountLoggedIn` guard 仅 netease 分支执行；QQ library 使用 QQ 三态，不得因网易云未登录跳 `/login/account`。
- `App.vue` 启动 fetch、library 的 NCM dispatch 仅 netease 执行；QQ 不调用 `fetchLikedSongs/fetchLikedPlaylist/fetchCloudDisk` 等。loginProvider 加入隐藏播放器路由。
- 扫码成功统一进入 `/library`，由 activeSource 分支渲染 QQ library；不得把 QQ 公开资料写入 `data.user` 来绕过 NCM guard。

### G.9 歌曲列表 UI 与异步边界（2026-12-29 修订）

- QQ 歌曲列表沿用 `ReadOnlyTrackList` 组件名（文件名不变），自 2026-12-29 起**在组件内部**提供行内喜欢红心、“更多”按钮与右键菜单（播放、下一首播放、加入当前播放列表、喜欢/取消喜欢、添加到歌单），各页面模板继续只绑定 `@play`；QQ 歌单网格 `ReadOnlyPlaylistGrid` 保持只读导航。QQ 歌曲列表仍不直接复用网易云 `TrackList`/`Cover`（避免 `music.163.com` 链接与 `$parent` 网易云逻辑耦合）。自 2026-12-29 起，QQ 列表内的歌手名与专辑名不再是无跳转纯文本：分别跳到 QQ 专属路由 `/qq/artist/:id` 与 `/qq/album/:id`（`meta.provider='qq'`，非 QQ 平台直达判 `providerMismatch`），详情数据只走 QQ provider 的 `artist.detail`/`album.detail`，绝不把 QQ mid 传进网易云 API 或 Dexie 数字 key。
- QQ 自建歌单写操作（2026-12-30）新增四个 action：`playlist.create`（`music.musicasset.PlaylistBaseWrite.AddPlaylist`，`{dirName}`）、`playlist.update`（`EditPlaylist`，`{dirId, mask, dirNewName, dirNewDesc}`，mask 1=名称 2=简介）、`playlist.delete`（`DelPlaylist`，`{dirId}`）、`playlist.removeTrack`（`music.musicasset.PlaylistDetailWrite.DelSonglist`，`{dirId, tid, bFmtUtf8, v_songInfo}`）。这四个走 `musicu.fcg` 普通通道（签名通道会被拒），写前必须用 `GetPlaylistByUin` 解析本人歌单 `dirId`，只允许写本人自建歌单；上游返回中文为 GBK，名称一律以本端发出的值为准。QQ 写协议硬事实见 AGENTS.md 同名条目。
- QQ 音质档位：`track.playUrl` 接受可选 `quality`（`standard`/`higher`/`flac` → `M500`/`M800`/`F000` filename 前缀，flac 附带降级链），渲染层由 `settings.musicQuality` 映射；实际地址以上游签发的 `purl` 为准。
- QQ 曲目的喜欢与收藏到歌单只走 QQ provider 的 `track.like`/`playlist.addTrack`（`invokeProvider('qq', ...)`），绝不调用网易云 `/like`、`/playlist/tracks` 或把 QQ songmid 写入 `liked.songs`；QQ 喜欢集合存于 `state.liked.qqSongs`（songmid 字符串数组，不落 localStorage）。QQ 收藏歌单弹窗为独立的全局 `ModalAddTrackToQQPlaylist`（挂于 `App.vue`），未登录/过期在弹窗内展示 `/login/qq` 扫码引导。
- 本地队列由 `Player.js` 统一按来源分流：`addTrackToQueue` 追加当前队列末尾、`addTrackToPlayNext` 下一首播放；QQ 操作 `_qqQueue`（插入当前下标后一位）并同步 `_list` 镜像，网易云操作 `_list`/`_playNextList`；**严禁把网易云曲目放进 QQ 队列或把 QQ 曲目放进网易云 `_list`**，来源冲突时拒绝并 toast。网易云与 QQ 播放器栏、歌词页红心/加歌单以及系统 `like` IPC 均按当前曲来源分流。
- QQ AppImage 显式 `source='qq'`、`size=0`（包括 QQ 歌单选择弹窗封面）；不得给 QQ 图片追加网易云 `param` 或臆造尺寸参数。
- 页面级数据请求隔离不变：`search.vue` QQ 只调 `search.tracks` 等 QQ provider action，不发 NCM 多类型搜索/getTrackDetail；`library.vue` QQ 只调 QQ `profile`/`playlist.list`；`playlist.vue` QQ 只调 QQ `playlist.detail`/`track.detail`。原 netease 分支保留。
- 关键词、activeSource、路由 id 变化均增加页面 generation，忽略旧响应；空/加载/错误/失效有明确状态，不白屏、不静默回空。QQ 弹窗加载也使用 generation 忽略迟到响应。

### G.10 外部 spike 待验边界（不冻结为事实）

以下仅是 §C.2 的**候选名词**，必须由任务 #15 或后续真实账号抓包验证：二维码 endpoint 与响应类型、qrsig→ptqrtoken 算法、aid/uin 参数、ptqrlogin/ptuiCB 状态码、成功换票步骤、长期 cookie 名称/有效期、u.y.qq.com/c.y.qq.com 业务参数、g_tk/sign 要求、资料/歌单/搜索字段与分页、封面域名、上游 logout。

- spike/实现不得绕过验证码、滑块或平台风控；CAPTCHA_REQUIRED 停止自动流程。RATE_LIMITED 自动重试最多 2 次指数退避，扫码限流后提供手动刷新。
- 401/403/业务未授权码必须由实测映射；单个网络 poll 失败不等于 SESSION_EXPIRED，未知结构用 PARSE_ERROR/UPSTREAM_ERROR。
- fixture/冒烟通过不代表真实扫码可行。真实账号至少验证：create→scan→success→profile→list/detail/search→重启本地态→logout，并确认日志/文件/renderer 无临时秘密。
- 不宣称 QQ 扫码“不占设备数”或固定成功率；若平台侧可观察设备管理，应人工对照，证实新增设备条目则按 C-2 停止上线该链路。
- 酷狗只保留后续独立 ≤1 人日 spike，不进入本次文件实现或 QQ 验收。

#### G.10.1 条件式插件备选路线（当前不实施）

用户已明确：如果 QQ 音乐扫码登录的多种方式都无法实现，可参考原项目最新版的插件式多平台支持。该意见是**有条件的后续架构方向**，不是当前插件实施授权。

**触发条件（必须全部满足）**
1. 已在真实账号、真实平台响应下尝试至少两条有实质差异且符合 C-1/C-2 的内置实现路径；不得用密码登录、新设备 OAuth、验证码绕过或其它已禁止方式凑数。
2. 每条路径均在关键门禁留下可复核的失败记录：例如二维码创建/轮询后仍无法成功换票并提交长期会话，或扫码虽成功但 user.profile + playlist.list/detail + search.tracks 等核心只读能力仍无法形成最小闭环。不同路径可以失败在不同关键门禁，但必须有证据说明内置路线不能交付 P1 核心目标。
3. 失败报告须记录日期、代码/配置版本、测试环境、所走路径、失败阶段、脱敏响应/日志、已排除的网络与账号因素及重试结果；秘密只留安全存储，报告不得附 cookie/token/qrsig/换票 URL。
4. 主理人复核记录并确认“多种路径失败”成立后，才可宣布触发。单次/单路径失败只能继续 spike 或修正实现，不能改架构。

**以下不构成触发**：单次匿名请求失败、无真实账号、DNS/代理/超时/上游 5xx 等未排除环境问题的网络失败、单个 fixture/解析测试失败、一次 401/403/限流、未按契约实现导致的失败，或仅因开发成本偏高。

**触发后的动作与新架构门禁**
- 立即停止内置链路的继续扩张：不再零散增加 endpoint、签名算法、依赖或补丁，不把半可用路径发布为成功；保留已有证据与可用网易云链路，并向主理人/用户报告触发结论。
- 调研**触发当时原项目 YesPlayMusic 最新版**的真实插件式多平台机制，以其当时代码和文档为准；不得预设插件 API、登录方式、权限模型或安全性，也不得直接照搬历史社区实现。
- 插件机制属于新的架构变更，必须另起方案版本/ADR 重新评审：插件发现/加载与文件边界、来源与更新信任、权限/进程隔离、cookie/token 归属、IPC 与统一数据契约、登录/退出/三态、activeSource 与停播清队列、错误处理、安全审计、构建发布及回滚策略。
- 将新方案及影响告知用户并重新确认后，才可修改 01/03/04、任务卡和代码。在新契约冻结前，继续禁止安装插件、修改 package.json、添加插件运行时或从 UI 暴露插件入口；当前 §G 的内部契约不会被本条自动替换。

### G.11 P1 验收口径与冻结声明

**内部契约/静态验收**
1. action 白名单、attemptId、三态、active IPC、参数 min/minLength/integer 测试通过；网易云 health 对象仍 known:false。
2. pre-success Set-Cookie 不落盘；临时文件+rename、0700/0600、重复 clear、success 落盘顺序、redact 样例均有测试。
3. 同 source/取消/不可用预检不清队列；正常切换立即空队列/FM，慢 Promise 因 epoch 不得恢复播放；存储失败文案如实。
4. QQ library/search/playlist 的页面级 NCM API 请求为 0；QQ 歌曲喜欢/收藏/队列操作不调用任何网易云接口；QQ 歌曲列表具备双击播放、行内喜欢与右键菜单（2026-12-29 修订，替代原“QQ 无播放/右键/收藏入口”条款）；P0 老配置只迁移一次。
5. Node 16.20.2 + Yarn 1.22.22 lint/build 通过；web 模式无 IPC 时安全降级。完整 P0 未验项继续单列。

**真机验收（未做即标未验）**
- QQ 真实扫码、过期/断网/限流/失效、资料失败、重启、仅退出 QQ、双平台切换及 AC-ACCT-01~08；网易云登录/搜索/播放/歌词/设置回归。
- 不用 mock 结果替代真实 QQ 结论，不把 P1 评审或构建通过写成 P0 发布门禁 100% 通过。

**冻结范围**：§G.1~§G.11 的内部 IPC/action/模型/状态机/文件边界。变更必须更新本节版本与修订记录、同步 03/04 和全部受影响开发，禁止口头约定。外部 endpoint、码值、长期 cookie 名只能以 spike 证据补录；若证据要求改变内部契约，必须重新评审后再改。

### G.12 2026-12-29 增量技术补录（免费听权益、喜欢一致性与读缓存）

1. **QQ 看广告免费听权益继承**：无需新增 provider action。`track.playUrl` 登录分支已使用持久会话请求 `vkey.GetVkeyServer` `CgiGetVkey`（真实 `uin`、`qm_keyst`/`qqmusic_key` Cookie），QQ 官方按账号当前有效免费听权益签发 `purl`；权益来自手机官方 App 观看广告，本端只消费已签发音源。凭据仍在主进程持有，不落渲染层。
2. **喜欢状态一致性（write fencing）**：`store/actions.js` 用按 Vuex `state` 隔离的 `WeakMap`（`likeWriteFences`）维护单调递增 `seq` 与每曲目 `qq`/`ncm` 最后写序号。`likeQQTrack`/`likeATrack` 发起时记录写序号并在响应到达时确认仍是该曲目最新写；`checkQQLikedTracks`/`fetchLikedSongs` 记录查询发起时 `startSeq`，合并结果时写序号 `>= startSeq` 的曲目保留本地当前状态。成员集合未变化时不 commit 新数组引用。`/likelist` 因决定红心即时状态保留 `timestamp` 绕过 NCM apicache，其余普通读接口默认走 NCM 2 分钟 apicache。
3. **分页与连接层加速**：QQ `playlistDetail` 首页后按 `song_num=100` 并发 4 路 worker 拉剩余页并按 offset 下标保序；`httpClient.js` 共享 `keepAlive:true` 的 `http.Agent`/`https.Agent`（兼容 Electron 13 主进程 Node 14 默认不 keep-alive），cookie jar 与磁盘一致时跳过 `writeSession` 原子写盘。
