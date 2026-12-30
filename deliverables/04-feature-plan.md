# 功能计划与任务卡 · YepMusicPlayer 多平台增强（P0 历史 + P1 QQ）

> 拆解：拆得细（功能计划拆分师）｜当前版本 v2.0｜P0 历史依据：`01-requirements.md` v1.1、`02-tech-architecture.md` §5/§D/§B.5/§E.1/§F、`03-product-design.md` §3.1/§3.2/§4/§5/§6/§8；P1 执行依据：`02-tech-architecture.md` v1.4.1 §G、`03-product-design.md` §10 v1.1。
> 本文只做**拆卡与派工**，不含新契约。P0 卡片保留为历史记录；P1 一律以 `02` §G 与 `03` §10 为准，冲突时先回报，禁止口头改契约。
> P1 范围：QQ 网页扫码、账号三态、双平台切换、只读搜索/歌单/详情；**不实现 `track.playUrl`、音质、酷狗或插件运行时**。§7.3 是 P0 阶段待办快照，其中与 §G 冲突的早期条目（尤其 P1-7）不得作为编码依据。

---

## 0. 当前环境事实与结果口径（P1 执行以本节为准）

| 已验证事实 | P1 执行口径 |
|---|---|
| **Node 16.20.2 + Yarn 1.22.22** 已恢复，项目依赖已安装；不再处于“无 `node_modules` / 不可构建”状态 | 依赖、lint、build、web/Electron 启动统一使用该组合；P1-F 必须分别记录 lint/build 的真实命令、Node/Yarn 版本和退出码 |
| 自动脚本/测试若需 `--experimental-default-type=module` | 统一用 **Node 20.19.0**；QA 可用 **Node 22.23.4** 独立复核。每条结果注明实际版本，禁止把 Node 20/22 脚本结果与 Node 16 构建结果混写成同一次验证 |
| `.js` 源码采用 ESM，`package.json` 无 `"type":"module"`；主进程由 webpack 打包 | 主进程 provider 模块仍禁止顶层加载 `electron`；脚本按上述 Node 20/22 口径运行，不为测试修改 package type |
| P0 已做过构建、health 与精简真机回归，但完整 P0 真机发布门禁并未因此全部完成 | P0 历史结论保持原貌；P1 不得反写未验项、不得宣称 P0/P1 100% 通过，未跑项必须单列原因 |
| 现有 ESLint + prettier + husky 规范继续有效 | 每卡限制在自己的文件集；提交前跑对应检查，不用格式化无关文件制造冲突 |

**P1 统一命令口径**（在仓库根目录执行；先打印版本并写入该次结果）：
```bash
# Node 16.20.2 + Yarn 1.22.22：应用检查与构建
node -v && yarn -v
yarn lint
yarn electron:build-mac

# Node 20.19.0：纯 Node ESM 合约/单测脚本；QA 用 Node 22.23.4 时须另列结果
node --experimental-default-type=module tests/provider-p1-contract.test.mjs
node --experimental-default-type=module scripts/provider-smoke.mjs
node --experimental-default-type=module scripts/check-redaction.mjs

# Electron 启动后另开终端检查；不得把 health 成功等同于真实 QQ 登录成功
curl -s http://127.0.0.1:27232/providers/health
```

> §1~§8 是 P0 历史任务卡，其中“A/B 轨”“待环境恢复”等文字只描述当时计划，不再是当前环境事实，也不要求用新结果篡改历史。P1 开发只看 §9 的执行卡；所有卡仍禁止写死返回值、跳过校验、伪造 lint/build/真机结果。

---

## 1. 批次总览

| 批次 | 说明 | 单元数 | 可否并行 | 前置批次 |
|---|---|---|---|---|
| **Batch 0** | 公共基础：图片 URL 工具 / 主进程 provider 基础件 / 渲染层平台骨架 | 3（U-001~U-003） | ✅ 三卡文件集互不相交，可 3 实例同时开工 | 无 |
| **Batch 1** | 组装件：AppImage 组件 / provider 注册与 IPC+health / **登录页仅扫码（无前置）** / 验证脚本 / ProviderSwitcher 骨架（无前置） | 5（U-004~U-006、U-010、U-011） | ✅ 五卡互不相交 | U-004←U-001；U-005←U-002；U-010←U-005；**U-006、U-011 无前置，可与 Batch 0 同日开工** |
| **Batch 2** | 图片位置替换三组（全仓库 `img` → `AppImage`） | 3（U-007~U-009） | ✅ 三组文件集互不相交 | 全部 ← U-004 |

> 卡片总数 **11**。每张卡 100% 文件独占：**同一文件不允许两张卡同时改**（见 §4 文件归属表）。

---

## 2. 依赖关系图

```
                 ┌──────────────────────────────┐
Batch 0          │ U-001 imageUrl+单测+diag     │      U-002 provider 基础件      U-003 渲染层骨架
  (无前置)       │ (imageUrl.js/tests/scripts)  │      (types/sessionStore/        (initLocalStorage +
                 └──────────────┬───────────────┘       httpClient)                   services/music/*)
                                │                              │                            │
                 ┌──────────────▼───────────────┐   ┌──────────▼─────────────┐   (被 P1 消费，P0 无挂载)
Batch 1          │ U-004 AppImage.vue           │   │ U-005 registry+netease  │
                 └──────┬──────────┬────────────┘   │  +ipc+background health │
                        │          │                └──────────┬─────────────┘
                        │          │                           │
                        │          │                ┌──────────▼─────────────┐
                        │          │                │ U-010 provider-smoke    │
                        │          │                │  + check-redaction      │
                        │          │                └─────────────────────────┘
   U-006 登录页仅扫码（无前置，文件独占 loginAccount.vue）
   U-011 ProviderSwitcher.vue（无前置，P0 不挂载）

Batch 2          ┌───────┴─────────┬─────────────────┐
                 │ U-007 组A       │ U-008 组B       │ U-009 组C
                 │ 列表/封面/Navbar│ 播放器/卡片/歌词 │ 页面/工具(filters,db)
                 └─────────────────┴─────────────────┘
```

关键串行点只有两条：**U-001 → U-004 → U-007/008/009**（3 跳）与 **U-002 → U-005 → U-010**（3 跳）。其余全并行。

---

## 3. 任务卡

> 每卡字段固定：批次 / 负责角色 / 依赖 / 文件 / 输入（契约引用）/ 实现要点 / 明确不做 / 验收 / 自测 / 冲突点。负责角色一律 `fullstack-dev`（可并行实例编号见 §4）。

---

### 【U-001】图片 URL 归一化工具 + 占位 SVG + 单测 + 取证脚本

- **批次**：Batch 0（无前置，最高优先——U-004 被它阻塞）｜**负责**：`fullstack-dev-A`
- **文件**
  - 新增 `src/utils/imageUrl.js`
  - 新增 `tests/imageUrl.test.mjs`
  - 新增 `scripts/diag-image-urls.mjs`
- **输入（契约）**：`02` §5.6、`02` §D.1（H1/H2/H7）、`02` §D.2 规则 1~5、`03` §3.2.2（4 类内联 SVG 占位）
- **实现要点**
  1. 导出 `normalizeImageUrl(raw, opts)`，签名与返回保持 `02` §5.6 冻结：`raw: string|null|undefined` → `string|null`；**不抛异常、幂等**。
  2. 导出 `placeholderImage(kind = 'cover')`：`kind ∈ 'cover' | 'avatar' | 'mv'`，返回 `data:image/svg+xml;utf8,...` 内联字符串（**不新增任何二进制/图片文件**）。画法按 `03` §3.2.2：灰阶半透明 `rgba(128,128,128,·)`、无文字、cover=圆角方块+唱片/音符轮廓 1:1、avatar=圆形+人像剪影 1:1、mv=16:9 胶片框+播放三角。**未知 kind 回落 `cover`**（defaultAvatar 直接复用 avatar，不另画）。
  3. 归一化规则（按序，实现处写中文注释）：
     - R0 非字符串 / `''` / 纯空白 / `'undefined'` / `'null'` → `null`（根治 H2）；
     - R1 `data:` 开头 → **原样返回**（占位图自身也是 data URI，不得被二次加工）；
     - R2 协议相对 `//host/...` → `https:`（根治 H7；注意**不要**再写 `slice(0,5)/slice(4)`）；
     - R3 `http:` → `https:` **仅当 host 以 `.music.126.net` 结尾**（白名单按后缀匹配，覆盖 `p1~p4./s4.music.126.net`）；其他域名保留原协议（防"升级反而全挂"）；
     - R4 用 `new URL()` 解析；解析失败 → 原样返回（不抛错）；
     - R5 `param` 处理：`size > 0 && source === 'netease'` → 先 `delete('param')` 再 `set('param', `${size}y${size}`)`（根治 H1 重复 query，**保证只有一组 param**）；`param` 值自身含 `?`（历史脏值 `param=512y512?param=224y224`）→ 无论 size 取值**一律先删除**；`stripParam === true` → 只删不追加（供 AppImage 重试，见 U-004）；
     - R6 幂等：`normalizeImageUrl(normalizeImageUrl(x)) === normalizeImageUrl(x)`。
  4. **契约补充申请（需架构师确认，见 §7 遗留）**：`opts` 增加默认值 `{ size = 0, source = 'netease', stripParam = false }` 与 R1/R5/`stripParam`。**理由**：§5.6 原文"已有 param 先删除再追加"若在 `size` 缺省时也生效，会让 `Cover` 这类"上游已带尺寸"的入参被剥掉 param → 直接下载全尺寸原图（大流量回归）。本卡按上述默认值实现，**不改冻结签名**（仅 `opts` 增可选字段）。
  5. `scripts/diag-image-urls.mjs`：用**全局 `fetch`**（Node 22 自带，零依赖）；从 `http://127.0.0.1:10754` 的匿名可用接口取样本（≥200 条，可用性【待实测】，失败则读 `--urls <file>` 兜底），每条生成 4 变体 `{原件, +param, 去 param, https 化}`，做 `HEAD`（失败退 `GET`），输出 `{200/403/404/other}` 分布、`content-type` 是否 `image/*`、字节数，以及命中 H1/H2/H3 的占比。服务未运行时应打印清晰提示并以 **exit 0** 退出（不得让 CI/其他卡误判失败）。
- **明确不做**：不改 `utils/filters.js`（U-009 负责）；不加任何 npm 依赖；不做图片代理/Referer 伪造（`02` §D.2 已列 P0 不做）；不做 CSS 变量/主题相关逻辑。
- **验收**：`AC-IMG-01`（单组 param、https 化，工具层）、`AC-IMG-02/06` 的"零外链占位"前提、`S-1` 基础；单测覆盖 H1/H2/H7 + 幂等 + 空值 + data URI + 脏 param。
- **自测（A 轨）**：`node --experimental-default-type=module tests/imageUrl.test.mjs` **全绿**；至少含 12 条断言（空串/undefined/'undefined'/http 白名单内/白名单外/协议相对/已有单 param/已有重复 param/`param` 脏值/size=0 保留/stripParam=true/幂等/解析失败/data URI）。**B 轨**：`scripts/diag-image-urls.mjs` 实跑（需 10754 或 `--urls` 样本文件），结果贴进交付说明。
- **冲突点**：`tests/` 与 `scripts/` 是本项目首批文件 → 本卡先建目录；U-010 也在 `scripts/` 下，但文件名不重叠（本卡只碰 `diag-image-urls.mjs`）。

---

### 【U-002】主进程 provider 基础件（types / sessionStore / httpClient）

- **批次**：Batch 0（无前置）｜**负责**：`fullstack-dev-B`
- **文件**
  - 新增 `src/electron/providers/types.js`
  - 新增 `src/electron/providers/sessionStore.js`
  - 新增 `src/electron/providers/httpClient.js`
- **输入（契约）**：`02` §5.5（typedef 全文）、`02` §5.3（10 个错误码）、`02` §B.2（cookie 落盘结构/0600）
- **实现要点**
  1. `types.js`：只放 JSDoc typedef + **常量导出**（`ERROR_CODES` 10 个码、`ACTION_WHITELIST` 按 §5.4、`PROVIDER_IDS = ['netease']` P0）。**零运行时依赖**，纯 Node 可直接 import。
  2. `sessionStore.js`：`{ cookies:[{name,value,domain,path,expires,httpOnly}], tokens, updatedAt }` 落盘到 `<userData>/providers/<id>.json`，写入用 `mode: 0o600`，提供 `read(id) / write(id,data) / clear(id) / dir()`。
     - **顶层禁止 `require('electron')`**：在函数内惰性解析目录，`try { app.getPath('userData') } catch { process.env.YPM_PROVIDER_SESSION_DIR || path.join(os.tmpdir(),'ypm-providers') }`；目录不存在时 `mkdirSync(recursive:true)`。
     - 提供 `redact(obj)`：递归把 `cookie|set-cookie|token|p_skey|skey|qm_keyst|MUSIC_U|__csrf|uin` 等键值替换为 `'***'`（供 U-005/日志用）。
  3. `httpClient.js`：`createHttpClient(providerId)` → 现有 `axios@^0.26.1` 独立实例（**不新增依赖**）+ 自写 cookiejar（约 40 行：`get/set/domain/path/expires` 匹配）+ 超时/UA/Referer + 把 axios/HTTP 异常映射为 §5.3 `error.code`（`NETWORK_ERROR / UPSTREAM_ERROR / RATE_LIMITED / SESSION_EXPIRED / PARSE_ERROR`）。
     - 只允许 adapter 内部调用；**不导出任何"通用 fetch/任意 URL 代理"能力**（§5.1 禁止主进程提供通用网络能力）。
     - `axios` 在函数内惰性 `import`/`require`，保证纯 Node 冒烟不加载它。
- **明确不做**：不写 QQ/酷狗 adapter（P1/P2）；不落任何密钥/签名算法；不做 cookie 加密（Electron 13 无 safeStorage，`02` §B.2 已定 P0 明文 + 0600）；不改 `package.json`。
- **验收**：支撑 `F-003`/`F-006`；`02` §5.5 类型与 §5.3 错误码逐项一致（评审对照表）；`session.known=false` 语义不在此卡实现（U-005）。
- **自测（A 轨）**：`node --experimental-default-type=module --check` 三个文件均通过；再跑一段临时校验（写进卡交付说明即可，不落库）：`import('./src/electron/providers/types.js')` 打印错误码数量 = 10；`sessionStore.write/read/clear` 用 `YPM_PROVIDER_SESSION_DIR=/tmp/ypm-prov-test` 验证落盘内容与 0600 权限。**B 轨**：`electron:serve` 后确认主进程无新增报错。
- **冲突点**：`providers/` 目录由本卡先建；U-005 会往同目录加 4 个文件（不重叠）。**禁止**本卡在 `background.js` 里加任何一行（那是 U-005 独占）。

---

### 【U-003】渲染层平台骨架（store 字段 + services 门面 + capabilities）

- **批次**：Batch 0（无前置）｜**负责**：`fullstack-dev-C`
- **文件**
  - 修改 `src/store/initLocalStorage.js`（**仅加两个字段**：`settings.enabledSources: ['netease']`、`data.activeSource: 'netease'`）
  - 新增 `src/services/music/index.js`
  - 新增 `src/services/music/remote.js`
  - 新增 `src/services/music/capabilities.js`
- **输入（契约）**：`02` §5.1（IPC 通道与约束）、§5.2（信封）、§5.3（错误码）、§5.5（合并规则）、§B.4（权威源/镜像）、§5.4（action 白名单）
- **实现要点**
  1. **迁移零成本容忍（重要）**：`initLocalStorage.js` 只在 `appVersion === null`（全新安装）时写 localStorage（`store/state.js:5-9`）→ **老用户不会有新字段**。因此所有读取方必须做默认值回退：`getEnabledSources(settings)` 返回 `settings?.enabledSources ?? ['netease']`；`getActiveSource(data)` 返回 `data?.activeSource ?? 'netease'`。**不做迁移脚本、不改 `store/index.js` / `state.js` / `mutations.js`**（`data` 变更由既有 Proxy 插件自动持久化，`02` 附注已确认）。
  2. `capabilities.js`：`PROVIDER_META = [{ id:'netease', name:'网易云音乐', actions:[] }]`（P0 只有 netease；QQ/酷狗**不写入**，避免出现"未接入"可见痕迹）；`supportsAction(source, action)`；`getEnabledSources(settings)`。
  3. `remote.js`：`invokeProvider(source, action, params)` 封装 `ipcRenderer.invoke('provider:invoke', {source, action, params})`；
     - `ipcRenderer` 获取方式照抄现有写法：`process.env.IS_ELECTRON === true ? window.require('electron') : null`（`Player.js` / `settings.vue` 同款）；
     - **非 Electron（web 模式）不抛异常**：直接返回 `{ ok:false, error:{ code:'PROVIDER_UNAVAILABLE', message:'平台功能仅在桌面端可用', retryable:false } }`（`02` §F.1 要求 `yarn serve` 不坏）；
     - `invokeProvider` **永不 reject**；`retryable===true` 时才允许自动重试（≤2 次指数退避），P0 无可重试场景，**先不实现重试**，只保留分支注释。
  4. `index.js`（门面）：`getProviderStatuses()` 调 `provider:health` 并按 §5.5 合并 → `loggedIn = status.session.known ? !!status.session.loggedIn : isAccountLoggedIn()`；`netease` 分支**只读 `utils/auth.js` 的 `isAccountLoggedIn`（只 import，不改该文件）**；`getStatus(source)`、`getActiveSource()`、`isProviderAvailable(source)`。门面**不提供任何业务数据方法**（P0 无业务；`source==='netease'` 时调用方继续用 `@/api/*`）。
  5. 注释写明：`data.activeSource` 是**UI 镜像**，权威源为主进程 `providers.active`（§5.7），P0 不做双写同步（无切换入口），仅留 TODO 指向 P1。
- **明确不做**：不改 `utils/auth.js`、`utils/request.js`、`src/api/**`、`store/index.js`、`store/mutations.js`、`store/plugins/**`；**不加页面、不加路由、不加任何可见 DOM**；不实现切换逻辑（P1）；不接 store 到任何组件。
- **验收**：`AC-ACCT-07` 的前置（默认激活平台为 `netease`）；`AC-ACCT-02` 的"不携带其他平台凭据"前置（P0 请求路径零改动）；`F-003`/`F-006` 骨架。
- **自测（A 轨）**：`node --experimental-default-type=module --check` 三个新文件；`grep -n "activeSource\|enabledSources" src/store/initLocalStorage.js` 恰为 2 处；`git diff --stat src/store/` 只出现 `initLocalStorage.js`。**B 轨**：`yarn serve`（web 模式）与 `electron:serve` 均无新增 warning；`console.log(getEnabledSources(undefined))` 与存在值两种场景均返回 `['netease']`。
- **冲突点**：`initLocalStorage.js` 是单写者文件；U-005/U-007~U-009 都不得碰它。`services/music/` 目录由本卡先建（P1 才往里加 remote action 实现）。

---

### 【U-004】`AppImage.vue` 统一图片组件

- **批次**：Batch 1｜**依赖**：**U-001 完成**（用 `normalizeImageUrl` / `placeholderImage`）｜**负责**：`fullstack-dev-A`
- **文件**：新增 `src/components/AppImage.vue`（唯一文件；**不做全局注册、不改 `src/main.js`**，各使用方本地 `import`）
- **输入（契约）**：`02` §5.6（props 与失败策略）、`03` §4.1（Props 表）、`03` §3.2.1（流程图）、`03` §3.2.3（三态）、`03` §3.2.4（lazy/eager 规则）
- **实现要点**
  1. Props 严格照 `03` §4.1：`src: String`(默认 `''`)、`size: Number`(默认 `0`)、`source: String`(默认 `'netease'`)、`fallback: String`(默认 `'cover'`)、`lazy: Boolean`(默认 `true`)、`alt: String`(默认 `''`)。**`src` 传原始值，组件内部归一化**。
  2. 内部状态：`currentSrc`、`attempt`（0→1→2 上限）、`state`（`loading|loaded|fallback`）；`imageStyles`/`class`/`style` **透传到根 `<img>`**，组件**不自带尺寸/圆角/边框**（宽高圆角由使用方 class 决定，`03` §4.1 硬要求）。
  3. 加载链：`attempt=0` → `normalizeImageUrl(raw,{size,source})`；返回 `null` → **直接渲染占位、不发起任何请求**（AC-IMG-03/06 的"Network 无该图请求"）；加载失败 → `attempt=1` 用 `normalizeImageUrl(raw,{size:0,source,stripParam:true})`（去尺寸参数的原图）重试 1 次 → 仍失败 `attempt=2` → 切 `fallback` 占位并停在占位（**计数上限 2，绝不再发请求，防死循环**）。
  4. `fallback` 值 → `placeholderImage(fallback)`；`alt` 恒为空串（**不得**给会影响视觉的文本，禁止裂图瞬间闪 alt）。
  5. `loading` 绑定：`lazy ? 'lazy' : 'eager'`；`decoding="async"`。**失败后不清空父容器高度** —— 占位 SVG 自带 `viewBox` + `width/height:100%` + `object-fit:cover`，保证布局不塌（`03` §3.2.1）。
  6. dev 日志：`if (process.env.NODE_ENV !== 'production') console.debug('[img-fallback]', raw, {size, source, attempt})`（**只打 raw 与参数，不打 cookie/token**）。
  7. 事件：`load` → payload `{src}`，`fallback` → payload `{kind, raw}`（仅诊断用，业务不得依赖）；可选暴露 `reload()` 方法（重置 attempt，P1 用）。
  8. **不写任何缓存**（不落 Dexie/localStorage/内存持久态）→ 重新进入页面或滚动重渲染时从原始 `src` 重新请求，满足 AC-IMG-04。
- **明确不做**：不新增骨架屏/扫光动画；不写"重试按钮"；不做图片预加载器/缓存层；不在组件内改使用方布局；不注册为全局组件（避免改 `main.js` 造成冲突）。
- **验收**：`AC-IMG-02`（无裂图 icon）、`AC-IMG-04`（失败不缓存）、`AC-IMG-06`（断网不崩、不白屏）、`S-2`。
- **自测（A 轨）**：逐项走查 §3.2.1 流程图 7 个分支（null 直占位 / 成功 / 首次失败→去参重试 / 二次失败→占位 / 计数上限不再请求 / fallback kind 三种 / lazy=false 出 `loading="eager"`），把走查结论写进交付说明；`grep -n "localStorage\|db\." src/components/AppImage.vue` 必须**无输出**（证明不落缓存）；`grep -c "attempt" ` 复核上限逻辑。**B 轨**：装依赖后 `yarn lint` + 用 U-007 联调在真实页面验证（卡 U-004 不单独开页面）。
- **冲突点**：文件独占，无冲突。**注意**：`AppImage.vue` 会被 20+ 文件 import，导出方式（`export default { name:'AppImage' }`）一旦定下不要中途改名。

---

### 【U-005】主进程 provider 注册表 + netease 占位适配器 + IPC + `/providers/health`

- **批次**：Batch 1｜**依赖**：**U-002 完成**｜**负责**：`fullstack-dev-B`
- **文件**
  - 新增 `src/electron/providers/registry.js`
  - 新增 `src/electron/providers/netease/index.js`
  - 新增 `src/electron/providers/ipc.js`
  - 修改 `src/background.js`（**只加不改**：`createExpressApp()` 内加 `GET /providers/health`；`initIpcMain` 同处调用 `registerProviderIpc`）
- **输入（契约）**：`02` §5.1~§5.5、§F.3（health 期望响应精确 JSON）、§B.5（background.js 改动边界）
- **实现要点**
  1. `registry.js`：模块级单例；**lazy `require`/动态 `import` 每个 adapter 并 try/catch 隔离**（单平台加载失败只影响该平台，`available:false, reason:'load_failed'`）；暴露 `health()`（同步/轻量，**禁止发起上游请求**）、`invoke(source, action, params)`、`active()`/`setActive(id)`（读写 `electron-store` 的 `providers.active`，store 由 `init(opts)` 注入，缺省安全降级）。
     - **顶层不得 `require('electron')`/`axios`**（纯 Node 冒烟要求，见 §0）。
     - `invoke`：`source` 不在白名单 → `PROVIDER_UNAVAILABLE`；`action` 不在该 provider 的 `actions` 白名单 → `UNSUPPORTED`；`params` 含 `url|headers|cookie|referer` 任一键 → 直接拒绝（§5.1）；**永不 throw**，统一返回信封 `{ok:false,error:{code,message,retryable}}`；记录 `lastErrorCode` 供 `status()` 展示。
  2. `netease/index.js`：**只实现 `status()`** → `{ id:'netease', name:'网易云音乐', available:true, session:{ known:false } }`（**不得出现 `loggedIn`，不得伪造**）；`actions: []`；`invoke` 一律 `UNSUPPORTED`。不读 renderer 存储、不发请求。
  3. `ipc.js`：导出 `registerProviderIpc({ store })`；内部 `const { ipcMain } = require('electron')`；注册 `ipcMain.handle('provider:invoke')` 与 `'provider:health'`（返回 `{ok:true,data: ProviderStatus[]}`）；**必须有 `let registered=false` 幂等守卫**——`initIpcMain` 在窗口创建流程里被调用，窗口重建会重复注册并抛 `Attempted to register a second handler`。`provider:session-changed` 只留 `sendSessionChanged(source,status,reason)` 辅助函数，P0 无人调用。
  4. `background.js` 精确改动（**加在 `createExpressApp()` 内、`expressApp.use('/', express.static(...))` 之前**，避免被静态中间件吃掉）：
     ```js
     expressApp.get('/providers/health', (req, res) => {
       res.json({ ok: true, data: providerRegistry.health() });
     });
     ```
     IPC 注册放在 `initIpcMain(this.window, this.store, this.trayEventEmitter)` 之后一行，传 `{ store: this.store }`。
  5. **不得动**：`webPreferences`（`webSecurity:false/nodeIntegration:true/contextIsolation:false`）、NCM API 启动（105-108）、`/api` 代理与 `/player`（152-171）、单例锁、`initIpcMain` 内部、`src/electron/ipcMain.js`（不加逻辑）。
- **明确不做**：不实现 QQ/酷狗 adapter 与任何网络 action；不做 `provider:invoke` 的业务实现；不把 expressApp 暴露给其它模块；不改 `ipcMain.js`/`ipcRenderer.js`；不改 `package.json`（**不装 `tough-cookie`**，cookiejar 自写已在 U-002）。
- **验收**：`02` §F.3 health 期望值**逐字符一致**：
  `{"ok":true,"data":[{"id":"netease","name":"网易云音乐","available":true,"session":{"known":false}}]}`；
  `AC-ACCT-05/06` 上报不造假（`session.known=false`，无 `loggedIn` 字段）；provider 初始化失败不阻塞启动、不阻塞网易云。
- **自测（A 轨）**：`node --experimental-default-type=module --check` 三个新文件；`grep -n "'electron'" src/electron/providers/registry.js src/electron/providers/netease/index.js` 必须**无输出**；`git diff src/background.js` 只含上述两处新增（无删除行）；`node --experimental-default-type=module scripts/provider-smoke.mjs`（U-010 交付后可跑）输出与 F.3 一致。**B 轨**：`electron:serve` 后 `curl -s http://127.0.0.1:27232/providers/health` 与 F.3 比对；再确认启动日志中 NCM API 10754 与 Express 27232 正常（无回归）。
- **冲突点**：`src/background.js` **本卡独占**；U-002 已完成不得再动 `providers/` 下三个基础件（如需修改必须回报，不许就地改契约）。

---

### 【U-006】登录页仅扫码 + 二维码提示层补丁（`loginAccount.vue`）

- **批次**：Batch 1（**无前置，可与 Batch 0 同日开工**）｜**负责**：`fullstack-dev-D`（**全项目风险最高卡，指定单人完成、禁止拆给多人**）
- **文件**：修改 `src/views/loginAccount.vue`（唯一文件）
- **输入（契约）**：`03` §3.1.1~§3.1.5（保留/移除/文案/交互清单）、§5.1（P0 文案）、`01` D-2 + AC-LOGIN-01/05/06/07、`02` §F.4（冻结区边界）、主理人已拍板的三条边界（§8 ①②③）
- **实现要点**（**最小 diff，逐项照做**）
  1. **移除（模板）**：三块 `.input-box`（手机号/区号 9-36、邮箱 38-53、密码 54-71）、`.confirm` 整块（82-91）、`.other-login` 整块（92-104）、`.notice` 整块（105-109）；拆掉 73 行外层 `v-show="mode == 'qrCode'"` 包裹 → 二维码区**常显**。
  2. **移除（脚本）**：`data` 的 `mode/countryCode/phoneNumber/email/password/smsCode/inputFocus/processing`；方法 `validatePhone/validateEmail/login/changeMode`；import 的 `md5`（`crypto-js/md5`）、`loginWithPhone`、`loginWithEmail`；`created` 里 `$route.query.mode` 分支（152-154）→ 只留 `this.getQrCodeKey()`。
  3. **移除（样式）**：`.input-box`（含嵌套 `input`/`::placeholder`/`.active`/`.svg-icon`/`.inputs`）、`.confirm button`、`.other-login`、`.notice`、`@keyframes loading`、`button.loading`、`.loading span*`。
  4. **必须原样保留**（**逐字不改**）：`.section-1` logo + `.title`；`qrCodeSvg`/`qrCodeKey`/`qrCodeCheckInterval`/`qrCodeInformation`；`getQrCodeKey()`（235-265，含 `QRCode.toString` 参数与 `.finally(() => NProgress.done())`）、`checkQrCodeLogin()`（266-288，800/801/802/803 判定、`clearInterval`、`replaceAll(' HTTPOnly','')`）、`handleLoginResponse()`（217-234，`setCookies` → `loginMode='account'` → `fetchUserProfile` → `fetchLikedPlaylist` → `push('/library')`）；import 的 `QRCode`/`NProgress`/`setCookies`/`nativeAlert`、`mapMutations(['updateData'])`、`isElectron` computed、`beforeDestroy` 清定时器。**`handleLoginResponse` 里的 `data.code === 200` 与 `processing = false` 分支保持不动**（`processing` 移除后该赋值会报错 → 只移除 `this.processing = false` 这两处赋值语句，其余逻辑不动）。
  5. **新增（唯一允许的 3 处补丁，主理人已拍板）**：
     - ① 800 文案替换：`'二维码已失效，请重新扫码'` → **`'二维码已过期，正在刷新…'`**（`checkQrCodeLogin` 内 800 分支，**不动** `this.getQrCodeKey()` 的调用顺序与位置）；
     - ② `.qr-code-container` 加 `min-height: 240px`（192 + 2×24，防加载/失败时布局跳动）；容器 `v-show="qrCodeSvg"` **保留**；新增唯一 DOM：`<a v-if="qrState === 'expired' || qrState === 'error'" class="qr-refresh" @click="refreshQrCode">重新获取二维码</a>`（文案硬编码中文，**不新增 i18n key**）；
     - ③ 失败 `catch` + 重试入口：`getQrCodeKey()` 补 `.catch(...)`（**不改变 resolve 路径**）→ 失败时 `qrState='error'`、`qrCodeInformation='网络异常，点击重试'`、清掉旧 `qrCodeKey` 以免产生无效轮询；轮询 `loginQrCodeCheck` 加 `.catch(...)`：**不停止轮询**，累计连续失败 ≥3 次后切 `qrState='error'` 与文案，任一次成功即复位 `qrState` 与文案（`failCount` 计数，成功清零）。`refreshQrCode()` → 若 `qrState==='error'|'expired'` 调 `getQrCodeKey()`（内部 `checkQrCodeLogin` 先 `clearInterval`，保证**永远只有一条轮询**）；点击后立刻置为不可再点（`refreshing` 标志）防连点。允许**最小实现**：`qrState` 字符串或 `qrError` 布尔（`03` §4.3 明确不强制 7 态枚举）。
  6. `/login/account?mode=phone` 之类 URL 参数：**不再产生任何效果**（页面恒为扫码），不报错、不跳转。
- **明确不做**：不改 800/801/802/803 的判定语义、不改 `setCookies`、不改跳转顺序与 `NProgress` 时序；**不实现 S-6「已取消」态**（码值未证实，MVP 不虚构状态；实测确认后再排 P1）；不改**任何** `src/api/auth.js` 的导出（`loginWithPhone/loginWithEmail` 保留）；不改 `utils/auth.js`、`views/login.vue`、`loginUsername.vue`、`router/index.js`；不加"返回/切换平台/换账号"按钮；不加"不占设备数"任何宣传文案（`01` D-4）；不新增 toast/弹窗。
- **验收**：`AC-LOGIN-01`（页面无 `input`/`select`/无"切换登录方式"）、`AC-LOGIN-07`（无可达密码入口，`/login/account?mode=phone` 亦同）、`AC-LOGIN-05`（过期文案 + 文字链 + 刷新可再登录）、`AC-LOGIN-06`（断网提示可恢复、不崩）；**回归** `AC-LOGIN-02`（803 → 5s 内 `/library`）、`AC-LOGIN-04`（关闭页面不写凭据）。
- **自测（A 轨，静态）**：`grep -c "<input" src/views/loginAccount.vue` = **0**；`grep -n "mode\|email\|password\|phoneNumber\|countryCode\|smsCode\|processing\|inputFocus\|md5\|loginWithPhone\|loginWithEmail\|changeMode\|validatePhone\|validateEmail\|other-login\|input-box\|\.notice" src/views/loginAccount.vue` → 结果必须逐条确认为 0 命中（除注释/变量名 `mode` 出现在 `$route.query` 注释里，需人工确认）；`grep -n "getQrCodeKey\|checkQrCodeLogin\|handleLoginResponse\|setCookies\|NProgress\|beforeDestroy" ` 复核**保留项一个不少**；`git diff --stat` 只出现该 1 个文件，且 diff 只有删除 + 上述 3 处补丁（无其它改动）。
- **自测（B 轨，环境恢复后必补，最高优先）**：`yarn lint`；`electron:serve` 后 **扫码全流程回归**：`打开登录页 → 二维码渲染 → 801 文案 → 手机扫码 → 802 → 确认 → 803 → 5s 内进入 /library 且头像/昵称正确`；再测 800（等过期或改 mock）→ 文案与文字链、点文字链只产生一条轮询；再测断网 → 文案变「网络异常，点击重试」、恢复后自动继续；重启应用仍为已登录。
- **冲突点**：`loginAccount.vue` 本卡独占；**U-003~U-011 任何卡都不得碰它**。`smsCode`/`mode` 等残留若被 eslint `no-unused-vars` 命中，属正常，按报错清干净即可。

---

### 【U-010】验证脚本：provider 冒烟 + 脱敏检查

- **批次**：Batch 1｜**依赖**：U-002（基础件）、U-005（registry 与 health 形状）｜**负责**：`fullstack-dev-E`
- **文件**
  - 新增 `scripts/provider-smoke.mjs`
  - 新增 `scripts/check-redaction.mjs`
- **输入（契约）**：`02` §F.3（冒烟与脱敏）、§5.1（禁通用网络能力）、§5.5（status 形状）
- **实现要点**
  1. `provider-smoke.mjs`：**纯 Node、零依赖、不触网**。`import { providerRegistry } from '../src/electron/providers/registry.js'`（用 `node --experimental-default-type=module` 跑）；打印 `JSON.stringify(health())`；断言：`netease` 存在 / `available===true` / `session.known===false` / **返回对象中不存在 `loggedIn` 键** / 不出现 `qq`、`kugou`（P0 白名单只有 netease）；额外调用 `invoke('netease','auth.qr.create',{})` 断言返回 `{ok:false,error:{code:'UNSUPPORTED'}}`、`invoke('qq','x')` → `PROVIDER_UNAVAILABLE`、`invoke('netease','x',{url:'http://x'})` → 被拒；不满足则 `process.exit(1)` 并打印差异。
  2. `check-redaction.mjs`：读 `src/electron/providers/**/*.js`、`src/services/music/**/*.js` 源码文本（`node:fs` 递归）；断言：`console.*`/日志调用行中**不出现** `cookie|MUSIC_U|__csrf|p_skey|skey|qm_keyst|token|uin` 等敏感标识符的**值插值**（白名单：变量名 `redact(` 包裹行、注释行、`types.js` 的 typedef 行）；命中即 `exit 1` 并列出文件:行号。只做静态文本扫描，不引入 eslint 插件。
- **明确不做**：不写网络请求（P0 无网络 action，「触网冒烟」留 P1 加 `auth.qr.create`）；不引 jest/mocha；不改 `package.json` scripts（如需可建议后续加，但 P0 不改）。
- **验收**：`02` §F.3 的"适配器冒烟"与"脱敏检查"可执行化；支撑 `S-4`/`C-2` 的审计留痕（不替代截图对照）。
- **自测（A 轨）**：`node --experimental-default-type=module scripts/provider-smoke.mjs` → 全部断言通过、退出码 0、输出与 F.3 期望 JSON 一致；`node --experimental-default-type=module scripts/check-redaction.mjs` → 退出码 0（可故意插入一行 `console.log(cookie)` 验证它会 fail，然后删掉）。
- **冲突点**：`scripts/diag-image-urls.mjs` 属 U-001，本卡不碰；两个脚本文件名不重叠。

---

### 【U-011】`ProviderSwitcher.vue` 骨架（P0 不挂载、零可见 DOM）

- **批次**：Batch 1（**无前置**，纯展示组件，不读 store、不发请求）｜**负责**：`fullstack-dev-E`
- **文件**：新增 `src/components/ProviderSwitcher.vue`
- **输入（契约）**：`03` §4.2（props/事件/状态/可见性）、§3.3.2（平台项四态）、§5.2（P1 文案）
- **实现要点**
  1. Props 照 `03` §4.2：`sources: Array`（`{id,name,loggedIn,available,reason,nickname}`，值为**渲染层合并后**展示态）、`active: String`、`busy: String`、`variant: 'menu'|'setting'`。
  2. **根元素 `v-if="sources.length > 1"`**（`03` §4.2 硬要求：`<=1` 时不渲染任何节点）→ P0 恒不渲染。
  3. 事件只 `$emit('select', id)` / `$emit('logout', id)`；**组件内不发请求、不做路由跳转、不读 store、不读 `isAccountLoggedIn`**（由父级注入合并后的 props）。
  4. 四态渲染（当前 / 已登录非当前 / 未登录 / 不可用置灰带 `reason`）按 §3.3.2；文案按 §5.2（硬编码中文，**不新增 i18n key**；P1 再 i18n）；样式只用现有 `var(--color-*)` 变量，圆角 6px、分组标题 `opacity .48`。
  5. 文件顶部注释写明：`P0 不挂载 —— 挂载点在 P1（Navbar 用户菜单顶部分组 + settings.vue 一行），挂载时必须保持 v-if 门禁`。
- **明确不做**：**P0 不得在任何页面/组件中 import 或挂载它**（`Navbar.vue` 用户菜单必须与 0.4.11 逐项一致 → 由 U-007 负责且只能改头像）；不实现 confirm 弹窗与切换流程（父级职责，P1）；不加"即将上线"占位或 toast。
- **验收**：`03` §2.3（P0 平台切换器不可见规则）；`03` §7.4（不在用户菜单/设置页加任何项）；`AC-ACCT-*` 均留给 P1。
- **自测（A 轨）**：`grep -rn "ProviderSwitcher" src/` → **只允许出现 `src/components/ProviderSwitcher.vue` 自身一处**（证明未挂载）；`grep -n "localStorage\|db\.\|isAccountLoggedIn\|\\$router" src/components/ProviderSwitcher.vue` 必须无业务命中；`git diff --stat` 仅新增 1 个文件。**B 轨**：`yarn lint`（保证该文件本身可编译，避免 P1 才发现语法错）。
- **冲突点**：无（文件独占、未挂载）。**严禁**本卡改 `Navbar.vue`（U-007 独占）。

---

### 【U-007】图片替换组 A · 核心列表与封面组件

- **批次**：Batch 2｜**依赖**：**U-004 完成**｜**负责**：`fullstack-dev-A`
- **文件（6 个，全部本卡独占）**
  `src/components/Cover.vue`、`CoverRow.vue`、`TrackListItem.vue`、`TrackList.vue`、`ModalAddTrackToPlaylist.vue`、`Navbar.vue`
- **输入（契约）**：`03` §3.2.5（迁移清单的 fallback/lazy 列）、§3.2.4（eager 白名单）、`02` §D.1（H1/H2/H3/H4 锚点）、§D.2 关键注意点
- **实现要点（逐文件）**
  1. 统一做法：`import AppImage from '@/components/AppImage.vue'`；`<img :src="...">` → `<AppImage :src="<原始字段>" :size="<现状尺寸>" :fallback="'cover'|'avatar'|'mv'" :lazy="true|false" />`，**使用方 class 原样保留**（宽高/圆角/`hover` 类都挂在使用方 class 上）。**严禁新写 `?param=` 拼接**。
  2. `TrackListItem.vue`（现状 10-16 模板、122-128 `imgUrl`）：`imgUrl` 改为 `this.track?.al?.picUrl ?? this.track?.album?.picUrl ?? (原硬编码 p2 图删除)`；**删除 126 行的硬编码默认图**，无地址时交给占位；`size=224`、`fallback='cover'`、`lazy=true`。
  3. `Cover.vue`（现状 19 行 img、67-72 `shadowStyles`）：`imageUrl` prop 语义不变（仍收上游传入串）；`<AppImage :src="imageUrl" :size="0" :fallback="type === 'artist' ? 'avatar' : 'cover'" :lazy="true" />`（`size=0` 保留上游已带的 param，见 U-001 R5）；`shadowStyles` 改为 `backgroundImage: url(${normalizeImageUrl(this.imageUrl,{size:0}) || placeholderImage(...)})` —— **注意** `shadowStyles` 是 `v-show` + `transition` 内（§3.2.4 第 2 类）：CSS 无法监听 error，只做归一化即可（`02` §D.2 明确可接受"仅少一层模糊光影"）。
  4. `CoverRow.vue`（现状 104-115 `getImageUrl`、`image-url` 传入 `Cover`）：**删除 110 行硬编码默认图与 114 行裸拼 `?param=512y512`**，`getImageUrl(item)` 改为 `item.img1v1Url || item.picUrl || item.coverImgUrl`（**返回原始串，不拼参**）；传入 `Cover` 时用 `:image-url="getImageUrl(item)"`（`Cover` 自己归一化）。若该分支的 `img1v1Url` 特殊图（`5639395138885805.jpg`）逻辑要保留 → 改为返回原始地址，**不得再返回硬编码默认图**。
  5. `TrackList.vue`（现状 6 行 `rightClickedTrackComputed.al.picUrl | resizeImage(224)`）：**加可选链** `rightClickedTrackComputed?.al?.picUrl`（当前 `al` 缺失会直接抛错，`02` §D.1 H2）；改 `AppImage`，`size=224`、`fallback='cover'`、`lazy=true`。
  6. `ModalAddTrackToPlaylist.vue`（现状 20 行）：改 `AppImage`，`size=224`、`fallback='cover'`、**`lazy=false`（eager，§3.2.4 第 1 类：`v-show` 弹层内）**。
  7. `Navbar.vue`（现状 46-51 头像、112-116 `avatarUrl`）：`avatarUrl` 改为 **只返回用户真实头像原始串**（`this.data?.user?.avatarUrl` 且 `isLooseLoggedIn` 为真时才有值，否则返回 `''`）；**删除 115 行 `http://s4.music.126.net/...default_avatar.jpg` 硬编码**；头像改 `<AppImage :src="avatarUrl" :size="512" :fallback="'avatar'" :lazy="false" />`（30px 首屏固定位 → eager）。**`avatarUrl` 为空时 AppImage 不发起任何头像请求**（满足 AC-IMG-03）。
- **明确不做**：**不改 `Navbar.vue` 用户菜单**（ContextMenu 内仍是 设置 / 登录或退出 / hr / GitHub，逐项与 0.4.11 一致，**不得插 ProviderSwitcher 或任何新项**）；不改 `Cover.vue` 的 props 契约与外部尺寸计算；不改各组件既有 CSS 尺寸/圆角；**不把长列表改 eager**；不动 `utils/filters.js`（U-009）。
- **验收**：`AC-IMG-01`（Network 无 `?param=..?param=..`、https、仅一组 param）、`AC-IMG-02`（失败显占位、无裂图 icon）、`AC-IMG-03`（未登录顶栏头像为内置占位、Network 无头像外链请求）、`AC-IMG-05`（首页/音乐库/歌单/专辑/歌手 5 处抽样 0 裂图）。
- **自测（A 轨）**：`grep -n "s4\.music\.126\.net\|p2\.music\.126\.net" src/components/` → **必须 0 命中**；`grep -n "?param=" src/components/` → **0 命中**；`grep -c "AppImage" ` 每个文件 ≥1 且 import 路径正确；`git diff --stat` 只列这 6 个文件；人工走查 lazy/eager 判定（Navbar=products eager，其余 lazy）；`Navbar.vue` diff 中**不得出现** `ContextMenu` 区块改动。**B 轨**：`yarn lint` + `electron:serve` 后按 `03` §6.1 的 AC-IMG-01/02/03/05 逐条验（含 DevTools Network 截图：未登录时不得出现任何头像请求）。
- **冲突点**：`Cover.vue` 的上游调用方在 `playlist/album/artist.vue`（U-009 卡）——两队只改各自文件；`Cover` 只消费 `imageUrl` 字符串，**不许本卡顺手改上游传参**（若有必须改，回报后由 U-009 卡处理）。

---

### 【U-008】图片替换组 B · 播放器 / 卡片 / 歌词

- **批次**：Batch 2｜**依赖**：**U-004 完成**｜**负责**：`fullstack-dev-B`
- **文件（6 个，本卡独占）**
  `src/components/Player.vue`、`src/components/FMCard.vue`、`src/components/DailyTracksCard.vue`、`src/components/MvRow.vue`、`src/views/lyrics.vue`、`src/utils/Player.js`
- **输入（契约）**：`03` §3.2.5、§3.2.4、`02` §D.2 关键注意点（`Player.js:623/628` 热点）
- **实现要点（逐文件）**
  1. `Player.vue` 底部播放器封面（现状 `:src="currentTrack.al && currentTrack.al.picUrl | resizeImage(224)"`）：改 `AppImage`，`:src="currentTrack?.al?.picUrl"`、`:size="224"`、`fallback="cover"`、**`lazy=false`（eager，首屏常驻，§3.2.4 第 4 类）**；保留 `currentTrack` 为空时的整体 `v-if` 守卫。
  2. `FMCard.vue`（现状 `nextTrackCover` 64-67、`getColor` 93-99、模板 `:src="track.album && track.album.picUrl | resizeImage(512)"`、隐藏预加载 `<img :src="nextTrackCover">`）：
     - 模板主封面 → `AppImage`（`src="track?.album?.picUrl"`, `size=512`, `fallback="cover"`, `lazy=true`）；
     - `nextTrackCover` → 用 `normalizeImageUrl(this.player._personalFMNextTrack?.album?.picUrl,{size:512})`（**不再裸拼 param、不再 `.replace('http://','https://')`**）；隐藏预加载 img 若保留必须 `src` 为归一化后的值（**`lazy=false`**，隐藏元素用 lazy 会永不加载，`02` §D.1 H4）；
     - `getColor()` 里的 `cover` → `normalizeImageUrl(picUrl,{size:512})`，**为 null 时直接 return**（否则 `Vibrant.from(null)` 抛错），保留 `picUrl` 缺失的既有守卫。
  3. `DailyTracksCard.vue`（现状 `coverUrl` 拼接）：`coverUrl` 计算属性 → `normalizeImageUrl(this.track?.album?.picUrl ?? this.track?.al?.picUrl, {size:1024})`；模板改 `AppImage`（`fallback="cover"`, `lazy=true`）。
  4. `MvRow.vue`（现状 `getUrl` 50-58：`.replace(/^http:/,'https:') + '?param=464y260'`）：`getUrl(mv)` → `normalizeImageUrl(mv?.cover || mv?.imgurl16v9 || mv?.coverUrl, {size:464})`（**16:9 图，注意 size 语义**：网易云 `param=NyN` 会强制正方形，现状就是 464x260 方图 → 保持 `{size:464}` 与现状一致，**不改比例**）；模板改 `AppImage`，`fallback="mv"`、`lazy=true`；若存在 `.shadow` 的 CSS `background-image`，同样过 `normalizeImageUrl`（`03` §3.2.4 末条）。
  5. `views/lyrics.vue`（现状 359/362/714 三处：1024/512/256）：三处 `imageUrl` 类计算属性改为 `normalizeImageUrl(this.player.currentTrack?.al?.picUrl, {size:1024|512|256})`（各自保持原尺寸），模板 714 行附近的 `<img :src="imageUrl">` 改 `AppImage`、`fallback="cover"`、**`lazy=false`（歌词页当前封面 = eager）**；保留 `?.` 可选链（现状已有，别退化）；**不改**歌词滚动/同步/`ipcRenderer.send('updateLyric')` 逻辑。
  6. `src/utils/Player.js`（623/628，**非 DOM，进系统媒体信息/通知**）：只做 `normalizeImageUrl(track.al?.picUrl, {size:224|512})` 替换裸拼接；**顺带修 `track.al.picUrl` 无 `?.` 的潜在 TypeError**；**不加错误处理与监听**（不在 DOM，无法监听 error，`02` §D.2 明确）。
- **明确不做**：不改 `utils/Player.js` 的播放/队列/Howler 逻辑（只换两处 URL 生成）；不改歌词同步、进度条、音量、私人 FM 业务；不改 `lyrics.vue` 的背景渐变/`background-image: linear-gradient` 相关样式；不加播放入口；不碰 `Player.vue` 的 `resizeImage` 之外的结构。
- **验收**：`AC-IMG-01`、`AC-IMG-05`（歌词页 + 底部播放器两处抽样 0 裂图）、`AC-IMG-06`（断网启动不崩、无 unhandled rejection —— 本卡修掉 `track.al.picUrl` 无 `?.` 也是其中一环）；回归 `C-3` ⑤⑥⑦（播放/队列/歌词）。
- **自测（A 轨）**：`grep -n "?param=\|replace('http://'\|resizeImage" src/components/Player.vue src/components/FMCard.vue src/components/DailyTracksCard.vue src/components/MvRow.vue src/views/lyrics.vue src/utils/Player.js` → **0 命中**；`grep -n "track\.al\.picUrl" src/` → 无裸访问（只剩 `track?.al?.picUrl` / `track.al?.picUrl`）；`git diff --stat` 只列 6 个文件。**B 轨**：`yarn lint`；`electron:serve` 后播放一首歌 → 底部播放器封面正常、歌词页封面与背景正常、私人 FM 卡片着色（Vibrant）仍生效、系统媒体信息（macOS 通知中心/媒体键面板）封面正常；断网重进歌词页 → 占位不崩。
- **冲突点**：`utils/Player.js` 被 U-003 只读引用（`services/music` 不 import 它，无冲突）；**`Player.vue` 与 `utils/Player.js` 同名易混**，提交信息里写全路径。MvRow 的 `464y260` 比例问题若开发发现现状其实是 16:9 变形，**不要自行改比例**，回报后统一处理。

---

### 【U-009】图片替换组 C · 页面与工具（filters / db）

- **批次**：Batch 2｜**依赖**：**U-004 完成**｜**负责**：`fullstack-dev-C`
- **文件（9 个，本卡独占）**
  `src/utils/filters.js`、`src/utils/db.js`、`src/views/playlist.vue`、`album.vue`、`artist.vue`、`artistMV.vue`、`library.vue`、`loginUsername.vue`、`settings.vue`
- **输入（契约）**：`02` §D.1（H6：`db.js` 预热无 catch）、§D.2 关键注意点、`03` §3.2.5
- **实现要点（逐文件）**
  1. `src/utils/filters.js`（63-70 `resizeImage`）：**保留过滤器名与默认参数 `size = 512`**（`{{ x | resizeImage }}` 调用形式不变，`03` §3.2.5 兼容口径允许），内部改为 `normalizeImageUrl(imgUrl, { size, source: 'netease' }) || ''`（返回空串保持旧行为：无地址不渲染）；**删除 `slice(0,5)/slice(4)` 与裸拼 `?param=`**。`filters.js` 顶部新增 `import { normalizeImageUrl } from '@/utils/imageUrl';`（确认 `@` 别名在 filters.js 里可用；若不行用相对路径 `./imageUrl`）。
  2. `src/utils/db.js`（93-106 `cacheTrackSource`）：`let cover = trackInfo.al?.picUrl;`（**补可选链**）；三行裸 `axios.get(cover + '?param=...')` 改为 `const c = k => normalizeImageUrl(cover,{size:k})` 后 `if (c) axios.get(c).catch(() => {})` —— **必须加 `catch`**（现状无 catch，失败产生 unhandled rejection 噪音）；`cover` 为 null 时**跳过预热**（不发无效请求）。**不改** Dexie `yesplaymusic` v4 表结构、数字 `&id` key、`Number(id)` 逻辑、`cacheTrackSource` 的 `db.trackSources.put` 流程。
  3. `playlist.vue`（`image-url="playlist.coverImgUrl | resizeImage(1024)"` 传 `Cover`、`data.user.avatarUrl | resizeImage` 的 `<img>`）：`Cover` 那处**保留传参形式不变**（过滤器已合力归一化）；`data.user.avatarUrl` 的 `<img>` 改 `AppImage`、`fallback="avatar"`、`size=0`、`lazy=false`（页头）。
  4. `album.vue`（`image-url="album.picUrl | resizeImage(1024)"` 传 `Cover`）：保留传参，无需改（若该文件无裸 `<img>`，**本卡对该文件可以零改动并说明**）。
  5. `artist.vue`（5 行 `<img :src="artist.img1v1Url | resizeImage(1024)" loading="lazy">`、259 行 `coverUrl: ${mv.imgurl16v9 || mv.cover || mv.coverUrl}?param=464y260`、`latestMV.coverUrl`）：头像与 `latestMV` 改 `AppImage`（头像 `fallback="avatar"` `lazy=false`；MV `fallback="mv"` `lazy=true`）；259 行 → `normalizeImageUrl(mv?.imgurl16v9 || mv?.cover || mv?.coverUrl, {size:464})`。`latestRelease.picUrl | resizeImage` 传 `Cover` 的分支不动。
  6. `artistMV.vue`（6 行 `<img :src="artist.img1v1Url | resizeImage(1024)">`）：改 `AppImage`，`fallback="avatar"`、`lazy=false`。
  7. `library.vue`（6 行 `data.user.avatarUrl | resizeImage` 44px 头像）：改 `AppImage`、`fallback="avatar"`、`lazy=false`（§3.2.4 第 3 类）。
  8. `loginUsername.vue`（36 行 `user.avatarUrl | resizeImage` 结果头像）：改 `AppImage`、`fallback="avatar"`、`lazy=false`。**不改**该页任何登录/检索逻辑与样式（`03` §7.10）。
  9. `settings.vue`（`<img class="avatar" :src="data.user.avatarUrl">` 等 3 处 img）：用户头像改 `AppImage`、`fallback="avatar"`、`lazy=false`；**其余 img（如主题/图标等静态资源）若为本地 `/img/...` 静态图则不动**，逐处判断并记录；**不得新增任何设置项/平台行**（`03` §2.2 E-6 / §7.4）。
- **明确不做**：不改 `utils/request.js`、`utils/auth.js`、`src/api/**`（冻结区）；不改 Dexie 版本与表；不改 `settings.vue` 任何非图片逻辑；不新增设置项/平台行；不动 `loginUsername.vue` 的逻辑；不把 `Cover` 传参改成别的形状。
- **验收**：`AC-IMG-01/02/05/06`（音乐库-我喜欢的音乐、歌单详情、专辑详情、歌手详情 4 处 0 裂图；断网不崩溃）；回归 `C-3` ⑨⑩⑪（我的歌单/我喜欢的音乐、收藏、设置项生效并持久化）。
- **自测（A 轨）**：`grep -n "?param=\|slice(0, 5)\|slice(4)" src/utils/filters.js src/utils/db.js src/views/*.vue` → **0 命中**；`grep -n "axios.get" src/utils/db.js` 三行均带 `.catch(`；`grep -rn "db.js\|filters.js" ` 复核未改动 Dexie 表定义（`git diff src/utils/db.js` 只含 `cacheTrackSource` 内的封面预热段）；`git diff --stat` 只列本卡 9 个文件（可为零改动的文件需在说明里写明"判断后无需改"）。**B 轨**：`yarn lint`；`electron:serve` 后清 IndexedDB 与不清各验一次（H6 对照）；按 `03` §6.1 走 AC-IMG-01/02/05/06；确认设置页可正常开关并持久化（回归 ⑪）。
- **冲突点**：`filters.js` 是"全局过滤器"→ 改动会影响 U-007/U-008 未改的 `| resizeImage` 调用点（**预期内，无写冲突**，但需在提交说明里提醒另两个实例不要"顺手"再改 filters.js）；`settings.vue`/`library.vue` 与 U-007 的 `Navbar.vue` 无交集。

---

## 4. 并行排期建议

### 4.1 文件归属表（**唯一写者**；任何跨卡修改必须先回报 team-lead 改派）

| 卡 | 独占文件 | 实例 |
|---|---|---|
| U-001 | `src/utils/imageUrl.js`、`tests/imageUrl.test.mjs`、`scripts/diag-image-urls.mjs` | A |
| U-002 | `src/electron/providers/{types,sessionStore,httpClient}.js` | B |
| U-003 | `src/store/initLocalStorage.js`、`src/services/music/*`（3 新增） | C |
| U-004 | `src/components/AppImage.vue` | A |
| U-005 | `src/electron/providers/{registry,ipc}.js`、`src/electron/providers/netease/index.js`、**`src/background.js`** | B |
| U-006 | **`src/views/loginAccount.vue`** | D |
| U-007 | `Cover.vue`、`CoverRow.vue`、`TrackListItem.vue`、`TrackList.vue`、`ModalAddTrackToPlaylist.vue`、**`Navbar.vue`** | A |
| U-008 | `Player.vue`、`FMCard.vue`、`DailyTracksCard.vue`、`MvRow.vue`、`views/lyrics.vue`、**`utils/Player.js`** | B |
| U-009 | `views/{playlist,album,artist,artistMV,library,loginUsername,settings}.vue`、**`utils/filters.js`**、**`utils/db.js`** | C |
| U-010 | `scripts/provider-smoke.mjs`、`scripts/check-redaction.mjs` | E |
| U-011 | `src/components/ProviderSwitcher.vue` | E |

无任何文件被两张卡持有。**特别保护**：`loginAccount.vue`（D 独占）、`Navbar.vue`（A 独占）、`background.js`（B 独占）、`filters.js`/`db.js`（C 独占）——这 5 个是"最容易被顺手改"的文件。

### 4.2 建议派工（5 个 `fullstack-dev` 并行实例）

| 开发 | 波次 1（立即开工） | 波次 2 | 波次 3 | 说明 |
|---|---|---|---|---|
| **实例 A** | U-001 | U-004 | U-007 | 图片主链所有者；U-001 是全项目第一个交付（阻塞 U-004→三组替换），**优先保 U-001 交付** |
| **实例 B** | U-002 | U-005 | U-008 | 主进程链所有者（契约→注册→health）；转 U-008 前须完成 `curl /providers/health` 自查 |
| **实例 C** | U-003 | — | U-009 | 渲染层骨架 → 工具与页面组；`filters.js` 全局影响由其统一收口 |
| **实例 D** | U-006 | — | （协助 U-009 走查 7 处手测） | 最危险卡交单人；做完后转为扫码回归验证者，**不再改码** |
| **实例 E** | U-011 | U-010 | — | 两个小卡；U-010 需等 U-005 落地后补断言，可与 U-005 备份联调 |

**关键路径**：`U-001 → U-004 → U-007/008/009`。若只有 3 个实例：A 做 U-001→U-004→U-007，B 做 U-002→U-005→U-008，C 做 U-003→U-009，D 的 U-006 由 C 之后串行接手（U-006 无前置，建议不要晚于 U-004 开工）。
**并行起手建议**：U-006 与 U-011 无前置 → **第一天就派出去**，不要等 Batch 0 完。

### 4.3 联调顺序（避免"互相等"）
1. U-001 合并 → U-004 立即开工（其余卡不受影响，可继续）。
2. U-004 合并 → U-007/008/009 三组同时开工。
3. U-002 合并 → U-005 开工；U-005 合并 → U-010 断言联调 + `curl /providers/health`。
4. U-003 与 U-011 在 P0 **不产生可见变化**（无挂载），可最后随发布合并，不影响任何图片/登录卡。

---

## 5. 明确不改文件清单（冻结区 · 越界即评审打回）

| 文件/区域 | 冻结理由 | 依据 |
|---|---|---|
| `src/utils/request.js` | 全部页面请求的隐式行为（`withCredentials`/realIP/proxy/301 登出跳转），改它=改所有页面 | `02` §A.2、§F.4 |
| `src/utils/auth.js` | 网易云登录态判定唯一来源（`MUSIC_U` + `loginMode`）；只允许被 import | `02` §F.4、`01` D-2 |
| `src/api/**`（含 `api/auth.js` 的 `loginWithPhone/loginWithEmail/loginQrCodeCreate` **导出不删**） | 既有能力保留，避免引用断裂与导入错 | `02` §B.5、`03` §7.10 |
| `src/views/loginAccount.vue` 的**扫码链路**（`getQrCodeKey` 解析/`QRCode.toString` 参数/轮询 800-803 判定/`setCookies`/`loginMode='account'`/`fetchUserProfile→fetchLikedPlaylist→push('/library')`/`NProgress` 时序） | 唯一登录方式，最高危 | 主理人拍板边界①（纯提示层补丁） |
| `src/router/index.js`（路由表与 `beforeEach` 守卫） | P0 不新增页面入口；`/login/:source` 与 `loginProvider.vue` 属 P1 | 主理人：P0 不新增页面入口 |
| `src/views/login.vue`、`src/views/loginUsername.vue` 的登录/检索逻辑 | web 模式既有入口 | `03` §7.10 |
| `src/store/index.js`、`state.js`、`mutations.js`、`src/store/plugins/**` | `data` 已有 Proxy 自动持久化；新增字段挂 `data` 即可，无需新 store 模块 | `02` §B.4 / 附注 |
| `src/electron/ipcMain.js`、`src/electron/ipcRenderer.js` | 既有 handler 不动；provider IPC 由 `background.js` 调 `providers/ipc.js` 注册 | `02` §B.5 |
| `src/background.js` 的 `webPreferences`、NCM API 启动、`/api` 代理、`/player`、单例锁 | 零回归底线；U-005 只允许"加"不允许"删/改" | `02` §B.5、§E.4 |
| `package.json` 的 `dependencies`/`devDependencies` | P0 不新增运行时依赖 | 主理人拍板；`02` §B.5 |
| `.env.example` | 不新增外部服务地址 | `02` §B.5 |
| `src/components/{Toast,ContextMenu,Modal,ModalNewPlaylist,ButtonIcon,SvgIcon}.vue` | 复用不改 | `03` §7.3 |
| `build/`、`public/img/**`、`src/assets/**` 图标/图片二进制 | 不新增图片资源（占位一律内联 SVG） | `03` §7.2 |
| 主题色/字号/间距/栅格/圆角（`**/*.scss` 与各组件样式段） | 主视觉零变化（仅允许 `.qr-code-container` 加 `min-height:240px` 与删掉密码时代样式、新增 `.qr-refresh` 一条） | `03` §1.1 P-1、§3.1 |

---

## 6. 评审 / 验收门禁

### 6.1 `code-reviewer` 检查点（逐卡过，任一项不过即打回）

**通用（每卡）**
1. `git diff --stat` **只**出现本卡文件清单（多一个文件就打回）；冻结区零改动（对照 §5）。
2. 契约一致性：IPC 信封/错误码/action 白名单/provider 字段**逐字**对齐 `02` §5.1~§5.5；`netease` 必须 `session.known=false` 且**无 `loggedIn` 键**。
3. 无新增 `console.log` 敏感值；`console.debug` 仅 dev 分支且有 `[img-fallback]` 等前缀；`check-redaction` 通过。
4. 无新增依赖（`package.json` 未变）；无引入 `tough-cookie`/其它第三方 cookiejar。
5. 空值/异常分支：**不 throw、不 unhandled rejection**；`provider:invoke` 永不 reject；`AppImage` 计数上限 2。
6. 无 `http://` 外链残留、无 `s4/p2.music.126.net` 硬编码默认图、无 `?param=` 二次拼接（`grep` 复核）。
7. `lazy/eager` 判定与 `03` §3.2.4 四类 eager 白名单一致（Navbar 头像 / library 44px / settings 头像 / 歌词封面 / 底部播放器 / `ModalAddTrackToPlaylist` / FMCard 隐藏预加载）。**特别检查：没有"为了看起来好了"把长列表改 eager**。
8. 命名与 prettier：提交前 husky 会 `prettier --write ./src`，`tests/`、`scripts/` 不在 prettier 范围 → 两目录保持 2 空格 + 单引号手工一致。
9. i18n：**不新增 locale key**（P0 硬编码中文）；既有 `login.loginWithEmail` 等 key 不删。

**专项**
- U-001：单测覆盖 H1/H2/H7 + 幂等 + data URI + 脏 param；`placeholderImage` 无外链、无二进制依赖。
- U-004：不写缓存（`grep localStorage/db.` 为空）、不抛异常、class/style 透传、`alt=''`。
- U-005：`ipcMain.handle` 幂等守卫存在；`/providers/health` 注册在 `express.static` **之前**；`background.js` diff 无删除行。
- U-006：**逐行比对**——`getQrCodeKey`/`checkQrCodeLogin`/`handleLoginResponse` 的判定与顺序未变（只允许新增 `catch`、改 800 文案、加 `qrState`）；`grep "<input"`=0；无 `md5`/`loginWithPhone`/`loginWithEmail` import。
- U-007/U-008/U-009：`?param=` 与硬编码默认图 0 命中；`track?.al?.picUrl` 全用可选链；`db.js` 三处 `.catch(`。

### 6.2 `qa-verifier` 用例（P0 必跑；标注执行前置）

**C 轨 · 无需装依赖即可做（静态 + 脚本）**
| # | 用例 | 期望 | 前置 |
|---|---|---|---|
| Q-01 | `node --experimental-default-type=module tests/imageUrl.test.mjs` | 全绿、退出码 0 | U-001 |
| Q-02 | `node --experimental-default-type=module scripts/provider-smoke.mjs` | 输出 `{"ok":true,"data":[{"id":"netease","name":"网易云音乐","available":true,"session":{"known":false}}]}` | U-005+U-010 |
| Q-03 | `scripts/check-redaction.mjs` | 退出码 0 | U-010 |
| Q-04 | `grep -rn "?param=\|s4\.music\.126\.net\|p2\.music\.126\.net" src/`（排除 `api/`、注释） | 0 命中 | U-007~009 |
| Q-05 | `grep -c "<input" src/views/loginAccount.vue`、`grep -n "loginWithPhone\|loginWithEmail\|md5\|changeMode" src/views/loginAccount.vue` | 0 / 0 | U-006 |
| Q-06 | `grep -rn "ProviderSwitcher" src/` | 仅组件自身 1 处 | U-011 |
| Q-07 | `git diff --stat` 对照 §4.1 归属表 | 每卡文件集一致，冻结区 0 改动 | 全部 |
| Q-08 | `node --experimental-default-type=module --check`（所有新增 `.js`） | 全通过 | 全部 |

**D 轨 · 需环境恢复后（`npx --yes yarn@1.22.22 install` + `NODE_OPTIONS=--openssl-legacy-provider`）**
| # | 用例 | 期望 | AC |
|---|---|---|---|
| Q-10 | `yarn lint` | 0 error（warning 记录不计阻塞） | — |
| Q-11 | `yarn serve`（web 模式） | 可启动、无新增报错（验证 `IS_ELECTRON` 分支判空） | — |
| Q-12 | `electron:serve` + `curl -s http://127.0.0.1:27232/providers/health` | 与 F.3 逐字符一致 | `02` §F.3 |
| Q-13 | 图片正常态走 `03` §6.1：首页推荐/新歌、音乐库-我喜欢的音乐、歌单、专辑、歌手、歌词页、底部播放器，各 ≥3 张 | 0 裂图；Network 无 `?param=..?param=..`、全部 https | AC-IMG-01/05 |
| Q-14 | DevTools 把图床置 404 / 全程断网启动 | 全部显占位 SVG、无裂图 icon、无 alt 闪烁、布局不塌、无未捕获异常 | AC-IMG-02/06 |
| Q-15 | 未登录冷启动看顶栏头像 | 内置头像占位；Network **无任何头像请求** | AC-IMG-03 |
| Q-16 | 断网进页 → 恢复网络重进同一页 | 图重新请求并正常显示 | AC-IMG-04 |
| Q-17 | `/login/account` 页面元素清点 | 只有 logo+标题+二维码+1 行文案；`input`/`select`/切换链接 0 个 | AC-LOGIN-01/07 |
| Q-18 | 扫码全流程（801→802→803） | 5s 内到 `/library`，顶栏+音乐库头像昵称正确；重启仍登录 | AC-LOGIN-02 |
| Q-19 | 二维码过期（800） | 文案「二维码已过期，正在刷新…」+ 文字链可见；刷新后仅一条轮询、可扫通 | AC-LOGIN-05 |
| Q-20 | 扫码过程中断网 → 恢复 | 文案「网络异常，点击重试」/ 自动继续；不崩、不弹堆栈 | AC-LOGIN-06 |
| Q-21 | 二维码页返回/关闭 | 未写凭据；重启仍游客 | AC-LOGIN-04 |
| Q-22 | 手机截图对照：登录前后网易云 App「登录设备管理」 | 条目数一致（用户配合执行） | AC-LOGIN-03 / S-4 |
| Q-23 | 回归清单一~十二（`01` §6.4） | 全绿 | C-3 / S-5 |
| Q-24 | 平台切换器可见性 | 任何页面/菜单/settings 均**无**平台相关文字、分割线、空行 | `03` §2.3 |

### 6.3 `release-integrator` 完成度核对（发版前打勾）

1. **卡交付清单**：11 张卡全部完成，`git diff --stat` 与 §4.1 归属表一致；冻结区 0 改动（对照 §5 逐项 `git diff --exit-code <file>` 为空）。
2. **必做项**：§6.2 的 C 轨 Q-01~Q-08 全绿；§6.2 D 轨 Q-10~Q-24 已跑或**明确记录为"未跑及原因"**（不得默认通过）。
3. **口径**：`/providers/health` 输出为 `netease` 单条且 `session.known=false`；`enabledSources`/`activeSource` 默认值为 `['netease']`/`'netease'`；`ProviderSwitcher.vue` 未被任何文件引用。
4. **零新增依赖**：`package.json` 未变（`git diff package.json` 为空）；`yarn.lock` 未变。
5. **构建**：`npx --yes yarn@1.22.22 electron:build-mac`（或 `electron:serve` 冒烟）结果、无 ABI 报错（`@unblockneteasemusic/rust-napi` 等既有 native 依赖未受影响）。
6. **文案**：P0 新增 2 条 + 改 1 条 + 条件 1 条（`03` §5.1）逐条核对；无裸 i18n key。
7. **遗留登记**：未完成项按 §7 写入 P1 待办，**不得静默丢弃**。

---

## 7. 需确认 / 遗留与 P1 待办

### 7.1 本计划需要 1 条契约确认（blocked-by-nothing 但请尽快给结论）
- **`normalizeImageUrl` 的 `opts` 补充（U-001 卡 R1/R5/`stripParam`，见 §3 U-001 第 4 点）**：`{ size = 0, source = 'netease', stripParam = false }`，`size` 缺省时**保留**原有 `param`，`param` 值含 `?` 的脏值强制删除，`data:` URI 原样返回。
  **理由**：若沿用 §5.6 字面（size 缺省也先删 param），`Cover.vue` 这类"上游以 filter 传参"的入参会被剥掉尺寸 → 直接下全尺寸原图，造成大流量回归。
  **影响面**：`02` §5.6 补 3 行说明即可，不影响任何其它契约；若不采纳，需同步修改 U-004 + U-007/008/009 四张卡（`Cover` 必须显式传 size）。**请架构师裁决**，默认按本计划实现。

### 7.2 P0 有意不做（已与主理人拍板一致，非遗漏）
| 项 | 原因 |
|---|---|
| QQ/酷狗任何业务代码与适配器 | P0 只冻契约；`02` §E.1 "禁止 P0 上线 QQ 功能" |
| `/login/:source` 路由 + `views/loginProvider.vue` | P0 不新增页面入口；`03` §3.3 标为 P1 预留；避免动 `router.beforeEach` 守卫 |
| `ProviderSwitcher` 挂载到 Navbar 用户菜单 / settings 行 | P0 用户菜单必须与 0.4.11 逐项一致；避免与 U-007 抢 `Navbar.vue` |
| 切换平台语义（暂停+清空队列+写 activeSource+路由） | 主理人：语义冻结但 P1 才实现 |
| S-6「已取消」态文案 | 上游码值未证实，MVP 不虚构状态（主理人边界③） |
| 修复 800 之外的任何扫码判定 | 冻结区（主理人边界①） |

### 7.3 P1 待办清单（不排 P0）
1. **P1-1 QQ 适配器**：`providers/qq/{index,auth,endpoints,api}.js`，实现 `auth.qr.create/poll`、`auth.session.status/logout`、`user.profile`、`playlist.list/detail`、`search.tracks`、`track.detail`（全部【待实测】）；`PROVIDER_IDS` 扩 `'qq'`。
2. **P1-2 平台切换器挂载**：Navbar 用户菜单**顶部**分组 + `settings.vue` 一行，均 `v-if="sources.length > 1"`（复用 U-011 组件，零改动或极小改）；四态/文案按 `03` §3.3.2/§5.2。
3. **P1-3 通用扫码页**：`views/loginProvider.vue` + `/login/:source` 路由，**注册在 `/login/account`、`/login/username` 之后**；`source=netease` 重定向 `/login/account`；底部提示位「非官方登录方式…」。
4. **P1-4 切换语义落地**（§5.7 固定顺序）：确认弹窗 → 暂停销毁 Howl → 清 `_list`/`_currentTrack`/进度 → 写 `providers.active` + `data.activeSource` → 未登录跳 `/login/<source>`、已登录跳 `/library` → **不登出原平台**；`<=2s` 出界面（AC-ACCT-03/04）。
5. **P1-5 退出语义**：仅清该平台（`auth.logout` + `sessionStore.clear(id)`）；**严禁触发网易云 `doLogout()`**（AC-ACCT-01）。
6. **P1-6 能力声明驱动入口隐藏**：`capabilities.js` 扩 QQ；只读页（F-102）**任何位置不给播放入口**（AC-ACCT-08）；未接入占位页（AC-ACCT-05）。
7. **P1-7 `track.playUrl` 独立开关默认 off**；`NO_PLAY_URL` 正常化 + UI 置灰，**不伪造可播**。
8. **P1-8 酷狗 ≤1 人日 spike**（F-103）：交付**结论报告**，按 `02` §C.3 三条标准判去留；不通过则砍并向用户说明。
9. **P1-9 会话过期链路**：`SESSION_EXPIRED` → toast + 跳 `/login/<source>`，**不自动回退网易云**（AC-ACCT-06）；启动期校正回落需提示。
10. **P1-10 观测与安全**：`provider-smoke` 加"触网"模式（需人工确认）；`sessionStore` 0600 权限校验脚本；日志脱敏扩到 QQ 字段；`provider:session-changed` 推送接入。
11. **P1-11 S-6 待实测**：验证 800 之外是否存在"取消/拒绝"码值，存在才实现（文案「已取消，请重新扫码」）。
12. **P2（登记不排期）**：Electron 升级后用 `safeStorage`；网易云 cookie 临期静默刷新（`api/auth.js:94 refreshCookie`）；非网易云内容落 Dexie v5（`source` 复合 key）；QQ 播放/音质；跨平台聚合搜索/歌单互导。

### 7.4 P0 交付时仍需用户/环境配合的两项（不是代码问题）
- **A1**：安装依赖并跑 B/D 轨（`npx --yes yarn@1.22.22 install`，注意 electron 二进制与 Node 版本；必要时用 nvm 切 16）。失败则按"待补跑"登记，**不得伪造通过**。
- **A2**：`AC-LOGIN-03` / `S-4` 需用户配合截图网易云 App「登录设备管理」前后对照（本机单账号、无自动化手段）。

---

## 8. 一页速查（派工贴墙）

| 卡 | 批次 | 依赖 | 实例 | 主要文件 | 成败判据 |
|---|---|---|---|---|---|
| U-001 | 0 | — | A | `utils/imageUrl.js` + `tests/` + `scripts/diag-image-urls.mjs` | 单测全绿、幂等、占位内联 |
| U-002 | 0 | — | B | `providers/{types,sessionStore,httpClient}.js` | typedef/错误码齐、顶层无 electron |
| U-003 | 0 | — | C | `store/initLocalStorage.js` + `services/music/*` | 默认 `netease`、老用户回退值、合并登录态 |
| U-004 | 1 | U-001 | A | `components/AppImage.vue` | 2 次重试上限、不缓存、不裂图 |
| U-005 | 1 | U-002 | B | `providers/{registry,ipc,netease/index}.js` + **`background.js`** | `/providers/health` 逐字符一致、`known:false` |
| U-006 | 1 | — | D | **`views/loginAccount.vue`** | `input`=0、扫码链路零改动、800 文案+文字链 |
| U-010 | 1 | U-002,U-005 | E | `scripts/provider-smoke.mjs` + `check-redaction.mjs` | 断言全过、退出码 0 |
| U-011 | 1 | — | E | `components/ProviderSwitcher.vue` | 未被任何文件引用 |
| U-007 | 2 | U-004 | A | `Cover/CoverRow/TrackListItem/TrackList/ModalAddTrackToPlaylist` + **`Navbar.vue`** | 无 `?param=`、无 s4 默认图、菜单未变 |
| U-008 | 2 | U-004 | B | `Player.vue/FMCard/DailyTracksCard/MvRow/lyrics.vue` + **`utils/Player.js`** | 无 `?param=`、无裸 `al.picUrl`、播放回归 |
| U-009 | 2 | U-004 | C | `filters.js`/`db.js` + 7 个 view | `resizeImage` 走归一化、`db.js` 有 catch |

—— 拆得细：拆到"一次可提交、一个人能验收"，开发看卡就能开工，不必再问人。

---

## 9. P1 QQ 功能计划（当前执行版）

### 9.1 共用规则、外部证据与完成定义

1. **契约只引用、不另造**：QQ action 名与 IPC 通道名就是契约键；本计划不另编一套 API-ID，不重写 `02` §G 的请求/响应。字段、状态、文案分别以 `02` §G、`03` §10 为唯一答案。需要改契约时停止开发并回报主理人/架构师。
2. **文件独占**：卡片列出的文件只能由该卡负责人修改；跨卡需要改动时先退回 team-lead 改派。禁止顺手修改 `src/utils/request.js`、`src/utils/auth.js`、`src/api/**`、`src/views/loginAccount.vue`、`src/background.js`、`package.json` 与 `yarn.lock`。
3. **QQ 只读**：不声明/实现 `track.playUrl`，不做音质、播放缓存、NO_PLAY_URL UI，不让 QQ Track 进入 Player/Dexie；不安装插件、不引入插件运行时、不接酷狗。
4. **安全底线**：临时扫码凭据只在主进程内存；renderer、localStorage、fixture、日志和报告不得出现 cookie/token/qrsig/ptqrtoken/换票 URL。不得绕过 CAPTCHA、滑块或风控；持续限流、未知签名/换票失败必须停止并回报。
5. **双环境报告**：Node 16.20.2 + Yarn 1.22.22 的 lint/build/启动结果，与 Node 20.19.0（QA Node 22.23.4）的脚本结果分行记录版本、命令、退出码，不合并成“全环境通过”。
6. **完成不等于上线**：mock、fixture、契约测试、health、lint/build 通过只证明内部实现；没有真实账号门禁证据时，只能交“内部完成，QQ 外部能力待真机验证”，不得发布为 QQ 可用。

**匿名 spike 已证实（仅这些）**：`GET https://ssl.ptlogin2.qq.com/ptqrshow` 返回 HTTP 200、443 字节 PNG、无 Content-Type，Set-Cookie 仅 qrsig；内存以 hash33 初值 0 计算 ptqrtoken 后，`GET https://ssl.ptlogin2.qq.com/ptqrlogin` 返回 HTTP 200、六参数 ptuiCB，未扫码状态为 66；该算法已由腾讯 `c_login_2.js` 与实测印证。本次未遇验证码、403、429 或重定向。
**仍未实测**：65/67/0、check_sig→OAuth→musicu 换票、长期 cookie 及有效期、profile/list/detail/search、g_tk/sign、上游 logout、扫码设备数。任何实现不得把候选值写成已验证事实。

### 9.2 批次总览

| 批次 | 单元 | 可否并行 | 前置与门禁 |
|---|---|---|---|
| **P1-A 公共契约与安全基座** | A1 类型/存储/HTTP；A2 registry/IPC；A3 renderer remote/capabilities | A1 与 A3 可先并行；A2 在 A1 后；文件互不重叠 | 全部 P1 业务卡必须等 A1~A3 合并 |
| **P1-B QQ adapter** | B1 匿名扫码、会话与只读内容 adapter | 单负责人；内部先匿名 create/poll，再真实账号闭环 | A；真实闭环是 **G-QQ-REAL 第一道外部门禁** |
| **P1-C 扫码页** | C1 loginProvider | A 后可与 B/D/E 用 mock 并行；联调等 B | A3；路由挂载由 D3 负责 |
| **P1-D 切换/账号态/壳** | D1 switch+Player；D2 两处切换器；D3 迁移/启动/路由 | A 后三卡并行，联调按 D1↔D2↔D3 契约 | A2/A3；不得提前改 active 做预检 |
| **P1-E 只读内容 UI** | E1 两个展示组件；E2 search；E3 library；E4 playlist | A 后 E1 与页面可按 fixture 并行；真实内容联调等 B | A3；页面使用 E1；真实数据依赖 G-QQ-REAL |
| **P1-F 验证与集成** | F1 契约/脱敏脚本；F2 全量集成与回归 | F1 在 A 后先行；F2 最后 | F2 等 B~E、F1 与 G-QQ-REAL；无账号则明确未完 |
| **P1-X 条件式备选** | X1 插件机制调研决策卡，**默认不可开工** | 不与内置实现并行 | 仅 `02` §G.10.1 全部触发条件成立且主理人确认后 |

### 9.3 依赖关系图

```text
A1 ─→ A2 ─┐
A1 ───────┼─→ A 基座完成 ─→ B1 匿名实现/fixture ─→ 真实账号 G-QQ-REAL
A3 ───────┘        ├─→ C1（mock）──────────────┐
                   ├─→ D1 / D2 / D3 ──────────┼─→ B/C/D/E 联调 ─→ F2
                   ├─→ E1 → E2/E3/E4（fixture）┘         ↑
                   └─→ F1 契约/脱敏（可先行）────────────┘

G-QQ-REAL = create→scan→success→profile→list/detail/search→restart→logout
            + 临时秘密零泄漏。未通过：mock 再绿也不能上线。

X1 默认断开；只有至少两条实质不同、合规的真实内置路径均有记录地失败，
   且主理人复核确认后，才停止内置扩张并进入“调研/重新评审”，不是直接实施插件。
```

### 9.4 自包含任务卡

#### 【P1-A1】公共类型、会话安全存储与 HTTP 客户端

- **目标/批次/负责人**：Batch A；`fullstack-dev-A`；让 QQ 三态、原子落盘、临时会话隔离和脱敏先于所有业务代码落地。
- **依赖**：无 P1 前置；不得改 P0 已冻结的 10 个错误码。
- **输入**：`02` §G.1 主进程边界、§G.3 错误/参数约束、§G.4 三态、§G.6 存储与 redact。**输出**：可供 A2/B1 使用的同步类型常量、`sessionStore`、`createHttpClient` 及公共单测。
- **接口/文档引用**：`ProviderStatus`/`ProviderSession` 按 `02` §G.4；`auth.session.status` 本地语义按 §G.5.3；HTTP 信封错误按 §G.3，不在本卡新造 action。
- **允许修改文件（独占）**：`src/electron/providers/types.js`、`sessionStore.js`、`httpClient.js`；新增 `tests/provider-session-p1.test.mjs`、`tests/provider-redaction-p1.test.mjs`。
- **实现要点**：加入 QQ action 白名单与参数规则声明、同步 status typedef、QQ 三态；目录 0700、文件 0600（旧文件也 chmod）、临时文件+rename 原子替换、损坏/无文件按 logged_out、clear 对 ENOENT 幂等；扫码 client 必须支持 `autoPersist:false` 和独立内存 cookiejar，业务 client 才持久化长期 cookie。redact 覆盖对象键、JSON 字符串和 `key=value` 文本中的 `qrsig|ptqrtoken|p_skey|skey|p_uin|uin|qqmusic_key|qm_keyst|g_tk|sign|authorization|cookie|set-cookie|token`。
- **禁止事项**：不建第二套存储，不宣称加密/safeStorage，不实现 QQ endpoint，不把 httpClient 变为 renderer 任意 URL 代理，不加载顶层 electron/axios，不改 package。
- **验收标准**：`02` §G.11 静态项 2 的存储/redact 全部有断言；rename 失败不能表现为成功；pre-success Set-Cookie 在 `autoPersist:false` 下不落盘；netease `{known:false}` 类型不被改成三态。
- **自测方法**：Node 20.19.0 分别运行两个测试文件，覆盖 0700/0600、旧文件 chmod、重复 clear、损坏文件、原子写失败、临时 cookie 隔离及每个敏感键的三种文本形态；Node 16.20.2 跑 `yarn lint`；`git diff --stat` 只能出现本卡 5 个文件。
- **真机/账号边界**：本卡全部可离线完成；权限测试不等于真实 QQ 会话可用，不记录任何真实凭据作测试样本。

#### 【P1-A2】registry 参数门禁与生命周期 IPC

- **目标/批次/负责人**：Batch A；`fullstack-dev-B`；提供唯一 provider 调用入口、主进程 enabledSources 门禁和 active 提交边界。
- **依赖**：P1-A1；B1 只需按本卡 registry 接口接入，不得反向修改 registry。
- **输入**：A1 类型/状态、`02` §G.2~§G.5。**输出**：同步 health/status、统一 invoke、`provider:active`、`provider:activate`、session-changed 辅助能力及契约测试。
- **接口/文档引用**：两个生命周期通道及成功 data 严格引用 `02` §G.3；action 参数按 §G.3/G.5/G.7；不得为 active 改 `provider:health` 的数组形状。
- **允许修改文件（独占）**：`src/electron/providers/registry.js`、`src/electron/providers/ipc.js`；新增 `tests/provider-registry-p1.test.mjs`。
- **实现要点**：静态 lazy require QQ 且单平台失败隔离；invoke/activate 均检查白名单和 enabledSources；activate 校验 available 后才写 active，失败不写；health/status 不触网、不接受 Promise。adapter 前校验整数、范围、trim 长度、ids 数组、额外字段和禁用网络参数；成功 invoke 清该 source 已恢复诊断。IPC 注册保持幂等，所有调用永不 reject。
- **禁止事项**：不把 activate 当只读预检；disabled/load_failed 不自动改 active；不新增 HTTP 端口；不让 renderer 传 url/headers/cookie/referer；不读取 renderer 网易云 cookie/localStorage。
- **验收标准**：§G.3 每类非法值（负数、NaN、Infinity、小数、空 keywords、额外字段、非法 ids/attemptId）均返回 UNSUPPORTED；disabled 返回 PROVIDER_UNAVAILABLE；activate 失败前后 active 不变；netease health 仍 `session:{known:false}`。
- **自测方法**：Node 20.19.0 跑 registry 测试，mock QQ available/load_failed/disabled、active 写失败、重复 IPC 注册、成功清诊断；Node 16 `yarn lint`；diff 只含本卡 3 文件。
- **真机/账号边界**：本卡只用 mock adapter；available=true 不代表 QQ 上游可用，真实能力由 B1 门禁判定。

#### 【P1-A3】renderer remote、能力声明与公开账号合并

- **目标/批次/负责人**：Batch A；`fullstack-dev-C`；让 C/D/E 只经统一门面访问 provider，不各自拼 IPC 或猜账号态。
- **依赖**：契约上依赖 `02` §G；可与 A1/A2 并行开发，合并验收需 A2。
- **输入**：统一 IPC 信封、QQ 三态、公开 User。**输出**：remote invoke/active/activate 封装、capabilities、health+renderer 状态合并、web 安全降级及 mock 测试。
- **接口/文档引用**：`provider:invoke/health/active/activate/session-changed` 引用 `02` §G.3/G.4；User 引用 §G.7；页面合并规则引用 `03` §10.1~10.2。
- **允许修改文件（独占）**：`src/services/music/remote.js`、`src/services/music/capabilities.js`、`src/services/music/index.js`；新增 `tests/music-remote-p1.test.mjs`。
- **实现要点**：只列 netease/qq；remote 永不 reject，web/无 IPC 返回 PROVIDER_UNAVAILABLE；提供统一 invoke、status、active、activate 入口；netease 继续只读既有 `isAccountLoggedIn` 合并，QQ 只读主进程三态；公开资料只读/写 `data.providerUsers.qq`，不得覆盖 `data.user`；`track.playUrl` 能力恒不支持。
- **禁止事项**：不在这里实现 switchProvider（D1）、页面请求或 QQ 网络；不改 `utils/auth.js`、`src/api/**`；不把 session 文件内容传 renderer；不增加额外 provider 抽象层。
- **验收标准**：QQ logged_out/logged_in/expired 不互相混淆；网易云 known:false 时不伪造主进程登录态；web 模式调用安全返回；QQ disabled 仍保留手选 netease 的能力信息。
- **自测方法**：Node 20 测试 mock IPC 的成功/失败/无 IPC/迟到状态与三态合并；Node 16 `yarn lint`、web 启动无新增异常；diff 仅本卡 4 文件。
- **真机/账号边界**：状态 mock 通过不证明真实会话；profile 公开资料真实性由 B1/F2 验证。

#### 【P1-B1】QQ 内置 adapter：匿名扫码、真实会话门禁与只读映射

- **目标/批次/负责人**：Batch B；`fullstack-dev-A`（唯一 QQ adapter 负责人）；先交付匿名 create/waiting poll 与脱敏 fixture，再以真实账号完成 P1 最小闭环。
- **依赖**：P1-A1~A3 合并；匿名阶段不依赖 C/D/E，真实 UI 联调需后续卡片。
- **输入**：§9.1 已证实/未证实边界、A1 存储/HTTP、A2 action 门禁。**输出**：`status()` 同步本地三态；§G 冻结 QQ actions；合成脱敏 fixtures；真实账号门禁记录。`track.playUrl` 永远 UNSUPPORTED。
- **接口/文档引用**：create/poll/单 pendingAttempt/终态幂等引用 `02` §G.5.1~G.5.2；status/logout/profile 引用 §G.5.3；临时凭据/落盘引用 §G.6；User/Track/Playlist 与各只读返回引用 §G.7；外部停止条件引用 §G.10。
- **允许修改文件（独占）**：新增 `src/electron/providers/qq/index.js`、`auth.js`、`endpoints.js`、`api.js`；`tests/qq-adapter-p1.test.mjs`；`tests/fixtures/qq/**`（仅合成/脱敏数据，真实二维码与秘密禁止入库）；新增 `deliverables/p1-qq-real-account-gate.md`（只写脱敏证据与结论）。
- **实现要点**：
  1. endpoints 集中固定 HTTPS 白名单与证据注释，TLS 校验保持开启；匿名实现仅把已实测 66 映射 waiting_scan，未知 ptuiCB/结构返回 PARSE_ERROR/UPSTREAM_ERROR，不猜 65/67/0/cancelled。
  2. create 生成不含秘密的随机 attemptId；qrContent/qrImage 二选一，上游图片仅受限 PNG/JPEG data URI；单 pendingAttempt，新 create 使旧 attempt expired；poll 串行由 C1 控制，主进程保存 terminalResult，success 同 attempt 幂等。
  3. 扫码 client `autoPersist:false`，qrsig/ptqrtoken/临时 cookie 不落盘；只有实测确认的换票与长期凭据才可进入提交流程，原子落盘失败绝不返回 success；成功后重建业务 client，失败重登不提前清旧长期会话。
  4. profile/list/detail/search/track.detail 只按真实响应实现映射；songmid 保持字符串，uid 加 `qq:`，dt 毫秒，playable=false，未知 total/trackCount=null；登出清 pending/client/qq.json 且重复成功，不承诺上游全端登出。
  5. 遇到 CAPTCHA_REQUIRED 停止自动流程；RATE_LIMITED 最多 2 次指数退避后手动刷新；持续限流、未知签名/g_tk/sign、check_sig/OAuth/musicu 换票失败均停止扩张并回报，不能硬编码绕过。
- **禁止事项**：不实现播放/音质，不用密码、新设备 OAuth 或验证码绕过凑路线，不记录上游响应体/Set-Cookie/完整 query/qrContent/换票 URL，不把真实 fixture 当账号证据，不向未验证重定向域带 cookie。
- **验收标准**：匿名 fixture 覆盖 200 PNG/无 Content-Type/qrsig/hash33/66；三态与 attempt 生命周期、成功前零落盘、success 落盘顺序、只读 shape、敏感日志扫描全绿。**G-QQ-REAL** 必须按顺序真实完成 `create→scan→success→profile→list/detail/search→restart→logout`，并核验 renderer/localStorage/日志/qq.json 无临时秘密；任何一步未做即标未验。
- **自测方法**：Node 20 跑 adapter 测试与 A1/A2 测试；Node 16 `yarn lint`；用本地合成响应测旧 attempt、重复 success、磁盘失败、401/业务未授权（仅按实测映射）、网络失败不等于 expired、无 playUrl。真实账号步骤逐条在 gate 报告记录日期、代码版本、Node 版本、脱敏结果；mock 通过栏与真实账号栏分开。
- **真机/账号边界**：本卡是**第一道外部门禁负责人**。匿名 200/66 不是登录成功；profile/list/detail/search、长期 cookie、65/67/0、g_tk/sign 在实测前一律【待真实账号】。设备管理若可观察需前后对照，新增设备条目按 C-2 停止上线。

#### 【P1-C1】QQ 通用扫码页 loginProvider

- **目标/批次/负责人**：Batch C；`fullstack-dev-C`；实现单状态位、单串行轮询、可恢复且不会串台的 `/login/:source` 页面本体。
- **依赖**：P1-A3；用 mock remote 与 B1 并行，路由由 D3 挂载，真实联调依赖 B1。
- **输入**：source=qq、create/poll/profile 信封与公开 User。**输出**：`03` §10.4 全部页面状态；success 后 best-effort profile、写 providerUsers.qq、进入 `/library`；其它 source 显示未接入，netease 由 D3 重定向。
- **接口/文档引用**：renderer 行为引用 `02` §G.5.2/G.8.3，文案与 UI-P1-06/07 引用 `03` §10.4~10.5；不复制网易云登录实现。
- **允许修改文件（独占）**：新增 `src/views/loginProvider.vue`、`tests/login-provider-p1.test.mjs`。
- **实现要点**：固定二维码容器；create 不重复并发；每页仅一个 `setTimeout` 链，等上次 poll 返回再排下一次；beforeDestroy 清 timer，create/refresh/离页递增 generation 忽略迟到响应；expired/rate limited/未知错误停止密集轮询并给安全文案；success 停轮询，profile 失败不回滚、不回二维码；不写 `data.user`。
- **禁止事项**：不用 setInterval，不显示密码/验证码输入、原始响应/堆栈/秘密，不自行实现 cancelled，不做滑块，不修改 router/Navbar/loginAccount，不把 mock 成功写成真实成功。
- **验收标准**：waiting/scanned/confirmed/expired/success 与 NETWORK_ERROR/RATE_LIMITED/CAPTCHA_REQUIRED/PARSE_ERROR 文案逐项符合 §10.4；刷新/连点/离页/迟到响应最多一条轮询且不串台；成功前页面本身不落任何长期会话。
- **自测方法**：Node 20 测试以 mock remote 驱动全状态、乱序 promise、refresh generation、profile 失败；静态断言无 setInterval/敏感日志；Node 16 lint，D3/B1 联调后手测 UI-P1-06/07 并记录真实/ mock 分栏。
- **真机/账号边界**：扫码、过期、断网、限流、CAPTCHA、成功换票均需真实账号/平台上标【待真机】；mock 只能验页面状态机。

#### 【P1-D1】唯一 switchProvider 与 Player reset/epoch

- **目标/批次/负责人**：Batch D；`fullstack-dev-B`；一次提交完成切换清队列与旧异步防复活，供 Navbar/settings 共同调用。
- **依赖**：P1-A2/A3；D2 可按本卡公共入口并行接入，联调需本卡合并。
- **输入**：目标 source、health/status、确认结果、activate 返回。**输出**：唯一 `switchProvider` 流程、同步不可抛 `player.resetForSourceSwitch()`、playback epoch 防旧 Promise 恢复、如实错误文案。
- **接口/文档引用**：六步顺序、队列字段、存储失败语义严格引用 `02` §G.8.1；反馈引用 `03` §10.3。
- **允许修改文件（独占）**：新增 `src/services/music/switch.js`；修改 `src/utils/Player.js`；新增 `tests/provider-switch-p1.test.mjs`。
- **实现要点**：同 source no-op、busy 防连点；先只读预检，不可用/取消不清队列；确认后立即 stop/unload、清所有列表/FM/进度/媒体元数据并 disable；reset 增 epoch，既有 getTrackDetail/getAudioSource/FM 等异步恢复点比对 epoch；reset 后才 activate 和写 activeSource，按 QQ 三态路由；activate 失败留原平台且 toast「切换失败，播放队列已清空」。
- **禁止事项**：不提前 activate 预检，不自动回退 netease，不登出原平台，不改网易云取音源/收藏/歌词，不用 fade pause 代替立即 stop/unload。
- **验收标准**：§G.11 静态项 3 全覆盖；同 source/取消/不可用队列逐字段不变；正常切换立即空队列/FM；慢 Promise 不重建 Howl/不起播；存储失败文案承认队列已清。
- **自测方法**：Node 20 用 mock player/IPC 跑上述分支及乱序 Promise；Node 16 lint；F2 真机播放中切换并观察 2s 内出现目标页/错误态（不要求慢内容加载完）。
- **真机/账号边界**：队列与 epoch 可 mock；双平台真实登录态下的切换、声音/封面不复活须 F2 真机复验。

#### 【P1-D2】双入口 ProviderSwitcher、账号展示与 QQ 退出

- **目标/批次/负责人**：Batch D；`fullstack-dev-C`；Navbar 与 settings 共用同一状态和处理函数，QQ/网易云账号信息彻底隔离。
- **依赖**：P1-A3；开发可与 D1/D3 并行，联调使用 D1 switchProvider 和 D3 providerUsers 迁移。
- **输入**：sources/active/busy、data.user、data.providerUsers.qq、select/logout 事件。**输出**：Navbar 用户菜单顶部与 settings 用户信息下方两处切换器；QQ 当前/非当前退出；expired/disabled 展示。
- **接口/文档引用**：组件行为与账号展示引用 `03` §10.2；退出顺序引用 `02` §G.8.2；公共切换引用 §G.8.1。
- **允许修改文件（独占）**：`src/components/Navbar.vue`、`src/components/ProviderSwitcher.vue`、`src/views/settings.vue`；新增 `tests/provider-switcher-p1.test.mjs`。
- **实现要点**：仅 netease/qq；两处共用 sources/active/busy 与 D1 select/logout；当前项「使用中」、QQ expired「登录已过期」、disabled/load_failed 原因且不可选，但能手选其它可用平台；QQ active 时头像昵称仅 providerUsers.qq；退出当前 QQ 先 reset 再 auth.logout 并留 `/login/qq`，非当前 QQ 不动播放器。
- **禁止事项**：QQ 退出不得调用 `doLogout()`；Navbar 原登录/退出仍只服务 netease；不得覆盖 data.user/liked/网易云歌单；不显示酷狗、VIP/签名等无关资料。
- **验收标准**：UI-P1-01/02/08 对应展示通过；当前/非当前 QQ 退出均只清 QQ，网易云状态与公开资料不变；退出当前 QQ 停播清队列并留 QQ 登录页。
- **自测方法**：Node 20 mock 两入口事件、expired/disabled、当前/非当前 logout 调用顺序；grep 本卡 diff 确认无 `doLogout` 新增调用；Node 16 lint；真实双账号回归由 F2 执行。
- **真机/账号边界**：本地清理可 mock，但“只退出 QQ、不影响网易云”和公开资料正确显示必须真实双平台登录后验收。

#### 【P1-D3】配置加法迁移、启动校正、Router/App 分支

- **目标/批次/负责人**：Batch D；`fullstack-dev-D`；保证首屏和路由按 activeSource/QQ 三态分流，QQ 页面绝不触发 NCM 启动请求。
- **依赖**：P1-A2/A3；可与 C1/D1/D2 并行，最终联调需 C1 页面和 B1 三态。
- **输入**：旧/新 localStorage、provider:active、health/status、当前路由。**输出**：一次性 providerListVersion=2 迁移、providerUsers 公开资料字段、启动 active 校正、登录/内容 guard 与未接入页。
- **接口/文档引用**：迁移引用 `02` §G.2；启动/路由引用 §G.8.2~G.8.3；首屏与不可用表现引用 `03` §10.1。
- **允许修改文件（独占）**：`src/store/initLocalStorage.js`、`src/App.vue`、`src/main.js`、`src/router/index.js`；新增 `tests/provider-startup-p1.test.mjs`。
- **实现要点**：新装默认 enabledSources=['netease','qq']、activeSource='netease'；老配置仅在 version!=2 时合并合法已有项与 netease/qq，用户后续移除 QQ 不得被每次启动加回；挂载/首屏 fetch 前先取主进程 active，web/IPC 不可用才用本地 mirror；`/login/:source` 放在 account/username 后，netease 重定向；网易云 guard/fetchLiked* 仅 netease 执行；QQ logged_in→library、logged_out/expired→/login/qq、disabled→QQ 不可用页；loginProvider 隐藏播放器。
- **禁止事项**：正常 QQ 失败不得自动回退 netease；非当前 source 直达 URL 不发另一平台请求/不偷切 active；不改 loginAccount；不写 QQ Dexie 迁移；只有未知损坏 source 才可恢复默认 netease并提示。
- **验收标准**：UI-P1-01/02/04；P0 老配置迁移仅一次且其它设置保留；QQ active 且网易云未登录可进 QQ library，NCM fetch=0；未接入页显示「该页面暂仅支持网易云音乐」。
- **自测方法**：Node 20 测新装、P0 旧配置、用户移除 QQ 后重启、损坏 source、三态冷启动、非当前路由；Node 16 lint 与 web 启动降级；F2 用 Network/路由记录核对 NCM=0。
- **真机/账号边界**：迁移与路由可离线/mock；真实 QQ 冷启动资料与歌单仍依赖 B1，不得用空 fixture 冒充 logged_in 真实验活。

#### 【P1-E1】ReadOnlyTrackList / ReadOnlyPlaylistGrid 纯展示组件

- **目标/批次/负责人**：Batch E；`fullstack-dev-D`；提供 QQ 唯一内容展示出口，从组件层杜绝播放/编辑动作。
- **依赖**：P1-A3 的模型能力；E2~E4 可按冻结 Track/Playlist fixture 并行开发，联调用本卡。
- **输入**：§G.7 Track[]/Playlist[]、加载/空态、允许的歌单详情导航。**输出**：两个无业务副作用的展示组件。
- **接口/文档引用**：模型/uid 引用 `02` §G.7；展示限制与 AppImage 参数引用 §G.9；UI-P1-05 引用 `03` §10.5。
- **允许修改文件（独占）**：新增 `src/components/ReadOnlyTrackList.vue`、`src/components/ReadOnlyPlaylistGrid.vue`、`tests/readonly-components-p1.test.mjs`。
- **实现要点**：列表 key 用 uid；只渲染 AppImage、文本、允许的歌单详情导航；歌手/专辑名自 2026-12-29 起跳转 QQ 专属详情页（`/qq/artist/:id`、`/qq/album/:id`，只走 QQ provider 的 `artist.detail`/`album.detail`）；自 2026-12-30 起右键菜单增加「从歌单中删除」（本人自建歌单，经 `playlist.removeTrack`）与「从队列中删除」（队列页，经 `Player.removeQQTrackFromQueue`）；QQ AppImage 显式 `source='qq'`、`size=0`；total/trackCount=null 隐藏计数。
- **禁止事项**：不复用 TrackList/Cover 作为 QQ 内容容器，不加播放全部/hover/双击/加队列/复制网易云链接，不给图片拼 NCM param，不写 Dexie/Player。
- **验收标准**：鼠标、键盘、右键均无播放或编辑入口；字符串 songmid 不丢精度/不变 Number；空字段安全；只读组件无 NCM 请求。
- **自测方法**：Node 20 对 fixture 做静态/渲染契约断言，grep 禁止事件与 Player/Dexie/import TrackList；Node 16 lint；E2~E4 联调逐页核对 UI-P1-05。
- **真机/账号边界**：组件可用合成 fixture 完成；封面 URL 与字段完整性必须待 B1 真实内容复验。

#### 【P1-E2】QQ 搜索只读分支

- **目标/批次/负责人**：Batch E；`fullstack-dev-E`；QQ active 时只搜索 tracks，快速改词/切平台不串结果。
- **依赖**：P1-A3、E1 组件契约；fixture 开发可与 B1 并行，真实内容依赖 G-QQ-REAL。
- **输入**：keywords/limit/offset、activeSource、search.tracks 返回。**输出**：加载/空/错误/失效/只读 tracks 与 total（未知隐藏）；netease 原分支不变。
- **接口/文档引用**：action/参数引用 `02` §G.3/G.7；页面异步边界引用 §G.9；文案/验收引用 `03` §10.1/§10.5。
- **允许修改文件（独占）**：`src/views/search.vue`、`tests/search-qq-p1.test.mjs`。
- **实现要点**：QQ 仅调 `search.tracks`；关键词、activeSource 变化增 generation，忽略旧响应；trim 与分页参数交给 A2 校验，页面不另造规则；使用 ReadOnlyTrackList；QQ 未接入的其它搜索类型不触发 NCM。
- **禁止事项**：QQ 不调 NCM 多类型搜索/getTrackDetail，不自动回退 netease，不展示播放/收藏，不把已加载条数当 total。
- **验收标准**：UI-P1-05/09；QQ 搜索 NCM 请求=0；快速改词/切平台旧结果被丢弃；空/错误/SESSION_EXPIRED 不白屏、不静默回空。
- **自测方法**：Node 20 用乱序 fixture promise 测 generation、空/错/失效、total=null；Node 16 lint；B1 后用真实关键词抽样，Network 分别记录 QQ/NCM 请求。
- **真机/账号边界**：真实搜索字段、分页、g_tk/sign 与结果可用性均待真实账号；fixture 全绿不能标搜索上线。

#### 【P1-E3】QQ library 公开资料与歌单列表

- **目标/批次/负责人**：Batch E；`fullstack-dev-E`；QQ active 时只展示 providerUsers.qq 与 QQ 歌单，不触碰网易云资料/喜欢列表。
- **依赖**：P1-A3、D3 路由分支、E1；真实 profile/list 依赖 B1。
- **输入**：QQ 三态、User、playlist.list limit=50 默认及分页参数。**输出**：公开头像/昵称、ReadOnlyPlaylistGrid、加载/空/错误/失效状态与详情导航。
- **接口/文档引用**：QQ library 请求边界引用 `02` §G.8.3/G.9；User/Playlist 引用 §G.7；首屏/资料失败引用 `03` §10.1~10.2。
- **允许修改文件（独占）**：`src/views/library.vue`、`tests/library-qq-p1.test.mjs`。
- **实现要点**：QQ 只调 user.profile/playlist.list；资料失败保留 logged_in、使用本地头像/占位昵称并允许重试；activeSource/route generation 防旧响应；歌单 uid 导航详情；netease 分支原样保留。
- **禁止事项**：不执行 fetchLikedSongs/fetchLikedPlaylist/fetchCloudDisk 等 NCM dispatch，不写 data.user/liked，不把 SESSION_EXPIRED 伪装空歌单，不提供收藏/编辑。
- **验收标准**：UI-P1-04/07/09；QQ 已登录但网易云未登录不跳 login/account；QQ library NCM=0；profile 失败不回滚扫码成功。
- **自测方法**：Node 20 测 profile 失败重试、list 失败/空、失效、乱序响应、netease 分支未改；Node 16 lint；真实账号核验公开资料和歌单后分别记录。
- **真机/账号边界**：profile/list 字段、头像、歌单总数与登录重启后的展示均待 B1/F2；空 fixture 不能证明真实空账号。

#### 【P1-E4】QQ 歌单详情与 track.detail 只读分支

- **目标/批次/负责人**：Batch E；`fullstack-dev-D`；按路由 id 展示歌单与 tracks，id/generation 变化不串内容。
- **依赖**：P1-A3、E1；真实 detail/track.detail 依赖 B1，联调依赖 D3 路由。
- **输入**：playlist id、playlist.detail、必要时分批 track.detail（ids 1..100）。**输出**：Playlist 头信息、ReadOnlyTrackList、加载/空/错误/失效与来源不匹配提示。
- **接口/文档引用**：参数与返回引用 `02` §G.3/G.7；请求/generation 引用 §G.9；只读验收引用 `03` §10.5。
- **允许修改文件（独占）**：`src/views/playlist.vue`、`tests/playlist-qq-p1.test.mjs`。
- **实现要点**：QQ 只调 playlist.detail/track.detail；id/activeSource 变化增 generation；字符串 id 不转数字；trackCount=null 隐藏；分批 ids 不超过 100；非当前 source 直达只提示，不发另一平台请求。
- **禁止事项**：不发 NCM playlist/track 请求，不写 Dexie/Player，不出现播放全部/双击/右键/收藏/编辑/删除，不伪造缺失歌曲可播。
- **验收标准**：UI-P1-05/09；快速切换歌单 id 无旧封面/曲目串台；QQ 详情 NCM=0；所有 Track `playable=false` 且无播放入口。
- **自测方法**：Node 20 测 >100 ids 分批、乱序响应、未知 trackCount、失效与来源不匹配；Node 16 lint；真实歌单抽样核对 songmid、歌手/专辑文本、封面与曲目数。
- **真机/账号边界**：真实 detail 字段、分页、封面与长歌单必须待账号验证；不将 fixture 的完整字段当作上游保证。

#### 【P1-F1】P1 契约、health 与脱敏可执行验证

- **目标/批次/负责人**：Batch F 先行；`fullstack-dev-B`；把 A/B/D 的冻结约束变成可重复脚本，尽早发现“mock 看似可用但契约越界”。
- **依赖**：A1~A3 后可先写公共契约；QQ/切换用例随 B1/D1 合并补齐，不阻塞 C/E fixture 开发。
- **输入**：各卡测试与合成 fixture、运行中的本地 health（仅集成时）。**输出**：契约测试、provider 冒烟、静态+样例脱敏检查；所有结果带 Node 版本。
- **接口/文档引用**：`02` §G.11 静态验收 1~4；§G.3/G.6/G.7；不自行发明期望字段。
- **允许修改文件（独占）**：新增 `tests/provider-p1-contract.test.mjs`；修改 `scripts/provider-smoke.mjs`、`scripts/check-redaction.mjs`。
- **实现要点**：断言 action 白名单无 playUrl、netease known:false、QQ 三态、active IPC、非法参数、原子存储/权限/clear/redact、切换不清/清队列分支、epoch、迁移一次、只读组件禁动作；health 允许 netease+qq 但形状必须合法且不触网；脱敏同时使用源码扫描和 §G.6 真实样例单测。
- **禁止事项**：不触网冒充真实账号，不打印秘密/上游响应体，不修改 A/B/D 源码让测试变绿，不把 Node 20/22 脚本结果写成 Node 16 build。
- **验收标准**：三个命令退出码真实记录；故意非法参数/敏感样例能失败；health 不返回 session 文件；scripts 不含硬编码“始终通过”。
- **自测方法**：Node 20.19.0 全跑并保存版本/退出码，QA 可用 Node 22.23.4 独立复跑另列；Node 16 lint；diff 只含 3 文件。
- **真机/账号边界**：本卡全部是内部验收，明确标注“不替代 G-QQ-REAL、双平台真机与网易云回归”。

#### 【P1-F2】全量集成、真实验收、网易云回归与发布结论

- **目标/批次/负责人**：Batch F 收口；`qa-verifier` 主验、`release-integrator` 汇总；缺陷退回原卡唯一负责人，不在本卡跨文件修码。
- **依赖**：B1~E4、F1 全部合并；QQ 上线结论必须先过 G-QQ-REAL。缺真实账号时只能完成内部部分并列阻塞。
- **输入**：应用构建、契约脚本、真实测试账号、P0 历史未验项。**输出**：唯一 P1 验证报告，分“内部静态/真实 QQ/双平台/网易云回归/P0 遗留”五栏，给出可上线或停止的明确结论。
- **接口/文档引用**：`02` §G.10~G.11、`03` §10.5 UI-P1-01~10；Node 环境按 §0。
- **允许修改文件（独占）**：新增 `deliverables/p1-qq-validation.md` 与其引用的脱敏文本证据 `deliverables/p1-evidence/**`；不得在本卡修改 02/03/05/06 或应用源码。
- **实现要点**：Node 16.20.2+Yarn1.22.22 记录 `yarn lint`、`yarn electron:build-mac`、Electron 启动、health、web 无 IPC 降级；Node 20/22 脚本另列；执行 UI-P1-01~10、脱敏/权限、双平台切换/退出、NCM=0、网易云登录/搜索/播放/歌词/设置回归；P0 未验真机项单列，不反写历史。
- **禁止事项**：不用 mock 替代真实 QQ，不宣称固定成功率/不占设备数/VIP/版权，不泄露账号秘密，不把 build/health 当发布门禁全过，不为赶验收绕过 CAPTCHA/限流/签名失败。
- **验收标准**：真实 QQ 全链、UI-P1-01~10、Node16 lint/build、health、脱敏、双平台与网易云回归均有证据；未跑项写“未验+原因+阻塞”。若 CAPTCHA、持续限流、未知签名或换票失败，结论必须为停止 QQ 上线并回报，而非灰度成功。
- **自测方法**：由非实现者按报告逐项复现，抽查命令版本/退出码、Network 请求、文件权限与脱敏样本；检查 `git diff --stat` 无越界源码改动；release-integrator 对照每张卡文件归属签字。
- **真机/账号边界**：这是最终真机门禁。没有真实账号或核心链未闭环，P1 状态只能是“内部完成/外部未验/不可宣称 QQ 上线”。

#### 【P1-X1】条件式插件机制调研与重新架构评审（默认冻结，不是实施卡）

- **目标/批次/负责人**：条件批次；`solution-architect` 牵头、team-lead 复核；只有多种真实内置路径有记录地失败后，停止内置扩张并调研触发当时原项目最新版插件式多平台支持。
- **依赖/触发**：必须同时满足 `02` §G.10.1：至少两条有实质差异且符合 C-1/C-2 的真实账号内置路径在关键门禁失败；每条有日期、代码/配置版本、环境、路径、失败阶段、脱敏证据、排除网络/账号因素及重试记录；主理人明确确认“多种路径失败”。单次匿名失败、无账号、未排除网络问题、一次 401/403/限流、fixture 失败、实现不符契约或成本偏高均不触发。
- **输入**：B1/F2 的脱敏失败证据与主理人确认。**输出**：停止内置扩张通知、当时最新版 YesPlayMusic 插件机制调研、全新的 ADR/架构评审议题与用户决策材料；**不是插件代码或安装交付**。
- **接口/文档引用**：只引用 `02` §G.0 第5条与 §G.10.1；新架构未冻结前，现有 §G.1~§G.11 继续有效。
- **允许修改文件（独占，且仅触发后）**：新增 `deliverables/p1-plugin-route-review.md`。任何 01/02/03/04 后续修订、源码或 package 改动必须等新架构评审与用户确认后另拆卡，本卡不授权。
- **实现要点**：立即停止新增 endpoint/签名/依赖/补丁，保留证据和网易云链路；调研插件发现/加载、来源与更新信任、权限/进程隔离、凭据归属、IPC/统一模型、登录三态、activeSource/停播清队列、错误、安全、发布与回滚；告知用户并重新确认。
- **禁止事项**：当前不得安装插件、引入运行时、修改 package 或暴露 UI；不得因一次失败自动切换路线；不得预设插件 API/登录方式/安全性或直接照搬历史社区实现；调研不等于批准实施。
- **验收标准**：未触发时本卡状态恒为“冻结”且仓库零插件改动；触发时证据满足全部条件、内置扩张已停、用户已被告知；任何后续实施都有独立冻结架构与新任务卡。
- **自测方法**：检查触发清单逐项有证据和 team-lead 确认；检查调研基于触发当时最新版代码/文档并附来源；检查本卡 diff 仅报告，无 package/plugin 源码变更。
- **真机/账号边界**：触发证据必须来自真实账号/真实平台响应；网络环境未排除或仅匿名 spike 失败不能触发。

### 9.5 文件归属与并行排期

| 开发/角色 | 顺序认领 | 并行说明 |
|---|---|---|
| `fullstack-dev-A` | A1 → B1 | A1 先解除全项目阻塞；随后独占 QQ adapter 与真实门禁，其它人不得改 `providers/qq/**` |
| `fullstack-dev-B` | A2 → D1 → F1 | A2 等 A1；D1 与 C/D2/D3/E 可并行；F1 契约先行 |
| `fullstack-dev-C` | A3 → C1 → D2 | A3 与 A1 可并行；C1 用 mock，D2 与 D1/D3 联调 |
| `fullstack-dev-D` | D3 → E1 → E4 | A 完成后开工；E1 与 E2/E3 可按 fixture 并行 |
| `fullstack-dev-E` | E2 → E3 | A3 后按 fixture 开工；真实内容只接 B1，不自行补 adapter |
| `qa-verifier` / `release-integrator` | F1 独立复核 → F2 | F2 必须等真实门禁与 B~E 联调；缺陷退回原文件负责人 |
| `solution-architect` / `team-lead` | X1（默认冻结） | 只有 §G.10.1 全条件成立才启动调研，不派插件实现 |

**关键路径**：`A1/A2/A3 → B1 匿名实现 → G-QQ-REAL → B/C/D/E 真实联调 → F2`。C/D/E 的 mock/fixture 开发应并行提前完成，但不能绕过真实门禁提前发布。

### 9.6 评审与停止门禁（所有卡共用）

1. **文件评审**：每卡 `git diff --stat` 只能出现本卡清单；任何跨卡文件、冻结文件、package/yarn.lock 变化直接打回。
2. **契约评审**：action/IPC/三态/NCM-shape/状态文案逐项对照 `02` §G 与 `03` §10；未知外部响应不得通过“新增猜测状态”解决。
3. **安全评审**：成功前临时秘密零落盘；日志、renderer、localStorage、fixture、证据报告全无秘密；0700/0600、原子写、幂等 clear、重定向与 TLS 白名单必须检查。
4. **只读评审**：QQ 全页无播放/右键/收藏/编辑，NCM API 请求为 0，Track 不进 Player/Dexie，`track.playUrl` 只能 UNSUPPORTED。
5. **回归评审**：网易云登录、搜索、播放、歌词、设置单独记录；P0 未验项继续单列，不能借 P1 结果补造历史。
6. **外部停止**：CAPTCHA、持续限流、未知签名/换票失败、真实核心闭环失败均停止 QQ 上线并回报；只有满足 X1 全部条件才进入插件调研，绝不自动改架构。

—— P1 拆卡原则：公共基座先行、文件唯一写者、mock 与真实分轨；开发拿卡可做，QA 拿卡可证伪，未验绝不写成通过。
