import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  ACTION_WHITELIST,
  ERROR_CODES,
  PROVIDER_IDS,
} from '../src/electron/providers/types.js';
import {
  clear,
  dir,
  read,
  write,
} from '../src/electron/providers/sessionStore.js';
import { createHttpClient } from '../src/electron/providers/httpClient.js';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ypm-p1-session-'));
process.env.YPM_PROVIDER_SESSION_DIR = tempRoot;
const mode = file => fs.statSync(file).mode & 0o777;
// Windows NTFS 不支持 POSIX 权限位（chmod 不生效），仅在非 Windows 平台校验 mode
const assertPosixMode = (target, expected) => {
  if (process.platform !== 'win32') assert.equal(mode(target), expected);
};
const sessionFile = () => path.join(dir(), 'qq.json');

async function run() {
  assert.deepEqual([...PROVIDER_IDS], ['netease', 'qq']);
  assert.equal(Object.keys(ERROR_CODES).length, 10);
  assert.equal(ACTION_WHITELIST['track.playUrl'].params.id.required, true);
  assert.equal(ACTION_WHITELIST['auth.qr.poll'].params.key, undefined);
  assert.equal(
    ACTION_WHITELIST['auth.qr.poll'].params.attemptId.maxLength,
    128
  );
  assert.equal(ACTION_WHITELIST['playlist.list'].params.limit.default, 50);
  assert.equal(ACTION_WHITELIST['playlist.list'].params.limit.integer, true);
  assert.equal(ACTION_WHITELIST['search.tracks'].params.offset.min, 0);
  assert.equal(ACTION_WHITELIST['track.detail'].params.ids.minItems, 1);
  console.log('PASS types：QQ 白名单、三态参数声明与 10 个既有错误码');

  assert.equal(read('qq').state, 'logged_out');
  const file = write('qq', {
    cookies: [{ name: 'qqmusic_key', value: 'synthetic-key', path: '/' }],
    tokens: { synthetic: true },
    state: 'logged_in',
  });
  assertPosixMode(dir(), 0o700);
  assertPosixMode(file, 0o600);
  assert.equal(read('qq').state, 'logged_in');
  console.log('PASS storage：目录 0700、文件 0600、logged_in 写入读取');

  fs.chmodSync(dir(), 0o755);
  fs.chmodSync(file, 0o644);
  write('qq', { state: 'expired' });
  assertPosixMode(dir(), 0o700);
  assertPosixMode(file, 0o600);
  assert.equal(read('qq').state, 'expired');
  console.log('PASS storage：旧目录/旧文件权限被重新收紧，expired 可保留');

  fs.writeFileSync(file, '{broken-json', { mode: 0o600 });
  assert.deepEqual(read('qq'), {
    cookies: [],
    tokens: null,
    state: 'logged_out',
    updatedAt: null,
  });
  assert.equal(clear('qq'), true);
  assert.equal(clear('qq'), true);
  assert.equal(read('qq').state, 'logged_out');
  console.log('PASS storage：损坏/无文件回落 logged_out，重复 clear 幂等');

  write('qq', { state: 'logged_in', tokens: { version: 'before' } });
  const original = fs.readFileSync(file, 'utf8');
  const renameSync = fs.renameSync;
  try {
    fs.renameSync = () => {
      throw new Error('synthetic rename failure');
    };
    assert.throws(
      () => write('qq', { state: 'logged_out', tokens: { version: 'after' } }),
      /synthetic rename failure/
    );
  } finally {
    fs.renameSync = renameSync;
  }
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.equal(
    fs.readdirSync(dir()).filter(name => name.endsWith('.tmp')).length,
    0
  );
  console.log('PASS storage：rename 失败抛出、原文件不变、临时文件已清理');
  clear('qq');

  const server = http.createServer((req, res) => {
    const cookies = {
      '/first': 'qrsig=synthetic-qrsig; Path=/; HttpOnly',
      '/second': 'ptqrtoken=synthetic-ptqrtoken; Path=/; HttpOnly',
      '/persist': 'qqmusic_key=synthetic-long-term; Path=/; HttpOnly',
    };
    if (cookies[req.url]) res.setHeader('Set-Cookie', cookies[req.url]);
    res.end('ok');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = server.address();
    const base = `http://127.0.0.1:${address.port}`;
    const first = createHttpClient('qq', { autoPersist: false });
    const second = createHttpClient('qq', { autoPersist: false });
    await first.get(`${base}/first`);
    await second.get(`${base}/second`);

    assert.equal(first.jar.get(base)[0].name, 'qrsig');
    assert.equal(second.jar.get(base)[0].name, 'ptqrtoken');
    assert.equal(first.jar.get(base).length, 1);
    assert.equal(second.jar.get(base).length, 1);
    assert.equal(fs.existsSync(sessionFile()), false);
    console.log(
      'PASS httpClient：autoPersist=false 独立内存 jar，pre-success Cookie 零落盘'
    );

    const persistent = createHttpClient('qq');
    await persistent.get(`${base}/persist`);
    assert.equal(fs.existsSync(sessionFile()), true);
    assert.equal(read('qq').cookies[0].name, 'qqmusic_key');
    console.log('PASS httpClient：缺省 autoPersist 保持既有持久化行为');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

run()
  .then(() => console.log('PASS provider-session-p1：全部断言通过'))
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });
