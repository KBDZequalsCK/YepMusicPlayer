import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test, { after } from 'node:test';
import vm from 'node:vm';
import { write } from '../src/electron/providers/sessionStore.js';
import { createQQApi } from '../src/electron/providers/qq/api.js';

const require = createRequire(import.meta.url);
const Vue = require('vue');
const compiler = require('vue-template-compiler');
Vue.config.silent = true;
Vue.config.productionTip = false;

const plain = v => JSON.parse(JSON.stringify(v));
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise(resolve => setImmediate(resolve));
  await Promise.resolve();
};
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ypm-speed-'));
const prevEnv = process.env.YPM_PROVIDER_SESSION_DIR;
process.env.YPM_PROVIDER_SESSION_DIR = tempBase;

after(() => {
  if (prevEnv === undefined) delete process.env.YPM_PROVIDER_SESSION_DIR;
  else process.env.YPM_PROVIDER_SESSION_DIR = prevEnv;
  fs.rmSync(tempBase, { recursive: true, force: true });
});

function loginAs(uin = '123456') {
  write('qq', {
    state: 'logged_in',
    tokens: { musicid: uin, musickey: 'key-' + uin },
    cookies: [
      { name: 'qqmusic_key', value: 'key-' + uin, domain: 'qq.com', path: '/' },
    ],
  });
}

function songRows(start, count) {
  return Array.from({ length: count }, (_, i) => ({
    songmid: `s-${start + i}`,
    songname: `Song ${start + i}`,
    interval: 100,
  }));
}

function detailPage(begin, count, total) {
  return {
    status: 200,
    data: {
      code: 0,
      req_0: {
        code: 0,
        data: {
          total_song_num: total,
          songlist: songRows(begin, count),
          dirinfo: { dirName: '测试歌单' },
        },
      },
    },
  };
}

// ---------------- 1. QQ 歌单并行分页 + 顺序与去重 ----------------

test('playlistDetail：第 1 页返回后剩余分页并发发起（非串行），乱序完成仍按原顺序组装', async () => {
  loginAs('123456');
  const calls = [];
  const pendingPages = new Map();
  const rawApi = createQQApi({
    createClient: () => ({
      jar: { all: () => [] },
      post: (url, body) => {
        calls.push({ url, body });
        const b = body.req_0.param.song_begin;
        if (b === 0) return Promise.resolve(detailPage(0, 100, 300));
        const d = deferred();
        pendingPages.set(b, d);
        return d.promise;
      },
    }),
  });

  const p = rawApi.playlistDetail('pl-parallel-1');
  await flush();
  assert.equal(
    calls.length,
    3,
    `第 1 页后应一次性并发发起 offset 100 与 200，实际 calls=${calls.length}`
  );
  assert.deepEqual(
    calls.map(c => c.body.req_0.param.song_begin),
    [0, 100, 200]
  );
  assert.ok(
    calls.every(c => c.body.req_0.param.song_num === 100),
    '保持 song_num=100 参数契约'
  );

  // 让 offset=200 先完成，offset=100 后完成
  pendingPages.get(200).resolve(detailPage(200, 100, 300));
  await flush();
  pendingPages.get(100).resolve(detailPage(100, 100, 300));
  const result = await p;
  assert.equal(result.tracks.length, 300);
  assert.equal(result.tracks[0].id, 's-0');
  assert.equal(result.tracks[100].id, 's-100');
  assert.equal(result.tracks[200].id, 's-200');
  assert.equal(result.tracks[299].id, 's-299');
  assert.equal(calls.length, 3, '达到 total_song_num 后不再多发请求');
});

test('playlistDetail：total 缺失时回退串行翻页直到短页，不漏曲目', async () => {
  loginAs('123456');
  const raws = [];
  const rawApi = createQQApi({
    createClient: () => ({
      jar: { all: () => [] },
      post: async (url, body) => {
        const b = body.req_0.param.song_begin;
        raws.push(b);
        if (b === 0) {
          return {
            status: 200,
            data: {
              code: 0,
              req_0: { code: 0, data: { songlist: songRows(0, 100) } },
            },
          };
        }
        return {
          status: 200,
          data: {
            code: 0,
            req_0: { code: 0, data: { songlist: songRows(b, 50) } },
          },
        };
      },
    }),
  });
  const res = await rawApi.playlistDetail('pl-unknown-total');
  assert.equal(res.tracks.length, 150);
  assert.deepEqual(raws, [0, 100]);
});

// ---------------- 2. playlist.vue 过期刷新后台静默更新（不清已有曲目） ----------------

test('playlist.vue：同歌单超过 30s 新鲜期后 activated 触发刷新，但旧曲目保留在屏直到新数据返回', async () => {
  loginAs('123456');
  const ns = await loadModuleExports('src/views/playlist.vue', {
    nprogress: { default: { start() {}, done() {} } },
    '@/api/playlist': {
      getPlaylistDetail: async () => ({
        playlist: { tracks: [], trackIds: [], creator: {} },
      }),
      subscribePlaylist: async () => ({}),
      deletePlaylist: async () => ({}),
      updatePlaylistName: async () => ({ code: 200 }),
      updatePlaylistDescription: async () => ({ code: 200 }),
    },
    '@/api/track': { getTrackDetail: async () => ({ songs: [] }) },
    '@/utils/auth': { isAccountLoggedIn: () => true },
    '@/utils/nativeAlert': { default: () => {} },
    '@/locale': { default: { t: k => k } },
    '@/services/music': {
      invokeProvider: async () => ({ ok: true, data: {} }),
    },
  });
  const component = ns.default;
  let invoked = 0;
  const deferredDetail = deferred();
  const page = {
    ...component.data(),
    $route: {
      name: 'playlist',
      params: { id: 'P100' },
      query: { source: 'qq' },
    },
    $store: {
      state: { player: {}, data: { activeSource: 'qq' } },
      dispatch() {},
      commit() {},
    },
    $nextTick: cb => Promise.resolve().then(cb),
  };
  Object.defineProperty(page, 'routeId', {
    get: () => page.$route.params.id,
  });
  Object.defineProperty(page, 'isQQ', { get: () => true });
  page.sourceMismatch = false;
  page.lifecycleActive = true;
  page.qqPlaylist = {
    id: 'P100',
    name: '旧标题',
    trackIds: [{ id: 'old' }],
    creator: {},
  };
  page.qqTracks = [{ id: 'old', source: 'qq', name: '旧曲目', ar: [], al: {} }];
  page.qqLoading = false;
  page.show = true;
  page.qqLoadedRouteId = 'P100';
  page.lastQQLoadedAt = Date.now() - 61_000; // 已过期
  for (const [k, fn] of Object.entries(component.methods))
    page[k] = fn.bind(page);
  page.invokeQQ = () => {
    invoked += 1;
    return deferredDetail.promise;
  };

  component.activated.call(page);
  await flush();
  await flush();
  assert.equal(invoked, 1, '过期后应后台重新拉取');
  assert.equal(
    page.qqTracks.length,
    1,
    '新数据返回前旧曲目仍在屏，不清空不转全屏加载'
  );

  deferredDetail.resolve({
    ok: true,
    data: {
      playlist: {
        id: 'P100',
        uid: 'qq:P100',
        source: 'qq',
        name: '新标题',
        coverImgUrl: '',
        description: '',
        trackCount: 1,
        subscribed: false,
        trackIds: [{ id: 'new' }],
        creator: {},
      },
      tracks: [
        {
          id: 'new',
          uid: 'qq:new',
          source: 'qq',
          name: '新曲目',
          ar: [{ id: 'ar1', name: '歌手' }],
          al: { id: 'al1', name: '专辑', picUrl: '' },
          alia: [],
          tns: [],
          dt: 1000,
          playable: false,
        },
      ],
    },
  });
  await flush();
  assert.equal(page.qqTracks.length, 1);
  assert.equal(page.qqTracks[0].id, 'new');
  assert.ok(page.lastQQLoadedAt > 0);
});

// ---------------- 3. httpClient keepAlive 共享 Agent 与跳过冗余 cookie 写盘 ----------------

test('httpClient：共享 keepAlive http/https Agent；相同 Set-Cookie 不重复同步落盘', () => {
  const script = `
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const Module = require('node:module');
    const origLoad = Module._load;
    const configs = [];
    let reqFn = null;
    let responseHeaders = { 'set-cookie': ['syncCookie=abc; Path=/'] };
    Module._load = function (request) {
      if (request === 'axios') {
        return {
          create(cfg) {
            configs.push(cfg);
            let okFn = x => x;
            let errFn = e => { throw e; };
            return {
              interceptors: {
                request: { use(fn) { if (fn) reqFn = fn; } },
                response: { use(ok, err) { if (ok) okFn = ok; if (err) errFn = err; } },
              },
              async request(c) {
                try {
                  const conf = await (reqFn ? reqFn({ headers: {}, ...c }) : Promise.resolve({ headers: {}, ...c }));
                  return await okFn({ status: 200, data: {}, headers: responseHeaders, config: conf });
                } catch (e) {
                  return errFn(e);
                }
              },
            };
          },
        };
      }
      return origLoad.apply(this, arguments);
    };
    (async () => {
      const { createHttpClient } = await import('./src/electron/providers/httpClient.js');
      const c1 = createHttpClient('qq');
      const c2 = createHttpClient('qq');
      await c1.post('https://u.y.qq.com/a', {});
      await c2.post('https://u.y.qq.com/a', {});
      assert.equal(configs.length, 2);
      assert.ok(configs[0].httpsAgent && configs[0].httpsAgent.keepAlive === true, 'httpsAgent 必须 keepAlive');
      assert.ok(configs[0].httpAgent && configs[0].httpAgent.keepAlive === true, 'httpAgent 必须 keepAlive');
      assert.equal(configs[0].httpsAgent, configs[1].httpsAgent, 'httpsAgent 跨 client 共享');

      // 第二次响应 Set-Cookie 完全相同 -> 不应再次 writeFileSync
      await c1.post('https://u.y.qq.com/a', {});
      let writes = 0;
      const origWrite = fs.writeFileSync;
      fs.writeFileSync = function (...args) { writes++; return origWrite.apply(this, args); };
      try {
        responseHeaders = { 'set-cookie': ['syncCookie2=def; Path=/'] };
        await c1.post('https://u.y.qq.com/a', {});
        const firstChangeWrites = writes;
        writes = 0;
        await c1.post('https://u.y.qq.com/a', {});
        assert.equal(firstChangeWrites > 0, true, 'cookie 变化应落盘');
        assert.equal(writes, 0, 'cookie 未变化不应重复写盘');
      } finally {
        fs.writeFileSync = origWrite;
      }
    })().catch(e => { console.error(e); process.exit(1); });
  `;
  execFileSync(process.execPath, ['-e', script], {
    cwd: path.resolve(new URL('..', import.meta.url).pathname),
    env: { ...process.env, YPM_PROVIDER_SESSION_DIR: tempBase },
    stdio: 'pipe',
  });
});

// ---------------- 4. 通用 SFC 脚本加载小工具 ----------------

function synthetic(context, exportsObject) {
  return new vm.SyntheticModule(
    Object.keys(exportsObject),
    function () {
      for (const [k, v] of Object.entries(exportsObject)) this.setExport(k, v);
    },
    { context }
  );
}

async function loadModuleExports(relative, moduleMap, globals = {}) {
  const rawSource = fs.readFileSync(
    new URL(`../${relative}`, import.meta.url),
    'utf8'
  );
  const source = relative.endsWith('.vue')
    ? compiler.parseComponent(rawSource).script.content
    : rawSource;
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {}, debug() {} },
    process: { env: { IS_ELECTRON: true } },
    setTimeout: () => 1,
    clearTimeout: () => {},
    ...globals,
  });
  const m = new vm.SourceTextModule(source, { context, identifier: relative });
  await m.link(specifier => {
    if (moduleMap[specifier]) return synthetic(context, moduleMap[specifier]);
    if (specifier === 'vuex') {
      return synthetic(context, {
        mapState: () => ({}),
        mapActions: () => ({}),
        mapMutations: () => ({}),
      });
    }
    if (specifier === 'vue') {
      return synthetic(context, { default: { use() {} } });
    }
    if (specifier.endsWith('.vue') || specifier.endsWith('.css')) {
      return synthetic(context, { default: {} });
    }
    throw new Error(`未 mock 依赖 ${relative} -> ${specifier}`);
  });
  await m.evaluate();
  return moduleMap ? m.namespace : m.namespace;
}

// ---------------- 5. 列表组件 loading 不清空已有列表 ----------------

test('ReadOnlyTrackList / ReadOnlyPlaylistGrid：有数据时 loading=true 仍显示列表而非整片“加载中”', async () => {
  function loadSimple(rel, extraArgs = {}) {
    const src = fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
    const sfc = compiler.parseComponent(src);
    const comp = compiler.compile(sfc.template.content);
    assert.deepEqual(comp.errors, []);
    const paramNames = Object.keys(extraArgs);
    const script = sfc.script.content
      .replace(/import\s+.*?\s+from\s+['"][^'"]+['"];?/g, '')
      .replace('export default', 'return');
    const options = new Function(...paramNames, script)(
      ...paramNames.map(k => extraArgs[k])
    );
    options.render = new Function(comp.render);
    options.staticRenderFns = comp.staticRenderFns.map(r => new Function(r));
    return options;
  }
  const AppImageStub = {
    name: 'AppImage',
    props: ['src', 'size', 'source', 'alt', 'fallback'],
  };
  const ContextMenuStub = {
    name: 'ContextMenu',
    render(h) {
      return h('div', this.$slots.default);
    },
  };

  const trackOpts = loadSimple('src/components/ReadOnlyTrackList.vue', {
    TrackRow: {
      name: 'TrackRow',
      props: ['track'],
      render(h) {
        return h('div', { class: 'track' }, this.track ? this.track.name : '');
      },
    },
    ContextMenu: ContextMenuStub,
  });
  const renderTrack = new Vue({
    ...trackOpts,
    propsData: {
      tracks: [
        {
          id: 'm1',
          uid: 'qq:m1',
          name: '已在屏曲目',
          ar: [],
          al: {},
          dt: 1000,
        },
      ],
      loading: true,
    },
    beforeCreate() {
      this.$store = {
        state: { liked: { qqSongs: [] }, player: {} },
        dispatch: () => Promise.resolve({ ok: true }),
      };
    },
  });
  const collectText = vnode => {
    if (!vnode) return '';
    return (
      (vnode.text || '') +
      ' ' +
      (vnode.children || []).map(collectText).join(' ') +
      ' ' +
      (vnode.componentOptions?.children || []).map(collectText).join(' ')
    );
  };
  const topHtml = collectText(renderTrack._render());
  // 曲目渲染在共享的 TrackRow 组件里：检查行组件收到的曲目数据
  const renderedNames = [];
  (function collect(vnode) {
    if (!vnode) return;
    if (vnode.componentOptions && vnode.componentOptions.tag === 'TrackRow') {
      renderedNames.push(vnode.componentOptions.propsData.track.name);
    }
    (vnode.children || []).forEach(collect);
  })(renderTrack._render());
  assert.deepEqual(
    renderedNames,
    ['已在屏曲目'],
    '有曲目时不应被 loading 占位替换'
  );
  assert.ok(!topHtml.includes('加载中...'), '有曲目时不应显示整片加载中');
  const trackHtml = topHtml;
  assert.ok(!trackHtml.includes('加载中...'), '有曲目时不应显示整片加载中');
  renderTrack.$destroy();

  const gridOpts = loadSimple('src/components/ReadOnlyPlaylistGrid.vue', {
    AppImage: AppImageStub,
  });
  const renderGrid = new Vue({
    ...gridOpts,
    propsData: {
      playlists: [
        {
          id: 'p1',
          uid: 'qq:p1',
          name: '已在屏歌单',
          coverImgUrl: '',
          trackCount: 3,
        },
      ],
      loading: true,
    },
  });
  const gridHtml = collectText(renderGrid._render());
  assert.ok(gridHtml.includes('已在屏歌单'), '有歌单时不应被 loading 占位替换');
  assert.ok(!gridHtml.includes('加载中...'), '有歌单时不应显示整片加载中');
  renderGrid.$destroy();
});

// ---------------- 6. explore.vue 分类标签本地切换 ----------------

test('explore.vue：QQ 下切换“我的歌单/推荐歌单”标签本地切换已有数据、不重发接口；目标无数据时才补拉', async () => {
  const ns = await loadModuleExports('src/views/explore.vue', {
    nprogress: { default: { start() {}, done() {} } },
    '@/api/playlist': {
      topPlaylist: async () => ({}),
      highQualityPlaylist: async () => ({}),
      toplists: async () => ({}),
    },
    '@/utils/staticData': { playlistCategories: {} },
    '@/utils/playList': { getRecommendPlayList: async () => [] },
    '@/services/music': {
      invokeProvider: async () => ({ ok: true, data: [] }),
    },
  });
  const component = ns.default;
  let loadCalls = 0;
  const nextCalls = [];
  const page = {
    isQQ: true,
    activeCategory: '推荐歌单',
    qqRecommendations: [{ id: 'r1' }],
    qqPlaylists: [{ id: 'my1' }],
    qqLoading: false,
    loadQQData() {
      loadCalls += 1;
    },
  };
  component.beforeRouteUpdate.call(
    page,
    { query: { category: '我的歌单' } },
    {},
    () => nextCalls.push(1)
  );
  assert.deepEqual(nextCalls, [1]);
  assert.equal(page.activeCategory, '我的歌单');
  assert.equal(loadCalls, 0, '目标数据已在内存中，切换标签不应重拉接口');

  page.qqPlaylists = [];
  component.beforeRouteUpdate.call(
    page,
    { query: { category: '我的歌单' } },
    {},
    () => nextCalls.push(1)
  );
  assert.equal(loadCalls, 1, '目标歌单为空且未加载时才补拉');
});

// ---------------- 7. playlist.vue 同歌单返回秒开、同歌单刷新不清屏 ----------------

test('playlist.vue：QQ 同歌单已加载且新鲜时 activated 不重拉；同歌单 loadQQ 刷新不清空已显示曲目', async () => {
  const ns = await loadModuleExports('src/views/playlist.vue', {
    nprogress: { default: { start() {}, done() {} } },
    '@/api/playlist': {
      getPlaylistDetail: async () => ({
        playlist: { tracks: [], trackIds: [], creator: {} },
      }),
      subscribePlaylist: async () => ({}),
      deletePlaylist: async () => ({}),
      updatePlaylistName: async () => ({ code: 200 }),
      updatePlaylistDescription: async () => ({ code: 200 }),
    },
    '@/api/track': { getTrackDetail: async () => ({ songs: [] }) },
    '@/utils/auth': { isAccountLoggedIn: () => true },
    '@/utils/nativeAlert': { default: () => {} },
    '@/locale': { default: { t: k => k } },
    '@/services/music': {
      invokeProvider: async () => ({ ok: true, data: {} }),
    },
  });
  const component = ns.default;
  const dispatchProvider = [];
  const page = {
    ...component.data(),
    $route: {
      name: 'playlist',
      params: { id: 'P100' },
      query: { source: 'qq' },
    },
    $store: {
      state: { player: {}, data: { activeSource: 'qq' } },
      dispatch() {},
      commit() {},
    },
    $nextTick: cb => Promise.resolve().then(cb),
  };
  Object.defineProperty(page, 'routeId', {
    get: () => page.$route.params.id,
  });
  Object.defineProperty(page, 'isQQ', { get: () => true });
  page.sourceMismatch = false;
  page.lifecycleActive = true;
  page.qqPlaylist = { id: 'P100', name: '已加载歌单', creator: {} };
  page.qqTracks = [{ id: 't1', source: 'qq' }];
  page.qqLoading = false;
  page.show = true;
  page.lastQQLoadedAt = Date.now();
  page.qqLoadedRouteId = 'P100';
  for (const [k, fn] of Object.entries(component.methods))
    page[k] = fn.bind(page);
  page.invokeQQ = async (action, params) => {
    dispatchProvider.push({ action, params });
    return {
      ok: true,
      data: { playlist: { id: 'P100', trackIds: [] }, tracks: [] },
    };
  };

  component.activated.call(page);
  await flush();
  assert.equal(
    dispatchProvider.length,
    0,
    '同歌单 30s 内返回 activated 不发 detail'
  );
  assert.equal(page.qqTracks.length, 1, '已有曲目保留在屏');

  // 强制刷新同歌单：在响应未返回前不能清空现有曲目
  page.invokeQQ = action => {
    dispatchProvider.push({ action });
    return new Promise(() => {});
  };
  page.loadQQ(123);
  assert.equal(page.qqTracks.length, 1, '同歌单后台刷新时已有曲目不清屏');
  assert.equal(page.show, true);

  // route 无 keepAlive 断言：playlist 路由开启 keepAlive
});

test('router：playlist 详情路由启用 keepAlive 缓存单个组件实例以保留页面状态', async () => {
  let routesCaptured = null;
  class FakeRouter {
    constructor(opts) {
      this.options = opts;
      routesCaptured = opts.routes;
    }
    beforeEach() {}
    afterEach() {}
  }
  await loadModuleExports(
    'src/router/index.js',
    {
      'vue-router': { default: FakeRouter },
      '@/utils/auth': {
        isLooseLoggedIn: () => true,
        isAccountLoggedIn: () => true,
      },
      '@/store': {
        default: {
          state: { data: { activeSource: 'netease' } },
          commit() {},
          dispatch() {},
        },
      },
      '@/services/music': {
        getActiveSource: () => 'netease',
        getStatus: async () => ({ state: 'logged_in', available: true }),
      },
    },
    { Vue: { use() {} } }
  );
  const playlistRoute = routesCaptured.find(r => r.name === 'playlist');
  assert.ok(playlistRoute.meta && playlistRoute.meta.keepAlive === true);
});

test('playlist.vue：keepAlive 离场到其他路由触发 $route.query.source watcher 时不得清空已缓存曲目或后台重载', async () => {
  let ncmDetailCalls = 0;
  const providerCalls = [];
  const nsWithNcm = await loadModuleExports('src/views/playlist.vue', {
    nprogress: { default: { start() {}, done() {} } },
    '@/api/playlist': {
      getPlaylistDetail: async id => {
        ncmDetailCalls += 1;
        return { playlist: { id, tracks: [], trackIds: [], creator: {} } };
      },
      subscribePlaylist: async () => ({}),
      deletePlaylist: async () => ({}),
      updatePlaylistName: async () => ({ code: 200 }),
      updatePlaylistDescription: async () => ({ code: 200 }),
    },
    '@/api/track': { getTrackDetail: async () => ({ songs: [] }) },
    '@/utils/auth': { isAccountLoggedIn: () => true },
    '@/utils/nativeAlert': { default: () => {} },
    '@/locale': { default: { t: k => k } },
    '@/services/music': {
      invokeProvider: async (source, action, params) => {
        providerCalls.push({ action, params });
        return {
          ok: true,
          data: { playlist: { id: params.id, trackIds: [] }, tracks: [] },
        };
      },
    },
  });
  const comp = nsWithNcm.default;
  const page = {
    ...comp.data(),
    $route: {
      name: 'playlist',
      params: { id: 'P100' },
      query: { source: 'qq' },
    },
    data: { activeSource: 'qq', user: {}, likedSongPlaylistID: 0 },
    $store: {
      state: { player: {}, data: { activeSource: 'qq' } },
      dispatch: () => Promise.resolve(),
      commit() {},
    },
    $nextTick: cb => Promise.resolve().then(cb),
    $router: { push() {} },
  };
  for (const [k, getter] of Object.entries(comp.computed)) {
    if (k === 'player') continue;
    Object.defineProperty(page, k, {
      get: getter.bind(page),
      configurable: true,
    });
  }
  for (const [k, fn] of Object.entries(comp.methods)) {
    page[k] = fn.bind(page);
  }

  // 初始 QQ 歌单已加载完成在屏
  page.qqPlaylist = { id: 'P100', name: '歌单', creator: {}, trackIds: [] };
  page.qqTracks = [{ id: 't1', source: 'qq' }];
  page.lastQQLoadedAt = Date.now();
  page.show = true;
  page.lifecycleActive = true;

  // 路由切去 /explore（query.source 从 'qq' 变为 undefined）：
  // 模拟真实 Vue 更新顺序：路由响应式先变，watcher 先于 deactivated 执行
  page.$route = { name: 'explore', params: {}, query: {} };
  comp.watch['$route.query.source'].call(page);
  comp.deactivated.call(page);

  assert.equal(
    page.qqTracks.length,
    1,
    '离场到非歌单页不应清空 keepAlive 缓存中的 qqTracks'
  );
  assert.equal(
    page.lastQQLoadedAt > 0,
    true,
    '离场到非歌单页不应清零 lastQQLoadedAt'
  );
  await flush();
  assert.equal(
    providerCalls.length,
    0,
    '离场到非歌单页不应后台发起 playlist.detail'
  );
  assert.equal(ncmDetailCalls, 0);

  // 再模拟网易云 keepAlive 离场（query.source 变化触发 watcher）：不应拿 explore 的 undefined id 去拉详情
  const ncmPage = {
    ...page,
    $route: { name: 'playlist', params: { id: '777' }, query: {} },
    data: { activeSource: 'netease', user: {}, likedSongPlaylistID: 0 },
    lifecycleActive: true,
    tracks: [{ id: 1 }],
    show: true,
  };
  for (const [k, getter] of Object.entries(comp.computed)) {
    if (k === 'player') continue;
    Object.defineProperty(ncmPage, k, {
      get: getter.bind(ncmPage),
      configurable: true,
    });
  }
  for (const [k, fn] of Object.entries(comp.methods)) {
    ncmPage[k] = fn.bind(ncmPage);
  }
  ncmPage.$route = { name: 'explore', params: {}, query: {} };
  comp.watch['$route.query.source'].call(ncmPage);
  comp.deactivated.call(ncmPage);
  await flush();
  assert.equal(
    ncmDetailCalls,
    0,
    '离开歌单路由到 explore 不得用 undefined id 调网易云歌单详情'
  );
});

test('playlist.vue：离开再返回同一歌单时 routeId/query.source watcher 无论先于或后于 activated 都不重复拉取', async () => {
  const runScenario = async watchersFirst => {
    let detailCalls = 0;
    const ns = await loadModuleExports('src/views/playlist.vue', {
      nprogress: { default: { start() {}, done() {} } },
      '@/api/playlist': {
        getPlaylistDetail: async () => ({
          playlist: { tracks: [], trackIds: [], creator: {} },
        }),
        subscribePlaylist: async () => ({}),
        deletePlaylist: async () => ({}),
        updatePlaylistName: async () => ({ code: 200 }),
        updatePlaylistDescription: async () => ({ code: 200 }),
      },
      '@/api/track': { getTrackDetail: async () => ({ songs: [] }) },
      '@/utils/auth': { isAccountLoggedIn: () => true },
      '@/utils/nativeAlert': { default: () => {} },
      '@/locale': { default: { t: k => k } },
      '@/services/music': {
        invokeProvider: async () => ({ ok: true, data: {} }),
      },
    });
    const comp = ns.default;
    const makeTrack = id => ({
      id,
      uid: 'qq:' + id,
      source: 'qq',
      name: '曲目' + id,
      dt: 1000,
      al: { id: 'al1', name: '专辑', picUrl: '' },
      ar: [{ id: 'ar1', name: '歌手' }],
      alia: [],
      tns: [],
      playable: false,
    });
    const page = {
      ...comp.data(),
      $route: {
        name: 'playlist',
        params: { id: 'P100' },
        query: { source: 'qq' },
      },
      data: { activeSource: 'qq', user: {}, likedSongPlaylistID: 0 },
      player: { playQQTrack() {} },
      $store: {
        state: { player: {}, data: { activeSource: 'qq' } },
        dispatch: () => Promise.resolve(),
        commit() {},
      },
      $nextTick: cb => Promise.resolve().then(cb),
    };
    for (const [k, getter] of Object.entries(comp.computed)) {
      if (k === 'player' || k === 'data') continue;
      Object.defineProperty(page, k, {
        get: getter.bind(page),
        configurable: true,
      });
    }
    for (const [k, fn] of Object.entries(comp.methods)) page[k] = fn.bind(page);
    page.invokeQQ = async action => {
      if (action === 'playlist.detail') detailCalls += 1;
      return {
        ok: true,
        data: {
          playlist: {
            id: 'P100',
            uid: 'qq:P100',
            source: 'qq',
            name: '歌单',
            coverImgUrl: '',
            description: '',
            creator: {},
            trackCount: 1,
            subscribed: false,
            trackIds: [{ id: 't1' }],
          },
          tracks: [makeTrack('t1')],
        },
      };
    };

    // 初始进入完成加载
    comp.created.call(page);
    await flush();
    await flush();
    await flush();
    assert.equal(page.qqTracks.length, 1, '初始应已加载 1 首');
    assert.equal(detailCalls, 1, `初始应只拉 1 次 detail，实际 ${detailCalls}`);

    // 离开到 /explore：触发 watchers 与 deactivated
    page.$route = { name: 'explore', params: {}, query: {} };
    comp.watch.routeId.call(page);
    comp.watch['$route.query.source'].call(page);
    comp.deactivated.call(page);
    await flush();
    assert.equal(page.qqTracks.length, 1, '离场后缓存曲目应保留');

    // 返回 /playlist/P100?source=qq
    page.$route = {
      name: 'playlist',
      params: { id: 'P100' },
      query: { source: 'qq' },
    };
    const fireWatchers = () => {
      comp.watch.routeId.call(page, 'P100');
      comp.watch['$route.query.source'].call(page, 'qq');
    };
    if (watchersFirst) {
      fireWatchers();
      comp.activated.call(page);
    } else {
      comp.activated.call(page);
      fireWatchers();
    }
    await flush();
    await flush();
    await flush();
    assert.equal(
      detailCalls,
      1,
      `${
        watchersFirst ? 'watcher先' : 'activated先'
      } 返回同歌单不应新增 detail 请求`
    );
    assert.equal(page.qqTracks.length, 1, '返回同歌单曲目应保留');
    assert.equal(page.show, true);
  };
  await runScenario(true);
  await runScenario(false);
});

// ---------------- 8. search.vue 完成态返回不重拉、在途返回补拉 ----------------

test('search.vue：已有结果时重新拉取保持 show=true 不闪白，首次无结果才隐藏等待', async () => {
  const ns = await loadModuleExports(
    'src/views/search.vue',
    {
      nprogress: { default: { start() {}, done() {} } },
      '@/api/track': {
        getTrackDetail: async () => ({ songs: [{ id: 11, name: 'detail' }] }),
      },
      '@/api/others': { search: async () => ({ result: {} }) },
      '@/services/music': {
        invokeProvider: async () => ({
          ok: true,
          data: { tracks: [], total: 0 },
        }),
      },
    },
    { setTimeout: () => 99, clearTimeout: () => {} }
  );
  const component = ns.default;
  const makePage = tracksInit => {
    const page = {
      ...component.data(),
      $route: { params: { keywords: '周杰伦' } },
      keywords: '周杰伦',
      isQQ: false,
      tracks: tracksInit,
      $nextTick: cb => Promise.resolve().then(cb),
    };
    for (const [k, fn] of Object.entries(component.methods)) {
      page[k] = fn.bind(page);
    }
    page.search = type =>
      Promise.resolve({
        type,
        result: {
          songs: [{ id: 11, name: 's' }],
          artists: [{ id: 2, name: 'a' }],
          albums: [{ id: 3, name: 'al' }],
          playlists: [{ id: 4, name: 'pl' }],
          mvs: [],
        },
      });
    return page;
  };

  // 首次无结果：getData 同步设 show=false
  const fresh = makePage([]);
  fresh.show = true;
  component.methods.getData.call(fresh);
  assert.equal(fresh.show, false, '首次无结果才隐藏等待');
  await flush();

  // 已有结果切走再切回：activated 后台补拉期间 show 始终 true、tracks 保留
  const page = makePage([]);
  page.show = false;
  component.created.call(page);
  await flush();
  await flush();
  assert.equal(page.show, true);
  const trackCountBefore = page.tracks.length;
  component.deactivated.call(page);
  component.activated.call(page);
  assert.equal(
    page.show,
    true,
    '后台补拉瞬间不应把 show 置 false 造成整页闪白'
  );
  assert.ok(
    page.tracks.length === trackCountBefore && trackCountBefore > 0,
    '补拉期间原有曲目保持显示'
  );
  await flush();
  assert.equal(page.show, true);
});

// ---------------- 9. 网易云读接口走 2 分钟缓存 & getAlbum 不重复请求 ----------------

test('getAlbum：缓存未命中只发 1 次请求（去掉孤儿 fetchLatest），命中缓存返回缓存数据', async () => {
  let netCalls = 0;
  let cachedValue = null;
  const ns = await loadModuleExports('src/api/album.js', {
    '@/utils/request': {
      default: async () => {
        netCalls += 1;
        return { songs: [], privileges: [] };
      },
    },
    '@/utils/common': { mapTrackPlayableStatus: x => x },
    '@/utils/db': {
      cacheAlbum() {},
      getAlbumFromCache: async () => cachedValue,
    },
  });
  const r1 = await ns.getAlbum(123);
  assert.ok(r1 && Array.isArray(r1.songs));
  assert.equal(netCalls, 1, `缓存未命中只应请求一次，实际 ${netCalls} 次`);

  cachedValue = { songs: [{ id: 1 }], fromCache: true };
  const r2 = await ns.getAlbum(123);
  assert.equal(r2.fromCache, true);
  assert.equal(netCalls, 1, '命中 Dexie 缓存不应额外重复拉取');
});

test('读接口不再每次塞 timestamp 绕过 NCM 缓存；写接口保留 timestamp', async () => {
  const calls = [];
  const reqMock = async cfg => {
    calls.push(cfg);
    if (cfg.url === '/album') return { songs: [], privileges: [] };
    if (cfg.url === '/artists') return { hotSongs: [] };
    if (cfg.url === '/playlist/detail')
      return { playlist: { tracks: [], trackIds: [] } };
    if (cfg.url === '/recommend/resource') return { recommend: [] };
    return { code: 200 };
  };
  const playlistNs = await loadModuleExports('src/api/playlist.js', {
    '@/utils/request': { default: reqMock },
    '@/utils/common': { mapTrackPlayableStatus: x => x },
  });
  const albumNs = await loadModuleExports('src/api/album.js', {
    '@/utils/request': { default: reqMock },
    '@/utils/common': { mapTrackPlayableStatus: x => x },
    '@/utils/db': { cacheAlbum() {}, getAlbumFromCache: async () => null },
  });
  const artistNs = await loadModuleExports('src/api/artist.js', {
    '@/utils/request': { default: reqMock },
    '@/utils/common': { mapTrackPlayableStatus: x => x },
    '@/utils/auth': { isAccountLoggedIn: () => true },
    '@/api/track': { getTrackDetail: async () => ({ songs: [] }) },
  });
  const userNs = await loadModuleExports('src/api/user.js', {
    '@/utils/request': { default: reqMock },
  });
  const mvNs = await loadModuleExports('src/api/mv.js', {
    '@/utils/request': { default: reqMock },
  });

  await playlistNs.getPlaylistDetail(123); // 默认缓存
  await playlistNs.dailyRecommendPlaylist();
  await albumNs.albumDynamicDetail(123);
  await artistNs.getArtist(123);
  await userNs.likedAlbums({ limit: 20 });
  await userNs.likedArtists({ limit: 20 });
  await userNs.likedMVs({ limit: 20 });
  await userNs.cloudDisk({ limit: 20 });
  await mvNs.mvDetail(123);

  for (const c of calls) {
    assert.ok(
      !c.params || c.params.timestamp === undefined,
      `读接口 ${c.url} 不应默认带 timestamp 绕过缓存`
    );
  }

  // 强制刷新参数与写接口仍保留 timestamp 能力
  calls.length = 0;
  await playlistNs.getPlaylistDetail(123, true);
  await userNs.cloudDiskTrackDelete(1);
  await mvNs.likeAMV({ mvid: 1, t: 1 });
  await userNs.userLikedSongsIDs(123); // /likelist 保留 timestamp 防喜欢状态被旧缓存回滚
  for (const c of calls) {
    assert.ok(
      c.params && typeof c.params.timestamp === 'number',
      `${c.url} 强制刷新/写操作应保留 timestamp`
    );
  }

  // playlist.vue 普通加载不再传 noCache=true
  const plSource = fs.readFileSync(
    new URL('../src/views/playlist.vue', import.meta.url),
    'utf8'
  );
  const loadDataBody = plSource.slice(
    plSource.indexOf('    loadData(id, next = undefined) {'),
    plSource.indexOf('    loadMore(loadNum = 100)')
  );
  assert.doesNotMatch(
    loadDataBody,
    /getPlaylistDetail\([^)]*,\s*true\)/,
    'playlist.vue 普通加载不得强制 noCache=true'
  );
});

test('getRecommendPlayList：特殊歌单详情并行拉取且走缓存、不串行 await 阻塞首页', async () => {
  const started = [];
  const deferreds = [];
  const ns = await loadModuleExports('src/utils/playList.js', {
    '../router': { default: { push() {} } },
    '../store/state': { default: { user: {} } },
    '@/api/playlist': {
      recommendPlaylist: async () => ({ result: [] }),
      dailyRecommendPlaylist: async () => ({
        recommend: [{ id: 3136952023 }, { id: 2829883282 }],
      }),
      getPlaylistDetail: id => {
        started.push(id);
        const d = deferred();
        deferreds.push(d);
        return d.promise.then(data => ({
          playlist: { name: `name-${id}`, coverImgUrl: 'pic', ...data },
        }));
      },
    },
    '@/utils/auth': { isAccountLoggedIn: () => true },
  });
  const p = ns.getRecommendPlayList(10, false);
  await flush();
  assert.deepEqual(plain(started), [3136952023, 2829883282]);
  assert.equal(deferreds.length, 2, '两个特殊歌单详情已同时发起');
  assert.equal(deferreds.length, 2);
  // 并发发起意味着未 resolve 任何一个时两个都已调用（串行 await 时第 2 个不会发起）
  assert.equal(
    started.length,
    2,
    '串行 for-await 时第二个请求不会在第一个 resolve 前发出'
  );
  deferreds.forEach(d => d.resolve({}));
  const result = await p;
  assert.equal(result.length, 2);
  assert.equal(result[0].name, 'name-3136952023');
});

test('store fetchLikedPlaylist：默认走缓存不带 timestamp，传 true 强制刷新带 timestamp', async () => {
  const calls = [];
  const ns = await loadModuleExports('src/store/actions.js', {
    '@/utils/auth': {
      isAccountLoggedIn: () => true,
      isLooseLoggedIn: () => true,
    },
    '@/api/track': {
      likeATrack: async () => ({}),
      getTrackDetail: async () => ({ songs: [] }),
    },
    '@/api/playlist': {
      getPlaylistDetail: async () => ({ playlist: { trackIds: [] } }),
    },
    '@/api/user': {
      userPlaylist: async params => {
        calls.push(params);
        return { playlist: [{ id: 100 }] };
      },
      userPlayHistory: async () => ({}),
      userLikedSongsIDs: async () => ({ ids: [] }),
      likedAlbums: async () => ({}),
      likedArtists: async () => ({}),
      likedMVs: async () => ({}),
      cloudDisk: async () => ({}),
      userAccount: async () => ({}),
    },
    '@/services/music/remote': {
      invokeProvider: async () => ({ ok: true, data: {} }),
    },
  });
  const state = { liked: { playlists: [] }, data: { user: { userId: 1 } } };
  const commit = () => {};
  await ns.default.fetchLikedPlaylist({ state, commit });
  await ns.default.fetchLikedPlaylist({ state, commit }, true);
  assert.equal(calls[0].timestamp, undefined, '默认拉取不带 timestamp');
  assert.equal(
    typeof calls[1].timestamp,
    'number',
    'forceRefresh=true 带 timestamp'
  );
});

test('library.vue：QQ 歌单已在屏且新鲜时 activated 秒开不重拉；loadQQ 不清空已有列表', async () => {
  const ns = await loadModuleExports('src/views/library.vue', {
    '@/utils/common': { randomNum: () => 1, dailyTask: () => {} },
    '@/utils/auth': { isAccountLoggedIn: () => true },
    '@/api/user': { uploadSong: async () => ({}) },
    '@/api/track': { getLyric: async () => ({}) },
    nprogress: { default: { start() {}, done() {} } },
    '@/locale': { default: { t: k => k } },
    '@/services/music': {
      getProviderUser: () => null,
      invokeProvider: async () => ({ ok: true, data: [] }),
      setProviderUser: () => true,
    },
  });
  const component = ns.default;
  let scheduleCalls = 0;
  const page = {
    ...component.data(),
    isQQ: true,
    lifecycleActive: true,
    qqPlaylists: [{ id: 'p1', uid: 'qq:p1', source: 'qq' }],
    lastQQPlaylistsAt: Date.now(),
    $parent: { $refs: { scrollbar: { restorePosition() {} } } },
    $store: {
      state: { liked: { songsWithDetails: [] } },
      dispatch: () => Promise.resolve(),
    },
  };
  for (const [k, fn] of Object.entries(component.methods)) {
    page[k] = fn.bind(page);
  }
  page.scheduleLoad = () => {
    scheduleCalls += 1;
  };
  component.activated.call(page);
  await flush();
  assert.equal(
    scheduleCalls,
    0,
    '已有 QQ 歌单且 30s 内加载过时切回直接显示不重拉'
  );
  assert.equal(page.show, true);

  // loadQQ 静默刷新不清空 qqPlaylists
  const ctx = {
    qqPlaylists: [{ id: 'p1' }],
    show: true,
    qqLoading: false,
    resetQQ() {
      this.qqPlaylists = [];
    },
    loadQQProfile() {},
    loadQQPlaylists() {},
  };
  component.methods.loadQQ.call(ctx, 1);
  assert.equal(
    ctx.qqPlaylists.length,
    1,
    'loadQQ 刷新不得清空已有 qqPlaylists'
  );
});
