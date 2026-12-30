/**
 * P1-E4 QQ 歌单详情只读分支自测（mock/fixture，不代表真实 QQ 已验证）。
 * 运行：node --experimental-vm-modules tests/playlist-qq-p1.test.mjs
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const Vue = require('vue');
const compiler = require('vue-template-compiler');
Vue.config.silent = true;
Vue.config.productionTip = false;

const SFC_URL = new URL('../src/views/playlist.vue', import.meta.url);
const SFC = compiler.parseComponent(await readFile(SFC_URL, 'utf8'));
const SCRIPT = SFC.script.content;
const COMPILED = compiler.compile(SFC.template.content);
assert.deepEqual(COMPILED.errors, []);

const STUBS = {
  RouterLink: {
    name: 'RouterLink',
    props: { to: { type: [String, Object], required: true } },
    render(h) {
      return h('a', {}, this.$slots.default);
    },
  },
  AppImage: {
    name: 'AppImage',
    props: {
      src: { type: String, default: '' },
      source: { type: String, default: '' },
      size: { type: Number, default: 0 },
    },
    render: h => h('img'),
  },
  ReadOnlyTrackList: {
    name: 'ReadOnlyTrackList',
    props: { tracks: { type: Array }, loading: { type: Boolean } },
  },
  Cover: { name: 'Cover' },
  TrackList: { name: 'TrackList', props: { tracks: { type: Array } } },
  ButtonTwoTone: { name: 'ButtonTwoTone' },
  ContextMenu: { name: 'ContextMenu' },
  Modal: { name: 'Modal' },
  SvgIcon: { name: 'SvgIcon' },
};

function track(id) {
  return {
    id: String(id),
    uid: `qq:${id}`,
    source: 'qq',
    name: `歌曲${id}`,
    dt: 1000,
    al: { id: 'album', name: '专辑', picUrl: '' },
    ar: [{ id: 'artist', name: '歌手' }],
    alia: [],
    tns: [],
    playable: false,
  };
}

function playlist(id, ids = []) {
  return {
    id: String(id),
    uid: `qq:${id}`,
    source: 'qq',
    name: `歌单${id}`,
    coverImgUrl: '',
    description: '描述',
    creator: { nickname: '创建者' },
    trackCount: null,
    trackIds: ids.map(item => ({ id: String(item) })),
    subscribed: false,
  };
}

function detail(value, tracks) {
  return { ok: true, data: { playlist: value, tracks } };
}

function tracksEnvelope(value) {
  return { ok: true, data: { tracks: value } };
}

function fail(code, message = 'raw upstream qm_keyst=SECRET') {
  return { ok: false, error: { code, message, retryable: false } };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush() {
  for (let i = 0; i < 24; i += 1) await Promise.resolve();
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

async function setup({
  activeSource = 'qq',
  id = 'playlist-1',
  querySource = 'qq',
  routeName = 'playlist',
  responder,
  ncmDeferred = false,
} = {}) {
  const calls = {
    provider: [],
    ncmDetail: [],
    ncmTracks: [],
    routes: [],
    progress: [],
  };
  const pending = [];
  const ncmPending = { detail: [], tracks: [] };
  let currentResponder = responder;
  const route = {
    name: routeName,
    params: { id },
    query: querySource === undefined ? {} : { source: querySource },
  };
  const data = {
    activeSource,
    user: { userId: 'ncm-user', nickname: '网易云用户', avatarUrl: '' },
    likedSongPlaylistID: 'ncm-liked',
  };
  const ncmPlaylist = {
    id: 'ncm-liked',
    name: 'NCM 歌单',
    creator: { userId: 'ncm-user', nickname: '网易云用户' },
    trackCount: 1,
    trackIds: [{ id: 'ncm-track' }],
    tracks: [{ id: 'ncm-track', name: 'NCM 歌曲', al: {}, ar: [] }],
  };
  const store = {
    state: { data, player: {} },
    commit() {},
    dispatch() {},
  };
  const context = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    confirm: () => true,
  });
  const componentModule = new vm.SourceTextModule(SCRIPT, {
    context,
    identifier: SFC_URL.href,
  });
  const stub = name =>
    new vm.SyntheticModule(
      ['default'],
      function () {
        this.setExport('default', { name });
      },
      { context }
    );
  const modules = {
    vuex: new vm.SyntheticModule(
      ['mapActions', 'mapMutations', 'mapState'],
      function () {
        this.setExport('mapActions', () => ({
          playFirstTrackOnList: () => {},
          playTrackOnListByID: () => {},
          showToast: () => {},
        }));
        this.setExport('mapMutations', () => ({
          appendTrackToPlayerList: () => {},
        }));
        this.setExport('mapState', keys =>
          Object.fromEntries(
            keys.map(key => [
              key,
              function () {
                return this.$store.state[key];
              },
            ])
          )
        );
      },
      { context }
    ),
    nprogress: new vm.SyntheticModule(
      ['default'],
      function () {
        this.setExport('default', {
          start: () => calls.progress.push('start'),
          done: () => calls.progress.push('done'),
        });
      },
      { context }
    ),
    '@/api/playlist': new vm.SyntheticModule(
      [
        'deletePlaylist',
        'getPlaylistDetail',
        'subscribePlaylist',
        'updatePlaylistName',
        'updatePlaylistDescription',
      ],
      function () {
        this.setExport('getPlaylistDetail', id => {
          calls.ncmDetail.push(id);
          if (ncmDeferred) {
            const d = deferred();
            ncmPending.detail.push(d);
            return d.promise;
          }
          return Promise.resolve({ playlist: { ...ncmPlaylist, id } });
        });
        this.setExport('subscribePlaylist', () =>
          Promise.resolve({ code: 500 })
        );
        this.setExport('deletePlaylist', () => Promise.resolve({ code: 500 }));
        this.setExport('updatePlaylistName', () =>
          Promise.resolve({ code: 200 })
        );
        this.setExport('updatePlaylistDescription', () =>
          Promise.resolve({ code: 200 })
        );
      },
      { context }
    ),
    '@/api/track': new vm.SyntheticModule(
      ['getTrackDetail'],
      function () {
        this.setExport('getTrackDetail', ids => {
          calls.ncmTracks.push(ids);
          if (ncmDeferred) {
            const d = deferred();
            ncmPending.tracks.push(d);
            return d.promise;
          }
          return Promise.resolve({ songs: [] });
        });
      },
      { context }
    ),
    '@/utils/auth': new vm.SyntheticModule(
      ['isAccountLoggedIn'],
      function () {
        this.setExport('isAccountLoggedIn', () => true);
      },
      { context }
    ),
    '@/utils/nativeAlert': new vm.SyntheticModule(
      ['default'],
      function () {
        this.setExport('default', () => {});
      },
      { context }
    ),
    '@/locale': new vm.SyntheticModule(
      ['default'],
      function () {
        this.setExport('default', { t: key => key });
      },
      { context }
    ),
    '@/services/music': new vm.SyntheticModule(
      ['invokeProvider'],
      function () {
        this.setExport('invokeProvider', (source, action, params) => {
          const call = { source, action, params };
          calls.provider.push(call);
          if (currentResponder) return Promise.resolve(currentResponder(call));
          const d = deferred();
          pending.push({ ...d, call });
          return d.promise;
        });
      },
      { context }
    ),
    '@/components/ButtonTwoTone.vue': stub('ButtonTwoTone'),
    '@/components/ContextMenu.vue': stub('ContextMenu'),
    '@/components/TrackList.vue': stub('TrackList'),
    '@/components/Cover.vue': stub('Cover'),
    '@/components/AppImage.vue': stub('AppImage'),
    '@/components/Modal.vue': stub('Modal'),
    '@/components/ModalPlaylistInfo.vue': stub('ModalPlaylistInfo'),
    '@/components/ReadOnlyTrackList.vue': stub('ReadOnlyTrackList'),
  };
  await componentModule.link(specifier => {
    if (!modules[specifier]) throw new Error(`未知 mock 依赖：${specifier}`);
    return modules[specifier];
  });
  await componentModule.evaluate();

  const component = componentModule.namespace.default;
  const page = {
    ...component.data(),
    $store: store,
    $route: route,
    $router: { push: target => calls.routes.push(target) },
    $nextTick: callback => Promise.resolve().then(callback),
  };
  for (const [name, method] of Object.entries(component.methods)) {
    page[name] = method.bind(page);
  }
  for (const [name, getter] of Object.entries(component.computed)) {
    Object.defineProperty(page, name, { get: getter.bind(page) });
  }

  return {
    component,
    page,
    route,
    data,
    store,
    calls,
    pending,
    ncmPending,
    setResponder(value) {
      currentResponder = value;
    },
    watchId(value) {
      route.params.id = value;
      component.watch.routeId.call(page, value);
    },
    watchQuery(value) {
      route.query.source = value;
      component.watch['$route.query.source'].call(page, value);
    },
    watchSource(value) {
      data.activeSource = value;
      component.watch.isQQ.call(page, value === 'qq');
    },
    async settle(index, envelope) {
      pending[index].resolve(envelope);
      await flush();
    },
    async reject(index, error) {
      pending[index].reject(error);
      await flush();
    },
  };
}

function defaultPlaylist(id = 'playlist-1', ids = []) {
  return playlist(id, ids);
}

function successResponder(call) {
  const id = call.params.id || 'playlist-1';
  if (call.action === 'playlist.detail') {
    const value = defaultPlaylist(id);
    return detail(value, [track(`${id}-track`)]);
  }
  return tracksEnvelope(call.params.ids.map(track));
}

function walk(root) {
  const result = {
    components: [],
    events: [],
    images: [],
    text: [],
    links: [],
  };
  function visit(vnode) {
    if (!vnode) return;
    if (vnode.text) result.text.push(vnode.text);
    if (vnode.data?.on) result.events.push(...Object.keys(vnode.data.on));
    if (vnode.componentOptions) {
      const options = vnode.componentOptions.Ctor.options;
      result.components.push(options.name);
      const props = vnode.componentOptions.propsData;
      if (options.name === 'AppImage') result.images.push(props);
      if (options.name === 'RouterLink') result.links.push(props.to);
      if (vnode.componentOptions.listeners) {
        result.events.push(...Object.keys(vnode.componentOptions.listeners));
      }
    }
    for (const child of vnode.children || []) visit(child);
    for (const child of vnode.componentOptions?.children || []) visit(child);
  }
  visit(root);
  return result;
}

async function mount(options = {}) {
  const h = await setup(options);
  const instance = new Vue({
    ...h.component,
    components: STUBS,
    beforeCreate() {
      this.$store = h.store;
      this.$route = h.route;
      this.$router = { push: target => h.calls.routes.push(target) };
      this.$t = key => key;
    },
    render: new Function(COMPILED.render),
    staticRenderFns: COMPILED.staticRenderFns.map(fn => new Function(fn)),
  });
  await flush();
  return { ...h, instance, view: walk(instance._render()) };
}

// QQ 歌单页加载后还会额外拉一次 playlist.writable 判断是否本人歌单，
// 这里只统计 detail 请求，保持“同歌单只拉一次”的断言语义。
function detailCallCount(h) {
  return h.calls.provider.filter(call => call.action === 'playlist.detail')
    .length;
}

test('created/activated/route/source watcher 合并仅一次 detail，NCM 请求为零', async () => {
  const h = await setup({ responder: successResponder });
  h.component.created.call(h.page);
  h.component.activated.call(h.page);
  h.watchId('playlist-1');
  h.watchQuery('qq');
  await flush();
  assert.equal(detailCallCount(h), 1);
  assert.deepEqual(plain(h.calls.provider[0]), {
    source: 'qq',
    action: 'playlist.detail',
    params: { id: 'playlist-1' },
  });
  assert.equal(h.calls.ncmDetail.length, 0);
  assert.equal(h.calls.ncmTracks.length, 0);
  assert.equal(h.page.qqTracks.length, 1);
  assert.equal(h.page.qqLoading, false);
  assert.equal(h.page.show, true);
});

test('watcher-first/activated-first：换 id 重拉、同 id 新鲜数据返回秒开不重拉', async () => {
  const h = await setup({ responder: successResponder });
  h.component.created.call(h.page);
  h.component.activated.call(h.page);
  await flush();
  assert.equal(detailCallCount(h), 1);

  h.component.deactivated.call(h.page);
  h.watchId('B');
  h.component.activated.call(h.page);
  await flush();
  assert.equal(detailCallCount(h), 2);

  h.component.deactivated.call(h.page);
  h.route.params.id = 'C';
  h.component.activated.call(h.page);
  h.component.watch.routeId.call(h.page, 'C');
  await flush();
  assert.equal(detailCallCount(h), 3);

  h.component.deactivated.call(h.page);
  h.component.activated.call(h.page);
  await flush();
  assert.equal(
    detailCallCount(h),
    3,
    '同歌单 30s 内返回应复用已显示曲目、不重复发 detail'
  );
  h.page.scheduleLoad();
  await flush();
  assert.equal(detailCallCount(h), 4, '显式强制刷新仍应重拉');
  assert.equal(h.calls.ncmDetail.length, 0);
});

test('205 个缺失 ids 按 100/100/5 补全，已有曲目不重复且最终顺序正确', async () => {
  const ids = Array.from({ length: 207 }, (_, index) => `track-${index}`);
  const value = playlist('playlist-1', ids);
  const h = await setup({
    responder: call =>
      call.action === 'playlist.detail'
        ? detail(value, ids.slice(0, 2).map(track))
        : tracksEnvelope(call.params.ids.map(track)),
  });
  h.component.created.call(h.page);
  await flush();
  const batches = h.calls.provider.filter(
    call => call.action === 'track.detail'
  );
  assert.deepEqual(
    batches.map(call => call.params.ids.length),
    [100, 100, 5]
  );
  assert.equal(batches[0].params.ids.includes('track-0'), false);
  assert.equal(batches[0].params.ids.includes('track-1'), false);
  assert.ok(
    batches.every(call => call.params.ids.every(id => typeof id === 'string'))
  );
  assert.equal(h.page.qqTracks.length, 207);
  assert.deepEqual(
    Array.from(h.page.qqTracks, item => item.id),
    ids
  );
  assert.equal(h.page.qqTrackCount, null);
});

test('trackIds 为空保持初始顺序，超长字符串 id 不丢精度', async () => {
  const longId = '900719925474099312345678901234567890';
  const value = playlist(longId);
  const initial = [track(`${longId}-b`), track(`${longId}-a`)];
  const h = await setup({
    id: longId,
    responder: call =>
      call.action === 'playlist.detail'
        ? detail(value, initial)
        : tracksEnvelope([]),
  });
  h.component.created.call(h.page);
  await flush();
  assert.equal(detailCallCount(h), 1);
  assert.equal(h.calls.provider[0].params.id, longId);
  assert.equal(h.page.qqPlaylist.id, longId);
  assert.deepEqual(
    Array.from(h.page.qqTracks, item => item.id),
    initial.map(item => item.id)
  );
});

test('Playlist/Track 任一项坏数据均整批 PARSE_ERROR', async () => {
  const valid = defaultPlaylist();
  const validTrack = track('track-1');
  const cases = [
    [null, [validTrack]],
    [[], [validTrack]],
    [{ ...valid, id: undefined }, [validTrack]],
    [{ ...valid, uid: undefined }, [validTrack]],
    [{ ...valid, id: 1 }, [validTrack]],
    [{ ...valid, id: 'other' }, [validTrack]],
    [{ ...valid, source: 'netease' }, [validTrack]],
    [{ ...valid, creator: null }, [validTrack]],
    [{ ...valid, trackCount: -1 }, [validTrack]],
    [{ ...valid, trackIds: null }, [validTrack]],
    [valid, [null]],
    [valid, [[]]],
    [valid, [{ ...validTrack, uid: '' }]],
    [valid, [{ ...validTrack, source: 'netease' }]],
    [valid, [{ ...validTrack, ar: {} }]],
    [valid, [{ ...validTrack, al: null }]],
    [valid, [{ ...validTrack, dt: -1 }]],
    [valid, [{ ...validTrack, alia: {} }]],
    [valid, [{ ...validTrack, playable: true }]],
  ];
  for (const [value, tracks] of cases) {
    const h = await setup({
      responder: () => detail(value, tracks),
    });
    h.component.created.call(h.page);
    await flush();
    assert.equal(h.page.qqError, '平台接口可能已变更，请稍后再试');
    assert.equal(h.page.qqLoading, false);
    assert.equal(h.page.show, true);
    assert.deepEqual(plain(h.page.qqTracks), []);
  }

  const batchBad = await setup({
    responder: call =>
      call.action === 'playlist.detail'
        ? detail(playlist('playlist-1', ['missing']), [])
        : tracksEnvelope([{ ...track('missing'), playable: true }]),
  });
  batchBad.component.created.call(batchBad.page);
  await flush();
  assert.equal(batchBad.page.qqError, '平台接口可能已变更，请稍后再试');
  assert.deepEqual(plain(batchBad.page.qqTracks), []);
});

test('快速 A→B 与 QQ→NCM→QQ 均不串旧数据', async () => {
  const ab = await setup();
  ab.component.created.call(ab.page);
  await flush();
  ab.watchId('B');
  await flush();
  await ab.settle(1, detail(defaultPlaylist('B'), [track('B-track')]));
  await ab.settle(0, detail(defaultPlaylist('playlist-1'), [track('A-track')]));
  assert.equal(ab.page.qqPlaylist.id, 'B');
  assert.equal(ab.page.qqTracks[0].id, 'B-track');

  const platforms = await setup({ querySource: null });
  platforms.component.created.call(platforms.page);
  await flush();
  platforms.watchSource('netease');
  await platforms.settle(
    0,
    detail(defaultPlaylist('playlist-1'), [track('old-qq')])
  );
  assert.equal(platforms.page.qqTracks.length, 0);
  assert.equal(platforms.calls.ncmDetail.length, 1);
  platforms.watchSource('qq');
  await flush();
  await platforms.settle(
    1,
    detail(defaultPlaylist('playlist-1'), [track('new-qq')])
  );
  assert.equal(platforms.page.qqTracks[0].id, 'new-qq');
});

test('deactivated/beforeDestroy 在批次中途均使旧成功与 reject 失效', async () => {
  const h = await setup();
  h.component.created.call(h.page);
  await flush();
  await h.settle(0, detail(playlist('playlist-1', ['missing']), []));
  assert.equal(h.pending.length, 2);
  h.component.deactivated.call(h.page);
  await h.settle(1, tracksEnvelope([track('missing')]));
  assert.equal(h.page.qqTracks.length, 0);

  h.component.activated.call(h.page);
  await flush();
  await h.settle(2, detail(playlist('playlist-1', ['missing']), []));
  h.component.beforeDestroy.call(h.page);
  await h.reject(3, new Error('late batch failure'));
  assert.equal(h.page.qqTracks.length, 0);
  assert.equal(h.calls.routes.length, 0);
});

test('非当前 source 与 QQ 不支持路由均零请求且不偷切 active', async () => {
  for (const options of [
    { activeSource: 'netease', querySource: 'qq' },
    { activeSource: 'qq', querySource: 'netease' },
    { activeSource: 'qq', querySource: null, routeName: 'likedSongs' },
  ]) {
    const h = await setup(options);
    h.component.created.call(h.page);
    h.component.activated.call(h.page);
    await flush();
    assert.equal(h.page.sourceMismatch, true);
    assert.equal(h.page.show, true);
    assert.equal(h.calls.provider.length, 0);
    assert.equal(h.calls.ncmDetail.length, 0);
    assert.equal(h.calls.ncmTracks.length, 0);
    assert.equal(h.data.activeSource, options.activeSource);
  }
});

test('detail/批次失败、意外 reject、空 tracks 与 retry 均安全收口', async () => {
  for (const mode of ['envelope', 'reject']) {
    const h = await setup({
      responder: () =>
        mode === 'reject'
          ? Promise.reject(new Error('qm_keyst=SECRET'))
          : fail('NETWORK_ERROR'),
    });
    h.component.created.call(h.page);
    await flush();
    assert.equal(
      h.page.qqError,
      mode === 'envelope'
        ? '网络异常，请稍后再试'
        : '歌单详情加载失败，请稍后重试'
    );
    assert.doesNotMatch(h.page.qqError, /SECRET|qm_keyst/);
    assert.equal(h.page.qqLoading, false);
    h.setResponder(successResponder);
    h.page.scheduleLoad();
    await flush();
    assert.equal(h.page.qqError, '');
    assert.equal(h.page.qqTracks.length, 1);
  }

  const empty = await setup({
    responder: () => detail(defaultPlaylist(), []),
  });
  empty.component.created.call(empty.page);
  await flush();
  assert.equal(empty.page.qqError, '');
  assert.deepEqual(plain(empty.page.qqTracks), []);

  const batchFailure = await setup();
  batchFailure.component.created.call(batchFailure.page);
  await flush();
  await batchFailure.settle(0, detail(playlist('playlist-1', ['missing']), []));
  await batchFailure.reject(1, new Error('late secret failure'));
  assert.equal(batchFailure.page.qqError, '歌单详情加载失败，请稍后重试');
  assert.deepEqual(plain(batchFailure.page.qqTracks), []);
});

test('detail 与 track.detail 的 SESSION_EXPIRED 均只路由一次且不回退', async () => {
  for (const action of ['playlist.detail', 'track.detail']) {
    const h = await setup({
      responder: call => {
        if (call.action === action) return fail('SESSION_EXPIRED');
        if (call.action === 'playlist.detail') {
          return detail(playlist('playlist-1', ['missing']), []);
        }
        return tracksEnvelope([track('missing')]);
      },
    });
    h.component.created.call(h.page);
    await flush();
    assert.deepEqual(plain(h.calls.routes), [
      { path: '/login/qq', query: { reason: 'expired' } },
    ]);
    assert.equal(h.page.qqExpired, true);
    assert.equal(h.page.qqLoading, false);
    assert.equal(h.data.activeSource, 'qq');
    assert.equal(
      h.calls.provider.filter(call => call.action === action).length,
      1
    );
  }
});

function ncmLargeDetail(id) {
  return {
    playlist: {
      id,
      name: '旧 NCM 歌单',
      creator: { userId: 'ncm-user', nickname: '旧用户' },
      trackCount: 20,
      trackIds: Array.from({ length: 20 }, (_, index) => ({
        id: `old-${index}`,
      })),
      tracks: [{ id: 'old-0', name: '旧歌曲', al: {}, ar: [] }],
    },
  };
}

test('NCM detail 在途切 QQ 后旧状态零写入且不再触发 loadMore', async () => {
  const h = await setup({
    activeSource: 'netease',
    querySource: null,
    responder: successResponder,
    ncmDeferred: true,
  });
  h.component.created.call(h.page);
  await flush();
  assert.equal(h.ncmPending.detail.length, 1);
  h.watchSource('qq');
  await flush();
  assert.equal(detailCallCount(h), 1);
  const originalPlaylist = h.page.playlist;
  const originalTracks = h.page.tracks;
  h.ncmPending.detail[0].resolve(ncmLargeDetail('playlist-1'));
  await flush();
  assert.equal(h.page.playlist, originalPlaylist);
  assert.equal(h.page.tracks, originalTracks);
  assert.equal(h.page.lastLoadedTrackIndex, 9);
  assert.equal(h.calls.ncmTracks.length, 0);
  assert.equal(h.page.qqTracks[0].id, 'playlist-1-track');
});

test('NCM loadMore 在途切 QQ 后不得追加曲目或改写分页', async () => {
  const h = await setup({
    activeSource: 'netease',
    querySource: null,
    responder: successResponder,
    ncmDeferred: true,
  });
  h.component.created.call(h.page);
  await flush();
  h.ncmPending.detail[0].resolve(ncmLargeDetail('playlist-1'));
  await flush();
  assert.equal(h.ncmPending.tracks.length, 1);
  assert.equal(h.page.tracks.length, 1);
  assert.equal(h.page.lastLoadedTrackIndex, 0);
  h.watchSource('qq');
  await flush();
  h.ncmPending.tracks[0].resolve({ songs: [{ id: 'should-not-append' }] });
  await flush();
  assert.equal(h.page.tracks.length, 1);
  assert.equal(h.page.lastLoadedTrackIndex, 0);
  assert.equal(h.calls.ncmTracks.length, 1);
  assert.equal(h.page.qqTracks[0].id, 'playlist-1-track');
});

test('deactivated/beforeDestroy 后旧 NCM detail/loadMore 均不写状态', async () => {
  const leaving = await setup({
    activeSource: 'netease',
    querySource: null,
    ncmDeferred: true,
  });
  leaving.component.created.call(leaving.page);
  await flush();
  const originalPlaylist = leaving.page.playlist;
  leaving.component.deactivated.call(leaving.page);
  leaving.ncmPending.detail[0].resolve(ncmLargeDetail('playlist-1'));
  await flush();
  assert.equal(leaving.page.playlist, originalPlaylist);
  assert.equal(leaving.page.tracks.length, 0);
  assert.equal(leaving.calls.ncmTracks.length, 0);

  const destroying = await setup({
    activeSource: 'netease',
    querySource: null,
    ncmDeferred: true,
  });
  destroying.component.created.call(destroying.page);
  await flush();
  destroying.ncmPending.detail[0].resolve(ncmLargeDetail('playlist-1'));
  await flush();
  destroying.component.beforeDestroy.call(destroying.page);
  destroying.ncmPending.tracks[0].resolve({ songs: [{ id: 'late' }] });
  await flush();
  assert.equal(destroying.page.tracks.length, 1);
  assert.equal(destroying.page.lastLoadedTrackIndex, 0);
});

test('合法 creator={}、ar=[]、al/text 空字段可渲染且不抛异常', async () => {
  const value = {
    ...defaultPlaylist(),
    creator: {},
    name: '',
    coverImgUrl: '',
    description: '',
  };
  const emptyTrack = {
    ...track('empty'),
    name: '',
    dt: 0,
    al: { id: '', name: '', picUrl: '' },
    ar: [],
  };
  const { instance, view } = await mount({
    responder: () => detail(value, [emptyTrack]),
  });
  assert.doesNotThrow(() => instance._render());
  assert.ok(view.components.includes('ReadOnlyTrackList'));
  // 空字段也要能渲染：封面复用 Cover（内部 AppImage 走占位图）
  assert.ok(view.components.includes('Cover'));
  instance.$destroy();
});

test('QQ 歌单双击播放并保持只读组件；NCM 原分支回归', async () => {
  const qq = await mount({ responder: successResponder });
  assert.ok(qq.view.components.includes('ReadOnlyTrackList'));
  // 与网易云同一套 UI：封面/按钮复用 Cover、ButtonTwoTone（Cover 内部才是 AppImage）
  assert.ok(qq.view.components.includes('Cover'), 'QQ 歌单页复用 Cover 组件');
  assert.ok(qq.view.components.includes('ButtonTwoTone'));
  // QQ 分支不得使用网易云专属组件；ContextMenu / Modal 是两平台共用的歌单菜单与介绍弹窗
  for (const name of ['TrackList']) {
    assert.equal(qq.view.components.includes(name), false);
  }
  assert.ok(
    qq.view.components.includes('ContextMenu'),
    'QQ 歌单页有歌单右键菜单'
  );
  // 列表向上抛 play / removeFromPlaylist（歌单页删歌）；页面自身事件是 click、focus/blur/input、close/submit
  assert.deepEqual(
    qq.view.events.filter(
      event =>
        ![
          'click',
          'focus',
          'blur',
          'input',
          'close',
          'submit',
          'contextmenu',
        ].includes(event)
    ),
    ['play', 'removeFromPlaylist']
  );
  assert.ok(qq.view.events.includes('click'), 'QQ 歌单头提供播放入口');
  // 歌单内搜索与网易云一致：从右键菜单打开，默认不显示搜索框
  assert.ok(
    !qq.view.events.includes('input'),
    'QQ 歌单页搜索框默认收起，由歌单菜单打开'
  );
  // QQ 封面走共享的 Cover 组件（内部 AppImage 由 Cover 处理，不再由页面直接渲染）
  assert.equal(qq.calls.ncmDetail.length, 0);
  qq.instance.$destroy();

  const ncm = await mount({ activeSource: 'netease', querySource: null });
  assert.equal(ncm.calls.ncmDetail.length, 1);
  assert.ok(ncm.view.components.includes('Cover'));
  assert.ok(ncm.view.components.includes('TrackList'));
  assert.equal(ncm.view.components.includes('ReadOnlyTrackList'), false);
  ncm.component.deactivated.call(ncm.page);
  ncm.component.activated.call(ncm.page);
  await flush();
  assert.equal(ncm.calls.ncmDetail.length, 2);
  ncm.page.loadMore(100);
  await flush();
  assert.deepEqual(ncm.calls.ncmTracks, ['']);
  ncm.instance.$destroy();
});
