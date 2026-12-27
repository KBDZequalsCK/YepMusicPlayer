import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * 每平台会话落盘：<userData>/providers/<id>.json（02 §B.2）。
 * Electron 13 无 safeStorage，P0 明文 + 0600；renderer 永不接触这些文件。
 * 顶层不 require('electron')：纯 Node 冒烟测试也要能 import 本模块。
 */

/** 目录：优先 app.getPath('userData')，无 Electron 时退化为 env 或系统临时目录 */
export function dir() {
  let base;
  try {
    if (typeof require !== 'function')
      throw new Error('not a node require env');
    const { app } = require('electron');
    base = app.getPath('userData');
  } catch (e) {
    base =
      process.env.YPM_PROVIDER_SESSION_DIR ||
      path.join(os.tmpdir(), 'ypm-providers');
  }
  return path.join(base, 'providers');
}

/** providerId 只允许安全字符，避免拼路径时被穿越 */
function fileFor(id) {
  const safe = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safe) throw new Error('invalid provider id');
  return path.join(dir(), `${safe}.json`);
}

function ensureDir() {
  const d = dir();
  // 目录要可进入（0700），文件本体才是 0600
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  fs.chmodSync(d, 0o700);
  return d;
}

function loggedOutSession() {
  return { cookies: [], tokens: null, state: 'logged_out', updatedAt: null };
}

/** 无文件/损坏均回落 logged_out；读取不产生目录或文件 */
export function read(id) {
  try {
    const data = JSON.parse(fs.readFileSync(fileFor(id), 'utf8'));
    return data && typeof data === 'object' ? data : loggedOutSession();
  } catch (e) {
    return loggedOutSession();
  }
}

export function write(id, data = {}) {
  const d = ensureDir();
  const payload = {
    cookies: Array.isArray(data.cookies) ? data.cookies : [],
    tokens:
      data.tokens === null || data.tokens === undefined ? null : data.tokens,
    state: ['logged_out', 'logged_in', 'expired'].includes(data.state)
      ? data.state
      : 'logged_out',
    updatedAt: new Date().toISOString(),
  };
  const file = path.join(d, path.basename(fileFor(id)));
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(payload, null, 2), { mode: 0o600 });
    fs.chmodSync(temp, 0o600);
    // 先完整写临时文件再替换，rename 失败必须抛出，不能伪报登录会话已提交
    fs.renameSync(temp, file);
    fs.chmodSync(file, 0o600);
    return file;
  } catch (e) {
    try {
      fs.unlinkSync(temp);
    } catch (cleanupError) {
      // 临时文件可能尚未创建或已 rename，清理失败不能掩盖原始写入错误
    }
    throw e;
  }
}

export function clear(id) {
  try {
    fs.unlinkSync(fileFor(id));
    return true;
  } catch (e) {
    return e && e.code === 'ENOENT';
  }
}

export const SENSITIVE_KEY =
  /cookie|token|authorization|^qrsig$|^p_skey$|^skey$|^p_uin$|^uin$|^qqmusic_key$|^qm_keyst$|^g_tk$|^sign$|music_u|^__csrf$/i;

// 字符串内联敏感键（大小写不敏感）；长键优先，避免只掩掉短键后缀
export const INLINE_KEYS =
  'ptqrtoken|qqmusic_key|set-cookie|authorization|qrsig|p_skey|p_uin|qm_keyst|music_u|__csrf|g_tk|cookie|tokens|token|skey|uin|sign';

// {"cookie":"a=b"} / {"MUSIC_U": "abc"} —— JSON 串里的敏感键
const QUOTED_PAIR = new RegExp(
  `("(?:${INLINE_KEYS})"\\s*:\\s*)(?:"[^"]*"|\\{[^}]*\\}|[^,}\\s]+)`,
  'gi'
);

// Authorization: Bearer <token> 的值里带空格，单独吞掉 scheme + 凭据，避免只掩掉 "Bearer"
const AUTH_PAIR = new RegExp(
  `((?:^|[^A-Za-z0-9_-])authorization\\s*[=:]\\s*)("?)(?:(?:bearer|basic)\\s+)?[^\\s;&,}"']+`,
  'gi'
);

// token=abc; MUSIC_U=xyz / cookie: a=b —— Cookie 头、query 串、key: value 写法
const PLAIN_PAIR = new RegExp(
  `((?:^|[^A-Za-z0-9_-])(?:${INLINE_KEYS})\\s*[=:]\\s*)("?)[^\\s;&,}"']+`,
  'gi'
);

function redactString(text) {
  // 三步均为幂等替换：已掩码的 '***' 再匹配仍是 '***'
  return text
    .replace(QUOTED_PAIR, '$1"***"')
    .replace(AUTH_PAIR, '$1$2***')
    .replace(PLAIN_PAIR, '$1$2***');
}

/**
 * 日志/错误载荷脱敏（02 §B.2 要求）：敏感键的值替换为 '***'。
 * 只打日志用，不改变真实会话数据。
 * 字符串分支也要脱敏：调用方常传 `redact(String(err))`，此时整段是字符串，
 * 不解析内联 `token=abc` / `"cookie":"a=b"` 就会把凭据原样写进日志。
 */
export function redact(value, depth = 0) {
  if (typeof value === 'string') return redactString(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth > 5) return '[truncated]';
  if (Array.isArray(value)) return value.map(item => redact(item, depth + 1));
  const out = {};
  for (const key of Object.keys(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? '***' : redact(value[key], depth + 1);
  }
  return out;
}
