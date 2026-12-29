import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { after } from 'node:test';
import {
  ACTION_WHITELIST,
  ERROR_CODES,
  PARAM_TYPES,
} from '../src/electron/providers/types.js';
import { clear, write } from '../src/electron/providers/sessionStore.js';
import { createQQAdapter } from '../src/electron/providers/qq/index.js';
import { createQQApi } from '../src/electron/providers/qq/api.js';
import { supportsAction } from '../src/services/music/capabilities.js';

const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ypm-qq-library-'));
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
const QQ_MUSICS = 'https://u.y.qq.com/cgi-bin/musics.fcg';
const WRITE_MODULE = 'music.musicasset.PlaylistDetailWrite';

const DEFAULT_COOKIES = [
  { name: 'qqmusic_key', value: 'QmKeyValue123', domain: 'qq.com', path: '/' },
  { name: 'qm_keyst', value: 'QmKeyValue123', domain: 'qq.com', path: '/' },
  { name: 'uin', value: 'o123456', domain: 'qq.com', path: '/' },
  {
    name: 'p_skey',
    value: 'GraphOnlyPSkey',
    domain: 'graph.qq.com',
    path: '/',
  },
];

function hash33(value, seed = 5381) {
  let hash = seed;
  for (const ch of String(value)) {
    hash = (hash + (hash << 5) + ch.charCodeAt(0)) | 0;
  }
  return hash & 0x7fffffff;
}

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

function makeHarness({
  state = 'logged_in',
  cookies = DEFAULT_COOKIES,
  onRequest,
} = {}) {
  if (state === 'logged_in') loginSession(cookies);
  else clear('qq');
  const calls = [];
  const clientOptions = [];
  const createClient = (id, options) => {
    clientOptions.push({ id, options });
    return {
      jar: { all: () => cookies },
      async post(url, data, config) {
        calls.push({ url, data, config });
        if (!onRequest) throw new Error(`意外 HTTP 请求：${url}`);
        const result = await onRequest({ url, data, config, calls });
        if (result instanceof Error) throw result;
        return result;
      },
    };
  };
  const adapter = createQQAdapter({ createClient, retryDelay: 0 });
  return { adapter, calls, clientOptions, createClient };
}

function detailOk(songMid = 'midABC123', numericId = 234119465) {
  return {
    status: 200,
    data: {
      code: 0,
      req_0: {
        code: 0,
        data: { track_info: { id: numericId, mid: songMid, type: 0 } },
      },
    },
  };
}

function writeOk(retCode = 0) {
  return {
    status: 200,
    data: {
      code: 0,
      req_0: { code: 0, data: { retCode, result: {}, msg: '' } },
    },
  };
}

test('action 契约：新增喜欢/歌单写读 action 已同步白名单、QQ ACTIONS 与 capabilities，错误码仍为 10 个', async () => {
  const expected = [
    'track.like',
    'track.likeStatus',
    'playlist.writable',
    'playlist.addTrack',
  ];
  assert.equal(Object.keys(ERROR_CODES).length, 10);
  for (const action of expected) {
    assert.ok(ACTION_WHITELIST[action], `ACTION_WHITELIST 缺少 ${action}`);
    assert.equal(ACTION_WHITELIST[action].phase, 'P1');
    assert.equal(
      supportsAction('qq', action),
      true,
      `supportsAction 缺少 ${action}`
    );
    assert.equal(supportsAction('netease', action), false);
  }
  assert.equal(
    ACTION_WHITELIST['track.like'].params.like.type,
    PARAM_TYPES.BOOLEAN
  );
  assert.equal(ACTION_WHITELIST['track.like'].params.like.required, true);
  assert.equal(ACTION_WHITELIST['track.likeStatus'].params.ids.maxItems, 100);
  assert.equal(
    ACTION_WHITELIST['playlist.writable'].params &&
      typeof ACTION_WHITELIST['playlist.writable'].params,
    'object'
  );

  const { adapter } = makeHarness({ state: 'logged_out' });
  for (const action of expected) {
    assert.ok(
      adapter.actions.includes(action),
      `adapter.actions 缺少 ${action}`
    );
  }
});

test('registry 参数校验：类型错误/多余参数在到达适配器前拒绝且零 HTTP', () => {
  const script = `
    import assert from 'node:assert/strict';
    import Module from 'node:module';
    import { providerRegistry as registry } from './src/electron/providers/registry.js';
    const originalLoad = Module._load;
    let calls = 0;
    const qqAdapter = {
      id: 'qq', name: 'QQ音乐',
      actions: ['track.like', 'track.likeStatus', 'playlist.writable', 'playlist.addTrack'],
      status() { return { id: 'qq', name: 'QQ音乐', available: true, session: { known: true, loggedIn: true, state: 'logged_in' } }; },
      async invoke(action, params) { calls++; return { action, params }; },
    };
    Module._load = function (request) {
      if (request === './qq/index.js' || request.endsWith('/qq/index.js')) return qqAdapter;
      if (request === 'electron') return { app: { getPath: () => '/tmp' } };
      return originalLoad.apply(this, arguments);
    };
    const store = {
      get(key) {
        if (key === 'settings.providerListVersion') return 2;
        if (key === 'settings.enabledSources') return ['netease', 'qq'];
        if (key === 'providers.active') return 'qq';
        return undefined;
      },
      set() {},
    };
    registry.init({ store });
    const bad = [
      ['track.like', { id: 'm1', like: 'yes' }],
      ['track.like', { id: 'm1', like: true, extra: 1 }],
      ['track.like', { like: true }],
      ['track.likeStatus', { ids: [] }],
      ['track.likeStatus', { ids: Array.from({ length: 101 }, (_, i) => 'm' + i) }],
      ['playlist.addTrack', { id: 'm1' }],
      ['playlist.writable', { limit: 5 }],
      ['track.like', { id: 'm1', like: true, cookie: 'secret' }],
    ];
    for (const [action, params] of bad) {
      const res = await registry.invoke('qq', action, params);
      assert.equal(res.ok, false, action + ' 非法参数不应放行');
      assert.equal(res.error.code, 'UNSUPPORTED');
    }
    assert.equal(calls, 0);
    const okCases = [
      ['track.like', { id: 'm1', like: true }],
      ['track.likeStatus', { ids: ['m1', 'm2'] }],
      ['playlist.writable', {}],
      ['playlist.addTrack', { playlistId: '8107344977', id: 'm1' }],
    ];
    for (const [action, params] of okCases) {
      const res = await registry.invoke('qq', action, params);
      assert.equal(res.ok, true, action + ' 合法参数应放行：' + JSON.stringify(res));
    }
    assert.equal(calls, 4);
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: path.resolve(new URL('..', import.meta.url).pathname),
    env: { ...process.env, YPM_PROVIDER_SESSION_DIR: tempBase },
    stdio: 'pipe',
  });
});

test('track.like：songmid 换数字 songId，musics.fcg 签名写 dirId=201，CSRF 只用发往 u.y.qq.com 的 cookie', async () => {
  const mid = 'midABC123';
  const { adapter, calls } = makeHarness({
    onRequest({ url, data }) {
      if (url === QQ_MUSICU) {
        assert.equal(data.req_0.module, 'music.pf_song_detail_svr');
        assert.equal(data.req_0.method, 'get_song_detail_yqq');
        assert.deepEqual(data.req_0.param, { song_mid: mid, song_type: 0 });
        return detailOk(mid, 234119465);
      }
      if (url.startsWith(`${QQ_MUSICS}?sign=`)) {
        assert.equal(
          typeof data,
          'string',
          '签名写请求必须发送与签名完全一致的字符串 body'
        );
        const body = JSON.parse(data);
        const expectedG = hash33('QmKeyValue123');
        assert.equal(body.comm.uin, '123456');
        assert.equal(body.comm.g_tk, expectedG);
        assert.equal(body.comm.g_tk_new_20200303, expectedG);
        assert.notEqual(body.comm.g_tk, hash33('GraphOnlyPSkey'));
        assert.equal(body.comm.platform, 'yqq.json');
        assert.equal(body.comm.authst, undefined);
        assert.equal(body.comm.tmeLoginType, undefined);
        assert.equal(body.req_0.module, WRITE_MODULE);
        assert.equal(body.req_0.method, 'AddSonglist');
        assert.equal(body.req_0.param.dirId, 201);
        assert.deepEqual(body.req_0.param.v_songInfo, [
          { songId: 234119465, songType: 0 },
        ]);
        return writeOk(0);
      }
      throw new Error(`未预期 URL: ${url}`);
    },
  });

  const result = await adapter.invoke('track.like', { id: mid, like: true });
  assert.deepEqual(result, { id: mid, like: true });
  assert.equal(calls.length, 2);
  const writeCall = calls[1];
  const sign = new URL(writeCall.url).searchParams.get('sign');
  assert.ok(sign && sign.startsWith('zzc'));
  assert.equal(writeCall.config.headers.Referer, 'https://y.qq.com/');
  assert.match(
    writeCall.config.headers['Content-Type'],
    /application\/x-www-form-urlencoded/
  );
});

test('track.like：CSRF 优先用发往 u.y.qq.com 的 skey 计算 g_tk、qqmusic_key 计算 g_tk_new_20200303', async () => {
  const cookies = [
    ...DEFAULT_COOKIES,
    { name: 'skey', value: 'RealWebSkey', domain: '.qq.com', path: '/' },
  ];
  let sentComm = null;
  const { adapter } = makeHarness({
    cookies,
    onRequest({ url, data }) {
      if (url === QQ_MUSICU) return detailOk('midABC123', 234119465);
      if (url.startsWith(QQ_MUSICS)) {
        sentComm = JSON.parse(data).comm;
        return writeOk(0);
      }
      throw new Error('unexpected');
    },
  });
  await adapter.invoke('track.like', { id: 'midABC123', like: true });
  assert.ok(sentComm);
  assert.equal(sentComm.g_tk, hash33('RealWebSkey'));
  assert.equal(sentComm.g_tk_new_20200303, hash33('QmKeyValue123'));
});

test('track.like：取消喜欢走 DelSonglist；重复业务码幂等成功；非登录零请求拒绝', async () => {
  const mid = 'midUnlike99';
  const { adapter, calls } = makeHarness({
    onRequest({ url, data }) {
      if (url === QQ_MUSICU) return detailOk(mid, 555666);
      if (url.startsWith(QQ_MUSICS)) {
        const body = JSON.parse(data);
        assert.equal(body.req_0.method, 'DelSonglist');
        assert.equal(body.req_0.param.dirId, 201);
        return writeOk(0);
      }
      throw new Error('unexpected');
    },
  });
  const res = await adapter.invoke('track.like', { id: mid, like: false });
  assert.deepEqual(res, { id: mid, like: false });
  assert.equal(calls.length, 2);

  // 幂等重复码（80092）视为期望状态已达成
  const dup = makeHarness({
    onRequest({ url }) {
      if (url === QQ_MUSICU) return detailOk(mid, 555666);
      if (url.startsWith(QQ_MUSICS)) return writeOk(80092);
      throw new Error('unexpected');
    },
  });
  const dupRes = await dup.adapter.invoke('track.like', {
    id: mid,
    like: true,
  });
  assert.deepEqual(dupRes, { id: mid, like: true });

  // 游客零 HTTP、零非游客 client、会话文件不变
  const guest = makeHarness({ state: 'logged_out' });
  const beforeBytes = fs.existsSync(sessionFile())
    ? fs.readFileSync(sessionFile(), 'utf8')
    : null;
  await expectCode(
    guest.adapter.invoke('track.like', { id: mid, like: true }),
    ERROR_CODES.NOT_LOGGED_IN
  );
  assert.equal(guest.calls.length, 0);
  assert.equal(guest.clientOptions.length, 0);
  const afterBytes = fs.existsSync(sessionFile())
    ? fs.readFileSync(sessionFile(), 'utf8')
    : null;
  assert.equal(afterBytes, beforeBytes);
});

test('track.like：上游三层错误码正确映射（401/SESSION_EXPIRED、429/RATE_LIMITED、1000、2001）', async () => {
  const mid = 'midErr123';
  const cases = [
    [{ status: 401, data: {} }, ERROR_CODES.SESSION_EXPIRED],
    [{ status: 429, data: {} }, ERROR_CODES.RATE_LIMITED],
    [
      { status: 200, data: { code: 0, req_0: { code: 1000, data: {} } } },
      ERROR_CODES.SESSION_EXPIRED,
    ],
    [
      { status: 200, data: { code: 0, req_0: { code: 2001, data: {} } } },
      ERROR_CODES.RATE_LIMITED,
    ],
    [
      {
        status: 200,
        data: { code: 0, req_0: { code: 0, data: { retCode: 80105 } } },
      },
      ERROR_CODES.UPSTREAM_ERROR,
    ],
    [
      { status: 200, data: { code: 0, req_0: { code: 0, data: {} } } },
      ERROR_CODES.UPSTREAM_ERROR,
    ],
  ];
  for (const [writeResponse, expected] of cases) {
    const { adapter } = makeHarness({
      onRequest({ url }) {
        if (url === QQ_MUSICU) return detailOk(mid, 123456);
        if (url.startsWith(QQ_MUSICS)) return writeResponse;
        throw new Error('unexpected');
      },
    });
    await expectCode(
      adapter.invoke('track.like', { id: mid, like: true }),
      expected
    );
  }

  const netErr = makeHarness({
    onRequest({ url }) {
      if (url === QQ_MUSICU) return detailOk(mid, 123456);
      return new Error('socket hang up');
    },
  });
  await expectCode(
    netErr.adapter.invoke('track.like', { id: mid, like: true }),
    ERROR_CODES.NETWORK_ERROR
  );

  // 非法本地参数：PARSE_ERROR 且零 HTTP
  const invalid = makeHarness({});
  await expectCode(
    invalid.adapter.invoke('track.like', { id: '  ', like: true }),
    ERROR_CODES.PARSE_ERROR
  );
  await expectCode(
    invalid.adapter.invoke('track.like', { id: 'abc', like: 'true' }),
    ERROR_CODES.PARSE_ERROR
  );
  assert.equal(invalid.calls.length, 0);
});

test('track.likeStatus：IsSongFanByMid 批量返回 likedIds，游客 NOT_LOGGED_IN 零请求', async () => {
  const { adapter, calls } = makeHarness({
    onRequest({ url, data }) {
      assert.equal(url, QQ_MUSICU);
      assert.equal(data.req_0.module, 'music.musicasset.SongFavRead');
      assert.equal(data.req_0.method, 'IsSongFanByMid');
      assert.deepEqual(data.req_0.param.v_songMid, ['m1', 'm2', 'm3']);
      return {
        status: 200,
        data: {
          code: 0,
          req_0: {
            code: 0,
            data: { m_fan: { m1: true, m2: false, m3: 1 } },
          },
        },
      };
    },
  });
  const res = await adapter.invoke('track.likeStatus', {
    ids: ['m1', 'm2', 'm3'],
  });
  assert.deepEqual(res, { likedIds: ['m1', 'm3'] });
  assert.equal(calls.length, 1);

  const guest = makeHarness({ state: 'logged_out' });
  await expectCode(
    guest.adapter.invoke('track.likeStatus', { ids: ['m1'] }),
    ERROR_CODES.NOT_LOGGED_IN
  );
  assert.equal(guest.calls.length, 0);
  await expectCode(
    adapter.invoke('track.likeStatus', { ids: [] }),
    ERROR_CODES.PARSE_ERROR
  );
});

test('playlist.writable：分页拉自建歌单，排除 dirId=201 我喜欢与收藏他人歌单，图片转 https', async () => {
  const page1 = Array.from({ length: 100 }, (_, i) => ({
    dirId: i === 0 ? 201 : i + 2,
    tid: 900000 + i,
    dirName: i === 0 ? '我喜欢' : `自建歌单${i}`,
    songNum: 10 + i,
    picUrl: `http://y.gtimg.cn/cover-${i}.jpg`,
  }));
  const page2 = [
    {
      dirId: 555,
      tid: 999555,
      dirName: '第二页歌单',
      songNum: 7,
      picUrl: 'https://y.gtimg.cn/p2.jpg',
    },
  ];
  const { adapter, calls } = makeHarness({
    onRequest({ url, data }) {
      assert.equal(url, QQ_MUSICU);
      assert.equal(data.req_0.module, 'music.musicasset.PlaylistBaseRead');
      assert.equal(data.req_0.method, 'GetPlaylistByUin');
      const offset = data.req_0.param.offset || 0;
      const rows = offset === 0 ? page1 : page2;
      return {
        status: 200,
        data: {
          code: 0,
          req_0: {
            code: 0,
            data: { v_playlist: rows, bFinish: offset !== 0 },
          },
        },
      };
    },
  });
  const list = await adapter.invoke('playlist.writable', {});
  assert.equal(calls.length, 2);
  assert.equal(calls[1].data.req_0.param.offset, 100);
  assert.equal(list.length, 100);
  assert.ok(list.every(item => item.dirId !== 201));
  assert.deepEqual(list[0], {
    id: '900001',
    dirId: 3,
    name: '自建歌单1',
    coverImgUrl: 'https://y.gtimg.cn/cover-1.jpg',
    trackCount: 11,
  });
  assert.deepEqual(list[99], {
    id: '999555',
    dirId: 555,
    name: '第二页歌单',
    coverImgUrl: 'https://y.gtimg.cn/p2.jpg',
    trackCount: 7,
  });

  const guest = makeHarness({ state: 'logged_out' });
  await expectCode(
    guest.adapter.invoke('playlist.writable', {}),
    ERROR_CODES.NOT_LOGGED_IN
  );
  assert.equal(guest.calls.length, 0);
});

test('playlist.addTrack：主进程按自有歌单解析 dirId 防止伪造他人目录，写入并支持 songType', async () => {
  const { adapter, calls } = makeHarness({
    onRequest({ url, data }) {
      if (url === QQ_MUSICU) {
        if (data.req_0.module === 'music.musicasset.PlaylistBaseRead') {
          return {
            status: 200,
            data: {
              code: 0,
              req_0: {
                code: 0,
                data: {
                  v_playlist: [
                    {
                      dirId: 201,
                      tid: 1343467963,
                      dirName: '我喜欢',
                      songNum: 1,
                    },
                    {
                      dirId: 4,
                      tid: 8107344977,
                      dirName: '吉他纯音乐',
                      songNum: 28,
                    },
                  ],
                  bFinish: true,
                },
              },
            },
          };
        }
        assert.equal(data.req_0.module, 'music.pf_song_detail_svr');
        assert.deepEqual(data.req_0.param, {
          song_mid: 'targetMid001',
          song_type: 0,
        });
        return detailOk('targetMid001', 888777);
      }
      if (url.startsWith(QQ_MUSICS)) {
        const body = JSON.parse(data);
        assert.equal(body.req_0.module, WRITE_MODULE);
        assert.equal(body.req_0.method, 'AddSonglist');
        assert.equal(body.req_0.param.dirId, 4);
        assert.equal(body.req_0.param.tid, 8107344977);
        assert.deepEqual(body.req_0.param.v_songInfo, [
          { songId: 888777, songType: 0 },
        ]);
        return writeOk(0);
      }
      throw new Error(`unexpected ${url}`);
    },
  });
  const res = await adapter.invoke('playlist.addTrack', {
    playlistId: '8107344977',
    id: 'targetMid001',
  });
  assert.deepEqual(res, { playlistId: '8107344977', id: 'targetMid001' });
  assert.equal(calls.length, 3);

  // 非本人自建歌单：拒绝且绝不发出 PlaylistDetailWrite 写请求
  const notOwned = makeHarness({
    onRequest({ url, data }) {
      if (url === QQ_MUSICU) {
        return {
          status: 200,
          data: {
            code: 0,
            req_0: {
              code: 0,
              data: {
                v_playlist: [
                  { dirId: 4, tid: 8107344977, dirName: '吉他纯音乐' },
                ],
                bFinish: true,
              },
            },
          },
        };
      }
      throw new Error(`不应发出的请求 ${url} ${JSON.stringify(data)}`);
    },
  });
  await expectCode(
    notOwned.adapter.invoke('playlist.addTrack', {
      playlistId: '123456789',
      id: 'targetMid001',
    }),
    ERROR_CODES.UPSTREAM_ERROR
  );
  assert.equal(notOwned.calls.length, 1);

  const guest = makeHarness({ state: 'logged_out' });
  await expectCode(
    guest.adapter.invoke('playlist.addTrack', {
      playlistId: '8107344977',
      id: 'targetMid001',
    }),
    ERROR_CODES.NOT_LOGGED_IN
  );
  assert.equal(guest.calls.length, 0);
});

test('主进程 webpack 4（acorn 6）兼容：api.js 不引入未转译的 ?? 或 ?. 语法', async () => {
  const source = fs.readFileSync(
    new URL('../src/electron/providers/qq/api.js', import.meta.url),
    'utf8'
  );
  assert.doesNotMatch(source, /\?\?|\?\./);
});

test('api 层直接调用方法名可用（createQQApi 暴露 4 个新方法）', async () => {
  const api = createQQApi({
    createClient() {
      return { jar: { all: () => [] }, post: async () => ({ status: 200 }) };
    },
  });
  for (const name of [
    'trackLike',
    'trackLikeStatus',
    'playlistWritable',
    'playlistAddTrack',
  ]) {
    assert.equal(typeof api[name], 'function', `createQQApi 缺少 ${name}`);
  }
});
