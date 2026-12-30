<p align="center">
  <img src="images/logo.png" alt="YepMusicPlayer" width="156" height="156">
</p>

<h1 align="center">YepMusicPlayer</h1>

<p align="center">基于 YesPlayMusic 开发的跨平台桌面音乐播放器。</p>

<p align="center">
  <a href="https://github.com/KBDZequalsCK/YepMusicPlayer/releases">下载正式版</a> ·
  <a href="https://github.com/KBDZequalsCK/YepMusicPlayer">GitHub 仓库</a>
</p>

## 项目简介

YepMusicPlayer 使用 Vue 2 和 Electron 构建，在 YesPlayMusic 0.4.11 的基础上继续开发。项目保留网易云音乐播放能力，并增加多平台账号与数据源扩展：目前已接入 QQ 音乐的扫码登录、公开内容浏览（未登录也可浏览 QQ 首页、发现、搜索和公开歌单详情）、多类型搜索与专辑/歌手详情、喜欢与歌单管理，并支持 QQ 音乐“看广告免费听”福利权益曲目播放——在手机 QQ 音乐看完广告领取权益后，本播放器即可听原本付费的歌曲。

两个平台尽量使用**同一套界面与操作逻辑**：歌单页、搜索页、歌曲行版式（序号/悬停播放/正在播放小喇叭、封面、标题歌手、专辑、时长、红心/更多）共用同一套组件与布局，切换平台时外观与交互保持一致。

## 主要功能

- **QQ 音乐“看广告免费听”福利权益播放（真机实测卖点）**：在手机 QQ 音乐 App 看完“看广告免费听”福利广告、领取免费听权益后，本播放器登录同一 QQ 账号即可播放原本需要付费的曲目（广告在官方手机 App 观看，权益由 QQ 音乐官方账号体系提供；具体可听曲目范围与时长以 QQ 音乐官方福利规则为准）
- 网易云音乐扫码登录、搜索、歌单、专辑、歌手、MV 和音乐云盘；登录后支持喜欢/取消喜欢、收藏到自建歌单、新建歌单、编辑歌单名称与简介、删除歌单、从本人歌单中删歌
- QQ 音乐扫码登录与平台切换；未登录也可浏览 QQ 首页、发现、搜索与公开歌单详情（数据严格独立于网易云，不跨平台混用）
  - 搜索支持「艺人 / 专辑 / 歌曲 / 歌单」分区；点击列表中的专辑名或歌手名可进入 QQ 专辑详情页、QQ 歌手详情页
  - 登录后支持单曲喜欢、收藏到自建歌单、新建歌单、编辑歌单名称与简介、删除歌单、从本人歌单中删歌；搜索支持“加载更多”分页
- 网易云与 QQ 歌曲列表版式与交互一致：序号/悬停播放/正在播放小喇叭、封面点击进专辑、行内喜欢按钮、“下一首播放 / 加入当前播放列表 / 添加到歌单”右键菜单；歌单页“歌单内搜索”框常驻显示；底部播放栏提供当前曲喜欢与添加到歌单按钮（播放队列按平台严格隔离，不跨平台混播；队列页支持移除单曲与清空后续曲目）
- 歌词（QQ 曲目在有翻译数据时同步显示歌词翻译）、私人 FM、每日推荐和 Last.fm Scrobble
- 音质跟随“设置 → 音质”：网易云按设置请求；QQ 按档位请求 128k（M500）/320k（M800）/无损 FLAC（F000），当前档位不可用时会自动降级到可用的音质
- 浅色与深色外观、自定义快捷键和全局快捷键
- macOS 菜单栏、Touch Bar，Windows 和 Linux 托盘支持
- Web、macOS、Windows 和 Linux 构建

### QQ 音乐“看广告免费听”怎么用

1. 在本播放器切换到 QQ 音乐并扫码登录你的 QQ 账号。
2. 在手机 QQ 音乐 App 找到“看广告免费听”福利入口，看完广告领取免费听权益。
3. 回到本播放器播放原本付费的歌曲即可直接收听，无需在本机重复看广告；若个别曲目仍提示无音源，说明该曲不在当前官方免费听权益范围内或权益已到期。

## 技术栈

- Vue 2、Vue Router、Vuex
- Electron 13、electron-builder
- NeteaseCloudMusicApi
- Node.js 14 或 16、Yarn 1

## 本地开发

克隆仓库后安装依赖，并创建本地环境变量文件：

```sh
git clone https://github.com/KBDZequalsCK/YepMusicPlayer.git
cd YepMusicPlayer
yarn install
cp .env.example .env
```

启动 Electron 开发版：

```sh
yarn electron:serve
```

开发版会启动本地页面服务，并从该服务加载界面。修改代码后可通过开发服务器的重新编译查看效果。

启动纯网页开发版：

```sh
yarn serve
```

如需单独启动本地网易云 API：

```sh
yarn netease_api:run
```

## 构建

构建网页版本：

```sh
yarn build
```

构建当前平台的桌面安装包：

```sh
yarn electron:build
```

构建 macOS 安装包：

```sh
yarn electron:build-mac
```

构建 Windows 安装版（NSIS）和免安装便携版：

```sh
yarn electron:build-win
```

桌面构建结果位于 `dist_electron/`（Windows 下生成 `dist_electron/*Setup*.exe` 安装版和 `dist_electron/*.exe` 便携版），网页构建结果位于 `dist/`。macOS 默认只构建 Intel x64（`vue.config.js` 中 `arch: ['x64']`），需要 arm64 / universal 时在 `arch` 中加回即可。其中 `dist_electron/mac/YepMusicPlayer.app` 为本机长期保留的 x64 可运行应用（`/Applications/YepMusicPlayer.app` 替身指向它），清理产物文件时不要删除它或 `dist_electron/mac/` 目录。

在 Windows 上使用 Node 22 构建时，webpack 4 需要设置环境变量 `NODE_OPTIONS=--openssl-legacy-provider`（Node 14/16 不需要）。搜索结果播放方式为**双击曲目**（网易云列表也可鼠标悬停点序号处的播放按钮）：未登录状态下网易云与 QQ 的非 VIP 免费曲目均可直接播放；VIP/付费曲目需扫码登录对应平台（QQ 会员曲另需会员权限）后播放。Windows 桌面版使用自定义标题栏和系统托盘；可在“设置 → 关闭主面板时”选择询问、退出或最小化到托盘。Touch Bar 仅在 macOS 上提供，Windows 下使用系统媒体控制与托盘控制。

## 应用图标

主图标的可编辑源文件为 `build/icons/icon.svg`，菜单栏托盘图标源文件为 `build/icons/menu.svg`。单音符造型基于 Material Symbols Rounded 修改，许可信息见 `build/icons/MATERIAL_SYMBOLS_LICENSE.txt`。

图标按 macOS 标准图标网格绘制：1024×1024 画布内白色圆角块占 824×824（四边留白 100px，圆角半径 185），与系统自带图标、网易云音乐、QQ 音乐等在同一尺寸。改动时不要把圆角块撑到画布边缘，否则在启动台 / 程序坞里会比其他应用明显偏大。

修改主图标并生成 `build/icons/icon.png` 后，可重新生成桌面平台图标：

```sh
yarn electron:buildicon
```

## 测试

项目测试使用 Node.js 内置测试运行器，需要 Node.js 18 或更高版本：

```sh
node --experimental-vm-modules --test tests/*.test.mjs
```

## 原项目与许可

本项目基于 YesPlayMusic 开发，感谢原项目作者及贡献者。原项目的版权声明保留在 `LICENSE` 中。

代码按照 [MIT License](LICENSE) 分发。音乐服务及相关内容的权利归各自平台与权利人所有，请遵守相应平台的使用条款。
