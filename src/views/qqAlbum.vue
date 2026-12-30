<template>
  <div class="qq-album">
    <div v-if="loading" class="qq-status">加载中...</div>
    <div v-else-if="error" class="qq-status">
      <div>{{ error }}</div>
      <button type="button" @click="load">重试</button>
    </div>
    <template v-else>
      <div class="qq-album-info">
        <AppImage
          class="qq-cover"
          :src="album.cover || ''"
          :size="0"
          source="qq"
          fallback="cover"
          :lazy="false"
        />
        <div class="qq-info">
          <h1>{{ album.name || '' }}</h1>
          <div class="qq-artist">
            <router-link
              v-if="album.artist && album.artist.id"
              :to="`/qq/artist/${album.artist.id}`"
              >{{ album.artist.name }}</router-link
            >
            <span v-else>{{ (album.artist && album.artist.name) || '' }}</span>
          </div>
          <div class="qq-meta">
            <span v-if="album.publishDate">{{ album.publishDate }}</span>
            <span v-if="album.company">{{ album.company }}</span>
            <span v-if="album.genre">{{ album.genre }}</span>
            <span>{{ album.total }} 首</span>
          </div>
          <div v-if="album.description" class="qq-description">
            {{ album.description }}
          </div>
        </div>
      </div>
      <ReadOnlyTrackList
        :tracks="album.tracks"
        :loading="false"
        :playable="true"
        :show-album="false"
        list-type="album"
        @play="playTrack"
      />
    </template>
  </div>
</template>

<script>
import AppImage from '@/components/AppImage.vue';
import ReadOnlyTrackList from '@/components/ReadOnlyTrackList.vue';
import { invokeProvider } from '@/services/music';

const QQ_ERROR_MESSAGES = {
  PROVIDER_UNAVAILABLE: 'QQ音乐暂不可用',
  RATE_LIMITED: '请求过于频繁，请稍后再试',
  PARSE_ERROR: '平台接口可能已变更，请稍后再试',
  UPSTREAM_ERROR: '平台服务异常，请稍后再试',
  NETWORK_ERROR: '网络异常，请稍后再试',
};

export default {
  name: 'QQAlbum',
  components: { AppImage, ReadOnlyTrackList },
  data() {
    return {
      loading: false,
      error: '',
      album: {
        id: '',
        name: '',
        cover: '',
        description: '',
        company: '',
        publishDate: '',
        genre: '',
        artist: { id: '', name: '' },
        total: 0,
        tracks: [],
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
        response = await invokeProvider('qq', 'album.detail', { id });
      } catch (e) {
        response = null;
      }
      if (!response || !response.ok) {
        const code = response && response.error && response.error.code;
        this.error = QQ_ERROR_MESSAGES[code] || '专辑加载失败，请稍后重试';
        this.loading = false;
        return;
      }
      this.applyAlbum(response.data);
      this.loading = false;
    },
    applyAlbum(album) {
      const source = album && typeof album === 'object' ? album : {};
      this.album = {
        id: source.id || this.$route.params.id || '',
        name: source.name || '',
        cover: source.cover || '',
        description: source.description || '',
        company: source.company || '',
        publishDate: source.publishDate || '',
        genre: source.genre || '',
        artist: {
          id: (source.artist && source.artist.id) || '',
          name: (source.artist && source.artist.name) || '',
        },
        total: Number(source.total) || 0,
        tracks: Array.isArray(source.tracks) ? source.tracks : [],
      };
    },
    playTrack(track) {
      if (!track || track.source !== 'qq') return;
      this.$store.state.player.playQQTrack(
        track,
        this.album.tracks,
        this.$route.params.id
      );
    },
  },
};
</script>

<style lang="scss" scoped>
.qq-album {
  padding: 0 32px 32px;
  color: var(--color-text);
}
.qq-album-info {
  display: flex;
  align-items: flex-end;
  padding: 32px 0 24px;
}
.qq-cover {
  width: 224px;
  height: 224px;
  border-radius: 8px;
  flex-shrink: 0;
}
.qq-info {
  padding-left: 24px;
  flex: 1;
  min-width: 0;
}
h1 {
  font-size: 24px;
  margin: 0 0 8px;
}
.qq-artist {
  font-size: 14px;
  a {
    color: var(--color-text);
    text-decoration: underline;
  }
}
.qq-meta {
  display: flex;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--color-secondary);
  margin-top: 8px;
  span {
    margin-right: 12px;
  }
}
.qq-description {
  margin-top: 12px;
  font-size: 12px;
  color: var(--color-secondary);
  max-height: 88px;
  overflow: hidden;
  white-space: pre-wrap;
}
.qq-status {
  padding: 64px 0;
  text-align: center;
  color: var(--color-secondary);
}
</style>
