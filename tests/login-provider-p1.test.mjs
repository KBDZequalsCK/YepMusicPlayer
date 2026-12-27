/**
 * P1-C1 扫码页状态机 mock 自测。
 * 运行：node --experimental-vm-modules tests/login-provider-p1.test.mjs
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const VIEW_URL = new URL('../src/views/loginProvider.vue', import.meta.url);
const SOURCE = await readFile(VIEW_URL, 'utf8');
const SCRIPT = SOURCE.match(/<script>([\s\S]*?)<\/script>/)[1];
const QR_IMAGE = 'data:image/png;base64,bW9jaw==';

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
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

function createTimers() {
  let nextId = 0;
  const tasks = new Map();
  return {
    setTimeout(fn) {
      nextId += 1;
      tasks.set(nextId, fn);
      return nextId;
    },
    clearTimeout(id) {
      tasks.delete(id);
    },
    get size() {
      return tasks.size;
    },
    async runNext() {
      const next = tasks.entries().next().value;
      assert.ok(next, '应有一个待执行 timer');
      tasks.delete(next[0]);
      await next[1]();
      await flush();
    },
  };
}

async function setup({
  handlers = {},
  source = 'qq',
  query = {},
  qrToString,
} = {}) {
  const timers = createTimers();
  const calls = [];
  const profiles = [];
  const routes = [];
  const qrCalls = [];
  const invokeProvider = async (provider, action, params) => {
    calls.push({ provider, action, params });
    if (!handlers[action]) {
      return { ok: false, error: { code: 'PARSE_ERROR' } };
    }
    return handlers[action](params);
  };
  const context = vm.createContext({
    console,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
  });
  const scriptModule = new vm.SourceTextModule(SCRIPT, {
    context,
    identifier: VIEW_URL.href,
  });
  const qrModule = new vm.SyntheticModule(
    ['default'],
    function () {
      this.setExport('default', {
        toString: async (content, options) => {
          qrCalls.push({ content, options });
          return qrToString
            ? qrToString()
            : '<svg xmlns="http://www.w3.org/2000/svg"/>';
        },
      });
    },
    { context }
  );
  const musicModule = new vm.SyntheticModule(
    ['invokeProvider', 'setProviderUser'],
    function () {
      this.setExport('invokeProvider', invokeProvider);
      this.setExport('setProviderUser', (provider, user) => {
        profiles.push({ provider, user });
        return true;
      });
    },
    { context }
  );
  await scriptModule.link(specifier => {
    if (specifier === 'qrcode') return qrModule;
    if (specifier === '@/services/music') return musicModule;
    throw new Error(`未知 mock 依赖：${specifier}`);
  });
  await scriptModule.evaluate();

  const component = scriptModule.namespace.default;
  const page = {
    ...component.data(),
    $route: { params: { source }, query },
    $router: { push: path => routes.push(path) },
  };
  for (const [name, method] of Object.entries(component.methods)) {
    page[name] = method.bind(page);
  }
  Object.defineProperty(page, 'source', {
    get: component.computed.source.bind(page),
  });
  component.created.call(page);
  await flush();
  return { component, page, timers, calls, profiles, routes, qrCalls };
}

function createHandler(attemptId = 'attempt-1') {
  return async () => ({
    ok: true,
    data: { attemptId, qrImage: QR_IMAGE, expiresIn: null },
  });
}

test('模板固定二维码尺寸，且无密集轮询、秘密日志或禁用输入', () => {
  assert.match(SOURCE, /width: 240px;\s*height: 240px;/);
  assert.match(
    SOURCE,
    /非官方登录方式，存在失效可能；暂不承诺 VIP 与版权受限内容。/
  );
  assert.doesNotMatch(SOURCE, /setInterval|console\.|<input|cancelled/);
  assert.doesNotMatch(SOURCE, /data\.user\b/);
});

test('非 QQ source 显示未接入且不发请求', async () => {
  const { page, calls, timers } = await setup({ source: 'kugou' });
  assert.equal(page.qrState, 'unsupported');
  assert.equal(page.qrCodeInformation, '该平台暂未接入');
  assert.equal(calls.length, 0);
  assert.equal(timers.size, 0);
});

test('D3 expired 原因只覆盖首屏，create 成功后恢复正常 waiting', async () => {
  const pending = deferred();
  const { page } = await setup({
    query: { reason: 'expired' },
    handlers: { 'auth.qr.create': () => pending.promise },
  });
  assert.equal(page.qrState, 'creating');
  assert.equal(page.qrCodeInformation, '登录已过期，请重新扫码');
  pending.resolve({
    ok: true,
    data: { attemptId: 'fresh-attempt', qrImage: QR_IMAGE },
  });
  await flush();
  assert.equal(page.qrState, 'waiting_scan');
  assert.equal(page.qrCodeInformation, '请使用手机 QQ 扫码登录');
});

test('切换扫码的账号隔离/过期原因持续显示，不被 waiting 覆盖', async () => {
  const cases = [
    {
      query: { from: 'switch' },
      message:
        'QQ音乐与网易云音乐账号不互通，请使用手机 QQ 扫码；其他平台登录状态不受影响。',
    },
    {
      query: { from: 'switch', reason: 'expired' },
      message: 'QQ音乐登录已过期，请重新扫码；其他平台登录状态不受影响。',
    },
  ];
  for (const item of cases) {
    const pending = deferred();
    const { component, page } = await setup({
      query: item.query,
      handlers: { 'auth.qr.create': () => pending.promise },
    });
    assert.equal(
      component.computed.switchLoginMessage.call(page),
      item.message
    );
    pending.resolve({
      ok: true,
      data: { attemptId: 'switch-attempt', qrImage: QR_IMAGE },
    });
    await flush();
    assert.equal(page.qrState, 'waiting_scan');
    assert.equal(page.qrCodeInformation, '请使用手机 QQ 扫码登录');
    assert.equal(
      component.computed.switchLoginMessage.call(page),
      item.message
    );
  }
  assert.match(SOURCE, /class="login-context"/);
});

test('create 防并发，qrContent 使用本地 192px SVG', async () => {
  const pending = deferred();
  const { page, timers, calls, qrCalls } = await setup({
    handlers: { 'auth.qr.create': () => pending.promise },
  });
  await page.createQrCode();
  await page.refreshQrCode();
  assert.equal(calls.length, 1);
  pending.resolve({
    ok: true,
    data: { attemptId: 'a1', qrContent: 'public-qr-content', expiresIn: 120 },
  });
  await flush();
  assert.equal(page.qrState, 'waiting_scan');
  assert.equal(page.qrCodeInformation, '请使用手机 QQ 扫码登录');
  assert.match(page.qrCodeSvg, /^data:image\/svg\+xml;utf8,/);
  assert.equal(qrCalls[0].options.width, 192);
  assert.equal(qrCalls[0].options.type, 'svg');
  assert.equal(qrCalls[0].options.color.dark, '#335eea');
  assert.equal(timers.size, 1);
});

test('waiting/scanned/confirmed 串行推进，expired 停止并可刷新', async () => {
  const states = ['waiting_scan', 'scanned', 'confirmed', 'expired'];
  const { page, timers } = await setup({
    handlers: {
      'auth.qr.create': createHandler(),
      'auth.qr.poll': async () => ({
        ok: true,
        data: { state: states.shift() },
      }),
    },
  });
  await timers.runNext();
  assert.equal(page.qrCodeInformation, '请使用手机 QQ 扫码登录');
  assert.equal(timers.size, 1);
  await timers.runNext();
  assert.equal(page.qrCodeInformation, '扫描成功，请在手机上确认登录');
  assert.equal(timers.size, 1);
  await timers.runNext();
  assert.equal(page.qrState, 'confirmed');
  assert.equal(page.qrCodeInformation, '已确认，正在完成登录...');
  assert.equal(timers.size, 1);
  await timers.runNext();
  assert.equal(page.qrState, 'expired');
  assert.equal(page.qrCodeInformation, '二维码已过期，请重新获取');
  assert.equal(timers.size, 0);
  await page.refreshQrCode();
  assert.equal(page.qrState, 'waiting_scan');
  assert.equal(timers.size, 1);
});

test('错误码与未知状态只显示冻结安全文案并停止当前轮询', async () => {
  const cases = [
    ['NETWORK_ERROR', '网络异常，点击重试'],
    ['RATE_LIMITED', '请求过于频繁，请稍后再试'],
    ['UPSTREAM_ERROR', '平台服务异常，请稍后再试'],
    ['CAPTCHA_REQUIRED', '该平台暂不支持验证码流程，请稍后再试'],
    ['PARSE_ERROR', '平台接口可能已变更，请稍后再试'],
    ['PROVIDER_UNAVAILABLE', '平台未启用'],
    ['SESSION_EXPIRED', '登录已过期，请重新扫码'],
    ['UNKNOWN_ERROR', '平台接口可能已变更，请稍后再试'],
  ];
  for (const [code, message] of cases) {
    const { page, timers } = await setup({
      handlers: {
        'auth.qr.create': createHandler(),
        'auth.qr.poll': async () => ({ ok: false, error: { code } }),
      },
    });
    await timers.runNext();
    assert.equal(page.qrState, 'error');
    assert.equal(page.qrCodeInformation, message);
    assert.equal(timers.size, 0);
  }

  const unknown = await setup({
    handlers: {
      'auth.qr.create': createHandler(),
      'auth.qr.poll': async () => ({ ok: true, data: { state: 'unexpected' } }),
    },
  });
  await unknown.timers.runNext();
  assert.equal(
    unknown.page.qrCodeInformation,
    '平台接口可能已变更，请稍后再试'
  );
  assert.equal(unknown.timers.size, 0);
});

test('create 响应结构不合法时按 PARSE_ERROR 停止', async () => {
  const { page, timers } = await setup({
    handlers: {
      'auth.qr.create': async () => ({
        ok: true,
        data: { attemptId: 'bad', qrContent: 'content', qrImage: QR_IMAGE },
      }),
    },
  });
  assert.equal(page.qrState, 'error');
  assert.equal(page.qrCodeInformation, '平台接口可能已变更，请稍后再试');
  assert.equal(timers.size, 0);
});

test('poll 未返回前不排下一次，旧 poll 迟到不覆盖 refresh 新 generation', async () => {
  const oldPoll = deferred();
  let createCount = 0;
  const { page, timers, calls, profiles, routes } = await setup({
    handlers: {
      'auth.qr.create': async () => {
        createCount += 1;
        return {
          ok: true,
          data: { attemptId: `attempt-${createCount}`, qrImage: QR_IMAGE },
        };
      },
      'auth.qr.poll': params => {
        if (params.attemptId === 'attempt-1') return oldPoll.promise;
        return { ok: true, data: { state: 'expired' } };
      },
    },
  });
  const oldRun = timers.runNext();
  await flush();
  assert.equal(page.pollPending, true);
  assert.equal(timers.size, 0);
  assert.equal(calls.filter(call => call.action === 'auth.qr.poll').length, 1);

  await page.refreshQrCode();
  assert.equal(page.generation, 2);
  assert.equal(page.attemptId, 'attempt-2');
  assert.equal(timers.size, 1);
  oldPoll.resolve({ ok: true, data: { state: 'success' } });
  await oldRun;
  assert.equal(page.qrState, 'waiting_scan');
  assert.equal(page.attemptId, 'attempt-2');
  assert.equal(timers.size, 1);
  assert.equal(profiles.length, 0);
  assert.equal(routes.length, 0);
  await timers.runNext();
  assert.equal(page.qrState, 'expired');
});

test('beforeDestroy 清 timer，迟到 success 不写资料也不跳页', async () => {
  const pendingPoll = deferred();
  const { component, page, timers, profiles, routes } = await setup({
    handlers: {
      'auth.qr.create': createHandler(),
      'auth.qr.poll': () => pendingPoll.promise,
    },
  });
  const running = timers.runNext();
  await flush();
  component.beforeDestroy.call(page);
  assert.equal(timers.size, 0);
  pendingPoll.resolve({ ok: true, data: { state: 'success' } });
  await running;
  assert.equal(profiles.length, 0);
  assert.equal(routes.length, 0);
});

test('success 停轮询，资料成功后仅写 QQ 公开资料并进入 library', async () => {
  const profile = deferred();
  const user = { userId: 'public-id', uid: 'qq:public-id', source: 'qq' };
  const { page, timers, profiles, routes } = await setup({
    handlers: {
      'auth.qr.create': createHandler(),
      'auth.qr.poll': async () => ({ ok: true, data: { state: 'success' } }),
      'user.profile': () => profile.promise,
    },
  });
  const running = timers.runNext();
  await flush();
  assert.equal(page.qrState, 'success');
  assert.equal(page.qrCodeInformation, '登录成功，请稍等...');
  assert.equal(timers.size, 0);
  assert.equal(routes.length, 0);
  profile.resolve({ ok: true, data: user });
  await running;
  assert.deepEqual(profiles, [{ provider: 'qq', user }]);
  assert.deepEqual(routes, ['/library']);
});

test('profile 失败不回滚、不回二维码，仍进入 library', async () => {
  const { page, timers, profiles, routes } = await setup({
    handlers: {
      'auth.qr.create': createHandler(),
      'auth.qr.poll': async () => ({ ok: true, data: { state: 'success' } }),
      'user.profile': async () => ({
        ok: false,
        error: { code: 'NETWORK_ERROR' },
      }),
    },
  });
  await timers.runNext();
  assert.equal(page.qrState, 'success');
  assert.equal(page.qrCodeInformation, '登录成功，请稍等...');
  assert.equal(timers.size, 0);
  assert.equal(profiles.length, 0);
  assert.deepEqual(routes, ['/library']);
});
