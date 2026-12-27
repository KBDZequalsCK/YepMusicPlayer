import store from '@/store';
import router from '@/router';
import {
  activateProvider,
  getProviderActive,
  getProviderStatuses,
} from './index';

let busy = false;

function hasPlaybackQueue(player) {
  return !!(
    player.playing ||
    player._list?.length ||
    player._shuffledList?.length ||
    player._playNextList?.length ||
    player.isPersonalFM ||
    player.personalFMTrack?.id ||
    player._personalFMNextTrack?.id
  );
}

/** 唯一平台切换入口：只读预检与 confirm 均完成后，才允许清队列并提交 active。 */
export async function switchProvider(source) {
  if (busy) return { ok: false, reason: 'busy' };
  busy = true;
  let resetDone = false;
  try {
    const activeResult = await getProviderActive();
    const currentSource = activeResult.ok
      ? activeResult.data.activeSource
      : store.state.data.activeSource || 'netease';
    if (source === currentSource) {
      return { ok: true, noop: true, source };
    }

    const statuses = await getProviderStatuses();
    const target = statuses.find(status => status.id === source);
    if (!target?.available) {
      store.dispatch('showToast', '平台暂不可用，已停留在当前平台');
      return { ok: false, reason: 'unavailable' };
    }

    const player = store.state.player;
    if (hasPlaybackQueue(player)) {
      const confirmed = window.confirm(
        `切换到 ${target.name} 将暂停当前播放并清空播放队列，是否继续？`
      );
      if (!confirmed) return { ok: false, reason: 'cancelled' };
    }

    player.resetForSourceSwitch();
    resetDone = true;
    const activated = await activateProvider(source);
    if (!activated.ok) {
      store.dispatch('showToast', '切换失败，播放队列已清空');
      return { ok: false, reason: 'activate_failed', error: activated.error };
    }

    store.commit('updateData', { key: 'activeSource', value: source });
    // 各平台会话独立保留；仅目标平台明确需要登录时才进入扫码恢复流程。
    const needsLogin =
      source === 'qq' ? target.state !== 'logged_in' : !target.loggedIn;
    const expired = source === 'qq' && target.state === 'expired';
    let route = '/library';
    let message = `已切换到 ${target.name}`;
    if (needsLogin && source === 'qq') {
      route = expired
        ? '/login/qq?from=switch&reason=expired'
        : '/login/qq?from=switch';
      message = expired
        ? 'QQ音乐登录已过期，请重新扫码；原平台登录状态已保留'
        : 'QQ音乐与网易云音乐账号不互通，请扫码登录；原平台登录状态已保留';
    } else if (needsLogin) {
      route = '/login/account?from=switch';
      message =
        '网易云音乐与QQ音乐账号不互通，请扫码登录；原平台登录状态已保留';
    }
    router.push(route).catch(() => {});
    store.dispatch('showToast', message);
    return { ok: true, noop: false, source, route, needsLogin };
  } catch (error) {
    store.dispatch(
      'showToast',
      resetDone ? '切换失败，播放队列已清空' : '平台暂不可用，已停留在当前平台'
    );
    return { ok: false, reason: resetDone ? 'activate_failed' : 'unavailable' };
  } finally {
    busy = false;
  }
}
