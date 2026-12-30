<!-- 网易云列表行：模板与样式统一由 TrackRow 提供，这里只绑定网易云动作 -->
<template>
  <TrackRow
    :track="track"
    :type="type"
    :track-no="trackNo"
    :show-index="type !== 'cloudDisk'"
    :show-album-name="showAlbumName"
    :show-track-time="showTrackTime"
    :show-like-button="showLikeButton"
    :highlight-playing="highlightPlayingTrack"
    :playable="playable"
    :disable-grey="showUnavailableSongInGreyStyle"
    :artists="artists"
    :img-url="imgUrl"
    :sub-title="subTitle || ''"
    :is-sub-title="isSubTitle"
    :is-liked="isLiked"
    :is-playing="isPlaying"
    :is-menu-opened="isMenuOpened"
    :any-menu-open="anyMenuOpen"
    link-prefix=""
    :reason="reasonText"
    @play="playTrack"
    @toggleLike="likeThisSong"
    @openMenu="openMenu"
    @openAlbum="goToAlbum"
  />
</template>

<script>
import TrackRow from '@/components/TrackRow.vue';
import { isNil } from 'lodash';

export default {
  name: 'TrackListItem',
  components: { TrackRow },
  props: {
    trackProp: Object,
    trackNo: Number,
    highlightPlayingTrack: {
      type: Boolean,
      default: true,
    },
  },
  computed: {
    track() {
      return this.type === 'cloudDisk'
        ? this.trackProp.simpleSong
        : this.trackProp;
    },
    type() {
      return (this.$parent && this.$parent.type) || 'playlist';
    },
    playable() {
      return this.track?.privilege?.pl > 0 || this.track?.playable;
    },
    imgUrl() {
      return this.track?.al?.picUrl ?? this.track?.album?.picUrl ?? '';
    },
    artists() {
      const { ar, artists } = this.track || {};
      if (!isNil(ar)) return ar;
      if (!isNil(artists)) return artists;
      return [];
    },
    album() {
      return this.track?.album || this.track?.al || this.track?.simpleSong?.al;
    },
    subTitle() {
      let tn;
      if (
        this.track?.tns?.length > 0 &&
        this.track.name !== this.track.tns[0]
      ) {
        tn = this.track.tns[0];
      }
      if (this.$store.state.settings.subTitleDefault) {
        return this.track?.alia?.length > 0 ? this.track.alia[0] : tn;
      }
      return tn === undefined ? this.track.alia?.[0] : tn;
    },
    isSubTitle() {
      return Boolean(
        (this.track?.tns?.length > 0 &&
          this.track.name !== this.track.tns[0]) ||
          this.track?.alia?.length > 0
      );
    },
    isLiked() {
      const liked =
        (this.$parent && this.$parent.liked && this.$parent.liked.songs) || [];
      return liked.includes(this.track?.id);
    },
    isPlaying() {
      return this.$store.state.player.currentTrack.id === this.track?.id;
    },
    anyMenuOpen() {
      const rc = this.$parent && this.$parent.rightClickedTrack;
      return Boolean(rc && rc.id !== 0 && rc.id !== '');
    },
    isMenuOpened() {
      const rc = this.$parent && this.$parent.rightClickedTrack;
      return Boolean(rc && rc.id === this.track?.id && rc.id !== undefined);
    },
    reasonText() {
      return this.showUnavailableSongInGreyStyle
        ? this.track?.reason || ''
        : '';
    },
    showUnavailableSongInGreyStyle() {
      return process.env.IS_ELECTRON
        ? !this.$store.state.settings.enableUnblockNeteaseMusic
        : true;
    },
    showLikeButton() {
      return this.type !== 'cloudDisk';
    },
    showAlbumName() {
      return this.type !== 'album' && this.type !== 'tracklist';
    },
    showTrackTime() {
      return this.type !== 'tracklist';
    },
  },
  methods: {
    goToAlbum() {
      const al = this.album || {};
      if (!al.id) return;
      this.$router.push({ path: '/album/' + al.id });
    },
    playTrack() {
      this.$parent.playThisList(this.track.id);
    },
    likeThisSong() {
      this.$parent.likeATrack(this.track.id);
    },
    openMenu(e) {
      if (this.$parent && typeof this.$parent.openMenu === 'function') {
        this.$parent.openMenu(e, this.trackProp, this.trackNo - 1);
      }
    },
  },
};
</script>
