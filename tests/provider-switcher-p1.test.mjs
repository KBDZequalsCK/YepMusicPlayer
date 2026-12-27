/**
 * P1-D2 双入口切换器 mock 自测。
 * 运行：node --experimental-vm-modules tests/provider-switcher-p1.test.mjs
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

const COMPONENT_URL = new URL(
  '../src/components/ProviderSwitcher.vue',
  import.meta.url
);
const COMPONENT_SOURCE = await readFile(COMPONENT_URL, 'utf8');
const SFC = compiler.parseComponent(COMPONENT_SOURCE);
const SCRIPT = SFC.script.content;
const COMPILED = compiler.compile(SFC.template.content);
assert.deepEqual(COMPILED.errors, []);
const NAVBAR_SOURCE = await readFile(
  new URL('../src/components/Navbar.vue', import.meta.url),
  'utf8'
);
const SETTINGS_SOURCE = await readFile(
  new URL('../src/views/settings.vue', import.meta.url),
  'utf8'
);

const NETEASE = {
  id: 'netease',
  name: '网易云音乐',
  available: true,
  loggedIn: true,
  state: undefined,
};
const QQ = {
  id: 'qq',
  name: 'QQ音乐',
  available: true,
  loggedIn: true,
  state: 'logged_in',
};

async function flush() {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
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

async function setup({
  statuses = [NETEASE, QQ],
  activeSource = 'qq',
  variant = 'menu',
  confirm = true,
  switchDeferred = false,
  logoutDeferred = false,
  logoutResult = { ok: true, data: {} },
} = {}) {
  const events = [];
  const operations = [];
  const switchCalls = [];
  const clears = [];
  const confirmCalls = [];
  const pending = { switch: [], logout: [], health: [] };
  const controls = { healthDeferred: false, statuses };
  const data = {
    activeSource,
    loginMode: 'account',
    user: { nickname: '网易云用户', avatarUrl: 'netease-avatar' },
    liked: { songs: [1, 2] },
    providerUsers: {
      qq: { nickname: 'QQ 用户', avatarUrl: 'qq-avatar' },
      netease: { nickname: '其它平台缓存' },
    },
  };
  const store = {
    state: {
      data,
      player: {
        resetForSourceSwitch() {
          operations.push('reset');
        },
      },
    },
    dispatch(type, message) {
      operations.push(`toast:${message}`);
    },
    commit(type, payload) {
      operations.push(`commit:${payload.key}`);
      if (type === 'updateData') data[payload.key] = payload.value;
    },
  };
  const context = vm.createContext({
    console,
    window: {
      confirm(message) {
        confirmCalls.push(message);
        return typeof confirm === 'function' ? confirm() : confirm;
      },
    },
  });
  const componentModule = new vm.SourceTextModule(SCRIPT, {
    context,
    identifier: COMPONENT_URL.href,
  });
  const vueModule = new vm.SyntheticModule(
    ['default'],
    function () {
      this.setExport('default', Vue);
    },
    { context }
  );
  const musicModule = new vm.SyntheticModule(
    ['clearProviderUser', 'getProviderStatuses', 'invokeProvider'],
    function () {
      this.setExport('getProviderStatuses', () => {
        operations.push('health');
        if (controls.healthDeferred) {
          const d = deferred();
          pending.health.push(d);
          return d.promise;
        }
        return Promise.resolve(controls.statuses);
      });
      this.setExport('invokeProvider', (provider, action, params) => {
        operations.push(`${provider}:${action}`);
        if (logoutDeferred) {
          const d = deferred();
          pending.logout.push(d);
          return d.promise;
        }
        return Promise.resolve({ ...logoutResult, data: { params } });
      });
      this.setExport('clearProviderUser', provider => {
        operations.push(`clear:${provider}`);
        clears.push(provider);
        if (provider !== 'qq') return false;
        delete data.providerUsers.qq;
        return true;
      });
    },
    { context }
  );
  const switchModule = new vm.SyntheticModule(
    ['switchProvider'],
    function () {
      this.setExport('switchProvider', source => {
        operations.push(`switch:${source}`);
        switchCalls.push(source);
        if (switchDeferred) {
          const d = deferred();
          pending.switch.push(d);
          return d.promise;
        }
        return Promise.resolve({ ok: true });
      });
    },
    { context }
  );
  const authModule = new vm.SyntheticModule(
    ['doLogout', 'isLooseLoggedIn'],
    function () {
      this.setExport('doLogout', () => {
        operations.push('netease:logout');
        data.user = {};
        data.loginMode = null;
      });
      this.setExport(
        'isLooseLoggedIn',
        () => data.loginMode === 'account' || data.loginMode === 'username'
      );
    },
    { context }
  );
  const appImageModule = new vm.SyntheticModule(
    ['default'],
    function () {
      this.setExport('default', {
        name: 'AppImage',
        props: ['src', 'size', 'source', 'fallback', 'lazy', 'alt'],
        render(createElement) {
          return createElement('img', {
            attrs: { src: this.src, alt: this.alt },
          });
        },
      });
    },
    { context }
  );
  const modules = {
    vue: vueModule,
    '@/components/AppImage.vue': appImageModule,
    '@/services/music': musicModule,
    '@/services/music/switch': switchModule,
    '@/utils/auth': authModule,
  };
  await componentModule.link(specifier => {
    if (!modules[specifier]) throw new Error(`未知 mock 依赖：${specifier}`);
    return modules[specifier];
  });
  await componentModule.evaluate();

  const component = componentModule.namespace.default;
  const createPage = (pageVariant = variant) => {
    const page = {
      ...component.data(),
      variant: pageVariant,
      $store: store,
      $router: {
        push: path =>
          operations.push(
            `route:${typeof path === 'string' ? path : path.name}`
          ),
      },
      $emit: (name, value) => events.push({ name, value }),
    };
    for (const [name, method] of Object.entries(component.methods)) {
      page[name] = method.bind(page);
    }
    for (const [name, getter] of Object.entries(component.computed)) {
      Object.defineProperty(page, name, { get: getter.bind(page) });
    }
    component.created.call(page);
    return page;
  };
  const mount = (pageVariant = variant) =>
    new Vue({
      ...component,
      propsData: { variant: pageVariant },
      beforeCreate() {
        this.$store = store;
        this.$router = {
          push: path =>
            operations.push(
              `route:${typeof path === 'string' ? path : path.name}`
            ),
        };
      },
      render: new Function(COMPILED.render),
      staticRenderFns: COMPILED.staticRenderFns.map(fn => new Function(fn)),
    });
  const page = createPage();
  await flush();
  operations.length = 0;
  return {
    component,
    page,
    data,
    store,
    events,
    operations,
    switchCalls,
    clears,
    confirmCalls,
    pending,
    controls,
    createPage,
    mount,
    async settle(kind, index, value) {
      pending[kind][index].resolve(value);
      await flush();
    },
  };
}

test('Navbar/settings 各挂载一个共用组件，QQ 资料与网易云展示隔离', () => {
  assert.equal((NAVBAR_SOURCE.match(/<ProviderSwitcher/g) || []).length, 1);
  assert.equal((SETTINGS_SOURCE.match(/<ProviderSwitcher/g) || []).length, 1);
  assert.match(NAVBAR_SOURCE, /providerUsers\?\.qq\?\.avatarUrl/);
  assert.match(SETTINGS_SOURCE, /providerUsers\?\.qq \|\| \{\}/);
  assert.match(
    SETTINGS_SOURCE,
    /<ProviderSwitcher variant="setting" class="item" \/>/
  );
  assert.match(SETTINGS_SOURCE, /v-if="activeSource === 'netease'"/);
  assert.doesNotMatch(COMPONENT_SOURCE, /kugou/);
  assert.doesNotMatch(NAVBAR_SOURCE, /@click="logout"/);
});

test('仅列 netease/qq，当前 expired 与 disabled 均显示状态且能手选 netease', async () => {
  const expired = await setup({
    statuses: [
      NETEASE,
      { ...QQ, loggedIn: false, state: 'expired' },
      { id: 'kugou', name: '酷狗', available: true },
    ],
  });
  assert.deepEqual(
    Array.from(expired.page.sources, item => item.id),
    ['netease', 'qq']
  );
  const qq = expired.page.sources.find(item => item.id === 'qq');
  assert.equal(expired.page.isCurrent(qq), true);
  assert.equal(expired.page.statusOf(qq), 'expired');
  assert.equal(expired.page.subText(qq), '登录已过期');
  assert.equal(
    expired.page.sources.find(item => item.id === 'netease').nickname,
    '网易云用户'
  );
  assert.equal(qq.nickname, 'QQ 用户');
  assert.equal(
    expired.page.sources.find(item => item.id === 'netease').avatarUrl,
    'netease-avatar'
  );
  assert.equal(qq.avatarUrl, 'qq-avatar');
  assert.match(COMPONENT_SOURCE, /class="provider-avatar"/);
  assert.doesNotMatch(COMPONENT_SOURCE, /provider-mark/);

  const disabled = await setup({
    statuses: [
      NETEASE,
      { ...QQ, available: false, loggedIn: false, reason: 'disabled' },
    ],
  });
  const disabledQQ = disabled.page.sources.find(item => item.id === 'qq');
  assert.equal(disabled.page.subText(disabledQQ), '已关闭');
  await disabled.page.onSelect(disabledQQ);
  assert.equal(disabled.switchCalls.length, 0);
  await disabled.page.onSelect(NETEASE);
  assert.deepEqual(disabled.switchCalls, ['netease']);
});

test('menu/setting 两入口共用 select 事件与 D1 switchProvider', async () => {
  for (const variant of ['menu', 'setting']) {
    const { page, events, switchCalls, operations } = await setup({ variant });
    await page.onSelect(NETEASE);
    assert.deepEqual(events, [{ name: 'select', value: 'netease' }]);
    assert.deepEqual(switchCalls, ['netease']);
    assert.deepEqual(operations, ['switch:netease', 'health']);
    assert.equal(page.busy, '');
  }
});

test('当前 QQ 退出严格 reset → auth.logout → 清资料 → 留 /login/qq', async () => {
  const { page, data, events, operations, clears } = await setup({
    activeSource: 'qq',
  });
  const originalUser = data.user;
  const originalLiked = data.liked;
  await page.onLogout(QQ);
  assert.deepEqual(events, [{ name: 'logout', value: 'qq' }]);
  assert.deepEqual(operations, [
    'reset',
    'qq:auth.logout',
    'clear:qq',
    'health',
    'route:/login/qq',
  ]);
  assert.deepEqual(clears, ['qq']);
  assert.equal(
    Object.prototype.hasOwnProperty.call(data.providerUsers, 'qq'),
    false
  );
  assert.equal(data.providerUsers.netease.nickname, '其它平台缓存');
  assert.equal(data.user, originalUser);
  assert.equal(data.liked, originalLiked);
  assert.equal(page.busy, '');
});

test('非当前 QQ 退出不动播放器/路由，网易云资料与喜欢列表不变', async () => {
  const { page, data, operations, clears } = await setup({
    activeSource: 'netease',
  });
  const originalUser = data.user;
  const originalLiked = data.liked;
  await page.onLogout(QQ);
  assert.deepEqual(operations, ['qq:auth.logout', 'clear:qq', 'health']);
  assert.deepEqual(clears, ['qq']);
  assert.equal(
    Object.prototype.hasOwnProperty.call(data.providerUsers, 'qq'),
    false
  );
  assert.equal(data.user, originalUser);
  assert.equal(data.liked, originalLiked);
  assert.equal(
    operations.some(item => item.startsWith('reset')),
    false
  );
  assert.equal(
    operations.some(item => item.startsWith('route:')),
    false
  );
});

test('QQ 退出取消不伪装成功，网易云项不走 QQ 退出', async () => {
  const cancelled = await setup({ confirm: false });
  await cancelled.page.onLogout(QQ);
  assert.deepEqual(cancelled.operations, []);
  assert.equal(cancelled.clears.length, 0);
  assert.equal(cancelled.confirmCalls.length, 1);
  assert.equal(cancelled.page.busy, '');

  const netease = await setup();
  assert.equal(netease.page.canLogout(NETEASE), false);
  await netease.page.onLogout(NETEASE);
  assert.deepEqual(netease.operations, []);
});

test('当前网易云复用统一退出入口，清理账号后返回首页', async () => {
  const h = await setup({ activeSource: 'netease' });
  const netease = h.page.sources.find(item => item.id === 'netease');
  assert.equal(h.page.canLogout(netease), true);
  assert.equal(h.page.subText(netease), '已登录 · 网易云用户');
  assert.equal(
    (COMPONENT_SOURCE.match(/class="item-logout"/g) || []).length,
    1
  );

  await h.page.onLogout(netease);
  assert.deepEqual(h.events, [{ name: 'logout', value: 'netease' }]);
  assert.deepEqual(h.operations, ['netease:logout', 'health', 'route:home']);
  assert.deepEqual(h.data.user, {});
  assert.equal(h.data.loginMode, null);
  assert.equal(h.data.providerUsers.qq.nickname, 'QQ 用户');
  assert.equal(h.page.busy, '');
});

test('慢 switch 期间 logout 完全 no-op，health 返回前仍持锁', async () => {
  const h = await setup({ switchDeferred: true });
  const switching = h.page.onSelect(NETEASE);
  await flush();
  assert.equal(h.page.busy, 'netease');
  await h.page.onLogout(QQ);
  assert.deepEqual(h.operations, ['switch:netease']);
  assert.equal(h.confirmCalls.length, 0);
  assert.equal(h.clears.length, 0);

  h.controls.healthDeferred = true;
  await h.settle('switch', 0, { ok: true });
  assert.equal(h.page.busy, 'netease');
  await h.page.onLogout(QQ);
  assert.deepEqual(h.operations, ['switch:netease', 'health']);
  await h.settle('health', 0, [NETEASE, QQ]);
  await switching;
  assert.equal(h.page.busy, '');
  assert.equal(h.clears.length, 0);
});

test('Navbar/settings 两个真实 Vue 实例共享 busy，交叉 logout 被拦截', async () => {
  const h = await setup({ switchDeferred: true });
  const navbar = h.mount('menu');
  const settings = h.mount('setting');
  await flush();
  h.operations.length = 0;

  const switching = navbar.onSelect(NETEASE);
  await flush();
  assert.equal(navbar.busy, 'netease');
  assert.equal(settings.busy, 'netease');
  assert.equal(settings.canLogout(QQ), false);
  await settings.onLogout(QQ);
  assert.deepEqual(h.operations, ['switch:netease']);
  assert.equal(h.clears.length, 0);
  assert.equal(h.confirmCalls.length, 0);

  await h.settle('switch', 0, { ok: true });
  await switching;
  assert.equal(navbar.busy, '');
  assert.equal(settings.busy, '');
  navbar.$destroy();
  settings.$destroy();
});

test('logout pending 时 select 不执行，成功仍按原顺序清资料并路由', async () => {
  const h = await setup({ activeSource: 'qq', logoutDeferred: true });
  const other = h.createPage('setting');
  await flush();
  h.operations.length = 0;
  const loggingOut = h.page.onLogout(QQ);
  await flush();
  await other.onSelect(NETEASE);
  assert.deepEqual(h.switchCalls, []);
  assert.deepEqual(h.events, [{ name: 'logout', value: 'qq' }]);
  assert.deepEqual(h.operations, ['reset', 'qq:auth.logout']);

  await h.settle('logout', 0, { ok: true });
  await loggingOut;
  assert.deepEqual(h.operations, [
    'reset',
    'qq:auth.logout',
    'clear:qq',
    'health',
    'route:/login/qq',
  ]);
  assert.equal(
    Object.prototype.hasOwnProperty.call(h.data.providerUsers, 'qq'),
    false
  );
});

test('confirm 返回前另一实例已开始时，logout 不再 reset 或清资料', async () => {
  let switching;
  const h = await setup({
    switchDeferred: true,
    confirm: () => {
      switching = h.page.onSelect(NETEASE);
      return true;
    },
  });
  await h.page.onLogout(QQ);
  assert.equal(h.page.busy, 'netease');
  assert.deepEqual(h.operations, ['switch:netease']);
  assert.equal(h.clears.length, 0);
  await h.settle('switch', 0, { ok: true });
  await switching;
  assert.deepEqual(h.operations, ['switch:netease', 'health']);
});

test('logout 失败与 SESSION_EXPIRED 均只 toast，不清资料不跳路由', async () => {
  for (const code of ['NETWORK_ERROR', 'SESSION_EXPIRED']) {
    const h = await setup({
      logoutResult: { ok: false, error: { code } },
    });
    await h.page.onLogout(QQ);
    assert.deepEqual(h.operations, [
      'reset',
      'qq:auth.logout',
      'toast:退出失败，请稍后重试',
    ]);
    assert.equal(h.clears.length, 0);
    assert.equal(h.data.providerUsers.qq.nickname, 'QQ 用户');
    assert.equal(h.page.busy, '');
  }
});

test('迟到 finally 不释放新操作锁，也不覆盖新操作的 health', async () => {
  const h = await setup({ switchDeferred: true, logoutDeferred: true });
  const staleSwitch = h.page.onSelect(NETEASE);
  await flush();
  h.page.finishOperation(1);
  const loggingOut = h.page.onLogout(QQ);
  await flush();
  assert.equal(h.page.busy, 'qq');

  await h.settle('switch', 0, { ok: true });
  await staleSwitch;
  assert.equal(h.page.busy, 'qq');
  assert.deepEqual(h.operations, ['switch:netease', 'reset', 'qq:auth.logout']);

  await h.settle('logout', 0, { ok: true });
  await loggingOut;
  assert.equal(h.page.busy, '');
  assert.deepEqual(h.operations, [
    'switch:netease',
    'reset',
    'qq:auth.logout',
    'clear:qq',
    'health',
    'route:/login/qq',
  ]);
});

test('迟到 logout 成功仍清资料，但不刷新 health、不释放新锁或跳路由', async () => {
  const h = await setup({ switchDeferred: true, logoutDeferred: true });
  const staleLogout = h.page.onLogout(QQ);
  await flush();
  h.page.finishOperation(1);
  const switching = h.page.onSelect(NETEASE);
  await flush();

  await h.settle('logout', 0, { ok: true });
  await staleLogout;
  assert.equal(
    Object.prototype.hasOwnProperty.call(h.data.providerUsers, 'qq'),
    false
  );
  assert.equal(h.page.busy, 'netease');
  assert.deepEqual(h.operations, [
    'reset',
    'qq:auth.logout',
    'switch:netease',
    'clear:qq',
  ]);

  await h.settle('switch', 0, { ok: true });
  await switching;
  assert.equal(h.page.busy, '');
  assert.equal(
    h.operations.some(item => item.startsWith('route:')),
    false
  );
});

test('setting 单平台隐藏，menu 单平台仍保留账号退出入口', async () => {
  const h = await setup({ variant: 'setting' });
  const setting = h.mount('setting');
  await flush();
  const root = setting._render();
  assert.equal(root.data.staticClass, 'provider-switcher');
  const children = root.children.filter(child => child.tag);
  assert.equal(children[0].data.staticClass, 'left');
  assert.equal(children[1].data.class, 'right');
  assert.equal(children[0].children[0].children[0].text, '当前平台');
  setting.$destroy();

  const menu = h.mount('menu');
  await flush();
  const menuRoot = menu._render();
  const menuChildren = menuRoot.children.filter(child => child.tag);
  assert.equal(menuChildren[0].data.staticClass, 'group-title');
  assert.equal(menuChildren[1].data.class, 'provider-list');
  menu.$destroy();

  const single = await setup({
    variant: 'setting',
    statuses: [NETEASE],
    activeSource: 'netease',
  });
  const hidden = single.mount('setting');
  await flush();
  assert.equal(hidden._render().isComment, true);
  hidden.$destroy();

  const singleMenu = single.mount('menu');
  await flush();
  assert.equal(singleMenu._render().isComment, false);
  assert.equal(singleMenu.canLogout(singleMenu.sources[0]), true);
  singleMenu.$destroy();
});
