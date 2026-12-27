/**
 * 渲染层平台门面。
 * - 权威源是主进程 providers.active；store.state.data.activeSource 只是 UI 镜像（02 §5.7）。
 *   P0 无切换入口、不做双写同步；TODO(P1): 启动时以主进程校正镜像，切换时回写。
 * - 门面不提供业务数据方法：source === 'netease' 时调用方继续走 @/api/*（P0 请求路径零改动）。
 */
import store from '@/store';
import { isAccountLoggedIn } from '@/utils/auth';
import { PROVIDER_META } from './capabilities';
import { invokeProviderHealth, onProviderSessionChanged } from './remote';

export {
  activateProvider,
  getProviderActive,
  invokeProvider,
  invokeProviderHealth,
} from './remote';
export {
  getEnabledSources,
  PROVIDER_META,
  supportsAction,
} from './capabilities';

/**
 * 合并 provider 原始状态与网易云渲染层登录态（02 §5.5 合并规则）：
 * UI 一律读这里的结果，不直接读 provider 原始 loggedIn 字段。
 */
function mergeStatus(status) {
  const session = status.session || {};
  const isQQ = status.id === 'qq';
  const loggedIn = isQQ
    ? session.known === true && session.state === 'logged_in'
    : session.known
    ? !!session.loggedIn
    : isAccountLoggedIn();
  return {
    id: status.id,
    name: status.name || status.id,
    available: !!status.available,
    reason: status.reason,
    loggedIn,
    state: isQQ && session.known === true ? session.state : undefined,
    lastErrorCode: status.lastErrorCode,
  };
}

/**
 * 读取全部平台状态。web 模式（无 IPC）或主进程通道异常时回退为"不可用"骨架，
 * 保证 yarn serve 不坏（02 §F.1）。
 */
export async function getProviderStatuses() {
  const res = await invokeProviderHealth();
  if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
    return res.data.map(mergeStatus);
  }
  return PROVIDER_META.map(meta =>
    mergeStatus({
      id: meta.id,
      name: meta.name,
      available: false,
      reason: 'unavailable',
      session: { known: false },
    })
  );
}

export function onProviderStatusChanged(callback) {
  return onProviderSessionChanged(payload => {
    if (!payload?.status) return;
    callback(
      mergeStatus({
        ...payload.status,
        id: payload.source || payload.status.id,
        reason: payload.reason || payload.status.reason,
      })
    );
  });
}

export async function getStatus(source) {
  const statuses = await getProviderStatuses();
  return statuses.find(s => s.id === source) ?? null;
}

export async function isProviderAvailable(source) {
  return !!(await getStatus(source))?.available;
}

// 老用户 localStorage 无该字段 → 回退 'netease'（默认激活平台仍是网易云，用户可见行为零变化）
export function getActiveSource(data) {
  return (data ?? store.state.data)?.activeSource ?? 'netease';
}

export function getProviderUser(source, data) {
  if (source !== 'qq') return null;
  return (data ?? store.state.data)?.providerUsers?.qq ?? null;
}

export function setProviderUser(source, user) {
  if (
    source !== 'qq' ||
    user === null ||
    typeof user !== 'object' ||
    Array.isArray(user)
  ) {
    return false;
  }
  // 仅持久化公开字段白名单，避免上游响应夹带的会话秘密进入 localStorage
  const publicUser = {
    userId: typeof user.userId === 'string' ? user.userId : '',
    uid: typeof user.uid === 'string' ? user.uid : '',
    source: 'qq',
    nickname: typeof user.nickname === 'string' ? user.nickname : '',
    avatarUrl: typeof user.avatarUrl === 'string' ? user.avatarUrl : '',
  };
  // QQ 公开资料有独立缓存，绝不复用网易云 user/liked 字段
  store.commit('updateData', {
    key: 'providerUsers',
    value: { ...store.state.data.providerUsers, qq: publicUser },
  });
  return true;
}

export function clearProviderUser(source) {
  if (source !== 'qq') return false;
  const current = store.state.data.providerUsers;
  if (!current || !Object.prototype.hasOwnProperty.call(current, 'qq')) {
    return true;
  }
  // 只删除 QQ 公开缓存；对象展开可保留其它平台 own __proto__/constructor 键
  const value = { ...current };
  delete value.qq;
  store.commit('updateData', { key: 'providerUsers', value });
  return true;
}
