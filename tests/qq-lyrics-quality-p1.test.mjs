/**
 * QQ 音质档位与歌词翻译 P1：
 * - track.playUrl 按 quality 逐档请求上游 filename（standard/higher/flac）
 * - 歌词页把 QQ 的 trans 作为翻译解析出来
 * 运行：node --experimental-vm-modules --test tests/qq-lyrics-quality-p1.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { after } from 'node:test';
import { createQQApi } from '../src/electron/providers/qq/api.js';
import { ERROR_CODES } from '../src/electron/providers/types.js';

const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ypm-qq-quality-'));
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

// 游客通道按模块名作顶层键，取出带 param 的模块块
function moduleBlock(payload) {
  return Object.values(payload).find(
    value => value && typeof value === 'object' && value.param
  );
}

// 上游只给“请求列表里排第一且自己有的”文件签发 purl，
// 这里按请求的 filename 决定是否给 purl，模拟高档位不可用的情况。
function makeApi({ available = 'M500abc123.mp3' } = {}) {
  const calls = [];
  const createClient = () => ({
    jar: { all: () => [] },
    async post(url, body) {
      const payload = typeof body === 'string' ? JSON.parse(body) : body;
      calls.push({ url, payload });
      const requested = moduleBlock(payload).param.filename[0];
      return {
        status: 200,
        data: {
          code: 0,
          req_0: {
            code: 0,
            data: {
              sip: ['https://dl.stream.qqmusic.qq.com/'],
              midurlinfo: [
                {
                  filename: requested,
                  purl: requested === available ? 'real-file.mp3' : '',
                  songmid: 'midABC',
                },
              ],
            },
          },
        },
      };
    },
    async get() {
      throw new Error('不应发起 GET');
    },
  });
  return { api: createQQApi({ createClient }), calls };
}

test('track.playUrl：standard 请求 M500 档位', async () => {
  const { api, calls } = makeApi();
  await api.trackPlayUrl('midABC', 'abc123', 'standard');
  assert.deepEqual(moduleBlock(calls[0].payload).param.filename, [
    'M500abc123.mp3',
  ]);
});

test('track.playUrl：higher 先请求 M800', async () => {
  const { api, calls } = makeApi();
  await api.trackPlayUrl('midABC', 'abc123', 'higher');
  assert.deepEqual(moduleBlock(calls[0].payload).param.filename, [
    'M800abc123.mp3',
  ]);
});

test('track.playUrl：flac 先请求无损 F000', async () => {
  const { api, calls } = makeApi();
  await api.trackPlayUrl('midABC', 'abc123', 'flac');
  assert.deepEqual(moduleBlock(calls[0].payload).param.filename, [
    'F000abc123.flac',
  ]);
});

test('track.playUrl：高档位不可用时逐档降级到 M500', async () => {
  const { api, calls } = makeApi({ available: 'M500abc123.mp3' });
  const result = await api.trackPlayUrl('midABC', 'abc123', 'flac');
  assert.equal(calls.length, 3, 'flac → M800 → M500 应各请求一次');
  assert.deepEqual(
    calls.map(call => moduleBlock(call.payload).param.filename[0]),
    ['F000abc123.flac', 'M800abc123.mp3', 'M500abc123.mp3']
  );
  assert.equal(result.url, 'https://dl.stream.qqmusic.qq.com/real-file.mp3');
});

test('track.playUrl：未知档位按 standard 处理，不报错', async () => {
  const { api, calls } = makeApi();
  const result = await api.trackPlayUrl('midABC', 'abc123', 'unknown-quality');
  assert.equal(result.url, 'https://dl.stream.qqmusic.qq.com/real-file.mp3');
  assert.equal(
    moduleBlock(calls[0].payload).param.filename[0],
    'M500abc123.mp3'
  );
});

test('track.playUrl：所有档位都不可用时抛 NO_PLAY_URL', async () => {
  const { api } = makeApi({ available: '' });
  await assert.rejects(api.trackPlayUrl('midABC', 'abc123', 'standard'), e => {
    assert.equal(e.code, ERROR_CODES.NO_PLAY_URL);
    return true;
  });
});

test('歌词页：QQ 分支把 trans 作为翻译解析，并按是否有翻译切换显示模式', async () => {
  const source = fs.readFileSync(
    new URL('../src/views/lyrics.vue', import.meta.url),
    'utf8'
  );
  const qqBranch = source.match(
    /if \(track\.source === 'qq'\) \{[\s\S]*?\n {6}\}/
  );
  assert.ok(qqBranch, '未找到 QQ 歌词分支');
  assert.match(qqBranch[0], /result\.data\?\.trans/);
  assert.match(qqBranch[0], /tlyric:\s*\{\s*lyric:\s*trans\s*\}/);
  assert.match(qqBranch[0], /this\.lyricType = this\.tlyric\.length/);
});
