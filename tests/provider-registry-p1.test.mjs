import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import {
  ACTION_WHITELIST,
  ERROR_CODES,
} from '../src/electron/providers/types.js';

const nodeRequire = createRequire(import.meta.url);
const originalLoad = Module._load;
const originalRequire = global.require;
const originalConsoleError = console.error;
let qqAdapter = null;
let qqLoadError = null;
let electronMock = null;
let registrySequence = 0;

// B1 文件尚未落地，在 CJS 加载层注入合成 adapter，测试不创建 QQ 文件也不触网
Module._load = function (request) {
  if (
    request === './qq/index.js' ||
    request === './src/electron/providers/qq/index.js'
  ) {
    if (qqLoadError) throw qqLoadError;
    return qqAdapter;
  }
  if (request === 'electron' && electronMock) return electronMock;
  return originalLoad.apply(this, arguments);
};

function createStore({
  active = 'netease',
  enabled = ['netease', 'qq'],
  version = 2,
  failWrite = false,
} = {}) {
  const values = {
    'providers.active': active,
    'settings.enabledSources': enabled,
    'settings.providerListVersion': version,
  };
  const writes = [];
  return {
    values,
    writes,
    get(key) {
      return values[key];
    },
    set(key, value) {
      writes.push({ key, value });
      if (failWrite) throw new Error('synthetic active write failure');
      values[key] = value;
    },
  };
}

function createQQ(overrides = {}) {
  const calls = [];
  const adapter = {
    id: 'qq',
    name: 'QQ音乐',
    actions: Object.keys(ACTION_WHITELIST).filter(
      action => ACTION_WHITELIST[action].phase === 'P1'
    ),
    status() {
      return {
        id: 'qq',
        name: 'QQ音乐',
        available: true,
        session: { known: true, loggedIn: true, state: 'logged_in' },
      };
    },
    async invoke(action, params) {
      calls.push({ action, params });
      return { action, params };
    },
    ...overrides,
  };
  return { adapter, calls };
}

async function freshRegistry(store) {
  const url = new URL(
    `../src/electron/providers/registry.js?test=${++registrySequence}`,
    import.meta.url
  );
  const { providerRegistry } = await import(url.href);
  providerRegistry.init({ store });
  return providerRegistry;
}

function assertError(result, code) {
  assert.equal(result.ok, false);
  assert.equal(result.error.code, code);
}

async function testMigration() {
  qqAdapter = createQQ().adapter;
  const oldStore = createStore({
    active: 'qq',
    enabled: ['netease'],
    version: 1,
  });
  oldStore.values['settings.other'] = 'keep-me';
  const oldRegistry = await freshRegistry(oldStore);
  assert.deepEqual(oldStore.writes, [
    { key: 'settings.enabledSources', value: ['netease', 'qq'] },
    { key: 'settings.providerListVersion', value: 2 },
  ]);
  assert.equal(oldRegistry.health()[1].available, true);
  assert.equal(oldRegistry.active(), 'qq');
  assert.equal(oldStore.values['settings.other'], 'keep-me');
  oldRegistry.init({ store: oldStore });
  assert.equal(oldStore.writes.length, 2);

  const disabledStore = createStore({ enabled: ['netease'], version: 2 });
  const disabledRegistry = await freshRegistry(disabledStore);
  assert.equal(disabledStore.writes.length, 0);
  assert.equal(disabledRegistry.health()[1].reason, 'disabled');

  const emptyStore = createStore({ enabled: [], version: 2 });
  const emptyRegistry = await freshRegistry(emptyStore);
  assert.equal(emptyStore.writes.length, 0);
  assert.equal(
    emptyRegistry.health().every(status => !status.available),
    true
  );

  for (const enabled of [undefined, 'invalid', ['netease', 'kugou']]) {
    const store = createStore({ enabled, version: 1 });
    const registry = await freshRegistry(store);
    assert.deepEqual(store.writes, [
      { key: 'settings.enabledSources', value: ['netease', 'qq'] },
      { key: 'settings.providerListVersion', value: 2 },
    ]);
    assert.equal(registry.health()[1].available, true);
  }

  const getFailure = {
    writes: [],
    get() {
      throw new Error('synthetic read failure');
    },
    set(key, value) {
      this.writes.push({ key, value });
    },
  };
  let getFailureRegistry;
  await assert.doesNotReject(async () => {
    getFailureRegistry = await freshRegistry(getFailure);
  });
  assert.doesNotThrow(() => getFailureRegistry.health());
  assert.equal(getFailure.writes.length, 0);

  const firstSetFailure = createStore({ enabled: ['netease'], version: 1 });
  firstSetFailure.set = function (key, value) {
    this.writes.push({ key, value });
    throw new Error('synthetic first migration write failure');
  };
  let firstFailureRegistry;
  await assert.doesNotReject(async () => {
    firstFailureRegistry = await freshRegistry(firstSetFailure);
  });
  assert.equal(firstSetFailure.writes.length, 1);
  assert.equal(firstSetFailure.writes[0].key, 'settings.enabledSources');
  assert.equal(firstSetFailure.values['settings.providerListVersion'], 1);
  assert.doesNotThrow(() => firstFailureRegistry.health());

  const secondSetFailure = createStore({ enabled: ['netease'], version: 1 });
  const writeEnabled = secondSetFailure.set;
  secondSetFailure.set = function (key, value) {
    if (key === 'settings.providerListVersion') {
      this.writes.push({ key, value });
      throw new Error('synthetic second migration write failure');
    }
    writeEnabled.call(this, key, value);
  };
  await assert.doesNotReject(async () => {
    const registry = await freshRegistry(secondSetFailure);
    assert.equal(registry.health()[1].available, true);
  });
  assert.equal(secondSetFailure.writes.length, 2);
  assert.equal(secondSetFailure.values['settings.providerListVersion'], 1);
  assert.deepEqual(secondSetFailure.values['settings.enabledSources'], [
    'netease',
    'qq',
  ]);

  const noStoreRegistry = await freshRegistry();
  assert.equal(Array.isArray(noStoreRegistry.health()), true);
  console.log('PASS migration：主进程一次性加法迁移、显式禁用与异常降级');
}

async function testHealthAndIsolation() {
  const available = createQQ();
  qqAdapter = available.adapter;
  const registry = await freshRegistry(createStore());
  const statuses = registry.health();
  assert.deepEqual(statuses[0].session, { known: false });
  assert.equal(statuses[0].available, true);
  assert.equal(statuses[1].available, true);
  assert.deepEqual(statuses[1].session, {
    known: true,
    loggedIn: true,
    state: 'logged_in',
  });
  console.log('PASS health：同步本地三态，netease 保持 session.known=false');

  qqAdapter = createQQ({
    status() {
      return Promise.resolve({ available: true });
    },
  }).adapter;
  const promiseRegistry = await freshRegistry(createStore());
  const promiseStatus = promiseRegistry.health()[1];
  assert.equal(promiseStatus.available, false);
  assert.equal(promiseStatus.reason, 'status_unavailable');
  assert.equal(promiseStatus.session.known, true);

  const unhandled = [];
  const onUnhandled = reason => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    qqAdapter = createQQ({
      status() {
        return Promise.reject(new Error('synthetic rejected status'));
      },
    }).adapter;
    const rejectedRegistry = await freshRegistry(createStore());
    const rejectedStatuses = rejectedRegistry.health();
    assert.equal(rejectedStatuses[0].available, true);
    assert.equal(rejectedStatuses[1].reason, 'status_unavailable');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(unhandled.length, 0);
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }

  const missingFlagStore = createStore();
  delete missingFlagStore.values['settings.enabledSources'];
  qqAdapter = available.adapter;
  const missingFlagRegistry = await freshRegistry(missingFlagStore);
  assert.equal(missingFlagRegistry.health()[1].available, true);
  assert.equal(
    (await missingFlagRegistry.invoke('qq', 'auth.session.status', {})).ok,
    true
  );

  qqLoadError = new Error('synthetic QQ load failure');
  const failedRegistry = await freshRegistry(createStore());
  const failedStatuses = failedRegistry.health();
  assert.equal(failedStatuses[0].available, true);
  assert.equal(failedStatuses[1].reason, 'load_failed');
  assertError(
    await failedRegistry.invoke('qq', 'auth.session.status', {}),
    ERROR_CODES.PROVIDER_UNAVAILABLE
  );
  qqLoadError = null;

  const disabled = createQQ();
  qqAdapter = disabled.adapter;
  const disabledRegistry = await freshRegistry(
    createStore({ enabled: ['netease'], version: 2 })
  );
  assert.equal(disabledRegistry.health()[1].reason, 'disabled');
  assertError(
    await disabledRegistry.invoke('qq', 'auth.session.status', {}),
    ERROR_CODES.PROVIDER_UNAVAILABLE
  );
  assertError(
    disabledRegistry.activate('qq'),
    ERROR_CODES.PROVIDER_UNAVAILABLE
  );
  assert.equal(disabled.calls.length, 0);
  console.log(
    'PASS isolation：Promise status 拒绝，load_failed/disabled 单平台隔离'
  );
}

async function testParams() {
  const mock = createQQ();
  qqAdapter = mock.adapter;
  const registry = await freshRegistry(createStore());
  const invalidCases = [
    ['playlist.recommend', { limit: 0 }],
    ['playlist.recommend', { limit: 21 }],
    ['playlist.recommend', { limit: NaN }],
    ['playlist.recommend', { limit: 1.5 }],
    ['playlist.list', { limit: -1 }],
    ['playlist.list', { limit: 0 }],
    ['playlist.list', { limit: 101 }],
    ['playlist.list', { limit: NaN }],
    ['playlist.list', { limit: Infinity }],
    ['playlist.list', { limit: -Infinity }],
    ['playlist.list', { limit: 1.5 }],
    ['playlist.list', { limit: '50' }],
    ['search.tracks', { keywords: 'ok', limit: -1 }],
    ['search.tracks', { keywords: 'ok', limit: NaN }],
    ['search.tracks', { keywords: 'ok', limit: Infinity }],
    ['search.tracks', { keywords: 'ok', limit: 1.5 }],
    ['search.tracks', { keywords: 'ok', offset: -1 }],
    ['search.tracks', { keywords: 'ok', offset: NaN }],
    ['search.tracks', { keywords: 'ok', offset: Infinity }],
    ['search.tracks', { keywords: 'ok', offset: 0.5 }],
    ['search.tracks', { keywords: '' }],
    ['search.tracks', { keywords: '   ' }],
    ['search.tracks', { keywords: 'x'.repeat(101) }],
    ['search.tracks', { keywords: 'ok', extra: true }],
    ['track.detail', { ids: [] }],
    ['track.detail', { ids: [''] }],
    ['track.detail', { ids: ['   '] }],
    ['track.detail', { ids: [123] }],
    ['track.detail', { ids: 'songmid' }],
    ['track.detail', { ids: Array.from({ length: 101 }, (_, i) => String(i)) }],
    ['auth.qr.poll', {}],
    ['auth.qr.poll', { attemptId: '' }],
    ['auth.qr.poll', { attemptId: '   ' }],
    ['auth.qr.poll', { attemptId: 'x'.repeat(129) }],
    ['auth.qr.poll', { attemptId: 123 }],
    ['playlist.detail', { id: '' }],
    ['playlist.detail', { id: '   ' }],
    ['playlist.detail', { id: NaN }],
    ['playlist.detail', { id: Infinity }],
    ['auth.qr.create', { url: 'https://invalid.example' }],
    ['auth.qr.create', { headers: {} }],
    ['auth.qr.create', { cookie: 'synthetic' }],
    ['auth.qr.create', { referer: 'https://invalid.example' }],
    ['auth.session.status', { extra: 1 }],
  ];
  for (const [action, params] of invalidCases) {
    assertError(
      await registry.invoke('qq', action, params),
      ERROR_CODES.UNSUPPORTED
    );
  }
  assert.equal(mock.calls.length, 0);
  assertError(
    await registry.invoke('unknown', 'auth.session.status', {}),
    ERROR_CODES.PROVIDER_UNAVAILABLE
  );
  console.log(
    `PASS params：${invalidCases.length} 组非法值均在 adapter 前拒绝`
  );

  await registry.invoke('qq', 'playlist.list', {});
  await registry.invoke('qq', 'search.tracks', {
    keywords: '  hello  ',
    limit: 10,
    offset: 0,
  });
  await registry.invoke('qq', 'auth.qr.poll', { attemptId: '  attempt-1  ' });
  await registry.invoke('qq', 'track.detail', { ids: ['songmid'] });
  await registry.invoke('qq', 'playlist.recommend', { limit: 10 });
  assert.deepEqual(mock.calls[0].params, { limit: 50 });
  assert.deepEqual(mock.calls[1].params, {
    keywords: 'hello',
    limit: 10,
    offset: 0,
  });
  assert.deepEqual(mock.calls[2].params, { attemptId: 'attempt-1' });
  assert.deepEqual(mock.calls[3].params, { ids: ['songmid'] });
  assert.deepEqual(mock.calls[4].params, { limit: 10 });
  const playUrl = await registry.invoke('qq', 'track.playUrl', {
    id: 'songmid',
  });
  assert.equal(playUrl.ok, true);
  assert.deepEqual(mock.calls[5], {
    action: 'track.playUrl',
    params: { id: 'songmid' },
  });
  assertError(
    await registry.invoke('netease', 'search.tracks', { keywords: 'hello' }),
    ERROR_CODES.UNSUPPORTED
  );
  console.log(
    'PASS params：默认 limit=50、keywords/attemptId trim 与合法 ids 放行'
  );
}

async function testDiagnostics() {
  let shouldFail = true;
  const mock = createQQ({
    async invoke() {
      if (shouldFail) {
        const error = new Error('synthetic expired');
        error.code = ERROR_CODES.SESSION_EXPIRED;
        throw error;
      }
      return { loggedIn: true, state: 'logged_in' };
    },
  });
  qqAdapter = mock.adapter;
  const registry = await freshRegistry(createStore());
  console.error = () => {};
  try {
    assertError(
      await registry.invoke('qq', 'auth.session.status', {}),
      ERROR_CODES.SESSION_EXPIRED
    );
  } finally {
    console.error = originalConsoleError;
  }
  assert.equal(registry.health()[1].lastErrorCode, ERROR_CODES.SESSION_EXPIRED);
  shouldFail = false;
  const result = await registry.invoke('qq', 'auth.session.status', {});
  assert.equal(result.ok, true);
  assert.equal(registry.health()[1].lastErrorCode, undefined);
  console.log('PASS diagnostics：成功 invoke 清除该 source 已恢复诊断');
}

async function testActive() {
  const mock = createQQ();
  qqAdapter = mock.adapter;
  const disabledStore = createStore({
    active: 'qq',
    enabled: ['netease'],
    version: 2,
  });
  const disabledRegistry = await freshRegistry(disabledStore);
  assert.equal(disabledRegistry.active(), 'qq');
  assert.equal(disabledStore.writes.length, 0);

  qqLoadError = new Error('synthetic QQ load failure');
  const failedStore = createStore({ active: 'qq' });
  const failedRegistry = await freshRegistry(failedStore);
  assert.equal(failedRegistry.active(), 'qq');
  assertError(failedRegistry.activate('qq'), ERROR_CODES.PROVIDER_UNAVAILABLE);
  assert.equal(failedStore.values['providers.active'], 'qq');
  assert.equal(failedStore.writes.length, 0);
  qqLoadError = null;

  qqAdapter = mock.adapter;
  const corruptStore = createStore({ active: 'broken-source' });
  const corruptRegistry = await freshRegistry(corruptStore);
  assert.equal(corruptRegistry.active(), 'netease');
  assert.equal(corruptStore.values['providers.active'], 'broken-source');
  assert.equal(corruptStore.writes.length, 0);
  assertError(
    corruptRegistry.activate('unknown'),
    ERROR_CODES.PROVIDER_UNAVAILABLE
  );
  assert.equal(corruptStore.writes.length, 0);

  const store = createStore();
  const registry = await freshRegistry(store);
  assert.deepEqual(registry.activate('qq'), {
    ok: true,
    data: { activeSource: 'qq' },
  });
  assert.equal(registry.active(), 'qq');
  assert.equal(store.writes.length, 1);

  const writeFailStore = createStore({ failWrite: true });
  const writeFailRegistry = await freshRegistry(writeFailStore);
  assertError(
    writeFailRegistry.activate('qq'),
    ERROR_CODES.PROVIDER_UNAVAILABLE
  );
  assert.equal(writeFailStore.values['providers.active'], 'netease');
  assert.equal(writeFailStore.writes.length, 1);
  console.log(
    'PASS active：只读校正损坏值，有效不可用保持；提交失败不改原 active'
  );
}

async function testIpc() {
  const handlers = new Map();
  const sent = [];
  const ipcMain = {
    handle(channel, handler) {
      if (handlers.has(channel)) throw new Error('duplicate handler');
      handlers.set(channel, handler);
    },
  };
  electronMock = {
    ipcMain,
    BrowserWindow: {
      getAllWindows() {
        return [
          {
            webContents: {
              send: (channel, payload) => sent.push({ channel, payload }),
            },
          },
        ];
      },
    },
  };
  global.require = nodeRequire;
  const mock = createQQ();
  qqAdapter = mock.adapter;
  const ipcUrl = new URL(
    '../src/electron/providers/ipc.js?test=registry-p1',
    import.meta.url
  );
  const { registerProviderIpc, sendSessionChanged } = await import(ipcUrl.href);
  const store = createStore();
  assert.equal(registerProviderIpc({ store }), true);
  assert.equal(registerProviderIpc({ store }), false);
  // 注册完成后移除测试用全局 require，adapter 仍按 registry 自身的纯 Node 路径加载
  global.require = originalRequire;
  assert.deepEqual([...handlers.keys()].sort(), [
    'provider:activate',
    'provider:active',
    'provider:health',
    'provider:invoke',
  ]);

  const health = await handlers.get('provider:health')();
  assert.equal(health.ok, true);
  assert.equal(Array.isArray(health.data), true);
  assert.equal(health.data[0].available, true);
  assert.deepEqual(health.data[0].session, { known: false });
  assert.deepEqual(await handlers.get('provider:active')(), {
    ok: true,
    data: { activeSource: 'netease' },
  });
  assertError(
    await handlers.get('provider:activate')(null, { source: 'unknown' }),
    ERROR_CODES.PROVIDER_UNAVAILABLE
  );
  assertError(
    await handlers.get('provider:invoke')(null, {
      source: 'qq',
      action: 'search.tracks',
      params: { keywords: '' },
    }),
    ERROR_CODES.UNSUPPORTED
  );
  const malformedAction = { toString: null, valueOf: null };
  const malformedSource = { toString: null, valueOf: null };
  const malformedResults = await Promise.all([
    handlers.get('provider:invoke')(null, {
      source: 'qq',
      action: malformedAction,
      params: {},
    }),
    handlers.get('provider:invoke')(null, {
      source: malformedSource,
      action: 'auth.session.status',
      params: {},
    }),
  ]);
  for (const result of malformedResults) {
    assertError(result, ERROR_CODES.UNSUPPORTED);
  }
  assert.deepEqual(
    await handlers.get('provider:activate')(null, { source: 'qq' }),
    { ok: true, data: { activeSource: 'qq' } }
  );

  const status = { known: true, loggedIn: false, state: 'expired' };
  global.require = nodeRequire;
  assert.equal(sendSessionChanged('qq', status, 'SESSION_EXPIRED'), true);
  global.require = originalRequire;
  assert.deepEqual(sent[0], {
    channel: 'provider:session-changed',
    payload: { source: 'qq', status, reason: 'SESSION_EXPIRED' },
  });

  const { providerRegistry } = await import(
    '../src/electron/providers/registry.js'
  );
  const methods = {
    'provider:health': 'health',
    'provider:active': 'active',
    'provider:activate': 'activate',
    'provider:invoke': 'invoke',
  };
  console.error = () => {};
  try {
    for (const [channel, method] of Object.entries(methods)) {
      const original = providerRegistry[method];
      providerRegistry[method] = () => {
        throw new Error('synthetic IPC failure');
      };
      const payload =
        channel === 'provider:invoke'
          ? { source: 'qq', action: malformedAction, params: {} }
          : {};
      const result = await handlers.get(channel)(null, payload);
      assertError(result, ERROR_CODES.UPSTREAM_ERROR);
      providerRegistry[method] = original;
    }
  } finally {
    console.error = originalConsoleError;
  }
  console.log(
    'PASS IPC：四通道幂等注册、统一信封永不 reject、session-changed 形状不变'
  );
}

async function run() {
  try {
    await testMigration();
    await testHealthAndIsolation();
    await testParams();
    await testDiagnostics();
    await testActive();
    await testIpc();
    console.log('PASS provider-registry-p1：全部断言通过');
  } finally {
    Module._load = originalLoad;
    global.require = originalRequire;
    console.error = originalConsoleError;
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
