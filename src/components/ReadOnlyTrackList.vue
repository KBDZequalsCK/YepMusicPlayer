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
      <TrackRow
        v-for="(track, index) in tracks"
        :key="track.uid"
        :track="track"
        :type="listType"
        :track-no="index + 1"
        show-index
        :show-album-name="showAlbumName"
        :show-track-time="showTrackTime"
        show-like-button
        playable
        :is-liked="isTrackLiked(track)"
        :is-playing="isPlaying(track)"
        :is-menu-opened="isMenuOpened(track)"
        :any-menu-open="isAnyMenuOpen"
        :img-url="imageOf(track)"
        :artists="artistsOf(track)"
        link-prefix="qq/"
        cover-clickable
        @play="playable && $emit('play', track)"
        @toggleLike="toggleLike(track)"
        @openMenu="openMenu($event, track)"
        @openAlbum="goToAlbum(track)"
        @dblclick="playable && $emit('play', track)"
        @contextmenu.native.prevent="openMenu($event, track)"
      />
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
import TrackRow from '@/components/TrackRow.vue';
import ContextMenu from '@/components/ContextMenu.vue';

export default {
  name: 'ReadOnlyTrackList',
  components: { TrackRow, ContextMenu },
  props: {
    tracks: { type: Array, default: () => [] },
    loading: { type: Boolean, default: false },
    total: { type: Number, default: null },
    emptyText: { type: String, default: '暂无歌曲' },
    playable: { type: Boolean, default: false },
    showAlbum: { type: Boolean, default: true },
    listType: { type: String, default: 'playlist' },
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
    showAlbumName() {
      return (
        this.showAlbum &&
        this.listType !== 'album' &&
        this.listType !== 'tracklist'
      );
    },
    showTrackTime() {
      return this.listType !== 'tracklist';
    },
    isAnyMenuOpen() {
      return Boolean(this.rightClickedTrack && this.rightClickedTrack.id);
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
    goToAlbum(track) {
      const id = track && track.al && track.al.id;
      if (id) this.$router.push(`/qq/album/${id}`);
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
</style>
