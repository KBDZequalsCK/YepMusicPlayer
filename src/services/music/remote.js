// 与 utils/Player.js、views/settings.vue 同款获取方式；web 模式下 electron 为 null
const electron =
  process.env.IS_ELECTRON === true ? window.require('electron') : null;
const ipcRenderer =
  process.env.IS_ELECTRON === true ? electron.ipcRenderer : null;

function unavailable(message = '平台功能仅在桌面端可用') {
  return {
    ok: false,
    error: { code: 'PROVIDER_UNAVAILABLE', message, retryable: false },
  };
}

export class ProviderError extends Error {
  constructor(error = {}) {
    super(error.message || error.code || 'PROVIDER_ERROR');
    this.name = 'ProviderError';
    this.code = error.code || 'UPSTREAM_ERROR';
    this.retryable = !!error.retryable;
  }
}

// 主进程保证信封永不 reject，但通道未注册/主进程异常时 ipcRenderer.invoke 自身会 reject，
// 这里统一兜成信封，renderer 侧不会出现 unhandled rejection（02 §5.1）。
async function invokeChannel(channel, payload) {
  if (!ipcRenderer) return unavailable();
  try {
    const res = await ipcRenderer.invoke(channel, payload);
    if (!res || typeof res !== 'object') {
      return unavailable('平台服务返回异常');
    }
    return res;
  } catch (e) {
    return unavailable('平台服务暂不可用');
  }
}

/**
 * 唯一业务调用入口（provider:invoke）。永不 reject，调用方按 res.ok / res.error.code 分支。
 * TODO(P1): error.retryable === true 时允许自动重试（≤2 次指数退避）；P0 无可重试场景，暂不实现。
 */
export function invokeProvider(source, action, params = {}) {
  return invokeChannel('provider:invoke', { source, action, params });
}

/** 只读探测（provider:health），同样不 reject */
export function invokeProviderHealth() {
  return invokeChannel('provider:health');
}

export function getProviderActive() {
  return invokeChannel('provider:active');
}

export function activateProvider(source) {
  return invokeChannel('provider:activate', { source });
}

/** 返回解绑函数；web/无 IPC 时安全退化为空操作。 */
export function onProviderSessionChanged(callback) {
  if (!ipcRenderer) return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on('provider:session-changed', listener);
  return () => ipcRenderer.removeListener('provider:session-changed', listener);
}

/** 按 error.code 抛业务错误，供页面 catch（02 §B.5 remote.js 职责） */
export async function invokeOrThrow(source, action, params = {}) {
  const res = await invokeProvider(source, action, params);
  if (!res.ok) throw new ProviderError(res.error);
  return res.data;
}
