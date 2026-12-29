<template>
  <div class="qq-artist">
    <div v-if="loading" class="qq-status">加载中...</div>
    <div v-else-if="error" class="qq-status">
      <div>{{ error }}</div>
      <button type="button" @click="load">重试</button>
    </div>
    <template v-else>
      <div class="qq-artist-info">
        <AppImage
          class="qq-avatar"
          :src="artist.avatar || ''"
          :size="0"
          source="qq"
          fallback="avatar"
          :lazy="false"
        />
        <div class="qq-info">
          <h1>{{ artist.name || '' }}</h1>
          <div class="qq-meta">{{ artist.total }} 张专辑</div>
        </div>
      </div>
      <div class="qq-albums">
        <router-link
          v-for="album in artist.albums"
          :key="album.id"
          class="qq-album-card"
          :to="`/qq/album/${album.id}`"
        >
          <AppImage
            class="qq-album-cover"
            :src="album.cover || ''"
            :size="0"
            source="qq"
            fallback="cover"
          />
          <div class="qq-album-name">{{ album.name }}</div>
          <div class="qq-album-meta">
            <span v-if="album.type">{{ album.type }}</span>
            <span v-if="album.publishDate">{{ album.publishDate }}</span>
          </div>
        </router-link>
      </div>
      <div v-if="artist.albums.length === 0" class="qq-status">暂无专辑</div>
    </template>
  </div>
</template>

<script>
import AppImage from '@/components/AppImage.vue';
import { invokeProvider } from '@/services/music';

const QQ_ERROR_MESSAGES = {
  PROVIDER_UNAVAILABLE: 'QQ音乐暂不可用',
  RATE_LIMITED: '请求过于频繁，请稍后再试',
  PARSE_ERROR: '平台接口可能已变更，请稍后再试',
  UPSTREAM_ERROR: '平台服务异常，请稍后再试',
  NETWORK_ERROR: '网络异常，请稍后再试',
};

export default {
  name: 'QQArtist',
  components: { AppImage },
  data() {
    return {
      loading: false,
      error: '',
      artist: {
        id: '',
        name: '',
        avatar: '',
        total: 0,
        albums: [],
      },
    };
  },
  watch: {
    $route: 'load',
  },
  created() {
    this.load();
  },
  methods: {
    async load() {
      const id = this.$route.params.id;
      if (!id) return;
      this.loading = true;
      this.error = '';
      let response = null;
      try {
        // invokeProvider 契约永不 reject，成功与否看信封 ok/error.code
        response = await invokeProvider('qq', 'artist.detail', { id });
      } catch (e) {
        response = null;
      }
      if (!response || !response.ok) {
        const code = response && response.error && response.error.code;
        this.error = QQ_ERROR_MESSAGES[code] || '歌手加载失败，请稍后重试';
        this.loading = false;
        return;
      }
      this.applyArtist(response.data);
      this.loading = false;
    },
    applyArtist(artist) {
      const source = artist && typeof artist === 'object' ? artist : {};
      this.artist = {
        id: source.id || this.$route.params.id || '',
        name: source.name || '',
        avatar: source.avatar || '',
        total: Number(source.total) || 0,
        albums: Array.isArray(source.albums) ? source.albums : [],
      };
    },
  },
};
</script>

<style lang="scss" scoped>
.qq-artist {
  padding: 0 32px 32px;
  color: var(--color-text);
}
.qq-artist-info {
  display: flex;
  align-items: flex-end;
  padding: 32px 0 24px;
}
.qq-avatar {
  width: 160px;
  height: 160px;
  border-radius: 50%;
  flex-shrink: 0;
}
.qq-info {
  padding-left: 24px;
}
h1 {
  font-size: 24px;
  margin: 0 0 8px;
}
.qq-meta {
  font-size: 12px;
  color: var(--color-secondary);
}
.qq-albums {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 24px 16px;
}
.qq-album-card {
  color: var(--color-text);
  text-decoration: none;
  &:hover .qq-album-name {
    text-decoration: underline;
  }
}
.qq-album-cover {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 1 / 1;
  border-radius: 8px;
  object-fit: cover;
}
.qq-album-name {
  margin-top: 8px;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.qq-album-meta {
  margin-top: 4px;
  font-size: 12px;
  color: var(--color-secondary);
  display: flex;
  flex-wrap: wrap;
  span {
    margin-right: 8px;
  }
}
.qq-status {
  padding: 64px 0;
  text-align: center;
  color: var(--color-secondary);
}
</style>
