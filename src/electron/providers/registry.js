import path from 'path';
import { createRequire } from 'module';
import {
  ERROR_CODES,
  PROVIDER_IDS,
  ACTION_WHITELIST,
  PARAM_TYPES,
  FORBIDDEN_PARAM_KEYS,
} from './types.js';
import { read, redact } from './sessionStore.js';

/**
 * provider 注册表（02 §5.1 ~ §5.5）：模块级单例，供 ipc.js 与 background.js 的只读 HTTP 路由使用。
 * 顶层不 require electron/axios：scripts/provider-smoke.mjs 会在纯 Node 下直接 import。
 */

// renderer 只展示这层固定文案，不透传适配器原始错误，确保 message 不含 cookie/token（§5.2）
const ERROR_MESSAGES = Object.freeze({
  [ERROR_CODES.UNSUPPORTED]: '该平台未实现此能力',
  [ERROR_CODES.NOT_LOGGED_IN]: '尚未登录',
  [ERROR_CODES.SESSION_EXPIRED]: '登录已过期，请重新扫码',
  [ERROR_CODES.RATE_LIMITED]: '请求过于频繁，请稍后再试',
  [ERROR_CODES.CAPTCHA_REQUIRED]: '该平台暂不支持验证码流程',
  [ERROR_CODES.UPSTREAM_ERROR]: '平台返回异常，请稍后重试',
  [ERROR_CODES.NETWORK_ERROR]: '网络异常，请检查网络后重试',
  [ERROR_CODES.PARSE_ERROR]: '平台接口可能已变更',
  [ERROR_CODES.NO_PLAY_URL]: '暂无可播放地址',
  [ERROR_CODES.PROVIDER_UNAVAILABLE]: '平台不可用',
});

// 回调/加载失败时仍要能给出平台名（正常路径的平台名由适配器 status() 提供）
const FALLBACK_NAMES = Object.freeze({
  netease: '网易云音乐',
  qq: 'QQ音乐',
});

const state = {
  store: null, // electron-store，由 init() 注入；纯 Node 冒烟下为 null（安全降级）
  adapters: new Map(), // id -> adapter|null，null 表示加载失败（缓存，不重复 require）
  lastErrorCode: {},
};

function requireAdapter(id) {
  // webpack 打包（Electron 主进程）：静态字面量才能被打包，且放在函数内保持惰性；新增平台时在此加一行
  if (typeof require === 'function') {
    if (id === 'netease') return require('./netease/index.js');
    if (id === 'qq') return require('./qq/index.js');
    return null;
  }
  // 纯 Node ESM 没有 require，同样保留静态字面量，便于两种运行环境一致打包与隔离
  const req = createRequire(path.join(process.cwd(), 'package.json'));
  if (id === 'netease') return req('./src/electron/providers/netease/index.js');
  if (id === 'qq') return req('./src/electron/providers/qq/index.js');
  return null;
}

/** lazy 加载 + try/catch 隔离：单平台加载失败只影响该平台（available:false, reason:'load_failed'） */
function loadAdapter(id) {
  if (state.adapters.has(id)) return state.adapters.get(id);
  let adapter = null;
  try {
    const mod = requireAdapter(id);
    const candidate = mod && (mod.default || mod);
    if (candidate && typeof candidate.status === 'function') {
      adapter = candidate;
    }
  } catch (e) {
    adapter = null;
  }
  state.adapters.set(id, adapter);
  return adapter;
}

function rememberError(id, code) {
  if (id && code) state.lastErrorCode[id] = code;
}

function migrateProviderConfig(store) {
  if (!store) return;
  try {
    if (store.get('settings.providerListVersion') === 2) return;
    const configured = store.get('settings.enabledSources');
    const existing = Array.isArray(configured)
      ? configured.filter(id => PROVIDER_IDS.includes(id))
      : [];
    const enabledSources = [...new Set([...existing, ...PROVIDER_IDS])];
    // 一次性加法迁移；首个写入失败时不得继续写版本号造成迁移假象
    store.set('settings.enabledSources', enabledSources);
    store.set('settings.providerListVersion', 2);
  } catch (e) {
    // 配置读写失败只放弃本次迁移，isEnabled/health 继续走既有安全降级
  }
}

function isEnabled(id) {
  try {
    const configured =
      state.store && state.store.get('settings.enabledSources');
    // 主进程旧配置尚无该字段时采用 P1 新装默认；显式空数组则必须全部禁用
    return (Array.isArray(configured) ? configured : PROVIDER_IDS).includes(id);
  } catch (e) {
    return id === 'netease';
  }
}

function localSession(id) {
  if (id !== 'qq') return { known: false };
  const sessionState = read('qq').state;
  return {
    known: true,
    loggedIn: sessionState === 'logged_in',
    state: sessionState,
  };
}

function unavailableStatus(id, name, reason) {
  const status = {
    id,
    name: name || FALLBACK_NAMES[id] || id,
    available: false,
    reason,
    session: localSession(id),
  };
  if (state.lastErrorCode[id]) status.lastErrorCode = state.lastErrorCode[id];
  return status;
}

function statusOf(id) {
  const enabled = isEnabled(id);
  const adapter = loadAdapter(id);
  if (!adapter) {
    return unavailableStatus(id, null, enabled ? 'load_failed' : 'disabled');
  }
  let raw = null;
  try {
    raw = adapter.status();
  } catch (e) {
    raw = null;
  }
  // health() 必须同步返回：不能 await，但必须接管 rejected thenable，避免未处理拒绝
  if (!raw || typeof raw.then === 'function') {
    if (raw) Promise.resolve(raw).catch(() => {});
    return unavailableStatus(
      id,
      adapter.name,
      enabled ? 'status_unavailable' : 'disabled'
    );
  }
  const status = {
    id,
    name: raw.name || adapter.name || FALLBACK_NAMES[id] || id,
    available: enabled && !!raw.available,
    session: raw.session || localSession(id),
  };
  if (!enabled) status.reason = 'disabled';
  else if (raw.reason) status.reason = raw.reason;
  else if (!raw.available) status.reason = 'unavailable';
  if (state.lastErrorCode[id]) status.lastErrorCode = state.lastErrorCode[id];
  return status;
}

/** 同步、只读本地状态，禁止发起上游请求（GET /providers/health 与 provider:health 共用） */
function health() {
  return PROVIDER_IDS.map(id => statusOf(id));
}

function fail(code, message) {
  return {
    ok: false,
    error: {
      code,
      message:
        message ||
        ERROR_MESSAGES[code] ||
        ERROR_MESSAGES[ERROR_CODES.UPSTREAM_ERROR],
      retryable:
        code === ERROR_CODES.NETWORK_ERROR || code === ERROR_CODES.RATE_LIMITED,
    },
  };
}

function hasForbiddenParams(params) {
  if (!params || typeof params !== 'object') return false;
  return FORBIDDEN_PARAM_KEYS.some(key =>
    Object.prototype.hasOwnProperty.call(params, key)
  );
}

function isValidValue(rule, value) {
  switch (rule.type) {
    case PARAM_TYPES.STRING: {
      if (typeof value !== 'string') return false;
      const text = rule.trim ? value.trim() : value;
      return (
        (rule.minLength === undefined || text.length >= rule.minLength) &&
        (rule.maxLength === undefined || text.length <= rule.maxLength)
      );
    }
    case PARAM_TYPES.NUMBER:
      return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        (!rule.integer || Number.isInteger(value)) &&
        (rule.min === undefined || value >= rule.min) &&
        (rule.max === undefined || value <= rule.max)
      );
    case PARAM_TYPES.BOOLEAN:
      return typeof value === 'boolean';
    case PARAM_TYPES.STRING_ARRAY:
      return (
        Array.isArray(value) &&
        (rule.minItems === undefined || value.length >= rule.minItems) &&
        (rule.maxItems === undefined || value.length <= rule.maxItems) &&
        value.every(
          item =>
            typeof item === 'string' &&
            (rule.itemMinLength === undefined ||
              item.trim().length >= rule.itemMinLength)
        )
      );
    case PARAM_TYPES.STRING_OR_NUMBER:
      // id 类参数：字符串长度也设上限，防止渲染层塞入超长内容
      return (
        (typeof value === 'string' &&
          value.trim().length >= (rule.minLength || 0) &&
          value.length <= 128) ||
        (typeof value === 'number' && Number.isFinite(value))
      );
    default:
      return false;
  }
}

/** @returns {string|null} 不合法原因；null 表示通过 */
function validateParams(action, params) {
  const spec = ACTION_WHITELIST[action].params || {};
  const input = params === undefined || params === null ? {} : params;
  if (typeof input !== 'object' || Array.isArray(input))
    return 'params 必须是对象';
  for (const key of Object.keys(input)) {
    const rule = spec[key];
    if (!rule) return `不支持的参数：${key}`;
    if (input[key] === undefined) continue;
    if (!isValidValue(rule, input[key])) return `参数不合法：${key}`;
  }
  for (const key of Object.keys(spec)) {
    if (spec[key].required && input[key] === undefined) {
      return `缺少必需参数：${key}`;
    }
  }
  return null;
}

function normalizeParams(action, params) {
  const input = params === undefined || params === null ? {} : params;
  const output = { ...input };
  const spec = ACTION_WHITELIST[action].params || {};
  for (const key of Object.keys(spec)) {
    const rule = spec[key];
    if (output[key] === undefined && rule.default !== undefined) {
      output[key] = rule.default;
    }
    if (rule.trim && typeof output[key] === 'string') {
      output[key] = output[key].trim();
    }
  }
  return output;
}

/** 永不 throw：统一返回信封 {ok,data} / {ok:false,error}（02 §5.1 / §5.2） */
async function invoke(source, action, params) {
  // 非字符串值不得进入属性键、模板字符串或日志转换，避免畸形 IPC 载荷二次抛错
  if (typeof source !== 'string' || typeof action !== 'string') {
    return fail(ERROR_CODES.UNSUPPORTED, 'source/action 必须是字符串');
  }
  try {
    if (!PROVIDER_IDS.includes(source)) {
      return fail(
        ERROR_CODES.PROVIDER_UNAVAILABLE,
        `平台不在白名单内：${String(source)}`
      );
    }
    // 主进程不提供通用网络能力 → 一见到网络相关参数就在最外层拒绝（§5.1）
    if (hasForbiddenParams(params)) {
      return fail(
        ERROR_CODES.UNSUPPORTED,
        '不得通过 provider:invoke 透传网络参数（url/headers/cookie/referer）'
      );
    }
    if (!isEnabled(source)) {
      rememberError(source, ERROR_CODES.PROVIDER_UNAVAILABLE);
      return fail(ERROR_CODES.PROVIDER_UNAVAILABLE, `${source} 已被禁用`);
    }
    const providerStatus = statusOf(source);
    if (!providerStatus.available) {
      rememberError(source, ERROR_CODES.PROVIDER_UNAVAILABLE);
      return fail(ERROR_CODES.PROVIDER_UNAVAILABLE, `${source} 适配器不可用`);
    }
    const adapter = loadAdapter(source);
    const actions = Array.isArray(adapter.actions) ? adapter.actions : [];
    // 只有"全局白名单 ∩ 该平台声明支持"的 action 才放行
    if (!ACTION_WHITELIST[action] || !actions.includes(action)) {
      rememberError(source, ERROR_CODES.UNSUPPORTED);
      return fail(ERROR_CODES.UNSUPPORTED);
    }
    const invalid = validateParams(action, params);
    if (invalid) {
      rememberError(source, ERROR_CODES.UNSUPPORTED);
      return fail(ERROR_CODES.UNSUPPORTED, invalid);
    }

    const data = await adapter.invoke(action, normalizeParams(action, params));
    // 成功说明平台已恢复，清掉旧诊断，避免重登后仍永久显示 expired
    delete state.lastErrorCode[source];
    return { ok: true, data };
  } catch (e) {
    let code = ERROR_CODES.UPSTREAM_ERROR;
    try {
      const candidate = e && e.code;
      if (
        typeof candidate === 'string' &&
        Object.prototype.hasOwnProperty.call(ERROR_CODES, candidate)
      ) {
        code = candidate;
      }
    } catch (ignored) {
      // 适配器错误对象也可能有异常 getter，读取失败时保留固定错误码
    }
    rememberError(source, code);
    // 日志只使用已验证字符串与固定摘要，原始错误永不进 IPC 载荷
    console.error(
      `[provider] invoke failed source=${source} action=${action} code=${code} detail="adapter invoke error"`
    );
    if (source === 'qq' && action === 'track.playUrl') {
      console.error(
        `[provider] qq play diagnostic=${redact(
          String((e && e.message) || 'unknown')
        )}`
      );
    }
    return fail(code);
  }
}

/** 读取激活平台（electron-store 为权威源；无 store 时回落默认平台，避免阻塞启动） */
function active() {
  try {
    const value = state.store && state.store.get('providers.active');
    // 仅未知/损坏值回退默认；有效但 disabled/load_failed 的 active 原样保留且不回写
    return PROVIDER_IDS.includes(value) ? value : 'netease';
  } catch (e) {
    return 'netease';
  }
}

function setActive(id) {
  if (!PROVIDER_IDS.includes(id)) return false;
  try {
    if (!state.store) return false;
    state.store.set('providers.active', id);
    return true;
  } catch (e) {
    return false;
  }
}

function activate(id) {
  if (!PROVIDER_IDS.includes(id) || !isEnabled(id)) {
    return fail(ERROR_CODES.PROVIDER_UNAVAILABLE, '平台未启用或不在白名单内');
  }
  // activate 是提交动作而非只读预检；所有可用性检查通过后才允许写 active
  if (!statusOf(id).available) {
    return fail(ERROR_CODES.PROVIDER_UNAVAILABLE, `${id} 适配器不可用`);
  }
  if (!setActive(id)) {
    return fail(ERROR_CODES.PROVIDER_UNAVAILABLE, '激活平台写入失败');
  }
  return { ok: true, data: { activeSource: id } };
}

export const providerRegistry = {
  init(opts = {}) {
    state.store = opts.store || null;
    migrateProviderConfig(state.store);
    return providerRegistry;
  },
  health,
  invoke,
  active,
  setActive,
  activate,
};
