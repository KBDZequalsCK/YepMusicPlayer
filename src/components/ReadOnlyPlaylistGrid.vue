<template>
  <section class="readonly-playlist-grid" aria-label="QQ音乐歌单列表">
    <div v-if="loading && playlists.length === 0" class="grid-status">
      加载中...
    </div>
    <div v-else-if="playlists.length === 0" class="grid-status">
      {{ emptyText }}
    </div>
    <div v-else class="playlist-items">
      <div
        v-for="playlist in playlists"
        :key="playlist.uid"
        class="readonly-playlist"
      >
        <router-link :to="playlistLink(playlist)" class="playlist-link">
          <AppImage
            :src="playlist.coverImgUrl || ''"
            :size="0"
            source="qq"
            :alt="playlist.name || ''"
            fallback="cover"
          />
          <div class="playlist-name">{{ playlist.name || '' }}</div>
          <div
            v-if="
              playlist.trackCount !== null && playlist.trackCount !== undefined
            "
            class="playlist-count"
          >
            {{ playlist.trackCount }} 首
          </div>
        </router-link>
      </div>
    </div>
  </section>
</template>

<script>
import AppImage from '@/components/AppImage.vue';

export default {
  name: 'ReadOnlyPlaylistGrid',
  components: { AppImage },
  props: {
    playlists: { type: Array, default: () => [] },
    loading: { type: Boolean, default: false },
    emptyText: { type: String, default: '暂无歌单' },
  },
  methods: {
    playlistLink(playlist) {
      return {
        name: 'playlist',
        params: { id: playlist.id },
        query: { source: 'qq' },
      };
    },
  },
};
</script>

<style lang="scss" scoped>
.readonly-playlist-grid {
  color: var(--color-text);
}

.grid-status {
  padding: 48px 0;
  text-align: center;
  opacity: 0.68;
}

.playlist-items {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(144px, 1fr));
  gap: 32px 24px;
}

.playlist-link {
  display: block;
  color: inherit;
  text-decoration: none;

  img {
    display: block;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 8px;
    object-fit: cover;
  }
}

.playlist-name {
  display: -webkit-box;
  margin-top: 8px;
  overflow: hidden;
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.playlist-count {
  margin-top: 4px;
  font-size: 12px;
  opacity: 0.68;
}
</style>
