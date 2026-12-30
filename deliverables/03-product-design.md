# 产品设计说明 · YepMusicPlayer 多平台增强（登录保持 + 图片修复 + 平台扩展）

> 产品设计师：简宜用｜版本 v1.1（P1 内部 UI 契约冻结）｜基线：YesPlayMusic v0.4.11（Vue2 + Electron 13）
> 依据：`deliverables/01-requirements.md` v1.1（D-1~D-4 已确认）、`deliverables/02-tech-architecture.md` v1.4（§G P1 冻结契约）；技术字段与状态冲突时以 02 §G 为准
> 阅读指引：**P0 历史与已实施规格**＝ §1、§2、§3.1、§3.2、§4.1、§4.3、§4.4、§5.1、§6.1、§7；**P1 实施规格**＝ §3.3、§4.2、§5.2、§6.2、§10。P1 不回写 P0 验收结论，不把预留描述当成已完成 UI。

---

## 1. 设计目标与原则

### 1.1 五条原则
| # | 原则 | 落地判据 |
|---|---|---|
| P-1 | **主视觉零变化** | 不改主题色/字号/圆角/间距/布局栅格，一律用既有 `var(--color-*)` 变量；不新增图片二进制资源 |
| P-2 | **P0 最小侵入** | 只做两件事的界面改动：① 登录页移除密码登录区 ② 图片展示位统一占位兜底；其余页面「看不出改过」 |
| P-3 | **扫码优先、唯一** | 登录页只存在一种交互：二维码 + 一行状态文案（+ 失败时的文字链）；不出现任何输入框、下拉、密码控件、"切换登录方式" |
| P-4 | **失败可见、可恢复** | 任何失败都不是空白/裂图/静默：给一句人话 + 一个重试动作；不弹错误堆栈，不出现浏览器裂图图标 |
| P-5 | **默认不可见新入口** | 平台切换能力（F-003~F-005）P0 只落骨架：`enabledSources` 仅 `netease` 时整块**不渲染**（非置灰、非空框），用户可见行为与 0.4.11 一致 |

### 1.2 视觉基线（不得越界）
- 颜色：仅 `var(--color-primary)` / `var(--color-primary-bg)` / `var(--color-text)` / `var(--color-secondary-bg)` / `var(--color-secondary-bg-for-transparent)`；浅/深色主题自动适配，不写死色值。
- 占位图：灰阶半透明（`rgba(128,128,128,…)`）内联 SVG，浅/深主题都成立，**不用亮色、不写文字**。
- 反馈组件：复用既有 `src/components/Toast.vue` + `showToast` action（`App.vue` 已全局挂载），**不新增 toast/弹窗/骨架屏组件**。
- 确认交互：复用既有原生 `confirm()` 风格（`Navbar.vue:153` 退出登录已用）。

---

## 2. 信息架构与入口清单

### 2.1 页面树（P0 涉及范围加粗）
```
App
├── /                          首页 home           —— 图片展示位（封面）
├── /explore                   发现               —— 图片展示位（封面）
├── /library                   音乐库（需登录）   —— 图片展示位（头像、封面）
├── /album/:id                 专辑详情           —— 图片展示位
├── /artist/:id                歌手详情           —— 图片展示位（头像、MV）
├── /playlist/:id              歌单详情           —— 图片展示位
├── /search/:keywords          搜索               —— 图片展示位
├── /next                      播放队列/下一首     —— 图片展示位
├── /lyrics                    歌词页             —— 图片展示位
├── /settings                  设置页             —— 图片展示位（头像）；P1：平台分组 1 行
├── /login                     登录入口卡（web 模式）  —— 不改
├── /login/username            用户名检索登录（web 模式）—— 不改
├── **/login/account**         登录页（Electron 唯一登录入口）—— **P0 改：仅扫码**
├── [/login/:source]           P1 通用扫码页（`loginProvider`）—— 骨架，P0 不可从 UI 到达
└── 全局壳
    ├── Navbar 用户头像（+ 用户菜单 ContextMenu）—— P0 改：头像走 AppImage、默认头像本地内置
    ├── 底部播放器 Player.vue                     —— P0 改：封面走 AppImage
    └── Toast（全局）                             —— P0 复用，无新增
```

### 2.2 P0 入口/改动点清单（开发按此核对，不得多改）
| 编号 | 页面/区域 | 位置 | P0 动作 | 用户可见变化 |
|---|---|---|---|---|
| E-1 | 登录页 `/login/account` | `views/loginAccount.vue` | 移除密码登录 UI 与入口；扫码区原样保留 | 只剩 logo + 标题 + 二维码 + 状态文案；失败/过期多一条文字链 |
| E-2 | 全局图片位 | `AppImage.vue` + 归一化工具；替换 15 处 `img` | 统一归一化 → 失败重试原图 → 占位 SVG | 正常时与 0.4.11 完全一致；失败时显示占位而非裂图 |
| E-3 | Navbar 头像 | `Navbar.vue` 右上 30px 头像 | 走 `AppImage`；默认头像改本地内置（去掉 `http://s4.music.126.net/...`） | 未登录/无头像时显示内置头像，不发外网请求 |
| E-4 | 用户菜单（ContextMenu） | `Navbar.vue` 头像点击后 | **不改**；P1 才在顶部插入「音乐平台」分组 | 无变化（仍是：设置 / 登录或退出 / GitHub） |
| E-5 | 平台切换器 | `components/ProviderSwitcher.vue` | 骨架落地但 `v-if="enabledSources.length > 1"` → **DOM 中不存在** | 无任何可见元素 |
| E-6 | 设置页 | `views/settings.vue` | 仅头像走 `AppImage`；**不新增任何条目** | 无变化 |

### 2.3 P0 平台切换器不可见规则（硬性）
1. P0 默认 `enabledSources = ['netease']`（仅 1 个启用平台）→ 切换器**整块不渲染**（`v-if` 而非 `v-show`/`disabled`），不留空行、不留分割线、不留"当前平台：网易云音乐"文字。
2. Navbar 用户菜单在 P0 必须与 0.4.11 逐项一致：`设置` → `登录/退出登录` → 分割线 → `GitHub`。
3. 禁止用占位文字/toast 告知"平台切换即将上线"；禁止给未启用平台留任何入口（含快捷键、设置项、URL 直达后的可用入口）。
4. P0 的唯一"平台存在感"只在**内部数据**（`data.activeSource`），UI 上不可见。

---

## 3. 页面 / 区域详设

### 3.1 登录页（`/login/account`，`views/loginAccount.vue`）—— P0

#### 3.1.1 布局（保留现状，单列居中卡）
```
.login（纵向居中，margin-top: 32px）
└── .login-container（列向居中）
    ├── .section-1        网易云 logo  <img src="/img/logos/netease-music.png">（高 64px，margin 20px）
    ├── .title            标题：$t('login.loginText') ＝「登录网易云账号」（24px/700，下边距 48px）
    └── .section-2        列向居中
        ├── .qr-code-container   二维码容器：背景 var(--color-primary-bg)、padding 24px、圆角 1.25rem、下边距 12px
        │                        └── <img :src="qrCodeSvg"> 192×192 SVG（data URI，深色 #335eea / 透明底）
        ├── .qr-code-info        状态文案（居中，下边距 28px）
        └── .qr-refresh（新增，条件显示） 文字链「重新获取二维码」
```
- 二维码产物不变：`QRCode.toString('https://music.163.com/login?codekey=<unikey>', { width:192, margin:0, color:{dark:'#335eea', light:'#00000000'}, type:'svg' })` → `data:image/svg+xml;utf8,…`。
- **移除后的页面高度变化是预期行为**（密码区/按钮/链接区/提示区整块消失），不做补偿性留白、不加插画填充。

#### 3.1.2 必须保留的元素（逐项，不得顺手改）
| 元素/逻辑 | 位置 | 处置 |
|---|---|---|
| logo `section-1`、标题 `login.loginText` | 模板 4-7 行 | 原样保留 |
| `.qr-code-container` + `<img :src="qrCodeSvg" loading="lazy">` | 74-76 行 | 保留；容器**去掉外层 `v-show="mode == 'qrCode'"`**（改为常显）；补 `min-height: 240px`（192 + 2×24）防加载/失败时布局跳动 |
| `.qr-code-info` → `qrCodeInformation` | 77-79 行 | 保留，作为唯一状态文案位 |
| `getQrCodeKey()`、`checkQrCodeLogin()`、`handleLoginResponse()` | 235-288、217-234 行 | **原样保留**（含 800/801/802/803 判定、`setCookies`、`loginMode='account'`、`fetchUserProfile`→`fetchLikedPlaylist`→`push('/library')`） |
| `QRCode` / `NProgress` / `setCookies` / `nativeAlert` import、`mapMutations(['updateData'])`、`isElectron` computed | 115-126、147-150、161 行 | 保留（`getQrCodeKey` 内 `.finally(() => NProgress.done())`、`handleLoginResponse` 的 `nativeAlert` 仍在用） |
| `qrCodeKey` / `qrCodeSvg` / `qrCodeCheckInterval` / `qrCodeInformation` | data 140-143 行 | 保留；初始文案仍为「打开网易云音乐APP扫码登录」 |
| `beforeDestroy` 清 `qrCodeCheckInterval` | 157-159 行 | 保留（保证"只存在一个有效轮询会话"） |

#### 3.1.3 必须移除的元素（P0 范围＝仅此）
| 类别 | 具体项 |
|---|---|
| 模板 | `.input-box` 三块（手机号/国际区号 9-36 行；邮箱 38-53 行；密码 54-71 行）、`.confirm` 整块（登录按钮 + 三点 loading，82-91 行）、`.other-login` 整块（邮箱登录 / 手机号登录 / 二维码登录三条链接，92-104 行）、`.notice` 整块（105-109 行）；`v-show="mode == 'qrCode'"` 外层包裹（73 行）拆掉 |
| 脚本 data | `mode`、`countryCode`、`phoneNumber`、`email`、`password`、`smsCode`、`inputFocus`、`processing` |
| 脚本方法 | `validatePhone`、`validateEmail`、`login`、`changeMode` |
| 脚本 import | `md5`（`crypto-js/md5`）、`loginWithPhone`、`loginWithEmail`（`@/api/auth` 中的**导出保留不删**） |
| created | `$route.query.mode` 读取分支（152-154 行）→ 只留 `this.getQrCodeKey()` |
| 样式 | `.input-box`（含 `input`/`input::placeholder`/`.active`/`.svg-icon`/`.inputs`）、`.confirm button`、`.other-login`、`.notice`、`@keyframes loading`、`button.loading`、`.loading span*` |

> 限制：`/login/account?mode=phone` 这类既有 URL 参数在移除后**不再产生任何效果**（页面恒为扫码），不报错、不跳转。
> 不改：`views/login.vue`（web 模式入口卡）、`views/loginUsername.vue`（用户名检索登录）、`utils/auth.js`、`api/auth.js`、路由 `/login` `/login/account` `/login/username`。

#### 3.1.4 状态与文案表（登录页唯一状态机）
| 态 | 触发条件 | 二维码区 | `.qr-code-info` 文案 | 「重新获取二维码」文字链 | 说明 |
|---|---|---|---|---|---|
| S-0 初始化 | 进入页面，`getQrCodeKey` 未返回 | 容器在、无图（底色块，高度不塌） | `打开网易云音乐APP扫码登录`（沿用现有默认文案，**不新增加载文案**） | 不显示 | 与 0.4.11 一致 |
| S-1 待扫码 | 二维码渲染完成，或轮询返回 `801` | 显示二维码 | `打开网易云音乐APP扫码登录` | 不显示 | 现有文案 |
| S-2 已扫描待确认 | 轮询返回 `802` | 显示二维码 | `扫描成功，请在手机上确认登录` | 不显示 | 现有文案 |
| S-3 登录成功 | 轮询返回 `803` | 显示二维码（不变） | `登录成功，请稍等...` | 不显示 | 随后 `setCookies → loginMode='account' → fetchUserProfile → fetchLikedPlaylist → /library` |
| S-4 二维码过期 | 轮询返回 `800` | 保留旧图直至新图就绪（沿用现有"自动重新生成"逻辑，**不新增手动刷新才恢复的前提**） | `二维码已过期，正在刷新…`（原串为"二维码已失效，请重新扫码"，见 §8 待确认①） | **显示**（幂等兜底：再点一次仍只生成一个码、一条轮询） | 新码生成后回到 S-1 |
| S-5 获取失败 / 网络异常 | `loginQrCodeKey` 失败，或轮询连续失败 ≥3 次 | 容器在、无图（或保留旧图） | `网络异常，点击重试` | **显示** | 不崩溃、不弹堆栈；恢复网络后回到 S-1／自动继续 |
| S-6 用户取消/拒绝 | 【待实测】上游若返回"取消/拒绝"码 | 保留二维码 | `已取消，请重新扫码` | 不显示（可继续扫码） | 网易云现有码值表仅见 800/801/802/803，**无对应码则本条不实现**，不得自造状态 |

文案位规则：
- 只写 `qrCodeInformation` 一个字符串，**不新增第二处文案元素**；不放图标、不放弹窗、不放 toast（现状扫码全流程无 toast，保持一致）。
- 所有状态都停留在本页，除 S-3（成功）外不发生任何路由跳转。

#### 3.1.5 异常 / 重试交互（最小实现口径）
| 场景 | 交互 | 约束 |
|---|---|---|
| `getQrCodeKey` 失败（无 key / 请求异常） | 文案 → `网络异常，点击重试`，显示文字链 | 不抛未捕获异常；不进入轮询死循环（无 key 时不产生无效轮询请求） |
| 轮询失败（请求 reject / 非 200） | 保持轮询；连续失败 ≥3 次后文案 → `网络异常，点击重试`；任一次成功即自动回到对应态文案 | **不停止轮询**（恢复后自动继续），不弹窗，不清空二维码 |
| 点击「重新获取二维码」 | 调用 `getQrCodeKey()`（内部 `checkQrCodeLogin` 先 `clearInterval` 再重启 → 永远只有一条轮询） | 连点/重复点击不产生多份二维码、多份凭据；期间文字链置为不可再点（防连点）或幂等即可 |
| 离开页面（关闭/返回） | `beforeDestroy` 清定时器；不写入任何凭据，登录态保持游客 | 与 0.4.11 一致（AC-LOGIN-04） |
| 扫码成功但资料拉取失败 | 保持既有行为：凭据已写入、跳转链不变；头像/昵称为空时由 `AppImage` 兜底为内置默认头像 | 不新增"资料失败"页面 |

> 变更边界提示：S-4 的字符串替换、S-5 的 `catch` 与文字链触发点位于「扫码链路冻结区」（架构 §F.4）之内，属**纯提示层补丁**，不改 800/801/802/803 判定、不改 `setCookies`、不改跳转顺序；需主理人确认后方可由开发在单独任务卡内实施（见 §8 ①）。

---

### 3.2 图片展示位（全站统一，P0）

#### 3.2.1 统一行为（使用方只需传原始 `src`）
```
原始 src（可能 undefined / 空串 / http:// / 已带 ?param= / //host）
   → normalizeImageUrl(src,{size,source})      // 归一化：https 化 / 去重复尺寸参数 / 空值 → null
   → null？ ──是──→ 直接渲染占位 SVG（不发起网络请求）
        └─否──→ <img src> 加载
                 ├─ 成功 → 正常显示
                 └─ 失败 → 去掉尺寸参数的原图重试 1 次（attempt=1）
                            └─ 仍失败（attempt=2 上限）→ 渲染占位 SVG + dev 日志 console.debug('[img-fallback]', raw)
```
- **失败不写缓存**：`AppImage` 不落 Dexie / localStorage / 内存持久态；重新进入页面或滚动再渲染时从原始 `src` 重新请求 → 满足 AC-IMG-04。
- **绝不出现裂图图标**：`src` 永远不保留一个已知失败的地址；`alt` 一律空串（装饰性），避免失败瞬间闪出替代文本。
- **不死循环**：重试计数上限 2，达到后只渲染占位，不再有请求。
- **零外链占位**：占位一律内联 `data:image/svg+xml`，不引用 `s4/p2.music.126.net` 等任何外部地址（AC-IMG-03/06）。
- **布局不塌**：占位图撑满父容器（`width/height:100%; object-fit:cover`），圆角由使用方 CSS 决定（与真图完全一致的盒子）。

#### 3.2.2 占位图种类（4 类，全部内联 SVG、灰阶半透明、无文字）
| 类型 (`fallback`) | 用于 | 画法 | 比例 | 圆角继承 |
|---|---|---|---|---|
| `cover` | 歌单 / 专辑 / 歌曲 / 首页卡片封面 | 圆角方块 + 唱片/音符轮廓 | 1:1 | 继承父容器（TrackListItem 8px/6px、Cover 0.75em、其余现状） |
| `avatar` | 用户头像、歌手头像 | 圆形 + 人像剪影 | 1:1 | `50%`（`Cover type='artist'` 亦为 50%） |
| `mv` | MV 缩略图 | 16:9 胶片框 + 播放三角 | 16:9 | 继承父容器（现状 12px 类） |
| 默认用户头像（`avatar` 变体） | **未登录 / 无 `avatarUrl`** 时的顶栏头像、音乐库标题头像、设置页用户头像 | 与 `avatar` 同一图形（复用，不另画一套） | 1:1 | `50%` |

默认用户头像规则（AC-IMG-03 硬要求）：
- 未登录 或 `data.user.avatarUrl` 为空/非法 → **直接渲染内置占位，不创建任何 `<img>` 外链请求**（Network 中不得出现 `s4.music.126.net` 或任何头像请求）。
- 替换掉 `Navbar.vue:115` 的 `http://s4.music.126.net/style/web2/img/default/default_avatar.jpg?param=60y60` 硬编码；`CoverRow.vue:110`、`TrackListItem.vue:126` 的硬编码 `https://p2.music.126.net/...` 默认图同样改为占位兜底（不再把某个 CDN 老图当"默认图"）。

#### 3.2.3 三种必定义状态（每个图片位）
| 状态 | 呈现 | 判据 |
|---|---|---|
| 加载中 | 容器底色 `var(--color-secondary-bg)` 的色块（尺寸=真图盒子）；**不做骨架屏、不做扫光动画**（P1 再评估） | 不出现白洞、不出现 alt 文本、不出现裂图图标 |
| 空 / 无地址 | 直接显示对应占位 SVG，无请求 | Network 无该图请求；UI 有占位图形 |
| 错误（404/403/超时/非图片/断网） | 占位 SVG（同空态视觉）+ dev `console.debug` | 页面无 unhandled rejection；滚动重入可恢复 |

#### 3.2.4 `lazy` / `eager` 使用规则（H4 防复发，硬性）
- **`lazy`（默认，`loading="lazy"`）**：长列表与滚动网格中的封面 —— 曲目列表行、歌单/专辑/歌手/搜索/最新专辑/歌手MV 网格、MV 行、FM 卡片、每日推荐卡片。
- **`eager`（`lazy=false`）**：以下 4 类**必须**显式关掉懒加载，否则会出现"该出图却空白"：
  1. `v-show` 隐藏面板内的图（如 `ModalAddTrackToPlaylist` 弹层封面）；
  2. `transition` / 折叠容器内的图（`Cover.vue` 的 shadow 同域）；
  3. 首屏固定小尺寸：**Navbar 头像 30px、library 头像 44px、settings 头像、歌词页当前封面**；
  4. 底部播放器 `Player.vue` 封面（首屏常驻）。
- **禁止**为了"看起来好了"把全部位置改成 eager（长列表滚动性能回退，架构 §E.4 已列风险）。
- CSS `background-image`（`Cover.vue` 的 `.shadow`、`MvRow.vue` 的 `.shadow`）：无法监听 error，**先归一化再拼 `url(...)`**；失败仅少一层模糊光影，不影响主图与布局，不为其新增 JS 预加载。

#### 3.2.5 使用方迁移清单（谁必须改成 `AppImage`）
| 组件/页面 | 展示位 | fallback | lazy |
|---|---|---|---|
| `Navbar.vue` | 顶栏头像 30px | avatar（默认头像） | eager |
| `TrackListItem.vue` | 曲目小封面 46px / 36px(tracklist) | cover | lazy |
| `Cover.vue`（被 `CoverRow` 等复用） | 方形封面 1:1，`type='artist'` 圆形 | cover / avatar(artist) | lazy（网格内）；**shadow 走归一化** |
| `CoverRow.vue` | 首页推荐/新歌/新碟/歌手网格 | cover / avatar | lazy |
| `FMCard.vue` / `DailyTracksCard.vue` | 卡片封面 | cover | lazy |
| `MvRow.vue` | MV 缩略图 16:9 | mv | lazy |
| `Player.vue` | 底部播放器封面 | cover | eager |
| `lyrics.vue` | 歌词页封面/背景 | cover | eager |
| `library.vue` | 标题头像 44px | avatar | eager |
| `settings.vue` | 用户信息头像 | avatar | eager |
| `ModalAddTrackToPlaylist.vue` | 弹层内封面 | cover | **eager** |
| `views/playlist.vue` / `album.vue` / `artist.vue` / `search.vue` / `searchType.vue` / `artistMV.vue` / `newAlbum.vue` | 头图与列表封面 | cover / avatar / mv | 列表 lazy、页头 eager |
| `loginUsername.vue` | 账号结果头像 | avatar | eager |
| `utils/Player.js`（系统媒体信息，非 DOM） | 仅归一化 `track.al?.picUrl` | — | 不适用（无 DOM，不做监听） |
| `utils/db.js` 封面预热 3 行 | 归一化 + 失败吞掉（无 unhandled rejection） | — | 不适用 |

> 兼容口径：既有 `{{ x | resizeImage }}` 过滤器调用形式**允许保留**（过滤器内部改为走归一化），但 `<img>` 标签本身必须换成 `AppImage` 才能拿到失败回退；新增代码一律用 `AppImage`。

---

### 3.3 P1 页面规格（P0 不实现；P1 按本节与 §10 实施）

#### 3.3.1 平台切换入口位置
- **主入口**：`Navbar` 用户菜单（`ContextMenu`）**顶部新增分组**，位于「设置」之上：
  ```
  ┌ 用户菜单 ─────────────────┐
  │ 音乐平台        （分组标题，12px，opacity .48，不可点）│
  │  ● 网易云音乐   使用中        │  ← 当前平台（高亮 color-primary，不可点）
  │  ○ QQ音乐      已登录 · 昵称   │
  │ ─────────────────────────  │
  │  设置                        │
  │  退出登录 / 登录              │
  │ ─────────────────────────  │
  │  GitHub                      │
  └────────────────────────────┘
  ```
- **次入口**：设置页用户信息区下方一行（`当前平台` + 同一 `ProviderSwitcher` 内联渲染），样式沿用设置页 `.item`（左标题右控件）。
- **可见性门禁（与 P0 一致）**：`enabledSources.length <= 1` → 分组与行**都不渲染**（含分组标题与分割线）。P0 因此完全不存在。

#### 3.3.2 平台项四态
| 态 | 展示 | 可点 | 点击行为 | hover |
|---|---|---|---|---|
| 当前 | 名称（`color-primary` 加粗）+ 右「使用中」 | 否（`cursor: default`） | 无 | 无 |
| 已登录（非当前） | 名称 + 副行「已登录 · 昵称」 | 是 | 走 §3.3.3 切换 | 背景 `var(--color-secondary-bg)` 圆角 6px |
| 未登录 | 名称 + 副行「未登录」 | 是 | 切换 activeSource → 跳 `/login/<source>`；**停留引导页，不自动回退网易云**（D-3） | 同上 |
| 不可用 | 名称灰化（`opacity .38`）+ 副行原因：`未接入` / `加载失败` / `已关闭` | 否 | 无 | `title` 显示原因全文 |

细分说明：
- `凭据失效`（SESSION_EXPIRED）展示为「未登录」+ 副行改为「登录已过期」，点击进 `/login/<source>`（不静默回空数据，A-4）。
- 选中后**不登出原平台**：原平台仍显示「已登录」（保持"各平台会话并存"可感知）。

#### 3.3.3 切换确认与执行反馈（D-3 语义的界面表达）
| 条件 | 交互 |
|---|---|
| 正在播放 **或** 播放队列长度 > 0 | 弹 `confirm`：`切换到 QQ音乐 将暂停当前播放并清空播放队列，是否继续？` → 确认执行、取消不动作 |
| 未播放且队列为空 | **不弹窗**，直接切换（减少无效打扰） |
| 执行中 | 目标项禁用并显示「切换中…」（防连点）；先对目标做无副作用预检，确认后先停播清队列，再提交激活与跳转；≤2s 内出现目标平台界面或引导页（AC-ACCT-03），期间不白屏（保留当前壳与图标） |
| 成功（已登录） | 关闭菜单 → `/library` 按 activeSource 展示目标平台数据 → toast「已切换到 QQ音乐」；网易云与 QQ 公开资料不得互相覆盖 |
| 成功（未登录/已失效） | 关闭菜单 → 跳 `/login/:source` → toast「请先扫码登录 {平台名}」；停留在该平台，不自动回退 |
| 预检失败（`PROVIDER_UNAVAILABLE` / 适配器异常） | toast「平台暂不可用，已停留在当前平台」；**不切换、不清队列、不自动回退**，此分支发生在任何破坏性播放操作之前 |
| active 存储提交失败 | 不跳目标页、保持原 active；因停播清队列已先执行，必须 toast「切换失败，播放队列已清空」，不得显示“队列未清” |
| 目标平台接口异常 | 目标页显示错误态 + 重试按钮，可手动切回其他平台（不自动回退） |
| 切换后播放器 | 底部播放器回到空态：无封面、无进度、播放按钮为"未播放"（清空队列的可视证据，AC-ACCT-04） |

#### 3.3.4 通用扫码页 `/login/:source`（`loginProvider.vue`）
- **路由**：`/login/:source`，注册顺序必须在 `/login/account`、`/login/username` **之后**（避免抢占）；`source=netease` 重定向到 `/login/account`。
- **布局**：与 `/login/account` **同构同尺寸**（`.login` → `.login-container` → `.section-1` logo 位 / `.title` / `.section-2` 二维码 / `.qr-code-info` / `.qr-refresh`），仅替换 3 处内容：
  1. logo 位：`网易云` 用现有 PNG；其他平台若无可内置资源 → 用平台名称文字（16px 居中替代 logo，不引用任何外链图片）；
  2. 标题：`登录 QQ音乐`（P0 网易云标题保持「登录网易云账号」不变）；
  3. 文案与状态码映射（见 §5.2）。
- **二维码数据与轮询**：`auth.qr.create` 返回不透明 `attemptId` + `qrContent`/`qrImage` 二选一 + `expiresIn`；页面不接触 qrsig/token。`qrContent` 用既有 qrcode 依赖按 192px、`#335eea`/透明底、`type:'svg'` 生成可信 SVG，`qrImage` 直接展示受限 PNG/JPEG data URI。`auth.qr.poll` 只传 attemptId；页面只能有一个串行轮询链，上一次返回后才安排下一次，刷新/离开使旧响应失效。
- **`auth.qr.poll` `state` → 界面**：`waiting_scan` / `scanned` / `confirmed` / `expired` / `success` 分别映射 §5.2 文案；confirmed 只是换票/提交中，不宣告登录成功。success 在长期会话提交后才会返回，随后 best-effort 拉资料并跳 `/library`，由 activeSource=qq 渲染 QQ library；不得触发网易云 guard/fetch。
- **底部提示位**：复用 `.notice` 位置（12px、opacity .48、上边分割线）放一行：`非官方登录方式，存在失效可能；暂不承诺 VIP 与版权受限内容。`
- **离开与刷新**：terminal success 前离开，清轮询且不得产生长期会话；已经成功提交后再离开属于已登录。重新获取二维码使旧 attempt 失效，任何时刻最多一个有效轮询。`cancelled` 文案仅在上游取消码经 spike 证实后启用，未知状态不得猜成已取消。
- **不新增**：不提供"返回网易云"按钮、不提供"换 QQ 账号"按钮、不提供验证码输入框（`CAPTCHA_REQUIRED` 只提示）。
- **错误码 → 文案**（统一在页面单处映射，不弹堆栈）：见 §5.2。

#### 3.3.5 账号管理（P1）
- 入口＝平台项内右侧「退出」文字链（仅"已登录且非当前"或"已登录"状态显示，13px，opacity .68；hover 变 `color-primary`）。
- 点击 → `confirm`：`确定退出 QQ音乐 吗？仅退出该平台，不影响其他平台账号。` → 执行 → 该项变「未登录」；若退出的是当前平台且正在播放 → 同时停播清队列（视觉上证：播放器回空态）。
- 其它平台项状态不变（AC-ACCT-01 的界面判据）。

#### 3.3.6 只读内容页（F-102，P1）界面约束
- QQ 搜索/歌单/曲目使用 `ReadOnlyTrackList` 与 `ReadOnlyPlaylistGrid` 纯展示组件：封面/头像、曲名、歌手文本、歌单文本与允许的歌单详情导航；**组件本身不注册**播放、双击、右键、加队列、收藏、编辑、删除事件。不得只给现有 TrackList/Cover 隐藏一个播放按钮后复用。
- 只读平台（QQ）内容页任何位置不得出现播放入口：无播放全部、hover 播放按钮、双击播放、封面播放三角、右键播放/加队列、收藏/编辑入口（AC-ACCT-08）。自 2026-12-29 起 QQ 列表的歌手名与专辑名可点击，进入 QQ 专属详情页 `/qq/artist/:id`、`/qq/album/:id`；这两页只提供 QQ 自己的专辑/歌手资料与曲目，不出现网易云专属的评论、相似推荐、心动模式。
- 双平台歌单能力对齐（2026-12-30）：两个平台的歌单都支持「编辑歌单信息（改名/简介）」「删除歌单」「歌单内搜索」「从歌单中删除歌曲」「新建歌单」「播放全部」；网易云的「编辑歌单信息」不再显示“开发中”占位。QQ 歌单页的这些入口只在**本人自建歌单**上出现（是否本人歌单由 provider 的 `playlist.writable` 判定）。
- QQ 封面显式 `source='qq'`、`size=0`，未实测前不追加尺寸参数；QQ 搜索只发 search.tracks，library 只发 profile/playlist.list，playlist 只发 playlist.detail/track.detail，均不得调用网易云 API。
- 关键词、activeSource、路由 id 变化后忽略旧请求响应；加载/空/错误/凭据失效均有可见状态，不白屏、不把失败静默显示成空列表。
- 不可用能力不做"点了报错"：以能力声明隐藏入口；如确需展示（如某页仅支持网易云），页面显示一行占位说明「该页面暂仅支持网易云音乐」（居中、`opacity .68`），**不白屏、不报错**。
- 平台"未接入/不可用"占位页：居中标题「该平台暂未接入」或具体不可用说明 + 「可在用户菜单中手动切换回其他平台」（**不提供自动跳转**，AC-ACCT-05）。

---

## 4. 组件与状态清单（给开发）

### 4.1 `AppImage`（P0 新增，唯一图片出口）
| Props | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `src` | String | 否 | `''` | **传原始值**（允许 `undefined`/空串/`http://`/已含 `?param=`）；组件内部归一化 |
| `size` | Number | 否 | `0` | 目标边长（px）；`0`＝不追加尺寸参数 |
| `source` | String | 否 | `'netease'` | 归一化策略来源 |
| `fallback` | String | 否 | `'cover'` | `cover` \| `avatar` \| `mv` |
| `lazy` | Boolean | 否 | `true` | `false` → `loading="eager"`（见 §3.2.4） |
| `alt` | String | 否 | `''` | 默认空串，禁填会影响视觉的文本 |

- **事件**：`load`（原图加载成功，payload `{src}`）；`fallback`（已切占位，payload `{kind, raw}`）。**业务不得依赖事件做逻辑分支**（仅诊断/埋点）。
- **方法（可选暴露）**：`reload()` —— 重置 attempt 并从原始 `src` 重新请求（供 P1 错误重试场景）。
- **内部状态**：`currentSrc`、`attempt`(0→1→2 上限)、`state`(`loading` \| `loaded` \| `fallback`)。
- **样式约定**：宽高/圆角/边框/`object-fit` 全部由使用方 class 决定（组件透传 `class`/`style` 到根 `<img>`），组件不自带尺寸；未就绪时容器底色 `var(--color-secondary-bg)`。
- **禁止**：不写缓存、不修改入参、不抛异常、不发任何额外请求、不引用外部占位图。

### 4.2 `ProviderSwitcher`（P1 实施；P0 骨架默认不渲染）
| Props | 类型 | 说明 |
|---|---|---|
| `sources` | Array | `[{ id, name, loggedIn, available, reason, nickname }]`，值为渲染层**合并后**的展示态（不直读主进程原始 `loggedIn`） |
| `active` | String | 当前激活平台 id |
| `busy` | String | 正在切换的平台 id（空＝空闲；此时该项显示「切换中…」并禁用） |
| `variant` | String | `'menu'`（用户菜单内）/ `'setting'`（设置页行内） |

- **事件**：`select(id)`（父级负责确认弹窗 + 切换）；`logout(id)`。
- **内部状态**：保持纯展示；不在组件内保存 confirming/busyId 或发请求。确认弹窗、busy、停播清队列、activeSource、退出和路由全部由父级公共流程处理。
- **可见性**：`sources.length <= 1` → 不渲染任何节点（P0 恒成立）。
- 组件内**不发起请求、不做路由跳转**（由父级统一：确认 → 停播清队列 → 写 activeSource → 路由）。

### 4.3 登录页数据状态（P0，`loginAccount.vue`）
| 状态 | 建议载体 | 说明 |
|---|---|---|
| 二维码 SVG | `qrCodeSvg`（保留） | 空串＝未就绪（容器常显 + min-height 240px） |
| 状态文案 | `qrCodeInformation`（保留） | 唯一文案位，取值见 §3.1.4 |
| 状态枚举 | `qrState`: `loading` \| `waiting` \| `scanned` \| `confirmed` \| `expired` \| `error` \| `success` | 允许等价最小实现：`qrError` 布尔 + 现有字符串赋值；**不强制 7 态枚举** |
| 重试可见性 | 由 `qrState ∈ {expired, error}` 派生 | 文字链仅在此时渲染（`v-if`），其余不占位 |
| 轮询会话 | `qrCodeKey` / `qrCodeCheckInterval`（保留） | 严格单一会话；`beforeDestroy` 清理 |

### 4.4 公共组件清单（含既有复用）
| 组件 | 状态 | 用途 | 复用页面 | 关键 Props / 交互 |
|---|---|---|---|---|
| `AppImage` | **新增（P0）** | 图片归一化 + 重试 + 占位 | Navbar、Cover、CoverRow、TrackListItem、MvRow、FMCard、DailyTracksCard、Player、lyrics、library、settings、playlist/album/artist/search/searchType/artistMV/newAlbum、ModalAddTrackToPlaylist、loginUsername | `src/size/source/fallback/lazy/alt`；事件 `load/fallback` |
| `Toast` | 既有（复用） | 切换/失效/失败提示 | P1 切换器、登录失效 | `showToast(text)` action；不改样式 |
| `ContextMenu` | 既有（宿主） | 用户菜单容器 | Navbar | 不改；P1 仅在 slot 顶部增分组 |
| `Cover` / `CoverRow` | 既有（内部改） | 封面渲染 | 首页/歌单/专辑/歌手/搜索 | `image-url` 传原始串；内部改 `AppImage` |
| `ProviderSwitcher` | **新增（P1，P0 隐藏）** | 平台四态 + 切换 + 退出 | Navbar 用户菜单顶部、设置页用户信息下方 | 见 §4.2 |

---

## 5. 文案表

### 5.1 P0
| 场景 | 文案 | 状态 |
|---|---|---|
| 登录页标题 | `登录网易云账号` | 保留既有 |
| 初始化 / 待扫码（801） | `打开网易云音乐APP扫码登录` | 保留既有（默认值） |
| 已扫描待确认（802） | `扫描成功，请在手机上确认登录` | 保留既有 |
| 登录成功（803） | `登录成功，请稍等...` | 保留既有 |
| 二维码过期（800） | `二维码已过期，正在刷新…` | **改文案**（原「二维码已失效，请重新扫码」；见 §8①） |
| 获取/轮询失败 | `网络异常，点击重试` | **新增** |
| 重试文字链 | `重新获取二维码` | **新增**（页面唯一新增 DOM 元素） |
| 用户取消/拒绝（待实测） | `已取消，请重新扫码` | **新增（条件实现）** |
| 图片加载失败 | 无用户可见文案（仅占位图形；`alt` 为空串） | 不新增文案 |
| 平台切换器（P0） | 无（整块不渲染） | — |

### 5.2 P1（冻结文案；外部取消态待实测）
| 场景 | 文案 |
|---|---|
| 分组标题 / 状态 | `音乐平台` / `使用中` / `已登录 · {昵称}` / `未登录` / `登录已过期` / `切换中…` |
| 不可用原因 | `未接入` / `加载失败` / `已关闭`（`title` 详述：`该平台适配器未加载，已跳过`） |
| 切换确认 | `切换到 {平台名} 将暂停当前播放并清空播放队列，是否继续？` |
| 切换结果 | `已切换到 {平台名}` / `请先扫码登录 {平台名}` / `平台暂不可用，已停留在当前平台` |
| 通用扫码页标题 | `登录 {平台名}`（网易云仍为 `登录网易云账号`） |
| 扫码页状态 | `请使用 {平台名} App 扫码登录` / `扫描成功，请在手机上确认登录` / `登录成功，请稍等...` / `二维码已过期，正在刷新…`；`已取消，请重新扫码` 仅在上游取消码实测证实后条件启用 |
| 扫码页提示位 | `非官方登录方式，存在失效可能；暂不承诺 VIP 与版权受限内容。` |
| 错误码文案 | `RATE_LIMITED`→`请求过于频繁，请稍后再试`；`CAPTCHA_REQUIRED`→`该平台暂不支持验证码流程，请稍后再试`；`NETWORK_ERROR`→`网络异常，点击重试`；`PARSE_ERROR`→`平台接口可能已变更，请稍后再试`；`PROVIDER_UNAVAILABLE`→`平台未启用`；`SESSION_EXPIRED`→`登录已过期，请重新扫码`。P1 不提供 `track.playUrl`，因此不展示 `NO_PLAY_URL` 播放入口或提示 |
| 退出确认 | `确定退出 {平台名} 吗？仅退出该平台，不影响其他平台账号。` |
| 只读/占位页 | `该平台暂未接入` / `可在用户菜单中手动切换回其他平台` / `该页面暂仅支持网易云音乐` |

### 5.3 i18n 与 key 建议
- 现有 `views/loginAccount.vue` 的扫码文案是**硬编码中文**（非 `$t`），P0 沿用硬编码以缩小 diff，**不新增 locale key**（`login.loginWithEmail` / `login.loginWithPhone` 等既有 key **保留不删**，避免其它引用与语言包不一致）。
- P1 若要 i18n：`login.qrWaiting` / `login.qrScanned` / `login.qrSuccess` / `login.qrExpired` / `login.qrNetworkError` / `login.qrRefresh` / `login.qrCancelled`；`provider.title` / `provider.active` / `provider.loggedIn` / `provider.loggedOut` / `provider.expired` / `provider.switching` / `provider.unavailableNotIntegrated` / `provider.unavailableLoadFailed` / `provider.unavailableDisabled` / `provider.switchConfirm` / `provider.switched` / `provider.needLogin` / `provider.logoutConfirm` / `provider.unofficialNotice`。
- 规则：新增 key 必须同时补 `zh-CN`/`zh-TW`/`en`/`tr` 四份；**四份不齐则宁可用中文硬编码，禁止出现裸 key 文字**。
- 术语统一：平台名写作 `网易云音乐` / `QQ音乐`（无空格）/ `酷狗音乐`；"扫码"不写"扫描登录"；"清空播放队列"不写"清除列表"。

---

## 6. 与验收标准的映射（UI 侧如何判定通过）

### 6.1 P0
| 验收 | UI 判定点 |
|---|---|
| AC-IMG-01 | 抽检封面位元素：DevTools Network 请求为 `https` 且 query 仅一组 `param=`（无 `?param=..?param=..`） |
| AC-IMG-02 | 断网/404 下打开「音乐库-我喜欢的音乐」：每张失败图位置显示占位图形，页面**无裂图图标**、无替代文本闪现 |
| AC-IMG-03 | 未登录或清空头像地址后看顶栏：头像位置为内置头像占位；Network **无任何头像外链请求**（既无 http 也无 s4/p2 域名） |
| AC-IMG-04 | 首图失败 → 恢复网络 → 重进该页：图片重新请求并正常显示（无"永久裂图"） |
| AC-IMG-05 | 7 处（首页推荐/新歌、音乐库-我喜欢的音乐、歌单详情、专辑详情、歌手详情、歌词页、底部播放器）各 ≥3 张图全正常，0 裂图 |
| AC-IMG-06 | 全程断网启动浏览已缓存页面：无白屏、无报错红屏，图片全部占位、布局不塌（占位图与真图同尺寸） |
| AC-LOGIN-01 | 打开 `/login/account`：页面只有 logo + 标题 + 二维码 + 一行状态文案；**无任何 `input` 元素、无 select、无"切换登录方式"文字**；模板中不存在手机号/邮箱/密码区块 |
| AC-LOGIN-02 | 扫码 803 后 5s 内到 `/library`，顶栏与音乐库标题显示头像/昵称；重启后仍登录 |
| AC-LOGIN-04 | 在二维码页返回/关闭：未产生凭据，重启仍游客（无跳转副作用） |
| AC-LOGIN-05 | 过期态文案为「二维码已过期，正在刷新…」且「重新获取二维码」可见；点击（或自动刷新）后二维码可继续扫通 |
| AC-LOGIN-06 | 扫码中断网：文案变「网络异常，点击重试」，应用不崩、无红屏/弹堆栈；恢复网络后自动继续或点重试可继续 |
| AC-LOGIN-07 | 全仓库/界面检索：登录相关视图无可达的手机号/邮箱+密码入口（`loginAccount.vue` 无相关 DOM 与方法/import；`/login/account?mode=phone` 也只显示扫码） |
| C-3 / 回归 ①~⑫ | 除登录页（元素减少）与图片占位兜底外，**逐页像素级无差异**；正常网络下 7 处图片与 0.4.11 一致 |

### 6.2 P1（实施验收；真实 QQ 未验项标待真机）
| 验收 | UI 判定点 |
|---|---|
| AC-ACCT-01 | 退出 QQ 后：QQ 项变「未登录」，网易云项仍「已登录 · 昵称」，切回网易云可直接浏览/播放 |
| AC-ACCT-02 | 选未登录 QQ：落到 `/login/qq`（扫码引导页）并停留，无自动回网易云的跳转 |
| AC-ACCT-03 | 切换后 ≤2s 出现目标界面/引导页；菜单中"使用中"标记移到目标平台 |
| AC-ACCT-04 | 切平台时若正在播放：先弹确认（§3.3.3），确认后底部播放器立即回空态（无封面、无进度、未播放） |
| AC-ACCT-05 | 未接入平台：项置灰不可选（显示原因）；若直接到达占位页则显示「该平台暂未接入」且无自动跳回 |
| AC-ACCT-06 | 凭据失效：该项显示「未登录 / 登录已过期」，点进 `/login/:source`，不呈现空数据页面 |
| AC-ACCT-07 | 冷启动激活上次平台：菜单"使用中"标记与当前页面数据一致 |
| AC-ACCT-08 | QQ 只读页：无 hover 播放按钮、无"播放全部"、封面无播放三角、右键菜单无播放入口 |

---

## 7. 明确不做的 UI 改造（防范围蔓延）
1. 不改主题/配色/字体/圆角/间距/栅格；不改 Navbar、侧栏、底部播放器、歌词页的布局与交互（仅替换图片标签与懒加载属性）。
2. 不做骨架屏 / 加载动画 / 新图标字体 / 新插画资源；占位图一律内联 SVG，**不新增图片文件**。
3. 不新增全局组件（toast、modal、skeleton、suspense 类）——一律复用 `Toast`、`ContextMenu`、`Modal` 与原生 `confirm`。
4. 不在 P0 显示平台切换器、不在用户菜单加任何项、不在设置页加任何行（不能有"即将上线"占位）。
5. 不做独立的"账号/平台管理页""平台登录引导页"作为 P0 页面；不做平台专属设置页。
6. 不做跨平台聚合视图（统一歌单/统一搜索/跨平台队列）；不做账号多开切换 UI。
7. 不做可安装插件/市场的任何界面（无"添加平台""安装扩展""插件列表"）。
8. 不做登录页"记住我/协议勾选/忘记密码/切换账号/退出后提示"等密码时代控件；不保留"邮箱登录/手机号登录/二维码登录"链接区。
9. 不做手机号/邮箱/密码任何形态的隐藏入口（含折叠、`v-show`、开发选项、快捷键）。
10. 不改 `/login`、`/login/username`、`loginUsername.vue`（web 模式入口，Electron 内不可从 UI 到达）；不改 `/library`、搜索、设置等既有文案与交互。
11. 不给图片失败加 toast/弹窗/错误页；不做"图片加载失败重试"按钮（自动重试 1 次 + 占位即可）。
12. 不承诺、不在 UI 上标注"不占用设备数"；登录页不新增任何关于设备数的宣传文案（D-4 审慎口径）。

---

## 8. 需主理人/架构师确认的 3 个边界（本文件已按推荐写法给出，改动量极小）
| # | 事项 | 推荐写法（本文采用） | 备选 |
|---|---|---|---|
| ① | S-4 过期文案替换与 S-5 失败 `catch`/重试入口位于「扫码链路冻结区」（架构 §F.4） | 按 §3.1.4/§3.1.5 做**纯提示层补丁**（不改 800/801/802/803 判定、`setCookies`、跳转顺序），单独任务卡 + 扫码全流程回归 | 只保留 800 原有文案「二维码已失效，请重新扫码」，不加 S-5 状态（此时不满足 AC-LOGIN-06 的"提示可恢复"） |
| ② | 页面唯一新增 DOM：文字链「重新获取二维码」+ `.qr-code-container { min-height: 240px }` | 保留（AC-LOGIN-05 明确"提供刷新"；min-height 防布局跳动） | 仅靠 800 自动刷新，不加文字链（与 AC-LOGIN-05 存疑） |
| ③ | S-6 "已取消"状态 | 仅在上游确有取消码值时实现，文案 `已取消，请重新扫码`；无码值则不实现、不自造状态 | 直接不实现（在验收说明中标注为平台能力缺失） |

---

## 9. 交付自检
- 覆盖 P0 全部 6 个功能（F-001~F-006）的界面落点：F-001→§3.2；F-002→§3.1；F-003/F-004/F-005/F-006→§2.3 + §3.3（P0 隐藏，不可见即达标）。
- 每个列表/详情页的 加载 / 空 / 错误 三态：图片位见 §3.2.3；登录页见 §3.1.4（loading/waiting/scanned/expired/error/success）。
- 字段规格：登录页已无输入字段（`input` 数量 = 0）；图片字段＝`src/size/source/fallback/lazy`（§4.1）、平台项字段＝`id/name/loggedIn/available/reason/nickname`（§4.2）。
- 文案：P0 新增 2 条 + 1 条改文案 + 1 条条件文案，其余全部沿用既有；无裸 i18n key。
- 未自创需求：所有新增项均可回指 `01-requirements.md`（AC-IMG-*、AC-LOGIN-*、AC-ACCT-*）或 `02-tech-architecture.md`（§5 冻结契约、§D 图片修复）。

---

## 10. P1 QQ 页面与状态冻结（v1.1）

> 本节与 §3.3/§5.2/§6.2 共同作为 P1 UI 实施依据；技术字段、IPC 和存储语义以 02 §G 为准。P0 的“默认不可见”“不改 library/search”等限制只描述 P0，不再阻止本节授权的 P1 最小改动。

### 10.1 首屏、导航与登录路由

| activeSource / QQ 状态 | 首屏或切换后的页面 | 禁止行为 |
|---|---|---|
| 首次启动 / netease | 保持 0.4.11 默认页面与登录逻辑 | 不自动请求 QQ 内容，不改网易云扫码 |
| qq + logged_in | `/library` 的 QQ 分支，展示公开头像/昵称与 QQ 歌单 | 不执行 NCM requireLogin guard、fetchLiked* 或 data.user 覆盖 |
| qq + logged_out / expired | `/login/qq`，expired 文案为「登录已过期，请重新扫码」 | 不自动回退 netease，不把失效伪装成空歌单 |
| qq + disabled / load_failed | QQ 不可用页，保留用户菜单供手选其他平台 | 不白屏、不自动切 activeSource、不清其它平台会话 |

- 启动时先以主进程 active 校正 UI 镜像，再决定首屏数据分支。`/login/:source` 必须在 `/login/account`、`/login/username` 后注册；`netease` 重定向 `/login/account`，P1 只有 `qq` 有扫码实现，其它 source 显示未接入。
- 非当前 source 的直达内容 URL 只显示来源不匹配/不可用提示，不发另一平台请求、不偷偷切换 activeSource。QQ active 时首页/探索等未接入页显示「该页面暂仅支持网易云音乐」；搜索、library、playlist 走各自 QQ 分支。
- loginProvider 路由不显示底部播放器。Navbar 的搜索、library 导航按 activeSource 进入对应分支；网易云原有链接与登录路由不变。

### 10.2 账号展示、切换器与退出

- Navbar/settings 的头像与昵称按 activeSource 选择：netease 继续读 `data.user`，QQ 只读 `data.providerUsers.qq` 公开资料。资料缺失使用本地头像与空/占位昵称，不展示网易云 VIP、签名或账号信息。
- `ProviderSwitcher` 在 Navbar 用户菜单顶部和 settings 用户信息下方各挂载一次；两处使用同一 sources/active/busy 与公共 select/logout 处理。P1 只列 netease/qq，酷狗不出现。
- 当前项显示「使用中」；QQ expired 即使为当前项也必须显示「登录已过期」，当前登录页可直接重扫。disabled/load_failed 显示原因且不可选，但不能移除用户手动选回其他平台的能力。
- Navbar 原「登录/退出登录」仍只服务 netease；QQ active 时由平台项提供退出，禁止调用 `doLogout()`。
- 退出当前 QQ：确认 → 停播清队列/FM → 本地退出 → 留 `/login/qq`；退出非当前 QQ 不影响正在使用的平台。两种情况下 netease 的登录态与公开资料均不变。
- 扫码成功但 profile 失败：保留已登录状态，头像/昵称占位并允许重试，不跳回二维码、不自动切网易云。

### 10.3 切换反馈的完整性

1. 同平台点击、取消确认、目标预检 unavailable：播放器与队列完全不变。
2. 正常切换：先立即停播并清空所有队列/FM，再激活目标与跳页；切换前慢请求返回后不得让旧封面、进度或声音复活。
3. active 存储失败：停留原平台、不跳目标页，toast 必须为「切换失败，播放队列已清空」。
4. 切换中仅目标项 busy，防连点；2s 判定是出现目标页/引导/错误态，不要求慢网络下全部内容已加载。
5. SESSION_EXPIRED/内容接口失败只影响当前 QQ 页面，保留手动切换入口，永不自动回退。

### 10.4 扫码页最终状态与异常文案

| 场景 | 页面表现 | 恢复动作 |
|---|---|---|
| create 加载 | 固定尺寸二维码容器 + 初始化文案，不显示密码/验证码输入 | 自动等待，不重复 create |
| waiting_scan | 「请使用 QQ音乐 App 扫码登录」 | 串行 poll |
| scanned | 「扫描成功，请在手机上确认登录」 | 串行 poll |
| confirmed | 换票/长期会话提交中提示，不提前宣告成功或跳页 | 等待 success/错误 |
| expired / attempt 失效 | 「二维码已过期，请重新获取」 | 点「重新获取二维码」，旧 attempt 作废 |
| NETWORK_ERROR | 「网络异常，点击重试」 | 手动重试或受控退避；不标 SESSION_EXPIRED |
| RATE_LIMITED | 「请求过于频繁，请稍后再试」 | 停止密集轮询，稍后手动刷新 |
| CAPTCHA_REQUIRED | 「该平台暂不支持验证码流程，请稍后再试」 | 不提供滑块/验证码绕过 |
| PARSE_ERROR / 未知状态 | 「平台接口可能已变更，请稍后再试」 | 停止假设性状态转换，保留重试 |
| success | 「登录成功，请稍等...」 | 停止轮询，best-effort 拉资料，进入 QQ library |

页面只保留一个状态文案位；不显示上游原始响应、堆栈、qrsig/token/换票 URL。`cancelled` 只有实测证据后才加入状态与文案表。

### 10.5 P1 UI 验收补充

| 编号 | 验收步骤 | 通过判据 |
|---|---|---|
| UI-P1-01 | P0 老配置升级、首次新装 | 两处切换器均只显示网易云/QQ；迁移只发生一次，网易云默认行为不变 |
| UI-P1-02 | QQ 三态分别冷启动 | logged_in 到 QQ library；logged_out/expired 到 QQ 登录；不可用到 QQ 占位；均无自动回退 |
| UI-P1-03 | 播放中切 QQ，分别测试取消/不可用/成功/存储失败 | 各分支符合 §10.3；存储失败文案承认队列已清，旧 Promise 不恢复播放 |
| UI-P1-04 | QQ 已登录但网易云未登录，进入 `/library` | 不跳 `/login/account`，不发 NCM fetch，展示 QQ 公开资料与歌单 |
| UI-P1-05 | QQ 搜索、歌单、详情逐项检查鼠标/键盘/右键 | 无播放全部、hover/双击播放、右键、加队列、收藏、编辑、删除；NCM API 请求为 0 |
| UI-P1-06 | 扫码中刷新、连点、离开、迟到响应、过期、断网、CAPTCHA | 最多一个串行轮询；状态不串台；成功前无长期会话；无原始秘密/堆栈 |
| UI-P1-07 | 扫码成功、资料失败、随后重试 | 已登录不回滚，头像昵称有占位，重试可恢复 |
| UI-P1-08 | QQ 与网易云均登录，分别退出当前/非当前 QQ | 只清 QQ；网易云状态与资料不变；当前 QQ 退出后停播并留 QQ 登录页 |
| UI-P1-09 | 快速改关键词/平台/歌单 id | 旧响应被忽略，无跨平台封面、曲目或空列表串台 |
| UI-P1-10 | 回归网易云默认登录、搜索、播放、歌词、设置 | 无新增密码入口、无行为回归；P0 未验真机项仍单列，不标 100% 通过 |

真实 QQ 扫码与内容展示尚未实测时，上述外部相关项只能标「待真机验证」；mock/fixture 通过不能替代真实账号结论，也不能据此承诺成功率、设备数、VIP 或版权内容。

## 11. 2026-12-29 产品卖点与体验增量

### 11.1 核心卖点：QQ 音乐“看广告免费听”权益直通（已实测）

- **一句话卖点**：手机 QQ 音乐看广告领免费听，回电脑 YepMusicPlayer 直接听原本付费的歌。
- **用户路径**：① 本播放器切换到 QQ 音乐并扫码登录同一 QQ 账号 → ② 手机 QQ 音乐 App 内完成官方“看广告免费听”广告观看并领取权益 → ③ 回本播放器直接播放原本付费曲目。
- **设计边界与文案**：
  - 广告观看发生在腾讯官方手机 QQ 音乐 App，本播放器不内嵌广告页、不模拟点击广告；卖点是“免开会员听歌”的权益复用与桌面端无缝收听。
  - README / 文档主推该卖点；付费曲无音源 toast 更新为同时给出两条路径（开通/登录 QQ 会员，或在手机 QQ 音乐看广告领取“免费听”权益后播放）。
  - 官方权益范围/有效期由 QQ 音乐决定，UI 文案避免承诺“所有 VIP 曲永久免费”。

### 11.2 播放条与列表交互体验要求（2026-12-29）

- 切页时底部播放条保持挂载显示，红心状态以“当前曲目来源对应的喜欢集合”为准，任何后台旧查询快照不得让红心短暂反转（喜欢状态稳定不回跳）。
- 行内爱心与三点按钮在暗色主题使用主题亮色（暗色为纯白）与高对比喜欢红心 `#f24957`；三点按钮常显于浅底胶囊内，可左键或右键打开菜单。
