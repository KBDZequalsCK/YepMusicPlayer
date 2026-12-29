/**
 * P1-D3 配置迁移、启动校正与路由边界自测。
 * 运行：node --experimental-vm-modules tests/provider-startup-p1.test.mjs
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const ROOT = new URL('../', import.meta.url);
const source = path => readFile(new URL(path, ROOT), 'utf8');

function storage(entries = {}) {
  const values = new Map(Object.entries(entries));
  const writes = [];
  return {
    values,
    writes,
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      writes.push({ key, value });
      values.set(key, value);
    },
  };
}

function synthetic(context, exports) {
  return new vm.SyntheticModule(
    Object.keys(exports),
    function () {
      for (const [key, value] of Object.entries(exports)) {
        this.setExport(key, value);
      }
    },
    { context }
  );
}

async function loadModule(path, context, mocks) {
  const module = new vm.SourceTextModule(await source(path), {
    context,
    identifier: new URL(path, ROOT).href,
  });
  const cache = new Map();
  await module.link(specifier => {
    if (!mocks[specifier]) throw new Error(`未知 mock 依赖：${specifier}`);
    if (!cache.has(specifier)) cache.set(specifier, mocks[specifier]());
    return cache.get(specifier);
  });
  await module.evaluate();
  return module;
}

async function loadMigration(store) {
  const context = vm.createContext({
    console: { debug() {} },
    process: { env: {} },
    window: { localStorage: store },
  });
  const module = await loadModule('src/store/initLocalStorage.js', context, {
    '@/utils/staticData': () => synthetic(context, { playlistCategories: [] }),
    '@/utils/shortcuts': () => synthetic(context, { default: [] }),
  });
  return module.namespace;
}

test('新装默认启用双平台，P0 配置只做一次加法迁移并保留其它字段', async () => {
  const freshStorage = storage();
  const fresh = await loadMigration(freshStorage);
  assert.deepEqual(Array.from(fresh.default.settings.enabledSources), [
    'netease',
    'qq',
  ]);
  assert.equal(fresh.default.settings.providerListVersion, 2);
  assert.equal(fresh.default.data.activeSource, 'netease');
  assert.equal(Object.keys(fresh.default.data.providerUsers).length, 0);
  assert.equal(freshStorage.writes.length, 0);

  const oldStorage = storage({
    settings: JSON.stringify({
      enabledSources: ['netease'],
      themeColor: 'blue',
      customSetting: 'keep',
    }),
    data: JSON.stringify({
      user: { nickname: '旧用户' },
      liked: { songs: [1] },
    }),
  });
  await loadMigration(oldStorage);
  const migratedSettings = JSON.parse(oldStorage.getItem('settings'));
  const migratedData = JSON.parse(oldStorage.getItem('data'));
  assert.deepEqual(migratedSettings, {
    enabledSources: ['netease', 'qq'],
    themeColor: 'blue',
    customSetting: 'keep',
    providerListVersion: 2,
  });
  assert.deepEqual(migratedData, {
    activeSource: 'netease',
    providerUsers: {},
    user: { nickname: '旧用户' },
    liked: { songs: [1] },
  });

  oldStorage.setItem(
    'settings',
    JSON.stringify({ ...migratedSettings, enabledSources: ['netease'] })
  );
  oldStorage.writes.length = 0;
  await loadMigration(oldStorage);
  assert.deepEqual(JSON.parse(oldStorage.getItem('settings')).enabledSources, [
    'netease',
  ]);
  assert.equal(
    oldStorage.writes.some(write => write.key === 'settings'),
    false
  );
});

test('version=2 后用户移除 QQ 与公开资料均不会被迁移覆盖', async () => {
  const store = storage({
    settings: JSON.stringify({
      enabledSources: ['netease'],
      providerListVersion: 2,
      themeColor: 'green',
    }),
    data: JSON.stringify({
      activeSource: 'qq',
      providerUsers: { qq: { nickname: 'QQ 用户' } },
      user: { nickname: '网易云用户' },
    }),
  });
  await loadMigration(store);
  assert.deepEqual(JSON.parse(store.getItem('settings')).enabledSources, [
    'netease',
  ]);
  assert.deepEqual(JSON.parse(store.getItem('data')), {
    activeSource: 'qq',
    providerUsers: { qq: { nickname: 'QQ 用户' } },
    user: { nickname: '网易云用户' },
  });
  assert.equal(
    store.writes.some(write => write.key === 'settings'),
    false
  );
});

async function loadRouter({
  active = 'netease',
  status = null,
  auth = {},
} = {}) {
  const calls = { status: 0, loose: 0, account: 0, toast: [] };
  const store = {
    state: { data: { activeSource: active } },
    commit(type, payload) {
      if (type === 'updateData') this.state.data[payload.key] = payload.value;
    },
    dispatch(type, text) {
      if (type === 'showToast') calls.toast.push(text);
    },
  };
  const context = vm.createContext({
    process: { env: { IS_ELECTRON: true } },
  });
  let guard;
  let instance;
  class VueRouter {
    constructor(options) {
      this.options = options;
      instance = this;
    }
    beforeEach(callback) {
      guard = callback;
    }
  }
  VueRouter.prototype.push = function () {
    return Promise.resolve();
  };
  const Vue = { use() {} };
  const module = await loadModule('src/router/index.js', context, {
    vue: () => synthetic(context, { default: Vue }),
    'vue-router': () => synthetic(context, { default: VueRouter }),
    '@/store': () => synthetic(context, { default: store }),
    '@/utils/auth': () =>
      synthetic(context, {
        isLooseLoggedIn() {
          calls.loose += 1;
          return !!auth.loose;
        },
        isAccountLoggedIn() {
          calls.account += 1;
          return !!auth.account;
        },
      }),
    '@/services/music': () =>
      synthetic(context, {
        getActiveSource: () => store.state.data.activeSource,
        async getStatus() {
          calls.status += 1;
          return status;
        },
      }),
  });
  assert.equal(module.namespace.default, instance);
  const routes = instance.options.routes;
  return {
    routes,
    store,
    calls,
    async navigate(to, from = { name: null }) {
      const input = {
        meta: {},
        query: {},
        params: {},
        fullPath: `/${to.name}`,
        ...to,
      };
      let destination;
      await guard(input, from, value => {
        destination = value;
      });
      return destination;
    },
  };
}

test('登录动态路由位于 account/username 后，netease 重定向且不挂载错误页面', async () => {
  const { routes } = await loadRouter();
  const names = routes.map(route => route.name);
  assert.ok(names.indexOf('loginProvider') > names.indexOf('loginAccount'));
  assert.ok(names.indexOf('loginProvider') > names.indexOf('loginUsername'));
  const loginProvider = routes.find(route => route.name === 'loginProvider');
  let target;
  loginProvider.beforeEnter(
    { params: { source: 'netease' } },
    {},
    value => (target = value)
  );
  assert.equal(target.path, '/login/account');
  loginProvider.beforeEnter({ params: { source: 'qq' } }, {}, value => {
    target = value;
  });
  assert.equal(target, undefined);
});

test('QQ logged_in 冷启动进入 library，且网易云未登录不会触发 NCM guard', async () => {
  const app = await loadRouter({
    active: 'qq',
    status: { available: true, state: 'logged_in' },
    auth: { loose: false, account: false },
  });
  assert.equal((await app.navigate({ name: 'home' })).name, 'library');
  assert.equal(
    await app.navigate({ name: 'library' }, { name: 'home' }),
    undefined
  );
  assert.equal(app.calls.loose + app.calls.account, 0);
  assert.equal(app.store.state.data.activeSource, 'qq');
});

test('QQ logged_out/expired 冷启动可停留在 QQ 首页，首页/发现/搜索/歌单详情免登录放行', async () => {
  for (const state of ['logged_out', 'expired']) {
    const app = await loadRouter({
      active: 'qq',
      status: { available: true, state },
    });
    // 冷启动未登录不再强制跳登录页，也不重定向去 library，留在 QQ 首页
    assert.equal(await app.navigate({ name: 'home' }), undefined);
    assert.equal(
      await app.navigate({ name: 'explore' }, { name: 'home' }),
      undefined
    );
    assert.equal(
      await app.navigate(
        { name: 'search', params: { keywords: 'QQ' } },
        { name: 'home' }
      ),
      undefined
    );
    assert.equal(
      await app.navigate(
        { name: 'playlist', params: { id: '12345' }, query: { source: 'qq' } },
        { name: 'home' }
      ),
      undefined
    );
    // 个人音乐库仍需登录：去 QQ 登录页，绝不自动回退网易云或触发网易云登录判断
    const target = await app.navigate({ name: 'library' }, { name: 'home' });
    assert.equal(target.name, 'loginProvider');
    assert.equal(target.params.source, 'qq');
    assert.equal(
      target.query.reason,
      state === 'expired' ? 'expired' : undefined
    );
    assert.equal(app.store.state.data.activeSource, 'qq');
    assert.equal(app.calls.loose + app.calls.account, 0);
  }
});

test('QQ 未登录平台隔离：网易云来源 URL 直达拒绝、网易云专属页面只提示不支持', async () => {
  const app = await loadRouter({
    active: 'qq',
    status: { available: true, state: 'logged_out' },
  });
  // 带 source=netease 的直达 URL 直接 providerMismatch，不查 QQ 状态也不发任何请求
  for (const name of ['playlist', 'search', 'home', 'explore']) {
    const target = await app.navigate({
      name,
      params: { id: '123', keywords: 'test' },
      query: { source: 'netease' },
    });
    assert.equal(target.name, 'providerMismatch');
  }
  assert.equal(app.calls.status, 0);

  // 网易云专属路由在 QQ（包括未登录）下只显示 providerUnsupported，不加载网易云内容
  for (const name of [
    'album',
    'artist',
    'artistMV',
    'mv',
    'searchType',
    'newAlbum',
    'likedSongs',
    'dailySongs',
  ]) {
    const target = await app.navigate({ name, meta: { requireLogin: true } });
    assert.equal(target.name, 'providerUnsupported');
    assert.equal(target.params.source, 'qq');
  }
  assert.equal(app.store.state.data.activeSource, 'qq');
  assert.equal(app.calls.loose + app.calls.account, 0);
});

test('QQ disabled/load_failed 进入不可用页，保留 active 且不调用 NCM 登录判断', async () => {
  for (const reason of ['disabled', 'load_failed']) {
    const app = await loadRouter({
      active: 'qq',
      status: { available: false, reason, state: 'logged_out' },
    });
    const target = await app.navigate({ name: 'library' });
    assert.equal(target.name, 'providerUnavailable');
    assert.equal(target.params.source, 'qq');
    assert.equal(app.store.state.data.activeSource, 'qq');
    assert.equal(app.calls.loose + app.calls.account, 0);
  }
});

test('非当前 source 直达只提示来源不匹配，零状态请求、零 NCM guard、零 active 切换', async () => {
  for (const active of ['netease', 'qq']) {
    const app = await loadRouter({
      active,
      status: { available: true, state: 'logged_in' },
    });
    const target = await app.navigate({
      name: 'playlist',
      query: { source: active === 'qq' ? 'netease' : 'qq' },
      meta: { requireLogin: true },
    });
    assert.equal(target.name, 'providerMismatch');
    assert.equal(app.calls.status, 0);
    assert.equal(app.calls.loose + app.calls.account, 0);
    assert.equal(app.store.state.data.activeSource, active);
  }
});

test('损坏 source 才恢复 netease 并提示；QQ 首页/发现可达且网易云 guard 保持分流', async () => {
  const corrupt = await loadRouter({ active: 'broken-source' });
  assert.equal(await corrupt.navigate({ name: 'home' }), undefined);
  assert.equal(corrupt.store.state.data.activeSource, 'netease');
  assert.equal(corrupt.calls.toast.length, 1);

  const qq = await loadRouter({
    active: 'qq',
    status: { available: true, state: 'logged_in' },
  });
  assert.equal(
    await qq.navigate({ name: 'home' }, { name: 'library' }),
    undefined
  );
  assert.equal(
    await qq.navigate({ name: 'explore' }, { name: 'home' }),
    undefined
  );

  const netease = await loadRouter({ active: 'netease' });
  assert.equal(
    (await netease.navigate({ name: 'library', meta: { requireLogin: true } }))
      .path,
    '/login/account'
  );
  assert.equal(netease.calls.status, 0);
});

async function loadMain({ local = 'netease', activeResult }) {
  const events = [];
  const store = {
    state: { data: { activeSource: local } },
    commit(type, payload) {
      events.push(`commit:${payload.value}`);
      if (type === 'updateData') this.state.data[payload.key] = payload.value;
    },
    dispatch(type, text) {
      if (type === 'showToast') events.push(`toast:${text}`);
    },
  };
  const context = vm.createContext({
    console: { log() {} },
    process: { env: {} },
    window: {},
    document: {},
    localStorage: {},
    indexedDB: {},
  });
  function Vue(options) {
    this.options = options;
    events.push('create');
  }
  Vue.use = () => {};
  Vue.config = {};
  Vue.prototype.$mount = function () {
    events.push('mount');
    return this;
  };
  const empty = () => synthetic(context, { default: {} });
  const module = await loadModule('src/main.js', context, {
    vue: () => synthetic(context, { default: Vue }),
    'vue-gtag': empty,
    './App.vue': empty,
    './router': empty,
    './store': () => synthetic(context, { default: store }),
    '@/locale': empty,
    '@/assets/icons': () => synthetic(context, {}),
    '@/utils/filters': () => synthetic(context, {}),
    './registerServiceWorker': () => synthetic(context, {}),
    '@/utils/common': () =>
      synthetic(context, { dailyTask: () => events.push('dailyTask') }),
    '@/assets/css/global.scss': () => synthetic(context, {}),
    nprogress: () => synthetic(context, { default: { configure() {} } }),
    '@/assets/css/nprogress.css': () => synthetic(context, {}),
    '@/services/music': () =>
      synthetic(context, {
        getActiveSource: () => store.state.data.activeSource,
        async getProviderActive() {
          events.push('provider:active');
          return activeResult;
        },
      }),
  });
  await module.namespace.ready;
  return { events, store };
}

test('挂载与 dailyTask 前以主进程 active 校正 mirror；QQ 不执行 NCM dailyTask', async () => {
  const app = await loadMain({
    local: 'netease',
    activeResult: { ok: true, data: { activeSource: 'qq' } },
  });
  assert.deepEqual(app.events, [
    'provider:active',
    'commit:qq',
    'create',
    'mount',
  ]);
  assert.equal(app.store.state.data.activeSource, 'qq');
});

test('web/IPC 不可用才使用本地 mirror，损坏 source 才恢复默认并提示', async () => {
  const fallback = await loadMain({
    local: 'qq',
    activeResult: { ok: false },
  });
  assert.deepEqual(fallback.events, ['provider:active', 'create', 'mount']);
  assert.equal(fallback.store.state.data.activeSource, 'qq');

  const corrupt = await loadMain({
    local: 'qq',
    activeResult: { ok: true, data: { activeSource: 'broken-source' } },
  });
  assert.equal(corrupt.store.state.data.activeSource, 'netease');
  assert.ok(corrupt.events.some(event => event.startsWith('toast:')));
  assert.ok(corrupt.events.includes('dailyTask'));
});

test('App 首屏 fetch 仅 netease 执行，loginProvider 隐藏播放器', async () => {
  const appSource = await source('src/App.vue');
  const script = appSource.match(/<script>([\s\S]*?)<\/script>/)[1];
  const context = vm.createContext({
    process: { env: {} },
    window: { addEventListener() {} },
  });
  let loose = true;
  const auth = {
    isLooseLoggedIn: () => loose,
    isAccountLoggedIn: () => true,
  };
  const module = new vm.SourceTextModule(script, { context });
  await module.link(specifier => {
    if (specifier === '@/utils/auth') return synthetic(context, auth);
    if (specifier === 'vuex') {
      return synthetic(context, { mapState: () => ({}) });
    }
    if (specifier === './electron/ipcRenderer') {
      return synthetic(context, { ipcRenderer() {} });
    }
    return synthetic(context, { default: {} });
  });
  await module.evaluate();
  const component = module.namespace.default;
  const dispatched = [];
  const ctx = {
    $store: {
      state: { data: { activeSource: 'qq' } },
      dispatch: action => dispatched.push(action),
    },
  };
  component.methods.fetchData.call(ctx);
  assert.equal(dispatched.length, 0);
  ctx.$store.state.data.activeSource = 'netease';
  component.methods.fetchData.call(ctx);
  assert.equal(dispatched.length, 7);
  loose = false;
  dispatched.length = 0;
  component.methods.fetchData.call(ctx);
  assert.equal(dispatched.length, 0);
  assert.equal(
    component.computed.showPlayer.call({
      $route: { name: 'loginProvider' },
    }),
    false
  );
});
