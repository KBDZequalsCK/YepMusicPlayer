// import store, { state, dispatch, commit } from "@/store";
import { isAccountLoggedIn, isLooseLoggedIn } from '@/utils/auth';
import { likeATrack } from '@/api/track';
import { getPlaylistDetail } from '@/api/playlist';
import { getTrackDetail } from '@/api/track';
import {
  userPlaylist,
  userPlayHistory,
  userLikedSongsIDs,
  likedAlbums,
  likedArtists,
  likedMVs,
  cloudDisk,
  userAccount,
} from '@/api/user';
import { invokeProvider } from '@/services/music/remote';

function ncmResponseCode(res) {
  if (!res || typeof res !== 'object') return undefined;
  if (res.code !== undefined && res.code !== null) return Number(res.code);
  if (res.body && typeof res.body === 'object' && res.body.code !== undefined) {
    return Number(res.body.code);
  }
  return undefined;
}

function qqWriteErrorMessage(code) {
  switch (code) {
    case 'NOT_LOGGED_IN':
      return '请先登录 QQ音乐后再操作';
    case 'SESSION_EXPIRED':
      return 'QQ 登录已过期，请重新扫码登录';
    case 'RATE_LIMITED':
      return 'QQ 请求过于频繁，请稍后再试';
    case 'PROVIDER_UNAVAILABLE':
      return 'QQ 收藏功能仅在桌面端可用';
    default:
      return '操作失败，QQ 曲目可能无版权或暂不可用';
  }
}

// 按 store.state 隔离的喜欢写入序号：早于写操作或在写操作在途时发起的查询快照不得回滚该曲目状态
const likeWriteFences = new WeakMap();
function getLikeWriteFence(state) {
  let fence = likeWriteFences.get(state);
  if (!fence) {
    fence = { seq: 0, qq: new Map(), ncm: new Map() };
    likeWriteFences.set(state, fence);
  }
  return fence;
}

function hasSameMembers(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    return false;
  }
  const set = new Set(a);
  if (set.size !== a.length) return false;
  for (const item of b) {
    if (!set.has(item)) return false;
  }
  return true;
}

function mergeLikedWithLocalWrites({
  current,
  serverIds,
  checkedSet,
  lastWriteMap,
  startSeq,
}) {
  const localWins = new Map();
  for (const [id, seq] of lastWriteMap.entries()) {
    if (seq >= startSeq) localWins.set(id, current.includes(id));
  }
  const next = [];
  const seen = new Set();
  const add = id => {
    if (!seen.has(id)) {
      seen.add(id);
      next.push(id);
    }
  };
  for (const id of current) {
    if (!checkedSet || !checkedSet.has(id) || localWins.has(id)) {
      add(id);
    }
  }
  for (const id of serverIds) {
    if (localWins.has(id)) continue;
    if (!checkedSet || checkedSet.has(id)) add(id);
  }
  return next;
}

export default {
  showToast({ state, commit }, text) {
    if (state.toast.timer !== null) {
      clearTimeout(state.toast.timer);
      commit('updateToast', { show: false, text: '', timer: null });
    }
    commit('updateToast', {
      show: true,
      text,
      timer: setTimeout(() => {
        commit('updateToast', {
          show: false,
          text: state.toast.text,
          timer: null,
        });
      }, 3200),
    });
  },
  likeATrack({ state, commit, dispatch }, id) {
    if (!isAccountLoggedIn()) {
      dispatch('showToast', '此操作需要登录网易云账号');
      return Promise.resolve({ ok: false });
    }
    if (id === undefined || id === null || id === '') {
      return Promise.resolve({ ok: false });
    }
    const like = !state.liked.songs.includes(id);
    const fence = getLikeWriteFence(state);
    const mySeq = ++fence.seq;
    fence.ncm.set(id, mySeq);
    return likeATrack({ id, like })
      .then(result => {
        if (fence.ncm.get(id) !== mySeq) {
          return { ok: false, stale: true };
        }
        if (ncmResponseCode(result) !== 200) {
          dispatch('showToast', '操作失败，专辑下架或版权锁定');
          return { ok: false };
        }
        const currentSongs = Array.isArray(state.liked.songs)
          ? state.liked.songs
          : [];
        const nextSongs = like
          ? [...new Set([...currentSongs, id])]
          : currentSongs.filter(d => d !== id);
        if (!hasSameMembers(nextSongs, currentSongs)) {
          commit('updateLikedXXX', {
            name: 'songs',
            data: nextSongs,
          });
        }
        if (state.data && state.data.likedSongPlaylistID) {
          Promise.resolve(dispatch('fetchLikedSongsWithDetails')).catch(
            () => {}
          );
        }
        return { ok: true, data: { like } };
      })
      .catch(() => {
        dispatch('showToast', '操作失败，专辑下架或版权锁定');
        return { ok: false };
      });
  },
  async likeQQTrack({ state, commit, dispatch }, trackOrId) {
    const rawId =
      trackOrId && typeof trackOrId === 'object' ? trackOrId.id : trackOrId;
    const id =
      rawId === undefined || rawId === null ? '' : String(rawId).trim();
    if (!id) {
      dispatch('showToast', '未找到对应的 QQ 曲目');
      return { ok: false };
    }
    const current = Array.isArray(state.liked.qqSongs)
      ? state.liked.qqSongs
      : [];
    const like = !current.includes(id);
    const fence = getLikeWriteFence(state);
    const mySeq = ++fence.seq;
    fence.qq.set(id, mySeq);
    try {
      const res = await invokeProvider('qq', 'track.like', { id, like });
      if (fence.qq.get(id) !== mySeq) return { ok: false, stale: true };
      if (res && res.ok) {
        const next = like
          ? [...new Set([...current, id])]
          : current.filter(item => item !== id);
        if (!hasSameMembers(next, current)) {
          commit('updateLikedXXX', { name: 'qqSongs', data: next });
        }
        dispatch(
          'showToast',
          like ? '已添加到我喜欢的音乐' : '已从喜欢的音乐中删除'
        );
        return res;
      }
      const code = (res && res.error && res.error.code) || 'UPSTREAM_ERROR';
      dispatch('showToast', qqWriteErrorMessage(code));
      return res || { ok: false };
    } catch (error) {
      dispatch('showToast', qqWriteErrorMessage('UPSTREAM_ERROR'));
      return { ok: false };
    }
  },
  async checkQQLikedTracks({ state, commit }, ids) {
    if (!Array.isArray(ids)) return { ok: false };
    const uniqueIds = [
      ...new Set(
        ids
          .filter(item => typeof item === 'string' && item.trim())
          .map(item => item.trim())
      ),
    ].slice(0, 100);
    if (!uniqueIds.length) return { ok: true, data: { likedIds: [] } };
    const fence = getLikeWriteFence(state);
    const startSeq = fence.seq;
    try {
      const res = await invokeProvider('qq', 'track.likeStatus', {
        ids: uniqueIds,
      });
      if (res && res.ok) {
        const likedIds = (
          res.data && Array.isArray(res.data.likedIds) ? res.data.likedIds : []
        ).filter(item => typeof item === 'string');
        const current = Array.isArray(state.liked.qqSongs)
          ? state.liked.qqSongs
          : [];
        const next = mergeLikedWithLocalWrites({
          current,
          serverIds: likedIds,
          checkedSet: new Set(uniqueIds),
          lastWriteMap: fence.qq,
          startSeq,
        });
        if (!hasSameMembers(next, current)) {
          commit('updateLikedXXX', {
            name: 'qqSongs',
            data: next,
          });
        }
        return res;
      }
      const code = res && res.error && res.error.code;
      if (code === 'NOT_LOGGED_IN') {
        const current = Array.isArray(state.liked.qqSongs)
          ? state.liked.qqSongs
          : [];
        if (current.length) {
          commit('updateLikedXXX', { name: 'qqSongs', data: [] });
        }
      }
      return res || { ok: false };
    } catch (error) {
      return { ok: false };
    }
  },
  toggleTrackLike({ dispatch }, trackOrId) {
    if (
      trackOrId &&
      typeof trackOrId === 'object' &&
      trackOrId.source === 'qq'
    ) {
      return dispatch('likeQQTrack', trackOrId);
    }
    const id =
      trackOrId && typeof trackOrId === 'object' ? trackOrId.id : trackOrId;
    return dispatch('likeATrack', id);
  },
  likeCurrentTrack({ state, dispatch }) {
    const track = state.player && state.player.currentTrack;
    if (!track || !track.id) return Promise.resolve({ ok: false });
    return dispatch('toggleTrackLike', track);
  },
  openAddTrackToPlaylist({ commit, dispatch }, trackOrId) {
    if (
      trackOrId &&
      typeof trackOrId === 'object' &&
      trackOrId.source === 'qq'
    ) {
      const id = String(trackOrId.id || '').trim();
      if (!id) return false;
      commit('updateModal', {
        modalName: 'addQQTrackToPlaylistModal',
        key: 'selectedTrackID',
        value: id,
      });
      commit('updateModal', {
        modalName: 'addQQTrackToPlaylistModal',
        key: 'show',
        value: true,
      });
      return true;
    }
    const id =
      trackOrId && typeof trackOrId === 'object' ? trackOrId.id : trackOrId;
    if (id === undefined || id === null || id === '') return false;
    if (!isAccountLoggedIn()) {
      dispatch('showToast', '此操作需要登录网易云账号');
      return false;
    }
    Promise.resolve(dispatch('fetchLikedPlaylist')).catch(() => {});
    commit('updateModal', {
      modalName: 'addTrackToPlaylistModal',
      key: 'selectedTrackID',
      value: id,
    });
    commit('updateModal', {
      modalName: 'addTrackToPlaylistModal',
      key: 'show',
      value: true,
    });
    return true;
  },
  fetchLikedSongs: ({ state, commit }) => {
    if (!isLooseLoggedIn() || !isAccountLoggedIn()) return;
    const fence = getLikeWriteFence(state);
    const startSeq = fence.seq;
    return userLikedSongsIDs(state.data.user?.userId)
      .then(result => {
        if (!result || !Array.isArray(result.ids)) return;
        const current = Array.isArray(state.liked.songs)
          ? state.liked.songs
          : [];
        const next = mergeLikedWithLocalWrites({
          current,
          serverIds: result.ids,
          checkedSet: null,
          lastWriteMap: fence.ncm,
          startSeq,
        });
        if (!hasSameMembers(next, current)) {
          commit('updateLikedXXX', {
            name: 'songs',
            data: next,
          });
        }
      })
      .catch(() => {});
  },
  fetchLikedSongsWithDetails: ({ state, commit }) => {
    return getPlaylistDetail(state.data.likedSongPlaylistID, true).then(
      result => {
        if (result.playlist?.trackIds?.length === 0) {
          return new Promise(resolve => {
            resolve();
          });
        }
        return getTrackDetail(
          result.playlist.trackIds
            .slice(0, 12)
            .map(t => t.id)
            .join(',')
        ).then(result => {
          commit('updateLikedXXX', {
            name: 'songsWithDetails',
            data: result.songs,
          });
        });
      }
    );
  },
  fetchLikedPlaylist: ({ state, commit }, forceRefresh = false) => {
    if (!isLooseLoggedIn()) return;
    if (isAccountLoggedIn()) {
      const params = {
        uid: state.data.user?.userId,
        limit: 2000, // 最多只加载2000个歌单（等有用户反馈问题再修）
      };
      if (forceRefresh) params.timestamp = new Date().getTime();
      return userPlaylist(params).then(result => {
        if (result.playlist) {
          commit('updateLikedXXX', {
            name: 'playlists',
            data: result.playlist,
          });
          // 更新用户”喜欢的歌曲“歌单ID
          commit('updateData', {
            key: 'likedSongPlaylistID',
            value: result.playlist[0].id,
          });
        }
      });
    } else {
      // TODO:搜索ID登录的用户
    }
  },
  fetchLikedAlbums: ({ commit }) => {
    if (!isAccountLoggedIn()) return;
    return likedAlbums({ limit: 2000 }).then(result => {
      if (result.data) {
        commit('updateLikedXXX', {
          name: 'albums',
          data: result.data,
        });
      }
    });
  },
  fetchLikedArtists: ({ commit }) => {
    if (!isAccountLoggedIn()) return;
    return likedArtists({ limit: 2000 }).then(result => {
      if (result.data) {
        commit('updateLikedXXX', {
          name: 'artists',
          data: result.data,
        });
      }
    });
  },
  fetchLikedMVs: ({ commit }) => {
    if (!isAccountLoggedIn()) return;
    return likedMVs({ limit: 1000 }).then(result => {
      if (result.data) {
        commit('updateLikedXXX', {
          name: 'mvs',
          data: result.data,
        });
      }
    });
  },
  fetchCloudDisk: ({ commit }) => {
    if (!isAccountLoggedIn()) return;
    // FIXME: #1242
    return cloudDisk({ limit: 1000 }).then(result => {
      if (result.data) {
        commit('updateLikedXXX', {
          name: 'cloudDisk',
          data: result.data,
        });
      }
    });
  },
  fetchPlayHistory: ({ state, commit }) => {
    if (!isAccountLoggedIn()) return;
    return Promise.all([
      userPlayHistory({ uid: state.data.user?.userId, type: 0 }),
      userPlayHistory({ uid: state.data.user?.userId, type: 1 }),
    ]).then(result => {
      const data = {};
      const dataType = { 0: 'allData', 1: 'weekData' };
      if (result[0] && result[1]) {
        for (let i = 0; i < result.length; i++) {
          const songData = result[i][dataType[i]].map(item => {
            const song = item.song;
            song.playCount = item.playCount;
            return song;
          });
          data[[dataType[i]]] = songData;
        }
        commit('updateLikedXXX', {
          name: 'playHistory',
          data: data,
        });
      }
    });
  },
  fetchUserProfile: ({ commit }) => {
    if (!isAccountLoggedIn()) return;
    return userAccount().then(result => {
      if (result.code === 200) {
        commit('updateData', { key: 'user', value: result.profile });
      }
    });
  },
};
