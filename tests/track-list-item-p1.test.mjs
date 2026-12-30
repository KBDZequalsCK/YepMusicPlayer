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

test('TrackListItem 使用共享的 TrackRow 渲染（模板可编译）', async () => {
  assert.deepEqual(COMPILED.errors, []);
  assert.match(SFC.template.content, /<TrackRow/);
  assert.match(SFC.template.content, /link-prefix=""/);
  const rowSource = await readFile(
    new URL('../src/components/TrackRow.vue', import.meta.url),
    'utf8'
  );
  const rowSfc = compiler.parseComponent(rowSource);
  assert.deepEqual(compiler.compile(rowSfc.template.content).errors, []);
  assert.match(rowSource, /img\.clickable/);
});

test('封面点击统一跳专辑（有专辑 id 时），QQ 与网易云都生效', async () => {
  const component = await loadComponent();
  const routes = [];
  const page = {
    album: { id: 42 },
    $router: { push: route => routes.push(route) },
  };
  component.methods.goToAlbum.call(page);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, '/album/42');

  page.album = { id: 0 };
  component.methods.goToAlbum.call(page);
  assert.equal(routes.length, 1);
});
