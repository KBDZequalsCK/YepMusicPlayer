<template>
  <div class="explore-page">
    <div v-if="isQQ" class="qq-explore">
      <h1>发现 QQ 音乐</h1>
      <div class="buttons">
        <div
          v-for="category in qqCategories"
          :key="category"
          class="button"
          :class="{ active: category === activeCategory }"
          @click="goToCategory(category)"
        >
          {{ category }}
        </div>
        <router-link class="button" to="/search">搜索歌曲</router-link>
      </div>
      <div class="playlists">
        <div
          v-if="!qqLoading && activeCategory === '我的歌单' && qqMyNeedLogin"
          class="qq-empty"
        >
          登录 QQ 音乐后可查看我的歌单。
          <router-link to="/login/qq">扫码登录 QQ 音乐</router-link>
        </div>
        <template v-else>
          <ReadOnlyPlaylistGrid :playlists="qqItems" />
          <div v-if="qqLoading" class="qq-empty">正在加载 QQ 音乐内容...</div>
          <div v-else-if="qqError" class="qq-empty">{{ qqError }}</div>
          <div v-else-if="qqItems.length === 0" class="qq-empty">
            这里还没有歌单
          </div>
        </template>
      </div>
    </div>
    <template v-else>
      <h1>{{ $t('explore.explore') }}</h1>
      <div class="buttons">
        <div
          v-for="category in settings.enabledPlaylistCategories"
          :key="category"
          class="button"
          :class="{ active: category === activeCategory && !showCatOptions }"
          @click="goToCategory(category)"
        >
          {{ category }}
        </div>
        <div
          class="button more"
          :class="{ active: showCatOptions }"
          @click="showCatOptions = !showCatOptions"
        >
          <svg-icon icon-class="more"></svg-icon>
        </div>
      </div>

      <div v-show="showCatOptions" class="panel">
        <div v-for="bigCat in allBigCats" :key="bigCat" class="big-cat">
          <div class="name">{{ bigCat }}</div>
          <div class="cats">
            <div
              v-for="cat in getCatsByBigCat(bigCat)"
              :key="cat.name"
              class="cat"
              :class="{
                active: settings.enabledPlaylistCategories.includes(cat.name),
              }"
              @click="toggleCat(cat.name)"
              ><span>{{ cat.name }}</span></div
            >
          </div>
        </div>
      </div>

      <div class="playlists">
        <CoverRow
          type="playlist"
          :items="playlists"
          :sub-text="subText"
          :show-play-button="true"
          :show-play-count="activeCategory !== '排行榜' ? true : false"
          :image-size="activeCategory !== '排行榜' ? 512 : 1024"
        />
      </div>
      <div
        v-show="['推荐歌单', '排行榜'].includes(activeCategory) === false"
        class="load-more"
      >
        <ButtonTwoTone
          v-show="showLoadMoreButton && hasMore"
          color="grey"
          :loading="loadingMore"
          @click.native="getPlaylist"
          >{{ $t('explore.loadMore') }}</ButtonTwoTone
        >
      </div>
    </template>
  </div>
</template>

<script>
import { mapState, mapMutations } from 'vuex';
import NProgress from 'nprogress';
import { topPlaylist, highQualityPlaylist, toplists } from '@/api/playlist';
import { playlistCategories } from '@/utils/staticData';
import { getRecommendPlayList } from '@/utils/playList';
import { invokeProvider } from '@/services/music';

import ButtonTwoTone from '@/components/ButtonTwoTone.vue';
import CoverRow from '@/components/CoverRow.vue';
import SvgIcon from '@/components/SvgIcon.vue';
import ReadOnlyPlaylistGrid from '@/components/ReadOnlyPlaylistGrid.vue';

export default {
  name: 'Explore',
  components: {
    CoverRow,
    ButtonTwoTone,
    SvgIcon,
    ReadOnlyPlaylistGrid,
  },
  beforeRouteUpdate(to, from, next) {
    if (this.isQQ) {
      this.activeCategory = to.query.category || '推荐歌单';
      const targetItems =
        this.activeCategory === '我的歌单'
          ? this.qqPlaylists
          : this.qqRecommendations;
      if (targetItems.length === 0 && !this.qqLoading) this.loadQQData();
      next();
      return;
    }
    this.showLoadMoreButton = false;
    this.hasMore = true;
    this.playlists = [];
    this.offset = 1;
    this.activeCategory = to.query.category;
    this.getPlaylist();
    next();
  },
  data() {
    return {
      show: false,
      playlists: [],
      activeCategory: '全部',
      loadingMore: false,
      showLoadMoreButton: false,
      hasMore: true,
      allBigCats: ['语种', '风格', '场景', '情感', '主题'],
      showCatOptions: false,
      qqCategories: ['推荐歌单', '我的歌单'],
      qqRecommendations: [],
      qqPlaylists: [],
      qqMyNeedLogin: false,
      qqLoading: false,
      lastQQLoadedAt: 0,
      qqError: '',
    };
  },
  computed: {
    ...mapState(['settings', 'data']),
    isQQ() {
      return this.data.activeSource === 'qq';
    },
    qqItems() {
      return this.activeCategory === '我的歌单'
        ? this.qqPlaylists
        : this.qqRecommendations;
    },
    subText() {
      if (this.activeCategory === '排行榜') return 'updateFrequency';
      if (this.activeCategory === '推荐歌单') return 'copywriter';
      return 'none';
    },
  },
  watch: {
    isQQ(value, oldValue) {
      if (value !== oldValue) this.loadData();
    },
  },
  activated() {
    if (this.isQQ) {
      this.activeCategory = this.$route.query.category || '推荐歌单';
      this.ensureQQData();
    } else {
      this.loadData();
    }
    this.$parent.$refs.scrollbar.restorePosition();
  },
  methods: {
    ...mapMutations(['togglePlaylistCategory']),
    loadData() {
      if (this.isQQ) {
        this.activeCategory = this.$route.query.category || '推荐歌单';
        this.loadQQData();
        return;
      }
      setTimeout(() => {
        if (!this.show) NProgress.start();
      }, 1000);
      const queryCategory = this.$route.query.category;
      if (queryCategory === undefined) {
        this.playlists = [];
        this.activeCategory = '全部';
      } else {
        this.activeCategory = queryCategory;
      }
      this.getPlaylist();
    },
    goToCategory(Category) {
      this.showCatOptions = false;
      this.$router.push({ name: 'explore', query: { category: Category } });
    },
    ensureQQData() {
      const fresh =
        this.lastQQLoadedAt > 0 &&
        Date.now() - this.lastQQLoadedAt < 30000 &&
        (this.qqRecommendations.length > 0 || this.qqPlaylists.length > 0);
      if (fresh && !this.qqError) {
        this.show = true;
        NProgress.done();
        return;
      }
      this.loadQQData();
    },
    async loadQQData() {
      this.qqLoading = true;
      this.qqError = '';
      const fallback = { ok: false };
      const recommendTask = invokeProvider('qq', 'playlist.recommend', {
        limit: 20,
      })
        .then(recommendations => {
          this.qqRecommendations =
            recommendations && recommendations.ok
              ? recommendations.data || []
              : [];
          this.show = true;
          return recommendations || fallback;
        })
        .catch(() => fallback);
      const listTask = invokeProvider('qq', 'playlist.list', { limit: 100 })
        .then(playlists => {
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
    updatePlaylist(playlists) {
      this.playlists.push(...playlists);
      this.loadingMore = false;
      this.showLoadMoreButton = true;
      NProgress.done();
      this.show = true;
    },
    getPlaylist() {
      this.loadingMore = true;
      if (this.activeCategory === '推荐歌单') {
        return this.getRecommendPlayList();
      }
      if (this.activeCategory === '精品歌单') {
        return this.getHighQualityPlaylist();
      }
      if (this.activeCategory === '排行榜') {
        return this.getTopLists();
      }
      return this.getTopPlayList();
    },
    getRecommendPlayList() {
      getRecommendPlayList(100, true).then(list => {
        this.playlists = [];
        this.updatePlaylist(list);
      });
    },
    getHighQualityPlaylist() {
      let playlists = this.playlists;
      let before =
        playlists.length !== 0 ? playlists[playlists.length - 1].updateTime : 0;
      highQualityPlaylist({ limit: 50, before }).then(data => {
        this.updatePlaylist(data.playlists);
        this.hasMore = data.more;
      });
    },
    getTopLists() {
      toplists().then(data => {
        this.playlists = [];
        this.updatePlaylist(data.list);
      });
    },
    getTopPlayList() {
      topPlaylist({
        cat: this.activeCategory,
        offset: this.playlists.length,
      }).then(data => {
        this.updatePlaylist(data.playlists);
        this.hasMore = data.more;
      });
    },
    getCatsByBigCat(name) {
      return playlistCategories.filter(c => c.bigCat === name);
    },
    toggleCat(name) {
      this.togglePlaylistCategory(name);
    },
  },
};
</script>

<style lang="scss" scoped>
h1 {
  color: var(--color-text);
  font-size: 56px;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
}
.button {
  user-select: none;
  cursor: pointer;
  padding: 8px 16px;
  margin: 10px 16px 6px 0;
  display: flex;
  justify-content: center;
  align-items: center;
  font-weight: 600;
  font-size: 18px;
  border-radius: 10px;
  background-color: var(--color-secondary-bg);
  color: var(--color-secondary);
  transition: 0.2s;

  &:hover {
    background-color: var(--color-primary-bg);
    color: var(--color-primary);
  }
}
.button.active {
  background-color: var(--color-primary-bg);
  color: var(--color-primary);
}
.panel {
  margin-top: 10px;
  background: var(--color-secondary-bg);
  border-radius: 10px;
  padding: 8px;
  color: var(--color-text);

  .big-cat {
    display: flex;
    margin-bottom: 32px;
  }

  .name {
    font-size: 24px;
    font-weight: 700;
    opacity: 0.68;
    margin-left: 24px;
    min-width: 54px;
    height: 26px;
    margin-top: 8px;
  }
  .cats {
    margin-left: 24px;
    display: flex;
    flex-wrap: wrap;
  }
  .cat {
    user-select: none;
    margin: 4px 0px 0 0;
    display: flex;
    // justify-content: center;
    align-items: center;
    font-weight: 500;
    font-size: 16px;
    transition: 0.2s;
    min-width: 98px;

    span {
      display: flex;
      justify-content: center;
      align-items: center;
      cursor: pointer;
      padding: 6px 12px;
      height: 26px;
      border-radius: 10px;
      opacity: 0.88;
      &:hover {
        opacity: 1;
        background-color: var(--color-primary-bg);
        color: var(--color-primary);
      }
    }
  }
  .cat.active {
    color: var(--color-primary);
  }
}

.playlists {
  margin-top: 24px;
}

.load-more {
  display: flex;
  justify-content: center;
  margin-top: 32px;
}

.button.more {
  .svg-icon {
    height: 24px;
    width: 24px;
  }
}
</style>
