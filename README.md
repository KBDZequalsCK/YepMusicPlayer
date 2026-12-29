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

YepMusicPlayer 使用 Vue 2 和 Electron 构建，在 YesPlayMusic 0.4.11 的基础上继续开发。项目保留网易云音乐播放能力，并增加多平台账号与数据源扩展，目前已接入 QQ 音乐的扫码登录与公开内容浏览（未登录也可浏览 QQ 首页、发现、搜索和公开歌单详情）。

## 主要功能

- 网易云音乐扫码登录、搜索、歌单、专辑、歌手、MV 和音乐云盘
- QQ 音乐扫码登录、平台切换；未登录也可浏览 QQ 首页、发现、搜索与公开歌单详情（数据严格独立于网易云，不跨平台混用）
- 播放队列、歌词、私人 FM、每日推荐和 Last.fm Scrobble
- 浅色与深色外观、自定义快捷键和全局快捷键
- macOS 菜单栏、Touch Bar，Windows 和 Linux 托盘支持
- Web、macOS、Windows 和 Linux 构建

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

桌面构建结果位于 `dist_electron/`（Windows 下生成 `dist_electron/*Setup*.exe` 安装版和 `dist_electron/*.exe` 便携版），网页构建结果位于 `dist/`。

在 Windows 上使用 Node 22 构建时，webpack 4 需要设置环境变量 `NODE_OPTIONS=--openssl-legacy-provider`（Node 14/16 不需要）。搜索结果播放方式为**双击曲目**（网易云列表也可鼠标悬停点序号处的播放按钮）：未登录状态下网易云与 QQ 的非 VIP 免费曲目均可直接播放；VIP/付费曲目需扫码登录对应平台（QQ 会员曲另需会员权限）后播放。Windows 桌面版使用自定义标题栏和系统托盘；可在“设置 → 关闭主面板时”选择询问、退出或最小化到托盘。Touch Bar 仅在 macOS 上提供，Windows 下使用系统媒体控制与托盘控制。

## 应用图标

主图标的可编辑源文件为 `build/icons/icon.svg`，菜单栏托盘图标源文件为 `build/icons/menu.svg`。单音符造型基于 Material Symbols Rounded 修改，许可信息见 `build/icons/MATERIAL_SYMBOLS_LICENSE.txt`。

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
