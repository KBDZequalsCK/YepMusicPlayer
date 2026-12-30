<template>
  <div v-show="show" ref="library">
    <h1 v-if="!isQQ">
      <AppImage
        class="avatar"
        :src="data.user.avatarUrl"
        :size="512"
        fallback="avatar"
        :lazy="false"
      />{{ data.user.nickname }}{{ $t('library.sLibrary') }}
    </h1>
    <div v-if="!isQQ" class="section-one">
      <div class="liked-songs" @click="goToLikedSongsList">
        <div class="top">
          <p>
            <span
              v-for="(line, index) in pickedLyric"
              v-show="line !== ''"
              :key="`${line}${index}`"
              >{{ line }}<br
            /></span>
          </p>
        </div>
        <div class="bottom">
          <div class="titles">
            <div class="title">{{ $t('library.likedSongs') }}</div>
            <div class="sub-title">
              {{ liked.songs.length }} {{ $t('common.songs') }}
            </div>
          </div>
          <button @click.stop="openPlayModeTabMenu">
            <svg-icon icon-class="play" />
          </button>
        </div>
      </div>
      <div class="songs">
        <TrackList
          :id="liked.playlists.length > 0 ? liked.playlists[0].id : 0"
          :tracks="liked.songsWithDetails"
          :column-number="3"
          type="tracklist"
          dbclick-track-func="playPlaylistByID"
        />
      </div>
    </div>

    <div v-if="!isQQ" class="section-two">
      <div class="tabs-row">
        <div class="tabs">
          <div
            class="tab dropdown"
            :class="{ active: currentTab === 'playlists' }"
            @click="updateCurrentTab('playlists')"
          >
            <span class="text">{{
              {
                all: $t('contextMenu.allPlaylists'),
                mine: $t('contextMenu.minePlaylists'),
                liked: $t('contextMenu.likedPlaylists'),
              }[playlistFilter]
            }}</span>
            <span class="icon" @click.stop="openPlaylistTabMenu"
              ><svg-icon icon-class="dropdown"
            /></span>
          </div>
          <div
            class="tab"
            :class="{ active: currentTab === 'albums' }"
            @click="updateCurrentTab('albums')"
          >
            {{ $t('library.albums') }}
          </div>
          <div
            class="tab"
            :class="{ active: currentTab === 'artists' }"
            @click="updateCurrentTab('artists')"
          >
            {{ $t('library.artists') }}
          </div>
          <div
            class="tab"
            :class="{ active: currentTab === 'mvs' }"
            @click="updateCurrentTab('mvs')"
          >
            {{ $t('library.mvs') }}
          </div>
          <div
            class="tab"
            :class="{ active: currentTab === 'cloudDisk' }"
            @click="updateCurrentTab('cloudDisk')"
          >
            {{ $t('library.cloudDisk') }}
          </div>
          <div
            class="tab"
            :class="{ active: currentTab === 'playHistory' }"
            @click="updateCurrentTab('playHistory')"
          >
            {{ $t('library.playHistory.title') }}
          </div>
        </div>
        <button
          v-show="currentTab === 'playlists'"
          class="tab-button"
          @click="openAddPlaylistModal"
          ><svg-icon icon-class="plus" />{{ $t('library.newPlayList') }}
        </button>
        <button
          v-show="currentTab === 'cloudDisk'"
          class="tab-button"
          @click="selectUploadFiles"
          ><svg-icon icon-class="arrow-up-alt" />{{ $t('library.uploadSongs') }}
        </button>
      </div>

      <div v-show="currentTab === 'playlists'">
        <div v-if="liked.playlists.length > 1">
          <CoverRow
            :items="filterPlaylists"
            type="playlist"
            sub-text="creator"
            :show-play-button="true"
          />
        </div>
      </div>

      <div v-show="currentTab === 'albums'">
        <CoverRow
          :items="liked.albums"
          type="album"
          sub-text="artist"
          :show-play-button="true"
        />
      </div>

      <div v-show="currentTab === 'artists'">
        <CoverRow
          :items="liked.artists"
          type="artist"
          :show-play-button="true"
        />
      </div>

      <div v-show="currentTab === 'mvs'">
        <MvRow :mvs="liked.mvs" />
      </div>

      <div v-show="currentTab === 'cloudDisk'">
        <TrackList
          :id="-8"
          :tracks="liked.cloudDisk"
          :column-number="3"
          type="cloudDisk"
          dbclick-track-func="playCloudDisk"
          :extra-context-menu-item="['removeTrackFromCloudDisk']"
        />
      </div>

      <div v-show="currentTab === 'playHistory'">
        <button
          :class="{
            'playHistory-button': true,
            'playHistory-button--selected': playHistoryMode === 'week',
          }"
          @click="playHistoryMode = 'week'"
        >
          {{ $t('library.playHistory.week') }}
        </button>
        <button
          :class="{
            'playHistory-button': true,
            'playHistory-button--selected': playHistoryMode === 'all',
          }"
          @click="playHistoryMode = 'all'"
        >
          {{ $t('library.playHistory.all') }}
        </button>
        <TrackList
          :tracks="playHistoryList"
          :column-number="1"
          type="tracklist"
        />
      </div>
    </div>

    <input
      v-if="!isQQ"
      ref="cloudDiskUploadInput"
      type="file"
      style="display: none"
      @change="uploadSongToCloudDisk"
    />

    <ContextMenu v-if="!isQQ" ref="playlistTabMenu">
      <div class="item" @click="changePlaylistFilter('all')">{{
        $t('contextMenu.allPlaylists')
      }}</div>
      <hr />
      <div class="item" @click="changePlaylistFilter('mine')">{{
        $t('contextMenu.minePlaylists')
      }}</div>
      <div class="item" @click="changePlaylistFilter('liked')">{{
        $t('contextMenu.likedPlaylists')
      }}</div>
    </ContextMenu>

    <ContextMenu v-if="!isQQ" ref="playModeTabMenu">
      <div class="item" @click="playLikedSongs">{{
        $t('library.likedSongs')
      }}</div>
      <hr />
      <div class="item" @click="playIntelligenceList">{{
        $t('contextMenu.cardiacMode')
      }}</div>
    </ContextMenu>

    <div v-if="isQQ" class="qq-library">
      <h1>
        <AppImage
          class="avatar"
          :src="qqUser.avatarUrl || ''"
          :size="0"
          source="qq"
          fallback="avatar"
          :lazy="false"
        />{{ qqUser.nickname || 'QQ音乐用户' }}
        <button
          type="button"
          class="tab-button qq-create-playlist"
          :disabled="qqCreating"
          @click="openQQCreatePlaylist"
        >
          <svg-icon icon-class="plus" />
          {{ qqCreating ? '创建中...' : $t('library.newPlayList') }}
        </button>
      </h1>
      <div v-if="qqProfileError" class="qq-profile-status">
        <span>{{ qqProfileError }}</span>
        <button type="button" @click="scheduleLoad">重试</button>
      </div>
      <div v-if="qqError" class="qq-status">
        <div>{{ qqError }}</div>
        <router-link v-if="qqExpired" to="/login/qq?reason=expired"
          >重新扫码登录</router-link
        >
        <button v-else type="button" @click="scheduleLoad">重试</button>
      </div>
      <ReadOnlyPlaylistGrid
        v-else
        :playlists="qqPlaylists"
        :loading="qqLoading"
      />
      <ModalPlaylistInfo
        :show="qqPlaylistModal.show"
        title="新建歌单"
        confirm-text="创建"
        :initial-name="qqPlaylistModal.name"
        :initial-desc="qqPlaylistModal.desc"
        :saving="qqPlaylistModal.saving"
        :error-text="qqPlaylistModal.error"
        @close="closeQQPlaylistModal"
        @submit="submitQQCreatePlaylist"
      />
    </div>
  </div>
</template>

<script>
import { mapActions, mapMutations, mapState } from 'vuex';
import { randomNum, dailyTask } from '@/utils/common';
import { isAccountLoggedIn } from '@/utils/auth';
import { uploadSong } from '@/api/user';
import { getLyric } from '@/api/track';
import NProgress from 'nprogress';
import locale from '@/locale';
import {
  getProviderUser,
  invokeProvider,
  setProviderUser,
} from '@/services/music';

import ContextMenu from '@/components/ContextMenu.vue';
import ModalPlaylistInfo from '@/components/ModalPlaylistInfo.vue';
import TrackList from '@/components/TrackList.vue';
import CoverRow from '@/components/CoverRow.vue';
import SvgIcon from '@/components/SvgIcon.vue';
import MvRow from '@/components/MvRow.vue';
import AppImage from '@/components/AppImage.vue';
import ReadOnlyPlaylistGrid from '@/components/ReadOnlyPlaylistGrid.vue';

/**
 * Pick the lyric part from a string formed in `[timecode] lyric`.
 *
 * @param {string} rawLyric The raw lyric string formed in `[timecode] lyric`
 * @returns {string} The lyric part
 */
function extractLyricPart(rawLyric) {
  return rawLyric.split(']').pop().trim();
}

const QQ_ERROR_MESSAGES = {
  SESSION_EXPIRED: '登录已过期，请重新扫码',
  NOT_LOGGED_IN: '请先登录 QQ音乐',
  PROVIDER_UNAVAILABLE: 'QQ音乐暂不可用',
  RATE_LIMITED: '请求过于频繁，请稍后再试',
  PARSE_ERROR: '平台接口可能已变更，请稍后再试',
  UPSTREAM_ERROR: '平台服务异常，请稍后再试',
  NETWORK_ERROR: '网络异常，请稍后再试',
  CAPTCHA_REQUIRED: '该平台暂不支持验证码流程，请稍后再试',
  UNSUPPORTED: 'QQ音乐暂不支持该操作',
};

function isQQPlaylist(value) {
  return (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.uid === 'string' &&
    value.uid.length > 0 &&
    value.source === 'qq'
  );
}

export default {
  name: 'Library',
  components: {
    SvgIcon,
    CoverRow,
    TrackList,
    MvRow,
    AppImage,
    ContextMenu,
    ReadOnlyPlaylistGrid,
    ModalPlaylistInfo,
  },
  data() {
    return {
      show: false,
      likedSongs: [],
      lyric: undefined,
      currentTab: 'playlists',
      playHistoryMode: 'week',
      generation: 0,
      lifecycleActive: true,
      qqPlaylists: [],
      qqLoading: false,
      lastQQPlaylistsAt: 0,
      qqError: '',
      qqExpired: false,
      qqProfileError: '',
      qqPlaylistModal: {
        show: false,
        name: '',
        desc: '',
        saving: false,
        error: '',
      },
      qqCreating: false,
    };
  },
  computed: {
    ...mapState(['data', 'liked']),
    isQQ() {
      return this.data.activeSource === 'qq';
    },
    qqUser() {
      return getProviderUser('qq') || {};
    },
    /**
     * @returns {string[]}
     */
    pickedLyric() {
      /** @type {string?} */
      const lyric = this.lyric;

      // Returns [] if we got no lyrics.
      if (!lyric) return [];

      const lyricLine = lyric
        .split('\n')
        .filter(line => !line.includes('作词') && !line.includes('作曲'));

      // Pick 3 or fewer lyrics based on the lyric lines.
      const lyricsToPick = Math.min(lyricLine.length, 3);

      // The upperBound of the lyric line to pick
      const randomUpperBound = lyricLine.length - lyricsToPick;
      const startLyricLineIndex = randomNum(0, randomUpperBound - 1);

      // Pick lyric lines to render.
      return lyricLine
        .slice(startLyricLineIndex, startLyricLineIndex + lyricsToPick)
        .map(extractLyricPart);
    },
    playlistFilter() {
      return this.data.libraryPlaylistFilter || 'all';
    },
    filterPlaylists() {
      const playlists = this.liked.playlists.slice(1);
      const userId = this.data.user.userId;
      if (this.playlistFilter === 'mine') {
        return playlists.filter(p => p.creator.userId === userId);
      } else if (this.playlistFilter === 'liked') {
        return playlists.filter(p => p.creator.userId !== userId);
      }
      return playlists;
    },
    playHistoryList() {
      if (this.show && this.playHistoryMode === 'week') {
        return this.liked.playHistory.weekData;
      }
      if (this.show && this.playHistoryMode === 'all') {
        return this.liked.playHistory.allData;
      }
      return [];
    },
  },
  watch: {
    isQQ() {
      // 平台变化立即使旧请求失效；离场时仅记录，activated 再恢复当前平台加载
      this.generation += 1;
      this.resetQQ();
      if (!this.lifecycleActive) return;
      if (this.isQQ) this.scheduleLoad();
      else this.loadData();
    },
  },
  created() {
    if (this.isQQ) {
      this.scheduleLoad();
      return;
    }
    setTimeout(() => {
      if (!this.show && !this.isQQ && this.lifecycleActive) NProgress.start();
    }, 1000);
    this.loadData();
  },
  activated() {
    this.lifecycleActive = true;
    this.$parent.$refs.scrollbar.restorePosition();
    if (this.isQQ) {
      this.ensureQQData();
      return;
    }
    this.loadData();
    dailyTask();
  },
  deactivated() {
    this.lifecycleActive = false;
    this.generation += 1;
  },
  beforeDestroy() {
    this.lifecycleActive = false;
    this.generation += 1;
  },
  methods: {
    ...mapActions(['showToast']),
    ...mapMutations(['updateModal', 'updateData']),
    isCurrentQQ(generation) {
      return (
        this.lifecycleActive && this.isQQ && generation === this.generation
      );
    },
    scheduleLoad() {
      const generation = ++this.generation;
      // 每次调度都作废旧回调；最新 nextTick 只启动一组 profile/list
      this.$nextTick(() => {
        if (!this.isCurrentQQ(generation)) return;
        this.loadQQ(generation);
      });
    },
    resetQQ() {
      this.qqPlaylists = [];
      this.lastQQPlaylistsAt = 0;
      this.qqLoading = false;
      this.qqError = '';
      this.qqExpired = false;
      this.qqProfileError = '';
    },
    ensureQQData() {
      if (
        this.qqPlaylists.length > 0 &&
        this.lastQQPlaylistsAt > 0 &&
        Date.now() - this.lastQQPlaylistsAt < 30000 &&
        !this.qqError
      ) {
        this.show = true;
        this.qqLoading = false;
        NProgress.done();
        return;
      }
      this.scheduleLoad();
    },
    loadQQ(generation) {
      this.qqError = '';
      this.qqExpired = false;
      this.qqProfileError = '';
      this.show = true;
      this.qqLoading = true;
      NProgress.done();
      this.loadQQProfile(generation);
      this.loadQQPlaylists(generation);
    },
    async loadQQProfile(generation) {
      let response = null;
      try {
        response = await invokeProvider('qq', 'user.profile', {});
      } catch (e) {
        response = null;
      }
      if (!this.isCurrentQQ(generation)) return;
      if (response?.error?.code === 'SESSION_EXPIRED') {
        this.expireQQ(generation);
        return;
      }
      if (response?.ok && response.data) {
        try {
          if (setProviderUser('qq', response.data)) {
            this.qqProfileError = '';
            return;
          }
        } catch (e) {
          // 公开资料写失败只保留缓存/占位，不影响已登录状态与歌单
        }
      }
      this.qqProfileError = '公开资料未更新，请点击重试';
    },
    async loadQQPlaylists(generation) {
      let response = null;
      try {
        response = await invokeProvider('qq', 'playlist.list', { limit: 50 });
      } catch (e) {
        response = null;
      }
      if (!this.isCurrentQQ(generation)) return;
      if (response?.error?.code === 'SESSION_EXPIRED') {
        this.expireQQ(generation);
        return;
      }
      const playlists = response?.data;
      if (
        !response?.ok ||
        !Array.isArray(playlists) ||
        !playlists.every(isQQPlaylist)
      ) {
        this.showQQError(response?.ok ? 'PARSE_ERROR' : response?.error?.code);
        return;
      }
      this.qqPlaylists = playlists;
      this.lastQQPlaylistsAt = Date.now();
      this.qqLoading = false;
      NProgress.done();
    },
    showQQError(code) {
      this.qqPlaylists = [];
      this.qqLoading = false;
      this.qqError = QQ_ERROR_MESSAGES[code] || '歌单加载失败，请稍后重试';
      NProgress.done();
    },
    expireQQ(generation) {
      if (!this.isCurrentQQ(generation)) return;
      // 任一请求失效即作废旧组响应，不清公开资料、不回退 netease
      this.generation += 1;
      this.qqPlaylists = [];
      this.qqLoading = false;
      this.qqError = QQ_ERROR_MESSAGES.SESSION_EXPIRED;
      this.qqExpired = true;
      NProgress.done();
      this.$router.push({ path: '/login/qq', query: { reason: 'expired' } });
    },
    loadData() {
      const generation = ++this.generation;
      if (this.liked.songsWithDetails.length > 0) {
        NProgress.done();
        this.show = true;
        this.$store.dispatch('fetchLikedSongsWithDetails');
        this.getRandomLyric(generation);
      } else {
        this.$store.dispatch('fetchLikedSongsWithDetails').then(() => {
          if (
            generation !== this.generation ||
            this.isQQ ||
            !this.lifecycleActive
          ) {
            return;
          }
          NProgress.done();
          this.show = true;
          this.getRandomLyric(generation);
        });
      }
      this.$store.dispatch('fetchLikedSongs');
      this.$store.dispatch('fetchLikedPlaylist');
      this.$store.dispatch('fetchLikedAlbums');
      this.$store.dispatch('fetchLikedArtists');
      this.$store.dispatch('fetchLikedMVs');
      this.$store.dispatch('fetchCloudDisk');
      this.$store.dispatch('fetchPlayHistory');
    },
    playLikedSongs() {
      this.$store.state.player.playPlaylistByID(
        this.liked.playlists[0].id,
        'first',
        true
      );
    },
    playIntelligenceList() {
      this.$store.state.player.playIntelligenceListById(
        this.liked.playlists[0].id,
        'first',
        true
      );
    },
    updateCurrentTab(tab) {
      if (!isAccountLoggedIn() && tab !== 'playlists') {
        this.showToast(locale.t('toast.needToLogin'));
        return;
      }
      this.currentTab = tab;
      this.$parent.$refs.main.scrollTo({ top: 375, behavior: 'smooth' });
    },
    goToLikedSongsList() {
      this.$router.push({ path: '/library/liked-songs' });
    },
    getRandomLyric(generation = this.generation) {
      if (this.isQQ || this.liked.songs.length === 0) return;
      getLyric(
        this.liked.songs[randomNum(0, this.liked.songs.length - 1)]
      ).then(data => {
        if (
          generation !== this.generation ||
          this.isQQ ||
          !this.lifecycleActive
        ) {
          return;
        }
        if (data.lrc !== undefined) {
          const isInstrumental = data.lrc.lyric
            .split('\n')
            .filter(l => l.includes('纯音乐，请欣赏'));
          if (isInstrumental.length === 0) {
            this.lyric = data.lrc.lyric;
          }
        }
      });
    },
    openQQCreatePlaylist() {
      this.qqPlaylistModal = {
        show: true,
        name: '',
        desc: '',
        saving: false,
        error: '',
      };
    },
    closeQQPlaylistModal() {
      this.qqPlaylistModal = {
        ...this.qqPlaylistModal,
        show: false,
        saving: false,
        error: '',
      };
    },
    async submitQQCreatePlaylist(payload) {
      if (this.qqCreating) return;
      const name = (payload && payload.name) || '';
      if (!name) {
        this.qqPlaylistModal = {
          ...this.qqPlaylistModal,
          error: '歌单名称不能为空',
        };
        return;
      }
      this.qqCreating = true;
      this.qqPlaylistModal = {
        ...this.qqPlaylistModal,
        saving: true,
        error: '',
      };
      try {
        const response = await invokeProvider('qq', 'playlist.create', {
          name,
          desc: (payload && payload.desc) || '',
        });
        if (!response || !response.ok) {
          throw new Error(
            (response && response.error && response.error.code) || '创建失败'
          );
        }
        this.closeQQPlaylistModal();
        this.qqCreating = false;
        this.showToast('歌单已创建');
        this.scheduleLoad();
      } catch (error) {
        this.qqCreating = false;
        this.qqPlaylistModal = {
          ...this.qqPlaylistModal,
          saving: false,
          error: (error && error.message) || '创建歌单失败，请稍后重试',
        };
      }
    },
    openAddPlaylistModal() {
      if (!isAccountLoggedIn()) {
        this.showToast(locale.t('toast.needToLogin'));
        return;
      }
      this.updateModal({
        modalName: 'newPlaylistModal',
        key: 'show',
        value: true,
      });
    },
    openPlaylistTabMenu(e) {
      this.$refs.playlistTabMenu.openMenu(e);
    },
    openPlayModeTabMenu(e) {
      this.$refs.playModeTabMenu.openMenu(e);
    },
    changePlaylistFilter(type) {
      this.updateData({ key: 'libraryPlaylistFilter', value: type });
      window.scrollTo({ top: 375, behavior: 'smooth' });
    },
    selectUploadFiles() {
      this.$refs.cloudDiskUploadInput.click();
    },
    uploadSongToCloudDisk(e) {
      const files = e.target.files;
      uploadSong(files[0]).then(result => {
        if (result.code === 200) {
          let newCloudDisk = this.liked.cloudDisk;
          newCloudDisk.unshift(result.privateCloud);
          this.$store.commit('updateLikedXXX', {
            name: 'cloudDisk',
            data: newCloudDisk,
          });
        }
      });
    },
  },
};
</script>

<style lang="scss" scoped>
h1 {
  font-size: 42px;
  color: var(--color-text);
  display: flex;
  align-items: center;
  .avatar {
    height: 44px;
    margin-right: 12px;
    vertical-align: -7px;
    border-radius: 50%;
    border: rgba(0, 0, 0, 0.2);
  }
}

.section-one {
  display: flex;
  margin-top: 24px;
  .songs {
    flex: 7;
    margin-top: 8px;
    margin-left: 36px;
    overflow: hidden;
  }
}

.liked-songs {
  flex: 3;
  margin-top: 8px;
  cursor: pointer;
  border-radius: 16px;
  padding: 18px 24px;
  display: flex;
  flex-direction: column;
  transition: all 0.4s;
  box-sizing: border-box;

  background: var(--color-primary-bg);

  .bottom {
    display: flex;
    justify-content: space-between;
    align-items: center;
    color: var(--color-primary);

    .title {
      font-size: 24px;
      font-weight: 700;
    }
    .sub-title {
      font-size: 15px;
      margin-top: 2px;
    }

    button {
      margin-bottom: 2px;
      display: flex;
      justify-content: center;
      align-items: center;
      height: 44px;
      width: 44px;
      background: var(--color-primary-gradient);
      border-radius: 50%;
      transition: 0.2s;
      box-shadow: 0 6px 12px -4px rgba(0, 0, 0, 0.2);
      cursor: default;

      .svg-icon {
        color: var(--color-primary-bg);
        margin-left: 4px;
        height: 16px;
        width: 16px;
      }
      &:hover {
        transform: scale(1.06);
        box-shadow: 0 6px 12px -4px rgba(0, 0, 0, 0.4);
      }
      &:active {
        transform: scale(0.94);
      }
    }
  }

  .top {
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    font-size: 14px;
    opacity: 0.88;
    color: var(--color-primary);
    p {
      margin-top: 2px;
    }
  }
}

.section-two {
  margin-top: 54px;
  min-height: calc(100vh - 182px);
}

.tabs-row {
  display: flex;
  justify-content: space-between;
  margin-bottom: 24px;
}

.tabs {
  display: flex;
  flex-wrap: wrap;
  font-size: 18px;
  color: var(--color-text);
  .tab {
    font-weight: 600;
    padding: 8px 14px;
    margin-right: 14px;
    border-radius: 8px;
    cursor: pointer;
    user-select: none;
    transition: 0.2s;
    opacity: 0.68;
    &:hover {
      opacity: 0.88;
      background-color: var(--color-secondary-bg);
    }
  }
  .tab.active {
    opacity: 0.88;
    background-color: var(--color-secondary-bg);
  }
  .tab.dropdown {
    display: flex;
    align-items: center;
    padding: 0;
    overflow: hidden;
    .text {
      padding: 8px 3px 8px 14px;
    }
    .icon {
      height: 100%;
      display: flex;
      align-items: center;
      padding: 0 8px 0 3px;
      .svg-icon {
        height: 16px;
        width: 16px;
      }
    }
  }
}

button.tab-button {
  color: var(--color-text);
  border-radius: 8px;
  padding: 0 14px;
  display: flex;
  justify-content: center;
  align-items: center;
  transition: 0.2s;
  opacity: 0.68;
  font-weight: 500;
  .svg-icon {
    width: 14px;
    height: 14px;
    margin-right: 8px;
  }
  &:hover {
    opacity: 1;
    background: var(--color-secondary-bg);
  }
  &:active {
    opacity: 1;
    transform: scale(0.92);
  }
}

button.playHistory-button {
  color: var(--color-text);
  border-radius: 8px;
  padding: 6px 8px;
  margin-bottom: 12px;
  margin-right: 4px;
  transition: 0.2s;
  opacity: 0.68;
  font-weight: 500;
  cursor: pointer;
  &:hover {
    opacity: 1;
    background: var(--color-secondary-bg);
  }
  &:active {
    transform: scale(0.95);
  }
}

button.playHistory-button--selected {
  color: var(--color-text);
  background: var(--color-secondary-bg);
  opacity: 1;
  font-weight: 700;
  &:active {
    transform: none;
  }
}

/* QQ 音乐库的「新建歌单」与网易云共用 .tab-button 样式 */
.qq-create-playlist {
  margin-left: 16px;

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
}

.qq-profile-status {
  margin: 16px 0;
  color: var(--color-text);
  font-size: 13px;
  opacity: 0.68;

  button {
    margin-left: 8px;
  }
}

.qq-status {
  padding: 48px 0;
  text-align: center;
  color: var(--color-text);
  opacity: 0.68;

  a,
  button {
    display: inline-block;
    margin-top: 12px;
    font-size: 13px;
    font-weight: 600;
  }
}
</style>
