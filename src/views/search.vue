<template>
  <div v-show="show" class="search-page">
    <template v-if="!isQQ">
      <div v-show="artists.length > 0 || albums.length > 0" class="row">
        <div v-show="artists.length > 0" class="artists">
          <div v-show="artists.length > 0" class="section-title"
            >{{ $t('search.artist')
            }}<router-link :to="`/search/${keywords}/artists`">{{
              $t('home.seeMore')
            }}</router-link></div
          >
          <CoverRow
            type="artist"
            :column-number="3"
            :items="artists.slice(0, 3)"
            gap="34px 24px"
          />
        </div>

        <div class="albums">
          <div v-show="albums.length > 0" class="section-title"
            >{{ $t('search.album')
            }}<router-link :to="`/search/${keywords}/albums`">{{
              $t('home.seeMore')
            }}</router-link></div
          >
          <CoverRow
            type="album"
            :items="albums.slice(0, 3)"
            sub-text="artist"
            :column-number="3"
            sub-text-font-size="14px"
            gap="34px 24px"
            :play-button-size="26"
          />
        </div>
      </div>

      <div v-show="tracks.length > 0" class="tracks">
        <div class="section-title"
          >{{ $t('search.song')
          }}<router-link :to="`/search/${keywords}/tracks`">{{
            $t('home.seeMore')
          }}</router-link></div
        >
        <TrackList :tracks="tracks" type="tracklist" />
      </div>

      <div v-show="musicVideos.length > 0" class="music-videos">
        <div class="section-title"
          >{{ $t('search.mv')
          }}<router-link :to="`/search/${keywords}/music-videos`">{{
            $t('home.seeMore')
          }}</router-link></div
        >
        <MvRow :mvs="musicVideos.slice(0, 5)" />
      </div>

      <div v-show="playlists.length > 0" class="playlists">
        <div class="section-title"
          >{{ $t('search.playlist')
          }}<router-link :to="`/search/${keywords}/playlists`">{{
            $t('home.seeMore')
          }}</router-link></div
        >
        <CoverRow
          type="playlist"
          :items="playlists.slice(0, 12)"
          sub-text="title"
          :column-number="6"
          sub-text-font-size="14px"
          gap="34px 24px"
          :play-button-size="26"
        />
      </div>

      <div v-show="!haveResult" class="no-results">
        <div
          ><svg-icon icon-class="search" />
          {{
            keywords.length === 0 ? '输入关键字搜索' : $t('search.noResult')
          }}</div
        >
      </div>
    </template>

    <div v-else class="qq-search">
      <div v-if="qqError" class="qq-status">
        <div>{{ qqError }}</div>
        <router-link v-if="qqExpired" to="/login/qq?reason=expired"
          >重新扫码登录</router-link
        >
      </div>
      <template v-else>
        <div v-show="qqArtists.length > 0 || qqAlbums.length > 0" class="row">
          <div v-show="qqArtists.length > 0" class="artists">
            <div class="section-title">{{ $t('search.artist') }}</div>
            <CoverRow
              type="artist"
              :column-number="3"
              :items="qqArtists.slice(0, 3)"
              gap="34px 24px"
              link-prefix="qq/"
            />
          </div>
          <div class="albums">
            <div v-show="qqAlbums.length > 0" class="section-title">{{
              $t('search.album')
            }}</div>
            <CoverRow
              type="album"
              :items="qqAlbums.slice(0, 3)"
              sub-text="artist"
              :column-number="3"
              sub-text-font-size="14px"
              gap="34px 24px"
              :play-button-size="26"
              link-prefix="qq/"
            />
          </div>
        </div>

        <div v-show="qqTracks.length > 0" class="tracks">
          <div class="section-title">{{ $t('search.song') }}</div>
          <ReadOnlyTrackList
            :tracks="qqTracks"
            :loading="qqLoading"
            :total="qqTotal"
            :empty-text="qqEmptyText"
            list-type="tracklist"
            :playable="true"
            title="双击播放（免费曲目可直接播放，VIP/付费曲目需登录 QQ）"
            @play="playQQTrackInSearch"
          />
          <div v-if="qqHasMore" class="qq-load-more">
            <button type="button" :disabled="qqLoadingMore" @click="loadMoreQQ">
              {{ qqLoadingMore ? '加载中...' : '加载更多' }}
            </button>
          </div>
        </div>

        <div v-show="qqPlaylists.length > 0" class="playlists">
          <div class="section-title">{{ $t('search.playlist') }}</div>
          <CoverRow
            type="playlist"
            :items="qqPlaylists.slice(0, 12)"
            sub-text="creator"
            :column-number="6"
            sub-text-font-size="14px"
            gap="34px 24px"
            :play-button-size="26"
            :link-query="{ source: 'qq' }"
          />
        </div>
      </template>
    </div>
  </div>
</template>

<script>
import { mapActions } from 'vuex';
import { getTrackDetail } from '@/api/track';
import { search } from '@/api/others';
import { invokeProvider } from '@/services/music';
import NProgress from 'nprogress';

import TrackList from '@/components/TrackList.vue';
import MvRow from '@/components/MvRow.vue';
import CoverRow from '@/components/CoverRow.vue';
import ReadOnlyTrackList from '@/components/ReadOnlyTrackList.vue';

// 只回显固定中文状态，绝不展示上游原始响应、堆栈或会话秘密（03 §10.4）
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
const QQ_ERROR_FALLBACK = '搜索失败，请稍后再试';
const QQ_SEARCH_PAGE_SIZE = 50;

export default {
  name: 'Search',
  components: {
    TrackList,
    MvRow,
    CoverRow,
    ReadOnlyTrackList,
  },
  data() {
    return {
      show: false,
      tracks: [],
      artists: [],
      albums: [],
      playlists: [],
      musicVideos: [],
      generation: 0,
      ncmTimer: null,
      needsReload: false,
      leftGeneration: null,
      qqTracks: [],
      qqAlbums: [],
      qqArtists: [],
      qqPlaylists: [],
      qqTotal: null,
      qqLoading: false,
      qqLoadingMore: false,
      qqOffset: 0,
      qqHasMore: false,
      qqError: '',
      qqExpired: false,
    };
  },
  computed: {
    keywords() {
      return this.$route.params.keywords ?? '';
    },
    isQQ() {
      return this.$store.state.data.activeSource === 'qq';
    },
    haveResult() {
      return (
        this.tracks.length +
          this.artists.length +
          this.albums.length +
          this.playlists.length +
          this.musicVideos.length >
        0
      );
    },
    qqEmptyText() {
      return this.keywords.trim().length === 0
        ? '输入关键字搜索'
        : '没有找到相关歌曲';
    },
  },
  watch: {
    keywords: function (newKeywords) {
      // 网易云空关键词沿用原行为不发请求，但仍作废在途响应
      if (!this.isQQ && newKeywords.length === 0) {
        this.generation += 1;
        return;
      }
      this.getData();
    },
    isQQ: function () {
      // 空关键词切平台：只作废在途响应并清状态，不发任何请求
      if (this.keywords.length === 0) {
        this.generation += 1;
        this.resetQQ();
        this.resetNcm();
        this.clearNcmTimer();
        return;
      }
      this.getData();
    },
  },
  created() {
    this.getData();
  },
  beforeDestroy() {
    // 销毁后任何迟到响应都不得再写状态
    this.generation += 1;
    this.clearNcmTimer();
  },
  deactivated() {
    // keepAlive 缓存离场：同样作废在途响应，回到页面时不会写入旧结果
    this.generation += 1;
    this.clearNcmTimer();
    this.needsReload = true;
    // 离场快照：返回时若 generation 已变，说明 watcher 已先行请求过
    this.leftGeneration = this.generation;
  },
  activated() {
    // 离场时丢弃过响应，回到同 keywords 页面 watcher 不会再触发，必须主动补拉
    if (!this.needsReload) return;
    this.needsReload = false;
    if (this.isQQ || this.keywords.length > 0) {
      this.$nextTick(() => {
        // generation 已离开快照 → watcher/其它 getData 已按当前状态请求过，直接放弃重拉
        if (this.generation !== this.leftGeneration) return;
        this.leftGeneration = null;
        this.getData();
      });
      return;
    }
    // 网易云空关键词：不发 5 组请求，只回到输入提示，避免停在 show=false 白屏
    this.leftGeneration = null;
    this.resetNcm();
    this.show = true;
  },
  methods: {
    ...mapActions(['showToast']),
    playQQTrackInSearch(track) {
      // 只写入 QQ 播放队列，绝不把 QQ 曲目混入网易云队列或触发网易云请求
      if (!this.isQQ || !track || track.source !== 'qq') return;
      this.$store.state.player.playQQTrack(track, this.qqTracks, 0);
    },
    search(type = 'all', generation = this.generation) {
      let showToast = this.showToast;
      const typeTable = {
        all: 1018,
        musicVideos: 1004,
        tracks: 1,
        albums: 10,
        artists: 100,
        playlists: 1000,
      };
      return search({
        keywords: this.keywords,
        type: typeTable[type],
        limit: 16,
      })
        .then(result => {
          return { result: result.result, type };
        })
        .catch(err => {
          // 切平台/改词后的迟到失败不得再弹上游原始信息（可能含秘密）
          if (generation !== this.generation) return;
          const message =
            err?.response?.data?.msg || err?.response?.data?.message;
          if (message) showToast(message);
        });
    },
    getData() {
      // 关键词/平台每次变化都换 generation，旧响应回来必须丢弃
      const generation = (this.generation += 1);
      this.clearNcmTimer();
      if (this.isQQ) {
        // QQ 分支：清空网易云数组，且绝不发出任何 NCM 请求
        this.resetNcm();
        NProgress.done();
        return this.searchQQ(generation);
      }
      this.resetQQ();
      this.ncmTimer = setTimeout(() => {
        this.ncmTimer = null;
        if (!this.show) NProgress.start();
      }, 1000);
      // 已有当前关键词结果时保持显示、后台静默刷新，避免切回页面整页闪白
      const hasCurrentResults =
        this.keywords.trim().length > 0 &&
        (this.tracks.length > 0 ||
          this.artists.length > 0 ||
          this.albums.length > 0 ||
          this.playlists.length > 0 ||
          this.musicVideos.length > 0);
      if (!hasCurrentResults) this.show = false;

      const requestAll = requests => {
        const keywords = this.keywords;
        Promise.all(requests).then(results => {
          if (keywords != this.keywords || generation !== this.generation) {
            return;
          }
          results.map(result => {
            if (!result) return;
            const searchType = result.type;
            if (result.result === undefined) return;
            result = result.result;
            switch (searchType) {
              case 'all':
                this.result = result;
                break;
              case 'musicVideos':
                this.musicVideos = result.mvs ?? [];
                break;
              case 'artists':
                this.artists = result.artists ?? [];
                break;
              case 'albums':
                this.albums = result.albums ?? [];
                break;
              case 'tracks':
                this.tracks = result.songs ?? [];
                this.getTracksDetail(generation);
                break;
              case 'playlists':
                this.playlists = result.playlists ?? [];
                break;
            }
          });
          NProgress.done();
          this.show = true;
        });
      };

      const requests = [
        this.search('artists', generation),
        this.search('albums', generation),
        this.search('tracks', generation),
      ];
      const requests2 = [
        this.search('musicVideos', generation),
        this.search('playlists', generation),
      ];

      requestAll(requests);
      requestAll(requests2);
    },
    getTracksDetail(generation) {
      const trackIDs = this.tracks.map(t => t.id);
      if (trackIDs.length === 0) return;
      getTrackDetail(trackIDs.join(',')).then(result => {
        if (generation !== this.generation) return;
        this.tracks = result.songs;
      });
    },
    resetNcm() {
      this.tracks = [];
      this.artists = [];
      this.albums = [];
      this.playlists = [];
      this.musicVideos = [];
    },
    clearNcmTimer() {
      if (this.ncmTimer !== null) clearTimeout(this.ncmTimer);
      this.ncmTimer = null;
    },
    resetQQ() {
      this.qqTracks = [];
      this.qqAlbums = [];
      this.qqArtists = [];
      this.qqPlaylists = [];
      this.qqTotal = null;
      this.qqLoading = false;
      this.qqLoadingMore = false;
      this.qqOffset = 0;
      this.qqHasMore = false;
      this.qqError = '';
      this.qqExpired = false;
    },
    async invokeQQ(action, params) {
      try {
        return await invokeProvider('qq', action, params);
      } catch (e) {
        return null;
      }
    },
    async searchQQ(generation) {
      this.show = true;
      this.resetQQ();
      if (this.keywords.trim().length === 0) return;
      this.qqLoading = true;
      // 四类结果并行取：歌曲是主结果先渲染，专辑/歌手/歌单分区随后补上，
      // 其余分区失败或慢都不影响歌曲结果
      const tracksPromise = this.invokeQQ('search.tracks', {
        keywords: this.keywords,
        limit: QQ_SEARCH_PAGE_SIZE,
        offset: 0,
      });
      Promise.all([
        this.invokeQQ('search.albums', {
          keywords: this.keywords,
          limit: 10,
          offset: 0,
        }),
        this.invokeQQ('search.artists', {
          keywords: this.keywords,
          limit: 10,
          offset: 0,
        }),
        this.invokeQQ('search.playlists', {
          keywords: this.keywords,
          limit: 12,
          offset: 0,
        }),
      ]).then(([albumsRes, artistsRes, playlistsRes]) => {
        if (generation !== this.generation) return;
        this.qqAlbums = Array.isArray(albumsRes?.data?.albums)
          ? albumsRes.data.albums
          : [];
        this.qqArtists = Array.isArray(artistsRes?.data?.artists)
          ? artistsRes.data.artists
          : [];
        this.qqPlaylists = Array.isArray(playlistsRes?.data?.playlists)
          ? playlistsRes.data.playlists
          : [];
      });
      // invokeProvider 契约永不 reject；trim/limit/offset 合法性由 A2 registry 校验
      const response = await tracksPromise;
      // 失配即丢弃：不覆盖新关键词或新平台的结果
      if (generation !== this.generation) return;
      this.qqLoading = false;
      if (!response?.ok) {
        this.showQQError(response?.error?.code);
        return;
      }
      const tracks = response.data?.tracks;
      if (
        !Array.isArray(tracks) ||
        !tracks.every(track => track && typeof track === 'object')
      ) {
        this.showQQError('PARSE_ERROR');
        return;
      }
      this.qqTracks = tracks;
      this.qqOffset = tracks.length;
      // total 未知或非法时保持 null 由组件隐藏，绝不拿已加载条数冒充总数
      const total = response.data.total;
      this.qqTotal = Number.isFinite(total) && total >= 0 ? total : null;
      // total 未知时按本页是否取满判断是否还有下一页
      this.qqHasMore =
        this.qqTotal !== null
          ? this.qqOffset < this.qqTotal
          : tracks.length >= QQ_SEARCH_PAGE_SIZE;
    },
    async loadMoreQQ() {
      if (this.qqLoadingMore || !this.qqHasMore) return;
      const generation = this.generation;
      this.qqLoadingMore = true;
      let response = null;
      try {
        response = await invokeProvider('qq', 'search.tracks', {
          keywords: this.keywords,
          limit: QQ_SEARCH_PAGE_SIZE,
          offset: this.qqOffset,
        });
      } catch (e) {
        response = null;
      }
      if (generation !== this.generation) return;
      this.qqLoadingMore = false;
      if (!response?.ok) {
        this.showQQError(response?.error?.code);
        return;
      }
      const tracks = response.data?.tracks;
      if (
        !Array.isArray(tracks) ||
        !tracks.every(track => track && typeof track === 'object')
      ) {
        this.showQQError('PARSE_ERROR');
        return;
      }
      // 追加去重：上游翻页可能重复同一条
      const known = new Set(this.qqTracks.map(track => String(track.id)));
      const merged = this.qqTracks.concat(
        tracks.filter(track => !known.has(String(track.id)))
      );
      this.qqTracks = merged;
      this.qqOffset += tracks.length;
      const total = response.data.total;
      this.qqTotal = Number.isFinite(total) && total >= 0 ? total : null;
      this.qqHasMore =
        this.qqTotal !== null
          ? this.qqOffset < this.qqTotal
          : tracks.length >= QQ_SEARCH_PAGE_SIZE;
    },
    showQQError(code) {
      this.qqTracks = [];
      this.qqTotal = null;
      this.qqError = QQ_ERROR_MESSAGES[code] || QQ_ERROR_FALLBACK;
      this.qqExpired = code === 'SESSION_EXPIRED';
    },
  },
};
</script>

<style lang="scss" scoped>
.section-title {
  font-weight: 600;
  font-size: 22px;
  opacity: 0.88;
  color: var(--color-text);
  margin-bottom: 16px;

  display: flex;
  justify-content: space-between;
  align-items: center;
  a {
    font-size: 13px;
    font-weight: 600;
    opacity: 0.68;
  }
}

.row {
  display: flex;
  flex-wrap: wrap;
  margin-top: 32px;

  .artists {
    flex: 1;
    margin-right: 8rem;
  }
  .albums {
    flex: 1;
  }
}

.tracks,
.music-videos,
.playlists {
  margin-top: 46px;
}

.qq-search {
  margin-top: 32px;
}

.qq-status {
  padding: 48px 0;
  text-align: center;
  font-size: 16px;
  color: var(--color-text);
  opacity: 0.68;

  a {
    display: inline-block;
    margin-top: 12px;
    font-size: 13px;
    font-weight: 600;
  }
}

.no-results {
  position: absolute;
  top: 64px;
  right: 0;
  left: 0;
  bottom: 64px;
  font-size: 24px;
  color: var(--color-text);
  opacity: 0.38;
  display: flex;
  justify-content: center;
  align-items: center;
  div {
    display: flex;
    align-items: center;
  }
  .svg-icon {
    height: 24px;
    width: 24px;
    margin-right: 16px;
  }
}
</style>
