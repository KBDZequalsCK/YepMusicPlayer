/**
 * P1-A3 renderer 门面 mock 自测。
 * 运行：node --experimental-vm-modules tests/music-remote-p1.test.mjs
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const MUSIC_DIR = new URL('../src/services/music/', import.meta.url);

function createIpc(invoke = async () => ({ ok: true, data: [] })) {
  const calls = [];
  const listeners = new Map();
  return {
    calls,
    listeners,
    async invoke(channel, payload) {
      calls.push({ channel, payload });
      return invoke(channel, payload);
    },
    on(channel, listener) {
      const current = listeners.get(channel) || [];
      listeners.set(channel, [...current, listener]);
    },
    removeListener(channel, listener) {
      listeners.set(
        channel,
        (listeners.get(channel) || []).filter(item => item !== listener)
      );
    },
  };
}

async function loadFacade({ electron = true, ipc, data, auth } = {}) {
  const ipcRenderer = ipc === undefined ? createIpc() : ipc;
  const commits = [];
  const account = auth || { loggedIn: false };
  const store = {
    state: {
      data: {
        activeSource: 'netease',
        user: { nickname: '网易云用户' },
        liked: { songs: [1, 2] },
        ...data,
      },
    },
    commit(type, payload) {
      commits.push({ type, payload });
      if (type === 'updateData') this.state.data[payload.key] = payload.value;
    },
  };
  const context = vm.createContext({
    console,
    process: { env: { IS_ELECTRON: electron } },
    window: { require: () => ({ ipcRenderer }) },
  });
  const source = async name =>
    new vm.SourceTextModule(await readFile(new URL(name, MUSIC_DIR), 'utf8'), {
      context,
      identifier: new URL(name, MUSIC_DIR).href,
    });
  const [index, remote, capabilities] = await Promise.all([
    source('index.js'),
    source('remote.js'),
    source('capabilities.js'),
  ]);
  const storeModule = new vm.SyntheticModule(
    ['default'],
    function () {
      this.setExport('default', store);
    },
    { context }
  );
  const authModule = new vm.SyntheticModule(
    ['isAccountLoggedIn'],
    function () {
      this.setExport('isAccountLoggedIn', () => account.loggedIn);
    },
    { context }
  );
  const modules = {
    './remote': remote,
    './capabilities': capabilities,
    '@/store': storeModule,
    '@/utils/auth': authModule,
  };
  await index.link(specifier => {
    if (!modules[specifier]) throw new Error(`未知 mock 依赖：${specifier}`);
    return modules[specifier];
  });
  await index.evaluate();
  return { api: index.namespace, ipc: ipcRenderer, store, commits, account };
}

function assertUnavailable(result) {
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'PROVIDER_UNAVAILABLE');
}

test('能力列出 QQ 播放与歌词，disabled QQ 不移除 netease', async () => {
  const { api } = await loadFacade();
  assert.deepEqual(
    Array.from(api.PROVIDER_META, item => item.id),
    ['netease', 'qq']
  );
  assert.equal(api.supportsAction('qq', 'track.detail'), true);
  assert.equal(api.supportsAction('qq', 'auth.logout'), true);
  assert.equal(api.supportsAction('qq', 'auth.session.logout'), false);
  assert.equal(api.supportsAction('qq', 'track.playUrl'), true);
  assert.equal(api.supportsAction('qq', 'track.lyric'), true);
  assert.equal(api.supportsAction('qq', 'track.like'), true);
  assert.equal(api.supportsAction('qq', 'track.likeStatus'), true);
  assert.equal(api.supportsAction('qq', 'playlist.writable'), true);
  assert.equal(api.supportsAction('qq', 'playlist.addTrack'), true);
  assert.equal(api.supportsAction('netease', 'track.like'), false);
  assert.equal(api.supportsAction('netease', 'track.playUrl'), false);
  assert.deepEqual(
    Array.from(api.getEnabledSources({ enabledSources: ['netease'] })),
    ['netease']
  );
  assert.equal(
    api.PROVIDER_META.some(item => item.id === 'netease'),
    true
  );
});

test('invoke/status/active/activate 使用冻结通道与信封', async () => {
  const ipc = createIpc(async channel => ({ ok: true, data: { channel } }));
  const { api } = await loadFacade({ ipc });
  assert.equal(
    (await api.invokeProvider('qq', 'track.detail', { ids: ['a'] })).ok,
    true
  );
  assert.equal((await api.invokeProviderHealth()).ok, true);
  assert.equal((await api.getProviderActive()).ok, true);
  assert.equal((await api.activateProvider('qq')).ok, true);
  assert.equal(
    JSON.stringify(ipc.calls),
    JSON.stringify([
      {
        channel: 'provider:invoke',
        payload: {
          source: 'qq',
          action: 'track.detail',
          params: { ids: ['a'] },
        },
      },
      { channel: 'provider:health' },
      { channel: 'provider:active' },
      { channel: 'provider:activate', payload: { source: 'qq' } },
    ])
  );
});

test('IPC reject/异常响应均兜为 PROVIDER_UNAVAILABLE，不向外 reject', async () => {
  const rejecting = createIpc(async () => {
    throw new Error('channel missing');
  });
  const { api } = await loadFacade({ ipc: rejecting });
  for (const result of await Promise.all([
    api.invokeProvider('qq', 'user.profile'),
    api.invokeProviderHealth(),
    api.getProviderActive(),
    api.activateProvider('qq'),
  ])) {
    assertUnavailable(result);
  }

  const malformed = await loadFacade({ ipc: createIpc(async () => null) });
  assertUnavailable(await malformed.api.getProviderActive());
});

test('web 与 Electron 无 IPC 均安全降级', async () => {
  for (const electron of [false, true]) {
    const { api } = await loadFacade({
      electron,
      ipc: null,
      auth: { loggedIn: true },
    });
    assertUnavailable(await api.invokeProvider('qq', 'user.profile'));
    assertUnavailable(await api.getProviderActive());
    assertUnavailable(await api.activateProvider('qq'));
    const statuses = await api.getProviderStatuses();
    assert.equal(statuses.length, 2);
    assert.equal(
      statuses.every(status => !status.available),
      true
    );
    assert.equal(
      statuses.find(status => status.id === 'netease').loggedIn,
      true
    );
    assert.equal(statuses.find(status => status.id === 'qq').loggedIn, false);
    assert.doesNotThrow(api.onProviderStatusChanged(() => {}));
  }
});

test('网易云只读 renderer 登录态，QQ 严格按主进程三态合并', async () => {
  let qqSession = { known: true, loggedIn: false, state: 'logged_out' };
  const ipc = createIpc(async () => ({
    ok: true,
    data: [
      {
        id: 'netease',
        name: '网易云音乐',
        available: true,
        session: { known: false },
      },
      {
        id: 'qq',
        name: 'QQ音乐',
        available: true,
        session: qqSession,
      },
    ],
  }));
  const { api, account } = await loadFacade({
    ipc,
    auth: { loggedIn: true },
  });

  let statuses = await api.getProviderStatuses();
  assert.equal(statuses[0].loggedIn, true);
  assert.equal(statuses[0].state, undefined);
  account.loggedIn = false;
  assert.equal((await api.getProviderStatuses())[0].loggedIn, false);

  for (const [state, rawLoggedIn, expected] of [
    ['logged_out', true, false],
    ['logged_in', false, true],
    ['expired', true, false],
  ]) {
    qqSession = { known: true, loggedIn: rawLoggedIn, state };
    statuses = await api.getProviderStatuses();
    assert.equal(statuses[1].state, state);
    assert.equal(statuses[1].loggedIn, expected);
  }
});

test('迟到的 session-changed 重新合并三态并映射过期原因', async () => {
  const ipc = createIpc();
  const { api } = await loadFacade({ ipc });
  const received = [];
  const unsubscribe = api.onProviderStatusChanged(status => {
    received.push(status);
  });
  const emit = payload => {
    for (const listener of ipc.listeners.get('provider:session-changed')) {
      listener({}, payload);
    }
  };
  emit({
    source: 'qq',
    status: {
      id: 'qq',
      available: true,
      session: { known: true, loggedIn: true, state: 'expired' },
    },
    reason: 'SESSION_EXPIRED',
  });
  assert.equal(received.length, 1);
  assert.equal(received[0].id, 'qq');
  assert.equal(received[0].state, 'expired');
  assert.equal(received[0].loggedIn, false);
  assert.equal(received[0].reason, 'SESSION_EXPIRED');
  unsubscribe();
  assert.equal(ipc.listeners.get('provider:session-changed').length, 0);
});

test('QQ 公开资料仅读写 providerUsers.qq，不污染 user/liked', async () => {
  const otherProvider = { nickname: '其它平台用户' };
  const { api, store, commits } = await loadFacade({
    data: { providerUsers: { netease: otherProvider } },
  });
  const originalUser = store.state.data.user;
  const originalLiked = store.state.data.liked;
  const profile = {
    userId: 'public-id',
    uid: 'qq:public-id',
    source: 'qq',
    nickname: 'QQ 用户',
    avatarUrl: '',
  };
  assert.equal(api.getProviderUser('qq'), null);
  assert.equal(api.setProviderUser('netease', profile), false);
  assert.equal(commits.length, 0);
  assert.equal(api.setProviderUser('qq', profile), true);
  assert.notEqual(api.getProviderUser('qq'), profile);
  assert.deepEqual({ ...api.getProviderUser('qq') }, profile);
  assert.equal(commits.length, 1);
  assert.equal(commits[0].type, 'updateData');
  assert.equal(commits[0].payload.key, 'providerUsers');
  assert.equal(store.state.data.providerUsers.netease, otherProvider);
  assert.equal(store.state.data.user, originalUser);
  assert.equal(store.state.data.liked, originalLiked);
  assert.equal(api.getProviderUser('netease'), null);
});

test('QQ 公开资料仅保留五字段白名单，剥离秘密且不修改输入', async () => {
  const otherProvider = { nickname: '其它平台用户' };
  const { api, store, commits } = await loadFacade({
    data: { providerUsers: { netease: otherProvider } },
  });
  const originalUser = store.state.data.user;
  const originalLiked = store.state.data.liked;
  const input = {
    userId: 'public-id',
    uid: 'qq:public-id',
    source: 'netease',
    nickname: 'QQ 用户',
    avatarUrl: 'avatar-url',
    cookies: ['session-cookie'],
    tokens: { access: 'session-token' },
    qrsig: 'qr-signature',
    ptqrtoken: 'qr-token',
    exchangeUrl: 'exchange-url',
    nested: { secret: 'nested-secret' },
    extra: 'extra-field',
  };
  const inputSnapshot = JSON.stringify(input);
  const expected = {
    userId: 'public-id',
    uid: 'qq:public-id',
    source: 'qq',
    nickname: 'QQ 用户',
    avatarUrl: 'avatar-url',
  };

  assert.equal(api.setProviderUser('qq', input), true);
  const stored = api.getProviderUser('qq');
  assert.deepEqual(Object.keys(stored), [
    'userId',
    'uid',
    'source',
    'nickname',
    'avatarUrl',
  ]);
  assert.deepEqual({ ...stored }, expected);
  assert.equal(JSON.stringify(input), inputSnapshot);
  assert.equal(commits.length, 1);
  assert.equal(commits[0].type, 'updateData');
  assert.equal(commits[0].payload.key, 'providerUsers');
  assert.equal(commits[0].payload.value.netease, otherProvider);
  assert.equal(commits[0].payload.value.qq, stored);
  assert.equal(store.state.data.providerUsers.netease, otherProvider);
  assert.equal(store.state.data.user, originalUser);
  assert.equal(store.state.data.liked, originalLiked);
});

test('QQ 公开资料缺失或非字符串字段安全置空', async () => {
  for (const input of [
    {},
    {
      userId: 123,
      uid: null,
      source: 'netease',
      nickname: false,
      avatarUrl: { url: 'not-a-string' },
    },
  ]) {
    const { api, commits } = await loadFacade();
    assert.equal(api.setProviderUser('qq', input), true);
    assert.equal(commits.length, 1);
    assert.deepEqual(
      { ...api.getProviderUser('qq') },
      {
        userId: '',
        uid: '',
        source: 'qq',
        nickname: '',
        avatarUrl: '',
      }
    );
  }
});

test('QQ 公开资料拒绝 null、数组与非对象输入且保持原状态', async () => {
  const existing = { nickname: '已缓存 QQ 用户' };
  const otherProvider = { nickname: '其它平台用户' };
  const { api, store, commits } = await loadFacade({
    data: { providerUsers: { qq: existing, netease: otherProvider } },
  });
  const originalProviders = store.state.data.providerUsers;
  const originalUser = store.state.data.user;
  const originalLiked = store.state.data.liked;
  const invalidInputs = [
    null,
    undefined,
    [],
    'qq',
    123,
    true,
    () => {},
    Symbol('qq'),
    1n,
  ];

  for (const input of invalidInputs) {
    assert.equal(api.setProviderUser('qq', input), false);
    assert.equal(commits.length, 0);
  }
  assert.equal(store.state.data.providerUsers, originalProviders);
  assert.equal(store.state.data.providerUsers.qq, existing);
  assert.equal(store.state.data.providerUsers.netease, otherProvider);
  assert.equal(api.getProviderUser('qq'), existing);
  assert.equal(store.state.data.user, originalUser);
  assert.equal(store.state.data.liked, originalLiked);
});

test('clearProviderUser 幂等删除 QQ 并保留特殊键与其它状态', async () => {
  const specialProviders = JSON.parse(
    '{"qq":{"nickname":"QQ 用户"},"netease":{"nickname":"网易云"},"__proto__":{"nickname":"proto"},"constructor":{"nickname":"constructor"}}'
  );
  const { api, store, commits } = await loadFacade({
    data: { providerUsers: specialProviders },
  });
  const originalProviders = store.state.data.providerUsers;
  const originalUser = store.state.data.user;
  const originalLiked = store.state.data.liked;

  for (const source of ['netease', '', null, undefined]) {
    assert.equal(api.clearProviderUser(source), false);
    assert.equal(commits.length, 0);
  }
  assert.equal(api.clearProviderUser('qq'), true);
  assert.equal(commits.length, 1);
  assert.equal(commits[0].type, 'updateData');
  assert.equal(commits[0].payload.key, 'providerUsers');
  const value = commits[0].payload.value;
  assert.equal(Object.prototype.hasOwnProperty.call(value, 'qq'), false);
  assert.equal(value.netease, specialProviders.netease);
  assert.equal(value.__proto__, specialProviders.__proto__);
  assert.equal(value.constructor, specialProviders.constructor);
  assert.equal(api.getProviderUser('qq'), null);
  assert.equal(originalProviders.qq.nickname, 'QQ 用户');
  assert.notEqual(store.state.data.providerUsers, originalProviders);
  assert.equal(store.state.data.user, originalUser);
  assert.equal(store.state.data.liked, originalLiked);

  assert.equal(api.clearProviderUser('qq'), true);
  assert.equal(commits.length, 1);
  const missing = await loadFacade({
    data: { providerUsers: { netease: specialProviders.netease } },
  });
  assert.equal(missing.api.clearProviderUser('qq'), true);
  assert.equal(missing.commits.length, 0);
});

test('QQ disabled 的 health 不影响手选可用 netease', async () => {
  const ipc = createIpc(async () => ({
    ok: true,
    data: [
      {
        id: 'netease',
        available: true,
        session: { known: false },
      },
      {
        id: 'qq',
        available: false,
        reason: 'disabled',
        session: { known: true, loggedIn: false, state: 'logged_out' },
      },
    ],
  }));
  const { api } = await loadFacade({ ipc });
  assert.equal((await api.getStatus('netease')).available, true);
  assert.equal((await api.getStatus('qq')).reason, 'disabled');
});
