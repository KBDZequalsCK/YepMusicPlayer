/* global __static */
import path from 'path';
import { app, nativeImage, Tray, Menu, nativeTheme } from 'electron';

function getTrayIconTheme(store) {
  const trayIconTheme = store.get('settings.trayIconTheme');
  if (trayIconTheme === 'light' || trayIconTheme === 'dark') {
    return trayIconTheme;
  }

  return nativeTheme.shouldUseDarkColors ? 'light' : 'dark';
}

function createMenuIcon(filename, iconTheme) {
  const image = nativeImage.createFromPath(
    path.join(__static, `img/icons/${filename}.png`)
  );

  if (iconTheme === 'dark') return image;

  const bitmap = image.toBitmap();
  for (let offset = 0; offset < bitmap.length; offset += 4) {
    // NativeImage bitmaps use premultiplied alpha, so white RGB values
    // must match the pixel's alpha value to preserve antialiased edges.
    const alpha = bitmap[offset + 3];
    bitmap[offset] = alpha;
    bitmap[offset + 1] = alpha;
    bitmap[offset + 2] = alpha;
  }

  return nativeImage.createFromBitmap(bitmap, image.getSize());
}

function createTrayIcon() {
  const image = nativeImage
    .createFromPath(path.join(__static, 'img/icons/menu-dark@88.png'))
    .resize({
      height: 20,
      width: 20,
    });

  image.setTemplateImage(true);
  return image;
}

function createMenuTemplate(win, store) {
  const iconTheme = getTrayIconTheme(store);

  return [
    {
      label: '播放',
      icon: createMenuIcon('play', iconTheme),
      click: () => {
        win.webContents.send('play');
      },
      id: 'play',
    },
    {
      label: '暂停',
      icon: createMenuIcon('pause', iconTheme),
      click: () => {
        win.webContents.send('play');
      },
      id: 'pause',
      visible: false,
    },
    {
      label: '上一首',
      icon: createMenuIcon('left', iconTheme),
      accelerator: 'CmdOrCtrl+Left',
      click: () => {
        win.webContents.send('previous');
      },
    },
    {
      label: '下一首',
      icon: createMenuIcon('right', iconTheme),
      accelerator: 'CmdOrCtrl+Right',
      click: () => {
        win.webContents.send('next');
      },
    },
    {
      label: '循环播放',
      icon: createMenuIcon('repeat', iconTheme),
      accelerator: 'Alt+R',
      click: () => {
        win.webContents.send('repeat');
      },
    },
    {
      label: '加入喜欢',
      icon: createMenuIcon('like', iconTheme),
      accelerator: 'CmdOrCtrl+L',
      click: () => {
        win.webContents.send('like');
      },
      id: 'like',
    },
    {
      label: '取消喜欢',
      icon: createMenuIcon('unlike', iconTheme),
      accelerator: 'CmdOrCtrl+L',
      click: () => {
        win.webContents.send('like');
      },
      id: 'unlike',
      visible: false,
    },
    {
      label: '退出',
      icon: createMenuIcon('exit', iconTheme),
      accelerator: 'CmdOrCtrl+W',
      click: () => {
        app.exit();
      },
    },
  ];
}

class YPMTrayImpl {
  constructor(tray, win, emitter, store) {
    this.tray = tray;
    this.win = win;
    this.emitter = emitter;
    this.store = store;
    this.template = createMenuTemplate(win, store);
    this.contextMenu = Menu.buildFromTemplate(this.template);

    this.isPlaying = false;
    this.curDisplayPlaying = false;

    this.isLiked = false;
    this.curDisplayLiked = false;

    this.handleEvents();
  }

  handleEvents() {
    this.tray.on('click', () => {
      this.win.show();
    });

    this.tray.on('right-click', () => {
      if (this.isPlaying !== this.curDisplayPlaying) {
        this.curDisplayPlaying = this.isPlaying;
        this.contextMenu.getMenuItemById('play').visible = !this.isPlaying;
        this.contextMenu.getMenuItemById('pause').visible = this.isPlaying;
      }

      if (this.isLiked !== this.curDisplayLiked) {
        this.curDisplayLiked = this.isLiked;
        this.contextMenu.getMenuItemById('like').visible = !this.isLiked;
        this.contextMenu.getMenuItemById('unlike').visible = this.isLiked;
      }

      this.tray.popUpContextMenu(this.contextMenu);
    });

    this.emitter.on('updateTooltip', title => this.tray.setToolTip(title));
    this.emitter.on(
      'updatePlayState',
      isPlaying => (this.isPlaying = isPlaying)
    );
    this.emitter.on('updateLikeState', isLiked => (this.isLiked = isLiked));
    this.emitter.on('updateIcon', () => {
      this.updateIcon();
    });
  }

  updateIcon() {
    this.tray.setImage(createTrayIcon());
  }
}

export function createTray(win, eventEmitter, store) {
  const tray = new Tray(createTrayIcon());
  tray.setToolTip('YepMusicPlayer');

  return new YPMTrayImpl(tray, win, eventEmitter, store);
}
