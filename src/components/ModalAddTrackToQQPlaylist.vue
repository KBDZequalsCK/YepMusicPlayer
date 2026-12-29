<template>
  <Modal
    class="add-qq-track-to-playlist-modal"
    :show="show"
    :close="close"
    :show-footer="false"
    title="添加到歌单"
    width="25vw"
  >
    <template slot="default">
      <div v-if="loading" class="status">加载中...</div>
      <div v-else-if="errorText" class="status">
        <div class="status-text">{{ errorText }}</div>
        <button v-if="needLogin" class="action-btn" @click="goLogin">
          去扫码登录
        </button>
        <button v-else class="action-btn" @click="loadPlaylists">重试</button>
      </div>
      <div v-else-if="playlists.length === 0" class="status">
        暂无可添加的自建歌单
      </div>
      <template v-else>
        <div
          v-for="playlist in playlists"
          :key="playlist.dirId || playlist.id"
          class="playlist"
          :class="{ disabled: addingPlaylistId !== null }"
          @click="addTrackToPlaylist(playlist.id)"
        >
          <AppImage
            :src="playlist.coverImgUrl"
            :size="0"
            source="qq"
            fallback="cover"
          />
          <div class="info">
            <div class="title">{{ playlist.name }}</div>
            <div class="track-count">{{ playlist.trackCount || 0 }} 首</div>
          </div>
          <div v-if="addingPlaylistId === playlist.id" class="saving">
            添加中...
          </div>
        </div>
      </template>
    </template>
  </Modal>
</template>

<script>
import { mapActions, mapMutations, mapState } from 'vuex';
import Modal from '@/components/Modal.vue';
import AppImage from '@/components/AppImage.vue';
import { invokeProvider } from '@/services/music';

function errorMessageFor(code, fallback) {
  switch (code) {
    case 'NOT_LOGGED_IN':
      return '请先登录 QQ音乐后再收藏到歌单';
    case 'SESSION_EXPIRED':
      return 'QQ 登录已过期，请重新扫码登录';
    case 'PROVIDER_UNAVAILABLE':
      return 'QQ 歌单收藏功能仅在桌面端可用';
    case 'RATE_LIMITED':
      return 'QQ 请求过于频繁，请稍后重试';
    default:
      return fallback || '操作失败，请稍后重试';
  }
}

export default {
  name: 'ModalAddTrackToQQPlaylist',
  components: {
    Modal,
    AppImage,
  },
  data() {
    return {
      loading: false,
      playlists: [],
      errorCode: '',
      errorText: '',
      addingPlaylistId: null,
      generation: 0,
    };
  },
  computed: {
    ...mapState(['modals']),
    show: {
      get() {
        return this.modals.addQQTrackToPlaylistModal.show;
      },
      set(value) {
        this.updateModal({
          modalName: 'addQQTrackToPlaylistModal',
          key: 'show',
          value,
        });
        this.$store.commit('enableScrolling', !value);
      },
    },
    selectedTrackID() {
      return String(
        this.modals.addQQTrackToPlaylistModal.selectedTrackID || ''
      ).trim();
    },
    needLogin() {
      return (
        this.errorCode === 'NOT_LOGGED_IN' ||
        this.errorCode === 'SESSION_EXPIRED'
      );
    },
  },
  watch: {
    show(value) {
      if (value) {
        this.loadPlaylists();
      } else {
        this.generation += 1;
        this.addingPlaylistId = null;
      }
    },
  },
  methods: {
    ...mapMutations(['updateModal']),
    ...mapActions(['showToast']),
    close() {
      this.show = false;
    },
    async loadPlaylists() {
      const gen = this.generation + 1;
      this.generation = gen;
      this.loading = true;
      this.errorCode = '';
      this.errorText = '';
      this.playlists = [];
      let res;
      try {
        res = await invokeProvider('qq', 'playlist.writable', {});
      } catch (error) {
        res = { ok: false, error: { code: 'UPSTREAM_ERROR' } };
      }
      if (gen !== this.generation) return false;
      this.loading = false;
      if (res && res.ok) {
        this.playlists = Array.isArray(res.data) ? res.data : [];
        return true;
      }
      const code = (res && res.error && res.error.code) || 'UPSTREAM_ERROR';
      this.errorCode = code;
      this.errorText = errorMessageFor(
        code,
        code === 'UPSTREAM_ERROR' ? '歌单加载失败，请稍后重试' : ''
      );
      return false;
    },
    async addTrackToPlaylist(playlistID) {
      if (
        this.addingPlaylistId !== null ||
        playlistID === undefined ||
        playlistID === null ||
        !this.selectedTrackID
      ) {
        return false;
      }
      this.addingPlaylistId = playlistID;
      let res;
      try {
        res = await invokeProvider('qq', 'playlist.addTrack', {
          playlistId: String(playlistID),
          id: String(this.selectedTrackID),
        });
      } catch (error) {
        res = { ok: false, error: { code: 'UPSTREAM_ERROR' } };
      }
      this.addingPlaylistId = null;
      if (res && res.ok) {
        this.show = false;
        this.showToast('已添加到歌单');
        return true;
      }
      const code = (res && res.error && res.error.code) || 'UPSTREAM_ERROR';
      const text = errorMessageFor(code, '添加到歌单失败，请稍后重试');
      if (code === 'NOT_LOGGED_IN' || code === 'SESSION_EXPIRED') {
        this.errorCode = code;
        this.errorText = text;
      }
      this.showToast(text);
      return false;
    },
    goLogin() {
      const query =
        this.errorCode === 'SESSION_EXPIRED' ? { reason: 'expired' } : {};
      this.show = false;
      if (this.$router && typeof this.$router.push === 'function') {
        this.$router.push({ path: '/login/qq', query });
      }
    },
  },
};
</script>

<style lang="scss" scoped>
.status {
  padding: 32px 12px;
  text-align: center;
  font-size: 14px;
  opacity: 0.85;

  .status-text {
    margin-bottom: 16px;
    opacity: 0.75;
  }

  .action-btn {
    padding: 8px 20px;
    border-radius: 8px;
    background: var(--color-primary);
    color: #ffffff;
    font-size: 14px;
    cursor: pointer;
  }
}

.playlist {
  display: flex;
  align-items: center;
  padding: 6px;
  border-radius: 8px;
  cursor: pointer;

  &:hover {
    background: var(--color-secondary-bg-for-transparent);
  }

  &.disabled {
    opacity: 0.6;
    cursor: default;
  }

  img {
    border-radius: 8px;
    height: 42px;
    width: 42px;
    margin-right: 12px;
    border: 1px solid rgba(0, 0, 0, 0.04);
    object-fit: cover;
  }

  .info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  .title {
    font-size: 16px;
    font-weight: 500;
    color: var(--color-text);
    padding-right: 16px;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 1;
    overflow: hidden;
    word-break: break-all;
  }

  .track-count {
    margin-top: 2px;
    font-size: 13px;
    opacity: 0.68;
    color: var(--color-text);
  }

  .saving {
    font-size: 12px;
    opacity: 0.68;
    margin-right: 8px;
  }
}
</style>
