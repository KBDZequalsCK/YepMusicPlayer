const LOGIN_ORIGIN = 'https://ssl.ptlogin2.qq.com';
const OAUTH_ORIGIN = 'https://graph.qq.com';
const OAUTH_LOGIN_JUMP = 'https://graph.qq.com/oauth2.0/login_jump';
export const QQ_OAUTH_CLIENT_ID = '100497308';
const OAUTH_REDIRECT_URI =
  'https://y.qq.com/portal/wx_redirect.html?login_type=1&surl=https://y.qq.com/';
export const QQ_OAUTH_SCOPE = 'get_user_info,get_app_friends';

function strictHttpsUrl(value, hostname, pathname) {
  if (
    typeof value !== 'string' ||
    value.includes(String.fromCharCode(92)) ||
    value.includes('#')
  ) {
    return null;
  }
  const rawPath = value.match(/^https:\/\/([^/?#]+)([^?#]*)/i);
  if (
    !rawPath ||
    !new RegExp(`^${hostname.replace(/\./g, '\\.')}(:443)?$`, 'i').test(
      rawPath[1]
    ) ||
    rawPath[2] !== pathname
  )
    return null;
  let url;
  try {
    url = new URL(value);
  } catch (e) {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== hostname ||
    url.host.endsWith('.') ||
    url.pathname !== pathname ||
    url.hash ||
    (url.port && url.port !== '443') ||
    url.username ||
    url.password
  ) {
    return null;
  }
  return url;
}

export function validateCheckSigUrl(value) {
  return (
    strictHttpsUrl(value, 'ssl.ptlogin2.qq.com', '/check_sig') ||
    strictHttpsUrl(value, 'ssl.ptlogin2.graph.qq.com', '/check_sig')
  );
}

export function validateLoginJumpUrl(value) {
  return strictHttpsUrl(value, 'graph.qq.com', '/oauth2.0/login_jump');
}

export function validateOAuthAuthorizeUrl(value) {
  return strictHttpsUrl(value, 'graph.qq.com', '/oauth2.0/authorize');
}

export function validateOAuthCallbackUrl(value, expectedState) {
  const url = strictHttpsUrl(value, 'y.qq.com', '/portal/wx_redirect.html');
  if (
    !url ||
    url.searchParams.getAll('login_type').length !== 1 ||
    url.searchParams.get('login_type') !== '1' ||
    url.searchParams.getAll('code').length !== 1 ||
    url.searchParams.getAll('state').length !== 1
  ) {
    return null;
  }
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (
    !code ||
    code.length > 512 ||
    Array.from(code).some(
      character =>
        character.charCodeAt(0) < 0x20 || character.charCodeAt(0) === 0x7f
    ) ||
    !state ||
    state !== expectedState
  ) {
    return null;
  }
  return { code, state };
}

export function oauthShowUrl(state) {
  const url = new URL('/oauth2.0/show', OAUTH_ORIGIN);
  url.searchParams.set('client_id', QQ_OAUTH_CLIENT_ID);
  url.searchParams.set('redirect_uri', OAUTH_REDIRECT_URI);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', QQ_OAUTH_SCOPE);
  url.searchParams.set('state', state);
  return url.toString();
}

export function oauthAuthorizeUrl() {
  return new URL('/oauth2.0/authorize', OAUTH_ORIGIN).toString();
}

export function qqLoginExchangeUrl() {
  return 'https://u.y.qq.com/cgi-bin/musicu.fcg';
}

export function qqOAuthRedirectUri() {
  return OAUTH_REDIRECT_URI;
}

export const QR_IMAGE_MAX_BYTES = 128 * 1024;

// 待真实账号：以下仅是公开资料候选，不代表换票或业务接口已验证可用。
export const QQ_API_CANDIDATES = Object.freeze({
  musicu: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
  loginModule: 'QQConnectLogin.LoginServer',
  loginMethod: 'QQLogin',
});

function fixedLoginUrl(path, params) {
  const url = new URL(path, LOGIN_ORIGIN);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

// 任务 #15 实测：此参数组合返回 200 PNG，响应无 Content-Type，Set-Cookie 仅 qrsig
export function qrShowUrl() {
  return fixedLoginUrl('/ptqrshow', {
    appid: 716027609,
    e: 2,
    l: 'M',
    s: 3,
    d: 72,
    v: 4,
    t: Math.random(),
    daid: 383,
    pt_3rd_aid: 100497308,
    u1: OAUTH_LOGIN_JUMP,
  });
}

// 任务 #15 实测：hash33(qrsig) 作为 ptqrtoken 时，六参数 ptuiCB 返回 66
export function qrLoginUrl(ptqrtoken) {
  return fixedLoginUrl('/ptqrlogin', {
    u1: OAUTH_LOGIN_JUMP,
    ptqrtoken,
    ptredirect: 0,
    h: 1,
    t: 1,
    g: 1,
    from_ui: 1,
    ptlang: 2052,
    action: `0-0-${Date.now()}`,
    js_ver: 20102616,
    js_type: 1,
    login_sig: '',
    pt_uistyle: 40,
    aid: 716027609,
    daid: 383,
    pt_3rd_aid: 100497308,
  });
}
