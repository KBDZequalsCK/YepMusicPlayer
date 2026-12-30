/**
 * P1-E3 QQ 音乐库只读分支自测（mock/fixture，不代表真实 QQ 已验证）。
 * 运行：node --experimental-vm-modules tests/library-qq-p1.test.mjs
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

const SFC_URL = new URL('../src/views/library.vue', import.meta.url);
const SFC_SOURCE = await readFile(SFC_URL, 'utf8');
const SFC = compiler.parseComponent(SFC_SOURCE);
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
    render(h) {
      return h('img');
    },
  },
  SvgIcon: { name: 'SvgIcon', props: { iconClass: { type: String } } },
  TrackList: { name: 'TrackList', props: { tracks: { type: Array } } },
  CoverRow: { name: 'CoverRow', props: { items: { type: Array } } },
  MvRow: { name: 'MvRow', props: { mvs: { type: Array } } },
  ContextMenu: { name: 'ContextMenu', render: h => h('div') },
};
Vue.component('RouterLink', STUBS.RouterLink);

const GRID_URL = new URL(
  '../src/components/ReadOnlyPlaylistGrid.vue',
  import.meta.url
);
const GRID_SFC = compiler.parseComponent(await readFile(GRID_URL, 'utf8'));
const GRID_COMPILED = compiler.compile(GRID_SFC.template.content);
assert.deepEqual(GRID_COMPILED.errors, []);
const gridContext = vm.createContext({ console });
const gridModule = new vm.SourceTextModule(GRID_SFC.script.content, {
  context: gridContext,
  identifier: GRID_URL.href,
});
const gridImageModule = new vm.SyntheticModule(
  ['default'],
  function () {
    this.setExport('default', STUBS.AppImage);
  },
  { context: gridContext }
);
await gridModule.link(specifier => {
  if (specifier === '@/components/AppImage.vue') return gridImageModule;
  throw new Error(`未知 grid 依赖：${specifier}`);
});
await gridModule.evaluate();
STUBS.ReadOnlyPlaylistGrid = {
  ...gridModule.namespace.default,
  render: new Function(GRID_COMPILED.render),
  staticRenderFns: GRID_COMPILED.staticRenderFns.map(fn => new Function(fn)),
};

const PROFILE = {
  userId: 'public-id',
  uid: 'qq:public-id',
  source: 'qq',
  nickname: 'QQ 用户',
  avatarUrl: 'avatar-url',
};

function playlist(id = 'playlist-1') {
  return {
    id: String(id),
    uid: `qq:${id}`,
    source: 'qq',
    name: `歌单${id}`,
    coverImgUrl: '',
    description: '',
    creator: {},
    trackCount: null,
    trackIds: [],
    subscribed: false,
  };
}

function okProfile(value = PROFILE) {
  return { ok: true, data: value };
}

function okList(value = [playlist()]) {
  return { ok: true, data: value };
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
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

async function setup({
  activeSource = 'qq',
  cachedUser = null,
  responder,
  likedDetails = true,
} = {}) {
  const calls = {
    provider: [],
    profiles: [],
    dispatch: [],
    lyric: [],
    daily: [],
    routes: [],
    progress: [],
    upload: [],
    scroll: [],
  };
  const pending = [];
  let currentResponder = responder;
  const data = {
    activeSource,
    user: { userId: 'ncm-id', nickname: '网易云用户', avatarUrl: 'ncm-avatar' },
    providerUsers: cachedUser ? { qq: cachedUser } : {},
  };
  const liked = {
    songs: [1],
    songsWithDetails: likedDetails ? [{ id: 1 }] : [],
    playlists: [{ id: 1, creator: { userId: 'ncm-id' } }],
    albums: [],
    artists: [],
    mvs: [],
    cloudDisk: [],
    playHistory: { weekData: [], allData: [] },
  };
  const store = {
    state: { data, liked, player: {} },
    dispatch(type) {
      calls.dispatch.push(type);
      return Promise.resolve({});
    },
    commit(type, payload) {
      if (type === 'updateData') data[payload.key] = payload.value;
    },
  };
  const context = vm.createContext({ console, setTimeout, clearTimeout });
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
          showToast: message => store.dispatch('showToast', message),
        }));
        this.setExport('mapMutations', () => ({
          updateModal: () => {},
          updateData: payload => store.commit('updateData', payload),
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
    '@/utils/common': new vm.SyntheticModule(
      ['dailyTask', 'randomNum'],
      function () {
        this.setExport('dailyTask', () => calls.daily.push('dailyTask'));
        this.setExport('randomNum', () => 0);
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
    '@/api/user': new vm.SyntheticModule(
      ['uploadSong'],
      function () {
        this.setExport('uploadSong', () => {
          calls.upload.push('upload');
          return Promise.resolve({ code: 500 });
        });
      },
      { context }
    ),
    '@/api/track': new vm.SyntheticModule(
      ['getLyric'],
      function () {
        this.setExport('getLyric', id => {
          calls.lyric.push(id);
          return Promise.resolve({ lrc: { lyric: '[00:00] lyric' } });
        });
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
    '@/locale': new vm.SyntheticModule(
      ['default'],
      function () {
        this.setExport('default', { t: key => key });
      },
      { context }
    ),
    '@/services/music': new vm.SyntheticModule(
      ['getProviderUser', 'invokeProvider', 'setProviderUser'],
      function () {
        this.setExport('getProviderUser', source =>
          source === 'qq' ? data.providerUsers.qq || null : null
        );
        this.setExport('invokeProvider', (source, action, params) => {
          const call = { source, action, params };
          calls.provider.push(call);
          if (currentResponder) {
            return Promise.resolve(currentResponder(call));
          }
          const d = deferred();
          pending.push({ ...d, call });
          return d.promise;
        });
        this.setExport('setProviderUser', (source, user) => {
          calls.profiles.push({ source, user });
          if (
            source !== 'qq' ||
            !user ||
            typeof user !== 'object' ||
            Array.isArray(user)
          ) {
            return false;
          }
          data.providerUsers = {
            ...data.providerUsers,
            qq: {
              userId: typeof user.userId === 'string' ? user.userId : '',
              uid: typeof user.uid === 'string' ? user.uid : '',
              source: 'qq',
              nickname: typeof user.nickname === 'string' ? user.nickname : '',
              avatarUrl:
                typeof user.avatarUrl === 'string' ? user.avatarUrl : '',
            },
          };
          return true;
        });
      },
      { context }
    ),
    '@/components/ContextMenu.vue': stub('ContextMenu'),
    '@/components/TrackList.vue': stub('TrackList'),
    '@/components/CoverRow.vue': stub('CoverRow'),
    '@/components/SvgIcon.vue': stub('SvgIcon'),
    '@/components/MvRow.vue': stub('MvRow'),
    '@/components/AppImage.vue': stub('AppImage'),
    '@/components/ReadOnlyPlaylistGrid.vue': stub('ReadOnlyPlaylistGrid'),
    '@/components/ModalPlaylistInfo.vue': stub('ModalPlaylistInfo'),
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
    $router: { push: route => calls.routes.push(route) },
    $parent: {
      $refs: {
        scrollbar: { restorePosition: () => calls.scroll.push('restore') },
        main: { scrollTo: () => {} },
      },
    },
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
    store,
    data,
    liked,
    calls,
    pending,
    setResponder(value) {
      currentResponder = value;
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

function successResponder(call) {
  return call.action === 'user.profile' ? okProfile() : okList();
}

function walk(root) {
  const result = {
    components: [],
    events: [],
    links: [],
    images: [],
    text: [],
  };
  function visit(vnode) {
    if (!vnode) return;
    if (vnode.text) result.text.push(vnode.text);
    if (vnode.data?.on) result.events.push(...Object.keys(vnode.data.on));
    if (vnode.componentOptions) {
      const options = vnode.componentOptions.Ctor.options;
      result.components.push(options.name);
      const props = vnode.componentOptions.propsData;
      if (options.name === 'RouterLink') result.links.push(props.to);
      if (options.name === 'AppImage') result.images.push(props);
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
      this.$t = key => key;
      this.$store = h.store;
      this.$router = { push: route => h.calls.routes.push(route) };
    },
    render: new Function(COMPILED.render),
    staticRenderFns: COMPILED.staticRenderFns.map(fn => new Function(fn)),
  });
  await flush();
  return { ...h, instance, view: walk(instance._render()) };
}

test('created/activated/isQQ watcher 合并为单组 QQ 请求且 NCM 为零', async () => {
  const h = await setup({ responder: successResponder });
  h.component.created.call(h.page);
  h.component.activated.call(h.page);
  await flush();
  assert.deepEqual(
    h.calls.provider.map(call => call.action),
    ['user.profile', 'playlist.list']
  );
  assert.deepEqual(plain(h.calls.provider[1].params), { limit: 50 });
  assert.deepEqual(plain(h.calls.provider[0].params), {});
  assert.equal(h.calls.profiles.length, 1);
  assert.equal(h.calls.dispatch.length, 0);
  assert.equal(h.calls.lyric.length, 0);
  assert.equal(h.calls.daily.length, 0);
  assert.equal(h.page.qqPlaylists.length, 1);
  assert.equal(h.page.qqLoading, false);
  assert.equal(h.page.show, true);
});

test('watcher-first 与 activated-first 的真实事件队列均只拉取一组', async () => {
  const watcherFirst = await setup({
    activeSource: 'netease',
    responder: successResponder,
  });
  watcherFirst.component.created.call(watcherFirst.page);
  await flush();
  watcherFirst.component.deactivated.call(watcherFirst.page);
  watcherFirst.calls.provider.length = 0;
  watcherFirst.calls.dispatch.length = 0;
  watcherFirst.calls.daily.length = 0;
  watcherFirst.watchSource('qq');
  watcherFirst.component.activated.call(watcherFirst.page);
  await flush();
  assert.equal(watcherFirst.calls.provider.length, 2);
  assert.equal(watcherFirst.calls.dispatch.length, 0);
  assert.equal(watcherFirst.calls.daily.length, 0);

  const activatedFirst = await setup({
    activeSource: 'netease',
    responder: successResponder,
  });
  activatedFirst.component.created.call(activatedFirst.page);
  await flush();
  activatedFirst.component.deactivated.call(activatedFirst.page);
  activatedFirst.calls.provider.length = 0;
  activatedFirst.calls.dispatch.length = 0;
  activatedFirst.calls.daily.length = 0;
  activatedFirst.data.activeSource = 'qq';
  activatedFirst.component.activated.call(activatedFirst.page);
  activatedFirst.component.watch.isQQ.call(activatedFirst.page, true);
  await flush();
  assert.equal(activatedFirst.calls.provider.length, 2);
  assert.equal(activatedFirst.calls.dispatch.length, 0);
  assert.equal(activatedFirst.calls.daily.length, 0);
});

test('deactivated 后迟到成功/reject 不写状态，activated 只重拉一次', async () => {
  const h = await setup();
  h.component.created.call(h.page);
  h.component.activated.call(h.page);
  await flush();
  assert.equal(h.pending.length, 2);
  h.component.deactivated.call(h.page);
  await h.settle(0, okProfile());
  await h.reject(1, new Error('late list failure'));
  assert.equal(h.calls.profiles.length, 0);
  assert.equal(h.page.qqPlaylists.length, 0);
  assert.equal(h.calls.routes.length, 0);

  h.component.activated.call(h.page);
  await flush();
  assert.equal(h.pending.length, 4);
  await h.settle(2, okProfile());
  await h.settle(3, okList());
  assert.equal(h.calls.profiles.length, 1);
  assert.equal(h.page.qqPlaylists.length, 1);
});

test('beforeDestroy 后迟到响应不写状态、不路由', async () => {
  const h = await setup();
  h.component.created.call(h.page);
  await flush();
  h.component.beforeDestroy.call(h.page);
  await h.settle(0, fail('SESSION_EXPIRED'));
  await h.settle(1, okList());
  assert.equal(h.page.qqPlaylists.length, 0);
  assert.equal(h.calls.routes.length, 0);
  assert.equal(h.calls.profiles.length, 0);
});

test('两组 profile/list 乱序完成时仅最新 generation 生效', async () => {
  const h = await setup();
  h.component.created.call(h.page);
  await flush();
  h.page.scheduleLoad();
  await flush();
  assert.equal(h.pending.length, 4);
  const latestProfile = { ...PROFILE, nickname: '新资料' };
  await h.settle(2, okProfile(latestProfile));
  await h.settle(3, okList([playlist('new')]));
  await h.settle(0, okProfile({ ...PROFILE, nickname: '旧资料' }));
  await h.settle(1, okList([playlist('old')]));
  assert.equal(h.data.providerUsers.qq.nickname, '新资料');
  assert.equal(h.page.qqPlaylists[0].id, 'new');
  assert.equal(h.calls.profiles.length, 1);
});

test('QQ→NCM→QQ 不串旧数据，NCM created/activated 原调用序列保留', async () => {
  const h = await setup();
  h.component.created.call(h.page);
  await flush();
  h.watchSource('netease');
  await h.settle(0, okProfile());
  await h.settle(1, okList([playlist('old')]));
  assert.equal(h.calls.profiles.length, 0);
  assert.equal(h.page.qqPlaylists.length, 0);
  assert.equal(h.calls.dispatch.length, 8);

  h.watchSource('qq');
  await flush();
  await h.settle(2, okProfile());
  await h.settle(3, okList([playlist('new')]));
  assert.equal(h.page.qqPlaylists[0].id, 'new');
  assert.equal(h.data.providerUsers.qq.nickname, 'QQ 用户');

  const ncm = await setup({ activeSource: 'netease' });
  ncm.component.created.call(ncm.page);
  ncm.component.activated.call(ncm.page);
  await flush();
  assert.equal(ncm.calls.dispatch.length, 16);
  assert.equal(ncm.calls.lyric.length, 2);
  assert.equal(ncm.calls.daily.length, 1);
  assert.equal(ncm.calls.provider.length, 0);
  assert.equal(ncm.page.show, true);
});

test('profile 失败保留缓存且 list 成功，重试可恢复公开资料', async () => {
  const cached = { ...PROFILE, nickname: '已缓存用户' };
  const h = await setup({
    cachedUser: cached,
    responder: call =>
      call.action === 'user.profile' ? fail('NETWORK_ERROR') : okList(),
  });
  const originalUser = h.data.user;
  const originalLiked = h.liked;
  h.component.created.call(h.page);
  await flush();
  assert.equal(h.data.providerUsers.qq, cached);
  assert.equal(h.data.user, originalUser);
  assert.equal(h.liked, originalLiked);
  assert.equal(h.page.qqProfileError, '公开资料未更新，请点击重试');
  assert.equal(h.page.qqPlaylists.length, 1);
  assert.equal(h.page.qqError, '');

  h.setResponder(successResponder);
  h.page.scheduleLoad();
  await flush();
  assert.equal(h.page.qqProfileError, '');
  assert.equal(h.data.providerUsers.qq.nickname, 'QQ 用户');
});

test('list 失败、意外 reject、空数组与重试均收口且不泄露原始响应', async () => {
  for (const mode of ['envelope', 'reject']) {
    const h = await setup({
      responder: call => {
        if (call.action === 'user.profile') return okProfile();
        return mode === 'reject'
          ? Promise.reject(new Error('qm_keyst=SECRET'))
          : fail('NETWORK_ERROR');
      },
    });
    h.component.created.call(h.page);
    await flush();
    assert.equal(
      h.page.qqError,
      mode === 'envelope' ? '网络异常，请稍后再试' : '歌单加载失败，请稍后重试'
    );
    assert.equal(h.page.qqLoading, false);
    assert.equal(h.page.show, true);
    assert.equal(h.page.qqPlaylists.length, 0);
    assert.doesNotMatch(h.page.qqError, /SECRET|qm_keyst/);
    h.setResponder(successResponder);
    h.page.scheduleLoad();
    await flush();
    assert.equal(h.page.qqError, '');
    assert.equal(h.page.qqPlaylists.length, 1);
  }

  const empty = await setup({
    responder: call =>
      call.action === 'user.profile' ? okProfile() : okList([]),
  });
  empty.component.created.call(empty.page);
  await flush();
  assert.equal(empty.page.qqError, '');
  assert.equal(empty.page.qqLoading, false);
  assert.deepEqual(plain(empty.page.qqPlaylists), []);
});

test('坏 Playlist 任一项均整批 PARSE_ERROR，不渲染部分数据', async () => {
  const invalidLists = [
    [null],
    [[]],
    [{}],
    [{ ...playlist(), id: undefined }],
    [{ ...playlist(), uid: undefined }],
    [{ ...playlist(), id: 1 }],
    [{ ...playlist(), uid: 1 }],
    [{ ...playlist(), source: 'netease' }],
    [playlist('valid'), { ...playlist('bad'), uid: '' }],
  ];
  for (const value of invalidLists) {
    const h = await setup({
      responder: call =>
        call.action === 'user.profile' ? okProfile() : okList(value),
    });
    h.component.created.call(h.page);
    await flush();
    assert.equal(h.page.qqError, '平台接口可能已变更，请稍后再试');
    assert.equal(h.page.qqLoading, false);
    assert.equal(h.page.show, true);
    assert.deepEqual(plain(h.page.qqPlaylists), []);
  }
});

test('任一请求 SESSION_EXPIRED 精确跳登录，不清资料不回退且旧组失效', async () => {
  for (const expiredAction of ['user.profile', 'playlist.list']) {
    const cached = { ...PROFILE, nickname: '已缓存用户' };
    const h = await setup({
      cachedUser: cached,
      responder: call =>
        call.action === expiredAction
          ? fail('SESSION_EXPIRED')
          : successResponder(call),
    });
    h.component.created.call(h.page);
    await flush();
    assert.deepEqual(plain(h.calls.routes), [
      { path: '/login/qq', query: { reason: 'expired' } },
    ]);
    assert.equal(h.data.activeSource, 'qq');
    assert.equal(
      h.data.providerUsers.qq.nickname,
      expiredAction === 'user.profile' ? '已缓存用户' : 'QQ 用户'
    );
    assert.equal(h.page.qqExpired, true);
    assert.equal(h.page.qqLoading, false);
    assert.equal(h.page.show, true);
  }
});

test('QQ DOM 仅只读组件，头像来源正确且真实歌单导航保留', async () => {
  const { view, instance } = await mount({ responder: successResponder });
  assert.ok(view.components.includes('ReadOnlyPlaylistGrid'));
  assert.ok(view.components.includes('AppImage'));
  assert.equal(view.components.includes('TrackList'), false);
  assert.equal(view.components.includes('CoverRow'), false);
  assert.equal(view.components.includes('MvRow'), false);
  assert.equal(view.components.includes('ContextMenu'), false);
  // QQ 库不再纯只读：提供「新建歌单」入口与歌单信息弹窗
  assert.deepEqual(
    view.events.filter(event => !['click', 'close', 'submit'].includes(event)),
    []
  );
  assert.ok(view.events.includes('click'), 'QQ 库提供新建歌单入口');
  assert.ok(
    view.images.some(image => image.source === 'qq' && image.size === 0)
  );
  assert.deepEqual(
    plain(
      STUBS.ReadOnlyPlaylistGrid.methods.playlistLink(playlist('playlist-1'))
    ),
    {
      name: 'playlist',
      params: { id: 'playlist-1' },
      query: { source: 'qq' },
    }
  );
  assert.ok(view.text.join(' ').includes('QQ 用户'));
  instance.$destroy();
});

test('无缓存 profile 失败使用安全昵称占位与重试，NCM 模板保持原组件', async () => {
  const qq = await mount({
    responder: call =>
      call.action === 'user.profile' ? fail('UPSTREAM_ERROR') : okList([]),
  });
  assert.ok(qq.view.text.join(' ').includes('QQ音乐用户'));
  assert.ok(qq.view.text.join(' ').includes('公开资料未更新，请点击重试'));
  assert.ok(qq.view.events.includes('click'));
  qq.instance.$destroy();

  const ncm = await mount({ activeSource: 'netease' });
  assert.equal(ncm.view.components.includes('ReadOnlyPlaylistGrid'), false);
  assert.ok(ncm.view.components.includes('TrackList'));
  assert.ok(ncm.view.components.includes('CoverRow'));
  ncm.instance.$destroy();
});
