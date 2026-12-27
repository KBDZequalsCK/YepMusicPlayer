<template>
  <section class="readonly-track-list" aria-label="QQ音乐歌曲列表">
    <div v-if="loading" class="list-status">加载中...</div>
    <div v-else-if="tracks.length === 0" class="list-status">
      {{ emptyText }}
    </div>
    <template v-else>
      <div v-if="total !== null" class="track-total">共 {{ total }} 首</div>
      <div
        v-for="(track, index) in tracks"
        :key="track.uid"
        class="readonly-track"
        :class="{ playable }"
        @dblclick="playable && $emit('play', track)"
      >
        <span class="track-index">{{ index + 1 }}</span>
        <AppImage
          :src="imageOf(track)"
          :size="0"
          source="qq"
          :alt="track.name || ''"
          fallback="cover"
        />
        <div class="track-main">
          <div class="track-name">{{ track.name || '' }}</div>
          <div class="track-artists">{{ artistsOf(track) }}</div>
        </div>
        <div class="track-album">{{ albumOf(track) }}</div>
        <div class="track-duration">{{ formatDuration(track.dt) }}</div>
      </div>
    </template>
  </section>
</template>

<script>
import AppImage from '@/components/AppImage.vue';

export default {
  name: 'ReadOnlyTrackList',
  components: { AppImage },
  props: {
    tracks: { type: Array, default: () => [] },
    loading: { type: Boolean, default: false },
    total: { type: Number, default: null },
    emptyText: { type: String, default: '暂无歌曲' },
    playable: { type: Boolean, default: false },
  },
  methods: {
    imageOf(track) {
      return (track.al && track.al.picUrl) || '';
    },
    artistsOf(track) {
      return (track.ar || [])
        .map(artist => (artist && artist.name) || '')
        .filter(Boolean)
        .join(' / ');
    },
    albumOf(track) {
      return (track.al && track.al.name) || '';
    },
    formatDuration(dt) {
      if (typeof dt !== 'number' || !Number.isFinite(dt) || dt < 0) return '';
      const seconds = Math.floor(dt / 1000);
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(
        2,
        '0'
      )}`;
    },
  },
};
</script>

<style lang="scss" scoped>
.readonly-track-list {
  color: var(--color-text);
}

.list-status {
  padding: 48px 0;
  text-align: center;
  opacity: 0.68;
}

.track-total {
  margin-bottom: 12px;
  font-size: 13px;
  opacity: 0.68;
}

.readonly-track {
  display: grid;
  grid-template-columns: 32px 48px minmax(0, 1fr) minmax(0, 1fr) 48px;
  align-items: center;
  gap: 12px;
  padding: 8px 0;

  &.playable {
    cursor: pointer;
  }

  img {
    width: 48px;
    height: 48px;
    border-radius: 6px;
    object-fit: cover;
  }
}

.track-index,
.track-artists,
.track-album,
.track-duration {
  font-size: 12px;
  opacity: 0.68;
}

.track-main,
.track-album {
  min-width: 0;
}

.track-name,
.track-artists,
.track-album {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-name {
  margin-bottom: 4px;
  font-size: 14px;
}

.track-duration {
  text-align: right;
}

@media (max-width: 768px) {
  .readonly-track {
    grid-template-columns: 28px 44px minmax(0, 1fr) 44px;
  }

  .track-album {
    display: none;
  }
}
</style>
