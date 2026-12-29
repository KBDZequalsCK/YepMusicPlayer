<template>
  <div v-show="show" class="home">
    <div v-if="isQQ" class="qq-home">
      <div class="index-row first-row">
        <div class="title">
          QQ 音乐推荐歌单
          <router-link to="/explore?category=推荐歌单">发现更多</router-link>
        </div>
        <ReadOnlyPlaylistGrid :playlists="qqRecommendations" />
        <div
          v-if="!qqLoading && qqRecommendations.length === 0"
          class="qq-empty"
        >
          暂无推荐歌单
        </div>
      </div>
      <div class="index-row">
        <div class="title">
          我的 QQ 歌单
          <router-link to="/explore?category=我的歌单">查看全部</router-link>
        </div>
        <ReadOnlyPlaylistGrid :playlists="qqPlaylists" />
        <div v-if="!qqLoading && qqMyNeedLogin" class="qq-empty">
          登录 QQ 音乐后可查看我的歌单，上方 QQ 公开歌单可直接浏览。
          <router-link to="/login/qq">扫码登录 QQ 音乐</router-link>
        </div>
        <div
          v-else-if="!qqLoading && qqPlaylists.length === 0"
          class="qq-empty"
        >
          还没有可显示的 QQ 歌单
        </div>
      </div>
      <div class="qq-search-link">
        <router-link to="/search">搜索 QQ 音乐</router-link>
        <span v-if="qqError">{{ qqError }}</span>
      </div>
    </div>
    <div v-else>
      <div
        v-if="settings.showPlaylistsByAppleMusic !== false"
        class="index-row first-row"
      >
        <div class="title"> by Apple Music </div>
        <CoverRow
          :type="'playlist'"
          :items="byAppleMusic"
          sub-text="appleMusic"
          :image-size="1024"
        />
      </div>
      <div class="index-row">
        <div class="title">
          {{ $t('home.recommendPlaylist') }}
          <router-link to="/explore?category=推荐歌单">{{
            $t('home.seeMore')
          }}</router-link>
        </div>
        <CoverRow
          :type="'playlist'"
          :items="recommendPlaylist.items"
          sub-text="copywriter"
        />
      </div>
      <div class="index-row">
        <div class="title"> For You </div>
        <div class="for-you-row">
          <DailyTracksCard ref="DailyTracksCard" />
          <FMCard />
        </div>
      </div>
      <div class="index-row">
        <div class="title">{{ $t('home.recommendArtist') }}</div>
        <CoverRow
          type="artist"
          :column-number="6"
          :items="recommendArtists.items"
        />
      </div>
      <div class="index-row">
        <div class="title">
          {{ $t('home.newAlbum') }}
          <router-link to="/new-album">{{ $t('home.seeMore') }}</router-link>
        </div>
        <CoverRow
          type="album"
          :items="newReleasesAlbum.items"
          sub-text="artist"
        />
      </div>
      <div class="index-row">
        <div class="title">
          {{ $t('home.charts') }}
          <router-link to="/explore?category=排行榜">{{
            $t('home.seeMore')
          }}</router-link>
        </div>
        <CoverRow
          type="playlist"
          :items="topList.items"
          sub-text="updateFrequency"
          :image-size="1024"
        />
      </div>
    </div>
  </div>
</template>

<script>
import { toplists } from '@/api/playlist';
import { toplistOfArtists } from '@/api/artist';
import { newAlbums } from '@/api/album';
import { byAppleMusic } from '@/utils/staticData';
import { getRecommendPlayList } from '@/utils/playList';
import NProgress from 'nprogress';
import { mapState } from 'vuex';
import { invokeProvider } from '@/services/music';
import CoverRow from '@/components/CoverRow.vue';
import FMCard from '@/components/FMCard.vue';
import DailyTracksCard from '@/components/DailyTracksCard.vue';
import ReadOnlyPlaylistGrid from '@/components/ReadOnlyPlaylistGrid.vue';

export default {
  name: 'Home',
  components: { CoverRow, FMCard, DailyTracksCard, ReadOnlyPlaylistGrid },
  data() {
    return {
      show: false,
      recommendPlaylist: { items: [] },
      newReleasesAlbum: { items: [] },
      topList: {
        items: [],
        ids: [19723756, 180106, 60198, 3812895, 60131],
      },
      recommendArtists: {
        items: [],
        indexs: [],
      },
      qqRecommendations: [],
      qqPlaylists: [],
      qqMyNeedLogin: false,
      qqLoading: false,
      lastQQLoadedAt: 0,
      qqError: '',
      qqGeneration: 0,
    };
  },
  computed: {
    ...mapState(['settings', 'data']),
    isQQ() {
      return this.data.activeSource === 'qq';
    },
    byAppleMusic() {
      return byAppleMusic;
    },
  },
  watch: {
    isQQ(value, oldValue) {
      // 切换平台后即使路由原地不变（如网易云首页 / → 未登录 QQ 首页 /），也等 DOM 分支更新后按当前平台重载数据
      if (value !== oldValue) this.$nextTick(() => this.loadData());
    },
  },
  activated() {
    if (this.isQQ) this.ensureQQData();
    else this.loadData();
    this.$parent.$refs.scrollbar.restorePosition();
  },
  methods: {
    loadData() {
      if (this.isQQ) return this.loadQQData();
      setTimeout(() => {
        if (!this.show) NProgress.start();
      }, 1000);
      getRecommendPlayList(10, false).then(items => {
        this.recommendPlaylist.items = items;
        NProgress.done();
        this.show = true;
      });
      newAlbums({
        area: this.settings.musicLanguage ?? 'ALL',
        limit: 10,
      }).then(data => {
        this.newReleasesAlbum.items = data.albums;
      });

      const toplistOfArtistsAreaTable = {
        all: null,
        zh: 1,
        ea: 2,
        jp: 4,
        kr: 3,
      };
      toplistOfArtists(
        toplistOfArtistsAreaTable[this.settings.musicLanguage ?? 'all']
      ).then(data => {
        let indexs = [];
        while (indexs.length < 6) {
          let tmp = ~~(Math.random() * 100);
          if (!indexs.includes(tmp)) indexs.push(tmp);
        }
        this.recommendArtists.indexs = indexs;
        this.recommendArtists.items = data.list.artists.filter((l, index) =>
          indexs.includes(index)
        );
      });
      toplists().then(data => {
        this.topList.items = data.list.filter(l =>
          this.topList.ids.includes(l.id)
        );
      });
      if (this.$refs.DailyTracksCard)
        this.$refs.DailyTracksCard.loadDailyTracks();
    },
    ensureQQData() {
      const fresh =
        this.lastQQLoadedAt > 0 &&
        Date.now() - this.lastQQLoadedAt < 30000 &&
        (this.qqRecommendations.length > 0 ||
          this.qqPlaylists.length > 0 ||
          this.qqMyNeedLogin);
      if (fresh && !this.qqError) {
        this.show = true;
        NProgress.done();
        return;
      }
      this.loadQQData();
    },
    async loadQQData() {
      const generation = ++this.qqGeneration;
      this.qqLoading = true;
      this.qqError = '';
      const fallback = { ok: false };
      const recommendTask = invokeProvider('qq', 'playlist.recommend', {
        limit: 10,
      })
        .then(recommendations => {
          if (generation !== this.qqGeneration || !this.isQQ) return fallback;
          this.qqRecommendations =
            recommendations && recommendations.ok
              ? recommendations.data || []
              : [];
          this.show = true;
          return recommendations || fallback;
        })
        .catch(() => fallback);
      const listTask = invokeProvider('qq', 'playlist.list', { limit: 50 })
        .then(playlists => {
          if (generation !== this.qqGeneration || !this.isQQ) return fallback;
          this.qqPlaylists =
            playlists && playlists.ok ? playlists.data || [] : [];
          this.qqMyNeedLogin = Boolean(
            playlists &&
              playlists.error &&
              playlists.error.code === 'NOT_LOGGED_IN'
          );
          this.show = true;
          return playlists || fallback;
        })
        .catch(() => fallback);
      const [recommendations, playlists] = await Promise.all([
        recommendTask,
        listTask,
      ]);
      if (generation !== this.qqGeneration || !this.isQQ) return;
      if (!recommendations.ok && !playlists.ok) {
        this.qqError =
          (recommendations.error && recommendations.error.message) ||
          (playlists.error && playlists.error.message) ||
          'QQ 音乐内容暂不可用';
      }
      this.qqLoading = false;
      this.lastQQLoadedAt = Date.now();
      this.show = true;
      NProgress.done();
    },
  },
};
</script>

<style lang="scss" scoped>
.index-row {
  margin-top: 54px;
}
.index-row.first-row {
  margin-top: 32px;
}
.playlists {
  display: flex;
  flex-wrap: wrap;
  margin: {
    right: -12px;
    left: -12px;
  }
  .index-playlist {
    margin: 12px 12px 24px 12px;
  }
}

.title {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  margin-bottom: 20px;
  font-size: 28px;
  font-weight: 700;
  color: var(--color-text);
  a {
    font-size: 13px;
    font-weight: 600;
    opacity: 0.68;
  }
}

footer {
  display: flex;
  justify-content: center;
  margin-top: 48px;
}

.for-you-row {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 24px;
  margin-bottom: 78px;
}
.qq-empty {
  color: var(--color-secondary);
  opacity: 0.72;
  padding: 12px 0;
}
.qq-search-link {
  display: flex;
  gap: 16px;
  margin: 32px 0 72px;
  color: var(--color-secondary);
}
</style>
