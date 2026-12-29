#!/usr/bin/env node
/**
 * P1 provider 纯 Node 冒烟：真实 registry + 临时会话目录，不经 Electron、不触网。
 * 用法：node --experimental-default-type=module scripts/provider-smoke.mjs
 * 退出码：0 = 全部断言通过；1 = 任一断言失败或脚本异常。
 */
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import {
  INLINE_KEYS,
  SENSITIVE_KEY,
} from '../src/electron/providers/sessionStore.js';

const TMP_SESSION_DIR = fs.mkdtempSync(
  path.join(os.tmpdir(), 'ypm-provider-p1-smoke-')
);
process.env.YPM_PROVIDER_SESSION_DIR = TMP_SESSION_DIR;
const results = [];
const networkAttempts = [];
const networkOriginals = [];

function check(label, condition, detail = '') {
  results.push({ label, ok: condition === true, detail });
}

function blockNetwork() {
  const targets = [
    [http, 'request'],
    [http, 'get'],
    [https, 'request'],
    [https, 'get'],
    [net, 'connect'],
    [net, 'createConnection'],
    [tls, 'connect'],
  ];
  for (const [target, method] of targets) {
    networkOriginals.push([target, method, target[method]]);
    target[method] = () => {
      networkAttempts.push(method);
      throw new Error('provider smoke network access is forbidden');
    };
  }
}

function restoreNetwork() {
  for (const [target, method, original] of networkOriginals) {
    target[method] = original;
  }
}

function safeSummary(status) {
  return {
    id: status && status.id,
    available: status && status.available,
    reason: status && status.reason,
    state: status && status.session && status.session.state,
    known: status && status.session && status.session.known,
  };
}

const SESSION_FILE_KEYS = ['cookies', 'tokens', 'updatedAt'];

function hasAnyKeyDeep(value) {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(
    ([key, child]) =>
      SESSION_FILE_KEYS.includes(key) ||
      SENSITIVE_KEY.test(key) ||
      hasAnyKeyDeep(child)
  );
}

function checkHealthShape(statuses, label) {
  check(`${label}：返回数组`, Array.isArray(statuses));
  if (!Array.isArray(statuses)) return;
  check(
    `${label}：仅含 netease+qq`,
    statuses.length === 2 &&
      statuses[0] &&
      statuses[0].id === 'netease' &&
      statuses[1] &&
      statuses[1].id === 'qq'
  );
  for (const status of statuses) {
    const id = status && status.id;
    check(`${label}：${id} 名称有效`, typeof status.name === 'string');
    check(
      `${label}：${id} available 为布尔值`,
      typeof status.available === 'boolean'
    );
    check(
      `${label}：${id} session 为对象`,
      !!status.session && typeof status.session === 'object'
    );
    check(`${label}：${id} 不含会话文件字段`, !hasAnyKeyDeep(status));
  }
  const netease = statuses.find(status => status.id === 'netease');
  const qq = statuses.find(status => status.id === 'qq');
  check(
    `${label}：netease 可用且 known:false`,
    netease &&
      netease.available === true &&
      netease.session &&
      netease.session.known === false
  );
  check(
    `${label}：QQ known:true`,
    qq && qq.session && qq.session.known === true
  );
  check(
    `${label}：QQ 三态合法且 loggedIn 一致`,
    qq &&
      ['logged_out', 'logged_in', 'expired'].includes(qq.session.state) &&
      qq.session.loggedIn === (qq.session.state === 'logged_in')
  );
  if (qq && !qq.available) {
    check(
      `${label}：QQ 不可用原因合法`,
      ['load_failed', 'status_unavailable', 'unavailable', 'disabled'].includes(
        qq.reason
      )
    );
  }
}

function checkHealthForbiddenKeyNegativeControls() {
  for (const key of [...INLINE_KEYS.split('|'), 'cookies', 'updatedAt']) {
    const statuses = [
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
        session: {
          known: true,
          state: 'logged_out',
          loggedIn: false,
          [key]: 'synthetic-health-secret',
        },
      },
    ];
    const start = results.length;
    checkHealthShape(statuses, `health 负控制 ${key}`);
    const failures = results.slice(start).filter(result => !result.ok);
    results.splice(start);
    check(
      `health 禁止键负控制 ${key}`,
      failures.length === 1 && failures[0].label.endsWith('不含会话文件字段')
    );
  }
}

async function safeInvoke(registry, source, action, params) {
  try {
    return {
      rejected: false,
      result: await registry.invoke(source, action, params),
    };
  } catch (error) {
    return { rejected: true, error };
  }
}

async function main() {
  const { providerRegistry } = await import(
    '../src/electron/providers/registry.js'
  );
  const { ACTION_WHITELIST, ERROR_CODES, PROVIDER_IDS } = await import(
    '../src/electron/providers/types.js'
  );
  const values = {
    'providers.active': undefined,
    'settings.enabledSources': ['netease', 'qq'],
  };
  const writes = [];
  const store = {
    get: key => values[key],
    set(key, value) {
      writes.push({ key, value });
      values[key] = value;
    },
  };
  providerRegistry.init({ store });

  blockNetwork();
  const baseline = providerRegistry.health();
  checkHealthShape(baseline, 'baseline health');
  console.log(`health 安全摘要：${JSON.stringify(baseline.map(safeSummary))}`);
  check('baseline health 网络调用为 0', networkAttempts.length === 0);

  check(
    'PROVIDER_IDS 仅 netease+qq',
    PROVIDER_IDS.length === 2 &&
      PROVIDER_IDS[0] === 'netease' &&
      PROVIDER_IDS[1] === 'qq'
  );
  check('ERROR_CODES 恰好 10 个', Object.keys(ERROR_CODES).length === 10);
  check(
    'action 白名单含 track.playUrl 与 QQ 收藏/喜欢 action',
    [
      'track.playUrl',
      'track.like',
      'track.likeStatus',
      'playlist.writable',
      'playlist.addTrack',
      'album.detail',
      'artist.detail',
    ].every(action =>
      Object.prototype.hasOwnProperty.call(ACTION_WHITELIST, action)
    )
  );
  check('active 缺省为 netease', providerRegistry.active() === 'netease');
  values['providers.active'] = 'qq';
  check('有效 active=qq 原样保留', providerRegistry.active() === 'qq');
  values['providers.active'] = 'broken-source';
  const writesBeforeCorruptRead = writes.length;
  check(
    '损坏 active 只读回落 netease',
    providerRegistry.active() === 'netease'
  );
  check(
    '损坏 active 读取不回写',
    writes.length === writesBeforeCorruptRead &&
      values['providers.active'] === 'broken-source'
  );
  values['providers.active'] = 'netease';
  const activateNetease = providerRegistry.activate('netease');
  check(
    'activate netease 返回冻结 data',
    activateNetease.ok === true &&
      activateNetease.data.activeSource === 'netease'
  );
  const writesBeforeInvalidActivate = writes.length;
  const invalidActivate = providerRegistry.activate('kugou');
  check(
    '未知平台 activate 为 PROVIDER_UNAVAILABLE',
    invalidActivate.ok === false &&
      invalidActivate.error.code === 'PROVIDER_UNAVAILABLE'
  );
  check(
    '未知平台 activate 不写 active',
    writes.length === writesBeforeInvalidActivate
  );

  const cases = [
    ['netease', 'auth.qr.create', {}, 'UNSUPPORTED'],
    ['netease', 'track.playUrl', { id: 1 }, 'UNSUPPORTED'],
    ['kugou', 'auth.session.status', {}, 'PROVIDER_UNAVAILABLE'],
    [undefined, 'auth.session.status', {}, 'UNSUPPORTED'],
    ['qq', { toString: null, valueOf: null }, {}, 'UNSUPPORTED'],
  ];
  for (const [source, action, params, code] of cases) {
    const output = await safeInvoke(providerRegistry, source, action, params);
    check('invoke 永不 reject', output.rejected === false);
    check(
      `invoke 返回预期 ${code}`,
      !output.rejected &&
        output.result &&
        output.result.ok === false &&
        output.result.error.code === code
    );
  }
  for (const key of ['url', 'headers', 'cookie', 'referer']) {
    const output = await safeInvoke(
      providerRegistry,
      'netease',
      'auth.qr.create',
      { [key]: 'synthetic-forbidden-value' }
    );
    check(
      `禁网参数 ${key} 返回 UNSUPPORTED`,
      !output.rejected &&
        output.result.ok === false &&
        output.result.error.code === 'UNSUPPORTED'
    );
  }

  const after = providerRegistry.health();
  checkHealthShape(after, 'after invoke health');
  checkHealthForbiddenKeyNegativeControls();
  check('全部流程 health 网络调用仍为 0', networkAttempts.length === 0);
  restoreNetwork();
}

function report() {
  const failed = results.filter(result => !result.ok);
  console.log(`\n== P1 provider smoke · Node ${process.version} ==`);
  for (const result of results) {
    console.log(
      `  [${result.ok ? 'PASS' : 'FAIL'}] ${result.label}${
        result.ok || !result.detail ? '' : ` → ${result.detail}`
      }`
    );
  }
  console.log(`PASS ${results.length - failed.length} / FAIL ${failed.length}`);
  return failed.length ? 1 : 0;
}

main()
  .then(() => {
    const code = report();
    restoreNetwork();
    fs.rmSync(TMP_SESSION_DIR, { recursive: true, force: true });
    process.exitCode = code;
  })
  .catch(error => {
    restoreNetwork();
    fs.rmSync(TMP_SESSION_DIR, { recursive: true, force: true });
    console.error(`Node ${process.version} smoke 异常：${error.message}`);
    process.exitCode = 1;
  });
