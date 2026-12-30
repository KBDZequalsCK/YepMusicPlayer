/**
 * QQ 自建歌单写操作 P1：playlist.create / playlist.update / playlist.delete /
 * playlist.removeTrack 的协议与安全约束自测（协议已用真实账号可逆往返验证）。
 * 运行：node --experimental-vm-modules --test tests/qq-playlist-write-p1.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { after } from 'node:test';
import {
  ACTION_WHITELIST,
  ERROR_CODES,
} from '../src/electron/providers/types.js';
import { write } from '../src/electron/providers/sessionStore.js';
import { createQQAdapter } from '../src/electron/providers/qq/index.js';
import { supportsAction } from '../src/services/music/capabilities.js';

const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ypm-qq-write-'));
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

// 写操作必须登录：先落一个已登录会话
write('qq', {
  state: 'logged_in',
  tokens: { musicid: '123456', musickey: 'QmKeyValue123' },
  cookies: [
    {
      name: 'qqmusic_key',
      value: 'QmKeyValue123',
      domain: 'qq.com',
      path: '/',
    },
  ],
});

const BASE_WRITE = 'music.musicasset.PlaylistBaseWrite';
const DETAIL_WRITE = 'music.musicasset.PlaylistDetailWrite';

const OWNED_ROWS = {
  req_0: {
    code: 0,
    data: {
      v_playlist: [
        { dirId: 4, tid: '8107344977', dirName: '纯音乐', songNum: 31 },
        { dirId: 3, tid: '8104429051', dirName: '陈情令', songNum: 3 },
      ],
    },
  },
};

function ok(data) {
  return { code: 0, req_0: { code: 0, data } };
}

function makeHarness(onRequest) {
  const calls = [];
  const createClient = () => ({
    jar: { all: () => [] },
    async post(url, body) {
      const payload = typeof body === 'string' ? JSON.parse(body) : body;
      calls.push({ url, payload, method: 'post' });
      if (!onRequest) throw new Error(`意外 HTTP 请求：${url}`);
      const result = await onRequest({ url, payload, calls });
      if (result instanceof Error) throw result;
      return { status: 200, data: result };
    },
    async get(url) {
      calls.push({ url, method: 'get' });
      if (!onRequest) throw new Error(`意外 HTTP 请求：${url}`);
      const result = await onRequest({ url, calls });
      if (result instanceof Error) throw result;
      return { status: 200, data: result };
    },
  });
  const adapter = createQQAdapter({ createClient, retryDelay: 0 });
  return { adapter, calls };
}

// 依据 req_0 的模块/方法返回对应上游响应
function responder({ detail = true } = {}) {
  return ({ payload }) => {
    const req = payload.req_0 || {};
    if (req.module === BASE_WRITE) {
      if (req.method === 'AddPlaylist') {
        return ok({
          retCode: 0,
          result: { dirId: 9, tid: '9999999999', dirName: req.param.dirName },
        });
      }
      if (req.method === 'EditPlaylist') {
        return ok({ retCode: 0, result: { dirId: req.param.dirId } });
      }
      if (req.method === 'DelPlaylist') {
        return ok({ retCode: 0, result: { dirId: req.param.dirId } });
      }
    }
    if (req.module === 'music.musicasset.PlaylistBaseRead') {
      return OWNED_ROWS;
    }
    if (req.module === 'music.pf_song_detail_svr') {
      if (!detail) return { code: 0, req_0: { code: 404, data: {} } };
      return ok({ track_info: { id: 9063002, mid: '004TXEXY2G2c7C' } });
    }
    if (req.module === DETAIL_WRITE) {
      return ok({ retCode: 0, result: { songlist: [] } });
    }
    throw new Error(`未预期的模块：${req.module}.${req.method}`);
  };
}

test('action 契约：四个歌单写 action 在白名单、QQ ACTIONS 与 capabilities 三处同步', () => {
  for (const action of [
    'playlist.create',
    'playlist.update',
    'playlist.delete',
    'playlist.removeTrack',
  ]) {
    assert.ok(ACTION_WHITELIST[action], `ACTION_WHITELIST 缺少 ${action}`);
    assert.equal(ACTION_WHITELIST[action].phase, 'P1');
    assert.equal(supportsAction('qq', action), true);
    assert.equal(supportsAction('netease', action), false);
  }
  assert.equal(ACTION_WHITELIST['playlist.create'].params.name.required, true);
  assert.equal(
    ACTION_WHITELIST['playlist.removeTrack'].params.playlistId.required,
    true
  );
});

test('playlist.create：走 PlaylistBaseWrite.AddPlaylist 并回传 dirId/tid', async () => {
  const { adapter, calls } = makeHarness(responder());
  const result = await adapter.invoke('playlist.create', {
    name: '我的新歌单',
    desc: '简介',
  });
  assert.equal(result.dirId, 9);
  assert.equal(result.id, '9999999999');
  assert.equal(result.tid, '9999999999');
  assert.equal(result.name, '我的新歌单');
  const write = calls.find(call => call.payload.req_0.method === 'AddPlaylist');
  assert.ok(write, '未发出 AddPlaylist');
  assert.equal(write.payload.req_0.module, BASE_WRITE);
  assert.equal(write.payload.req_0.param.dirName, '我的新歌单');
  assert.equal(write.payload.req_0.param.dirDesc, '简介');
});

test('playlist.create：名称为空直接拒绝，不发任何请求', async () => {
  const { adapter, calls } = makeHarness(responder());
  await assert.rejects(adapter.invoke('playlist.create', { name: '  ' }), e => {
    assert.equal(e.code, ERROR_CODES.PARSE_ERROR);
    return true;
  });
  assert.equal(calls.length, 0);
});

test('playlist.update：先解析本人歌单 dirId 再发 EditPlaylist（mask=1|2）', async () => {
  const { adapter, calls } = makeHarness(responder());
  const result = await adapter.invoke('playlist.update', {
    id: '8107344977',
    name: '纯音乐改名',
    desc: '新简介',
  });
  assert.equal(result.dirId, 4);
  assert.equal(result.name, '纯音乐改名');
  const write = calls.find(
    call => call.payload.req_0.method === 'EditPlaylist'
  );
  assert.ok(write);
  assert.equal(write.payload.req_0.module, BASE_WRITE);
  assert.equal(write.payload.req_0.param.dirId, 4);
  assert.equal(write.payload.req_0.param.mask, 3);
  assert.equal(write.payload.req_0.param.dirNewName, '纯音乐改名');
  assert.equal(write.payload.req_0.param.dirNewDesc, '新简介');
});

test('playlist.update：非本人歌单必须拒绝，不能改他人目录', async () => {
  const { adapter } = makeHarness(responder());
  await assert.rejects(
    adapter.invoke('playlist.update', { id: '999999999', name: 'x' }),
    e => {
      assert.equal(e.code, ERROR_CODES.UPSTREAM_ERROR);
      return true;
    }
  );
});

test('playlist.delete：只允许删除本人歌单', async () => {
  const { adapter, calls } = makeHarness(responder());
  const result = await adapter.invoke('playlist.delete', { id: '4' });
  assert.equal(result.dirId, 4);
  const write = calls.find(call => call.payload.req_0.method === 'DelPlaylist');
  assert.ok(write);
  assert.equal(write.payload.req_0.param.dirId, 4);

  const other = makeHarness(responder());
  await assert.rejects(
    other.adapter.invoke('playlist.delete', { id: '999999999' }),
    e => {
      assert.equal(e.code, ERROR_CODES.UPSTREAM_ERROR);
      return true;
    }
  );
});

test('playlist.removeTrack：解析数字 songid 后发 DelSonglist（带 dirId 与 tid）', async () => {
  const { adapter, calls } = makeHarness(responder());
  const result = await adapter.invoke('playlist.removeTrack', {
    playlistId: '8107344977',
    id: '004TXEXY2G2c7C',
  });
  assert.equal(result.playlistId, '4');
  assert.equal(result.id, '004TXEXY2G2c7C');
  const write = calls.find(
    call => call.payload.req_0 && call.payload.req_0.method === 'DelSonglist'
  );
  assert.ok(write);
  assert.equal(write.payload.req_0.module, DETAIL_WRITE);
  assert.equal(write.payload.req_0.param.dirId, 4);
  assert.equal(write.payload.req_0.param.tid, 8107344977);
  assert.deepEqual(write.payload.req_0.param.v_songInfo, [
    { songId: 9063002, songType: 0 },
  ]);
  assert.equal(write.payload.req_0.param.bFmtUtf8, true);
});

test('playlist.removeTrack：数字 songid 解析失败时按上游错误抛错，不发删歌请求', async () => {
  const { adapter, calls } = makeHarness(responder({ detail: false }));
  await assert.rejects(
    adapter.invoke('playlist.removeTrack', {
      playlistId: '8107344977',
      id: '004TXEXY2G2c7C',
    }),
    e => {
      assert.ok(
        e.code === ERROR_CODES.UPSTREAM_ERROR ||
          e.code === ERROR_CODES.PARSE_ERROR
      );
      return true;
    }
  );
  assert.equal(
    calls.filter(
      call => call.payload.req_0 && call.payload.req_0.method === 'DelSonglist'
    ).length,
    0
  );
});
