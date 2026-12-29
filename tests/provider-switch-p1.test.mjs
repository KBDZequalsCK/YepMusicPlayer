import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function synthetic(context, values) {
  return new vm.SyntheticModule(
    Object.keys(values),
    function () {
      for (const [key, value] of Object.entries(values)) {
        this.setExport(key, value);
      }
    },
    { context }
  );
}

const QQ_LOGGED_IN = {
  id: 'qq',
  name: 'QQ音乐',
  available: true,
  loggedIn: true,
  state: 'logged_in',
};
const NETEASE = {
  id: 'netease',
  name: '网易云音乐',
  available: true,
  loggedIn: true,
};

function queuePlayer(events = []) {
  return {
    playing: true,
    _list: [1, 2],
    _shuffledList: [2, 1],
    _playNextList: [3],
    _currentTrack: { id: 1 },
    _current: 1,
    _shuffledCurrent: 1,
    _progress: 20,
    isPersonalFM: true,
    personalFMTrack: { id: 9 },
    _personalFMNextTrack: { id: 10 },
    resetCount: 0,
    resetForSourceSwitch() {
      this.resetCount += 1;
      events.push('reset');
      this.playing = false;
      this._list = [];
      this._shuffledList = [];
      this._playNextList = [];
      this._currentTrack = {};
      this._current = 0;
      this._shuffledCurrent = 0;
      this._progress = 0;
      this.isPersonalFM = false;
      this.personalFMTrack = { id: 0 };
      this._personalFMNextTrack = { id: 0 };
    },
  };
}

async function loadSwitch({
  active = 'netease',
  statuses = [NETEASE, QQ_LOGGED_IN],
  confirm = true,
  getStatuses,
  activate,
  player,
} = {}) {
  const events = [];
  const targetPlayer = player || queuePlayer(events);
  const store = {
    state: { data: { activeSource: active }, player: targetPlayer },
    commit(type, payload) {
      events.push(`commit:${payload.value}`);
      this.state.data[payload.key] = payload.value;
    },
    dispatch(type, text) {
      events.push(`toast:${text}`);
    },
  };
  const router = {
    push(route) {
      events.push(`route:${route}`);
      return Promise.resolve();
    },
  };
  const facade = {
    async getProviderActive() {
      return { ok: true, data: { activeSource: active } };
    },
    getProviderStatuses: getStatuses || (async () => statuses),
    activateProvider:
      activate ||
      (async source => {
        events.push(`activate:${source}`);
        return { ok: true, data: { activeSource: source } };
      }),
  };
  const context = vm.createContext({
    console,
    window: {
      confirm(message) {
        events.push(`confirm:${message}`);
        return confirm;
      },
    },
  });
  const module = new vm.SourceTextModule(
    await readFile(
      new URL('../src/services/music/switch.js', import.meta.url),
      'utf8'
    ),
    { context, identifier: 'switch.js' }
  );
  const modules = {
    '@/store': synthetic(context, { default: store }),
    '@/router': synthetic(context, { default: router }),
    './index': synthetic(context, facade),
  };
  await module.link(specifier => modules[specifier]);
  await module.evaluate();
  return {
    switchProvider: module.namespace.switchProvider,
    events,
    player: targetPlayer,
    store,
  };
}

test('同 source no-op，不读 health、不确认、不清队列', async () => {
  let healthCalls = 0;
  const env = await loadSwitch({
    active: 'qq',
    getStatuses: async () => {
      healthCalls += 1;
      return [NETEASE, QQ_LOGGED_IN];
    },
  });
  const snapshot = { ...env.player };
  const result = await env.switchProvider('qq');
  assert.equal(result.noop, true);
  assert.equal(healthCalls, 0);
  assert.deepEqual(env.events, []);
  assert.deepEqual(env.player, snapshot);
});

test('disabled/load_failed 预检失败逐字段保持原队列', async () => {
  for (const reason of ['disabled', 'load_failed']) {
    const env = await loadSwitch({
      statuses: [NETEASE, { ...QQ_LOGGED_IN, available: false, reason }],
    });
    const snapshot = { ...env.player };
    const result = await env.switchProvider('qq');
    assert.equal(result.reason, 'unavailable');
    assert.deepEqual(env.player, snapshot);
    assert.equal(env.store.state.data.activeSource, 'netease');
    assert.deepEqual(env.events, ['toast:平台暂不可用，已停留在当前平台']);
  }
});

test('用户取消与 busy 防连点均无播放副作用', async () => {
  const cancelled = await loadSwitch({ confirm: false });
  const snapshot = { ...cancelled.player };
  assert.equal((await cancelled.switchProvider('qq')).reason, 'cancelled');
  assert.deepEqual(cancelled.player, snapshot);
  assert.equal(cancelled.events.length, 1);
  assert.match(cancelled.events[0], /^confirm:/);

  const pending = deferred();
  const busyEnv = await loadSwitch({
    confirm: false,
    getStatuses: () => pending.promise,
  });
  const first = busyEnv.switchProvider('qq');
  assert.equal((await busyEnv.switchProvider('qq')).reason, 'busy');
  pending.resolve([NETEASE, QQ_LOGGED_IN]);
  assert.equal((await first).reason, 'cancelled');
  assert.equal(busyEnv.player.resetCount, 0);
});

test('正常切换先 reset 后 activate，成功才写 mirror 并进 library', async () => {
  const activation = deferred();
  const activateCalled = deferred();
  const env = await loadSwitch({
    activate: source => {
      env.events.push(`activate:${source}`);
      activateCalled.resolve();
      return activation.promise;
    },
  });
  const switching = env.switchProvider('qq');
  await activateCalled.promise;
  assert.deepEqual(env.events.slice(0, 3), [
    'confirm:切换到 QQ音乐 将暂停当前播放并清空播放队列，是否继续？',
    'reset',
    'activate:qq',
  ]);
  assert.equal(env.player.resetCount, 1);
  assert.equal(env.store.state.data.activeSource, 'netease');
  activation.resolve({ ok: true, data: { activeSource: 'qq' } });
  const result = await switching;
  assert.equal(result.ok, true);
  assert.equal(result.route, '/library');
  assert.equal(env.store.state.data.activeSource, 'qq');
  assert.deepEqual(env.events.slice(3), [
    'commit:qq',
    'route:/library',
    'toast:已切换到 QQ音乐',
  ]);
});

test('QQ 未登录与过期切到 QQ 首页免登录浏览公开内容，不回退网易云也不登出原平台', async () => {
  const cases = [
    {
      state: 'logged_out',
      route: '/',
      message:
        'QQ音乐当前可免登录浏览公开内容，账号与网易云不互通；原平台登录状态已保留',
    },
    {
      state: 'expired',
      route: '/',
      message:
        'QQ音乐登录已过期，当前可免登录浏览 QQ 公开内容；原平台登录状态已保留',
    },
  ];
  for (const item of cases) {
    const env = await loadSwitch({
      statuses: [
        NETEASE,
        { ...QQ_LOGGED_IN, loggedIn: false, state: item.state },
      ],
    });
    const result = await env.switchProvider('qq');
    assert.equal(result.route, item.route);
    assert.equal(result.needsLogin, false);
    assert.equal(env.events.at(-2), `route:${item.route}`);
    assert.equal(env.events.at(-1), `toast:${item.message}`);
    assert.equal(env.store.state.data.activeSource, 'qq');
    assert.equal(
      env.events.some(event => event.includes('logout')),
      false
    );
  }
});

test('切回已登录网易云直接复用原会话，不进入登录页', async () => {
  const env = await loadSwitch({ active: 'qq' });
  const result = await env.switchProvider('netease');
  assert.equal(result.route, '/library');
  assert.equal(result.needsLogin, false);
  assert.equal(env.store.state.data.activeSource, 'netease');
  assert.equal(env.events.includes('route:/library'), true);
  assert.equal(
    env.events.some(event => event.includes('/login/')),
    false
  );
});

test('切回未登录网易云直接给扫码恢复页并保留 QQ 会话', async () => {
  const env = await loadSwitch({
    active: 'qq',
    statuses: [{ ...NETEASE, loggedIn: false }, QQ_LOGGED_IN],
  });
  const result = await env.switchProvider('netease');
  assert.equal(result.route, '/login/account?from=switch');
  assert.equal(result.needsLogin, true);
  assert.equal(env.store.state.data.activeSource, 'netease');
  assert.equal(env.events.at(-2), 'route:/login/account?from=switch');
  assert.equal(
    env.events.at(-1),
    'toast:网易云音乐与QQ音乐账号不互通，请扫码登录；原平台登录状态已保留'
  );
  assert.equal(
    env.events.some(event => event.includes('logout')),
    false
  );
});

test('activate 失败留原 active、不跳路由并承认队列已清', async () => {
  const env = await loadSwitch({
    activate: async source => {
      env.events.push(`activate:${source}`);
      return { ok: false, error: { code: 'PROVIDER_UNAVAILABLE' } };
    },
  });
  const result = await env.switchProvider('qq');
  assert.equal(result.reason, 'activate_failed');
  assert.equal(env.player.resetCount, 1);
  assert.equal(env.store.state.data.activeSource, 'netease');
  assert.equal(
    env.events.some(event => event.startsWith('route:')),
    false
  );
  assert.equal(
    env.events.some(event => event.startsWith('commit:')),
    false
  );
  assert.equal(env.events.at(-1), 'toast:切换失败，播放队列已清空');
});

function track(id = 1) {
  return {
    id,
    name: `track-${id}`,
    dt: 1000,
    ar: [{ name: 'artist' }],
    al: { name: 'album', picUrl: '' },
  };
}

async function loadPlayer(handlers = {}) {
  const api = {
    getTrackDetail: async () => ({ songs: [track()] }),
    getTrackSource: async () => null,
    getMP3: async () => ({
      data: [{ url: 'https://music.example/1.mp3', freeTrialInfo: null }],
    }),
    personalFM: () => new Promise(() => {}),
    getPlaylistDetail: async () => ({ playlist: { trackIds: [] }, songs: [] }),
    ...handlers,
  };
  const storage = new Map([['playerCurrentTrackTime', '42']]);
  const localStorage = {
    getItem: key => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  const mediaSession = {
    metadata: { title: 'old' },
    playbackState: 'playing',
    positions: [],
    actions: {},
    setActionHandler(name, handler) {
      this.actions[name] = handler;
    },
    setPositionState(value) {
      this.positions.push(value);
    },
  };
  const window = {
    MediaMetadata: class MediaMetadata {
      constructor(value) {
        Object.assign(this, value);
      }
    },
  };
  const document = { title: 'old' };
  const intervals = [];
  const store = {
    state: {
      liked: { songs: [] },
      lastfm: {},
      settings: {
        automaticallyCacheSongs: false,
        enableUnblockNeteaseMusic: false,
        enableOsdlyricsSupport: false,
        enableDiscordRichPresence: false,
      },
    },
    commit() {},
    dispatch: (type, payload) =>
      handlers.dispatch ? handlers.dispatch(type, payload) : undefined,
  };
  class Howl {
    static instances = [];
    constructor(options) {
      this.options = options;
      this.playCalls = 0;
      this.position = 0;
      Howl.instances.push(this);
    }
    on() {}
    once() {}
    play() {
      this.playCalls += 1;
    }
    stop() {}
    unload() {}
    fade() {}
    pause() {}
    seek(value) {
      if (value !== undefined) this.position = Number(value);
      return this.position;
    }
    playing() {
      return false;
    }
  }
  const Howler = {
    unloadCalls: 0,
    unload() {
      this.unloadCalls += 1;
    },
  };
  const context = vm.createContext({
    console: { log() {}, debug() {}, warn() {}, error: console.error },
    process: { env: { IS_ELECTRON: false } },
    window,
    document,
    navigator: { mediaSession },
    localStorage,
    setInterval: callback => {
      intervals.push(callback);
      return intervals.length;
    },
    setTimeout,
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
    Blob,
  });
  const modules = {
    '@/api/album': synthetic(context, {
      getAlbum: async () => ({ songs: [] }),
    }),
    '@/api/artist': synthetic(context, {
      getArtist: async () => ({ hotSongs: [] }),
    }),
    '@/api/lastfm': synthetic(context, {
      trackScrobble() {},
      trackUpdateNowPlaying() {},
    }),
    '@/api/others': synthetic(context, {
      fmTrash() {},
      personalFM: (...args) => api.personalFM(...args),
    }),
    '@/api/playlist': synthetic(context, {
      getPlaylistDetail: (...args) => api.getPlaylistDetail(...args),
      intelligencePlaylist: async () => ({ data: [] }),
    }),
    '@/api/track': synthetic(context, {
      getLyric: async () => ({}),
      getMP3: (...args) => api.getMP3(...args),
      getTrackDetail: (...args) => api.getTrackDetail(...args),
      scrobble: async () => ({}),
    }),
    '@/store': synthetic(context, { default: store }),
    '@/utils/auth': synthetic(context, {
      isAccountLoggedIn: handlers.isAccountLoggedIn || (() => true),
    }),
    '@/utils/imageUrl': synthetic(context, {
      normalizeImageUrl: value => value,
    }),
    '@/services/music/remote': synthetic(context, {
      invokeProvider: (...args) =>
        handlers.invokeProvider
          ? handlers.invokeProvider(...args)
          : Promise.resolve({ ok: false }),
    }),
    '@/utils/db': synthetic(context, {
      cacheTrackSource() {},
      getTrackSource: (...args) => api.getTrackSource(...args),
    }),
    '@/utils/platform': synthetic(context, {
      isCreateMpris: false,
      isCreateTray: false,
      isMac: handlers.isMac ?? false,
    }),
    howler: synthetic(context, { Howl, Howler }),
    'lodash/shuffle': synthetic(context, { default: list => list }),
    '@/utils/base64': synthetic(context, { decode: value => value }),
  };
  const module = new vm.SourceTextModule(
    await readFile(new URL('../src/utils/Player.js', import.meta.url), 'utf8'),
    { context, identifier: 'Player.js' }
  );
  await module.link(specifier => modules[specifier]);
  await module.evaluate();
  const player = new module.namespace.default();
  return { player, Howl, Howler, storage, mediaSession, document, intervals };
}

test('QQ queue advances through QQ tracks without Netease detail requests', async () => {
  let neteaseDetailCalls = 0;
  const env = await loadPlayer({
    getTrackDetail: async () => {
      neteaseDetailCalls += 1;
      return { songs: [track()] };
    },
  });
  const played = [];
  env.player._replaceCurrentTrackAudio = async item => {
    played.push(item.id);
    return true;
  };
  const queue = [
    { id: 'qq-a', source: 'qq', dt: 1000 },
    { id: 'qq-b', source: 'qq', dt: 1000 },
    { id: 'qq-c', source: 'qq', dt: 1000 },
  ];
  await env.player.playQQTrack(queue[1], queue, 'qq-playlist');
  assert.equal(env.player.currentTrack.id, 'qq-b');
  assert.deepEqual(env.player.list, ['qq-a', 'qq-b', 'qq-c']);
  await env.player.playNextTrack();
  assert.equal(env.player.currentTrack.id, 'qq-c');
  await env.player.playPrevTrack();
  assert.equal(env.player.currentTrack.id, 'qq-b');
  assert.deepEqual(played, ['qq-b', 'qq-c', 'qq-b']);
  assert.equal(neteaseDetailCalls, 0);
});

test('QQ previous skips an unavailable previous track in the previous direction', async () => {
  const env = await loadPlayer();
  const queue = ['qq-a', 'qq-b', 'qq-c'].map(id => ({
    ...track(id),
    source: 'qq',
  }));
  const played = [];
  env.player._qqQueue = queue;
  env.player._qqCurrent = 2;
  env.player._current = 2;
  env.player._currentTrack = queue[2];
  env.player._getAudioSource = async item =>
    item.id === 'qq-a' ? 'audio-url' : null;
  env.player._playAudioSource = source => {
    played.push(source);
    return true;
  };
  await env.player.playPrevTrack();
  assert.equal(env.player.currentTrack.id, 'qq-a');
  assert.deepEqual(played, ['audio-url']);
});

test('seek clamps time and synchronizes local progress plus MediaSession position', async () => {
  const env = await loadPlayer();
  let position = 0;
  env.player._currentTrack = { id: 1, dt: 100000, ar: [], al: {} };
  env.player._howler = {
    seek(value) {
      if (value !== undefined) position = value;
      return position;
    },
  };
  env.player.seek(500);
  assert.equal(position, 99);
  assert.equal(env.player.progress, 99);
  assert.equal(env.storage.get('playerCurrentTrackTime'), '99');
  assert.equal(env.mediaSession.positions.length, 0);
  env.player.seek(-4);
  assert.equal(position, 0);
  assert.equal(env.mediaSession.positions.length, 0);
});

test('macOS project seek publishes one position without periodic updates', async () => {
  const env = await loadPlayer({ isMac: true });
  let position = 0;
  env.player._currentTrack = { id: 1, dt: 100000, ar: [], al: {} };
  env.player._howler = {
    seek(value) {
      if (value !== undefined) position = value;
      return position;
    },
  };
  env.player.seek(42);
  assert.equal(position, 42);
  assert.equal(env.mediaSession.positions.length, 1);
  assert.equal(env.mediaSession.positions[0].position, 42);
});

test('macOS pause keeps one Touch Bar anchor while MediaSession follows the fade', async () => {
  const env = await loadPlayer({ isMac: true });
  let position = 12;
  let playing = false;
  let onPlay;
  let onFade;
  const bridgeStates = [];
  env.player._currentTrack = { ...track(1), dt: 100000 };
  env.player._publishTouchBarPlayerState = (
    anchor = null,
    bridgePlaying = env.player.playing,
    action = 'state'
  ) => {
    bridgeStates.push({
      position: anchor === null ? position : anchor,
      playing: bridgePlaying,
      action,
    });
  };
  env.player._howler = {
    seek(value) {
      if (value !== undefined) position = Number(value);
      return position;
    },
    playing: () => playing,
    play() {
      playing = true;
    },
    pause() {
      playing = false;
    },
    fade() {},
    once(event, callback) {
      if (event === 'play') onPlay = callback;
      if (event === 'fade') onFade = callback;
    },
  };

  env.player.play();
  assert.equal(env.mediaSession.playbackState, 'playing');
  assert.equal(env.mediaSession.positions.at(-1).position, 12);

  position = 12.2;
  onPlay();
  assert.equal(env.player.playing, true);
  assert.equal(env.mediaSession.positions.at(-1).position, 12.2);
  assert.deepEqual(bridgeStates.at(-1), {
    position: 12.2,
    playing: true,
    action: 'state',
  });

  env.player.pause();
  assert.equal(env.mediaSession.playbackState, 'paused');
  assert.equal(env.mediaSession.positions.at(-1).position, 12.2);
  assert.deepEqual(bridgeStates.at(-1), {
    position: 12.2,
    playing: false,
    action: 'pause',
  });
  const pauseBridgeWrites = bridgeStates.length;

  position = 12.4;
  onFade();
  assert.equal(env.player.playing, false);
  assert.equal(playing, false);
  assert.equal(env.mediaSession.positions.at(-1).position, 12.4);
  assert.equal(bridgeStates.length, pauseBridgeWrites);
  assert.deepEqual(bridgeStates.at(-1), {
    position: 12.2,
    playing: false,
    action: 'pause',
  });
});

test('macOS progress timer does not publish periodic clock anchors', async () => {
  const env = await loadPlayer({ isMac: true });
  let bridgeWrites = 0;
  env.player._howler = { seek: () => 17 };
  env.player._playing = true;
  env.player._publishTouchBarPlayerState = () => {
    bridgeWrites += 1;
  };

  assert.equal(env.intervals.length, 1);
  env.intervals[0]();
  assert.equal(env.player.progress, 17);
  assert.equal(bridgeWrites, 0);
  assert.equal(env.mediaSession.positions.length, 0);
});

test('rapid pause then play cancels the stale fade callback', async () => {
  const env = await loadPlayer({ isMac: true });
  let position = 40;
  let playing = true;
  let onFade;
  let pauseCalls = 0;
  const fades = [];
  env.player._currentTrack = { ...track(1), dt: 100000 };
  env.player._playing = true;
  env.player._howler = {
    seek: () => position,
    playing: () => playing,
    volume: () => 0.6,
    play() {
      throw new Error('a fading Howler must resume without a new play request');
    },
    pause() {
      pauseCalls += 1;
      playing = false;
    },
    fade(...args) {
      fades.push(args);
    },
    once(event, callback) {
      if (event === 'fade') onFade = callback;
    },
  };

  env.player.pause();
  assert.equal(env.mediaSession.playbackState, 'paused');
  assert.equal(env.player._pausePending, true);

  env.player.play();
  assert.equal(env.mediaSession.playbackState, 'playing');
  assert.equal(env.player._pausePending, false);
  assert.deepEqual(fades.at(-1), [0.6, 1, 80]);

  position = 40.1;
  onFade();
  assert.equal(pauseCalls, 0);
  assert.equal(playing, true);
  assert.equal(env.player.playing, true);
  assert.equal(env.mediaSession.playbackState, 'playing');
});

test('system-originated MediaSession seek is still reflected back once', async () => {
  const env = await loadPlayer({ isMac: true });
  let position = 0;
  env.player._currentTrack = { id: 1, dt: 100000, ar: [], al: {} };
  env.player._howler = {
    seek(value) {
      if (value !== undefined) position = value;
      return position;
    },
  };
  env.player._initMediaSession();
  env.mediaSession.actions.seekto({ seekTime: 42 });
  assert.equal(position, 42);
  assert.equal(env.mediaSession.positions.length, 1);
  assert.equal(env.mediaSession.positions[0].position, 42);
});

test('macOS startup restore publishes the bridge only after applying the saved position', async () => {
  const env = await loadPlayer({ isMac: true });
  const pending = deferred();
  let restoredPosition = null;
  let publishedPosition = null;
  let publishedAction = null;
  let bridgeWrites = 0;
  env.player._enabled = true;
  env.player._currentTrack = { ...track(1), dt: 100000 };
  env.player._replaceCurrentTrack = () => pending.promise;
  env.player._initMediaSession = () => {};
  env.player._setIntervals = () => {};
  env.player.seek = value => {
    restoredPosition = value;
  };
  env.player._publishTouchBarPlayerState = (position, playing, action) => {
    publishedPosition = position;
    publishedAction = action;
    bridgeWrites += 1;
  };

  env.player._init();
  assert.equal(env.player._restorePending, true);
  assert.equal(restoredPosition, null);
  assert.equal(bridgeWrites, 0);

  pending.resolve(true);
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
  assert.equal(env.player._restorePending, false);
  assert.equal(restoredPosition, 42);
  assert.equal(publishedPosition, 42);
  assert.equal(publishedAction, 'restore');
  assert.equal(bridgeWrites, 1);
});

test('macOS announces each new track at position zero, ignoring old Howler time', async () => {
  const env = await loadPlayer({ isMac: true });
  env.player._currentTrack = { ...track(2), dt: 200000 };
  env.player._howler = { seek: () => 66 };
  env.player._updateMediaSessionMetaData(env.player.currentTrack);
  assert.equal(env.mediaSession.positions.length, 1);
  assert.equal(env.mediaSession.positions[0].duration, 200);
  assert.equal(env.mediaSession.positions[0].position, 0);
});

test('QQ 播放成功后发布系统元数据，封面保持 QQ 原图且标题艺人提供匹配线索', async () => {
  const env = await loadPlayer({
    invokeProvider: async (source, action, params) => {
      assert.equal(source, 'qq');
      assert.equal(action, 'track.playUrl');
      assert.equal(params.id, 'qq-mid');
      return { ok: true, data: { url: 'https://audio.example/track.m4a' } };
    },
  });
  const qqTrack = {
    id: 'qq-mid',
    source: 'qq',
    name: '歌曲短名',
    metadataTitle: '歌曲完整名 (专辑版)',
    metadataArtists: ['艺人名 (Artist)'],
    ar: [{ name: '艺人名' }],
    al: {
      name: '专辑名',
      picUrl: 'https://y.gtimg.cn/music/photo_new/cover.jpg',
    },
    dt: 123000,
  };
  assert.equal(
    await env.player._getAudioSourceFromQQ(qqTrack),
    'https://audio.example/track.m4a'
  );
  assert.equal(env.mediaSession.metadata.title, '歌曲完整名 (专辑版)');
  assert.equal(env.mediaSession.metadata.artist, '艺人名 (Artist)');
  assert.equal(env.mediaSession.metadata.artwork[0].type, 'image/jpeg');
  assert.equal(
    env.mediaSession.metadata.artwork[0].src,
    'https://y.gtimg.cn/music/photo_new/cover.jpg'
  );
});

test('reset 同步不可抛，stop/unload 并清空队列/FM/进度/媒体状态', async () => {
  const { player, Howler, storage, mediaSession, document } =
    await loadPlayer();
  const calls = [];
  player._howler = {
    stop: () => calls.push('stop'),
    unload: () => calls.push('unload'),
  };
  Object.assign(player, {
    _list: [1],
    _shuffledList: [1],
    _playNextList: [2],
    _currentTrack: track(),
    _current: 1,
    _shuffledCurrent: 1,
    _progress: 12,
    _isPersonalFM: true,
    _personalFMTrack: track(9),
    _personalFMNextTrack: track(10),
    _personalFMLoading: true,
    _personalFMNextLoading: true,
    _playing: true,
    _enabled: true,
  });
  const epoch = player._playbackEpoch;
  assert.doesNotThrow(() => player.resetForSourceSwitch());
  assert.equal(player._playbackEpoch, epoch + 1);
  assert.deepEqual(calls, ['stop', 'unload']);
  assert.equal(Howler.unloadCalls, 1);
  assert.equal(player._howler, null);
  assert.deepEqual([...player._list], []);
  assert.deepEqual([...player._shuffledList], []);
  assert.deepEqual([...player._playNextList], []);
  assert.deepEqual({ ...player._currentTrack }, {});
  assert.equal(player._current, 0);
  assert.equal(player._shuffledCurrent, 0);
  assert.equal(player._progress, 0);
  assert.equal(player._isPersonalFM, false);
  assert.deepEqual({ ...player._personalFMTrack }, { id: 0 });
  assert.deepEqual({ ...player._personalFMNextTrack }, { id: 0 });
  assert.equal(player._personalFMLoading, false);
  assert.equal(player._personalFMNextLoading, false);
  assert.equal(player._playing, false);
  assert.equal(player._enabled, false);
  assert.equal(storage.has('playerCurrentTrackTime'), false);
  assert.equal(mediaSession.metadata, null);
  assert.equal(mediaSession.playbackState, 'none');
  assert.equal(document.title, 'YepMusicPlayer');
});

test('迟到 getTrackDetail 被 epoch 丢弃，不写 track、不创建 Howl', async () => {
  const detail = deferred();
  const { player, Howl } = await loadPlayer({
    getTrackDetail: () => detail.promise,
  });
  const replacing = player._replaceCurrentTrack(1);
  player.resetForSourceSwitch();
  detail.resolve({ songs: [track()] });
  assert.equal(await replacing, false);
  assert.deepEqual({ ...player._currentTrack }, {});
  assert.equal(Howl.instances.length, 0);
});

test('迟到 getAudioSource 被 epoch 丢弃，不重建 Howl/不起播', async () => {
  const source = deferred();
  const sourceCalled = deferred();
  const { player, Howl } = await loadPlayer({
    getMP3: () => {
      sourceCalled.resolve();
      return source.promise;
    },
  });
  const current = track();
  player._currentTrack = current;
  const replacing = player._replaceCurrentTrackAudio(current, true, false);
  await sourceCalled.promise;
  player.resetForSourceSwitch();
  source.resolve({
    data: [{ url: 'https://music.example/late.mp3', freeTrialInfo: null }],
  });
  assert.equal(await replacing, false);
  assert.equal(Howl.instances.length, 0);
  assert.equal(player._howler, null);
});

test('迟到 FM 与歌单 Promise 均不能恢复队列或起播', async () => {
  const fm = deferred();
  const fmCalled = deferred();
  let fmCalls = 0;
  let detailCalls = 0;
  const playlist = deferred();
  const { player, Howl } = await loadPlayer({
    personalFM: () => {
      fmCalls += 1;
      if (fmCalls === 1) return new Promise(() => {});
      fmCalled.resolve();
      return fm.promise;
    },
    getTrackDetail: () => {
      detailCalls += 1;
      return Promise.resolve({ songs: [track()] });
    },
    getPlaylistDetail: () => playlist.promise,
  });
  player._personalFMNextTrack = null;
  const nextFM = player.playNextFMTrack();
  await fmCalled.promise;
  player.playPlaylistByID(1);
  player.resetForSourceSwitch();
  fm.resolve({ data: [track(9), track(10)] });
  playlist.resolve({ playlist: { trackIds: [{ id: 1 }] } });
  assert.equal(await nextFM, false);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual({ ...player._personalFMTrack }, { id: 0 });
  assert.deepEqual([...player._list], []);
  assert.equal(detailCalls, 0);
  assert.equal(Howl.instances.length, 0);
});

test('网易云 replacePlaylist 不会被上一首 QQ 曲目来源劫持进空 QQ 队列', async () => {
  const played = [];
  const env = await loadPlayer({
    isAccountLoggedIn: () => false,
    getTrackDetail: async id => ({
      songs: [
        {
          id: Number(id),
          name: 'NCM-' + id,
          dt: 100000,
          ar: [{ name: '歌手' }],
          al: { id: '1', name: '专辑', picUrl: '' },
        },
      ],
    }),
    getMP3: async id => ({
      data: [
        {
          url: 'http://m.test/song-' + id + '.mp3',
          br: 320000,
          freeTrialInfo: null,
        },
      ],
    }),
  });
  // 模拟此前停留在一首 QQ 曲目且 QQ 队列已空的状态
  env.player._currentTrack = { id: 'qqOld', source: 'qq', name: '旧QQ' };
  env.player._qqQueue = [];
  env.player._qqCurrent = 0;
  env.player._playAudioSource = src => {
    played.push(src);
    return true;
  };

  env.player.replacePlaylist([101, 102], 0, 'artist', 102);
  for (let i = 0; i < 4; i += 1) await new Promise(r => setImmediate(r));

  assert.equal(env.player.currentTrack.id, 102);
  assert.notEqual(env.player.currentTrack.source, 'qq');
  assert.equal(env.player.isQQQueue, false);
  assert.deepEqual(played, ['https://m.test/song-102.mp3']);
});

test('网易云游客统一走 getMP3(/song/url) 而非失效 outer/url，跳过试听片段', async () => {
  const mp3Calls = [];
  const env = await loadPlayer({
    isAccountLoggedIn: () => false,
    getMP3: async id => {
      mp3Calls.push(id);
      if (id === 11) {
        return {
          data: [
            {
              url: 'http://m.test/trial.mp3',
              br: 128000,
              freeTrialInfo: { start: 0, end: 45 },
            },
          ],
        };
      }
      return {
        data: [
          { url: 'http://m.test/full.mp3', br: 320000, freeTrialInfo: null },
        ],
      };
    },
  });
  const guestTrack = { id: 11, name: '游客曲', dt: 100000, ar: [], al: {} };
  assert.equal(await env.player._getAudioSourceFromNetease(guestTrack), null);
  guestTrack.id = 22;
  assert.equal(
    await env.player._getAudioSourceFromNetease(guestTrack),
    'https://m.test/full.mp3'
  );
  assert.deepEqual(mp3Calls, [11, 22]);
});

test('QQ 用户双击无音源曲目只给一次明确提示且不自动连环跳下一首', async () => {
  const toasts = [];
  let skips = 0;
  const env = await loadPlayer({
    invokeProvider: async () => ({
      ok: false,
      error: { code: 'NO_PLAY_URL', message: 'no url' },
    }),
    dispatch: (type, payload) => {
      if (type === 'showToast') toasts.push(payload);
    },
  });
  env.player._playNextTrack = () => {
    skips += 1;
    return true;
  };
  const vipTrack = {
    id: 'vip1',
    source: 'qq',
    name: 'VIP测试曲',
    pay: { playRequired: true },
    dt: 10000,
    ar: [{ name: '歌手' }],
    al: { id: '', name: '', picUrl: '' },
  };
  const queue = [vipTrack, { ...vipTrack, id: 'vip2', name: 'VIP第二首' }];
  await env.player.playQQTrack(vipTrack, queue, 0);
  for (let i = 0; i < 4; i += 1) await new Promise(r => setImmediate(r));

  assert.equal(skips, 0);
  assert.equal(toasts.length, 1);
  assert.ok(toasts[0].includes('VIP测试曲') && toasts[0].includes('登录'));
  assert.equal(env.player.playing, false);
});
