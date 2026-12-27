import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const compiler = require('vue-template-compiler');
const COMPONENT_URL = new URL(
  '../src/components/TrackListItem.vue',
  import.meta.url
);
const SOURCE = await readFile(COMPONENT_URL, 'utf8');
const SFC = compiler.parseComponent(SOURCE);
const COMPILED = compiler.compile(SFC.template.content);

async function loadComponent() {
  const context = vm.createContext({ console });
  const componentModule = new vm.SourceTextModule(SFC.script.content, {
    context,
    identifier: COMPONENT_URL.href,
  });
  const childComponent = new vm.SyntheticModule(
    ['default'],
    function () {
      this.setExport('default', {});
    },
    { context }
  );
  const vuexModule = new vm.SyntheticModule(
    ['mapState'],
    function () {
      this.setExport('mapState', () => ({}));
    },
    { context }
  );
  const lodashModule = new vm.SyntheticModule(
    ['isNil'],
    function () {
      this.setExport('isNil', value => value === null || value === undefined);
    },
    { context }
  );

  await componentModule.link(specifier => {
    if (specifier.startsWith('@/components/')) return childComponent;
    if (specifier === 'vuex') return vuexModule;
    if (specifier === 'lodash') return lodashModule;
    throw new Error(`未知 mock 依赖：${specifier}`);
  });
  await componentModule.evaluate();
  return componentModule.namespace.default;
}

test('TrackListItem 模板可编译，歌单封面不显示链接手势', () => {
  assert.deepEqual(COMPILED.errors, []);
  assert.match(SFC.template.content, /clickable: !isPlaylist/);
  assert.match(SFC.styles[0].content, /img\.clickable/);
});

test('歌单封面点击不跳专辑，其它列表保留原导航', async () => {
  const component = await loadComponent();
  const routes = [];
  const page = {
    isPlaylist: true,
    track: { al: { id: 42 } },
    $router: { push: route => routes.push(route) },
  };

  component.methods.goToAlbum.call(page);
  assert.deepEqual(routes, []);

  page.isPlaylist = false;
  component.methods.goToAlbum.call(page);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, '/album/42');

  page.track.al.id = 0;
  component.methods.goToAlbum.call(page);
  assert.equal(routes.length, 1);
});
