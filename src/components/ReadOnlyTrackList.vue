<template>
  <section class="readonly-track-list" aria-label="QQ音乐歌曲列表">
    <div v-if="loading && tracks.length === 0" class="list-status">
      加载中...
    </div>
    <div v-else-if="tracks.length === 0" class="list-status">
      {{ emptyText }}
    </div>
    <template v-else>
      <div v-if="total !== null" class="track-total">共 {{ total }} 首</div>
      <div
        v-for="(track, index) in tracks"
        :key="track.uid"
        class="readonly-track"
        :class="{ playable, 'menu-open': isMenuOpened(track) }"
        @dblclick="playable && $emit('play', track)"
        @contextmenu.prevent="openMenu($event, track)"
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
        <div class="track-actions" @dblclick.stop>
          <button
            type="button"
            class="action-btn like-btn"
            :class="{ liked: isTrackLiked(track) }"
            :title="isTrackLiked(track) ? '取消喜欢' : '喜欢'"
            @click.stop="toggleLike(track)"
          >
            <svg-icon
              :icon-class="isTrackLiked(track) ? 'heart-solid' : 'heart'"
            />
          </button>
          <button
            type="button"
            class="action-btn more-btn"
            title="更多操作"
            @click.stop="openMenu($event, track)"
          >
            <svg-icon icon-class="more" />
          </button>
        </div>
      </div>
    </template>

    <ContextMenu ref="menu">
      <div class="item" @click="playRightClicked">播放</div>
      <div class="item" @click="playNextRightClicked">下一首播放</div>
      <div class="item" @click="addToCurrentPlaylist">加入当前播放列表</div>
      <hr />
      <div class="item" @click="toggleLike(rightClickedTrack)">
        {{ isRightClickedTrackLiked ? '取消喜欢' : '添加到我喜欢的音乐' }}
      </div>
      <div class="item" @click="addToPlaylist">添加到歌单</div>
    </ContextMenu>
  </section>
</template>

<script>
import AppImage from '@/components/AppImage.vue';
import ContextMenu from '@/components/ContextMenu.vue';

export default {
  name: 'ReadOnlyTrackList',
  components: { AppImage, ContextMenu },
  props: {
    tracks: { type: Array, default: () => [] },
    loading: { type: Boolean, default: false },
    total: { type: Number, default: null },
    emptyText: { type: String, default: '暂无歌曲' },
    playable: { type: Boolean, default: false },
  },
  data() {
    return {
      rightClickedTrack: { id: '', name: '', ar: [], al: {} },
      lastLikeStatusKey: '',
    };
  },
  computed: {
    player() {
      return (
        (this.$store && this.$store.state && this.$store.state.player) || null
      );
    },
    likedQQSongs() {
      const liked = this.$store && this.$store.state && this.$store.state.liked;
      return (liked && liked.qqSongs) || [];
    },
    isRightClickedTrackLiked() {
      return this.isTrackLiked(this.rightClickedTrack);
    },
  },
  watch: {
    tracks: {
      immediate: true,
      handler(value) {
        this.requestLikeStatus(value);
      },
    },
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
    isTrackLiked(track) {
      if (
        !track ||
        track.id === undefined ||
        track.id === null ||
        track.id === ''
      ) {
        return false;
      }
      return this.likedQQSongs.includes(String(track.id));
    },
    isMenuOpened(track) {
      return Boolean(
        track &&
          this.rightClickedTrack &&
          this.rightClickedTrack.id !== '' &&
          this.rightClickedTrack.id === track.id
      );
    },
    openMenu(e, track) {
      if (!track) return;
      this.rightClickedTrack = track;
      if (this.$refs.menu && typeof this.$refs.menu.openMenu === 'function') {
        this.$refs.menu.openMenu(e);
      }
    },
    closeMenu() {
      this.rightClickedTrack = { id: '', name: '', ar: [], al: {} };
    },
    toggleLike(track) {
      const target = track || this.rightClickedTrack;
      if (
        !target ||
        target.id === undefined ||
        target.id === null ||
        target.id === '' ||
        !this.$store ||
        typeof this.$store.dispatch !== 'function'
      ) {
        return;
      }
      this.$store.dispatch('likeQQTrack', target);
    },
    playRightClicked() {
      const track = this.rightClickedTrack;
      if (!track || track.id === '' || track.id === undefined) return;
      this.$emit('play', track);
    },
    playNextRightClicked() {
      if (
        this.rightClickedTrack &&
        this.rightClickedTrack.id &&
        this.player &&
        typeof this.player.addTrackToPlayNext === 'function'
      ) {
        this.player.addTrackToPlayNext(this.rightClickedTrack, false);
      }
    },
    addToCurrentPlaylist() {
      if (
        this.rightClickedTrack &&
        this.rightClickedTrack.id &&
        this.player &&
        typeof this.player.addTrackToQueue === 'function'
      ) {
        this.player.addTrackToQueue(this.rightClickedTrack);
      }
    },
    addToPlaylist() {
      if (
        !this.rightClickedTrack ||
        this.rightClickedTrack.id === '' ||
        this.rightClickedTrack.id === undefined ||
        !this.$store ||
        typeof this.$store.dispatch !== 'function'
      ) {
        return;
      }
      this.$store.dispatch('openAddTrackToPlaylist', this.rightClickedTrack);
    },
    requestLikeStatus(list) {
      if (
        !Array.isArray(list) ||
        list.length === 0 ||
        !this.$store ||
        typeof this.$store.dispatch !== 'function'
      ) {
        return;
      }
      const ids = [
        ...new Set(
          list
            .map(track => track && track.id)
            .filter(id => id !== undefined && id !== null && id !== '')
            .map(String)
        ),
      ].slice(0, 100);
      if (!ids.length) return;
      const key = ids.join(',');
      if (key === this.lastLikeStatusKey) return;
      this.lastLikeStatusKey = key;
      Promise.resolve(this.$store.dispatch('checkQQLikedTracks', ids)).catch(
        () => {}
      );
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
  grid-template-columns: 32px 48px minmax(0, 1fr) minmax(0, 1fr) 48px 80px;
  align-items: center;
  gap: 12px;
  padding: 8px 6px;
  margin: 0 -6px;
  border-radius: 10px;
  transition: background 0.15s ease;

  &:hover,
  &.menu-open {
    background: var(--color-secondary-bg-for-transparent);
  }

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
  font-variant-numeric: tabular-nums;
}

.track-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
}

.action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 6px;
  border-radius: 8px;
  background: transparent;
  color: var(--color-text);
  opacity: 0.92;
  transition: opacity 0.15s, background 0.15s, transform 0.15s;

  .svg-icon {
    width: 18px;
    height: 18px;
    color: inherit;
  }

  &:hover {
    opacity: 1;
    background: var(--color-primary-bg-for-transparent);
    color: var(--color-text);
  }

  &:active {
    transform: scale(0.94);
  }

  &.liked {
    opacity: 1;
    background: rgba(242, 73, 87, 0.14);

    .svg-icon {
      color: #f24957;
    }
  }
}

.like-btn.liked {
  color: #f24957;
}

.more-btn {
  background: var(--color-secondary-bg-for-transparent);

  &:hover {
    background: var(--color-primary-bg-for-transparent);
  }
}

@media (max-width: 768px) {
  .readonly-track {
    grid-template-columns: 28px 44px minmax(0, 1fr) 44px 76px;
  }

  .track-album {
    display: none;
  }
}
</style>
