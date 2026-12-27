import { randomBytes } from 'crypto';
import { ERROR_CODES } from '../types.js';
import { createHttpClient } from '../httpClient.js';
import { clear, read, write } from '../sessionStore.js';
import {
  QR_IMAGE_MAX_BYTES,
  QQ_OAUTH_CLIENT_ID,
  QQ_OAUTH_SCOPE,
  oauthAuthorizeUrl,
  oauthShowUrl,
  qqLoginExchangeUrl,
  qqOAuthRedirectUri,
  qrLoginUrl,
  qrShowUrl,
  validateOAuthAuthorizeUrl,
  validateOAuthCallbackUrl,
  validateCheckSigUrl,
  validateLoginJumpUrl,
} from './endpoints.js';

function providerError(code, message, upstreamState) {
  const error = new Error(message);
  error.code = code;
  if (upstreamState !== undefined) error.upstreamState = upstreamState;
  return error;
}

export function hash33(text) {
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash += (hash << 5) + text.charCodeAt(index);
  }
  return hash & 0x7fffffff;
}

function qrsigFrom(response) {
  const headers = (response && response.headers) || {};
  const lines = headers['set-cookie'];
  if (!Array.isArray(lines)) return '';
  for (const line of lines) {
    const match = String(line).match(/^\s*qrsig=([^;]+)/i);
    if (match) return match[1];
  }
  return '';
}

function qrImageFrom(data) {
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data || []);
  if (buffer.length === 0 || buffer.length > QR_IMAGE_MAX_BYTES) {
    throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 二维码图片大小不合法');
  }
  const png =
    buffer.length >= 8 &&
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg =
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;
  if (!png && !jpeg) {
    throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 二维码不是 PNG/JPEG');
  }
  return `data:image/${png ? 'png' : 'jpeg'};base64,${buffer.toString(
    'base64'
  )}`;
}

function parsePtuiCallback(data) {
  if (typeof data !== 'string') return null;
  return data
    .trim()
    .match(
      /^ptuiCB\(\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'(?:\s*,\s*'([^']*)')?\s*\);?$/
    );
}

function callbackStructure(data) {
  const type = Buffer.isBuffer(data)
    ? 'buffer'
    : data === null
    ? 'null'
    : Array.isArray(data)
    ? 'array'
    : typeof data;
  const text =
    typeof data === 'string'
      ? data
      : Buffer.isBuffer(data)
      ? data.toString('utf8')
      : '';
  const sample = text.slice(0, 4096);
  let singleQuotes = 0;
  let commas = 0;
  let printable = 0;
  for (const char of sample) {
    if (char === "'") singleQuotes += 1;
    if (char === ',') commas += 1;
    if (/^[\x20-\x7e\t\r\n]$/.test(char)) printable += 1;
  }
  const stateMatch = sample.match(/ptuiCB\(\s*['"]?([^'",\s)]+)/);
  const firstState =
    stateMatch && /^\d+$/.test(stateMatch[1]) ? stateMatch[1] : 'non_numeric';
  const ratio = sample.length
    ? Number((printable / sample.length).toFixed(2))
    : 0;
  // 只输出结构元数据；正文、URL、headers 与凭据均不进入日志
  return [
    `dataType=${type}`,
    `length=${text.length}`,
    `startsWithPtuiCB=${sample.trimStart().startsWith('ptuiCB(')}`,
    `singleQuotes=${singleQuotes}`,
    `commas=${commas}`,
    `hasSemicolon=${sample.includes(';')}`,
    `firstState=${firstState}`,
    `printableAsciiRatio=${ratio}`,
  ].join(' ');
}

function checkSigSummary(value) {
  return validateCheckSigUrl(value) ? 'ready' : 'unknown';
}

function isUrlValue(value) {
  try {
    new URL(value);
    return true;
  } catch (e) {
    return false;
  }
}

function findTrustedCheckSig(callback) {
  const candidates = [];
  let untrustedUrl = false;
  for (let index = 1; index < callback.length; index += 1) {
    if (checkSigSummary(callback[index]) === 'ready') {
      candidates.push({ url: callback[index], index });
    } else if (isUrlValue(callback[index])) {
      untrustedUrl = true;
    }
  }
  return !untrustedUrl && candidates.length === 1 ? candidates[0] : null;
}

function checkSigArgSummary(callback) {
  const value = callback[3];
  const arg3 =
    value === ''
      ? 'empty'
      : /^\d+$/.test(value)
      ? 'numeric'
      : isUrlValue(value)
      ? 'url_other'
      : 'text';
  const urlArgs = [];
  for (let index = 1; index < callback.length; index += 1) {
    if (isUrlValue(callback[index])) urlArgs.push(index);
  }
  const classes = callback.slice(1).map((item, offset) => {
    const kind =
      item === undefined || item === ''
        ? 'empty'
        : /^\d+$/.test(item)
        ? 'numeric'
        : validateCheckSigUrl(item)
        ? 'check_sig'
        : isUrlValue(item)
        ? 'url_other'
        : 'text';
    return `${offset + 1}:${kind}`;
  });
  return `arg3=${arg3} url_args=${
    urlArgs.length ? urlArgs.join(',') : 'none'
  } classes=${classes.join(',')}`;
}

function locationKind(value) {
  return validateLoginJumpUrl(value) ? 'oauth_login_jump' : 'other';
}

function bodySummary(data) {
  const text =
    typeof data === 'string'
      ? data
      : Buffer.isBuffer(data)
      ? data.toString('utf8')
      : '';
  const type = text.trimStart().startsWith('ptuiCB(')
    ? 'ptuiCB'
    : /^\s*(?:<!doctype\s+html|<html)\b/i.test(text)
    ? 'html'
    : 'other';
  return `${type} length=${text.length}`;
}

function boundedCredential(value) {
  if (typeof value === 'number' && Number.isFinite(value))
    value = String(value);
  return typeof value === 'string' && value.length > 0 && value.length <= 4096
    ? value
    : '';
}

function oauthCodeFromResponse(response, expectedState) {
  const candidates = [];
  const location = response && response.headers && response.headers.location;
  if (typeof location === 'string') candidates.push(location);
  const body = response && response.data;
  if (typeof body === 'string') {
    const match = body.match(
      /https:\/\/y\.qq\.com\/portal\/wx_redirect\.html\?[^\s"'<>\\]+/
    );
    if (match) candidates.push(match[0].replace(/&amp;/g, '&'));
  }
  for (const candidate of candidates) {
    const parsed = validateOAuthCallbackUrl(candidate, expectedState);
    if (parsed) return parsed.code;
  }
  return '';
}

function oauthGtk(jar) {
  const cookies = jar && typeof jar.all === 'function' ? jar.all() : [];
  const cookieNames = [
    'p_skey',
    'skey',
    'superkey',
    'supertoken',
    'pt_oauth_token',
  ];
  for (const name of cookieNames) {
    const cookie = cookies.find(item => item.name === name);
    if (cookie && cookie.value) {
      let hash = 5381;
      for (const character of String(cookie.value)) {
        hash += (hash << 5) + character.charCodeAt(0);
      }
      return String(hash & 0x7fffffff);
    }
  }
  return '5381';
}

function oauthUiId() {
  const value = randomBytes(16).toString('hex');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(
    12,
    16
  )}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function oauthLocationSummary(value, expectedState) {
  if (typeof value !== 'string' || !value) return 'none';
  let url;
  try {
    url = new URL(value);
  } catch (error) {
    return 'invalid';
  }
  if (
    url.protocol === 'https:' &&
    url.hostname === 'y.qq.com' &&
    url.pathname === '/portal/wx_redirect.html'
  ) {
    const code = url.searchParams.getAll('code');
    const state = url.searchParams.getAll('state');
    return `callback code=${
      code.length === 1 && !!code[0] ? 'present' : 'absent'
    } state=${
      state.length !== 1
        ? 'shape_invalid'
        : state[0] === expectedState
        ? 'match'
        : 'mismatch'
    }`;
  }
  if (validateOAuthAuthorizeUrl(value)) return 'oauth_authorize';
  if (validateLoginJumpUrl(value)) return 'oauth_login_jump';
  return 'other';
}

function oauthErrorCode(response) {
  const location = response && response.headers && response.headers.location;
  if (typeof location === 'string') {
    try {
      const code = new URL(location).searchParams.get('error');
      if (code === '100046') return code;
    } catch (error) {
      // Continue with the response body shape only.
    }
  }
  const body = response && response.data;
  if (
    typeof body === 'string' &&
    /(?:error|error_code)["'=:\s]+100046\b/i.test(body)
  ) {
    return '100046';
  }
  return '';
}

function uinFromCheckSig(value) {
  const url = validateCheckSigUrl(value);
  if (!url) return '';
  const uin = (url.searchParams.get('uin') || '').replace(/^o/i, '');
  return /^\d{1,20}$/.test(uin) ? uin : '';
}

function qqLoginData(response) {
  if (!response || response.status !== 200) return null;
  const envelope = response.data && (response.data.req || response.data.req_0);
  if (!envelope || envelope.code !== 0 || !envelope.data) return null;
  const data = envelope.data;
  const musicid = boundedCredential(data.musicid);
  const musickey = boundedCredential(data.musickey || data.qm_keyst);
  if (!musicid || !musickey) return null;
  return {
    musicid,
    musickey,
    openid: boundedCredential(data.openid),
    accessToken: boundedCredential(data.access_token),
    refreshKey: boundedCredential(data.refresh_key),
  };
}

function normalizeAnonymousError(error) {
  // A1 的通用 401 映射尚未经 QQ 实测；匿名 poll 不得据此伪造 SESSION_EXPIRED
  if (error && error.code === ERROR_CODES.SESSION_EXPIRED) {
    return providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 匿名扫码请求未授权');
  }
  return error;
}

const STALE_REQUEST = Symbol('stale-request');

async function requestWithRetry(request, retryDelay, isCurrent) {
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    if (!isCurrent()) return STALE_REQUEST;
    try {
      return await request();
    } catch (error) {
      if (!isCurrent()) return STALE_REQUEST;
      if (error && error.code === ERROR_CODES.RATE_LIMITED && attempt < 2) {
        await new Promise(resolve =>
          setTimeout(resolve, retryDelay * 2 ** attempt)
        );
        // timer 无需强取消，但醒来后绝不能再发旧 qrsig 请求
        if (!isCurrent()) return STALE_REQUEST;
        continue;
      }
      throw error;
    }
  }
  throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 请求失败');
}

function localSession() {
  const stored = read('qq');
  const state = ['logged_out', 'logged_in', 'expired'].includes(stored.state)
    ? stored.state
    : 'logged_out';
  return { known: true, loggedIn: state === 'logged_in', state };
}

export function createAuth(options = {}) {
  const createClient = options.createClient || createHttpClient;
  const retryDelay =
    options.retryDelay === undefined ? 250 : options.retryDelay;
  let pendingAttempt = null;
  let generation = 0;

  function isCurrentAttempt(attempt) {
    // 未来 success/换票/原子落盘也必须在每次 await 后通过此校验，再提交 terminalResult/磁盘
    return pendingAttempt === attempt && attempt.generation === generation;
  }

  async function create() {
    const attemptGeneration = ++generation;
    // 新 create 从调用入口就使旧 attempt 失效；后续失败也不得复活旧 pending
    pendingAttempt = null;
    const client = createClient('qq', {
      autoPersist: false,
      referer: 'https://y.qq.com/',
    });
    const response = await requestWithRetry(
      () =>
        client.get(qrShowUrl(), {
          maxRedirects: 0,
          responseType: 'arraybuffer',
        }),
      retryDelay,
      () => generation === attemptGeneration
    ).catch(error => {
      throw normalizeAnonymousError(error);
    });
    if (response === STALE_REQUEST) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 二维码创建已失效');
    }
    if (!response || response.status !== 200) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 二维码创建失败');
    }
    const qrsig = qrsigFrom(response);
    if (!qrsig) {
      throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 二维码缺少 qrsig');
    }
    const attempt = {
      attemptId: randomBytes(16).toString('hex'),
      client,
      qrsig,
      uin: '',
      generation: attemptGeneration,
      state: 'waiting_scan',
      expiresAt: null,
      terminalResult: null,
      exchangeStarted: false,
      inFlight: null,
    };
    const qrImage = qrImageFrom(response.data);
    // 旧响应可向原调用方返回 QR，但只有最新 generation 才能提交 pending
    if (generation === attemptGeneration) pendingAttempt = attempt;
    return { attemptId: attempt.attemptId, qrImage, expiresIn: null };
  }

  async function requestLoginStep(attempt, method, url, data, config = {}) {
    if (!isCurrentAttempt(attempt)) return null;
    try {
      const requestConfig = {
        ...config,
        maxRedirects: 0,
        validateStatus: () => true,
      };
      const response =
        method === 'post'
          ? await attempt.client.post(url, data, requestConfig)
          : await attempt.client.get(url, requestConfig);
      if (response && [403, 429].includes(response.status)) {
        throw providerError(ERROR_CODES.RATE_LIMITED, 'QQ 登录请求被限流');
      }
      return isCurrentAttempt(attempt) ? response : null;
    } catch (error) {
      if (!isCurrentAttempt(attempt)) return null;
      const code =
        error && error.code === ERROR_CODES.RATE_LIMITED
          ? ERROR_CODES.RATE_LIMITED
          : ERROR_CODES.NETWORK_ERROR;
      throw providerError(
        code,
        code === ERROR_CODES.RATE_LIMITED
          ? 'QQ 登录请求被限流'
          : `QQ ${method === 'post' ? 'POST' : 'GET'} 登录步骤网络异常`
      );
    }
  }

  async function exchangeQQLogin(attempt, code) {
    if (!isCurrentAttempt(attempt)) return { state: 'expired' };
    const response = await requestLoginStep(
      attempt,
      'post',
      qqLoginExchangeUrl(),
      {
        comm: {
          ct: 24,
          cv: 0,
          format: 'json',
          g_tk: oauthGtk(attempt.client.jar),
          platform: 'yqq',
          tmeLoginType: '2',
          uin: attempt.uin,
        },
        req: {
          module: 'QQConnectLogin.LoginServer',
          method: 'QQLogin',
          param: {
            code,
            client_id: QQ_OAUTH_CLIENT_ID,
            redirect_uri: qqOAuthRedirectUri(),
            response_type: 'code',
          },
        },
      },
      { responseType: 'json' }
    );
    if (!isCurrentAttempt(attempt)) return { state: 'expired' };
    const credentials = qqLoginData(response);
    if (!credentials) {
      const status = Number.isInteger(response && response.status)
        ? response.status
        : 'unknown';
      console.warn(
        `[provider] qq qr poll login_exchange status=${status} valid=false`
      );
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 音乐会话换取失败');
    }

    const existingCookies =
      attempt.client.jar && typeof attempt.client.jar.all === 'function'
        ? attempt.client.jar.all()
        : [];
    const durableNames = new Set(['p_skey', 'skey', 'pt4_token']);
    const cookies = existingCookies.filter(cookie =>
      durableNames.has(cookie.name)
    );
    const numericUin = credentials.musicid.replace(/^o/i, '');
    const uin = `o${numericUin}`;
    const sharedCookie = name => ({
      name,
      domain: 'qq.com',
      path: '/',
      expires: null,
      httpOnly: false,
    });
    cookies.push(
      { ...sharedCookie('uin'), value: uin },
      { ...sharedCookie('p_uin'), value: uin },
      { ...sharedCookie('loginUin'), value: numericUin },
      { ...sharedCookie('qqmusic_uin'), value: numericUin },
      { ...sharedCookie('qqmusic_key'), value: credentials.musickey },
      { ...sharedCookie('qm_keyst'), value: credentials.musickey },
      { ...sharedCookie('musickey'), value: credentials.musickey },
      { ...sharedCookie('tmeLoginType'), value: '2' }
    );
    for (const [name, value] of [
      ['openid', credentials.openid],
      ['access_token', credentials.accessToken],
      ['refresh_key', credentials.refreshKey],
    ]) {
      if (value) cookies.push({ ...sharedCookie(name), value });
    }

    if (!isCurrentAttempt(attempt)) return { state: 'expired' };
    try {
      write('qq', {
        state: 'logged_in',
        cookies,
        tokens: {
          musicid: credentials.musicid,
          musickey: credentials.musickey,
          ...(credentials.openid ? { openid: credentials.openid } : {}),
          ...(credentials.accessToken
            ? { access_token: credentials.accessToken }
            : {}),
          ...(credentials.refreshKey
            ? { refresh_key: credentials.refreshKey }
            : {}),
        },
      });
    } catch (error) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 本地会话保存失败');
    }
    if (!isCurrentAttempt(attempt)) return { state: 'expired' };
    attempt.state = 'success';
    attempt.terminalResult = { state: 'success' };
    return attempt.terminalResult;
  }

  async function finishOAuth(attempt, code) {
    if (!code) {
      throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ OAuth 授权码无效');
    }
    return exchangeQQLogin(attempt, code);
  }

  async function probeCheckSig(attempt, url) {
    if (!isCurrentAttempt(attempt)) return { state: 'expired' };
    if (attempt.exchangeStarted) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 登录换票已执行');
    }
    attempt.exchangeStarted = true;
    let response;
    try {
      response = await requestLoginStep(attempt, 'get', url, undefined, {
        responseType: 'text',
      });
    } catch (error) {
      if (error && error.code === ERROR_CODES.NETWORK_ERROR) {
        console.warn('[provider] qq qr poll check_sig_transport=network');
      }
      throw error;
    }
    if (!isCurrentAttempt(attempt)) return { state: 'expired' };
    const status = Number.isInteger(response && response.status)
      ? response.status
      : 'unknown';
    const headers = (response && response.headers) || {};
    const location = headers.location ? locationKind(headers.location) : 'none';
    console.warn(
      `[provider] qq qr poll check_sig_http status=${status} set_cookie=${
        Array.isArray(headers['set-cookie']) && headers['set-cookie'].length
          ? 'present'
          : 'absent'
      } location=${location}`
    );
    console.warn(
      `[provider] qq qr poll check_sig_body ${bodySummary(
        response && response.data
      )}`
    );
    if (![301, 302, 303, 307, 308].includes(status)) {
      throw providerError(
        ERROR_CODES.UPSTREAM_ERROR,
        'QQ check_sig 未返回受信任跳转'
      );
    }
    const loginJump = validateLoginJumpUrl(headers.location);
    if (!loginJump) {
      throw providerError(
        ERROR_CODES.UPSTREAM_ERROR,
        'QQ check_sig 跳转地址不受信任'
      );
    }

    const state = randomBytes(16).toString('hex');
    response = await requestLoginStep(
      attempt,
      'get',
      loginJump.toString(),
      undefined,
      { responseType: 'text' }
    );
    if (!isCurrentAttempt(attempt)) return { state: 'expired' };
    const loginJumpStatus = Number.isInteger(response && response.status)
      ? response.status
      : 'unknown';
    const loginJumpHeaders = (response && response.headers) || {};
    console.warn(
      `[provider] qq qr poll login_jump_http status=${loginJumpStatus} location=${
        loginJumpHeaders.location ? 'present' : 'none'
      } body=${bodySummary(response && response.data)}`
    );
    const loginJumpCode = oauthCodeFromResponse(response, state);
    if (loginJumpCode) return finishOAuth(attempt, loginJumpCode);
    if (
      loginJumpHeaders.location &&
      !validateOAuthAuthorizeUrl(loginJumpHeaders.location)
    ) {
      throw providerError(
        ERROR_CODES.UPSTREAM_ERROR,
        'QQ login_jump 跳转地址不受信任'
      );
    }

    response = await requestLoginStep(
      attempt,
      'get',
      oauthShowUrl(state),
      undefined,
      { responseType: 'text' }
    );
    if (!isCurrentAttempt(attempt)) return { state: 'expired' };
    let code = oauthCodeFromResponse(response, state);
    if (code) return finishOAuth(attempt, code);

    const showLocation =
      response && response.headers && response.headers.location;
    const authorizeRedirect = validateOAuthAuthorizeUrl(showLocation);
    if (showLocation && !authorizeRedirect) {
      throw providerError(
        ERROR_CODES.UPSTREAM_ERROR,
        'QQ OAuth 跳转地址不受信任'
      );
    }
    if ((!response || response.status !== 200) && !authorizeRedirect) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ OAuth 页面响应异常');
    }
    if (authorizeRedirect) {
      response = await requestLoginStep(
        attempt,
        'get',
        authorizeRedirect.toString(),
        undefined,
        { responseType: 'text' }
      );
      if (!isCurrentAttempt(attempt)) return { state: 'expired' };
      code = oauthCodeFromResponse(response, state);
      if (code) return finishOAuth(attempt, code);
    }

    const ui = oauthUiId();
    const authTime = String(Date.now());
    const makeAuthorizeForm = gTk =>
      new URLSearchParams({
        client_id: QQ_OAUTH_CLIENT_ID,
        redirect_uri: qqOAuthRedirectUri(),
        response_type: 'code',
        scope: QQ_OAUTH_SCOPE,
        state,
        from_ptlogin: '1',
        src: '1',
        update_auth: '1',
        openapi: '1010_1030',
        switch: '',
        auth_time: authTime,
        ui,
        g_tk: gTk,
      });
    response = await requestLoginStep(
      attempt,
      'post',
      oauthAuthorizeUrl(),
      makeAuthorizeForm(oauthGtk(attempt.client.jar)).toString(),
      {
        responseType: 'text',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      }
    );
    if (!isCurrentAttempt(attempt)) return { state: 'expired' };
    code = oauthCodeFromResponse(response, state);
    let authorizationError = oauthErrorCode(response);
    if (!code && authorizationError === '100046') {
      response = await requestLoginStep(
        attempt,
        'post',
        oauthAuthorizeUrl(),
        makeAuthorizeForm('5381').toString(),
        {
          responseType: 'text',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        }
      );
      if (!isCurrentAttempt(attempt)) return { state: 'expired' };
      code = oauthCodeFromResponse(response, state);
      authorizationError = oauthErrorCode(response);
    }
    if (!code) {
      const authorizeStatus = Number.isInteger(response && response.status)
        ? response.status
        : 'unknown';
      console.warn(
        `[provider] qq qr poll oauth_authorize_http status=${authorizeStatus} code_present=false location=${oauthLocationSummary(
          response && response.headers && response.headers.location,
          state
        )} error=${authorizationError || 'none'}`
      );
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ OAuth 未返回授权码');
    }
    return finishOAuth(attempt, code);
  }

  async function poll(attemptId) {
    const attempt = pendingAttempt;
    if (
      !attempt ||
      attempt.attemptId !== attemptId ||
      !isCurrentAttempt(attempt)
    ) {
      return { state: 'expired' };
    }
    if (attempt.terminalResult) return attempt.terminalResult;

    const request =
      attempt.inFlight ||
      (async () => {
        let response;
        try {
          response = await requestWithRetry(
            () =>
              attempt.client.get(qrLoginUrl(hash33(attempt.qrsig)), {
                maxRedirects: 0,
                responseType: 'text',
              }),
            retryDelay,
            () => isCurrentAttempt(attempt)
          );
        } catch (error) {
          if (!isCurrentAttempt(attempt)) return { state: 'expired' };
          throw normalizeAnonymousError(error);
        }
        if (response === STALE_REQUEST) return { state: 'expired' };
        // 响应状态、解析与状态写入之前先排除 new create/logout 的迟到结果
        if (!isCurrentAttempt(attempt)) return { state: 'expired' };
        if (!response || response.status !== 200) {
          const status = Number.isInteger(response && response.status)
            ? response.status
            : 'unknown';
          console.warn(`[provider] qq qr poll http_status=${status}`);
          throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 扫码轮询失败');
        }
        const callback = parsePtuiCallback(response.data);
        if (!callback) {
          console.warn('[provider] qq qr poll parse=invalid_callback');
          console.warn(
            `[provider] qq qr poll callback_shape ${callbackStructure(
              response.data
            )}`
          );
          throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 扫码响应结构已变化');
        }
        const upstreamState = callback[1];
        const parameterCount = callback[7] === undefined ? 6 : 7;
        if (upstreamState !== '0' && parameterCount !== 6) {
          console.warn('[provider] qq qr poll parse=invalid_callback');
          console.warn(
            `[provider] qq qr poll callback_shape ${callbackStructure(
              response.data
            )}`
          );
          throw providerError(
            ERROR_CODES.PARSE_ERROR,
            'QQ 非成功回调参数数量不合法'
          );
        }
        if (upstreamState === '66') {
          attempt.state = 'waiting_scan';
          return { state: 'waiting_scan' };
        }
        if (upstreamState === '67') {
          // 实测已扫码：仅更新公开状态，手机确认前不写 terminal 或任何会话
          attempt.state = 'scanned';
          return { state: 'scanned' };
        }
        if (upstreamState === '65') {
          attempt.state = 'expired';
          attempt.terminalResult = { state: 'expired' };
          return attempt.terminalResult;
        }
        const stateSummary = /^\d+$/.test(upstreamState)
          ? upstreamState
          : 'non_numeric';
        console.warn(`[provider] qq qr poll state=${stateSummary}`);
        if (upstreamState === '0') {
          console.warn(
            `[provider] qq qr poll check_sig_args ${checkSigArgSummary(
              callback
            )}`
          );
          const trusted = findTrustedCheckSig(callback);
          if (trusted) {
            if (attempt.exchangeStarted) {
              throw providerError(
                ERROR_CODES.UPSTREAM_ERROR,
                'QQ 登录换票已执行'
              );
            }
            // 仅选择严格白名单 URL 并记录参数索引，不输出 URL/query。
            console.warn(
              `[provider] qq qr poll check_sig=ready arg=${trusted.index}`
            );
            attempt.uin = uinFromCheckSig(trusted.url);
            return probeCheckSig(attempt, trusted.url);
          }
          console.warn('[provider] qq qr poll check_sig=unknown');
          throw providerError(
            ERROR_CODES.PARSE_ERROR,
            'QQ check_sig 地址不受信任'
          );
        }
        // 状态 0 只有完成 check_sig、OAuth state 校验和音乐会话换票后才能 success。
        // 65 已作为过期处理；其它未知状态仍 fail closed。
        throw providerError(
          ERROR_CODES.PARSE_ERROR,
          'QQ 扫码状态尚待真实账号验证',
          upstreamState
        );
      })();
    if (!attempt.inFlight) attempt.inFlight = request;
    try {
      const result = await request;
      return isCurrentAttempt(attempt) ? result : { state: 'expired' };
    } catch (error) {
      if (!isCurrentAttempt(attempt)) return { state: 'expired' };
      throw error;
    } finally {
      if (attempt.inFlight === request) attempt.inFlight = null;
    }
  }

  async function logout() {
    generation += 1;
    pendingAttempt = null;
    if (!clear('qq')) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 本地会话清理失败');
    }
    return { ok: true };
  }

  return {
    create,
    poll,
    logout,
    sessionStatus() {
      const session = localSession();
      return { loggedIn: session.loggedIn, state: session.state };
    },
    status() {
      return {
        id: 'qq',
        name: 'QQ音乐',
        available: true,
        session: localSession(),
      };
    },
  };
}
