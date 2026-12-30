import { getAlbum } from '@/api/album';
import { getArtist } from '@/api/artist';
import { trackScrobble, trackUpdateNowPlaying } from '@/api/lastfm';
import { fmTrash, personalFM } from '@/api/others';
import { getPlaylistDetail, intelligencePlaylist } from '@/api/playlist';
import { getLyric, getMP3, getTrackDetail, scrobble } from '@/api/track';
import store from '@/store';
import { normalizeImageUrl } from '@/utils/imageUrl';
import { invokeProvider } from '@/services/music/remote';
import { cacheTrackSource, getTrackSource } from '@/utils/db';
import { isCreateMpris, isCreateTray, isMac } from '@/utils/platform';
import { Howl, Howler } from 'howler';
import shuffle from 'lodash/shuffle';
import { decode as base642Buffer } from '@/utils/base64';

const PLAY_PAUSE_FADE_DURATION = 80;

const INDEX_IN_PLAY_NEXT = -1;

/**
 * @readonly
 * @enum {string}
 */
const UNPLAYABLE_CONDITION = {
  PLAY_NEXT_TRACK: 'playNextTrack',
  PLAY_PREV_TRACK: 'playPrevTrack',
  NO_SKIP: 'none',
};

const electron =
  process.env.IS_ELECTRON === true ? window.require('electron') : null;
const ipcRenderer =
  process.env.IS_ELECTRON === true ? electron.ipcRenderer : null;
const touchBarBridge =
  isMac && process.env.IS_ELECTRON === true
    ? {
        fs: window.require('fs'),
        path: window.require('path'),
        os: window.require('os'),
      }
    : null;
const delay = ms =>
  new Promise(resolve => {
    setTimeout(() => {
      resolve('');
    }, ms);
  });
const excludeSaveKeys = [
  '_playing',
  '_personalFMLoading',
  '_personalFMNextLoading',
  '_restorePending',
];

function setTitle(track) {
  document.title = track
    ? `${track.name} · ${track.ar[0].name} - YepMusicPlayer`
    : 'YepMusicPlayer';
  if (isCreateTray) {
    ipcRenderer?.send('updateTrayTooltip', document.title);
  }
  store.commit('updateTitle', document.title);
}

function setTrayLikeState(isLiked) {
  if (isCreateTray) {
    ipcRenderer?.send('updateTrayLikeState', isLiked);
  }
}

function runWithoutThrow(callback) {
  try {
    callback();
  } catch (e) {
    // 平台切换的清理必须同步完成，单个存储/媒体/IPC 故障不能中断后续步骤
  }
}

export default class {
  constructor() {
    // 播放器状态
    this._playing = false; // 是否正在播放中
    this._progress = 0; // 当前播放歌曲的进度
    this._enabled = false; // 是否启用Player
    this._repeatMode = 'off'; // off | on | one
    this._shuffle = false; // true | false
    this._reversed = false;
    this._volume = 1; // 0 to 1
    this._volumeBeforeMuted = 1; // 用于保存静音前的音量
    this._personalFMLoading = false; // 是否正在私人FM中加载新的track
    this._personalFMNextLoading = false; // 是否正在缓存私人FM的下一首歌曲
    this._playbackEpoch = 0; // 平台切换后使切换前发出的异步播放任务全部失效
    this._playPauseEpoch = 0;
    this._pausePending = false;
    this._restorePending = false;
    this._mediaSeekSyncTimer = null;

    // 播放信息
    this._list = []; // 播放列表
    this._current = 0; // 当前播放歌曲在播放列表里的index
    this._shuffledList = []; // 被随机打乱的播放列表，随机播放模式下会使用此播放列表
    this._shuffledCurrent = 0; // 当前播放歌曲在随机列表里面的index
    this._playlistSource = { type: 'album', id: 123 }; // 当前播放列表的信息
    this._qqQueue = [];
    this._qqCurrent = 0;
    this._currentTrack = { id: 86827685 }; // 当前播放歌曲的详细信息
    this._playNextList = []; // 当这个list不为空时，会优先播放这个list的歌
    this._isPersonalFM = false; // 是否是私人FM模式
    this._personalFMTrack = { id: 0 }; // 私人FM当前歌曲
    this._personalFMNextTrack = {
      id: 0,
    }; // 私人FM下一首歌曲信息（为了快速加载下一首）

    /**
     * The blob records for cleanup.
     *
     * @private
     * @type {string[]}
     */
    this.createdBlobRecords = [];

    // howler (https://github.com/goldfire/howler.js)
    this._howler = null;
    Object.defineProperty(this, '_howler', {
      enumerable: false,
    });

    Object.defineProperty(this, '_qqLikeSyncingId', {
      value: null,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    Object.defineProperty(this, '_ncmLikedSyncing', {
      value: false,
      writable: true,
      enumerable: false,
      configurable: true,
    });

    Object.defineProperty(this, '_initializing', {
      value: false,
      writable: true,
      enumerable: false,
      configurable: true,
    });

    // init
    this._init();

    window.yesplaymusic = {};
    window.yesplaymusic.player = this;
  }

  get repeatMode() {
    return this._repeatMode;
  }
  set repeatMode(mode) {
    if (this._isPersonalFM) return;
    if (!['off', 'on', 'one'].includes(mode)) {
      console.warn("repeatMode: invalid args, must be 'on' | 'off' | 'one'");
      return;
    }
    this._repeatMode = mode;
  }
  get shuffle() {
    return this._shuffle;
  }
  set shuffle(shuffle) {
    if (this._isPersonalFM) return;
    if (shuffle !== true && shuffle !== false) {
      console.warn('shuffle: invalid args, must be Boolean');
      return;
    }
    this._shuffle = shuffle;
    if (shuffle) {
      this._shuffleTheList();
    }
    // 同步当前歌曲在列表中的下标
    this.current = this.list.indexOf(this.currentTrackID);
  }
  get reversed() {
    return this._reversed;
  }
  set reversed(reversed) {
    if (this._isPersonalFM) return;
    if (reversed !== true && reversed !== false) {
      console.warn('reversed: invalid args, must be Boolean');
      return;
    }
    console.log('changing reversed to:', reversed);
    this._reversed = reversed;
  }
  get volume() {
    return this._volume;
  }
  set volume(volume) {
    this._volume = volume;
    this._howler?.volume(volume);
  }
  get list() {
    return this.shuffle ? this._shuffledList : this._list;
  }
  set list(list) {
    this._list = list;
  }
  get current() {
    return this.shuffle ? this._shuffledCurrent : this._current;
  }
  set current(current) {
    if (this.shuffle) {
      this._shuffledCurrent = current;
    } else {
      this._current = current;
    }
  }
  get enabled() {
    return this._enabled;
  }
  get playing() {
    return this._playing;
  }
  get currentTrack() {
    return this._currentTrack;
  }
  get currentTrackID() {
    return this._currentTrack?.id ?? 0;
  }
  get playlistSource() {
    return this._playlistSource;
  }
  get qqQueue() {
    return this._qqQueue;
  }
  get isQQQueue() {
    return this._currentTrack?.source === 'qq';
  }
  get playNextList() {
    return this._playNextList;
  }
  get isPersonalFM() {
    return this._isPersonalFM;
  }
  get personalFMTrack() {
    return this._personalFMTrack;
  }
  get currentTrackDuration() {
    const trackDuration = this._currentTrack.dt || 1000;
    let duration = ~~(trackDuration / 1000);
    return duration > 1 ? duration - 1 : duration;
  }
  get mediaSessionDuration() {
    return Math.max(0, Number(this._currentTrack.dt || 0) / 1000);
  }
  get progress() {
    return this._progress;
  }
  set progress(value) {
    this.seek(value);
  }
  get isCurrentTrackLiked() {
    const liked = store.state.liked || {};
    if (this.currentTrack?.source === 'qq') {
      return (liked.qqSongs || []).includes(this.currentTrack.id);
    }
    return (liked.songs || []).includes(this.currentTrack.id);
  }

  _syncCurrentTrackLikeStatus() {
    if (this._initializing) return;
    const track = this.currentTrack;
    if (
      !track ||
      track.id === undefined ||
      track.id === null ||
      track.id === '' ||
      track.id === 0 ||
      typeof store.dispatch !== 'function'
    ) {
      return;
    }
    if (track.source === 'qq') {
      const id = String(track.id);
      if (this._qqLikeSyncingId === id) return;
      this._qqLikeSyncingId = id;
      Promise.resolve(store.dispatch('checkQQLikedTracks', [id]))
        .catch(() => {})
        .finally(() => {
          if (this._qqLikeSyncingId === id) this._qqLikeSyncingId = null;
        });
      return;
    }
    const likedSongs = (store.state.liked && store.state.liked.songs) || [];
    if (!likedSongs.length && !this._ncmLikedSyncing) {
      this._ncmLikedSyncing = true;
      Promise.resolve(store.dispatch('fetchLikedSongs'))
        .catch(() => {})
        .finally(() => {
          this._ncmLikedSyncing = false;
        });
    }
  }

  _init() {
    this._initializing = true;
    this._loadSelfFromLocalStorage();
    if (this._currentTrack?.source === 'qq' && !this._qqQueue.length) {
      this._qqQueue = [this._currentTrack];
      this._qqCurrent = 0;
      this._list = [this._currentTrack.id];
      this._current = 0;
    }
    this._howler?.volume(this.volume);

    if (this._enabled) {
      this._restorePending = true;
      let restoredPosition = null;
      const restore =
        this._currentTrack?.source === 'qq'
          ? this._replaceCurrentTrackAudio(this._currentTrack, false, false)
          : this._replaceCurrentTrack(this.currentTrackID, false);
      restore
        .then(replaced => {
          if (replaced) {
            restoredPosition =
              Number(localStorage.getItem('playerCurrentTrackTime')) || 0;
            this.seek(restoredPosition, false);
          }
        })
        .finally(() => {
          this._restorePending = false;
          this._publishTouchBarPlayerState(
            restoredPosition,
            this._playing,
            'restore'
          );
        });
      this._initMediaSession();
    }

    this._setIntervals();

    // 初始化私人FM
    if (
      this._personalFMTrack.id === 0 ||
      this._personalFMNextTrack.id === 0 ||
      this._personalFMTrack.id === this._personalFMNextTrack.id
    ) {
      const epoch = this._playbackEpoch;
      personalFM().then(result => {
        if (epoch !== this._playbackEpoch) return false;
        this._personalFMTrack = result.data[0];
        this._personalFMNextTrack = result.data[1];
        return this._personalFMTrack;
      });
    }
    // 延迟到微任务执行，避开 store/index.js 尚未完成 export default 的 TDZ 阶段
    this._initializing = false;
    Promise.resolve().then(() => this._syncCurrentTrackLikeStatus());
  }
  _setPlaying(isPlaying, publishTouchBar = true) {
    this._playing = isPlaying;
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      if (isCreateMpris || isMac) this._updateMediaSessionPositionState();
    }
    if (isCreateTray) {
      ipcRenderer?.send('updateTrayPlayState', this._playing);
    }
    if (publishTouchBar) this._publishTouchBarPlayerState();
  }
  _publishTouchBarPlayerState(
    position = null,
    playing = this._playing,
    action = 'state'
  ) {
    if (this._restorePending || !touchBarBridge || !this._currentTrack?.name)
      return;
    const track = this._currentTrack;
    const artists =
      Array.isArray(track.metadataArtists) && track.metadataArtists.length
        ? track.metadataArtists
        : (track.ar || []).map(artist => artist.name).filter(Boolean);
    const currentPosition =
      position === null ? Number(this._howler?.seek()) || 0 : Number(position);
    const directory = touchBarBridge.path.join(
      touchBarBridge.os.homedir(),
      'Library',
      'Application Support',
      'TouchBarPlayer'
    );
    const destination = touchBarBridge.path.join(
      directory,
      'project-playback.json'
    );
    const temporary = destination + '.' + process.pid + '.renderer.tmp';
    try {
      touchBarBridge.fs.mkdirSync(directory, {
        recursive: true,
        mode: 0o700,
      });
      touchBarBridge.fs.chmodSync(directory, 0o700);
      touchBarBridge.fs.writeFileSync(
        temporary,
        JSON.stringify({
          title: track.metadataTitle || track.name,
          artist: artists.join(', '),
          position: currentPosition,
          duration: Math.max(0, Number(track.dt || 0) / 1000),
          playing: playing === true,
          action,
          playbackRate: 1,
          processId: process.ppid,
          updatedAt: Date.now(),
        }),
        { mode: 0o600 }
      );
      touchBarBridge.fs.chmodSync(temporary, 0o600);
      touchBarBridge.fs.renameSync(temporary, destination);
      touchBarBridge.fs.chmodSync(destination, 0o600);
    } catch (error) {
      try {
        touchBarBridge.fs.unlinkSync(temporary);
      } catch (cleanupError) {
        // The temporary file may already have been renamed or never created.
      }
    }
  }
  _setIntervals() {
    // 同步播放进度
    // TODO: 如果 _progress 在别的地方被改变了，
    // 这个定时器会覆盖之前改变的值，是bug
    setInterval(() => {
      if (this._howler === null) return;
      const progress = this._howler.seek();
      if (typeof progress !== 'number' || !Number.isFinite(progress)) return;
      if (progress !== this._progress) {
        this._progress = progress;
        localStorage.setItem('playerCurrentTrackTime', String(progress));
      }
      // macOS clients extrapolate from explicit play, pause and seek anchors.
      // Periodic Howler samples can be slightly older than that local clock and
      // make the lyric highlight jump backward. Linux MPRIS still receives the
      // periodic position below.
      if (isCreateMpris) {
        this._updateMediaSessionPositionState();
        ipcRenderer?.send('playerCurrentTrackTime', this._progress);
      }
    }, 1000);
  }
  _getNextTrack() {
    const next = this._reversed ? this.current - 1 : this.current + 1;

    if (this._playNextList.length > 0) {
      let trackID = this._playNextList[0];
      return [trackID, INDEX_IN_PLAY_NEXT];
    }

    // 循环模式开启，则重新播放当前模式下的相对的下一首
    if (this.repeatMode === 'on') {
      if (this._reversed && this.current === 0) {
        // 倒序模式，当前歌曲是第一首，则重新播放列表最后一首
        return [this.list[this.list.length - 1], this.list.length - 1];
      } else if (this.list.length === this.current + 1) {
        // 正序模式，当前歌曲是最后一首，则重新播放第一首
        return [this.list[0], 0];
      }
    }

    // 返回 [trackID, index]
    return [this.list[next], next];
  }
  _getPrevTrack() {
    const next = this._reversed ? this.current + 1 : this.current - 1;

    // 循环模式开启，则从列表首尾正确环绕。
    if (this.repeatMode === 'on') {
      if (this._reversed && this.current === this.list.length - 1) {
        return [this.list[0], 0];
      } else if (!this._reversed && this.current === 0) {
        return [this.list[this.list.length - 1], this.list.length - 1];
      }
    }

    // 返回 [trackID, index]
    return [this.list[next], next];
  }
  async _shuffleTheList(firstTrackID = this.currentTrackID) {
    let list = this._list.filter(tid => tid !== firstTrackID);
    if (firstTrackID === 'first') list = this._list;
    this._shuffledList = shuffle(list);
    if (firstTrackID !== 'first') this._shuffledList.unshift(firstTrackID);
  }
  async _scrobble(track, time, completed = false) {
    console.debug(
      `[debug][Player.js] scrobble track 👉 ${track.name} by ${track.ar[0].name} 👉 time:${time} completed: ${completed}`
    );
    const trackDuration = ~~(track.dt / 1000);
    time = completed ? trackDuration : ~~time;

    // 一次播放只上报一次：歌曲自然播完时会先走 _nextTrackCallback，
    // 紧接着切歌又会走 _replaceCurrentTrack，两边都会调用到这里。
    // 没有真正播放过的歌曲 (时长为 0) 也不需要上报。
    const howler = this._howler;
    if (howler?._scrobbled || time < 1) return;
    if (howler) howler._scrobbled = true;

    if (track.source !== 'qq') {
      scrobble({
        id: track.id,
        sourceid: this.playlistSource.id,
        time,
      }).catch(error => {
        console.debug('[debug][Player.js] scrobble failed', error);
      });
    }
    if (
      store.state.lastfm.key !== undefined &&
      (time >= trackDuration / 2 || time >= 240)
    ) {
      const timestamp = ~~(new Date().getTime() / 1000) - time;
      trackScrobble({
        artist: track.ar[0].name,
        track: track.name,
        timestamp,
        album: track.al.name,
        trackNumber: track.no,
        duration: trackDuration,
      });
    }
  }
  _playAudioSource(source, autoplay = true, epoch = this._playbackEpoch) {
    if (epoch !== this._playbackEpoch) return false;
    Howler.unload();
    this._howler = new Howl({
      src: [source],
      html5: true,
      preload: true,
      format: ['mp3', 'flac'],
      onend: () => {
        if (epoch === this._playbackEpoch) this._nextTrackCallback();
      },
    });
    this._howler.on('loaderror', (_, errCode) => {
      if (epoch !== this._playbackEpoch) return;
      // https://developer.mozilla.org/en-US/docs/Web/API/MediaError/code
      // code 3: MEDIA_ERR_DECODE
      if (errCode === 3) {
        this._playNextTrack(this._isPersonalFM);
      } else if (errCode === 4) {
        // code 4: MEDIA_ERR_SRC_NOT_SUPPORTED
        store.dispatch('showToast', `无法播放: 不支持的音频格式`);
        this._playNextTrack(this._isPersonalFM);
      } else {
        const t = this.progress;
        this._replaceCurrentTrackAudio(this.currentTrack, false, false).then(
          replaced => {
            if (epoch !== this._playbackEpoch) return;
            // 如果 replaced 为 false，代表当前的 track 已经不是这里想要替换的track
            // 此时则不修改当前的歌曲进度
            if (replaced) {
              this._howler?.seek(t);
              this.play();
            }
          }
        );
      }
    });
    if (autoplay) {
      this.play();
      if (this._currentTrack.name) {
        setTitle(this._currentTrack);
      }
      setTrayLikeState(this.isCurrentTrackLiked);
    }
    this.setOutputDevice();
    return true;
  }
  _getAudioSourceBlobURL(data) {
    // Create a new object URL.
    const source = URL.createObjectURL(new Blob([data]));

    // Clean up the previous object URLs since we've created a new one.
    // Revoke object URLs can release the memory taken by a Blob,
    // which occupied a large proportion of memory.
    for (const url in this.createdBlobRecords) {
      URL.revokeObjectURL(url);
    }

    // Then, we replace the createBlobRecords with new one with
    // our newly created object URL.
    this.createdBlobRecords = [source];

    return source;
  }
  _getAudioSourceFromCache(id, epoch = this._playbackEpoch) {
    return getTrackSource(id).then(t => {
      if (epoch !== this._playbackEpoch || !t) return null;
      return this._getAudioSourceBlobURL(t.source);
    });
  }
  _getAudioSourceFromNetease(track, epoch = this._playbackEpoch) {
    // 统一走本地 NCM API 的 /song/url：outer/url 外链已被网易云废弃（302 跳 404 网页），
    // 游客态非 VIP 歌曲同样可返回完整 MP3 地址，试听片段（freeTrialInfo）不作为完整音源播放
    return getMP3(track.id).then(result => {
      if (epoch !== this._playbackEpoch || !result || !result.data) return null;
      if (!result.data[0]) return null;
      if (!result.data[0].url) return null;
      if (result.data[0].freeTrialInfo !== null) return null; // 跳过只能试听的歌曲
      const source = result.data[0].url.replace(/^http:/, 'https:');
      if (store.state.settings.automaticallyCacheSongs) {
        cacheTrackSource(track, source, result.data[0].br);
      }
      return source;
    });
  }
  _getAudioSourceFromQQ(track, epoch = this._playbackEpoch) {
    // QQ 音质档位：128000 → standard、320000 → higher、flac → flac（不可用时上游降级）
    // 注意：启动恢复播放会在 store/index.js 的 new Player() 期间调用这里，此时 store 模块尚未初始化（TDZ），
    // 因此从 localStorage 的 settings 读取，绝不触碰 store。
    let musicQuality = '320000';
    try {
      const saved = JSON.parse(
        (typeof localStorage !== 'undefined' &&
          localStorage.getItem('settings')) ||
          '{}'
      );
      musicQuality = saved.musicQuality || musicQuality;
    } catch (e) {
      // 读取失败按默认音质
    }
    const qualityMap = {
      128000: 'standard',
      320000: 'higher',
      flac: 'flac',
    };
    return invokeProvider('qq', 'track.playUrl', {
      id: String(track.id),
      ...(track.mediaMid ? { mediaMid: track.mediaMid } : {}),
      quality: qualityMap[musicQuality] || 'higher',
    }).then(result => {
      if (epoch !== this._playbackEpoch) return null;
      this._lastQQPlayError =
        result && result.ok ? null : (result && result.error?.code) || null;
      if (!result || !result.ok) return null;
      this._updateMediaSessionMetaData(track);
      return result.data && result.data.url ? result.data.url : null;
    });
  }
  async _getAudioSourceFromUnblockMusic(track, epoch = this._playbackEpoch) {
    console.debug(`[debug][Player.js] _getAudioSourceFromUnblockMusic`);

    if (
      process.env.IS_ELECTRON !== true ||
      store.state.settings.enableUnblockNeteaseMusic === false
    ) {
      return null;
    }

    /**
     *
     * @param {string=} searchMode
     * @returns {import("@unblockneteasemusic/rust-napi").SearchMode}
     */
    const determineSearchMode = searchMode => {
      /**
       * FastFirst = 0
       * OrderFirst = 1
       */
      switch (searchMode) {
        case 'fast-first':
          return 0;
        case 'order-first':
          return 1;
        default:
          return 0;
      }
    };

    const retrieveSongInfo = await ipcRenderer.invoke(
      'unblock-music',
      store.state.settings.unmSource,
      track,
      {
        enableFlac: store.state.settings.unmEnableFlac || null,
        proxyUri: store.state.settings.unmProxyUri || null,
        searchMode: determineSearchMode(store.state.settings.unmSearchMode),
        config: {
          'joox:cookie': store.state.settings.unmJooxCookie || null,
          'qq:cookie': store.state.settings.unmQQCookie || null,
          'ytdl:exe': store.state.settings.unmYtDlExe || null,
        },
      }
    );

    if (epoch !== this._playbackEpoch) return null;
    if (store.state.settings.automaticallyCacheSongs && retrieveSongInfo?.url) {
      // 对于来自 bilibili 的音源
      // retrieveSongInfo.url 是音频数据的base64编码
      // 其他音源为实际url
      const url =
        retrieveSongInfo.source === 'bilibili'
          ? `data:application/octet-stream;base64,${retrieveSongInfo.url}`
          : retrieveSongInfo.url;
      cacheTrackSource(track, url, 128000, `unm:${retrieveSongInfo.source}`);
    }

    if (!retrieveSongInfo) {
      return null;
    }

    if (retrieveSongInfo.source !== 'bilibili') {
      return retrieveSongInfo.url;
    }

    const buffer = base642Buffer(retrieveSongInfo.url);
    return this._getAudioSourceBlobURL(buffer);
  }
  _getAudioSource(track) {
    const epoch = this._playbackEpoch;
    if (track && track.source === 'qq') {
      return this._getAudioSourceFromQQ(track, epoch);
    }
    return this._getAudioSourceFromCache(String(track.id), epoch)
      .then(source => {
        if (epoch !== this._playbackEpoch) return null;
        return source ?? this._getAudioSourceFromNetease(track, epoch);
      })
      .then(source => {
        if (epoch !== this._playbackEpoch) return null;
        return source ?? this._getAudioSourceFromUnblockMusic(track, epoch);
      })
      .then(source => (epoch === this._playbackEpoch ? source : null));
  }
  playQQTrack(track, tracks = [track], playlistId = 0) {
    if (!track || track.source !== 'qq') return false;
    this._playbackEpoch += 1;
    const queue = Array.isArray(tracks)
      ? tracks.filter(item => item && item.source === 'qq')
      : [];
    this._qqQueue = queue.length ? queue : [track];
    this._qqCurrent = Math.max(
      0,
      this._qqQueue.findIndex(item => item.id === track.id)
    );
    this._list = this._qqQueue.map(item => item.id);
    this._current = this._qqCurrent;
    this._shuffledList = [];
    this._shuffledCurrent = 0;
    this._playNextList = [];
    this._isPersonalFM = false;
    this._playlistSource = { type: 'qq', id: playlistId || 0 };
    this._currentTrack = track;
    this._syncCurrentTrackLikeStatus();
    this._enabled = true;
    // 用户显式双击指定曲目时若无可用音源，停留在该曲给一次明确提示，不连环跳过整个列表
    return this._replaceCurrentTrackAudio(
      track,
      true,
      false,
      UNPLAYABLE_CONDITION.NO_SKIP
    );
  }
  _playQQQueueIndex(
    index,
    autoplay = true,
    ifUnplayableThen = UNPLAYABLE_CONDITION.PLAY_NEXT_TRACK
  ) {
    if (!this._qqQueue.length || index < 0 || index >= this._qqQueue.length) {
      return false;
    }
    this._qqCurrent = index;
    this._current = index;
    this._currentTrack = this._qqQueue[index];
    this._syncCurrentTrackLikeStatus();
    return this._replaceCurrentTrackAudio(
      this._currentTrack,
      autoplay,
      false,
      ifUnplayableThen
    );
  }
  _replaceCurrentTrack(
    id,
    autoplay = true,
    ifUnplayableThen = UNPLAYABLE_CONDITION.PLAY_NEXT_TRACK
  ) {
    if (this._currentTrack?.source === 'qq') {
      const index = this._qqQueue.findIndex(track => track.id === id);
      return this._playQQQueueIndex(
        index < 0 ? this._qqCurrent : index,
        autoplay
      );
    }
    const epoch = this._playbackEpoch;
    if (autoplay && this._currentTrack.name) {
      this._scrobble(this.currentTrack, this._howler?.seek());
    }
    return getTrackDetail(id).then(data => {
      if (epoch !== this._playbackEpoch) return false;
      const track = data.songs[0];
      this._currentTrack = track;
      this._syncCurrentTrackLikeStatus();
      this._updateMediaSessionMetaData(track);
      return this._replaceCurrentTrackAudio(
        track,
        autoplay,
        true,
        ifUnplayableThen
      );
    });
  }
  /**
   * @returns 是否成功加载音频，并使用加载完成的音频替换了howler实例
   */
  _replaceCurrentTrackAudio(
    track,
    autoplay,
    isCacheNextTrack,
    ifUnplayableThen = UNPLAYABLE_CONDITION.PLAY_NEXT_TRACK
  ) {
    this._syncCurrentTrackLikeStatus();
    const epoch = this._playbackEpoch;
    return this._getAudioSource(track).then(source => {
      if (epoch !== this._playbackEpoch) return false;
      if (source) {
        let replaced = false;
        if (track.id === this.currentTrackID) {
          this._playAudioSource(source, autoplay, epoch);
          replaced = true;
        }
        if (isCacheNextTrack) {
          this._cacheNextTrack();
        }
        return replaced;
      } else {
        let toastText = `无法播放 ${track.name}`;
        if (track.source === 'qq') {
          if (track.pay && track.pay.playRequired) {
            toastText = `《${track.name}》是 QQ 会员/付费曲目，可扫码登录 QQ 会员播放，或在手机 QQ 音乐看广告领取“免费听”权益后播放`;
          } else if (this._lastQQPlayError === 'NO_PLAY_URL') {
            toastText = `《${track.name}》暂无免费音源，可尝试登录 QQ 音乐后重试`;
          } else {
            toastText = `QQ音乐当前未提供《${track.name}》的播放地址，可能受版权限制`;
          }
        }
        store.dispatch('showToast', toastText);
        switch (ifUnplayableThen) {
          case UNPLAYABLE_CONDITION.NO_SKIP:
            this._setPlaying(false, false);
            break;
          case UNPLAYABLE_CONDITION.PLAY_NEXT_TRACK:
            this._playNextTrack(this.isPersonalFM);
            break;
          case UNPLAYABLE_CONDITION.PLAY_PREV_TRACK:
            this.playPrevTrack();
            break;
          default:
            store.dispatch(
              'showToast',
              `undefined Unplayable condition: ${ifUnplayableThen}`
            );
            break;
        }
        return false;
      }
    });
  }
  _cacheNextTrack() {
    const epoch = this._playbackEpoch;
    let nextTrackID = this._isPersonalFM
      ? this._personalFMNextTrack?.id ?? 0
      : this._getNextTrack()[0];
    if (!nextTrackID) return;
    if (this._personalFMTrack.id == nextTrackID) return;
    if (this.isQQQueue) {
      const track = this._qqQueue.find(item => item.id === nextTrackID);
      if (track) this._getAudioSource(track);
      return;
    }
    getTrackDetail(nextTrackID).then(data => {
      if (epoch !== this._playbackEpoch) return;
      let track = data.songs[0];
      this._getAudioSource(track);
    });
  }
  _loadSelfFromLocalStorage() {
    const player = JSON.parse(localStorage.getItem('player'));
    if (!player) return;
    for (const [key, value] of Object.entries(player)) {
      this[key] = value;
    }
  }
  _initMediaSession() {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('play', () => {
        this.play();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        this.pause();
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        this.playPrevTrack();
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        this._playNextTrack(this.isPersonalFM);
      });
      navigator.mediaSession.setActionHandler('stop', () => {
        this.pause();
      });
      navigator.mediaSession.setActionHandler('seekto', event => {
        this.seek(event.seekTime);
      });
      navigator.mediaSession.setActionHandler('seekbackward', event => {
        this.seek(this.seek() - (event.seekOffset || 10));
      });
      navigator.mediaSession.setActionHandler('seekforward', event => {
        this.seek(this.seek() + (event.seekOffset || 10));
      });
    }
  }
  _updateMediaSessionMetaData(track) {
    if ('mediaSession' in navigator === false) {
      return;
    }
    let artists = track.ar.map(a => a.name);
    const metadata = {
      title: track.name,
      artist: artists.join(','),
      album: track.al.name,
      artwork: [
        {
          // 媒体信息不在 DOM 里，无法监听 error：只做归一化，不做回退
          src: normalizeImageUrl(track.al?.picUrl, {
            size: 224,
            source: track.source === 'qq' ? 'qq' : 'netease',
          }),
          type: 'image/jpeg',
          sizes: '224x224',
        },
        {
          src: normalizeImageUrl(track.al?.picUrl, {
            size: 512,
            source: track.source === 'qq' ? 'qq' : 'netease',
          }),
          type: 'image/jpeg',
          sizes: '512x512',
        },
      ].filter(item => item.src),
      length: this.mediaSessionDuration,
      trackId: this.current,
      url: '/trackid/' + track.id,
    };
    metadata.title = track.metadataTitle || track.name;
    if (Array.isArray(track.metadataArtists) && track.metadataArtists.length) {
      metadata.artist = track.metadataArtists.join(', ');
    }

    navigator.mediaSession.metadata = new window.MediaMetadata(metadata);
    if (isMac) this._publishTouchBarPlayerState(0, this._playing, 'track');
    if (isCreateMpris) this._updateMediaSessionPositionState();
    // A new track can be announced while Howler still points at the previous
    // track. Publish an explicit zero position so macOS Now Playing clients
    // never inherit the previous track's elapsed time.
    if (isMac) this._updateMediaSessionPositionState(0);
    if (isCreateMpris) {
      this._updateMprisState(track, metadata);
    }
  }
  // OSDLyrics 会检测 Mpris 状态并寻找对应歌词文件，所以要在更新 Mpris 状态之前保证歌词下载完成
  async _updateMprisState(track, metadata) {
    const epoch = this._playbackEpoch;
    if (!store.state.settings.enableOsdlyricsSupport) {
      return ipcRenderer?.send('metadata', metadata);
    }

    let lyricContent;
    if (track.source === 'qq') {
      const result = await invokeProvider('qq', 'track.lyric', {
        id: String(track.id),
      });
      lyricContent = {
        lrc: { lyric: result.ok ? result.data?.lyric || '' : '' },
      };
    } else {
      lyricContent = await getLyric(track.id);
    }

    if (epoch !== this._playbackEpoch) return;
    if (!lyricContent.lrc || !lyricContent.lrc.lyric) {
      return ipcRenderer?.send('metadata', metadata);
    }

    ipcRenderer.send('sendLyrics', {
      track,
      lyrics: lyricContent.lrc.lyric,
    });

    ipcRenderer.on('saveLyricFinished', () => {
      if (epoch === this._playbackEpoch) {
        ipcRenderer?.send('metadata', metadata);
      }
    });
  }
  _updateMediaSessionPositionState(positionOverride) {
    if ('mediaSession' in navigator === false) {
      return;
    }
    if ('setPositionState' in navigator.mediaSession) {
      const duration = this.mediaSessionDuration;
      const currentPosition =
        positionOverride === undefined ? this.seek() : positionOverride;
      const position = Math.min(duration, Math.max(0, currentPosition));
      try {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: 1.0,
          position,
        });
      } catch (error) {
        // Chromium rejects position state when duration/position is transiently invalid.
      }
    }
  }
  _nextTrackCallback() {
    this._scrobble(this._currentTrack, 0, true);
    if (!this.isPersonalFM && this.repeatMode === 'one') {
      this._replaceCurrentTrack(this.currentTrackID);
    } else {
      this._playNextTrack(this.isPersonalFM);
    }
  }
  _loadPersonalFMNextTrack() {
    if (this._personalFMNextLoading) {
      return [false, undefined];
    }
    this._personalFMNextLoading = true;
    const epoch = this._playbackEpoch;
    return personalFM()
      .then(result => {
        if (epoch !== this._playbackEpoch) return [false, undefined];
        if (!result || !result.data) {
          this._personalFMNextTrack = undefined;
        } else {
          this._personalFMNextTrack = result.data[0];
          this._cacheNextTrack(); // cache next track
        }
        this._personalFMNextLoading = false;
        return [true, this._personalFMNextTrack];
      })
      .catch(() => {
        if (epoch !== this._playbackEpoch) return [false, undefined];
        this._personalFMNextTrack = undefined;
        this._personalFMNextLoading = false;
        return [false, this._personalFMNextTrack];
      });
  }
  _playDiscordPresence(track, seekTime = 0) {
    if (
      process.env.IS_ELECTRON !== true ||
      store.state.settings.enableDiscordRichPresence === false
    ) {
      return null;
    }
    let copyTrack = { ...track };
    copyTrack.dt -= seekTime * 1000;
    ipcRenderer?.send('playDiscordPresence', copyTrack);
  }
  _pauseDiscordPresence(track) {
    if (
      process.env.IS_ELECTRON !== true ||
      store.state.settings.enableDiscordRichPresence === false
    ) {
      return null;
    }
    ipcRenderer?.send('pauseDiscordPresence', track);
  }
  _playNextTrack(isPersonal) {
    if (isPersonal) {
      this.playNextFMTrack();
    } else {
      this.playNextTrack();
    }
  }

  appendTrack(trackID) {
    return this.addTrackToQueue(trackID);
  }
  playNextTrack() {
    if (this.isQQQueue) {
      let nextIndex = this._reversed
        ? this._qqCurrent - 1
        : this._qqCurrent + 1;
      if (this.repeatMode === 'one')
        return this._playQQQueueIndex(this._qqCurrent);
      if (this.repeatMode === 'on' && this._qqQueue.length) {
        nextIndex = (nextIndex + this._qqQueue.length) % this._qqQueue.length;
      }
      if (nextIndex < 0 || nextIndex >= this._qqQueue.length) {
        this._howler?.stop();
        this._setPlaying(false);
        return false;
      }
      return this._playQQQueueIndex(nextIndex);
    }
    // TODO: 切换歌曲时增加加载中的状态
    const [trackID, index] = this._getNextTrack();
    if (trackID === undefined) {
      this._howler?.stop();
      this._setPlaying(false);
      return false;
    }
    let next = index;
    if (index === INDEX_IN_PLAY_NEXT) {
      this._playNextList.shift();
      next = this.current;
    }
    this.current = next;
    this._replaceCurrentTrack(trackID);
    return true;
  }
  async playNextFMTrack() {
    if (this._personalFMLoading) {
      return false;
    }
    const epoch = this._playbackEpoch;

    this._isPersonalFM = true;
    if (!this._personalFMNextTrack) {
      this._personalFMLoading = true;
      let result = null;
      let retryCount = 5;
      for (; retryCount >= 0; retryCount--) {
        result = await personalFM().catch(() => null);
        if (epoch !== this._playbackEpoch) return false;
        if (!result) {
          this._personalFMLoading = false;
          store.dispatch('showToast', 'personal fm timeout');
          return false;
        }
        if (result.data?.length > 0) {
          break;
        } else if (retryCount > 0) {
          await delay(1000);
          if (epoch !== this._playbackEpoch) return false;
        }
      }
      if (epoch !== this._playbackEpoch) return false;
      this._personalFMLoading = false;

      if (retryCount < 0) {
        let content = '获取私人FM数据时重试次数过多，请手动切换下一首';
        store.dispatch('showToast', content);
        console.log(content);
        return false;
      }
      // 这里只能拿到一条数据
      this._personalFMTrack = result.data[0];
    } else {
      if (this._personalFMNextTrack.id === this._personalFMTrack.id) {
        return false;
      }
      this._personalFMTrack = this._personalFMNextTrack;
    }
    if (epoch !== this._playbackEpoch) return false;
    if (this._isPersonalFM) {
      this._replaceCurrentTrack(this._personalFMTrack.id);
    }
    this._loadPersonalFMNextTrack();
    return true;
  }
  playPrevTrack() {
    if (this.isQQQueue) {
      let previousIndex = this._reversed
        ? this._qqCurrent + 1
        : this._qqCurrent - 1;
      if (this.repeatMode === 'on' && this._qqQueue.length) {
        previousIndex =
          (previousIndex + this._qqQueue.length) % this._qqQueue.length;
      }
      return this._playQQQueueIndex(
        previousIndex,
        true,
        UNPLAYABLE_CONDITION.PLAY_PREV_TRACK
      );
    }
    const [trackID, index] = this._getPrevTrack();
    if (trackID === undefined) return false;
    this.current = index;
    this._replaceCurrentTrack(
      trackID,
      true,
      UNPLAYABLE_CONDITION.PLAY_PREV_TRACK
    );
    return true;
  }
  resetForSourceSwitch() {
    // 先作废旧任务，确保 stop/unload 触发旧回调时也无法重建播放状态
    runWithoutThrow(() => {
      this._playbackEpoch += 1;
      this._playPauseEpoch += 1;
      this._pausePending = false;
    });
    const howler = this._howler;
    runWithoutThrow(() => howler?.stop());
    runWithoutThrow(() => howler?.unload());
    runWithoutThrow(() => Howler.unload());
    const emptyState = {
      _qqQueue: [],
      _qqCurrent: 0,
      _list: [],
      _shuffledList: [],
      _playNextList: [],
      _currentTrack: {},
      _current: 0,
      _shuffledCurrent: 0,
      _progress: 0,
      _playlistSource: { type: '', id: 0 },
      _isPersonalFM: false,
      _personalFMTrack: { id: 0 },
      _personalFMNextTrack: { id: 0 },
      _personalFMLoading: false,
      _personalFMNextLoading: false,
      _playing: false,
      _enabled: false,
      _restorePending: false,
    };
    for (const [key, value] of Object.entries(emptyState)) {
      runWithoutThrow(() => {
        this[key] = value;
      });
    }
    runWithoutThrow(() => {
      this._howler = null;
    });
    runWithoutThrow(() => {
      for (const url of this.createdBlobRecords) URL.revokeObjectURL(url);
    });
    runWithoutThrow(() => {
      this.createdBlobRecords = [];
    });
    runWithoutThrow(() => localStorage.removeItem('playerCurrentTrackTime'));
    runWithoutThrow(() => setTitle(null));
    runWithoutThrow(() => {
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = 'none';
      }
    });
    runWithoutThrow(() => {
      if (isCreateMpris) {
        ipcRenderer?.send('metadata', {
          trackId: 0,
          artwork: [{ src: '' }],
          length: 0,
          title: '',
          album: '',
          artist: '',
          url: '',
        });
      }
      ipcRenderer?.send('playerCurrentTrackTime', 0);
    });
    return true;
  }

  saveSelfToLocalStorage() {
    let player = {};
    for (let [key, value] of Object.entries(this)) {
      if (excludeSaveKeys.includes(key)) continue;
      player[key] = value;
    }

    localStorage.setItem('player', JSON.stringify(player));
  }

  pause() {
    if (this._pausePending) return;
    const epoch = this._playbackEpoch;
    const actionEpoch = ++this._playPauseEpoch;
    const howler = this._howler;
    const position = this.seek(null, false);
    this._pausePending = Boolean(howler?.playing());
    // Publish the user action immediately. Waiting for Howler's fade callback
    // leaves MediaSession/TouchBar one animation window behind.
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
    this._updateMediaSessionPositionState(position);
    this._publishTouchBarPlayerState(position, false, 'pause');
    howler?.fade(this.volume, 0, PLAY_PAUSE_FADE_DURATION);

    howler?.once('fade', () => {
      if (
        epoch !== this._playbackEpoch ||
        actionEpoch !== this._playPauseEpoch
      ) {
        return;
      }
      this._pausePending = false;
      howler.pause();
      this._setPlaying(false, false);
      setTitle(null);
      this._pauseDiscordPresence(this._currentTrack);
    });
  }
  play() {
    const howler = this._howler;
    const resumePauseFade = this._pausePending && howler?.playing();
    if (howler?.playing() && !resumePauseFade) return;
    const epoch = this._playbackEpoch;
    const actionEpoch = ++this._playPauseEpoch;
    const position = this.seek(null, false);
    this._pausePending = false;

    if (
      howler &&
      typeof navigator !== 'undefined' &&
      'mediaSession' in navigator
    ) {
      navigator.mediaSession.playbackState = 'playing';
    }
    if (howler) {
      this._updateMediaSessionPositionState(position);
      this._publishTouchBarPlayerState(position, true, 'play');
    }

    if (resumePauseFade) {
      howler.fade(howler.volume(), this.volume, PLAY_PAUSE_FADE_DURATION);
      return;
    }

    howler?.play();

    howler?.once('play', () => {
      if (
        epoch !== this._playbackEpoch ||
        actionEpoch !== this._playPauseEpoch
      ) {
        return;
      }
      howler.fade(0, this.volume, PLAY_PAUSE_FADE_DURATION);

      // 播放时确保开启player.
      // 避免因"忘记设置"导致在播放时播放器不显示的Bug
      this._enabled = true;
      this._setPlaying(true);
      if (this._currentTrack.name) {
        setTitle(this._currentTrack);
      }
      this._playDiscordPresence(this._currentTrack, this.seek());
      if (store.state.lastfm.key !== undefined) {
        trackUpdateNowPlaying({
          artist: this.currentTrack.ar[0].name,
          track: this.currentTrack.name,
          album: this.currentTrack.al.name,
          trackNumber: this.currentTrack.no,
          duration: ~~(this.currentTrack.dt / 1000),
        });
      }
    });
  }
  playOrPause() {
    if (this._howler?.playing() && !this._pausePending) {
      this.pause();
    } else {
      this.play();
    }
  }
  seek(time = null, sendMpris = true) {
    if (time !== null && Number.isFinite(Number(time))) {
      const duration = Math.max(0, Number(this.currentTrackDuration) || 0);
      const position = Math.min(duration, Math.max(0, Number(time)));
      this._howler?.seek(position);
      this._progress = position;
      localStorage.setItem('playerCurrentTrackTime', String(position));
      if (isCreateMpris && sendMpris) {
        ipcRenderer?.send('seeked', position);
      }
      // Publish one position update for every explicit seek (UI or system).
      // The playback timer remains Linux-only to avoid snapping macOS clients
      // back to a stale Howler sample during normal playback.
      if (isCreateMpris || isMac) this._updateMediaSessionPositionState();
      if (isMac)
        this._publishTouchBarPlayerState(position, this._playing, 'seek');
      if (this._playing)
        this._playDiscordPresence(this._currentTrack, this.seek(null, false));
    }
    return this._howler === null ? 0 : this._howler.seek();
  }
  mute() {
    if (this.volume === 0) {
      this.volume = this._volumeBeforeMuted;
    } else {
      this._volumeBeforeMuted = this.volume;
      this.volume = 0;
    }
  }
  setOutputDevice() {
    if (this._howler?._sounds.length <= 0 || !this._howler?._sounds[0]._node) {
      return;
    }
    this._howler?._sounds[0]._node.setSinkId(store.state.settings.outputDevice);
  }

  replacePlaylist(
    trackIDs,
    playlistSourceID,
    playlistSourceType,
    autoPlayTrackID = 'first'
  ) {
    this._isPersonalFM = false;
    this._qqQueue = [];
    this._qqCurrent = 0;
    // 清空上一首曲目来源，防止旧 QQ 曲目状态让新的网易云列表误入 QQ 分支并在空队列中静默返回
    this._currentTrack = { id: 0 };
    this.list = trackIDs;
    this.current = 0;
    this._playlistSource = {
      type: playlistSourceType,
      id: playlistSourceID,
    };
    if (this.shuffle) this._shuffleTheList(autoPlayTrackID);
    if (autoPlayTrackID === 'first') {
      this._replaceCurrentTrack(this.list[0]);
    } else {
      this.current = this.list.indexOf(autoPlayTrackID);
      this._replaceCurrentTrack(autoPlayTrackID);
    }
  }
  playAlbumByID(id, trackID = 'first') {
    const epoch = this._playbackEpoch;
    getAlbum(id).then(data => {
      if (epoch !== this._playbackEpoch) return;
      let trackIDs = data.songs.map(t => t.id);
      this.replacePlaylist(trackIDs, id, 'album', trackID);
    });
  }
  playPlaylistByID(id, trackID = 'first', noCache = false) {
    console.debug(
      `[debug][Player.js] playPlaylistByID 👉 id:${id} trackID:${trackID} noCache:${noCache}`
    );
    const epoch = this._playbackEpoch;
    getPlaylistDetail(id, noCache).then(data => {
      if (epoch !== this._playbackEpoch) return;
      let trackIDs = data.playlist.trackIds.map(t => t.id);
      this.replacePlaylist(trackIDs, id, 'playlist', trackID);
    });
  }
  playArtistByID(id, trackID = 'first') {
    const epoch = this._playbackEpoch;
    getArtist(id).then(data => {
      if (epoch !== this._playbackEpoch) return;
      let trackIDs = data.hotSongs.map(t => t.id);
      this.replacePlaylist(trackIDs, id, 'artist', trackID);
    });
  }
  playTrackOnListByID(id, listName = 'default') {
    if (listName === 'default') {
      this._current = this._list.findIndex(t => t === id);
    }
    this._replaceCurrentTrack(id);
  }
  playIntelligenceListById(id, trackID = 'first', noCache = false) {
    const epoch = this._playbackEpoch;
    getPlaylistDetail(id, noCache).then(data => {
      if (epoch !== this._playbackEpoch) return;
      const randomId = Math.floor(
        Math.random() * (data.playlist.trackIds.length + 1)
      );
      const songId = data.playlist.trackIds[randomId].id;
      intelligencePlaylist({ id: songId, pid: id }).then(result => {
        if (epoch !== this._playbackEpoch) return;
        let trackIDs = result.data.map(t => t.id);
        this.replacePlaylist(trackIDs, id, 'playlist', trackID);
      });
    });
  }
  _hasActiveNeteaseQueue() {
    return (
      !this.isQQQueue &&
      Array.isArray(this._list) &&
      this._list.length > 0 &&
      Boolean(this._enabled)
    );
  }

  _insertQQTrackAfterCurrent(track) {
    const insertAt = Math.min(this._qqCurrent + 1, this._qqQueue.length);
    this._qqQueue = [
      ...this._qqQueue.slice(0, insertAt),
      track,
      ...this._qqQueue.slice(insertAt),
    ];
    this._list = this._qqQueue.map(item => item.id);
    this._current = this._qqCurrent;
    return insertAt;
  }

  addTrackToPlayNext(trackOrId, playNow = false) {
    const isQQObject = Boolean(
      trackOrId && typeof trackOrId === 'object' && trackOrId.source === 'qq'
    );
    if (isQQObject) {
      if (!this.isQQQueue && this._hasActiveNeteaseQueue()) {
        store.dispatch(
          'showToast',
          '当前播放列表是网易云音乐，不能混入 QQ 音乐歌曲'
        );
        return false;
      }
      if (!this.isQQQueue || !this._qqQueue.length) {
        const started = this.playQQTrack(trackOrId, [trackOrId]) !== false;
        return started;
      }
      const insertAt = this._insertQQTrackAfterCurrent(trackOrId);
      if (playNow) {
        this._playQQQueueIndex(insertAt, true, UNPLAYABLE_CONDITION.NO_SKIP);
      } else {
        store.dispatch('showToast', '已设为下一首播放');
      }
      return true;
    }
    const trackID =
      trackOrId && typeof trackOrId === 'object' ? trackOrId.id : trackOrId;
    if (trackID === undefined || trackID === null || trackID === '')
      return false;
    if (this.isQQQueue) {
      store.dispatch('showToast', '当前播放列表是 QQ音乐，不能混入网易云歌曲');
      return false;
    }
    this._playNextList = [...this._playNextList, trackID];
    if (playNow) {
      this.playNextTrack();
    } else {
      store.dispatch('showToast', '已设为下一首播放');
    }
    return true;
  }

  addTrackToQueue(trackOrId) {
    const isQQObject = Boolean(
      trackOrId && typeof trackOrId === 'object' && trackOrId.source === 'qq'
    );
    if (isQQObject) {
      if (!this.isQQQueue && this._hasActiveNeteaseQueue()) {
        store.dispatch(
          'showToast',
          '当前播放列表是网易云音乐，不能混入 QQ 音乐歌曲'
        );
        return false;
      }
      if (!this.isQQQueue || !this._qqQueue.length) {
        const started = this.playQQTrack(trackOrId, [trackOrId]) !== false;
        if (started) {
          store.dispatch('showToast', '已加入当前播放列表');
        }
        return started;
      }
      this._qqQueue = [...this._qqQueue, trackOrId];
      this._list = this._qqQueue.map(item => item.id);
      this._current = this._qqCurrent;
      store.dispatch('showToast', '已加入当前播放列表');
      return true;
    }
    const trackID =
      trackOrId && typeof trackOrId === 'object' ? trackOrId.id : trackOrId;
    if (trackID === undefined || trackID === null || trackID === '')
      return false;
    if (this.isQQQueue) {
      store.dispatch('showToast', '当前播放列表是 QQ音乐，不能混入网易云歌曲');
      return false;
    }
    if (!Array.isArray(this._list) || this._list.length === 0) {
      this.replacePlaylist(
        [trackID],
        (this._playlistSource && this._playlistSource.id) || 0,
        (this._playlistSource && this._playlistSource.type) || 'playlist',
        trackID
      );
      store.dispatch('showToast', '已加入当前播放列表');
      return true;
    }
    this._list = [...this._list, trackID];
    if (
      this.shuffle &&
      Array.isArray(this._shuffledList) &&
      this._shuffledList.length
    ) {
      this._shuffledList = [...this._shuffledList, trackID];
    }
    store.dispatch('showToast', '已加入当前播放列表');
    return true;
  }
  playPersonalFM() {
    this._isPersonalFM = true;
    if (this.currentTrackID !== this._personalFMTrack.id) {
      this._replaceCurrentTrack(this._personalFMTrack.id, true);
    } else {
      this.playOrPause();
    }
  }
  async moveToFMTrash() {
    this._isPersonalFM = true;
    let id = this._personalFMTrack.id;
    if (await this.playNextFMTrack()) {
      fmTrash(id);
    }
  }

  sendSelfToIpcMain() {
    if (process.env.IS_ELECTRON !== true) return false;
    let liked = this.isCurrentTrackLiked;
    ipcRenderer?.send('player', {
      playing: this.playing,
      likedCurrentTrack: liked,
    });
    setTrayLikeState(liked);
  }

  switchRepeatMode() {
    if (this._repeatMode === 'on') {
      this.repeatMode = 'one';
    } else if (this._repeatMode === 'one') {
      this.repeatMode = 'off';
    } else {
      this.repeatMode = 'on';
    }
    if (isCreateMpris) {
      ipcRenderer?.send('switchRepeatMode', this.repeatMode);
    }
  }
  switchShuffle() {
    this.shuffle = !this.shuffle;
    if (isCreateMpris) {
      ipcRenderer?.send('switchShuffle', this.shuffle);
    }
  }
  switchReversed() {
    this.reversed = !this.reversed;
  }

  clearPlayNextList() {
    this._playNextList = [];
  }
  removeTrackFromQueue(index) {
    this._playNextList.splice(index, 1);
  }
  // QQ 队列按来源隔离在 _qqQueue，删除要同步修正 _qqCurrent 与 _list 镜像
  removeQQTrackFromQueue(index) {
    if (!this.isQQQueue) return false;
    const position = Number(index);
    if (
      !Number.isInteger(position) ||
      position < 0 ||
      position >= this._qqQueue.length
    ) {
      return false;
    }
    if (position === this._qqCurrent) {
      store.dispatch('showToast', '正在播放的歌曲不能从队列中移除');
      return false;
    }
    this._qqQueue = this._qqQueue.filter((_, item) => item !== position);
    if (position < this._qqCurrent) {
      this._qqCurrent -= 1;
    }
    this._list = this._qqQueue.map(item => item.id);
    this._current = this._qqCurrent;
    return true;
  }
  // 清空当前曲目之后的队列（对应网易云的“清除插队队列”）
  clearQQQueueAfterCurrent() {
    if (!this.isQQQueue) return false;
    if (this._qqQueue.length <= this._qqCurrent + 1) return false;
    this._qqQueue = this._qqQueue.slice(0, this._qqCurrent + 1);
    this._list = this._qqQueue.map(item => item.id);
    this._current = this._qqCurrent;
    return true;
  }
}
