/**
 * P1-E2 QQ 搜索只读分支自测（fixture/mock，不代表真实 QQ 搜索可用）。
 * 运行：node --experimental-vm-modules tests/search-qq-p1.test.mjs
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

const STUBS = {
  RouterLink: {
    name: 'RouterLink',
    props: { to: { type: String, default: '' } },
    render(h) {
      return h('a', {}, this.$slots.default);
    },
  },
  SvgIcon: { name: 'SvgIcon', props: { iconClass: { type: String } } },
  TrackList: {
    name: 'TrackList',
    props: { tracks: { type: Array }, type: { type: String } },
  },
  MvRow: { name: 'MvRow', props: { mvs: { type: Array } } },
  CoverRow: { name: 'CoverRow', props: { items: { type: Array } } },
  ReadOnlyTrackList: {
    name: 'ReadOnlyTrackList',
    props: {
      tracks: { type: Array },
      loading: { type: Boolean },
      total: { type: Number },
      emptyText: { type: String },
      playable: { type: Boolean },
    },
  },
};

const SFC_URL = new URL('../src/views/search.vue', import.meta.url);
const SFC_SOURCE = await readFile(SFC_URL, 'utf8');
const SFC = compiler.parseComponent(SFC_SOURCE);
const SCRIPT = SFC.script.content;
const COMPILED = compiler.compile(SFC.template.content);
assert.deepEqual(COMPILED.errors, []);

const NCM_RESULTS = {
  100: { artists: [{ id: 1 }] },
  10: { albums: [{ id: 2 }] },
  1: { songs: [{ id: 11 }, { id: 12 }] },
  1004: { mvs: [{ id: 3 }] },
  1000: { playlists: [{ id: 4 }] },
};

function qqTrack(id) {
  return {
    id: String(id),
    uid: `qq:${id}`,
    source: 'qq',
    name: `歌曲${id}`,
    dt: 1000,
    al: { id: 'al', name: '专辑', picUrl: '' },
    ar: [{ id: 'ar', name: '歌手' }],
    playable: false,
  };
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
  for (let i = 0; i < 16; i += 1) await Promise.resolve();
}

async function setup({
  activeSource = 'qq',
  keywords = '周杰伦',
  auto,
  ncmSearch,
} = {}) {
  const calls = {
    ncmSearch: [],
    ncmDetail: [],
    provider: [],
    player: [],
    toast: [],
  };
  const pending = [];
  const ncmPending = [];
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
      ['mapActions'],
      function () {
        this.setExport('mapActions', () => ({
          showToast: message => calls.toast.push(message),
        }));
      },
      { context }
    ),
    '@/api/track': new vm.SyntheticModule(
      ['getTrackDetail'],
      function () {
        this.setExport('getTrackDetail', ids => {
          calls.ncmDetail.push(ids);
          return Promise.resolve({ songs: [{ id: 11, name: 'detail' }] });
        });
      },
      { context }
    ),
    '@/api/others': new vm.SyntheticModule(
      ['search'],
      function () {
        this.setExport('search', params => {
          calls.ncmSearch.push(params);
          if (ncmSearch) {
            const d = deferred();
            ncmPending.push({ ...d, params });
            return d.promise;
          }
          return Promise.resolve({ result: NCM_RESULTS[params.type] });
        });
      },
      { context }
    ),
    '@/services/music': new vm.SyntheticModule(
      ['invokeProvider'],
      function () {
        this.setExport('invokeProvider', (source, action, params) => {
          const call = { source, action, params };
          calls.provider.push(call);
          if (action !== 'search.tracks') {
            // 专辑/歌手/歌单分区直接返回空结果：pending 队列只保留歌曲请求，
            // 便于按原来的下标 settle 歌曲响应
            return Promise.resolve({
              ok: true,
              data: { albums: [], artists: [], playlists: [] },
            });
          }
          if (auto !== undefined) {
            const value = typeof auto === 'function' ? auto(call) : auto;
            return Promise.resolve(value);
          }
          const d = deferred();
          pending.push({ ...d, call });
          return d.promise;
        });
      },
      { context }
    ),
    nprogress: new vm.SyntheticModule(
      ['default'],
      function () {
        this.setExport('default', { start() {}, done() {} });
      },
      { context }
    ),
    '@/components/TrackList.vue': stub('TrackList'),
    '@/components/MvRow.vue': stub('MvRow'),
    '@/components/CoverRow.vue': stub('CoverRow'),
    '@/components/ReadOnlyTrackList.vue': stub('ReadOnlyTrackList'),
  };

  await componentModule.link(specifier => {
    const mod = modules[specifier];
    if (!mod) throw new Error(`未知 mock 依赖：${specifier}`);
    return mod;
  });
  await componentModule.evaluate();
  const component = componentModule.namespace.default;

  const route = { params: { keywords } };
  const store = {
    state: {
      data: { activeSource },
      player: {
        playQQTrack: (track, list, id) =>
          calls.player.push({ method: 'playQQTrack', track, list, id }),
        appendTrackToPlayerList: track =>
          calls.player.push({ method: 'appendTrackToPlayerList', track }),
        replacePlaylist: (...args) =>
          calls.player.push({ method: 'replacePlaylist', args }),
      },
    },
  };
  const page = {
    ...component.data(),
    $store: store,
    $route: route,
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
    calls,
    pending,
    ncmPending,
    route,
    store,
    setKeywords(value) {
      route.params.keywords = value;
    },
    setSource(value) {
      store.state.data.activeSource = value;
    },
    watchKeywords(value) {
      route.params.keywords = value;
      component.watch.keywords.call(page, value);
    },
    watchSource(value) {
      store.state.data.activeSource = value;
      component.watch.isQQ.call(page, value === 'qq');
    },
    async settle(index, envelope) {
      pending[index].resolve(envelope);
      await flush();
    },
    async rejectProvider(index, error) {
      pending[index].reject(error);
      await flush();
    },
    async settleNcm(index, result) {
      ncmPending[index].resolve(result);
      await flush();
    },
    async rejectNcm(index, error) {
      ncmPending[index].reject(error);
      await flush();
    },
  };
}

// QQ 搜索现在并行请求四类结果（歌曲/专辑/歌手/歌单），
// 断言时按 search.tracks 计数，分区请求数单独校验。
function trackCallCount(h) {
  return h.calls.provider.filter(call => call.action === 'search.tracks')
    .length;
}
function sectionCallCount(h) {
  return h.calls.provider.filter(call => call.action !== 'search.tracks')
    .length;
}

function ok(tracks, total) {
  return { ok: true, data: { tracks, total } };
}

// 页面状态由 VM context 创建，跨 realm 直接 deepStrictEqual 会因原型不同失败
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function fail(code, message = 'raw upstream body qm_keyst=SECRET') {
  return { ok: false, error: { code, message, retryable: false } };
}

test('QQ 分支只发一次 search.tracks，NCM 请求数为 0', async () => {
  const h = await setup({ keywords: '周杰伦' });
  h.component.created.call(h.page);
  await flush();

  assert.equal(h.calls.ncmSearch.length, 0);
  assert.equal(h.calls.ncmDetail.length, 0);
  assert.equal(trackCallCount(h), 1);
  // 歌曲之外，专辑/歌手/歌单三个分区各发一次
  assert.equal(sectionCallCount(h), 3);
  assert.deepEqual(
    h.calls.provider
      .filter(call => call.action !== 'search.tracks')
      .map(call => call.action)
      .sort(),
    ['search.albums', 'search.artists', 'search.playlists']
  );
  assert.deepEqual(plain(h.calls.provider[0]), {
    source: 'qq',
    action: 'search.tracks',
    params: { keywords: '周杰伦', limit: 50, offset: 0 },
  });
  assert.equal(h.page.qqLoading, true);

  await h.settle(0, ok([qqTrack(1)], 3));
  assert.equal(h.page.qqLoading, false);
  assert.equal(h.page.qqTracks.length, 1);
  assert.equal(h.page.qqTotal, 3);
  assert.equal(h.page.qqError, '');
  assert.equal(h.page.show, true);
  assert.equal(h.calls.ncmSearch.length, 0);
  assert.equal(h.calls.ncmDetail.length, 0);
  assert.equal(h.calls.player.length, 0);
});

test('QQ 空结果与 total 未知都不伪造数据', async () => {
  const empty = await setup({ auto: ok([], 0) });
  empty.component.created.call(empty.page);
  await flush();
  assert.deepEqual(plain(empty.page.qqTracks), []);
  assert.equal(empty.page.qqTotal, 0);
  assert.equal(empty.page.qqError, '');
  assert.equal(empty.page.qqLoading, false);

  const unknown = await setup({ auto: ok([qqTrack(1), qqTrack(2)]) });
  unknown.component.created.call(unknown.page);
  await flush();
  // 不得把已加载条数当 total
  assert.equal(unknown.page.qqTotal, null);
  assert.equal(unknown.page.qqTracks.length, 2);

  const nullTotal = await setup({ auto: ok([qqTrack(1)], null) });
  nullTotal.component.created.call(nullTotal.page);
  await flush();
  assert.equal(nullTotal.page.qqTotal, null);
});

test('keywords trim 后为空不发请求并提示输入', async () => {
  const h = await setup({ keywords: '   ' });
  h.component.created.call(h.page);
  await flush();
  assert.equal(trackCallCount(h), 0);
  assert.equal(h.calls.ncmSearch.length, 0);
  assert.equal(h.page.qqLoading, false);
  assert.equal(h.page.qqEmptyText, '输入关键字搜索');

  const withKeyword = await setup({ keywords: ' 周杰伦 ' });
  withKeyword.component.created.call(withKeyword.page);
  await flush();
  assert.equal(trackCallCount(withKeyword), 1);
  assert.equal(withKeyword.page.qqEmptyText, '没有找到相关歌曲');
});

test('乱序返回的旧响应被 generation 丢弃', async () => {
  const h = await setup({ keywords: 'A' });
  h.component.created.call(h.page);
  await flush();
  h.watchKeywords('B');
  await flush();
  assert.equal(h.pending.length, 2);

  await h.settle(1, ok([qqTrack('B')], 1));
  assert.equal(h.page.qqTracks[0].id, 'B');

  await h.settle(0, ok([qqTrack('A')], 9));
  assert.equal(h.page.qqTracks.length, 1);
  assert.equal(h.page.qqTracks[0].id, 'B');
  assert.equal(h.page.qqTotal, 1);
});

test('快速改词不串台，旧错误也不覆盖新结果', async () => {
  const h = await setup({ keywords: 'A' });
  h.component.created.call(h.page);
  await flush();
  h.watchKeywords('B');
  await flush();

  await h.settle(1, ok([qqTrack('B')], 2));
  await h.settle(0, fail('UPSTREAM_ERROR'));
  assert.equal(h.page.qqError, '');
  assert.equal(h.page.qqTracks[0].id, 'B');
});

test('切到 QQ 清空网易云数组且不发 NCM，切回网易云清空 QQ 状态', async () => {
  const h = await setup({ activeSource: 'netease', keywords: '周杰伦' });
  h.component.created.call(h.page);
  await flush();
  assert.equal(h.calls.ncmSearch.length, 5);
  assert.deepEqual(h.calls.ncmDetail, ['11,12']);
  assert.equal(h.page.tracks.length, 1);

  h.watchSource('qq');
  await flush();
  assert.deepEqual(plain(h.page.tracks), []);
  assert.deepEqual(plain(h.page.artists), []);
  assert.deepEqual(plain(h.page.albums), []);
  assert.deepEqual(plain(h.page.playlists), []);
  assert.deepEqual(plain(h.page.musicVideos), []);
  assert.equal(h.calls.ncmSearch.length, 5);
  assert.equal(h.calls.ncmDetail.length, 1);
  assert.equal(trackCallCount(h), 1);
  await h.settle(0, ok([qqTrack(1)], 1));
  assert.equal(h.page.qqTracks.length, 1);

  h.watchSource('netease');
  await flush();
  assert.deepEqual(plain(h.page.qqTracks), []);
  assert.equal(h.page.qqTotal, null);
  assert.equal(h.page.qqError, '');
  assert.equal(h.page.qqExpired, false);
  assert.equal(h.calls.ncmSearch.length, 10);
});

test('SESSION_EXPIRED 显示固定文案并保留重新扫码入口，不自动回退网易云', async () => {
  const h = await setup({ auto: fail('SESSION_EXPIRED') });
  h.component.created.call(h.page);
  await flush();
  assert.equal(h.page.qqError, '登录已过期，请重新扫码');
  assert.equal(h.page.qqExpired, true);
  assert.deepEqual(plain(h.page.qqTracks), []);
  assert.equal(h.page.qqTotal, null);
  assert.equal(h.page.qqLoading, false);
  assert.equal(h.store.state.data.activeSource, 'qq');
  assert.equal(h.calls.ncmSearch.length, 0);
});

test('各错误码只显示安全中文状态，不泄露原始响应与秘密', async () => {
  const cases = [
    ['PROVIDER_UNAVAILABLE', 'QQ音乐暂不可用'],
    ['PARSE_ERROR', '平台接口可能已变更，请稍后再试'],
    ['UPSTREAM_ERROR', '平台服务异常，请稍后再试'],
    ['RATE_LIMITED', '请求过于频繁，请稍后再试'],
    ['NETWORK_ERROR', '网络异常，请稍后再试'],
    ['CAPTCHA_REQUIRED', '该平台暂不支持验证码流程，请稍后再试'],
    ['UNSUPPORTED', 'QQ音乐暂不支持该操作'],
    ['NOT_LOGGED_IN', '请先登录 QQ音乐'],
    ['SOMETHING_NEW', '搜索失败，请稍后再试'],
  ];
  for (const [code, text] of cases) {
    const h = await setup({ auto: fail(code) });
    h.component.created.call(h.page);
    await flush();
    assert.equal(h.page.qqError, text);
    assert.equal(h.page.qqExpired, false);
    assert.deepEqual(plain(h.page.qqTracks), []);
    assert.equal(h.page.qqTotal, null);
    assert.doesNotMatch(h.page.qqError, /SECRET|qm_keyst|raw upstream/);
  }

  const noEnvelope = await setup({ auto: null });
  noEnvelope.component.created.call(noEnvelope.page);
  await flush();
  assert.equal(noEnvelope.page.qqError, '搜索失败，请稍后再试');

  const badShape = await setup({ auto: { ok: true, data: { total: 5 } } });
  badShape.component.created.call(badShape.page);
  await flush();
  assert.equal(badShape.page.qqError, '平台接口可能已变更，请稍后再试');
  assert.deepEqual(plain(badShape.page.qqTracks), []);
});

test('beforeDestroy 递增 generation，迟到响应不再写状态', async () => {
  const h = await setup({ keywords: 'A' });
  h.component.created.call(h.page);
  await flush();
  h.component.beforeDestroy.call(h.page);
  await h.settle(0, ok([qqTrack('A')], 1));
  assert.deepEqual(plain(h.page.qqTracks), []);
  assert.equal(h.page.qqTotal, null);
});

test('deactivated 递增 generation，keepAlive 离场后迟到响应不再写状态', async () => {
  const h = await setup({ keywords: 'A' });
  h.component.created.call(h.page);
  await flush();
  h.component.deactivated.call(h.page);
  await h.settle(0, ok([qqTrack('A')], 1));
  assert.deepEqual(plain(h.page.qqTracks), []);
  assert.equal(h.page.qqTotal, null);
  assert.equal(h.page.qqError, '');
  assert.equal(h.page.ncmTimer, null);
});

test('网易云在途时 deactivated 丢弃响应，同 keywords activated 后重新拉取不再白屏', async () => {
  const h = await setup({
    activeSource: 'netease',
    keywords: '周杰伦',
    ncmSearch: true,
  });
  h.component.created.call(h.page);
  await flush();
  assert.equal(h.calls.ncmSearch.length, 5);
  assert.equal(h.page.show, false);

  h.component.deactivated.call(h.page);
  assert.equal(h.page.needsReload, true);
  for (let i = 0; i < 5; i += 1) {
    await h.settleNcm(i, { result: NCM_RESULTS[h.ncmPending[i].params.type] });
  }
  // 离场期间的响应必须被丢弃
  assert.equal(h.page.show, false);
  assert.deepEqual(plain(h.page.tracks), []);

  h.component.activated.call(h.page);
  await flush();
  assert.equal(h.page.needsReload, false);
  assert.equal(h.calls.ncmSearch.length, 10);
  for (let i = 5; i < 10; i += 1) {
    await h.settleNcm(i, { result: NCM_RESULTS[h.ncmPending[i].params.type] });
  }
  assert.equal(h.page.show, true);
  assert.equal(h.page.tracks.length, 1);
  assert.equal(h.page.artists.length, 1);
});

test('QQ 搜索分页：加载更多按 offset 续取、合并去重并按总数判断是否还有下一页', async () => {
  const h = await setup({ activeSource: 'qq', keywords: '周杰伦' });
  h.component.created.call(h.page);
  await flush();
  await h.settle(0, ok([qqTrack(1), qqTrack(2)], 4));
  assert.equal(h.page.qqTracks.length, 2);
  assert.equal(h.page.qqOffset, 2);
  assert.equal(h.page.qqHasMore, true);

  h.page.loadMoreQQ();
  await flush();
  assert.equal(trackCallCount(h), 2);
  assert.deepEqual(
    plain(h.calls.provider.filter(call => call.action === 'search.tracks')[1]),
    {
      source: 'qq',
      action: 'search.tracks',
      params: { keywords: '周杰伦', limit: 50, offset: 2 },
    }
  );
  // 上游翻页可能重复同一条，合并时按 id 去重
  await h.settle(1, ok([qqTrack(2), qqTrack(3)], 4));
  assert.deepEqual(plain(h.page.qqTracks.map(track => track.id)), [
    '1',
    '2',
    '3',
  ]);
  assert.equal(h.page.qqOffset, 4);
  assert.equal(h.page.qqHasMore, false);

  // 已经没有下一页时不再发请求
  h.page.loadMoreQQ();
  await flush();
  assert.equal(trackCallCount(h), 2);
});

test('QQ 在途时 deactivated 丢弃响应，activated 只补发 1 次 search.tracks', async () => {
  const h = await setup({ activeSource: 'qq', keywords: '周杰伦' });
  h.component.created.call(h.page);
  await flush();
  assert.equal(trackCallCount(h), 1);

  h.component.deactivated.call(h.page);
  await h.settle(0, ok([qqTrack('old')], 9));
  assert.deepEqual(plain(h.page.qqTracks), []);

  h.component.activated.call(h.page);
  await flush();
  assert.equal(trackCallCount(h), 2);
  assert.deepEqual(
    plain(h.calls.provider.filter(call => call.action === 'search.tracks')[1]),
    {
      source: 'qq',
      action: 'search.tracks',
      params: { keywords: '周杰伦', limit: 50, offset: 0 },
    }
  );
  await h.settle(1, ok([qqTrack('new')], 2));
  assert.equal(h.page.qqTracks[0].id, 'new');
  assert.equal(h.page.qqTotal, 2);
  assert.equal(h.calls.ncmSearch.length, 0);
});

test('空 keywords 网易云 activated 后不新增 NCM 请求且回到输入提示', async () => {
  const h = await setup({ activeSource: 'netease', keywords: '' });
  h.component.created.call(h.page);
  await flush();
  const before = h.calls.ncmSearch.length;

  h.component.deactivated.call(h.page);
  h.component.activated.call(h.page);
  await flush();
  assert.equal(h.calls.ncmSearch.length, before);
  assert.equal(h.page.show, true);
  assert.deepEqual(plain(h.page.tracks), []);
});

test('初始 activated 不重复请求', async () => {
  const netease = await setup({ activeSource: 'netease', keywords: '周杰伦' });
  netease.component.created.call(netease.page);
  await flush();
  const before = netease.calls.ncmSearch.length;
  netease.component.activated.call(netease.page);
  await flush();
  assert.equal(netease.calls.ncmSearch.length, before);
  assert.equal(netease.page.needsReload, false);

  const qq = await setup({ activeSource: 'qq', keywords: '周杰伦' });
  qq.component.created.call(qq.page);
  await flush();
  qq.component.activated.call(qq.page);
  await flush();
  assert.equal(trackCallCount(qq), 1);
});

test('真实 watcher-first 顺序：watcher 先 getData，activated 后，合计只发一次', async () => {
  const qq = await setup({ activeSource: 'qq', keywords: 'A' });
  qq.component.created.call(qq.page);
  await flush();
  assert.equal(trackCallCount(qq), 1);

  qq.component.deactivated.call(qq.page);
  assert.equal(qq.page.leftGeneration, qq.page.generation);
  qq.watchKeywords('');
  await flush();
  assert.equal(trackCallCount(qq), 1);

  // 真实顺序：watcher:keywords → getData → activated
  qq.watchKeywords('A');
  qq.component.activated.call(qq.page);
  await flush();
  assert.equal(trackCallCount(qq), 2);
  assert.equal(qq.calls.ncmSearch.length, 0);
  assert.equal(qq.page.needsReload, false);

  const netease = await setup({ activeSource: 'netease', keywords: 'A' });
  netease.component.created.call(netease.page);
  await flush();
  assert.equal(netease.calls.ncmSearch.length, 5);

  netease.component.deactivated.call(netease.page);
  netease.watchKeywords('');
  await flush();
  assert.equal(netease.calls.ncmSearch.length, 5);

  netease.watchKeywords('A');
  netease.component.activated.call(netease.page);
  await flush();
  assert.equal(netease.calls.ncmSearch.length, 10);
});

test('activated-first 顺序：先 activated 再 watcher，flush 后仍只发一次', async () => {
  const qq = await setup({ activeSource: 'qq', keywords: 'A' });
  qq.component.created.call(qq.page);
  await flush();
  assert.equal(trackCallCount(qq), 1);

  qq.component.deactivated.call(qq.page);
  qq.component.activated.call(qq.page);
  qq.watchKeywords('A');
  await flush();
  assert.equal(trackCallCount(qq), 2);
  assert.equal(qq.calls.ncmSearch.length, 0);

  const netease = await setup({ activeSource: 'netease', keywords: 'A' });
  netease.component.created.call(netease.page);
  await flush();
  assert.equal(netease.calls.ncmSearch.length, 5);

  netease.component.deactivated.call(netease.page);
  netease.component.activated.call(netease.page);
  netease.watchKeywords('A');
  await flush();
  assert.equal(netease.calls.ncmSearch.length, 10);
});

test('同 keywords 往返（/search/A/artists 返回）：无 watcher，activated 仅重拉一次', async () => {
  const qq = await setup({ activeSource: 'qq', keywords: 'A' });
  qq.component.created.call(qq.page);
  await flush();
  qq.component.deactivated.call(qq.page);
  qq.component.activated.call(qq.page);
  await flush();
  assert.equal(trackCallCount(qq), 2);
  assert.equal(qq.page.leftGeneration, null);
  assert.equal(qq.calls.ncmSearch.length, 0);

  const netease = await setup({ activeSource: 'netease', keywords: 'A' });
  netease.component.created.call(netease.page);
  await flush();
  netease.component.deactivated.call(netease.page);
  netease.component.activated.call(netease.page);
  await flush();
  assert.equal(netease.calls.ncmSearch.length, 10);
  assert.equal(netease.page.leftGeneration, null);
});

test('切到 QQ 后网易云迟到 reject 不弹 toast，QQ 状态不被污染', async () => {
  const h = await setup({
    activeSource: 'netease',
    keywords: '周杰伦',
    ncmSearch: true,
  });
  h.component.created.call(h.page);
  await flush();
  assert.equal(h.calls.ncmSearch.length, 5);

  h.watchSource('qq');
  await flush();
  await h.settle(0, ok([qqTrack(1)], 2));

  await h.rejectNcm(0, {
    response: { data: { msg: 'upstream qm_keyst=SECRET' } },
  });
  assert.deepEqual(h.calls.toast, []);
  assert.equal(h.page.qqTracks.length, 1);
  assert.equal(h.page.qqTotal, 2);
  assert.equal(h.page.qqError, '');
});

test('网易云当前 generation 的失败仍提示，且无 response 时不抛不泄露', async () => {
  const h = await setup({
    activeSource: 'netease',
    keywords: '周杰伦',
    ncmSearch: true,
  });
  h.component.created.call(h.page);
  await flush();
  await h.rejectNcm(0, { response: { data: { msg: '网络错误' } } });
  assert.deepEqual(h.calls.toast, ['网络错误']);

  const bare = await setup({
    activeSource: 'netease',
    keywords: '周杰伦',
    ncmSearch: true,
  });
  bare.component.created.call(bare.page);
  await flush();
  await bare.rejectNcm(0, new Error('boom qm_keyst=SECRET'));
  assert.deepEqual(bare.calls.toast, []);
});

test('tracks 含 null 或非对象元素走 PARSE_ERROR，不白屏不写入', async () => {
  for (const tracks of [[null], [qqTrack(1), null], ['x'], [1], [undefined]]) {
    const h = await setup({ auto: ok(tracks, 3) });
    h.component.created.call(h.page);
    await flush();
    assert.equal(h.page.qqError, '平台接口可能已变更，请稍后再试');
    assert.deepEqual(plain(h.page.qqTracks), []);
    assert.equal(h.page.qqTotal, null);
    assert.equal(h.page.qqLoading, false);
    assert.equal(h.page.show, true);
  }
});

test('total 仅接受有限非负数，其余一律 null', async () => {
  for (const total of [
    NaN,
    Infinity,
    -Infinity,
    -1,
    '5',
    {},
    null,
    undefined,
  ]) {
    const h = await setup({ auto: ok([qqTrack(1)], total) });
    h.component.created.call(h.page);
    await flush();
    assert.equal(h.page.qqTotal, null);
    assert.equal(h.page.qqTracks.length, 1);
    assert.equal(h.page.qqError, '');
  }
  const valid = await setup({ auto: ok([qqTrack(1)], 0) });
  valid.component.created.call(valid.page);
  await flush();
  assert.equal(valid.page.qqTotal, 0);
});

test('invokeProvider 意外 reject 时结束 loading 并显示安全错误', async () => {
  const h = await setup({ keywords: '周杰伦' });
  h.component.created.call(h.page);
  await flush();
  assert.equal(h.page.qqLoading, true);
  await h.rejectProvider(0, new Error('ipc boom qm_keyst=SECRET'));
  assert.equal(h.page.qqLoading, false);
  assert.equal(h.page.qqError, '搜索失败，请稍后再试');
  assert.deepEqual(plain(h.page.qqTracks), []);
  assert.equal(h.page.qqTotal, null);
});

test('空关键词切回网易云不发任何 NCM 请求', async () => {
  const h = await setup({ activeSource: 'qq', keywords: '' });
  h.component.created.call(h.page);
  await flush();
  assert.equal(trackCallCount(h), 0);

  h.watchSource('netease');
  await flush();
  assert.equal(h.calls.ncmSearch.length, 0);
  assert.equal(h.calls.ncmDetail.length, 0);
  assert.equal(h.page.ncmTimer, null);
  assert.deepEqual(plain(h.page.qqTracks), []);
});

test('QQ 搜索结果双击只进入 QQ 播放队列，绝不写网易云队列或触发网易云请求', async () => {
  const h = await setup({ activeSource: 'qq', auto: ok([qqTrack(1)], 1) });
  h.component.created.call(h.page);
  await flush();
  h.page.qqTracks = [qqTrack(1), qqTrack(2)];
  const t1 = qqTrack(1);

  h.page.playQQTrackInSearch(t1);
  assert.equal(h.calls.player.length, 1);
  assert.equal(h.calls.player[0].method, 'playQQTrack');
  assert.equal(h.calls.player[0].track.id, t1.id);
  assert.deepEqual(
    plain(h.calls.player[0].list).map(t => t.id),
    ['1', '2']
  );
  assert.equal(h.calls.ncmSearch.length, 0);
  assert.equal(h.calls.ncmDetail.length, 0);
  assert.equal(SCRIPT.includes('appendTrackToPlayerList'), false);

  // 非 QQ 曲目一律拒绝进入 QQ 队列（跨平台隔离）
  h.page.playQQTrackInSearch({ id: 11, source: 'netease', name: 'NCM曲' });
  assert.equal(h.calls.player.length, 1);

  // 非 QQ 激活平台下不执行 QQ 播放
  h.setSource('netease');
  h.page.playQQTrackInSearch(t1);
  assert.equal(h.calls.player.length, 1);
});

test('网易云分支保持 5 组搜索与 getTrackDetail 原调用', async () => {
  const h = await setup({ activeSource: 'netease', keywords: '周杰伦' });
  h.component.created.call(h.page);
  await flush();
  assert.deepEqual(
    h.calls.ncmSearch.map(p => p.type),
    [100, 10, 1, 1004, 1000]
  );
  assert.ok(h.calls.ncmSearch.every(p => p.keywords === '周杰伦'));
  assert.ok(h.calls.ncmSearch.every(p => p.limit === 16));
  assert.deepEqual(h.calls.ncmDetail, ['11,12']);
  assert.equal(trackCallCount(h), 0);
  assert.equal(h.page.qqTracks.length, 0);
  assert.equal(h.page.show, true);
});

test('网易云空关键词沿用原行为：不发请求', async () => {
  const h = await setup({ activeSource: 'netease', keywords: 'A' });
  h.component.created.call(h.page);
  await flush();
  const before = h.calls.ncmSearch.length;
  h.watchKeywords('');
  await flush();
  assert.equal(h.calls.ncmSearch.length, before);
});

function walk(root) {
  const result = { components: [], links: [], events: [], text: [] };
  function visit(vnode) {
    if (!vnode) return;
    if (vnode.text) result.text.push(vnode.text);
    if (vnode.data && vnode.data.on) {
      result.events.push(...Object.keys(vnode.data.on));
    }
    if (vnode.componentOptions) {
      const options = vnode.componentOptions.Ctor.options;
      result.components.push(options.name);
      if (options.name === 'RouterLink') {
        result.links.push(vnode.componentOptions.propsData.to);
      }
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

async function mount({ activeSource = 'qq', keywords = '周杰伦', auto } = {}) {
  const h = await setup({ activeSource, keywords, auto });
  const instance = new Vue({
    ...h.component,
    components: { ...STUBS, 'svg-icon': STUBS.SvgIcon },
    beforeCreate() {
      this.$t = () => 'T';
      this.$store = h.store;
      this.$route = h.route;
    },
    render: new Function(COMPILED.render),
    staticRenderFns: COMPILED.staticRenderFns.map(fn => new Function(fn)),
  });
  await flush();
  return { ...h, instance, view: walk(instance._render()) };
}

test('QQ 模板渲染带播放事件的 QQ 列表与专辑/歌手/歌单分区，无网易云组件', async () => {
  const { view, calls } = await mount({ auto: ok([qqTrack(1)], 1) });
  assert.ok(view.components.includes('ReadOnlyTrackList'));
  // 分区封面用共享的 CoverRow（与网易云同一组件）
  assert.ok(view.components.includes('CoverRow'));
  assert.deepEqual([...new Set(view.events)], ['play']);
  for (const name of ['TrackList', 'MvRow']) {
    assert.equal(view.components.includes(name), false);
  }
  assert.equal(calls.ncmSearch.length, 0);
});

test('QQ 失效态只给重新扫码入口，不出现搜索类型链接', async () => {
  const { view } = await mount({ auto: fail('SESSION_EXPIRED') });
  assert.deepEqual(view.links, ['/login/qq?reason=expired']);
  assert.equal(view.components.includes('ReadOnlyTrackList'), false);
  assert.deepEqual(view.events, []);
  assert.ok(view.text.join(' ').includes('登录已过期，请重新扫码'));
});

test('网易云模板仍保留各类型 see-more 链接与 TrackList', async () => {
  const { view } = await mount({ activeSource: 'netease' });
  assert.deepEqual(view.links, [
    '/search/周杰伦/artists',
    '/search/周杰伦/albums',
    '/search/周杰伦/tracks',
    '/search/周杰伦/music-videos',
    '/search/周杰伦/playlists',
  ]);
  assert.ok(view.components.includes('TrackList'));
  assert.equal(view.components.includes('ReadOnlyTrackList'), false);
});

test('源码契约：QQ 不写 Dexie/Player，不自造参数校验', () => {
  assert.doesNotMatch(
    SCRIPT,
    /dexie|utils\/Player|appendTrackToPlayerList\(\s*qq/i
  );
  assert.match(SCRIPT, /invokeProvider\('qq', 'search\.tracks'/);
  const searchQQ = SCRIPT.match(/async searchQQ\([\s\S]*?\n {4}\},/)[0];
  assert.doesNotMatch(searchQQ, /this\.search\(|getTrackDetail/);
  assert.doesNotMatch(searchQQ, /slice\(|Number\(|parseInt/);
  assert.match(SCRIPT, /import ReadOnlyTrackList from/);
});
