#!/usr/bin/env node
/** P1 §G.11 可重复入口：执行各卡真实测试；未合并文件标 PENDING，绝不计入 PASS。 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = [];

function record(status, label, detail = '') {
  results.push({ status, label, detail });
  console.log(
    `[${status}] Node ${process.version} ${label}${detail ? `：${detail}` : ''}`
  );
}

async function checkFrozenContract() {
  try {
    const { ACTION_WHITELIST, ERROR_CODES, PROVIDER_IDS } = await import(
      '../src/electron/providers/types.js'
    );
    const expectedActions = [
      'auth.qr.create',
      'auth.qr.poll',
      'auth.session.status',
      'auth.logout',
      'user.profile',
      'playlist.recommend',
      'playlist.list',
      'playlist.detail',
      'search.tracks',
      'track.detail',
      'track.playUrl',
      'track.lyric',
      'track.like',
      'track.likeStatus',
      'playlist.writable',
      'playlist.addTrack',
      'album.detail',
      'artist.detail',
    ];
    if (
      PROVIDER_IDS.length !== 2 ||
      PROVIDER_IDS[0] !== 'netease' ||
      PROVIDER_IDS[1] !== 'qq'
    ) {
      throw new Error('PROVIDER_IDS 不是 netease+qq');
    }
    if (Object.keys(ERROR_CODES).length !== 10) {
      throw new Error('ERROR_CODES 数量不是冻结的 10 个');
    }
    for (const action of expectedActions) {
      if (!ACTION_WHITELIST[action]) throw new Error(`缺少 action ${action}`);
    }
    const attempt = ACTION_WHITELIST['auth.qr.poll'].params.attemptId;
    const recommendLimit = ACTION_WHITELIST['playlist.recommend'].params.limit;
    const listLimit = ACTION_WHITELIST['playlist.list'].params.limit;
    const search = ACTION_WHITELIST['search.tracks'].params;
    const ids = ACTION_WHITELIST['track.detail'].params.ids;
    if (
      attempt.minLength !== 1 ||
      attempt.maxLength !== 128 ||
      attempt.trim !== true ||
      recommendLimit.integer !== true ||
      recommendLimit.min !== 1 ||
      recommendLimit.max !== 20 ||
      listLimit.integer !== true ||
      listLimit.min !== 1 ||
      listLimit.max !== 100 ||
      listLimit.default !== 50 ||
      search.keywords.minLength !== 1 ||
      search.offset.min !== 0 ||
      ids.minItems !== 1 ||
      ids.maxItems !== 100
    ) {
      throw new Error('attemptId/limit/keywords/offset/ids 参数声明偏离契约');
    }
    record('PASS', '冻结 action/attemptId/参数声明静态断言');
  } catch (error) {
    record('FAIL', '冻结 action/attemptId/参数声明静态断言', error.message);
  }
}

const suites = [
  ['A1 原子存储/权限/clear/pre-success Cookie', 'provider-session-p1.test.mjs'],
  ['A1 §G.6 redact 样例', 'provider-redaction-p1.test.mjs'],
  ['A2 三态/active IPC/非法参数/诊断', 'provider-registry-p1.test.mjs'],
  ['A3 renderer 门面与 web 降级', 'music-remote-p1.test.mjs', true],
  ['B1 扫码状态机/落盘顺序/只读映射', 'qq-adapter-p1.test.mjs'],
  ['D1 切换清队列/activate 失败/epoch', 'provider-switch-p1.test.mjs', true],
  [
    'D3 P0 配置只迁移一次/QQ NCM 启动请求为 0',
    'provider-startup-p1.test.mjs',
    true,
  ],
  ['E1 QQ歌曲列表交互与只读网格契约', 'readonly-components-p1.test.mjs', true],
  ['E2 QQ search NCM=0/乱序 generation', 'search-qq-p1.test.mjs', true],
  ['E3 QQ library NCM=0/公开资料隔离', 'library-qq-p1.test.mjs', true],
  ['E4 QQ playlist NCM=0/只读与分批', 'playlist-qq-p1.test.mjs', true],
];

function runSuite([label, file, vm]) {
  const absolute = path.join(ROOT, 'tests', file);
  if (!fs.existsSync(absolute)) {
    record('PENDING', label, `未合并 tests/${file}，不计入 PASS`);
    return;
  }
  const args = vm ? ['--experimental-vm-modules', absolute] : [absolute];
  const child = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 5 * 1024 * 1024,
    env: { ...process.env },
  });
  if (child.stdout) process.stdout.write(child.stdout);
  if (child.stderr) process.stderr.write(child.stderr);
  if (child.error) {
    record('FAIL', label, child.error.message);
  } else if (child.status !== 0) {
    record(
      'FAIL',
      label,
      `exit=${child.status}; signal=${child.signal || 'none'}`
    );
  } else {
    record('PASS', label, 'exit=0');
  }
}

await checkFrozenContract();
for (const suite of suites) runSuite(suite);

const passed = results.filter(result => result.status === 'PASS').length;
const failed = results.filter(result => result.status === 'FAIL').length;
const pending = results.filter(result => result.status === 'PENDING').length;
console.log(
  `\nP1 内部契约汇总 · Node ${process.version} · PASS=${passed} FAIL=${failed} PENDING=${pending}`
);
console.log('内部 mock/静态验证不替代 G-QQ-REAL、双平台真机与网易云回归。');
if (pending)
  console.log('结论：PARTIAL（仍有未合并卡，禁止写成 P1 全部通过）。');
process.exitCode = failed ? 1 : 0;
