import { ERROR_CODES } from '../types.js';
import { createAuth } from './auth.js';
import { createQQApi } from './api.js';

const ACTIONS = Object.freeze([
  'auth.qr.create',
  'auth.qr.poll',
  'auth.session.status',
  'auth.logout',
  'user.profile',
  'playlist.recommend',
  'playlist.list',
  'playlist.detail',
  'search.tracks',
  'search.albums',
  'search.artists',
  'search.playlists',
  'track.detail',
  'track.playUrl',
  'track.lyric',
  'track.like',
  'track.likeStatus',
  'playlist.writable',
  'playlist.addTrack',
  'playlist.create',
  'playlist.update',
  'playlist.delete',
  'playlist.removeTrack',
  'album.detail',
  'artist.detail',
]);

function unsupported(message) {
  const error = new Error(message);
  error.code = ERROR_CODES.UNSUPPORTED;
  throw error;
}

export function createQQAdapter(options = {}) {
  const auth = createAuth(options);
  const api = createQQApi(options);
  return {
    id: 'qq',
    name: 'QQ音乐',
    actions: ACTIONS,
    status: auth.status,
    async invoke(action, params = {}) {
      switch (action) {
        case 'auth.qr.create':
          return auth.create();
        case 'auth.qr.poll':
          return auth.poll(params.attemptId);
        case 'auth.session.status':
          return auth.sessionStatus();
        case 'auth.logout':
          return auth.logout();
        case 'user.profile':
          return api.userProfile();
        case 'playlist.recommend':
          return api.recommendPlaylists(params.limit);
        case 'playlist.list':
          return api.playlistList(params.limit);
        case 'playlist.detail':
          return api.playlistDetail(params.id);
        case 'search.tracks':
          return api.searchTracks(params.keywords, params.limit, params.offset);
        case 'search.albums':
          return api.searchAlbums(params.keywords, params.limit, params.offset);
        case 'search.artists':
          return api.searchArtists(
            params.keywords,
            params.limit,
            params.offset
          );
        case 'search.playlists':
          return api.searchPlaylists(
            params.keywords,
            params.limit,
            params.offset
          );
        case 'track.detail':
          return api.trackDetail(params.ids);
        case 'track.playUrl':
          return api.trackPlayUrl(params.id, params.mediaMid, params.quality);
        case 'track.lyric':
          return api.trackLyric(params.id);
        case 'track.like':
          return api.trackLike(params.id, params.like);
        case 'track.likeStatus':
          return api.trackLikeStatus(params.ids);
        case 'playlist.writable':
          return api.playlistWritable();
        case 'playlist.addTrack':
          return api.playlistAddTrack(params.playlistId, params.id);
        case 'playlist.create':
          return api.playlistCreate(params.name, params.desc);
        case 'playlist.update':
          return api.playlistUpdate(params.id, params.name, params.desc);
        case 'playlist.delete':
          return api.playlistDelete(params.id);
        case 'playlist.removeTrack':
          return api.playlistRemoveTrack(params.playlistId, params.id);
        case 'album.detail':
          return api.albumDetail(params.id);
        case 'artist.detail':
          return api.artistDetail(params.id);
        default:
          return unsupported('QQ 该能力尚待真实账号验证');
      }
    },
  };
}

export default createQQAdapter();
