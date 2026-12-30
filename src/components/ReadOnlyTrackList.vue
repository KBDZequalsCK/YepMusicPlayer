<template>
  <section
    class="readonly-track-list"
    :class="{ 'no-album': !showAlbum }"
    aria-label="QQ音乐歌曲列表"
  >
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
        :class="{
          playable,
          playing: isPlaying(track),
          'menu-open': isMenuOpened(track),
        }"
        @dblclick="playable && $emit('play', track)"
        @contextmenu.prevent="openMenu($event, track)"
      >
        <span class="track-index">
          <span v-show="!isPlaying(track)" class="index-number">{{
            index + 1
          }}</span>
          <svg-icon
            v-show="isPlaying(track)"
            icon-class="volume"
            class="index-volume"
            style="height: 16px; width: 16px"
          />
          <button
            v-if="playable && !isPlaying(track)"
            type="button"
            class="index-play"
            @click.stop="playTrack(track)"
          >
            <svg-icon icon-class="play" style="height: 14px; width: 14px" />
          </button>
        </span>
        <AppImage
          :src="imageOf(track)"
          :size="0"
          source="qq"
          :alt="track.name || ''"
          fallback="cover"
        />
        <div class="track-main">
          <div class="track-name">{{ track.name || '' }}</div>
          <div class="track-artists">
            <template v-for="(artist, artistIndex) in artistsOf(track)">
              <router-link
                v-if="artist.id"
                :key="`artist-${artist.id}-${artistIndex}`"
                :to="`/qq/artist/${artist.id}`"
                >{{ artist.name }}</router-link
              >
              <span v-else :key="`artist-text-${artistIndex}`">{{
                artist.name
              }}</span>
              <span
                v-if="artistIndex < artistsOf(track).length - 1"
                :key="`artist-sep-${artistIndex}`"
                class="artist-separator"
                >/</span
              >
            </template>
          </div>
        </div>
        <div v-if="showAlbum" class="track-album">
          <router-link
            v-if="albumOf(track).id"
            :to="`/qq/album/${albumOf(track).id}`"
            >{{ albumOf(track).name }}</router-link
          >
          <span v-else>{{ albumOf(track).name }}</span>
        </div>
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
      <div class="item-info">
        <AppImage
          :src="imageOf(rightClickedTrack)"
          :size="224"
          source="qq"
          fallback="cover"
        />
        <div class="info">
          <div class="title">{{ rightClickedTrack.name || '' }}</div>
          <div class="subtitle">{{ rightClickedArtistName }}</div>
        </div>
      </div>
      <hr />
      <div class="item" @click="playRightClicked">播放</div>
      <div class="item" @click="playNextRightClicked">下一首播放</div>
      <div class="item" @click="addToCurrentPlaylist">加入当前播放列表</div>
      <hr />
      <div class="item" @click="toggleLike(rightClickedTrack)">
        {{ isRightClickedTrackLiked ? '取消喜欢' : '添加到我喜欢的音乐' }}
      </div>
      <div class="item" @click="addToPlaylist">添加到歌单</div>
      <div class="item" @click="copyLink">复制链接</div>
      <div
        v-if="extraContextMenuItem.includes('removeTrackFromQueue')"
        class="item"
        @click="removeFromQueue"
      >
        从队列中删除
      </div>
      <div
        v-if="extraContextMenuItem.includes('removeTrackFromPlaylist')"
        class="item"
        @click="removeFromPlaylist"
      >
        从歌单中删除
      </div>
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
    showAlbum: { type: Boolean, default: true },
    extraContextMenuItem: { type: Array, default: () => [] },
  },
  data() {
    return {
      rightClickedTrack: { id: '', name: '', ar: [], al: {} },
      requestedLikeIds: [],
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
    rightClickedArtistName() {
      const artists = this.artistsOf(this.rightClickedTrack);
      return artists.map(artist => artist.name).join(' / ');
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
        .map(artist => ({
          id: (artist && artist.id) || '',
          name: (artist && artist.name) || '',
        }))
        .filter(artist => artist.name);
    },
    albumOf(track) {
      return {
        id: (track.al && track.al.id) || '',
        name: (track.al && track.al.name) || '',
      };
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
    playTrack(track) {
      if (!track || !this.playable) return;
      this.$emit('play', track);
    },
    isPlaying(track) {
      if (!track || !this.player) return false;
      const current = this.player.currentTrack;
      if (!current || current.id === undefined || current.id === null) {
        return false;
      }
      if (current.source && current.source !== 'qq') return false;
      return String(current.id) === String(track.id);
    },
    removeFromQueue() {
      const track = this.rightClickedTrack;
      if (!track || !track.id) return;
      this.$emit('removeFromQueue', track);
    },
    removeFromPlaylist() {
      const track = this.rightClickedTrack;
      if (!track || !track.id) return;
      this.$emit('removeFromPlaylist', track);
    },
    copyLink() {
      const track = this.rightClickedTrack;
      if (!track || !track.id) return;
      if (typeof this.$copyText !== 'function') return;
      const url = `https://y.qq.com/n/ryqq/songDetail/${track.id}`;
      Promise.resolve(this.$copyText(url))
        .then(() => {
          this.showToast('已复制');
        })
        .catch(error => {
          this.showToast(`复制失败：${error}`);
        });
    },
    showToast(message) {
      if (
        this.$store &&
        typeof this.$store.dispatch === 'function' &&
        message
      ) {
        this.$store.dispatch('showToast', message);
      }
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
      ];
      // 只补查尚未查过的曲目：分页追加后要把新增曲目补齐（provider 单次最多 100 个）
      const pending = ids.filter(id => !this.requestedLikeIds.includes(id));
      if (!pending.length) return;
      for (let index = 0; index < pending.length; index += 100) {
        const chunk = pending.slice(index, index + 100);
        this.requestedLikeIds.push(...chunk);
        Promise.resolve(
          this.$store.dispatch('checkQQLikedTracks', chunk)
        ).catch(() => {});
      }
    },
  },
};
</script>

<style lang="scss" scoped>
.readonly-track-list {
  color: var(--color-text);

  &.no-album .readonly-track {
    grid-template-columns: 32px 48px minmax(0, 1fr) 48px 80px;
  }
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

  &.playing {
    background: var(--color-primary-bg);
    color: var(--color-primary);
    .track-name,
    .track-album,
    .track-artists {
      color: var(--color-primary);
      opacity: 1;
    }
    .track-duration,
    .index-number {
      color: var(--color-primary);
    }
  }

  img {
    width: 48px;
    height: 48px;
    border-radius: 6px;
    object-fit: cover;
  }
}

.track-index {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 20px;
}

.index-play {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: none;
  align-items: center;
  justify-content: center;
  height: 20px;
  color: var(--color-text);
  cursor: pointer;

  &:hover {
    color: var(--color-primary);
  }
}

.readonly-track:hover .index-number {
  visibility: hidden;
}

.readonly-track:hover .index-play {
  display: flex;
}

.index-volume {
  color: var(--color-primary);
}

.artist-separator {
  margin: 0 4px;
  opacity: 0.6;
}

.track-artists a,
.track-album a {
  color: inherit;
  text-decoration: none;

  &:hover {
    text-decoration: underline;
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
