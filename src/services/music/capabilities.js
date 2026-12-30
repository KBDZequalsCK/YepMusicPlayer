/** 页面据此隐藏未支持入口；网易云业务请求仍走既有 @/api/*。 */
export const PROVIDER_META = [
  { id: 'netease', name: '网易云音乐', actions: [] },
  {
    id: 'qq',
    name: 'QQ音乐',
    actions: [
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
    ],
  },
];

// initLocalStorage 只在全新安装（appVersion === null）时写入 localStorage，
// 老用户没有新字段 → 所有读取方必须回退默认值，不做迁移脚本。
export function getEnabledSources(settings) {
  return settings?.enabledSources ?? ['netease', 'qq'];
}

export function supportsAction(source, action) {
  const meta = PROVIDER_META.find(m => m.id === source);
  return !!meta && meta.actions.includes(action);
}
