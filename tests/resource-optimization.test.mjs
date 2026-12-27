import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

async function loadModule(source, identifier, linker) {
  const module = new vm.SourceTextModule(source, {
    context: linker.context,
    identifier,
  });
  await module.link(linker.link);
  await module.evaluate();
  return module;
}

const proxySource = await readFile(
  new URL('../src/utils/playerProxy.js', import.meta.url),
  'utf8'
);
const proxyContext = vm.createContext({});
const proxyModule = await loadModule(proxySource, 'playerProxy.js', {
  context: proxyContext,
  link: () => {
    throw new Error('playerProxy.js should not import dependencies');
  },
});
const { createPlayerProxy } = proxyModule.namespace;

function createPlayer() {
  return {
    _progress: 0,
    _howler: null,
    saveCount: 0,
    ipcCount: 0,
    saveSelfToLocalStorage() {
      this.saveCount += 1;
    },
    sendSelfToIpcMain() {
      this.ipcCount += 1;
    },
  };
}

test('播放进度和 Howler 更新不重复保存整份播放器状态', () => {
  const target = createPlayer();
  const player = createPlayerProxy(target);
  const howler = { seek: () => 12 };

  player._progress = 12;
  player._progress = 13;
  player._howler = howler;

  assert.equal(target._progress, 13);
  assert.equal(target._howler, howler);
  assert.equal(target.saveCount, 0);
  assert.equal(target.ipcCount, 0);
});

test('普通播放状态与设置仍按原逻辑保存并同步 IPC', () => {
  const target = createPlayer();
  const player = createPlayerProxy(target);

  player._playing = true;
  player._volume = 0.5;

  assert.equal(target._playing, true);
  assert.equal(target._volume, 0.5);
  assert.equal(target.saveCount, 2);
  assert.equal(target.ipcCount, 2);
});

function createTimers() {
  let nextId = 0;
  const tasks = new Map();
  return {
    setInterval(fn, delay) {
      nextId += 1;
      tasks.set(nextId, { fn, delay });
      return nextId;
    },
    clearInterval(id) {
      tasks.delete(id);
    },
    get size() {
      return tasks.size;
    },
    get delays() {
      return Array.from(tasks.values(), task => task.delay);
    },
  };
}

async function loadLyricsComponent(timers, vibrant) {
  const source = await readFile(
    new URL('../src/views/lyrics.vue', import.meta.url),
    'utf8'
  );
  const script = source.match(/<script>([\s\S]*?)<\/script>/)[1];
  const document = {
    hidden: false,
    fullscreenElement: null,
    addEventListener() {},
    removeEventListener() {},
  };
  const context = vm.createContext({
    console,
    document,
    process: { env: { IS_ELECTRON: true } },
    window: { require: () => ({ ipcRenderer: { send() {} } }) },
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
  });
  const modules = new Map();
  const definitions = {
    vuex: ['mapState', 'mapMutations', 'mapActions'],
    'vue-slider-component': ['default'],
    '@/components/ContextMenu.vue': ['default'],
    '@/utils/common': ['formatTrackTime'],
    '@/api/track': ['getLyric', 'getCloudLyric'],
    '@/utils/lyrics': ['lyricParser', 'copyLyric', 'parseLyric'],
    '@/components/ButtonIcon.vue': ['default'],
    '@/components/AppImage.vue': ['default'],
    '@/utils/imageUrl': ['normalizeImageUrl'],
    'node-vibrant/dist/vibrant.worker.min.js': ['from'],
    color: ['default'],
    '@/utils/auth': ['isAccountLoggedIn'],
    '@/utils/playList': ['hasListSource', 'getListSourcePath'],
    '@/locale': ['default'],
    '@/services/music': ['invokeProvider'],
  };
  const empty = () => ({});
  const values = {
    mapState: empty,
    mapMutations: empty,
    mapActions: empty,
    normalizeImageUrl: () => 'cover-url',
    from: vibrant,
    default: {},
  };
  for (const [specifier, exports] of Object.entries(definitions)) {
    const module = new vm.SyntheticModule(
      exports,
      function () {
        for (const name of exports) {
          this.setExport(name, values[name] || empty);
        }
      },
      { context }
    );
    modules.set(specifier, module);
  }
  const module = await loadModule(script, 'lyrics.vue', {
    context,
    link: specifier => {
      if (!modules.has(specifier)) {
        throw new Error(`未知 mock 依赖：${specifier}`);
      }
      return modules.get(specifier);
    },
  });
  return { component: module.namespace.default, document };
}

function lyricsPage(component) {
  const data = component.data.call({
    formatTime: component.methods.formatTime,
  });
  const page = {
    ...data,
    showLyrics: false,
    settings: { showLyricsTime: true, lyricsBackground: true },
    currentTrack: { al: { picUrl: 'cover' } },
  };
  for (const name of [
    'formatTime',
    'setLyricsInterval',
    'initDate',
    'getCoverColor',
  ]) {
    page[name] = component.methods[name].bind(page);
  }
  return page;
}

test('歌词页反复切换只保留一个定时器，后台仍低频更新 Touch Bar', async () => {
  const timers = createTimers();
  const { component } = await loadLyricsComponent(timers, () => {});
  const page = lyricsPage(component);

  page.setLyricsInterval();
  assert.equal(timers.size, 1);
  assert.deepEqual(timers.delays, [250]);

  page.showLyrics = true;
  page.setLyricsInterval();
  page.setLyricsInterval();
  assert.equal(timers.size, 1);
  assert.deepEqual(timers.delays, [50]);

  page.showLyrics = false;
  page.setLyricsInterval();
  assert.equal(timers.size, 1);
  assert.deepEqual(timers.delays, [250]);
});

test('歌词时钟只在页面可见且启用秒数显示时运行', async () => {
  const timers = createTimers();
  const { component, document } = await loadLyricsComponent(timers, () => {});
  const page = lyricsPage(component);

  page.initDate();
  assert.equal(timers.size, 0);

  page.showLyrics = true;
  page.initDate();
  page.initDate();
  assert.equal(timers.size, 1);
  assert.deepEqual(timers.delays, [1000]);

  document.hidden = true;
  page.initDate();
  assert.equal(timers.size, 0);

  document.hidden = false;
  page.settings.showLyricsTime = false;
  page.initDate();
  assert.equal(timers.size, 0);
});

test('封面取色只在歌词页显示时启动', async () => {
  const timers = createTimers();
  let vibrantCalls = 0;
  const vibrant = () => {
    vibrantCalls += 1;
    return { getPalette: () => new Promise(() => {}) };
  };
  const { component } = await loadLyricsComponent(timers, vibrant);
  const page = lyricsPage(component);

  page.getCoverColor();
  assert.equal(vibrantCalls, 0);

  page.showLyrics = true;
  page.getCoverColor();
  assert.equal(vibrantCalls, 1);
});
