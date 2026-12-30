/**
 * P1-E1 只读展示组件静态与 VNode 渲染契约自测。
 * 运行：node tests/readonly-components-p1.test.mjs
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const Vue = require('vue');
const compiler = require('vue-template-compiler');
Vue.config.silent = true;
Vue.config.productionTip = false;

const AppImage = {
  name: 'AppImage',
  props: ['src', 'size', 'source', 'alt', 'fallback'],
};
const ContextMenu = {
  name: 'ContextMenu',
  render(h) {
    return h('div', { class: 'stub-context-menu' }, this.$slots.default);
  },
};
Vue.component('RouterLink', { name: 'RouterLink', props: ['to'] });

const TrackRowStub = {
  name: 'TrackRow',
  props: ['track', 'linkPrefix', 'isLiked', 'isPlaying', 'showAlbumName'],
  render() {
    return null;
  },
};

async function loadComponent(path) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const sfc = compiler.parseComponent(source);
  const compiled = compiler.compile(sfc.template.content);
  assert.deepEqual(compiled.errors, []);
  const names = [];
  const script = sfc.script.content
    .replace(
      /import\s+([A-Za-z0-9_]+)\s+from\s+['"][^'"]+['"];?/g,
      (_m, name) => {
        names.push(name);
        return '';
      }
    )
    .replace('export default', 'return');
  const stubs = {
    TrackRow: TrackRowStub,
    AppImage,
    ContextMenu,
  };
  const options = new Function(...names, script)(
    ...names.map(name => stubs[name])
  );
  options.render = new Function(compiled.render);
  options.staticRenderFns = compiled.staticRenderFns.map(
    render => new Function(render)
  );
  return { options, source };
}

function render(options, propsData) {
  const vm = new Vue({
    ...options,
    propsData,
    beforeCreate() {
      this.$store = {
        state: { liked: { qqSongs: [] }, player: {} },
        dispatch: () => Promise.resolve({ ok: true }),
        commit() {},
      };
    },
  });
  const root = vm._render();
  const result = {
    images: [],
    links: [],
    keys: [],
    text: '',
    events: [],
    components: [],
  };
  const texts = [];
  function visit(vnode) {
    if (!vnode) return;
    if (vnode.text) texts.push(vnode.text);
    if (vnode.data && vnode.data.on) {
      result.events.push(...Object.keys(vnode.data.on));
    }
    if (vnode.componentOptions && vnode.componentOptions.listeners) {
      result.events.push(...Object.keys(vnode.componentOptions.listeners));
    }
    if (vnode.key !== undefined) result.keys.push(vnode.key);
    if (vnode.componentOptions) {
      const name = vnode.componentOptions.Ctor.options.name;
      const props = vnode.componentOptions.propsData;
      if (name === 'AppImage') result.images.push(props);
      if (name === 'RouterLink') result.links.push(props.to);
      result.components.push({ name, props });
    }
    for (const child of vnode.children || []) visit(child);
    for (const child of vnode.componentOptions?.children || []) visit(child);
  }
  visit(root);
  result.text = texts.join(' ').replace(/\s+/g, ' ').trim();
  vm.$destroy();
  return result;
}

function track(overrides = {}) {
  return {
    id: '900719925474099312345',
    uid: 'qq:900719925474099312345',
    source: 'qq',
    name: '测试歌曲',
    dt: 125000,
    al: {
      id: 'album-id',
      name: '测试专辑',
      picUrl: 'https://y.qq.com/cover.jpg',
    },
    ar: [{ id: 'artist-id', name: '测试歌手' }],
    playable: false,
    ...overrides,
  };
}

function playlist(overrides = {}) {
  return {
    id: '900719925474099398765',
    uid: 'qq:900719925474099398765',
    source: 'qq',
    name: '测试歌单',
    coverImgUrl: 'https://y.qq.com/playlist.jpg',
    trackCount: null,
    ...overrides,
  };
}

const trackComponent = await loadComponent(
  '../src/components/ReadOnlyTrackList.vue'
);
const playlistComponent = await loadComponent(
  '../src/components/ReadOnlyPlaylistGrid.vue'
);

test('静态扫描：歌曲行复用共享的 TrackRow，不碰网易云接口；歌单网格保持只读', () => {
  const templateOnly = trackComponent.source.split('<script>')[0];
  assert.doesNotMatch(templateOnly, /\$emit\(\s*['"](?!play['"])/);
  assert.doesNotMatch(
    trackComponent.source,
    /import\s+.*(?:TrackList|Cover|Player|Dexie)/
  );
  assert.match(trackComponent.source, /<TrackRow/);
  assert.match(trackComponent.source, /link-prefix="qq\/"/);
  assert.match(
    trackComponent.source,
    /@dblclick="playable && \$emit\('play', track\)"/
  );
  assert.match(trackComponent.source, /contextmenu/);
  assert.match(trackComponent.source, /下一首播放/);
  assert.match(trackComponent.source, /加入当前播放列表/);
  assert.match(trackComponent.source, /添加到歌单/);
  assert.doesNotMatch(
    trackComponent.source,
    /@\/api\/|\blikeATrack\b|getTrackDetail|addOrRemoveTrackFromPlaylist/
  );
  assert.doesNotMatch(
    playlistComponent.source,
    /@(click|dblclick|contextmenu|mouseover|mouseleave|keydown|keyup)\b|v-on:/
  );
});

test('歌曲行交给共享 TrackRow：传 track / linkPrefix=qq/ / 喜欢态，并绑定 play、toggleLike、openMenu、openAlbum', () => {
  const fixture = track();
  const originalId = fixture.id;
  const output = render(trackComponent.options, {
    tracks: [fixture],
    total: null,
  });
  assert.ok(output.keys.includes('qq:900719925474099312345'));
  assert.equal(fixture.id, originalId);
  assert.equal(typeof fixture.id, 'string');
  const rows = output.components.filter(c => c.name === 'TrackRow');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].props.linkPrefix, 'qq/');
  assert.equal(rows[0].props.track.id, originalId);
  assert.ok(output.events.includes('play'));
  assert.ok(output.events.includes('toggleLike'));
  assert.ok(output.events.includes('openMenu'));
  assert.ok(output.events.includes('openAlbum'));
  assert.ok(output.events.includes('dblclick'));
  assert.ok(output.events.includes('contextmenu'));
  assert.doesNotMatch(output.text, /共\s*\d+\s*首/);
});

test('total 数字显示、null 隐藏；加载/空态与空字段安全', () => {
  const withTotal = render(trackComponent.options, {
    tracks: [track()],
    total: 123,
  });
  assert.match(withTotal.text, /共\s*123\s*首/);
  assert.doesNotThrow(() =>
    render(trackComponent.options, {
      tracks: [
        track({
          id: '',
          uid: 'qq:empty',
          name: '',
          ar: null,
          al: null,
          dt: null,
        }),
      ],
    })
  );
});

test('歌单 key=uid，详情链接保留字符串 id 且显式 source=qq', () => {
  const fixture = playlist();
  const originalId = fixture.id;
  const output = render(playlistComponent.options, { playlists: [fixture] });
  assert.deepEqual(output.keys, ['qq:900719925474099398765']);
  assert.equal(fixture.id, originalId);
  assert.deepEqual(output.links, [
    {
      name: 'playlist',
      params: { id: '900719925474099398765' },
      query: { source: 'qq' },
    },
  ]);
  assert.equal(output.events.length, 0);
  assert.deepEqual(output.images[0], {
    src: 'https://y.qq.com/playlist.jpg',
    size: 0,
    source: 'qq',
    alt: '测试歌单',
    fallback: 'cover',
  });
  assert.doesNotMatch(output.text, /\d+\s*首/);
});

test('trackCount 仅已知时显示；歌单加载/空态与空字段安全', () => {
  const counted = render(playlistComponent.options, {
    playlists: [playlist({ trackCount: 12 })],
  });
  assert.match(counted.text, /12\s*首/);
  assert.doesNotThrow(() =>
    render(playlistComponent.options, {
      playlists: [
        playlist({ id: '', uid: 'qq:empty', name: '', coverImgUrl: null }),
      ],
    })
  );
  assert.match(
    render(playlistComponent.options, { loading: true }).text,
    /加载中/
  );
  assert.match(render(playlistComponent.options, {}).text, /暂无歌单/);
});

test('Navbar 搜索：输入法组合回车不抢跑，组合结束回车与图标点击可正常触发搜索', async () => {
  const source = await readFile(
    new URL('../src/components/Navbar.vue', import.meta.url),
    'utf8'
  );
  const sfc = compiler.parseComponent(source);
  const compiled = compiler.compile(sfc.template.content);
  assert.deepEqual(compiled.errors, []);

  const scriptWithoutImports = sfc.script.content
    .replace(/^import .*$/gm, '')
    .replace('export default', 'return');
  const stubComponent = {};
  const options = new Function(
    'mapState',
    'isLooseLoggedIn',
    'Win32Titlebar',
    'LinuxTitlebar',
    'ButtonIcon',
    'ContextMenu',
    'AppImage',
    'ProviderSwitcher',
    scriptWithoutImports
  )(
    () => ({}),
    () => false,
    stubComponent,
    stubComponent,
    stubComponent,
    stubComponent,
    stubComponent,
    stubComponent
  );
  const doSearch = options.methods.doSearch;

  const makeVm = keywords => {
    const pushed = [];
    return {
      vm: {
        keywords,
        $route: { name: 'home', params: {} },
        $router: { push: target => pushed.push(target) },
      },
      pushed,
    };
  };

  // 输入法组合期间回车（keyCode 229 或 isComposing=true）不得触发搜索
  for (const ev of [
    { key: 'Enter', keyCode: 229, isComposing: true },
    { key: 'Enter', keyCode: 13, isComposing: true },
    { key: 'Process', keyCode: 13 },
    { key: 'Unidentified', keyCode: 0 },
  ]) {
    const { vm, pushed } = makeVm('zhoujielun');
    doSearch.call(vm, ev);
    assert.equal(
      pushed.length,
      0,
      `组合回车不应触发搜索: ${JSON.stringify(ev)}`
    );
  }

  // 组合结束汉字上屏后按回车：正常搜索并去掉首尾空格
  const afterIme = makeVm(' 周杰伦 ');
  afterIme.vm.$route = { name: 'search', params: { keywords: '旧词' } };
  doSearch.call(afterIme.vm, {
    key: 'Enter',
    keyCode: 13,
    isComposing: false,
  });
  assert.deepEqual(afterIme.pushed, [
    { name: 'search', params: { keywords: '周杰伦' } },
  ]);

  // 鼠标点击放大镜图标触发 doSearch（无键盘事件字段）也能搜索
  const clickVm = makeVm('林俊杰');
  doSearch.call(clickVm.vm, { type: 'click' });
  assert.deepEqual(clickVm.pushed, [
    { name: 'search', params: { keywords: '林俊杰' } },
  ]);

  // 纯空格或无关键词不发起搜索；同关键词不重复跳转
  for (const kw of ['', '   ']) {
    const blank = makeVm(kw);
    doSearch.call(blank.vm, { key: 'Enter', keyCode: 13 });
    assert.equal(blank.pushed.length, 0);
  }
  const same = makeVm('周杰伦');
  same.vm.$route = { name: 'search', params: { keywords: '周杰伦' } };
  doSearch.call(same.vm, { key: 'Enter', keyCode: 13 });
  assert.equal(same.pushed.length, 0);
});
