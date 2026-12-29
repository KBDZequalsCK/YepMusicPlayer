import path from 'path';
import http from 'http';
import https from 'https';
import { createRequire } from 'module';
import { ERROR_CODES } from './types.js';
import { read as readSession, write as writeSession } from './sessionStore.js';

/**
 * 平台适配器专用 HTTP 客户端（02 §5.5 / §B.2）：
 * 每 provider 独立 axios 实例 + 自写 cookiejar + 超时/UA/Referer + 错误码映射。
 * 只允许 providers/* 内部使用；不对外暴露"任意 URL 代理"能力（§5.1 禁止主进程提供通用网络能力）。
 */

const DEFAULT_TIMEOUT = 15000;
const DEFAULT_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36';

let axiosRef = null;
// Electron 13 主进程为 Node 14（默认 Agent keepAlive=false），共享长连接池避免每请求重握 TCP/TLS
const sharedHttpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 32,
  maxFreeSockets: 16,
});
const sharedHttpAgent = new http.Agent({
  keepAlive: true,
  maxSockets: 32,
  maxFreeSockets: 16,
});
/** 惰性加载 axios：纯 Node 冒烟测试只 import 本模块时不加载它 */
function loadAxios() {
  if (axiosRef) return axiosRef;
  if (typeof require === 'function') {
    axiosRef = require('axios'); // Electron 主进程（webpack CJS bundle）
  } else {
    // 纯 Node ESM 没有 require，从项目根解析 node_modules
    axiosRef = createRequire(path.join(process.cwd(), 'package.json'))('axios');
  }
  return axiosRef;
}

function normalizeDomain(domain) {
  return String(domain || '')
    .toLowerCase()
    .replace(/^\./, '');
}

/** 简易 cookiejar：按 name+domain+path 去重，匹配时校验 domain/path/expires */
function createCookieJar(initial) {
  const store = new Map();
  const keyOf = c => `${c.name}|${normalizeDomain(c.domain)}|${c.path || '/'}`;

  const set = cookie => {
    if (!cookie || !cookie.name) return;
    const expires =
      cookie.expires === null || cookie.expires === undefined
        ? null
        : cookie.expires;
    if (expires !== null && expires <= Date.now()) {
      store.delete(keyOf(cookie));
      return;
    }
    store.set(keyOf(cookie), {
      name: cookie.name,
      value:
        cookie.value === null || cookie.value === undefined ? '' : cookie.value,
      domain: normalizeDomain(cookie.domain),
      path: cookie.path || '/',
      expires,
      httpOnly: !!cookie.httpOnly,
    });
  };

  const match = url => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (e) {
      return [];
    }
    const now = Date.now();
    return [...store.values()].filter(c => {
      if (c.expires !== null && c.expires <= now) return false;
      const host = parsed.hostname.toLowerCase();
      // host-only cookie 也已写入 domain，故统一按"相等或子域"匹配
      if (!c.domain || !(host === c.domain || host.endsWith(`.${c.domain}`))) {
        return false;
      }
      return parsed.pathname.startsWith(c.path);
    });
  };

  (initial || []).forEach(set);

  return {
    set,
    get: url => match(url),
    header: url =>
      match(url)
        .map(c => `${c.name}=${c.value}`)
        .join('; '),
    all: () => [...store.values()],
  };
}

function parseSetCookie(line, host) {
  const parts = String(line).split(';');
  const pair = parts.shift() || '';
  const eq = pair.indexOf('=');
  if (eq < 0) return null;
  const cookie = {
    name: pair.slice(0, eq).trim(),
    value: pair.slice(eq + 1).trim(),
    domain: host || '',
    path: '/',
    expires: null,
    httpOnly: false,
  };
  parts.forEach(attr => {
    const idx = attr.indexOf('=');
    const k = (idx < 0 ? attr : attr.slice(0, idx)).trim().toLowerCase();
    const v = idx < 0 ? '' : attr.slice(idx + 1).trim();
    if (k === 'domain') cookie.domain = v;
    else if (k === 'path') cookie.path = v;
    else if (k === 'expires') {
      const t = Date.parse(v);
      if (!Number.isNaN(t)) cookie.expires = t;
    } else if (k === 'max-age') {
      const s = Number(v);
      if (Number.isFinite(s)) cookie.expires = Date.now() + s * 1000;
    } else if (k === 'httponly') cookie.httpOnly = true;
  });
  return cookie;
}

/** axios/HTTP 异常 → 02 §5.3 错误码；message 不带 URL，避免泄漏 query 里的敏感参数 */
function mapError(err) {
  let code = ERROR_CODES.UPSTREAM_ERROR;
  if (err && Object.prototype.hasOwnProperty.call(ERROR_CODES, err.code)) {
    code = err.code;
  } else if (!err || !err.response) {
    code = ERROR_CODES.NETWORK_ERROR;
  } else {
    const status = err.response.status;
    if (status === 401) code = ERROR_CODES.SESSION_EXPIRED;
    else if (status === 429 || status === 403) code = ERROR_CODES.RATE_LIMITED;
    // 403 多为风控/限流
    else if (err instanceof SyntaxError) code = ERROR_CODES.PARSE_ERROR;
  }
  const wrapped = new Error(`上游请求失败（${code}）`);
  wrapped.code = code;
  wrapped.retryable =
    code === ERROR_CODES.NETWORK_ERROR || code === ERROR_CODES.RATE_LIMITED;
  return wrapped;
}

export function createHttpClient(providerId, options = {}) {
  const autoPersist = options.autoPersist !== false;
  // 扫码 client 不读取长期会话；每个 client 都有独立内存 jar，临时 Cookie 永不落盘
  const jar = createCookieJar(
    autoPersist ? readSession(providerId).cookies : []
  );
  let instance = null;

  function persistCookies() {
    if (!autoPersist) return;
    try {
      const prev = readSession(providerId);
      const cookies = jar.all();
      if (JSON.stringify(prev.cookies || []) === JSON.stringify(cookies))
        return;
      writeSession(providerId, {
        cookies,
        tokens: prev.tokens,
        state: prev.state,
      });
    } catch (e) {
      // 落盘失败不影响本次请求；下次请求仍会带上内存 jar 里的 cookie
    }
  }

  function captureSetCookie(res) {
    const list = res && res.headers && res.headers['set-cookie'];
    if (!Array.isArray(list) || list.length === 0) return;
    let host = '';
    try {
      host = new URL(res.config.url).hostname;
    } catch (e) {
      host = '';
    }
    list.forEach(line => jar.set(parseSetCookie(line, host)));
    persistCookies();
  }

  function getInstance() {
    if (instance) return instance;
    instance = loadAxios().create({
      timeout: options.timeout || DEFAULT_TIMEOUT,
      httpAgent: options.httpAgent || sharedHttpAgent,
      httpsAgent: options.httpsAgent || sharedHttpsAgent,
      headers: {
        'User-Agent': options.userAgent || DEFAULT_UA,
        ...(options.referer ? { Referer: options.referer } : {}),
      },
    });
    instance.interceptors.request.use(config => {
      const cookie = jar.header(config.url || '');
      if (cookie) config.headers.Cookie = cookie;
      return config;
    });
    instance.interceptors.response.use(
      res => {
        captureSetCookie(res);
        return res;
      },
      err => {
        if (err && err.response) captureSetCookie(err.response);
        throw mapError(err);
      }
    );
    return instance;
  }

  // 返回完整 axios response（data/headers/status），由适配器自行取用
  const request = config => getInstance().request(config);

  return {
    request,
    get: (url, config = {}) => request({ ...config, method: 'get', url }),
    post: (url, data, config = {}) =>
      request({ ...config, method: 'post', url, data }),
    jar,
  };
}
