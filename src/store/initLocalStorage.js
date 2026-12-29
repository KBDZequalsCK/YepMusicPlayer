import { playlistCategories } from '@/utils/staticData';
import shortcuts from '@/utils/shortcuts';

console.debug('[debug][initLocalStorage.js]');
const enabledPlaylistCategories = playlistCategories
  .filter(c => c.enable)
  .map(c => c.name);

let localStorage = {
  player: {},
  settings: {
    lang: null,
    musicLanguage: 'all',
    appearance: 'auto',
    themeColor: 'default',
    musicQuality: 320000,
    lyricFontSize: 28,
    outputDevice: 'default',
    showPlaylistsByAppleMusic: true,
    enableUnblockNeteaseMusic: true,
    automaticallyCacheSongs: true,
    cacheLimit: 8192,
    enableReversedMode: false,
    nyancatStyle: false,
    showLyricsTranslation: true,
    lyricsBackground: true,
    enableOsdlyricsSupport: false,
    closeAppOption: 'ask',
    enableDiscordRichPresence: false,
    enableGlobalShortcut: true,
    showLibraryDefault: false,
    subTitleDefault: false,
    linuxEnableCustomTitlebar: false,
    trayIconTheme: 'auto',
    enabledPlaylistCategories,
    proxyConfig: {
      protocol: 'noProxy',
      server: '',
      port: null,
    },
    enableRealIP: false,
    realIP: null,
    enabledSources: ['netease', 'qq'],
    providerListVersion: 2,
    shortcuts: shortcuts,
  },
  data: {
    user: {},
    likedSongPlaylistID: 0,
    lastRefreshCookieDate: 0,
    loginMode: null,
    activeSource: 'netease',
    providerUsers: {},
  },
};

if (process.env.IS_ELECTRON === true) {
  localStorage.settings.automaticallyCacheSongs = true;
}

export function migrateProviderConfig(storage) {
  const settings = JSON.parse(storage.getItem('settings'));
  const data = JSON.parse(storage.getItem('data')) || {};
  if (!settings) return;

  if (settings.providerListVersion !== 2) {
    const enabledSources = Array.isArray(settings.enabledSources)
      ? settings.enabledSources.filter(source =>
          ['netease', 'qq'].includes(source)
        )
      : [];
    // 版本号是一次性加法迁移的闸门，用户之后移除 QQ 不会被重新加回。
    storage.setItem(
      'settings',
      JSON.stringify({
        ...settings,
        enabledSources: [...new Set([...enabledSources, 'netease', 'qq'])],
        providerListVersion: 2,
      })
    );
  }
  storage.setItem(
    'data',
    JSON.stringify({
      activeSource: 'netease',
      providerUsers: {},
      ...data,
    })
  );
}

if (typeof window !== 'undefined') migrateProviderConfig(window.localStorage);

export default localStorage;
