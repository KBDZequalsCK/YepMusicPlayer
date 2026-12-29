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
const plain = value => JSON.parse(JSON.stringify(value));

const sourceOf = async relative =>
  readFile(new URL(`../${relative}`, import.meta.url), 'utf8');

function parseSfc(source) {
  const sfc = compiler.parseComponent(source);
  const compiled = compiler.compile(sfc.template.content);
  assert.deepEqual(compiled.errors, [], `模板编译失败：${compiled.errors}`);
  return { sfc, compiled };
}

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

const vuexStub = {
  mapState: () => ({}),
  mapActions: () => ({}),
  mapMutations: () => ({}),
};

async function loadVueScript(relative, extraModules = {}, globalMocks = {}) {
  const source = await sourceOf(relative);
  const { sfc, compiled } = parseSfc(source);
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} },
    process: { env: { IS_ELECTRON: true, NODE_ENV: 'production' } },
    setTimeout: () => 1,
    clearTimeout: () => {},
    ...globalMocks,
  });
  const module = new vm.SourceTextModule(sfc.script.content, {
    context,
    identifier: relative,
  });
  await module.link(specifier => {
    if (extraModules[specifier]) {
      return synthetic(context, extraModules[specifier]);
    }
    if (specifier === 'vuex') return synthetic(context, vuexStub);
    if (specifier.endsWith('.css')) return synthetic(context, {});
    if (specifier.endsWith('.vue') || specifier.startsWith('@/components/')) {
      return synthetic(context, {
        default: { name: specifier, render: h => h('div') },
      });
    }
    throw new Error(`未预期的模块依赖 ${relative} -> ${specifier}`);
  });
  await module.evaluate();
  const options = module.namespace.default;
  return { options, source, sfc, compiled };
}

function stubComponent(name, props = []) {
  return {
    name,
    props,
    render(h) {
      return h('div', { class: `stub-${name}` }, this.$slots.default);
    },
  };
}

function walkVNodes(root) {
  const out = { texts: [], components: [], events: [], nodes: [] };
  const texts = [];
  function visit(vnode) {
    if (!vnode) return;
    if (vnode.text) texts.push(vnode.text);
    out.nodes.push(vnode);
    if (vnode.data && vnode.data.on) {
      for (const key of Object.keys(vnode.data.on)) out.events.push(key);
    }
    if (vnode.componentOptions) {
      out.components.push(vnode.componentOptions.Ctor.options.name);
      if (vnode.componentOptions.listeners) {
        for (const key of Object.keys(vnode.componentOptions.listeners)) {
          out.events.push(key);
        }
      }
    }
    for (const child of vnode.children || []) visit(child);
    for (const child of vnode.componentOptions?.children || []) visit(child);
  }
  visit(root);
  out.texts = texts.join(' ').replace(/\s+/g, ' ').trim();
  return out;
}

function renderOptions(options, propsData, storeMock) {
  const opts = {
    ...options,
    propsData,
    beforeCreate() {
      this.$store = storeMock;
    },
  };
  opts.render = new Function(options.__compiled.render);
  opts.staticRenderFns = options.__compiled.staticRenderFns.map(
    r => new Function(r)
  );
  const vmInstance = new Vue(opts);
  const root = vmInstance._render();
  const result = walkVNodes(root);
  return { vmInstance, result };
}

function qqTrack(id = 'qqMid001') {
  return {
    id,
    uid: `qq:${id}`,
    source: 'qq',
    name: 'QQ测试歌曲',
    dt: 125000,
    playable: false,
    al: { id: 'al1', name: 'QQ专辑', picUrl: 'https://y.qq.com/cover.jpg' },
    ar: [{ id: 'ar1', name: 'QQ歌手' }],
  };
}

// ---------- ReadOnlyTrackList（QQ 列表交互入口） ----------

test('ReadOnlyTrackList：模板含红心/更多按钮与右键菜单（含下一首、加入当前播放列表、喜欢、收藏歌单）', async () => {
  const ContextMenu = stubComponent('ContextMenu');
  const AppImage = stubComponent('AppImage', [
    'src',
    'size',
    'source',
    'alt',
    'fallback',
  ]);
  const { options, source, compiled } = await loadVueScript(
    'src/components/ReadOnlyTrackList.vue',
    {
      '@/components/AppImage.vue': { default: AppImage },
      '@/components/ContextMenu.vue': { default: ContextMenu },
    }
  );
  options.__compiled = compiled;
  assert.match(source, /@dblclick="playable && \$emit\('play', track\)"/);
  assert.match(source, /contextmenu/);
  assert.doesNotMatch(source, /@\/api\/|likeATrack|getTrackDetail/);

  const dispatched = [];
  const committed = [];
  const storeMock = {
    state: {
      liked: { qqSongs: ['qqMid001'] },
      player: {
        addTrackToPlayNext() {},
        addTrackToQueue() {},
        playQQTrack() {},
      },
    },
    dispatch: (...args) => {
      dispatched.push(args);
      return Promise.resolve({ ok: true });
    },
    commit: (...args) => committed.push(args),
  };
  const { vmInstance, result } = renderOptions(
    options,
    { tracks: [qqTrack('qqMid001'), qqTrack('qqMid002')], playable: true },
    storeMock
  );
  assert.ok(result.events.includes('dblclick'));
  assert.ok(result.events.includes('contextmenu'), '行支持右键菜单');
  assert.ok(result.events.includes('click'), '行内有可点击的喜欢/更多按钮');
  assert.match(result.texts, /下一首播放/);
  assert.match(result.texts, /加入当前播放列表/);
  assert.match(result.texts, /添加到歌单/);
  assert.match(result.texts, /取消喜欢|添加到我喜欢的音乐/);
  assert.ok(
    result.components.includes('ContextMenu'),
    '右键菜单在列表组件内部渲染（各页面无需改模板）'
  );
  assert.ok(
    dispatched.some(d => d[0] === 'checkQQLikedTracks'),
    '列表挂载/更新时批量查询可见 QQ 曲目喜欢状态'
  );
  assert.equal(
    result.nodes.filter(
      n => n.tag === 'div' && n.data?.staticClass === 'readonly-track'
    ).length,
    2
  );
  vmInstance.$destroy();

  // 方法行为验证
  const playerCalls = { next: [], append: [] };
  const storeDispatch = [];
  const methodCtx = {
    rightClickedTrack: qqTrack('midMenu'),
    likedQQSongs: ['midMenu'],
    player: {
      addTrackToPlayNext: (...a) => playerCalls.next.push(a),
      addTrackToQueue: (...a) => playerCalls.append.push(a),
    },
    $store: {
      dispatch: (...a) => {
        storeDispatch.push(a);
        return Promise.resolve({ ok: true });
      },
    },
    isTrackLiked: track =>
      methodCtx.likedQQSongs.includes(String(track && track.id)),
    $emit() {},
  };
  const methods = options.methods;

  methods.toggleLike.call(methodCtx, qqTrack('midLike'));
  assert.deepEqual(storeDispatch[0], ['likeQQTrack', qqTrack('midLike')]);

  methods.playNextRightClicked.call(methodCtx);
  assert.deepEqual(playerCalls.next[0], [methodCtx.rightClickedTrack, false]);

  methods.addToCurrentPlaylist.call(methodCtx);
  assert.deepEqual(playerCalls.append[0], [methodCtx.rightClickedTrack]);

  methods.addToPlaylist.call(methodCtx);
  assert.deepEqual(storeDispatch[1], [
    'openAddTrackToPlaylist',
    methodCtx.rightClickedTrack,
  ]);

  // isTrackLiked 读取 qqSongs 而非网易云 liked.songs
  assert.equal(
    methods.isTrackLiked.call(
      { likedQQSongs: ['qqMid001'] },
      qqTrack('qqMid001')
    ),
    true
  );
  assert.equal(
    methods.isTrackLiked.call({ likedQQSongs: [] }, qqTrack('qqMid001')),
    false
  );
});

// ---------- TrackList / TrackListItem（网易云入口补齐） ----------

test('TrackList（网易云）：右键菜单含下一首播放与加入当前播放列表，收藏到歌单走统一入口', async () => {
  const { options, source } = await loadVueScript(
    'src/components/TrackList.vue',
    {
      vuex: {
        mapActions: () => ({}),
        mapMutations: () => ({}),
        mapState: () => ({}),
      },
      '@/api/playlist': {
        addOrRemoveTrackFromPlaylist: async () => ({ code: 200 }),
      },
      '@/api/user': { cloudDiskTrackDelete: async () => ({}) },
      '@/utils/auth': { isAccountLoggedIn: () => true },
      '@/components/TrackListItem.vue': { default: {} },
      '@/components/ContextMenu.vue': { default: {} },
      '@/components/AppImage.vue': { default: {} },
      '@/locale': { default: { t: key => key } },
    }
  );
  assert.match(source, /contextMenu\.playNext/);
  assert.match(source, /contextMenu\.addToCurrentQueue/);
  assert.match(source, /addToCurrentPlaylist/);

  const playerCalls = [];
  const dispatchCalls = [];
  const ctx = {
    rightClickedTrack: { id: 4242, name: '网易歌' },
    player: {
      addTrackToQueue: (...a) => playerCalls.push(['queue', ...a]),
      addTrackToPlayNext: (...a) => playerCalls.push(['next', ...a]),
    },
    $store: {
      dispatch: (...a) => {
        dispatchCalls.push(a);
        return Promise.resolve();
      },
    },
  };
  options.methods.addToCurrentPlaylist.call(ctx);
  assert.deepEqual(playerCalls[0], ['queue', 4242]);

  options.methods.addToQueue.call(ctx);
  assert.deepEqual(playerCalls[1], ['next', 4242]);

  options.methods.addTrackToPlaylist.call(ctx);
  assert.deepEqual(dispatchCalls[0], [
    'openAddTrackToPlaylist',
    ctx.rightClickedTrack,
  ]);
});

test('TrackListItem：tracklist 搜索/歌手列表也显示行内红心，并提供更多操作按钮打开菜单', async () => {
  const { options, source } = await loadVueScript(
    'src/components/TrackListItem.vue',
    {
      vuex: { mapState: () => ({}) },
      lodash: { isNil: v => v === null || v === undefined },
      '@/components/ArtistsInLine.vue': { default: {} },
      '@/components/ExplicitSymbol.vue': { default: {} },
      '@/components/AppImage.vue': { default: {} },
    }
  );
  assert.equal(
    options.computed.showLikeButton.call({ type: 'tracklist' }),
    true
  );
  assert.equal(
    options.computed.showLikeButton.call({ type: 'playlist' }),
    true
  );
  assert.equal(
    options.computed.showLikeButton.call({ type: 'cloudDisk' }),
    false
  );
  assert.match(source, /icon-class="more"/);
  assert.match(source, /openMenu/);

  const parentCalls = [];
  const parent = {
    openMenu: (...a) => parentCalls.push(a),
  };
  options.methods.openMenu.call(
    { $parent: parent, trackProp: { id: 88 }, trackNo: 3 },
    { x: 10, y: 20 }
  );
  assert.equal(parentCalls.length, 1);
  assert.equal(parentCalls[0][1].id, 88);
});

// ---------- 歌单弹窗（QQ 新弹窗 + 网易云可靠性修复） ----------

test('ModalAddTrackToQQPlaylist：拉取可写歌单、未登录给扫码引导、点击歌单调 playlist.addTrack', async () => {
  const providerCalls = [];
  let providerImpl = async () => ({
    ok: true,
    data: [
      {
        id: '8107344977',
        dirId: 4,
        name: '吉他纯音乐',
        coverImgUrl: 'https://y.gtimg.cn/cover.jpg',
        trackCount: 28,
      },
    ],
  });
  const { options, source } = await loadVueScript(
    'src/components/ModalAddTrackToQQPlaylist.vue',
    {
      '@/services/music': {
        invokeProvider: (...a) => {
          providerCalls.push(a);
          return providerImpl(...a);
        },
      },
      '@/components/Modal.vue': { default: {} },
      '@/components/AppImage.vue': { default: {} },
    }
  );
  assert.match(source, /source="qq"/);
  assert.match(source, /goLogin/);

  const toasts = [];
  const updateCalls = [];
  let showValue = true;
  const ctx = {
    modals: {
      addQQTrackToPlaylistModal: {
        show: true,
        selectedTrackID: 'songMid777',
      },
    },
    ...options.data(),
    show: true,
    get selectedTrackID() {
      return this.modals.addQQTrackToPlaylistModal.selectedTrackID;
    },
    get needLogin() {
      return (
        this.errorCode === 'NOT_LOGGED_IN' ||
        this.errorCode === 'SESSION_EXPIRED'
      );
    },
    updateModal: payload => {
      updateCalls.push(payload);
      if (payload.key === 'show') showValue = payload.value;
      ctx.show = showValue;
    },
    showToast: text => toasts.push(text),
    $router: { push() {} },
  };
  for (const [key, fn] of Object.entries(options.methods)) {
    ctx[key] = fn.bind(ctx);
  }

  await ctx.loadPlaylists();
  assert.deepEqual(plain(providerCalls[0]), ['qq', 'playlist.writable', {}]);
  assert.equal(ctx.playlists.length, 1);
  assert.equal(ctx.loading, false);

  const ok = await ctx.addTrackToPlaylist('8107344977');
  assert.equal(ok, true);
  assert.deepEqual(plain(providerCalls[1]), [
    'qq',
    'playlist.addTrack',
    { playlistId: '8107344977', id: 'songMid777' },
  ]);
  assert.equal(ctx.show, false, '收藏成功后关闭弹窗');
  assert.ok(toasts.length > 0);

  // 未登录场景：展示内嵌登录提示而不是伪造成功
  showValue = true;
  ctx.show = true;
  providerImpl = async () => ({
    ok: false,
    error: { code: 'NOT_LOGGED_IN', message: 'QQ 尚未登录' },
  });
  await ctx.loadPlaylists();
  assert.equal(ctx.errorCode, 'NOT_LOGGED_IN');
  assert.equal(ctx.needLogin, true);
  assert.match(ctx.errorText, /QQ/);
});

test('ModalAddTrackToPlaylist（网易云）：兼容 data.code 与 data.body.code，undefined 响应不崩溃且不误报成功', async () => {
  let apiImpl = async () => ({ body: { code: 200 } });
  const { options } = await loadVueScript(
    'src/components/ModalAddTrackToPlaylist.vue',
    {
      '@/api/playlist': {
        addOrRemoveTrackFromPlaylist: (...a) => apiImpl(...a),
      },
      '@/locale': { default: { t: key => key } },
      '@/components/Modal.vue': { default: {} },
      '@/components/AppImage.vue': { default: {} },
    }
  );

  const toasts = [];
  let closedCount = 0;
  const ctx = {
    modals: { addTrackToPlaylistModal: { show: true, selectedTrackID: 555 } },
    adding: false,
    get show() {
      return true;
    },
    set show(v) {
      if (v === false) closedCount += 1;
    },
    updateModal() {},
    showToast: t => toasts.push(t),
  };
  ctx.addTrackToPlaylist = options.methods.addTrackToPlaylist.bind(ctx);

  assert.equal(await ctx.addTrackToPlaylist(100), true);
  assert.equal(closedCount, 1);

  apiImpl = async () => ({ code: 200 });
  assert.equal(await ctx.addTrackToPlaylist(100), true);

  apiImpl = async () => undefined;
  assert.equal(await ctx.addTrackToPlaylist(100), false);
  assert.equal(closedCount, 2, '失败响应不关闭弹窗');
  assert.ok(toasts.length >= 3);

  // ownPlaylists 对 creator 缺失安全
  const filtered = options.computed.ownPlaylists.call({
    liked: {
      playlists: [
        { id: 1, creator: { userId: 42 } },
        { id: 2 },
        { id: 3, creator: { userId: 999 } },
      ],
    },
    data: { user: { userId: 42 }, likedSongPlaylistID: 9999 },
  });
  assert.deepEqual(
    filtered.map(p => p.id),
    [1]
  );
});

test('ModalNewPlaylist：隐私歌单参数生效，afterCreateAddTrackID 正确复位为小写键', async () => {
  const createCalls = [];
  const { options } = await loadVueScript(
    'src/components/ModalNewPlaylist.vue',
    {
      '@/api/playlist': {
        createPlaylist: async params => {
          createCalls.push(params);
          return { code: 200, id: 7788 };
        },
        addOrRemoveTrackFromPlaylist: async () => ({
          code: 200,
          body: { code: 200 },
        }),
      },
      '@/locale': { default: { t: key => key } },
      '@/components/Modal.vue': { default: {} },
    }
  );
  const updateCalls = [];
  let closed = false;
  const ctx = {
    title: '新歌单',
    privatePlaylist: true,
    modals: { newPlaylistModal: { afterCreateAddTrackID: 99 } },
    updateModal: p => updateCalls.push(p),
    updateData() {},
    showToast() {},
    fetchLikedPlaylist() {},
    resetAfterCreateAddTrackID() {
      options.methods.resetAfterCreateAddTrackID.call(this);
    },
    close() {
      this.show = false;
      this.title = '';
      this.resetAfterCreateAddTrackID();
    },
    get show() {
      return true;
    },
    set show(v) {
      if (v === false) closed = true;
    },
  };
  options.methods.createPlaylist.call(ctx);
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(plain(createCalls[0]), { name: '新歌单', type: 10 });
  assert.ok(
    updateCalls.some(p => p.key === 'afterCreateAddTrackID' && p.value === 0),
    '复位键名必须是 afterCreateAddTrackID'
  );
  assert.equal(closed, true);
});

// ---------- 播放栏 / 歌词页 / 全局挂载 / 系统喜欢 IPC 路由 ----------

test('Player.vue 播放栏：红心按来源分流，新增添加到歌单按钮（网易云/QQ 通用）', async () => {
  const { options, source } = await loadVueScript('src/components/Player.vue', {
    '@/components/ButtonIcon.vue': { default: {} },
    '@/components/AppImage.vue': { default: {} },
    'vue-slider-component': { default: {} },
    '@/utils/playList': {
      goToListSource() {},
      hasListSource: () => false,
    },
    '@/utils/common': { formatTrackTime: v => String(v) },
  });
  assert.match(source, /likeCurrentTrack/);
  assert.match(source, /addCurrentTrackToPlaylist/);
  const dispatch = [];
  const ctx = {
    player: { currentTrack: { id: 'mQQ', source: 'qq' } },
    $store: { dispatch: (...a) => dispatch.push(a) },
  };
  options.methods.likeCurrentTrack.call(ctx);
  options.methods.addCurrentTrackToPlaylist.call(ctx);
  assert.deepEqual(dispatch[0], ['likeCurrentTrack']);
  assert.deepEqual(dispatch[1], [
    'openAddTrackToPlaylist',
    ctx.player.currentTrack,
  ]);
});

test('Player.vue 封面不再跳转专辑、点击不冒泡切歌词，普通背景点击行为保留', async () => {
  const { options, sfc } = await loadVueScript('src/components/Player.vue', {
    '@/components/ButtonIcon.vue': { default: {} },
    '@/components/AppImage.vue': { default: {} },
    'vue-slider-component': { default: {} },
    '@/utils/playList': {
      goToListSource() {},
      hasListSource: () => false,
    },
    '@/utils/common': { formatTrackTime: v => String(v) },
  });
  assert.doesNotMatch(
    sfc.template.content,
    /goToAlbum/,
    '封面不应再绑定 goToAlbum 跳转'
  );
  assert.match(sfc.template.content, /player-cover/);
  assert.match(sfc.template.content, /@click\.native\.stop/);
  assert.equal(options.methods.goToAlbum, undefined, '移除 goToAlbum 跳转方法');

  // 点击封面本身：不路由、不切歌词
  let toggleCount = 0;
  const coverEl = {
    closest: sel => (sel.includes('player-cover') ? {} : null),
  };
  const ctx = {
    mouseDownTarget: coverEl,
    player: { currentTrack: { al: { id: 99 } } },
    toggleLyrics: () => {
      toggleCount += 1;
    },
    $router: {
      push() {
        throw new Error('不应发生路由跳转');
      },
    },
    $store: { dispatch() {} },
  };
  options.methods.handleClick.call(ctx, { target: coverEl });
  assert.equal(toggleCount, 0, '点击封面不得触发歌词面板开关');

  // 点击播放条非交互空白背景仍按原逻辑开关歌词
  const bgEl = { closest: () => null };
  ctx.mouseDownTarget = bgEl;
  options.methods.handleClick.call(ctx, { target: bgEl });
  assert.equal(toggleCount, 1, '背景点击保留原有歌词面板切换');
});

test('lyrics.vue 歌词页：红心走 likeCurrentTrack，加歌单不再因 this.showToast 未定义崩溃且支持 QQ', async () => {
  const source = await sourceOf('src/views/lyrics.vue');
  const { sfc } = parseSfc(source);
  assert.match(source, /@click\.native="likeCurrentTrack/);
  assert.ok(
    !sfc.script.content.includes('this.showToast(locale.t'),
    '移除未定义的 this.showToast 调用'
  );

  const options = await new Promise((resolve, reject) => {
    const context = vm.createContext({
      console: { log() {}, error() {} },
      process: { env: {} },
      setInterval: () => 1,
      clearInterval() {},
      document: { addEventListener() {}, removeEventListener() {} },
    });
    const m = new vm.SourceTextModule(sfc.script.content, { context });
    const defs = {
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
    m.link(specifier => {
      const names = defs[specifier];
      if (!names) return Promise.reject(new Error(`未知依赖 ${specifier}`));
      const exportsMap = {};
      for (const n of names) {
        exportsMap[n] =
          n === 'default' ? {} : n.startsWith('map') ? () => ({}) : () => ({});
      }
      return synthetic(context, exportsMap);
    })
      .then(() => m.evaluate())
      .then(() => resolve(m.namespace.default), reject);
  });

  const dispatch = [];
  const ctx = {
    currentTrack: { id: 'qqMidL', source: 'qq' },
    $store: { dispatch: (...a) => dispatch.push(a) },
  };
  options.methods.addToPlaylist.call(ctx);
  assert.deepEqual(dispatch[0], ['openAddTrackToPlaylist', ctx.currentTrack]);
  options.methods.likeCurrentTrack.call(ctx);
  assert.deepEqual(dispatch[1], ['likeCurrentTrack']);
});

test('App.vue 全局挂载 QQ 歌单弹窗；ipcRenderer 系统喜欢事件分发 likeCurrentTrack', async () => {
  const appSource = await sourceOf('src/App.vue');
  parseSfc(appSource);
  assert.match(appSource, /<ModalAddTrackToQQPlaylist\s*\/>/);
  assert.match(appSource, /import ModalAddTrackToQQPlaylist from/);

  const listeners = {};
  const dispatchCalls = [];
  const store = {
    state: {
      showLyrics: false,
      player: { currentTrack: { id: 'qqMidIPC', source: 'qq' } },
    },
    commit() {},
    dispatch: (...a) => dispatchCalls.push(a),
  };
  const context = vm.createContext({
    console,
    document: { body: { setAttribute() {} } },
    window: {
      require: name => {
        if (name === 'os') return { platform: () => 'darwin' };
        if (name === 'electron') {
          return {
            ipcRenderer: {
              on: (channel, fn) => {
                listeners[channel] = fn;
              },
            },
          };
        }
        return {};
      },
    },
  });
  const mod = new vm.SourceTextModule(
    await sourceOf('src/electron/ipcRenderer.js'),
    { context }
  );
  await mod.link(specifier =>
    synthetic(context, specifier === '@/store' ? { default: store } : {})
  );
  await mod.evaluate();
  mod.namespace.ipcRenderer({ $router: { push() {} } });
  assert.equal(typeof listeners.like, 'function');
  listeners.like();
  assert.deepEqual(dispatchCalls[0], ['likeCurrentTrack']);
});

// ---------- QQ 登录图标与多语言文案 ----------

test('QQ 登录图标：矢量 SVG + 512×512 RGBA 透明 PNG，登录页带圆润裁剪样式', async () => {
  const svg = await sourceOf('public/img/logos/qq-music.svg');
  assert.match(svg, /<svg[^>]*viewBox="0 0 512 512"/);
  assert.match(svg, /<rect[^>]*rx=/);

  const png = await readFile(
    new URL('../public/img/logos/qq-music.png', import.meta.url)
  );
  assert.equal(png.readUInt32BE(16), 512, 'PNG 宽度应为 512');
  assert.equal(png.readUInt32BE(20), 512, 'PNG 高度应为 512');
  assert.equal(png[25], 6, 'PNG color type 应为 6（RGBA 带透明通道）');

  const loginSource = await sourceOf('src/views/loginProvider.vue');
  const { sfc } = parseSfc(loginSource);
  assert.match(sfc.template.content, /\/img\/logos\/qq-music\.svg/);
  assert.match(sfc.template.content, /provider-logo/);
  const style = sfc.styles.map(s => s.content).join('\n');
  assert.match(
    style,
    /\.provider-logo\s*\{[^}]*border-radius:/,
    '图标样式需显式设置圆角'
  );
});

test('列表行内爱心与三点图标在暗色/浅色下高可读：显式主题文字色、喜欢态高对比色、三点常显不隐藏', async () => {
  const qqSource = await sourceOf('src/components/ReadOnlyTrackList.vue');
  const qqSfc = compiler.parseComponent(qqSource);
  const qqStyle = qqSfc.styles.map(s => s.content).join('\n');
  assert.match(
    qqStyle,
    /\.action-btn\s*\{[^}]*color:\s*var\(--color-text\)/,
    'QQ action-btn 必须显式设置 color: var(--color-text)，避免原生 button 默认黑色传给 currentColor'
  );
  assert.match(
    qqStyle,
    /\.like-btn\.liked\s*\{[^}]*color:\s*#[0-9a-fA-F]{6}/,
    'QQ 喜欢态应有高对比爱心颜色而非暗蓝'
  );
  assert.match(
    qqStyle,
    /\.action-btn\s*\{[^}]*opacity:\s*(0\.(8[5-9]|9\d)|1)/,
    '按钮默认透明度不低于 0.85'
  );

  const ncmSource = await sourceOf('src/components/TrackListItem.vue');
  const ncmSfc = compiler.parseComponent(ncmSource);
  const ncmStyle = ncmSfc.styles.map(s => s.content).join('\n');
  assert.match(
    ncmStyle,
    /\.more-btn[\s\S]{0,120}color:\s*var\(--color-text\)/,
    '网易云 more-btn 图标颜色必须为主题文字色而非 primary 深蓝'
  );
  assert.doesNotMatch(
    ncmStyle,
    /button\s*\{[^}]*\.svg-icon\s*\{[^}]*color:\s*var\(--color-primary\)/,
    '不得用统一 button .svg-icon 把三点与空心爱心都染成深蓝'
  );
  const moreBtnTag =
    ncmSfc.template.content.match(/<button[^>]*more-btn[^>]*>/)?.[0] || '';
  assert.ok(moreBtnTag, '应存在 more-btn 按钮');
  assert.doesNotMatch(
    moreBtnTag,
    /visibility|hidden/,
    '三点按钮应常显而非 visibility 隐藏'
  );
});

test('四语言 locale 均补齐 playNext 与 addToCurrentQueue 文案', async () => {
  for (const name of ['zh-CN', 'zh-TW', 'en', 'tr']) {
    const mod = await import(`../src/locale/lang/${name}.js`);
    const ctxMenu = mod.default.contextMenu;
    assert.equal(typeof ctxMenu.playNext, 'string', `${name} 缺 playNext`);
    assert.ok(ctxMenu.playNext.length > 0);
    assert.equal(
      typeof ctxMenu.addToCurrentQueue,
      'string',
      `${name} 缺 addToCurrentQueue`
    );
    assert.ok(ctxMenu.addToCurrentQueue.length > 0);
  }
});
