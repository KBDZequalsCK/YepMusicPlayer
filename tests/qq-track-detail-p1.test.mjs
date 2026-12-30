import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { after } from 'node:test';
import { ERROR_CODES } from '../src/electron/providers/types.js';
import { write } from '../src/electron/providers/sessionStore.js';
import { createQQAdapter } from '../src/electron/providers/qq/index.js';

const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ypm-qq-track-detail-'));
const previousSessionEnv = process.env.YPM_PROVIDER_SESSION_DIR;
process.env.YPM_PROVIDER_SESSION_DIR = tempBase;

after(() => {
  if (previousSessionEnv === undefined) {
    delete process.env.YPM_PROVIDER_SESSION_DIR;
  } else {
    process.env.YPM_PROVIDER_SESSION_DIR = previousSessionEnv;
  }
  fs.rmSync(tempBase, { recursive: true, force: true });
});

const QQ_MUSICU = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
const TRACK_DETAIL_MODULE = 'music.pf_song_detail_svr';

const DEFAULT_COOKIES = [
  { name: 'qqmusic_key', value: 'QmKeyValue123', domain: 'qq.com', path: '/' },
  { name: 'qm_keyst', value: 'QmKeyValue123', domain: 'qq.com', path: '/' },
];

function sessionFile() {
  return path.join(tempBase, 'providers', 'qq.json');
}

function loginSession(cookies = DEFAULT_COOKIES) {
  write('qq', {
    state: 'logged_in',
    tokens: { musicid: '123456', musickey: 'QmKeyValue123' },
    cookies,
  });
}

function logoutSession() {
  write('qq', { state: 'logged_out', tokens: null, cookies: [] });
}

async function expectCode(promise, code) {
  await assert.rejects(promise, error => {
    assert.equal(
      error && error.code,
      code,
      `期望错误码 ${code}，实际 ${error && error.code}: ${
        error && error.message
      }`
    );
    return true;
  });
}

function makeHarness({ state = 'logged_in', onRequest } = {}) {
  if (state === 'logged_in') loginSession();
  else logoutSession();
  const calls = [];
  const clientOptions = [];
  const createClient = (id, options) => {
    clientOptions.push({ id, options });
    return {
      jar: {
        all: () =>
          options && options.autoPersist === false ? [] : DEFAULT_COOKIES,
      },
      async post(url, data, config) {
        const call = { url, data, config };
        calls.push(call);
        if (!onRequest) throw new Error(`意外 HTTP 请求：${url}`);
        const result = await onRequest({ ...call, calls });
        if (result instanceof Error) throw result;
        return result;
      },
    };
  };
  const adapter = createQQAdapter({ createClient, retryDelay: 0 });
  return { adapter, calls, clientOptions };
}

function trackOk(songMid, overrides = {}) {
  return {
    status: 200,
    data: {
      code: 0,
      req_0: {
        code: 0,
        data: {
          track_info: {
            id: 234119465,
            mid: songMid,
            name: `曲目-${songMid}`,
            interval: 180,
            file: { media_mid: `media-${songMid}` },
            album: {
              mid: `al-${songMid}`,
              name: `专辑-${songMid}`,
              pmid: `pmid-${songMid}`,
            },
            singer: [{ mid: `s-${songMid}`, name: `歌手-${songMid}` }],
            pay: { pay_month: 1, price_track: 200, pay_play: 1 },
            ...overrides,
          },
        },
      },
    },
  };
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

test('track.detail：每个 songmid 发单曲参数请求（非 songinfo 批量），乱序完成仍保持入参顺序并去重、忽略空 id', async () => {
  const delays = { midC: 40, midA: 5, midB: 20 };
  const { adapter, calls } = makeHarness({
    async onRequest({ url, data }) {
      assert.equal(url, QQ_MUSICU);
      assert.equal(data.req_0.module, TRACK_DETAIL_MODULE);
      assert.equal(data.req_0.method, 'get_song_detail_yqq');
      const param = data.req_0.param;
      assert.deepEqual(Object.keys(param).sort(), ['song_mid', 'song_type']);
      assert.equal(param.song_type, 0);
      await sleep(delays[param.song_mid]);
      return trackOk(param.song_mid);
    },
  });

  const result = await adapter.invoke('track.detail', {
    ids: [
      'midC',
      '',
      '  midA  ',
      'midB',
      'midC',
      null,
      undefined,
      'midA',
      '   ',
    ],
  });

  assert.equal(calls.length, 3, '去重且忽略空 id 后只发 3 次请求');
  assert.deepEqual(calls.map(c => c.data.req_0.param.song_mid).sort(), [
    'midA',
    'midB',
    'midC',
  ]);
  assert.deepEqual(Object.keys(result), ['tracks']);
  assert.deepEqual(
    result.tracks.map(t => t.id),
    ['midC', 'midA', 'midB'],
    '完成顺序为 midA/midB/midC，返回必须保持入参顺序'
  );
  const first = result.tracks[0];
  assert.equal(first.uid, 'qq:midC');
  assert.equal(first.source, 'qq');
  assert.equal(first.name, '曲目-midC');
  assert.equal(first.mediaMid, 'media-midC');
  assert.equal(first.dt, 180000);
  assert.equal(first.al.id, 'al-midC');
  assert.equal(
    first.al.picUrl,
    'https://y.gtimg.cn/music/photo_new/T002R500x500M000pmid-midC.jpg'
  );
  assert.deepEqual(first.ar, [{ id: 's-midC', name: '歌手-midC' }]);
  assert.equal(first.pay.playRequired, true);
});

test('track.detail：track.id 使用 songmid（不回退成数字 id），并兼容 songmid/songname 字段命名', async () => {
  const { adapter } = makeHarness({
    onRequest({ data }) {
      const mid = data.req_0.param.song_mid;
      if (mid === 'onlyNumericId') {
        return {
          status: 200,
          data: {
            code: 0,
            req_0: {
              code: 0,
              data: { track_info: { id: 999999, name: '无 mid 字段' } },
            },
          },
        };
      }
      return {
        status: 200,
        data: {
          code: 0,
          req_0: {
            code: 0,
            data: {
              track_info: {
                id: 888,
                songmid: 'legacyMid',
                songname: '旧字段名',
                interval: 90,
              },
            },
          },
        },
      };
    },
  });
  const result = await adapter.invoke('track.detail', {
    ids: ['onlyNumericId', 'legacyMid'],
  });
  assert.deepEqual(
    result.tracks.map(t => [t.id, t.name]),
    [
      ['onlyNumericId', '无 mid 字段'],
      ['legacyMid', '旧字段名'],
    ]
  );
  assert.equal(result.tracks[1].dt, 90000);
});

test('track.detail：有界并发上限为 4，首批 4 个在途时不超发，完成一批才继续派发', async () => {
  const ids = Array.from({ length: 12 }, (_, i) => `mid${i}`);
  const pending = new Map();
  let inFlight = 0;
  let maxInFlight = 0;
  const { adapter, calls } = makeHarness({
    async onRequest({ data }) {
      const mid = data.req_0.param.song_mid;
      inFlight += 1;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      try {
        return await new Promise(resolve => {
          pending.set(mid, () => resolve(trackOk(mid)));
        });
      } finally {
        inFlight -= 1;
      }
    },
  });

  const promise = adapter.invoke('track.detail', { ids });
  await sleep(15);
  assert.equal(calls.length, 4, '初始最多同时发出 4 个请求');
  assert.equal(maxInFlight, 4);

  for (let i = 0; i < 4; i += 1) pending.get(`mid${i}`)();
  await sleep(15);
  assert.equal(calls.length, 8);
  assert.equal(maxInFlight, 4);

  for (let i = 4; i < 8; i += 1) pending.get(`mid${i}`)();
  await sleep(15);
  assert.equal(calls.length, 12);
  assert.equal(maxInFlight, 4);

  for (let i = 8; i < 12; i += 1) pending.get(`mid${i}`)();
  const result = await promise;
  assert.equal(maxInFlight, 4);
  assert.deepEqual(
    result.tracks.map(t => t.id),
    ids
  );

  // 少于 4 个曲目只启动对应数量请求
  const small = makeHarness({
    onRequest: ({ data }) => trackOk(data.req_0.param.song_mid),
  });
  const smallRes = await small.adapter.invoke('track.detail', {
    ids: ['a', 'b'],
  });
  assert.equal(small.calls.length, 2);
  assert.deepEqual(
    smallRes.tracks.map(t => t.id),
    ['a', 'b']
  );
});

test('track.detail：单个 mid 失败不影响其它曲目，返回成功项并保持顺序', async () => {
  const { adapter, calls } = makeHarness({
    async onRequest({ data }) {
      const mid = data.req_0.param.song_mid;
      if (mid === 'badUpstream') {
        await sleep(20);
        return {
          status: 200,
          data: { code: 0, req_0: { code: 404, data: {} } },
        };
      }
      if (mid === 'badNet') {
        throw new Error('socket hang up');
      }
      if (mid === 'badShape') {
        return { status: 200, data: { code: 0, req_0: { code: 0, data: {} } } };
      }
      return trackOk(mid);
    },
  });
  const result = await adapter.invoke('track.detail', {
    ids: ['ok1', 'badUpstream', 'ok2', 'badNet', 'ok3', 'badShape', 'ok4'],
  });
  assert.equal(calls.length, 7, '失败项不应阻断其它曲目请求');
  assert.deepEqual(
    result.tracks.map(t => t.id),
    ['ok1', 'ok2', 'ok3', 'ok4']
  );
});

test('track.detail 整体失败：网络异常映射 NETWORK_ERROR', async () => {
  const { adapter, calls } = makeHarness({
    onRequest() {
      throw new Error('ECONNRESET');
    },
  });
  await expectCode(
    adapter.invoke('track.detail', { ids: ['m1', 'm2'] }),
    ERROR_CODES.NETWORK_ERROR
  );
  assert.equal(calls.length, 2);
});

test('track.detail 整体失败：上游异常（req_0.code 非零 / HTTP 500 / 游客 HTTP 401）映射 UPSTREAM_ERROR', async () => {
  const blockCode = makeHarness({
    onRequest() {
      return { status: 200, data: { code: 0, req_0: { code: 404, data: {} } } };
    },
  });
  await expectCode(
    blockCode.adapter.invoke('track.detail', { ids: ['m1', 'm2'] }),
    ERROR_CODES.UPSTREAM_ERROR
  );

  const http500 = makeHarness({
    onRequest() {
      return { status: 500, data: {} };
    },
  });
  await expectCode(
    http500.adapter.invoke('track.detail', { ids: ['m1'] }),
    ERROR_CODES.UPSTREAM_ERROR
  );

  const guest401 = makeHarness({
    state: 'logged_out',
    onRequest() {
      return { status: 401, data: {} };
    },
  });
  await expectCode(
    guest401.adapter.invoke('track.detail', { ids: ['m1'] }),
    ERROR_CODES.UPSTREAM_ERROR
  );
  assert.equal(guest401.calls.length, 1);
});

test('track.detail 整体失败：响应结构 / track_info 缺失映射 PARSE_ERROR', async () => {
  const badBody = makeHarness({
    onRequest() {
      return { status: 200, data: 'not-an-object' };
    },
  });
  await expectCode(
    badBody.adapter.invoke('track.detail', { ids: ['m1'] }),
    ERROR_CODES.PARSE_ERROR
  );

  const missingData = makeHarness({
    onRequest() {
      return { status: 200, data: { code: 0, req_0: { code: 0 } } };
    },
  });
  await expectCode(
    missingData.adapter.invoke('track.detail', { ids: ['m1'] }),
    ERROR_CODES.PARSE_ERROR
  );

  for (const badTrackInfo of [null, undefined, 'bad', []]) {
    const h = makeHarness({
      onRequest() {
        return {
          status: 200,
          data: {
            code: 0,
            req_0: { code: 0, data: { track_info: badTrackInfo } },
          },
        };
      },
    });
    await expectCode(
      h.adapter.invoke('track.detail', { ids: ['m1'] }),
      ERROR_CODES.PARSE_ERROR
    );
  }
});

test('track.detail：限流 RATE_LIMITED / 登录过期 SESSION_EXPIRED 为全局信号，停止派发新请求并整体抛出', async () => {
  const rateIds = Array.from({ length: 10 }, (_, i) => `m${i}`);
  const rate = makeHarness({
    async onRequest({ data }) {
      const mid = data.req_0.param.song_mid;
      if (mid === 'm0') {
        await sleep(5);
        return { status: 429, data: {} };
      }
      await sleep(25);
      return trackOk(mid);
    },
  });
  await expectCode(
    rate.adapter.invoke('track.detail', { ids: rateIds }),
    ERROR_CODES.RATE_LIMITED
  );
  assert.equal(rate.calls.length, 4, '限流后不得继续派发剩余 6 个请求');

  const expiredIds = Array.from({ length: 10 }, (_, i) => `m${i}`);
  const expired = makeHarness({
    state: 'logged_in',
    async onRequest({ data }) {
      const mid = data.req_0.param.song_mid;
      if (mid === 'm0') {
        await sleep(5);
        return { status: 401, data: {} };
      }
      await sleep(25);
      return trackOk(mid);
    },
  });
  await expectCode(
    expired.adapter.invoke('track.detail', { ids: expiredIds }),
    ERROR_CODES.SESSION_EXPIRED
  );
  assert.equal(expired.calls.length, 4);
});

test('track.detail 参数边界：非数组 / 空数组 / 原始长度 >100 抛 PARSE_ERROR；过滤后全为空返回空 tracks 且零 HTTP', async () => {
  const { adapter, calls } = makeHarness({
    onRequest({ data }) {
      return trackOk(data.req_0.param.song_mid);
    },
  });
  for (const badIds of [
    'midA',
    [],
    Array.from({ length: 101 }, (_, i) => `m${i % 2}`),
  ]) {
    await expectCode(
      adapter.invoke('track.detail', { ids: badIds }),
      ERROR_CODES.PARSE_ERROR
    );
  }
  assert.equal(calls.length, 0);

  const emptyFiltered = await adapter.invoke('track.detail', {
    ids: ['', '   ', null, undefined],
  });
  assert.deepEqual(emptyFiltered, { tracks: [] });
  assert.equal(calls.length, 0);
});

test('track.detail 只读游客可用：走内存 guestClient（autoPersist:false、uin=0），不碰 qq.json', async () => {
  const { adapter, calls, clientOptions } = makeHarness({
    state: 'logged_out',
    onRequest({ data }) {
      return trackOk(data.req_0.param.song_mid);
    },
  });
  write('qq', {
    state: 'logged_out',
    tokens: { musicid: '999999' },
    cookies: [
      { name: 'qqmusic_key', value: 'stale-key', domain: 'qq.com', path: '/' },
    ],
  });
  const staleBytes = fs.readFileSync(sessionFile(), 'utf8');

  const result = await adapter.invoke('track.detail', {
    ids: ['g1', 'g2', 'g3', 'g1'],
  });
  assert.deepEqual(
    result.tracks.map(t => t.id),
    ['g1', 'g2', 'g3']
  );
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.data.comm.uin, '0');
  }
  assert.equal(clientOptions.length, 1, '并发请求复用同一个内存 guestClient');
  assert.equal(clientOptions[0].options.autoPersist, false);
  assert.equal(fs.readFileSync(sessionFile(), 'utf8'), staleBytes);
});

test('track.detail 已登录态：走持久会话 client，comm.uin 为真实 uin', async () => {
  const { adapter, calls, clientOptions } = makeHarness({
    state: 'logged_in',
    onRequest({ data }) {
      return trackOk(data.req_0.param.song_mid);
    },
  });
  const result = await adapter.invoke('track.detail', {
    ids: ['u1', 'u2'],
  });
  assert.deepEqual(
    result.tracks.map(t => t.id),
    ['u1', 'u2']
  );
  for (const call of calls) {
    assert.equal(call.data.comm.uin, '123456');
  }
  assert.ok(clientOptions.length >= 1);
  assert.ok(clientOptions.every(item => item.options.autoPersist !== false));
  assert.ok(
    clientOptions.every(item => item.options.referer === 'https://y.qq.com/')
  );
});
