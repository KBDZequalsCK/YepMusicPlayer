import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const plain = value => JSON.parse(JSON.stringify(value));

function synthetic(context, exportsObject) {
  const names = Object.keys(exportsObject);
  return new vm.SyntheticModule(
    names,
    function () {
      for (const name of names) this.setExport(name, exportsObject[name]);
    },
    { context }
  );
}

async function loadStoreModule(relativePath, modulesBySpecifier, globals = {}) {
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} },
    setTimeout: () => 1,
    clearTimeout: () => {},
    ...globals,
  });
  const source = await readFile(
    new URL(`../src/store/${relativePath}`, import.meta.url),
    'utf8'
  );
  const module = new vm.SourceTextModule(source, {
    context,
    identifier: relativePath,
  });
  await module.link(specifier => {
    if (!modulesBySpecifier[specifier]) {
      throw new Error(`未预期的 actions 依赖：${specifier}`);
    }
    return synthetic(context, modulesBySpecifier[specifier]);
  });
  await module.evaluate();
  return module.namespace.default;
}

async function loadActions(handlers = {}, authState = {}) {
  const auth = {
    loggedIn: true,
    loose: true,
    ...authState,
  };
  const calls = { ncmLike: [], provider: [], likelist: [] };
  const modules = {
    '@/utils/auth': {
      isAccountLoggedIn: () => auth.loggedIn,
      isLooseLoggedIn: () => auth.loose,
    },
    '@/api/track': {
      likeATrack: async params => {
        calls.ncmLike.push(params);
        return 'ncmLikeResult' in handlers
          ? handlers.ncmLikeResult
          : { code: 200 };
      },
      getTrackDetail: async () => ({ songs: [] }),
    },
    '@/api/playlist': {
      getPlaylistDetail: async () => ({
        playlist: { trackIds: [] },
      }),
    },
    '@/api/user': {
      userPlaylist: async () => ({ playlist: [{ id: 1001 }] }),
      userPlayHistory: async () => ({}),
      userLikedSongsIDs: async arg => {
        calls.likelist.push(arg);
        return handlers.userLikedSongsIDs
          ? handlers.userLikedSongsIDs(arg)
          : { ids: [] };
      },
      likedAlbums: async () => ({}),
      likedArtists: async () => ({}),
      likedMVs: async () => ({}),
      cloudDisk: async () => ({}),
      userAccount: async () => ({}),
    },
    '@/services/music/remote': {
      invokeProvider: async (source, action, params) => {
        calls.provider.push({ source, action, params });
        if (handlers.provider) {
          return handlers.provider(source, action, params);
        }
        return { ok: true, data: {} };
      },
    },
  };
  const actions = await loadStoreModule('actions.js', modules);
  return { actions, calls, auth };
}

function makeCtx(actions, stateOverrides = {}) {
  const state = {
    liked: {
      songs: [],
      qqSongs: [],
      songsWithDetails: [],
      playlists: [],
    },
    data: {
      user: { userId: 42 },
      likedSongPlaylistID: 1001,
      loginMode: 'account',
    },
    modals: {
      addTrackToPlaylistModal: { show: false, selectedTrackID: 0 },
      addQQTrackToPlaylistModal: { show: false, selectedTrackID: '' },
      newPlaylistModal: { show: false, afterCreateAddTrackID: 0 },
    },
    toast: { show: false, text: '', timer: null },
    player: { currentTrack: { id: 0 } },
    ...stateOverrides,
  };
  const commits = [];
  const dispatched = [];
  const ctx = {
    state,
    commit(type, payload) {
      commits.push({ type, payload });
      if (type === 'updateLikedXXX') state.liked[payload.name] = payload.data;
      if (type === 'updateData') state.data[payload.key] = payload.value;
      if (type === 'updateToast') state.toast = { ...payload };
      if (type === 'updateModal') {
        state.modals[payload.modalName][payload.key] = payload.value;
      }
    },
    async dispatch(type, payload) {
      dispatched.push({ type, payload });
      if (typeof actions[type] === 'function')
        return actions[type](ctx, payload);
      return undefined;
    },
  };
  return { ctx, state, commits, dispatched };
}

test('网易云 likeATrack：响应非 200 或被拦截器吞成 undefined 时不得伪造红心成功', async () => {
  for (const badResult of [undefined, { code: 500, message: 'fail' }]) {
    const { actions, calls } = await loadActions({ ncmLikeResult: badResult });
    const { ctx, state, dispatched } = makeCtx(actions, {
      liked: { songs: [10], qqSongs: [], songsWithDetails: [], playlists: [] },
    });
    await actions.likeATrack(ctx, 20);
    assert.equal(calls.ncmLike.length, 1);
    assert.deepEqual(plain(calls.ncmLike[0]), { id: 20, like: true });
    assert.deepEqual(
      plain(state.liked.songs),
      [10],
      '失败响应不应把 20 加进喜欢'
    );
    assert.ok(
      dispatched.some(d => d.type === 'showToast'),
      '失败应给出提示'
    );
  }
});

test('网易云 likeATrack：code=200 成功不可变更新列表，取消喜欢移除且支持 await', async () => {
  const { actions, calls } = await loadActions({
    ncmLikeResult: { code: 200 },
  });
  const initialSongs = [10];
  const { ctx, state } = makeCtx(actions, {
    liked: { songs: initialSongs, qqSongs: ['m1'], playlists: [] },
  });
  const ret = await actions.likeATrack(ctx, 20);
  assert.ok(ret !== undefined || state.liked.songs.includes(20));
  assert.deepEqual(plain(state.liked.songs), [10, 20]);
  assert.notEqual(state.liked.songs, initialSongs, '不得原地 push 污染旧引用');
  assert.deepEqual(plain(state.liked.qqSongs), ['m1'], 'QQ 喜欢集合不受影响');

  await actions.likeATrack(ctx, 10);
  assert.deepEqual(plain(calls.ncmLike[1]), { id: 10, like: false });
  assert.deepEqual(plain(state.liked.songs), [20]);
});

test('网易云 likeATrack：未登录提示且不请求接口', async () => {
  const { actions, calls } = await loadActions({}, { loggedIn: false });
  const { ctx, dispatched } = makeCtx(actions);
  await actions.likeATrack(ctx, 20);
  assert.equal(calls.ncmLike.length, 0);
  assert.ok(
    dispatched.some(
      d => d.type === 'showToast' && String(d.payload).includes('网易云')
    )
  );
});

test('QQ likeQQTrack：喜欢/取消喜欢只改 qqSongs，不发网易云 /like，失败映射友好提示', async () => {
  let nextProviderResult = { ok: true, data: { id: 'qqM1', like: true } };
  const { actions, calls } = await loadActions({
    provider: async () => nextProviderResult,
  });
  const { ctx, state, dispatched } = makeCtx(actions, {
    liked: { songs: [777], qqSongs: ['oldM'], playlists: [] },
  });

  await actions.likeQQTrack(ctx, { id: 'qqM1', source: 'qq', name: '测试' });
  assert.deepEqual(plain(calls.provider[0]), {
    source: 'qq',
    action: 'track.like',
    params: { id: 'qqM1', like: true },
  });
  assert.deepEqual(plain(state.liked.qqSongs), ['oldM', 'qqM1']);
  assert.deepEqual(
    plain(state.liked.songs),
    [777],
    '绝不污染网易云 liked.songs'
  );
  assert.equal(calls.ncmLike.length, 0);
  assert.ok(dispatched.some(d => d.type === 'showToast'));

  nextProviderResult = { ok: true, data: { id: 'qqM1', like: false } };
  await actions.likeQQTrack(ctx, 'qqM1');
  assert.deepEqual(plain(state.liked.qqSongs), ['oldM']);

  nextProviderResult = {
    ok: false,
    error: { code: 'NOT_LOGGED_IN', message: 'QQ 尚未登录' },
  };
  const failRes = await actions.likeQQTrack(ctx, 'newSong');
  assert.equal(failRes.ok, false);
  assert.ok(!state.liked.qqSongs.includes('newSong'));
  assert.ok(
    dispatched.some(
      d => d.type === 'showToast' && String(d.payload).includes('QQ')
    )
  );
});

test('QQ checkQQLikedTracks：批量同步可见曲目喜欢状态，登出时清空 QQ 喜欢集合', async () => {
  const { actions } = await loadActions({
    provider: async (source, action, params) => {
      assert.equal(source, 'qq');
      assert.equal(action, 'track.likeStatus');
      assert.deepEqual(plain(params.ids), ['a', 'b']);
      return { ok: true, data: { likedIds: ['b'] } };
    },
  });
  const { ctx, state } = makeCtx(actions, {
    liked: { songs: [5], qqSongs: ['a', 'outside'], playlists: [] },
  });
  await actions.checkQQLikedTracks(ctx, ['a', 'b']);
  assert.ok(state.liked.qqSongs.includes('b'));
  assert.ok(!state.liked.qqSongs.includes('a'));
  assert.ok(state.liked.qqSongs.includes('outside'), '未查询范围的状态保留');

  const guestActions = (
    await loadActions({
      provider: async () => ({
        ok: false,
        error: { code: 'NOT_LOGGED_IN', message: '未登录' },
      }),
    })
  ).actions;
  await guestActions.checkQQLikedTracks(ctx, ['a', 'b']);
  assert.deepEqual(plain(state.liked.qqSongs), []);
});

test('toggleTrackLike / likeCurrentTrack：按当前曲目来源分流，QQ 当前曲绝不打网易云 /like', async () => {
  const { actions, calls } = await loadActions();
  const qqState = makeCtx(actions, {
    player: { currentTrack: { id: 'qqMidX', source: 'qq', name: 'QQ歌' } },
  });
  await actions.likeCurrentTrack(qqState.ctx);
  assert.equal(calls.ncmLike.length, 0);
  assert.equal(calls.provider.length, 1);
  assert.equal(calls.provider[0].action, 'track.like');
  assert.equal(calls.provider[0].params.id, 'qqMidX');

  const ncmState = makeCtx(actions, {
    player: { currentTrack: { id: 12345, name: '网易歌' } },
  });
  await actions.likeCurrentTrack(ncmState.ctx);
  assert.equal(calls.ncmLike.length, 1);
  assert.equal(calls.ncmLike[0].id, 12345);
  assert.equal(calls.provider.length, 1);

  const emptyState = makeCtx(actions, {
    player: { currentTrack: { id: 0 } },
  });
  await actions.likeCurrentTrack(emptyState.ctx);
  assert.equal(calls.ncmLike.length, 1);
  assert.equal(calls.provider.length, 1);
});

test('openAddTrackToPlaylist：QQ 曲目直接打开 QQ 歌单弹窗；网易云曲目未登录提示、已登录拉歌单后打开', async () => {
  const { actions } = await loadActions();
  // QQ 曲目即使未登录网易云也照常打开 QQ 弹窗
  const qqCtx = makeCtx(actions, {
    player: { currentTrack: { id: 'm9' } },
  });
  await actions.openAddTrackToPlaylist(qqCtx.ctx, {
    id: 'qqSongMid9',
    source: 'qq',
  });
  assert.equal(qqCtx.state.modals.addQQTrackToPlaylistModal.show, true);
  assert.equal(
    qqCtx.state.modals.addQQTrackToPlaylistModal.selectedTrackID,
    'qqSongMid9'
  );
  assert.equal(qqCtx.state.modals.addTrackToPlaylistModal.show, false);

  // 网易云未登录：不打开弹窗
  const ncmLoggedOut = (await loadActions({}, { loggedIn: false })).actions;
  const ncmGuest = makeCtx(ncmLoggedOut);
  await ncmLoggedOut.openAddTrackToPlaylist(ncmGuest.ctx, { id: 321 });
  assert.equal(ncmGuest.state.modals.addTrackToPlaylistModal.show, false);
  assert.ok(
    ncmGuest.dispatched.some(
      d => d.type === 'showToast' && String(d.payload).includes('网易云')
    )
  );

  // 网易云已登录：拉歌单并打开弹窗
  const ncmLoggedIn = (await loadActions()).actions;
  const ncmUser = makeCtx(ncmLoggedIn);
  await ncmLoggedIn.openAddTrackToPlaylist(ncmUser.ctx, { id: 321 });
  assert.equal(ncmUser.state.modals.addTrackToPlaylistModal.show, true);
  assert.equal(
    ncmUser.state.modals.addTrackToPlaylistModal.selectedTrackID,
    321
  );
  assert.ok(
    ncmUser.dispatched.some(d => d.type === 'fetchLikedPlaylist'),
    '打开前刷新用户歌单列表'
  );
});

test('QQ 喜欢竞态防护：早于写操作发起的 likeStatus 旧快照不得覆盖新喜欢/取消结果，且结果无变化时不重复替换数组', async () => {
  const checks = [];
  const { actions } = await loadActions({
    provider: async (source, action, params) => {
      if (action === 'track.likeStatus') {
        const d = (() => {
          let resolve;
          const promise = new Promise(r => {
            resolve = r;
          });
          return { promise, resolve };
        })();
        checks.push({ params: plain(params), d });
        return d.promise;
      }
      if (action === 'track.like') {
        return { ok: true, data: { id: params.id, like: params.like } };
      }
      return { ok: true };
    },
  });
  const { ctx, state, commits } = makeCtx(actions, {
    liked: { songs: [99], qqSongs: ['Y'], playlists: [] },
  });

  // 先发起一个慢速喜欢状态查询（快照时点早于后续喜欢/取消）
  const slowCheck = actions.checkQQLikedTracks(ctx, ['X', 'Y']);
  await flushMicrotasks();

  // 查询在途期间用户喜欢 X、取消喜欢 Y
  await actions.likeQQTrack(ctx, { id: 'X', source: 'qq' });
  await actions.likeQQTrack(ctx, { id: 'Y', source: 'qq' });
  assert.ok(state.liked.qqSongs.includes('X'));
  assert.ok(!state.liked.qqSongs.includes('Y'));

  // 旧查询快照迟到：X 当时未喜欢、Y 当时还喜欢（都是过期信息）
  checks[0].d.resolve({ ok: true, data: { likedIds: ['Y'] } });
  await slowCheck;
  assert.ok(
    state.liked.qqSongs.includes('X'),
    '旧 likeStatus 快照不得抹掉刚喜欢的 X'
  );
  assert.ok(
    !state.liked.qqSongs.includes('Y'),
    '旧 likeStatus 快照不得把刚取消的 Y 加回来'
  );

  // 无变化时不重复 commit 替换 qqSongs 数组引用
  commits.length = 0;
  const sameP = actions.checkQQLikedTracks(ctx, ['X']);
  await flushMicrotasks();
  checks[1].d.resolve({ ok: true, data: { likedIds: ['X'] } });
  await sameP;
  const qqCommits = commits.filter(
    c =>
      c.type === 'updateLikedXXX' && c.payload && c.payload.name === 'qqSongs'
  );
  assert.equal(
    qqCommits.length,
    0,
    'QQ 喜欢集合无变化不应产生新数组引用触发播放栏重渲染'
  );
});

function flushMicrotasks() {
  return new Promise(resolve => setImmediate(resolve));
}

test('网易云喜欢防回滚：fetchLikedSongs 不得用过期 /likelist 抹掉已喜欢曲目，传数字 uid，无变化不重提交数组', async () => {
  let pendingLikelist = null;
  let staleList = { ids: [1] };
  const { actions, calls } = await loadActions({
    userLikedSongsIDs: () => {
      if (pendingLikelist) {
        const d = pendingLikelist;
        pendingLikelist = null;
        return d.promise;
      }
      return Promise.resolve(staleList || { ids: [1] });
    },
  });
  const { ctx, state, commits } = makeCtx(actions, {
    liked: { songs: [1], qqSongs: [], playlists: [] },
    data: {
      user: { userId: 99 },
      likedSongPlaylistID: 0,
      loginMode: 'account',
    },
  });

  // 1. 先喜欢 222，随后 fetchLikedSongs 拿到 NCM 缓存里旧的 [1]
  await actions.likeATrack(ctx, 222);
  assert.deepEqual(plain(state.liked.songs), [1, 222]);
  await actions.fetchLikedSongs(ctx);
  assert.ok(
    state.liked.songs.includes(222),
    '过期 /likelist 缓存不得回滚刚喜欢的 222'
  );
  assert.ok(
    calls.likelist.length > 0 && typeof calls.likelist[0] === 'number',
    'userLikedSongsIDs 应收到数字 uid 而非对象'
  );

  // 2. 在途 /likelist 请求早于本地 likeATrack(333)，晚到不得抹掉 333
  let resolveSlow;
  pendingLikelist = {
    promise: new Promise(r => {
      resolveSlow = r;
    }),
  };
  const slowFetch = actions.fetchLikedSongs(ctx);
  await flushMicrotasks();
  await actions.likeATrack(ctx, 333);
  resolveSlow({ ids: [1] });
  await slowFetch;
  assert.ok(
    state.liked.songs.includes(222) && state.liked.songs.includes(333),
    '在途旧 /likelist 晚到不得抹掉新喜欢曲目'
  );

  // 3. 拉到的喜欢列表与当前完全一致时不 commit 新数组引用
  staleList = { ids: state.liked.songs.slice() };
  commits.length = 0;
  await actions.fetchLikedSongs(ctx);
  const songCommits = commits.filter(
    c => c.type === 'updateLikedXXX' && c.payload && c.payload.name === 'songs'
  );
  assert.equal(songCommits.length, 0, 'liked.songs 无变化不应替换数组引用');
  staleList = null;
});

test('mutation updateLikedXXX：qqSongs 变化同样同步原生托盘/Touch Bar 红心状态', async () => {
  const mutations = await loadStoreModule(
    'mutations.js',
    {
      '@/utils/shortcuts': { default: {} },
      'lodash/cloneDeep': { default: value => value },
    },
    { localStorage: { getItem: () => null } }
  );
  let syncCalls = 0;
  const state = {
    liked: { songs: [], qqSongs: [] },
    player: {
      sendSelfToIpcMain() {
        syncCalls += 1;
      },
    },
  };
  mutations.updateLikedXXX(state, { name: 'qqSongs', data: ['m1'] });
  assert.deepEqual(plain(state.liked.qqSongs), ['m1']);
  assert.equal(syncCalls, 1, 'qqSongs 更新后应同步原生喜欢图标');
});
