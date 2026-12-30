<template>
  <div v-show="show" class="playlist">
    <div v-if="sourceMismatch" class="source-mismatch">
      当前平台不支持该页面或来源不匹配
    </div>
    <div v-else-if="isQQ" class="qq-playlist">
      <div class="playlist-info">
        <Cover
          :id="qqPlaylist.id"
          :image-url="qqPlaylist.coverImgUrl || ''"
          :show-play-button="true"
          :always-show-shadow="true"
          :click-cover-to-play="true"
          :fixed-size="288"
          type="playlist"
          :cover-hover="false"
          :play-button-size="18"
          @click.right.native="openQQPlaylistMenu"
        />
        <div class="info">
          <div class="title" @click.right="openQQPlaylistMenu">{{
            qqPlaylist.name
          }}</div>
          <div class="artist">{{ qqPlaylist.creator.nickname || '' }}</div>
          <div class="date-and-count">
            {{ qqTrackCount === null ? '' : qqTrackCount }}
            {{ $t('common.songs') }}
          </div>
          <div class="description" @click="toggleFullDescription">
            {{ qqPlaylist.description }}
          </div>
          <div class="buttons">
            <ButtonTwoTone icon-class="play" @click.native="playQQPlaylist">
              {{ $t('common.play') }}
            </ButtonTwoTone>
            <ButtonTwoTone
              icon-class="more"
              :icon-button="true"
              :horizontal-padding="0"
              color="grey"
              @click.native="openQQPlaylistMenu"
            >
            </ButtonTwoTone>
          </div>
        </div>
        <div v-if="displaySearchInPlaylist" class="search-box">
          <div class="container" :class="{ active: inputFocus }">
            <svg-icon icon-class="search" />
            <div class="input">
              <input
                v-model.trim="inputSearchKeyWords"
                v-focus
                :placeholder="inputFocus ? '' : $t('playlist.search')"
                @input="inputDebounce()"
                @focus="inputFocus = true"
                @blur="inputFocus = false"
              />
            </div>
          </div>
        </div>
      </div>
      <div v-if="qqError" class="qq-status">
        <div>{{ qqError }}</div>
        <router-link v-if="qqExpired" to="/login/qq?reason=expired"
          >重新扫码登录</router-link
        >
        <button v-else type="button" @click="scheduleLoad">重试</button>
      </div>
      <ReadOnlyTrackList
        v-else
        :tracks="qqFilteredTracks"
        :loading="qqLoading"
        :playable="true"
        :extra-context-menu-item="
          qqOwnPlaylist ? ['removeTrackFromPlaylist'] : []
        "
        @play="playQQTrack"
        @removeFromPlaylist="removeTrackFromQQPlaylist"
      />
      <ContextMenu v-if="!qqError" ref="qqPlaylistMenu">
        <div class="item" @click="searchInQQPlaylist">
          {{ $t('contextMenu.searchInPlaylist') }}
        </div>
        <div v-if="qqOwnPlaylist" class="item" @click="editQQPlaylist">
          编辑歌单信息
        </div>
        <div v-if="qqOwnPlaylist" class="item" @click="deleteQQPlaylist">
          删除歌单
        </div>
      </ContextMenu>
    </div>
    <div
      v-if="
        !sourceMismatch &&
        !isQQ &&
        specialPlaylistInfo === undefined &&
        !isLikeSongsPage
      "
      class="playlist-info"
    >
      <Cover
        :id="playlist.id"
        :image-url="playlist.coverImgUrl | resizeImage(1024)"
        :show-play-button="true"
        :always-show-shadow="true"
        :click-cover-to-play="true"
        :fixed-size="288"
        type="playlist"
        :cover-hover="false"
        :play-button-size="18"
        @click.right.native="openMenu"
      />
      <div class="info">
        <div class="title" @click.right="openMenu"
          ><span v-if="playlist.privacy === 10" class="lock-icon">
            <svg-icon icon-class="lock" /></span
          >{{ playlist.name }}</div
        >
        <div class="artist">
          Playlist by
          <span
            v-if="
              [
                5277771961, 5277965913, 5277969451, 5277778542, 5278068783,
              ].includes(playlist.id)
            "
            style="font-weight: 600"
            >Apple Music</span
          >
          <a
            v-else
            :href="`https://music.163.com/#/user/home?id=${playlist.creator.userId}`"
            target="blank"
            >{{ playlist.creator.nickname }}</a
          >
        </div>
        <div class="date-and-count">
          {{ $t('playlist.updatedAt') }}
          {{ playlist.updateTime | formatDate }} · {{ playlist.trackCount }}
          {{ $t('common.songs') }}
        </div>
        <div class="description" @click="toggleFullDescription">
          {{ playlist.description }}
        </div>
        <div class="buttons">
          <ButtonTwoTone icon-class="play" @click.native="playPlaylistByID()">
            {{ $t('common.play') }}
          </ButtonTwoTone>
          <ButtonTwoTone
            v-if="playlist.creator.userId !== data.user.userId"
            :icon-class="playlist.subscribed ? 'heart-solid' : 'heart'"
            :icon-button="true"
            :horizontal-padding="0"
            :color="playlist.subscribed ? 'blue' : 'grey'"
            :text-color="playlist.subscribed ? '#335eea' : ''"
            :background-color="
              playlist.subscribed ? 'var(--color-secondary-bg)' : ''
            "
            @click.native="likePlaylist"
          >
          </ButtonTwoTone>
          <ButtonTwoTone
            icon-class="more"
            :icon-button="true"
            :horizontal-padding="0"
            color="grey"
            @click.native="openMenu"
          >
          </ButtonTwoTone>
        </div>
      </div>
      <div v-if="displaySearchInPlaylist" class="search-box">
        <div class="container" :class="{ active: inputFocus }">
          <svg-icon icon-class="search" />
          <div class="input">
            <input
              v-model.trim="inputSearchKeyWords"
              v-focus
              :placeholder="inputFocus ? '' : $t('playlist.search')"
              @input="inputDebounce()"
              @focus="inputFocus = true"
              @blur="inputFocus = false"
            />
          </div>
        </div>
      </div>
    </div>
    <div
      v-if="!sourceMismatch && !isQQ && specialPlaylistInfo !== undefined"
      class="special-playlist"
    >
      <div
        class="title"
        :class="specialPlaylistInfo.gradient"
        @click.right="openMenu"
      >
        <!-- <img :src="playlist.coverImgUrl | resizeImage" /> -->
        {{ specialPlaylistInfo.name }}
      </div>
      <div class="subtitle"
        >{{ playlist.englishTitle }} · {{ playlist.updateFrequency }}
      </div>

      <div class="buttons">
        <ButtonTwoTone
          class="play-button"
          icon-class="play"
          color="grey"
          @click.native="playPlaylistByID()"
        >
          {{ $t('common.play') }}
        </ButtonTwoTone>
        <ButtonTwoTone
          v-if="playlist.creator.userId !== data.user.userId"
          :icon-class="playlist.subscribed ? 'heart-solid' : 'heart'"
          :icon-button="true"
          :horizontal-padding="0"
          :color="playlist.subscribed ? 'blue' : 'grey'"
          :text-color="playlist.subscribed ? '#335eea' : ''"
          :background-color="
            playlist.subscribed ? 'var(--color-secondary-bg)' : ''
          "
          @click.native="likePlaylist"
        >
        </ButtonTwoTone>
        <ButtonTwoTone
          icon-class="more"
          :icon-button="true"
          :horizontal-padding="0"
          color="grey"
          @click.native="openMenu"
        >
        </ButtonTwoTone>
      </div>
    </div>

    <div v-if="!sourceMismatch && !isQQ && isLikeSongsPage" class="user-info">
      <h1>
        <AppImage
          class="avatar"
          :src="data.user.avatarUrl"
          :size="512"
          fallback="avatar"
          :lazy="false"
        />
        {{ data.user.nickname }}{{ $t('library.sLikedSongs') }}
      </h1>
      <div class="search-box-likepage" @click="searchInPlaylist()">
        <div class="container" :class="{ active: inputFocus }">
          <svg-icon icon-class="search" />
          <div class="input" :style="{ width: searchInputWidth }">
            <input
              v-if="displaySearchInPlaylist"
              v-model.trim="inputSearchKeyWords"
              v-focus
              :placeholder="inputFocus ? '' : $t('playlist.search')"
              @input="inputDebounce()"
              @focus="inputFocus = true"
              @blur="inputFocus = false"
            />
          </div>
        </div>
      </div>
    </div>

    <TrackList
      v-if="!sourceMismatch && !isQQ"
      :id="playlist.id"
      :tracks="filteredTracks"
      type="playlist"
      :extra-context-menu-item="
        isUserOwnPlaylist ? ['removeTrackFromPlaylist'] : []
      "
    />

    <div v-if="!sourceMismatch && !isQQ" class="load-more">
      <ButtonTwoTone
        v-show="hasMore"
        color="grey"
        :loading="loadingMore"
        @click.native="loadMore(100)"
        >{{ $t('explore.loadMore') }}</ButtonTwoTone
      >
    </div>

    <Modal
      v-if="!sourceMismatch"
      :show="showFullDescription"
      :close="toggleFullDescription"
      :show-footer="false"
      :click-outside-hide="true"
      title="歌单介绍"
      >{{ playlist.description }}</Modal
    >

    <ContextMenu v-if="!sourceMismatch && !isQQ" ref="playlistMenu">
      <!-- <div class="item">{{ $t('contextMenu.addToQueue') }}</div> -->
      <div class="item" @click="likePlaylist(true)">{{
        playlist.subscribed
          ? $t('contextMenu.removeFromLibrary')
          : $t('contextMenu.saveToLibrary')
      }}</div>
      <div class="item" @click="searchInPlaylist()">{{
        $t('contextMenu.searchInPlaylist')
      }}</div>
      <div
        v-if="playlist.creator.userId === data.user.userId"
        class="item"
        @click="editPlaylist"
        >编辑歌单信息</div
      >
      <div
        v-if="playlist.creator.userId === data.user.userId"
        class="item"
        @click="deletePlaylist"
        >删除歌单</div
      >
    </ContextMenu>

    <ModalPlaylistInfo
      :show="playlistInfoModal.show"
      :title="playlistInfoModalTitle"
      :confirm-text="playlistInfoModalConfirmText"
      :initial-name="playlistInfoModal.name"
      :initial-desc="playlistInfoModal.desc"
      :saving="playlistInfoModal.saving"
      :error-text="playlistInfoModal.error"
      @close="closePlaylistInfoModal"
      @submit="submitPlaylistInfo"
    />
  </div>
</template>

<script>
import { mapMutations, mapActions, mapState } from 'vuex';
import NProgress from 'nprogress';
import {
  getPlaylistDetail,
  subscribePlaylist,
  deletePlaylist,
  updatePlaylistName,
  updatePlaylistDescription,
} from '@/api/playlist';
import { getTrackDetail } from '@/api/track';
import { isAccountLoggedIn } from '@/utils/auth';
import nativeAlert from '@/utils/nativeAlert';
import locale from '@/locale';
import { invokeProvider } from '@/services/music';

import ButtonTwoTone from '@/components/ButtonTwoTone.vue';
import ContextMenu from '@/components/ContextMenu.vue';
import TrackList from '@/components/TrackList.vue';
import Cover from '@/components/Cover.vue';
import AppImage from '@/components/AppImage.vue';
import Modal from '@/components/Modal.vue';
import ModalPlaylistInfo from '@/components/ModalPlaylistInfo.vue';
import ReadOnlyTrackList from '@/components/ReadOnlyTrackList.vue';

const specialPlaylist = {
  2829816518: {
    name: '欧美私人订制',
    gradient: 'gradient-pink-purple-blue',
  },
  2890490211: {
    name: '助眠鸟鸣声',
    gradient: 'gradient-green',
  },
  5089855855: {
    name: '夜的胡思乱想',
    gradient: 'gradient-moonstone-blue',
  },
  2888212971: {
    name: '全球百大DJ',
    gradient: 'gradient-orange-red',
  },
  2829733864: {
    name: '睡眠伴侣',
    gradient: 'gradient-midnight-blue',
  },
  2829844572: {
    name: '洗澡时听的歌',
    gradient: 'gradient-yellow',
  },
  2920647537: {
    name: '还是会想你',
    gradient: 'gradient-dark-blue-midnight-blue',
  },
  2890501416: {
    name: '助眠白噪声',
    gradient: 'gradient-sky-blue',
  },
  5217150082: {
    name: '摇滚唱片行',
    gradient: 'gradient-yellow-red',
  },
  2829961453: {
    name: '古风音乐大赏',
    gradient: 'gradient-fog',
  },
  4923261701: {
    name: 'Trance',
    gradient: 'gradient-light-red-light-blue ',
  },
  5212729721: {
    name: '欧美点唱机',
    gradient: 'gradient-indigo-pink-yellow',
  },
  3103434282: {
    name: '甜蜜少女心',
    gradient: 'gradient-pink',
  },
  2829896389: {
    name: '日系私人订制',
    gradient: 'gradient-yellow-pink',
  },
  2829779628: {
    name: '运动随身听',
    gradient: 'gradient-orange-red',
  },
  2860654884: {
    name: '独立女声精选',
    gradient: 'gradient-sharp-blue',
  },
  898150: {
    name: '浪漫婚礼专用',
    gradient: 'gradient-pink',
  },
  2638104052: {
    name: '牛奶泡泡浴',
    gradient: 'gradient-fog',
  },
  5317236517: {
    name: '后朋克精选',
    gradient: 'gradient-pink-purple-blue',
  },
  2821115454: {
    name: '一周原创发现',
    gradient: 'gradient-blue-purple',
  },
  2829883282: {
    name: '华语私人雷达',
    gradient: 'gradient-yellow-red',
  },
  3136952023: {
    name: '私人雷达',
    gradient: 'gradient-radar',
  },
};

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

function isRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value);
}

function isQQDetailPlaylist(value, routeId) {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    value.id === routeId &&
    typeof value.uid === 'string' &&
    value.uid.length > 0 &&
    value.source === 'qq' &&
    typeof value.name === 'string' &&
    (value.mediaMid === undefined || typeof value.mediaMid === 'string') &&
    typeof value.coverImgUrl === 'string' &&
    typeof value.description === 'string' &&
    isRecord(value.creator) &&
    (value.trackCount === null ||
      (Number.isFinite(value.trackCount) && value.trackCount >= 0)) &&
    typeof value.subscribed === 'boolean' &&
    Array.isArray(value.trackIds) &&
    value.trackIds.every(
      item =>
        isRecord(item) && typeof item.id === 'string' && item.id.length > 0
    )
  );
}

function isQQTrack(value) {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.uid === 'string' &&
    value.uid.length > 0 &&
    value.source === 'qq' &&
    typeof value.name === 'string' &&
    Number.isFinite(value.dt) &&
    value.dt >= 0 &&
    isRecord(value.al) &&
    typeof value.al.id === 'string' &&
    typeof value.al.name === 'string' &&
    typeof value.al.picUrl === 'string' &&
    Array.isArray(value.ar) &&
    value.ar.every(
      artist =>
        isRecord(artist) &&
        typeof artist.id === 'string' &&
        typeof artist.name === 'string'
    ) &&
    Array.isArray(value.alia) &&
    Array.isArray(value.tns) &&
    value.playable === false
  );
}

function emptyQQPlaylist() {
  return {
    id: '',
    uid: '',
    source: 'qq',
    name: '',
    coverImgUrl: '',
    description: '',
    creator: {},
    trackCount: null,
    trackIds: [],
  };
}

export default {
  name: 'Playlist',
  components: {
    Cover,
    AppImage,
    ButtonTwoTone,
    TrackList,
    Modal,
    ModalPlaylistInfo,
    ContextMenu,
    ReadOnlyTrackList,
  },
  directives: {
    focus: {
      inserted: function (el) {
        el.focus();
      },
    },
  },
  data() {
    return {
      show: false,
      playlist: {
        id: 0,
        coverImgUrl: '',
        creator: {
          userId: '',
        },
        trackIds: [],
      },
      showFullDescription: false,
      playlistInfoModal: {
        show: false,
        mode: 'edit',
        source: 'netease',
        name: '',
        desc: '',
        saving: false,
        error: '',
      },
      tracks: [],
      loadingMore: false,
      hasMore: false,
      lastLoadedTrackIndex: 9,
      displaySearchInPlaylist: false, // 是否显示搜索框
      searchKeyWords: '', // 搜索使用的关键字
      inputSearchKeyWords: '', // 搜索框中正在输入的关键字
      inputFocus: false,
      debounceTimeout: null,
      searchInputWidth: '0px', // 搜索框宽度
      generation: 0,
      lifecycleActive: true,
      ncmNeedsReload: false,
      qqPlaylist: emptyQQPlaylist(),
      qqTracks: [],
      qqOwnPlaylist: null,
      qqLoading: false,
      lastQQLoadedAt: 0,
      lastRouteKey: '',
      qqError: '',
      qqExpired: false,
    };
  },
  computed: {
    ...mapState(['player', 'data']),
    activeSource() {
      return this.data.activeSource || 'netease';
    },
    isQQ() {
      return this.activeSource === 'qq';
    },
    sourceMismatch() {
      const querySource = this.$route.query.source;
      return (
        (!!querySource && querySource !== this.activeSource) ||
        (this.isQQ && this.$route.name !== 'playlist')
      );
    },
    routeId() {
      return this.$route.params.id;
    },
    qqTrackCount() {
      const count = this.qqPlaylist.trackCount;
      return Number.isFinite(count) && count >= 0 ? count : null;
    },
    isLikeSongsPage() {
      return this.$route.name === 'likedSongs';
    },
    specialPlaylistInfo() {
      return specialPlaylist[this.playlist.id];
    },
    isUserOwnPlaylist() {
      return (
        this.playlist.creator.userId === this.data.user.userId &&
        this.playlist.id !== this.data.likedSongPlaylistID
      );
    },
    playlistInfoModalTitle() {
      return this.playlistInfoModal.mode === 'create'
        ? '新建歌单'
        : '编辑歌单信息';
    },
    playlistInfoModalConfirmText() {
      return this.playlistInfoModal.mode === 'create' ? '创建' : '保存';
    },
    qqFilteredTracks() {
      // 与网易云共用同一套搜索词（inputSearchKeyWords → 防抖后落到 searchKeyWords）
      const keyword = this.searchKeyWords.trim().toLowerCase();
      if (!keyword) return this.qqTracks;
      return this.qqTracks.filter(track => {
        if (!track) return false;
        const name = (track.name || '').toLowerCase();
        const album = (
          track.al && track.al.name ? track.al.name : ''
        ).toLowerCase();
        const artists = (track.ar || [])
          .map(artist => (artist && artist.name ? artist.name : ''))
          .join(' ')
          .toLowerCase();
        return (
          name.includes(keyword) ||
          album.includes(keyword) ||
          artists.includes(keyword)
        );
      });
    },
    filteredTracks() {
      return this.tracks.filter(
        track =>
          (track.name &&
            track.name
              .toLowerCase()
              .includes(this.searchKeyWords.toLowerCase())) ||
          (track.al.name &&
            track.al.name
              .toLowerCase()
              .includes(this.searchKeyWords.toLowerCase())) ||
          track.ar.find(
            artist =>
              artist.name &&
              artist.name
                .toLowerCase()
                .includes(this.searchKeyWords.toLowerCase())
          )
      );
    },
  },
  watch: {
    routeId() {
      this.handleSourceChange();
    },
    '$route.query.source'() {
      this.handleSourceChange();
    },
    isQQ() {
      this.handleSourceChange();
    },
  },
  created() {
    if (this.sourceMismatch) {
      this.show = true;
      NProgress.done();
      return;
    }
    if (this.isQQ) {
      this.scheduleLoad();
      return;
    }
    this.loadNcmRoute();
    setTimeout(() => {
      if (!this.show && !this.isQQ && this.lifecycleActive) NProgress.start();
    }, 1000);
  },
  activated() {
    this.lifecycleActive = true;
    if (this.sourceMismatch) {
      this.show = true;
      NProgress.done();
      return;
    }
    if (this.isQQ) {
      this.ensureQQData();
      return;
    }
    if (this.ncmNeedsReload) {
      this.ncmNeedsReload = false;
      this.loadNcmRoute();
    }
  },
  deactivated() {
    this.lifecycleActive = false;
    this.ncmNeedsReload = true;
    this.generation += 1;
  },
  beforeDestroy() {
    this.lifecycleActive = false;
    this.generation += 1;
  },
  methods: {
    ...mapMutations(['appendTrackToPlayerList']),
    ...mapActions(['playFirstTrackOnList', 'playTrackOnListByID', 'showToast']),
    // 判断当前 QQ 歌单是否本人自建（决定能否改名/删除/删歌）
    async loadQQOwnership() {
      this.qqOwnPlaylist = null;
      try {
        const response = await invokeProvider('qq', 'playlist.writable', {});
        if (!response || !response.ok) return;
        const rows = Array.isArray(response.data) ? response.data : [];
        const target = String(this.routeId);
        this.qqOwnPlaylist =
          rows.find(
            row =>
              row && (String(row.id) === target || String(row.dirId) === target)
          ) || null;
      } catch (e) {
        this.qqOwnPlaylist = null;
      }
    },
    openQQPlaylistMenu(e) {
      if (this.$refs.qqPlaylistMenu && this.qqOwnPlaylist) {
        this.$refs.qqPlaylistMenu.openMenu(e);
      }
    },
    searchInQQPlaylist() {
      this.displaySearchInPlaylist = !this.displaySearchInPlaylist;
      if (!this.displaySearchInPlaylist) {
        this.searchKeyWords = '';
        this.inputSearchKeyWords = '';
      } else {
        this.searchInputWidth = '172px';
      }
    },
    editQQPlaylist() {
      if (!this.qqOwnPlaylist) return;
      this.playlistInfoModal = {
        show: true,
        mode: 'edit',
        source: 'qq',
        name: this.qqPlaylist.name || '',
        desc: this.qqPlaylist.description || '',
        saving: false,
        error: '',
      };
    },
    async submitQQPlaylistInfo(payload) {
      if (!this.qqOwnPlaylist || this.playlistInfoModal.saving) return;
      const name = (payload && payload.name) || '';
      const desc = (payload && payload.desc) || '';
      if (!name) {
        this.playlistInfoModal = {
          ...this.playlistInfoModal,
          error: '歌单名称不能为空',
        };
        return;
      }
      this.playlistInfoModal = {
        ...this.playlistInfoModal,
        saving: true,
        error: '',
      };
      try {
        const response = await invokeProvider('qq', 'playlist.update', {
          id: String(this.qqOwnPlaylist.dirId || this.qqOwnPlaylist.id),
          name,
          desc,
        });
        if (!response || !response.ok) {
          throw new Error(
            (response && response.error && response.error.code) || '修改失败'
          );
        }
        this.qqPlaylist = {
          ...this.qqPlaylist,
          name,
          description: desc,
        };
        this.closePlaylistInfoModal();
        this.showToast('歌单信息已更新');
      } catch (error) {
        this.playlistInfoModal = {
          ...this.playlistInfoModal,
          saving: false,
          error: (error && error.message) || '修改歌单信息失败，请稍后重试',
        };
      }
    },
    async deleteQQPlaylist() {
      if (!this.qqOwnPlaylist) return;
      const name = this.qqPlaylist.name || '该歌单';
      if (typeof confirm === 'function') {
        const confirmed = confirm(`确定要删除歌单 ${name}？`);
        if (confirmed !== true) return;
      }
      try {
        const response = await invokeProvider('qq', 'playlist.delete', {
          id: String(this.qqOwnPlaylist.dirId || this.qqOwnPlaylist.id),
        });
        if (!response || !response.ok) {
          throw new Error(
            (response && response.error && response.error.code) || '删除失败'
          );
        }
        this.showToast('歌单已删除');
        this.$router.go(-1);
      } catch (error) {
        this.showToast((error && error.message) || '删除歌单失败，请稍后重试');
      }
    },
    async removeTrackFromQQPlaylist(track) {
      if (!this.qqOwnPlaylist || !track) return;
      try {
        const response = await invokeProvider('qq', 'playlist.removeTrack', {
          playlistId: String(this.qqOwnPlaylist.dirId || this.qqOwnPlaylist.id),
          id: String(track.id),
        });
        if (!response || !response.ok) {
          throw new Error(
            (response && response.error && response.error.code) || '删除失败'
          );
        }
        this.qqTracks = this.qqTracks.filter(item => item.id !== track.id);
        this.showToast('已从歌单中删除');
      } catch (error) {
        this.showToast(
          (error && error.message) || '从歌单中删除失败，请稍后重试'
        );
      }
    },
    playQQTrack(track) {
      // 过滤后起播时队列用当前展示的列表，避免播放到被过滤掉的曲目
      this.$store.state.player.playQQTrack(
        track,
        this.qqFilteredTracks,
        this.routeId
      );
    },
    playQQPlaylist() {
      const tracks = this.qqFilteredTracks;
      if (!Array.isArray(tracks) || tracks.length === 0) return;
      this.$store.state.player.playQQTrack(tracks[0], tracks, this.routeId);
    },
    currentRouteKey() {
      return `${this.activeSource}|${this.$route.name || ''}|${
        this.$route.params.id || ''
      }|${this.$route.query.source || ''}`;
    },
    loadNcmRoute() {
      this.lastRouteKey = this.currentRouteKey();
      if (this.$route.name === 'likedSongs') {
        this.loadData(this.data.likedSongPlaylistID);
      } else {
        this.loadData(this.$route.params.id);
      }
    },
    handleSourceChange() {
      if (
        this.$route.name !== 'playlist' &&
        this.$route.name !== 'likedSongs'
      ) {
        // keepAlive 离场期间 $route 全局变化仍会触发 watcher：保留缓存并作废在途回调，不后台加载
        this.generation += 1;
        return;
      }
      if (!this.lifecycleActive) return;
      const nextKey = this.currentRouteKey();
      if (nextKey === this.lastRouteKey) {
        // 同 key 冗余 watcher：不得递增 generation 作废刚排入 nextTick 的加载，也不清空缓存
        return;
      }
      this.generation += 1;
      this.resetQQ();
      this.lastRouteKey = nextKey;
      if (this.sourceMismatch) {
        this.show = true;
        NProgress.done();
        return;
      }
      if (this.isQQ) this.scheduleLoad();
      else {
        this.ncmNeedsReload = false;
        this.loadNcmRoute();
      }
    },
    isCurrentQQ(generation) {
      return (
        this.lifecycleActive &&
        this.isQQ &&
        !this.sourceMismatch &&
        generation === this.generation
      );
    },
    isCurrentNcm(generation, playlistId, source) {
      return (
        this.lifecycleActive &&
        !this.isQQ &&
        !this.sourceMismatch &&
        this.activeSource === source &&
        this.id === playlistId &&
        generation === this.generation
      );
    },
    scheduleLoad() {
      this.lastRouteKey = this.currentRouteKey();
      const generation = ++this.generation;
      this.$nextTick(() => {
        if (!this.isCurrentQQ(generation)) return;
        this.loadQQ(generation);
      });
    },
    resetQQ() {
      this.qqPlaylist = emptyQQPlaylist();
      this.qqTracks = [];
      this.qqLoading = false;
      this.lastQQLoadedAt = 0;
      this.qqError = '';
      this.qqExpired = false;
    },
    ensureQQData() {
      const sameLoaded =
        this.qqPlaylist &&
        String(this.qqPlaylist.id) === String(this.routeId) &&
        Array.isArray(this.qqTracks) &&
        this.qqTracks.length > 0 &&
        this.lastQQLoadedAt > 0 &&
        Date.now() - this.lastQQLoadedAt < 30000 &&
        !this.qqError;
      if (sameLoaded) {
        this.show = true;
        this.qqLoading = false;
        NProgress.done();
        return;
      }
      this.scheduleLoad();
    },
    loadQQ(generation) {
      const keepCurrentTracks =
        this.qqPlaylist &&
        String(this.qqPlaylist.id) === String(this.routeId) &&
        Array.isArray(this.qqTracks) &&
        this.qqTracks.length > 0;
      if (keepCurrentTracks) {
        this.qqError = '';
        this.qqExpired = false;
      } else {
        this.resetQQ();
      }
      this.show = true;
      this.qqLoading = true;
      NProgress.done();
      this.loadQQData(generation).catch(() => {
        if (this.isCurrentQQ(generation)) this.showQQError('', generation);
      });
    },
    async invokeQQ(action, params) {
      try {
        return await invokeProvider('qq', action, params);
      } catch (e) {
        return null;
      }
    },
    async loadQQData(generation) {
      const detail = await this.invokeQQ('playlist.detail', {
        id: this.routeId,
      });
      if (!this.isCurrentQQ(generation)) return;
      if (!detail?.ok) {
        this.showQQError(detail?.error?.code, generation);
        return;
      }
      const data = detail.data;
      if (
        !isRecord(data) ||
        !isQQDetailPlaylist(data.playlist, this.routeId) ||
        !Array.isArray(data.tracks) ||
        !data.tracks.every(isQQTrack)
      ) {
        this.showQQError('PARSE_ERROR', generation);
        return;
      }

      const initialTracks = data.tracks;
      const loaded = new Set(initialTracks.map(track => track.id));
      const trackIds = data.playlist.trackIds.map(item => item.id);
      const missingIds = [...new Set(trackIds)].filter(id => !loaded.has(id));
      const allTracks = [...initialTracks];
      for (let offset = 0; offset < missingIds.length; offset += 100) {
        const ids = missingIds.slice(offset, offset + 100);
        const response = await this.invokeQQ('track.detail', { ids });
        if (!this.isCurrentQQ(generation)) return;
        if (!response?.ok) {
          this.showQQError(response?.error?.code, generation);
          return;
        }
        if (
          !isRecord(response.data) ||
          !Array.isArray(response.data.tracks) ||
          !response.data.tracks.every(isQQTrack)
        ) {
          this.showQQError('PARSE_ERROR', generation);
          return;
        }
        allTracks.push(...response.data.tracks);
      }

      const byId = new Map(allTracks.map(track => [track.id, track]));
      const orderedIds = [...new Set(trackIds)];
      if (orderedIds.some(id => !byId.has(id))) {
        this.showQQError('PARSE_ERROR', generation);
        return;
      }
      // 全部批次成功后才一次性提交；trackIds 非空按首个出现顺序去重
      this.qqPlaylist = data.playlist;
      // 本人自建歌单才允许改名/删除/删歌
      this.loadQQOwnership();
      this.qqTracks = trackIds.length
        ? orderedIds.map(id => byId.get(id))
        : allTracks;
      this.qqLoading = false;
      this.lastQQLoadedAt = Date.now();
      NProgress.done();
    },
    showQQError(code, generation) {
      if (!this.isCurrentQQ(generation)) return;
      if (code === 'SESSION_EXPIRED') {
        this.expireQQ(generation);
        return;
      }
      this.qqPlaylist = emptyQQPlaylist();
      this.qqTracks = [];
      this.qqLoading = false;
      this.qqError = QQ_ERROR_MESSAGES[code] || '歌单详情加载失败，请稍后重试';
      NProgress.done();
    },
    expireQQ(generation) {
      if (!this.isCurrentQQ(generation) || this.qqExpired) return;
      this.generation += 1;
      this.qqPlaylist = emptyQQPlaylist();
      this.qqTracks = [];
      this.qqLoading = false;
      this.qqError = QQ_ERROR_MESSAGES.SESSION_EXPIRED;
      this.qqExpired = true;
      NProgress.done();
      this.$router.push({ path: '/login/qq', query: { reason: 'expired' } });
    },
    playPlaylistByID(trackID = 'first') {
      let trackIDs = this.playlist.trackIds.map(t => t.id);
      this.$store.state.player.replacePlaylist(
        trackIDs,
        this.playlist.id,
        'playlist',
        trackID
      );
    },
    likePlaylist(toast = false) {
      if (!isAccountLoggedIn()) {
        this.showToast(locale.t('toast.needToLogin'));
        return;
      }
      subscribePlaylist({
        id: this.playlist.id,
        t: this.playlist.subscribed ? 2 : 1,
      }).then(data => {
        if (data.code === 200) {
          this.playlist.subscribed = !this.playlist.subscribed;
          if (toast === true)
            this.showToast(
              this.playlist.subscribed ? '已保存到音乐库' : '已从音乐库删除'
            );
        }
        getPlaylistDetail(this.id, true).then(data => {
          this.playlist = data.playlist;
        });
      });
    },
    loadData(id, next = undefined) {
      const generation = ++this.generation;
      const source = this.activeSource;
      this.id = id;
      const isCurrent = () => this.isCurrentNcm(generation, id, source);
      getPlaylistDetail(id)
        .then(data => {
          if (!isCurrent()) return;
          this.playlist = data.playlist;
          this.tracks = data.playlist.tracks;
          NProgress.done();
          if (next !== undefined) next();
          this.show = true;
          this.lastLoadedTrackIndex = data.playlist.tracks.length - 1;
          return data;
        })
        .then(() => {
          // 第二段也必须复核，切 QQ/路由后旧 detail 不得再触发 loadMore
          if (!isCurrent()) return;
          if (this.playlist.trackCount > this.tracks.length) {
            this.loadingMore = true;
            this.loadMore();
          }
        });
    },
    loadMore(loadNum = 100) {
      const generation = ++this.generation;
      const source = this.activeSource;
      const playlistId = this.playlist.id;
      const isCurrent = () => this.isCurrentNcm(generation, playlistId, source);
      let trackIDs = this.playlist.trackIds.filter((t, index) => {
        if (
          index > this.lastLoadedTrackIndex &&
          index <= this.lastLoadedTrackIndex + loadNum
        ) {
          return t;
        }
      });
      trackIDs = trackIDs.map(t => t.id);
      getTrackDetail(trackIDs.join(',')).then(data => {
        if (!isCurrent()) return;
        this.tracks.push(...data.songs);
        this.lastLoadedTrackIndex += trackIDs.length;
        this.loadingMore = false;
        if (this.lastLoadedTrackIndex + 1 === this.playlist.trackIds.length) {
          this.hasMore = false;
        } else {
          this.hasMore = true;
        }
      });
    },
    openMenu(e) {
      this.$refs.playlistMenu.openMenu(e);
    },
    deletePlaylist() {
      if (!isAccountLoggedIn()) {
        this.showToast(locale.t('toast.needToLogin'));
        return;
      }
      let confirmation = confirm(`确定要删除歌单 ${this.playlist.name}？`);
      if (confirmation === true) {
        deletePlaylist(this.playlist.id).then(data => {
          if (data.code === 200) {
            nativeAlert(`已删除歌单 ${this.playlist.name}`);
            this.$router.go(-1);
          } else {
            nativeAlert('发生错误');
          }
        });
      }
    },
    editPlaylist() {
      if (!isAccountLoggedIn()) {
        this.showToast(locale.t('toast.needToLogin'));
        return;
      }
      this.playlistInfoModal = {
        show: true,
        mode: 'edit',
        source: 'netease',
        name: this.playlist.name || '',
        desc: this.playlist.description || '',
        saving: false,
        error: '',
      };
    },
    closePlaylistInfoModal() {
      this.playlistInfoModal = {
        ...this.playlistInfoModal,
        show: false,
        saving: false,
        error: '',
      };
    },
    submitPlaylistInfo(payload) {
      if (this.playlistInfoModal.source === 'qq') {
        return this.submitQQPlaylistInfo(payload);
      }
      return this.submitNCMPlaylistInfo(payload);
    },
    async submitNCMPlaylistInfo(payload) {
      if (this.playlistInfoModal.saving) return;
      const name = (payload && payload.name) || '';
      const desc = (payload && payload.desc) || '';
      if (!name) {
        this.playlistInfoModal = {
          ...this.playlistInfoModal,
          error: '歌单名称不能为空',
        };
        return;
      }
      this.playlistInfoModal = {
        ...this.playlistInfoModal,
        saving: true,
        error: '',
      };
      try {
        const nameRes = await updatePlaylistName({
          id: this.playlist.id,
          name,
        });
        const nameCode =
          nameRes && (nameRes.code || (nameRes.body && nameRes.body.code));
        if (Number(nameCode) !== 200) {
          throw new Error(
            (nameRes && (nameRes.message || nameRes.msg)) || '修改歌单名称失败'
          );
        }
        if (desc !== (this.playlist.description || '')) {
          const descRes = await updatePlaylistDescription({
            id: this.playlist.id,
            desc,
          });
          const descCode =
            descRes && (descRes.code || (descRes.body && descRes.body.code));
          if (Number(descCode) !== 200) {
            throw new Error(
              (descRes && (descRes.message || descRes.msg)) ||
                '修改歌单简介失败'
            );
          }
        }
        this.playlist = {
          ...this.playlist,
          name,
          description: desc,
        };
        this.closePlaylistInfoModal();
        this.showToast('歌单信息已更新');
      } catch (error) {
        this.playlistInfoModal = {
          ...this.playlistInfoModal,
          saving: false,
          error: (error && error.message) || '修改歌单信息失败，请稍后重试',
        };
      }
    },
    searchInPlaylist() {
      this.displaySearchInPlaylist =
        !this.displaySearchInPlaylist || this.isLikeSongsPage;
      if (this.displaySearchInPlaylist == false) {
        this.searchKeyWords = '';
        this.inputSearchKeyWords = '';
      } else {
        this.searchInputWidth = '172px';
        this.loadMore(500);
      }
    },
    removeTrack(trackID) {
      if (!isAccountLoggedIn()) {
        this.showToast(locale.t('toast.needToLogin'));
        return;
      }
      this.tracks = this.tracks.filter(t => t.id !== trackID);
    },
    inputDebounce() {
      if (this.debounceTimeout) clearTimeout(this.debounceTimeout);
      this.debounceTimeout = setTimeout(() => {
        this.searchKeyWords = this.inputSearchKeyWords;
      }, 600);
    },
    toggleFullDescription() {
      this.showFullDescription = !this.showFullDescription;
      if (this.showFullDescription) {
        this.$store.commit('enableScrolling', false);
      } else {
        this.$store.commit('enableScrolling', true);
      }
    },
  },
};
</script>

<style lang="scss" scoped>
.playlist {
  margin-top: 32px;
}
.playlist-info {
  display: flex;
  margin-bottom: 72px;
  position: relative;
  .info {
    display: flex;
    flex-direction: column;
    justify-content: center;
    flex: 1;
    margin-left: 56px;
    .title {
      font-size: 36px;
      font-weight: 700;
      color: var(--color-text);

      .lock-icon {
        opacity: 0.28;
        color: var(--color-text);
        margin-right: 8px;
        .svg-icon {
          height: 26px;
          width: 26px;
        }
      }
    }
    .artist {
      font-size: 18px;
      opacity: 0.88;
      color: var(--color-text);
      margin-top: 24px;
    }
    .date-and-count {
      font-size: 14px;
      opacity: 0.68;
      color: var(--color-text);
      margin-top: 2px;
    }
    .description {
      font-size: 14px;
      opacity: 0.68;
      color: var(--color-text);
      margin-top: 24px;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      overflow: hidden;
      cursor: pointer;
      &:hover {
        transition: opacity 0.3s;
        opacity: 0.88;
      }
    }
    .buttons {
      margin-top: 32px;
      display: flex;
      button {
        margin-right: 16px;
      }
    }
  }
}

.special-playlist {
  margin-top: 192px;
  margin-bottom: 128px;
  border-radius: 1.25em;
  text-align: center;

  @keyframes letterSpacing4 {
    from {
      letter-spacing: 0px;
    }

    to {
      letter-spacing: 4px;
    }
  }

  @keyframes letterSpacing1 {
    from {
      letter-spacing: 0px;
    }

    to {
      letter-spacing: 1px;
    }
  }

  .title {
    font-size: 84px;
    line-height: 1.05;
    font-weight: 700;
    text-transform: uppercase;

    letter-spacing: 4px;
    animation-duration: 0.8s;
    animation-name: letterSpacing4;
    -webkit-text-fill-color: transparent;
    background-clip: text;
    // background-image: linear-gradient(
    //   225deg,
    //   var(--color-primary),
    //   var(--color-primary)
    // );

    img {
      height: 78px;
      border-radius: 0.125em;
      margin-right: 24px;
    }
  }
  .subtitle {
    font-size: 18px;
    letter-spacing: 1px;
    margin: 28px 0 54px 0;
    animation-duration: 0.8s;
    animation-name: letterSpacing1;
    text-transform: uppercase;
    color: var(--color-text);
  }
  .buttons {
    margin-top: 32px;
    display: flex;
    justify-content: center;
    button {
      margin-right: 16px;
    }
  }
}

.gradient-test {
  background-image: linear-gradient(to left, #92fe9d 0%, #00c9ff 100%);
}

[data-theme='dark'] {
  .gradient-radar {
    background-image: linear-gradient(to left, #92fe9d 0%, #00c9ff 100%);
  }
}

.gradient-radar {
  background-image: linear-gradient(to left, #0ba360 0%, #3cba92 100%);
}

.gradient-blue-purple {
  background-image: linear-gradient(
    45deg,
    #89c4f5 0%,
    #6284ff 42%,
    #ff0000 100%
  );
}

.gradient-sharp-blue {
  background-image: linear-gradient(45deg, #00c6fb 0%, #005bea 100%);
}

.gradient-yellow-pink {
  background-image: linear-gradient(45deg, #f6d365 0%, #fda085 100%);
}

.gradient-pink {
  background-image: linear-gradient(45deg, #ee9ca7 0%, #ffdde1 100%);
}

.gradient-indigo-pink-yellow {
  background-image: linear-gradient(
    43deg,
    #4158d0 0%,
    #c850c0 46%,
    #ffcc70 100%
  );
}

.gradient-light-red-light-blue {
  background-image: linear-gradient(
    225deg,
    hsl(190, 30%, 50%) 0%,
    #081abb 38%,
    #ec3841 58%,
    hsl(13, 99%, 49%) 100%
  );
}

.gradient-fog {
  background: linear-gradient(-180deg, #bcc5ce 0%, #929ead 98%),
    radial-gradient(
      at top left,
      rgba(255, 255, 255, 0.3) 0%,
      rgba(0, 0, 0, 0.3) 100%
    );
  background-blend-mode: screen;
}

.gradient-red {
  background-image: linear-gradient(213deg, #ff0844 0%, #ffb199 100%);
}

.gradient-sky-blue {
  background-image: linear-gradient(147deg, #48c6ef 0%, #6f86d6 100%);
}

.gradient-dark-blue-midnight-blue {
  background-image: linear-gradient(213deg, #09203f 0%, #537895 100%);
}

.gradient-yellow-red {
  background: linear-gradient(147deg, #fec867 0%, #f72c61 100%);
}

.gradient-yellow {
  background: linear-gradient(147deg, #fceb02 0%, #fec401 100%);
}

.gradient-midnight-blue {
  background-image: linear-gradient(-20deg, #2b5876 0%, #4e4376 100%);
}

.gradient-orange-red {
  background-image: linear-gradient(147deg, #ffe53b 0%, #ff2525 74%);
}

.gradient-moonstone-blue {
  background-image: linear-gradient(
    147deg,
    hsl(200, 34%, 8%) 0%,
    hsl(204, 35%, 38%) 50%,
    hsl(200, 34%, 18%) 100%
  );
}

.gradient-pink-purple-blue {
  background-image: linear-gradient(
    to right,
    #ff3cac 0%,
    #784ba0 50%,
    #2b86c5 100%
  ) !important;
}

.gradient-green {
  background-image: linear-gradient(
    90deg,
    #c6f6d5,
    #68d391,
    #38b2ac
  ) !important;
}

.user-info {
  h1 {
    font-size: 42px;
    position: relative;
    color: var(--color-text);
    .avatar {
      height: 44px;
      margin-right: 12px;
      vertical-align: -7px;
      border-radius: 50%;
      border: rgba(0, 0, 0, 0.2);
    }
  }
}

.search-box {
  display: flex;
  position: absolute;
  right: 20px;
  bottom: -55px;
  justify-content: flex-end;
  -webkit-app-region: no-drag;

  .container {
    display: flex;
    align-items: center;
    height: 32px;
    background: var(--color-secondary-bg-for-transparent);
    border-radius: 8px;
    width: 200px;
  }

  .svg-icon {
    height: 15px;
    width: 15px;
    color: var(--color-text);
    opacity: 0.28;
    margin: {
      left: 8px;
      right: 4px;
    }
  }

  input {
    font-size: 16px;
    border: none;
    background: transparent;
    width: 96%;
    font-weight: 600;
    margin-top: -1px;
    color: var(--color-text);
  }

  .active {
    background: var(--color-primary-bg-for-transparent);
    input,
    .svg-icon {
      opacity: 1;
      color: var(--color-primary);
    }
  }
}

[data-theme='dark'] {
  .search-box {
    .active {
      input,
      .svg-icon {
        color: var(--color-text);
      }
    }
  }
}

.search-box-likepage {
  display: flex;
  position: absolute;
  right: 12vw;
  top: 95px;
  justify-content: flex-end;
  -webkit-app-region: no-drag;

  .input {
    transition: all 0.5s;
  }

  .container {
    display: flex;
    align-items: center;
    height: 32px;
    background: var(--color-secondary-bg-for-transparent);
    border-radius: 8px;
  }

  .svg-icon {
    height: 15px;
    width: 15px;
    color: var(--color-text);
    opacity: 0.28;
    margin: {
      left: 8px;
      right: 8px;
    }
  }

  input {
    font-size: 16px;
    border: none;
    background: transparent;
    width: 96%;
    font-weight: 600;
    margin-top: -1px;
    color: var(--color-text);
  }

  .active {
    background: var(--color-primary-bg-for-transparent);
    input,
    .svg-icon {
      opacity: 1;
      color: var(--color-primary);
    }
  }
}

[data-theme='dark'] {
  .search-box-likepage {
    .active {
      input,
      .svg-icon {
        color: var(--color-text);
      }
    }
  }
}

@media (max-width: 1336px) {
  .search-box-likepage {
    right: 8vw;
  }
}

.source-mismatch,
.qq-status {
  padding: 48px 0;
  text-align: center;
  color: var(--color-text);
  opacity: 0.68;
}

.qq-status a,
.qq-status button {
  display: inline-block;
  margin-top: 12px;
  font-size: 13px;
  font-weight: 600;
}

.load-more {
  display: flex;
  justify-content: center;
  margin-top: 32px;
}
</style>
