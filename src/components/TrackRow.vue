<template>
  <div
    class="track"
    :class="trackClass"
    :title="reason"
    @mouseover="hover = true"
    @mouseleave="hover = false"
    @dblclick="$emit('dblclick')"
  >
    <AppImage
      v-if="!isAlbum"
      :src="imgUrl"
      :size="224"
      fallback="cover"
      :lazy="true"
      :class="{ hover: focus, clickable: coverClickable }"
      @click.stop="coverClickable && $emit('openAlbum')"
    />
    <div v-if="showIndex" class="no">
      <button
        v-show="focus && playable && !isPlaying"
        type="button"
        @click.stop="$emit('play')"
      >
        <svg-icon
          icon-class="play"
          style="height: 14px; width: 14px"
        ></svg-icon>
      </button>
      <span v-show="(!focus || !playable) && !isPlaying">{{ trackNo }}</span>
      <button v-show="isPlaying" type="button">
        <svg-icon
          icon-class="volume"
          style="height: 16px; width: 16px"
        ></svg-icon>
      </button>
    </div>
    <div class="title-and-artist">
      <div class="container">
        <div class="title">
          {{ track.name }}
          <span v-if="isSubTitle" :title="subTitle" class="sub-title">
            ({{ subTitle }})
          </span>
          <span v-if="explicit" class="explicit-symbol"
            ><ExplicitSymbol
          /></span>
        </div>
        <div v-if="!isAlbum" class="artist">
          <ArtistsInLine :artists="artists" :link-prefix="linkPrefix" />
        </div>
      </div>
      <div></div>
    </div>

    <div v-if="showAlbumName" class="album">
      <router-link v-if="hasAlbum" :to="albumLink">{{ albumName }}</router-link>
      <div></div>
    </div>

    <div v-if="showLikeButton" class="actions" @dblclick.stop>
      <button
        class="like-btn"
        :class="{ liked: isLiked }"
        :title="isLiked ? '取消喜欢' : '喜欢'"
        type="button"
        @click.stop="$emit('toggleLike')"
      >
        <svg-icon :icon-class="isLiked ? 'heart-solid' : 'heart'"></svg-icon>
      </button>
      <button
        class="more-btn"
        title="更多操作"
        type="button"
        @click.stop="$emit('openMenu', $event)"
      >
        <svg-icon icon-class="more"></svg-icon>
      </button>
    </div>
    <div v-if="showTrackTime" class="time">{{ durationText }}</div>

    <div v-if="track.playCount" class="count">{{ track.playCount }}</div>
  </div>
</template>

<script>
import ArtistsInLine from '@/components/ArtistsInLine.vue';
import ExplicitSymbol from '@/components/ExplicitSymbol.vue';
import AppImage from '@/components/AppImage.vue';

// 双平台共用的歌曲行：只做展示与交互派发，具体动作由平台容器处理。
export default {
  name: 'TrackRow',
  components: { ArtistsInLine, ExplicitSymbol, AppImage },
  props: {
    track: { type: Object, required: true },
    type: { type: String, default: 'playlist' },
    trackNo: { type: Number, default: 1 },
    showIndex: { type: Boolean, default: true },
    showAlbumName: { type: Boolean, default: true },
    showTrackTime: { type: Boolean, default: true },
    showLikeButton: { type: Boolean, default: true },
    highlightPlaying: { type: Boolean, default: true },
    playable: { type: Boolean, default: true },
    disableGrey: { type: Boolean, default: false },
    artists: { type: Array, default: () => [] },
    imgUrl: { type: String, default: '' },
    subTitle: { type: String, default: '' },
    isSubTitle: { type: Boolean, default: false },
    isLiked: { type: Boolean, default: false },
    isPlaying: { type: Boolean, default: false },
    isMenuOpened: { type: Boolean, default: false },
    anyMenuOpen: { type: Boolean, default: false },
    linkPrefix: { type: String, default: '' },
    coverClickable: { type: Boolean, default: true },
    reason: { type: String, default: '' },
  },
  data() {
    return { hover: false };
  },
  computed: {
    isAlbum() {
      return this.type === 'album';
    },
    explicit() {
      return Boolean(this.track && (this.track.mark & 1048576) === 1048576);
    },
    focus() {
      return (this.hover && !this.anyMenuOpen) || this.isMenuOpened;
    },
    trackClass() {
      const classes = [this.type];
      if (!this.playable && this.disableGrey) classes.push('disable');
      if (this.isPlaying && this.highlightPlaying) classes.push('playing');
      if (this.focus) classes.push('focus');
      return classes;
    },
    albumName() {
      const al = this.track.al || this.track.album || {};
      return al.name || '';
    },
    albumId() {
      const al = this.track.al || this.track.album || {};
      return al.id || '';
    },
    hasAlbum() {
      return Boolean(albumIdOf(this.track));
    },
    albumLink() {
      return `/${this.linkPrefix}album/${this.albumId}`;
    },
    durationText() {
      const dt = this.track.dt;
      if (typeof dt !== 'number' || !Number.isFinite(dt) || dt < 0) return '';
      const seconds = Math.floor(dt / 1000);
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(
        2,
        '0'
      )}`;
    },
  },
};

function albumIdOf(track) {
  const al = (track && (track.al || track.album)) || {};
  return al.id;
}
</script>

<style lang="scss" scoped>
button {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 8px;
  background: transparent;
  color: var(--color-text);
  border-radius: 25%;
  transition: transform 0.2s;
  .svg-icon {
    height: 16px;
    width: 16px;
    color: var(--color-text);
  }
  &:hover {
    transform: scale(1.12);
  }
  &:active {
    transform: scale(0.96);
  }
}

.track {
  display: flex;
  align-items: center;
  padding: 8px;
  border-radius: 12px;
  user-select: none;

  .no {
    display: flex;
    justify-content: center;
    align-items: center;
    border-radius: 8px;
    margin: 0 20px 0 10px;
    width: 12px;
    color: var(--color-text);
    cursor: default;
    span {
      opacity: 0.58;
    }
  }

  .explicit-symbol {
    opacity: 0.28;
    color: var(--color-text);
    .svg-icon {
      margin-bottom: -3px;
    }
  }

  .explicit-symbol.before-artist {
    .svg-icon {
      margin-bottom: -3px;
    }
  }

  img {
    border-radius: 8px;
    height: 46px;
    width: 46px;
    margin-right: 20px;
    border: 1px solid rgba(0, 0, 0, 0.04);
    cursor: default;
  }

  img.clickable {
    cursor: pointer;
  }

  img.hover {
    filter: drop-shadow(100 200 0 black);
  }

  .title-and-artist {
    flex: 1;
    display: flex;
    .container {
      display: flex;
      flex-direction: column;
    }
    .title {
      font-size: 18px;
      font-weight: 600;
      color: var(--color-text);
      cursor: default;
      padding-right: 16px;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 1;
      overflow: hidden;
      word-break: break-all;
      .featured {
        margin-right: 2px;
        font-weight: 500;
        font-size: 14px;
        opacity: 0.72;
      }
      .sub-title {
        color: #7a7a7a;
        opacity: 0.7;
        margin-left: 4px;
      }
    }
    .artist {
      margin-top: 2px;
      font-size: 13px;
      opacity: 0.68;
      color: var(--color-text);
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 1;
      overflow: hidden;
      a {
        span {
          margin-right: 3px;
          opacity: 0.8;
        }
        &:hover {
          text-decoration: underline;
          cursor: pointer;
        }
      }
    }
  }
  .album {
    flex: 1;
    display: flex;
    font-size: 16px;
    opacity: 0.88;
    color: var(--color-text);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
  }
  .time,
  .count {
    font-size: 16px;
    width: 50px;
    cursor: default;
    display: flex;
    justify-content: flex-end;
    margin-right: 10px;
    font-variant-numeric: tabular-nums;
    opacity: 0.88;
    color: var(--color-text);
  }
  .count {
    font-weight: bold;
    font-size: 22px;
    line-height: 22px;
  }
}

.track.focus {
  transition: all 0.3s;
  background: var(--color-secondary-bg);
}

.track.disable {
  img {
    filter: grayscale(1) opacity(0.6);
  }
  .title,
  .artist,
  .album,
  .time,
  .no,
  .featured {
    opacity: 0.28 !important;
  }
  &:hover {
    background: none;
  }
}

.track.tracklist {
  img {
    height: 36px;
    width: 36px;
    border-radius: 6px;
    margin-right: 14px;
    cursor: pointer;
  }
  .title {
    font-size: 16px;
  }
  .artist {
    font-size: 12px;
  }
}

.track.album {
  height: 32px;
}

.actions {
  min-width: 76px;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;

  .like-btn,
  .more-btn {
    color: var(--color-text);
    opacity: 0.92;
    border-radius: 8px;
  }

  .more-btn {
    background: var(--color-secondary-bg-for-transparent);

    &:hover {
      background: var(--color-primary-bg-for-transparent);
      opacity: 1;
    }
  }

  .like-btn.liked {
    opacity: 1;

    .svg-icon {
      color: #f24957;
    }
  }
}

.track.playing {
  background: var(--color-primary-bg);
  color: var(--color-primary);
  .title,
  .album,
  .time,
  .title-and-artist .sub-title {
    color: var(--color-primary);
  }
  .title .featured,
  .artist,
  .explicit-symbol,
  .count {
    color: var(--color-primary);
    opacity: 0.88;
  }
  .no span {
    color: var(--color-primary);
    opacity: 0.78;
  }
}
</style>
