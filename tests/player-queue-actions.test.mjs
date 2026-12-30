import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { createPlayerProxy } from '../src/utils/playerProxy.js';

const plain = value => JSON.parse(JSON.stringify(value));

function synthetic(context, exportsObject) {
  return new vm.SyntheticModule(
    Object.keys(exportsObject),
    function () {
      for (const [key, value] of Object.entries(exportsObject)) {
        this.setExport(key, value);
      }
    },
    { context }
  );
}

async function loadPlayer(handlers = {}) {
  const storage = new Map([
    ['playerCurrentTrackTime', '0'],
    ...(handlers.initialStorage || []),
  ]);
  const localStorage = {
    getItem: key => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  const mediaSession = {
    metadata: null,
    playbackState: 'none',
    setActionHandler() {},
    setPositionState() {},
  };
  const sentIpc = [];
  const toasts = [];
  const dispatched = [];
  const window = {
    MediaMetadata: class MediaMetadata {
      constructor(value) {
        Object.assign(this, value);
      }
    },
    addEventListener() {},
    removeEventListener() {},
    require: () => ({
      ipcRenderer: {
        send: (channel, payload) => sentIpc.push({ channel, payload }),
        on() {},
      },
    }),
  };
  const document = {
    title: '',
    addEventListener() {},
    removeEventListener() {},
  };
  const store = {
    state: {
      liked: {
        songs: [101],
        qqSongs: ['likedM'],
        songsWithDetails: [],
        ...(handlers.liked || {}),
      },
      lastfm: {},
      settings: {
        automaticallyCacheSongs: false,
        enableUnblockNeteaseMusic: false,
        enableOsdlyricsSupport: false,
        enableDiscordRichPresence: false,
        outputDevice: '',
      },
      data: { activeSource: 'netease' },
    },
    commit() {},
    dispatch(type, payload) {
      dispatched.push({ type, payload });
      if (type === 'showToast') toasts.push(payload);
      if (handlers.dispatch) return handlers.dispatch(type, payload);
      return Promise.resolve({ ok: true, data: { likedIds: payload } });
    },
  };
  class Howl {
    constructor() {
      this._src = '';
      this._sounds = [];
    }
    on() {}
    once() {}
    play() {}
    stop() {}
    unload() {}
    fade() {}
    pause() {}
    volume() {}
    rate() {}
    seek() {
      return 0;
    }
    playing() {
      return false;
    }
  }
  const Howler = { unload() {} };
  const context = vm.createContext({
    console: { log() {}, debug() {}, warn() {}, error() {} },
    process: { env: { IS_ELECTRON: true } },
    window,
    document,
    navigator: { mediaSession },
    localStorage,
    setInterval: () => 1,
    clearInterval() {},
    setTimeout: () => 1,
    clearTimeout() {},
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
      personalFM: () => new Promise(() => {}),
    }),
    '@/api/playlist': synthetic(context, {
      getPlaylistDetail: async () => ({ playlist: { trackIds: [] } }),
      intelligencePlaylist: async () => ({ data: [] }),
    }),
    '@/api/track': synthetic(context, {
      getLyric: async () => ({}),
      getMP3: async () => ({
        data: [{ url: 'https://music.example/a.mp3', freeTrialInfo: null }],
      }),
      getTrackDetail: async id => ({
        songs: [
          { id: Number(id), name: `NCM-${id}`, ar: [{ name: '歌手' }], al: {} },
        ],
      }),
      scrobble: async () => ({}),
    }),
    '@/store': synthetic(context, { default: store }),
    '@/utils/imageUrl': synthetic(context, {
      normalizeImageUrl: value => value,
    }),
    '@/services/music/remote': synthetic(context, {
      invokeProvider: async (source, action, params) => {
        if (handlers.invokeProvider) {
          return handlers.invokeProvider(source, action, params);
        }
        return {
          ok: false,
          error: { code: 'NO_PLAY_URL' },
        };
      },
    }),
    '@/utils/db': synthetic(context, {
      cacheTrackSource() {},
      getTrackSource: async () => null,
    }),
    '@/utils/platform': synthetic(context, {
      isCreateMpris: false,
      isCreateTray: true,
      isMac: false,
    }),
    howler: synthetic(context, { Howl, Howler }),
    'lodash/shuffle': synthetic(context, { default: list => [...list] }),
    '@/utils/base64': synthetic(context, { decode: value => value }),
  };
  const module = new vm.SourceTextModule(
    await readFile(new URL('../src/utils/Player.js', import.meta.url), 'utf8'),
    { context, identifier: 'Player.js' }
  );
  await module.link(specifier => {
    if (!modules[specifier]) throw new Error(`未知 Player 依赖 ${specifier}`);
    return modules[specifier];
  });
  await module.evaluate();
  const rawPlayer = new module.namespace.default();
  const player = createPlayerProxy(rawPlayer);
  player._replaceCurrentTrackAudio = () => Promise.resolve(true);
  player._replaceCurrentTrack = id => {
    player._currentTrack = {
      id: Number(id),
      name: `NCM-${id}`,
      ar: [{ name: '歌手' }],
      al: {},
    };
    return Promise.resolve(true);
  };
  return { player, storage, store, sentIpc, toasts, dispatched };
}

function qqTrack(id, name = `QQ-${id}`) {
  return {
    id,
    uid: `qq:${id}`,
    source: 'qq',
    name,
    ar: [{ id: 'a1', name: 'QQ歌手' }],
    al: { picUrl: '' },
    dt: 200000,
  };
}

function setupNeteaseQueue(player, ids = [101, 102, 103]) {
  player._list = [...ids];
  player._current = 0;
  player._currentTrack = {
    id: ids[0],
    name: `NCM-${ids[0]}`,
    ar: [{ name: '歌手' }],
    al: {},
  };
  player._enabled = true;
}

function setupQQQueue(
  player,
  tracks = [qqTrack('q1'), qqTrack('q2'), qqTrack('q3')]
) {
  player._qqQueue = [...tracks];
  player._qqCurrent = 0;
  player._list = tracks.map(t => t.id);
  player._current = 0;
  player._currentTrack = tracks[0];
  player._enabled = true;
}

test('网易云加入当前播放列表：追加到 _list 末尾且不打断当前播放、立即持久化', async () => {
  const { player, storage } = await loadPlayer();
  setupNeteaseQueue(player, [101, 102, 103]);
  const result = player.addTrackToQueue(104);
  assert.equal(result, true);
  assert.deepEqual(plain(player._list), [101, 102, 103, 104]);
  assert.equal(player.currentTrack.id, 101, '追加不应切歌');
  const saved = JSON.parse(storage.get('player'));
  assert.deepEqual(plain(saved._list), [101, 102, 103, 104]);

  assert.doesNotThrow(() => player.appendTrack(105));
  assert.deepEqual(plain(player._list), [101, 102, 103, 104, 105]);
});

test('网易云下一首播放：写入 _playNextList 立即持久化并可被下一首消费', async () => {
  const { player, storage } = await loadPlayer();
  setupNeteaseQueue(player, [101, 102]);
  assert.equal(player.addTrackToPlayNext(109), true);
  assert.deepEqual(plain(player.playNextList), [109]);
  assert.deepEqual(plain(JSON.parse(storage.get('player'))._playNextList), [
    109,
  ]);

  await player.playNextTrack();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(player.currentTrack.id, 109);
  assert.deepEqual(plain(player.playNextList), []);
});

test('QQ 队列移除：删掉指定曲目并修正 _qqCurrent 与 _list，正在播放的曲目不可删', async () => {
  const { player, storage } = await loadPlayer();
  setupQQQueue(player);
  assert.equal(player.removeQQTrackFromQueue(2), true);
  assert.deepEqual(plain(player._qqQueue.map(t => t.id)), ['q1', 'q2']);
  assert.deepEqual(plain(player._list), ['q1', 'q2']);
  assert.equal(player.currentTrack.id, 'q1', '删除不应切歌');
  const saved = JSON.parse(storage.get('player'));
  assert.deepEqual(plain(saved._qqQueue.map(t => t.id)), ['q1', 'q2']);

  // 正在播放的那首不可移除
  assert.equal(player.removeQQTrackFromQueue(0), false);
  assert.equal(player._qqQueue.length, 2);

  // 删除当前曲之前的条目要同步下移 _qqCurrent
  player._qqCurrent = 1;
  player._current = 1;
  assert.equal(player.removeQQTrackFromQueue(0), true);
  assert.equal(player._qqCurrent, 0);
  assert.deepEqual(plain(player._list), ['q2']);

  // 越界与非 QQ 队列都必须拒绝
  assert.equal(player.removeQQTrackFromQueue(99), false);
  assert.equal(player.removeQQTrackFromQueue(-1), false);
});

test('QQ 音质按 localStorage 的 musicQuality 传档，且方法内不引用 store（避免启动 TDZ 白屏）', async () => {
  const seen = [];
  const { player } = await loadPlayer({
    initialStorage: [['settings', JSON.stringify({ musicQuality: 'flac' })]],
    invokeProvider: async (source, action, params) => {
      if (action === 'track.playUrl') seen.push(params);
      return { ok: true, data: { url: 'https://example.com/a.mp3' } };
    },
  });
  const result = await player._getAudioSourceFromQQ(
    {
      id: 'q1',
      mediaMid: 'm1',
      source: 'qq',
      name: '测试',
      ar: [{ name: '歌手' }],
      al: { name: '专辑' },
    },
    player._playbackEpoch
  );
  assert.equal(result, 'https://example.com/a.mp3');
  assert.equal(seen[0].quality, 'flac');

  // 默认（localStorage 无 settings）→ 跟随网易云默认 320000 → higher
  const calls2 = [];
  const second = await loadPlayer({
    invokeProvider: async (source, action, params) => {
      if (action === 'track.playUrl') calls2.push(params);
      return { ok: true, data: { url: 'https://example.com/b.mp3' } };
    },
  });
  await second.player._getAudioSourceFromQQ(
    {
      id: 'q1',
      mediaMid: 'm1',
      source: 'qq',
      name: '测试',
      ar: [{ name: '歌手' }],
      al: { name: '专辑' },
    },
    second.player._playbackEpoch
  );
  assert.equal(calls2[0].quality, 'higher');

  const methodCode = player._getAudioSourceFromQQ
    .toString()
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(
    methodCode,
    /\bstore\b/,
    '_getAudioSourceFromQQ 的代码不能引用 store（启动期间 store 尚未初始化）'
  );
});

test('QQ 队列清空后续：只保留当前曲及其之前的部分', async () => {
  const { player, storage } = await loadPlayer();
  setupQQQueue(player);
  player._qqCurrent = 1;
  player._current = 1;
  assert.equal(player.clearQQQueueAfterCurrent(), true);
  assert.deepEqual(plain(player._qqQueue.map(t => t.id)), ['q1', 'q2']);
  assert.deepEqual(plain(player._list), ['q1', 'q2']);
  assert.equal(player.currentTrack.id, 'q1');
  const saved = JSON.parse(storage.get('player'));
  assert.equal(saved._qqQueue.length, 2);

  // 已经没有后续曲目时无需再清
  assert.equal(player.clearQQQueueAfterCurrent(), false);
});

test('QQ 加入当前播放列表：追加进 _qqQueue 与 _list、不打断当前曲且持久化', async () => {
  const { player, storage } = await loadPlayer();
  setupQQQueue(player);
  const extra = qqTrack('qExtra');
  assert.equal(player.addTrackToQueue(extra), true);
  assert.equal(player._qqQueue.length, 4);
  assert.equal(player._qqQueue[3].id, 'qExtra');
  assert.deepEqual(
    player._list,
    player._qqQueue.map(t => t.id)
  );
  assert.equal(player.currentTrack.id, 'q1');
  const saved = JSON.parse(storage.get('player'));
  assert.equal(saved._qqQueue.length, 4);
});

test('QQ 下一首播放：直接插入 _qqQueue 下一位，playNextTrack 能真正播到（不依赖失效的 _playNextList）', async () => {
  const { player } = await loadPlayer();
  setupQQQueue(player, [qqTrack('q1'), qqTrack('q2'), qqTrack('q3')]);
  const inserted = qqTrack('qNext');
  assert.equal(player.addTrackToPlayNext(inserted, false), true);
  assert.deepEqual(plain(player.qqQueue.map(t => t.id)), [
    'q1',
    'qNext',
    'q2',
    'q3',
  ]);
  assert.equal(
    player.playNextList.length,
    0,
    'QQ 队列不应塞进网易云 _playNextList'
  );
  assert.equal(player.currentTrack.id, 'q1');

  await player.playNextTrack();
  assert.equal(player.currentTrack.id, 'qNext');

  // playNow=true 立即插播（即使单曲循环也不卡在旧曲）
  player.repeatMode = 'one';
  const immediate = qqTrack('qImmediate');
  assert.equal(player.addTrackToPlayNext(immediate, true), true);
  assert.equal(player.currentTrack.id, 'qImmediate');
});

test('跨平台混播红线：当前队列与待加曲目来源不同时拒绝并提示、不污染任何队列', async () => {
  const { player, toasts } = await loadPlayer();
  setupNeteaseQueue(player, [101, 102]);
  assert.equal(player.addTrackToQueue(qqTrack('qq1')), false);
  assert.equal(player.addTrackToPlayNext(qqTrack('qq1'), false), false);
  assert.deepEqual(plain(player._list), [101, 102]);
  assert.equal(player.qqQueue.length, 0);

  const qqEnv = await loadPlayer();
  setupQQQueue(qqEnv.player, [qqTrack('qqA'), qqTrack('qqB')]);
  assert.equal(qqEnv.player.addTrackToQueue(102), false);
  assert.equal(qqEnv.player.addTrackToPlayNext(102, false), false);
  assert.equal(qqEnv.player.qqQueue.length, 2);
  assert.ok(toasts.length >= 2, '拒绝混播必须给出 toast 提示');
  assert.ok(qqEnv.toasts.length >= 2);
});

test('空队列时加入当前播放列表：建立对应来源队列并起播，不处于无音源的假播放态', async () => {
  const { player } = await loadPlayer();
  player._list = [];
  player._qqQueue = [];
  player._currentTrack = { id: 0 };
  player._enabled = false;
  assert.equal(player.addTrackToQueue(qqTrack('onlyQQ')), true);
  assert.equal(player.currentTrack.id, 'onlyQQ');
  assert.equal(player.qqQueue.length, 1);
  assert.equal(player.enabled, true);
});

test('QQ 当前曲的 isCurrentTrackLiked 与原生同步读取 qqSongs 而非网易云 songs', async () => {
  const { player, store, sentIpc } = await loadPlayer();
  store.state.liked.qqSongs = ['qLiked'];
  store.state.liked.songs = [];
  player._currentTrack = qqTrack('qLiked');
  assert.equal(player.isCurrentTrackLiked, true);

  sentIpc.length = 0;
  player.sendSelfToIpcMain();
  const playerMsg = sentIpc.find(m => m.channel === 'player');
  assert.ok(playerMsg);
  assert.equal(playerMsg.payload.likedCurrentTrack, true);

  // 网易云列表里塞同名字符串不会把非喜欢 QQ 曲误判为喜欢
  store.state.liked.qqSongs = [];
  store.state.liked.songs = ['qOther'];
  player._currentTrack = qqTrack('qOther');
  assert.equal(player.isCurrentTrackLiked, false);
});

test('QQ 付费曲无音源提示包含手机看广告领“免费听”权益路径', async () => {
  const { player, toasts } = await loadPlayer();
  player._getAudioSource = async () => null;
  const track = qqTrack('vipAdTrack', '会员曲目X');
  track.pay = { month: 1, trackPrice: 0, playRequired: true };
  await Object.getPrototypeOf(player)._replaceCurrentTrackAudio.call(
    player,
    track,
    true,
    false,
    'none'
  );
  assert.ok(
    toasts.some(
      t => String(t).includes('免费听') && String(t).includes('广告')
    ),
    `提示应包含手机看广告领免费听权益路径，实际：${toasts.join(' | ')}`
  );
});

test('QQ 重启恢复当前曲立即同步喜欢状态：暂停态(_enabled=false)与恢复播放态都同步派发且不重复', async () => {
  const restoredTrack = {
    id: 'qqRestartMid',
    uid: 'qq:qqRestartMid',
    source: 'qq',
    name: '重启喜欢曲',
    ar: [{ id: 'a1', name: '歌手' }],
    al: { picUrl: '' },
  };
  const makeSaved = enabled =>
    JSON.stringify({
      _currentTrack: restoredTrack,
      _qqQueue: [restoredTrack],
      _current: 0,
      _qqCurrent: 0,
      _list: [restoredTrack.id],
      _enabled: enabled,
      _volume: 0.8,
    });

  for (const enabled of [false, true]) {
    const { dispatched } = await loadPlayer({
      initialStorage: [['player', makeSaved(enabled)]],
    });
    await Promise.resolve();
    await Promise.resolve();
    const calls = dispatched.filter(d => d.type === 'checkQQLikedTracks');
    assert.equal(
      calls.length,
      1,
      `_enabled=${enabled} 启动构造同步阶段应只派发 1 次当前曲喜欢查询，实际 ${calls.length}`
    );
    assert.deepEqual(plain(calls[0].payload), ['qqRestartMid']);
  }
});

test('QQ 切歌/队列换曲立即同步新曲喜欢状态；网易云当前曲喜欢列表为空时触发 fetchLikedSongs、已有时不重复', async () => {
  const { player, dispatched } = await loadPlayer();
  dispatched.length = 0;
  const q = qqTrack('qNextSwitch');
  player.playQQTrack(q, [q]);
  const qCalls = dispatched.filter(d => d.type === 'checkQQLikedTracks');
  assert.equal(qCalls.length, 1, 'playQQTrack 应立即派发新曲喜欢查询');
  assert.deepEqual(plain(qCalls[0].payload), ['qNextSwitch']);

  // 队列换曲（_playQQQueueIndex）
  dispatched.length = 0;
  player._qqQueue = [q, qqTrack('qSecond')];
  player._playQQQueueIndex(1, false);
  const q2Calls = dispatched.filter(d => d.type === 'checkQQLikedTracks');
  assert.equal(q2Calls.length, 1);
  assert.deepEqual(plain(q2Calls[0].payload), ['qSecond']);

  // 网易云当前曲：liked.songs 空 -> 触发 fetchLikedSongs（在途去重）；已加载则不重复拉
  const ncmEnv = await loadPlayer({
    dispatch: type =>
      type === 'fetchLikedSongs' ? new Promise(() => {}) : undefined,
  });
  ncmEnv.store.state.liked.songs = [];
  ncmEnv.dispatched.length = 0;
  ncmEnv.player._currentTrack = {
    id: 5555,
    name: 'N曲',
    ar: [{ name: 'a' }],
    al: {},
  };
  ncmEnv.player._list = [5555];
  callRealAudio(ncmEnv.player, ncmEnv.player.currentTrack);
  assert.equal(
    ncmEnv.dispatched.filter(d => d.type === 'fetchLikedSongs').length,
    1,
    'liked.songs 为空时应立即派发 fetchLikedSongs'
  );
  // 在途未完成时再次换曲不重复并发拉全表
  callRealAudio(ncmEnv.player, { id: 6666, name: 'N2' });
  assert.equal(
    ncmEnv.dispatched.filter(d => d.type === 'fetchLikedSongs').length,
    1,
    'fetchLikedSongs 在途期间不应重复并发拉取'
  );

  const loadedEnv = await loadPlayer({ liked: { songs: [111] } });
  loadedEnv.dispatched.length = 0;
  callRealAudio(loadedEnv.player, { id: 6666, name: 'N2' });
  assert.equal(
    loadedEnv.dispatched.filter(d => d.type === 'fetchLikedSongs').length,
    0,
    'liked.songs 已有数据时不重复拉全表'
  );
});

function callRealAudio(player, track) {
  return Object.getPrototypeOf(player)._replaceCurrentTrackAudio.call(
    player,
    track,
    false,
    false
  );
}

test('模块循环依赖 TDZ 安全：模拟真实 store 模块未完成 export default 前 new Player() 不抛 TDZ 且在随后微任务完成喜欢同步', async () => {
  const dispatched = [];
  const context = vm.createContext({
    console: { log() {}, debug() {}, warn() {}, error() {} },
    process: { env: { IS_ELECTRON: false } },
    window: { MediaMetadata: class {} },
    document: { title: '', addEventListener() {}, removeEventListener() {} },
    navigator: { mediaSession: { setActionHandler() {} } },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setInterval: () => 1,
    clearInterval() {},
    setTimeout: () => 1,
    clearTimeout() {},
  });
  const storeState = {
    liked: { songs: [], qqSongs: [] },
    settings: {
      automaticallyCacheSongs: false,
      enableUnblockNeteaseMusic: false,
      enableOsdlyricsSupport: false,
      enableDiscordRichPresence: false,
    },
    lastfm: {},
  };
  context.globalDispatched = dispatched;
  context.storeState = storeState;

  const playerSource = await readFile(
    new URL('../src/utils/Player.js', import.meta.url),
    'utf8'
  );
  const storeSource = `
    import Player from './Player.js';
    const s = {
      state: storeState,
      commit() {},
      dispatch(type, payload) {
        globalDispatched.push({ type, payload });
        return Promise.resolve({ ok: true, data: {} });
      },
    };
    globalConstructedCount += 1;
    new Player();
    export default s;
  `;
  context.globalConstructedCount = 0;

  const playerModule = new vm.SourceTextModule(playerSource, {
    context,
    identifier: 'Player-cycle.js',
  });
  const storeModule = new vm.SourceTextModule(storeSource, {
    context,
    identifier: 'store-cycle.js',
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
      personalFM: () => new Promise(() => {}),
    }),
    '@/api/playlist': synthetic(context, {
      getPlaylistDetail: async () => ({ playlist: { trackIds: [] } }),
      intelligencePlaylist: async () => ({ data: [] }),
    }),
    '@/api/track': synthetic(context, {
      getLyric: async () => ({}),
      getMP3: async () => ({ data: [] }),
      getTrackDetail: async () => ({ songs: [] }),
      scrobble: async () => ({}),
    }),
    '@/utils/imageUrl': synthetic(context, { normalizeImageUrl: v => v }),
    '@/services/music/remote': synthetic(context, {
      invokeProvider: async () => ({ ok: false }),
    }),
    '@/utils/db': synthetic(context, {
      cacheTrackSource() {},
      getTrackSource: async () => null,
    }),
    '@/utils/platform': synthetic(context, {
      isCreateMpris: false,
      isCreateTray: false,
      isMac: false,
    }),
    howler: synthetic(context, {
      Howl: class {
        on() {}
        play() {}
        seek() {}
        volume() {}
      },
      Howler: { unload() {} },
    }),
    'lodash/shuffle': synthetic(context, { default: l => [...l] }),
    '@/utils/base64': synthetic(context, { decode: v => v }),
  };

  const linkCb = specifier => {
    if (specifier === './Player.js') return playerModule;
    if (specifier === '@/store') return storeModule;
    if (modules[specifier]) return modules[specifier];
    throw new Error('unexpected cycle import ' + specifier);
  };
  await playerModule.link(linkCb);

  // store 模块在 export default 赋值前实例化 Player —— 若 _init 同步触碰 import 的 store 将抛 TDZ ReferenceError
  await storeModule.evaluate();
  assert.equal(
    context.globalConstructedCount,
    1,
    '循环图内应已构造 1 个 Player 实例'
  );
  await Promise.resolve();
  await Promise.resolve();
  const syncCalls = dispatched.filter(
    d => d.type === 'checkQQLikedTracks' || d.type === 'fetchLikedSongs'
  );
  assert.ok(
    syncCalls.length >= 1,
    '模块求值完成后的微任务里应完成喜欢状态同步派发'
  );
});
