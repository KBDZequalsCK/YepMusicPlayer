import crypto from 'crypto';
import { createHttpClient } from '../httpClient.js';
import { ERROR_CODES } from '../types.js';
import { read } from '../sessionStore.js';

const MUSICU_URL = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
const MUSICS_URL = 'https://u.y.qq.com/cgi-bin/musics.fcg';
const PROFILE_KEY = 'music.UserInfo.userInfoServer';
const PLAYLIST_KEY = 'music.musicasset.PlaylistBaseRead';
const FAVORITES_KEY = 'music.musicasset.PlaylistFavRead';
const PLAYLIST_DETAIL_KEY = 'music.srfDissInfo.DissInfo';
const SEARCH_KEY = 'music.search.SearchCgiService';
const TRACK_DETAIL_KEY = 'music.pf_song_detail_svr';
const VKEY_KEY = 'vkey.GetVkeyServer';
const LYRIC_KEY = 'music.musichallSong.PlayLyricInfo';

function providerError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function text(value) {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : '';
}

function firstText(...values) {
  for (const value of values) {
    const result = text(value);
    if (result) return result;
  }
  return '';
}

function qqAlbumCover(raw = {}) {
  const album = raw.album && typeof raw.album === 'object' ? raw.album : {};
  const direct = firstText(raw.picUrl, raw.albumPicUrl, album.picUrl);
  if (direct) return direct;
  const pmid = firstText(album.pmid, raw.albumpmid);
  return pmid
    ? `https://y.gtimg.cn/music/photo_new/T002R500x500M000${pmid}.jpg`
    : '';
}

export function mapUser(raw = {}) {
  const userId = firstText(raw.uin, raw.userId, raw.id);
  return {
    userId,
    uid: userId ? `qq:${userId}` : '',
    source: 'qq',
    nickname: firstText(raw.nickname, raw.nick, raw.name),
    avatarUrl: firstText(
      raw.avatarUrl,
      raw.avatar,
      raw.headimg,
      raw.headurl,
      raw.headimgurl,
      raw.logo
    ),
  };
}

export function mapTrack(raw = {}) {
  const id = firstText(raw.songmid, raw.mid, raw.id);
  const singers = Array.isArray(raw.singer) ? raw.singer : [];
  return {
    id,
    uid: id ? `qq:${id}` : '',
    source: 'qq',
    name: firstText(raw.songname, raw.name, raw.title),
    metadataTitle: firstText(raw.title, raw.songname, raw.name),
    mediaMid: firstText(raw.file && raw.file.media_mid, raw.media_mid),
    dt:
      Number.isFinite(raw.interval) && raw.interval > 0
        ? raw.interval * 1000
        : 0,
    al: {
      id: firstText(raw.albummid, raw.album && raw.album.mid),
      name: firstText(
        raw.albumname,
        raw.album && raw.album.name,
        raw.album && raw.album.title
      ),
      picUrl: qqAlbumCover(raw),
    },
    ar: singers.map(singer => ({
      id: firstText(singer.mid, singer.id),
      name: firstText(singer.name, singer.title),
    })),
    metadataArtists: singers
      .map(singer => firstText(singer.title, singer.name))
      .filter(Boolean),
    pay: {
      month: Number((raw.pay && raw.pay.pay_month) || 0),
      trackPrice: Number((raw.pay && raw.pay.price_track) || 0),
      playRequired: Number((raw.pay && raw.pay.pay_play) || 0) > 0,
    },
    alia: [],
    tns: [],
    playable: false,
    privilege: { pl: 0, st: 0, fee: 0 },
  };
}

export function mapPlaylist(raw = {}) {
  const id = firstText(raw.dissid, raw.content_id, raw.id, raw.tid, raw.dirId);
  const count = Number.isFinite(raw.song_count)
    ? raw.song_count
    : Number.isFinite(raw.trackCount)
    ? raw.trackCount
    : Number.isFinite(raw.songNum)
    ? raw.songNum
    : Number.isFinite(raw.total_song_num)
    ? raw.total_song_num
    : null;
  return {
    id,
    uid: id ? `qq:${id}` : '',
    source: 'qq',
    name: firstText(
      raw.dissname,
      raw.dirName,
      raw.name,
      raw.title,
      raw.name_short
    ),
    coverImgUrl: firstText(
      raw.coverImgUrl,
      raw.dirPicUrl,
      raw.picurl,
      raw.cover_url,
      raw.cover,
      raw.picUrl,
      raw.logo
    ),
    description: firstText(
      raw.description,
      raw.dirDesc,
      raw.copywriter,
      raw.desc
    ),
    creator: {},
    trackCount: count,
    trackIds: [],
    subscribed: false,
  };
}

export function mapSearchPage(raw = {}) {
  const body = raw.body || raw;
  const song = body.song || {};
  const list = Array.isArray(raw.list)
    ? raw.list
    : Array.isArray(raw.tracks)
    ? raw.tracks
    : Array.isArray(song.list)
    ? song.list
    : [];
  const count = Number.isFinite(raw.total)
    ? raw.total
    : Number.isFinite(song.totalnum)
    ? song.totalnum
    : null;
  return {
    tracks: list.map(mapTrack),
    total: count,
  };
}

export function mapPlaylistDetail(raw = {}) {
  const source =
    raw.playlist && typeof raw.playlist === 'object' ? raw.playlist : raw;
  const tracks = Array.isArray(raw.tracks)
    ? raw.tracks
    : Array.isArray(raw.songlist)
    ? raw.songlist
    : [];
  const mappedTracks = tracks.map(mapTrack);
  const playlist = mapPlaylist(source);
  if (Number.isFinite(raw.total_song_num) && raw.total_song_num >= 0) {
    playlist.trackCount = raw.total_song_num;
  }
  playlist.trackIds = mappedTracks
    .filter(track => track.id)
    .map(track => ({ id: track.id }));
  return { playlist, tracks: mappedTracks };
}

export function mapTrackList(raw) {
  const list = Array.isArray(raw)
    ? raw
    : raw && Array.isArray(raw.songinfo)
    ? raw.songinfo
    : [];
  return { tracks: list.map(mapTrack) };
}

function numericUin(session) {
  const raw = text(session && session.tokens && session.tokens.musicid).replace(
    /^o/i,
    ''
  );
  if (!/^\d{1,20}$/.test(raw)) {
    throw providerError(ERROR_CODES.NOT_LOGGED_IN, 'QQ 登录态缺少账号标识');
  }
  return raw;
}

function gtkFromJar(jar) {
  const cookies = jar && typeof jar.all === 'function' ? jar.all() : [];
  const cookie = ['p_skey', 'skey', 'superkey', 'supertoken', 'pt_oauth_token']
    .map(name => cookies.find(item => item.name === name))
    .find(item => item && item.value);
  if (!cookie) return '5381';
  let hash = 5381;
  for (const character of String(cookie.value)) {
    hash += (hash << 5) + character.charCodeAt(0);
  }
  return String(hash & 0x7fffffff);
}

// QQ PC 客户端请求签名（zzcSign 纯函数实现，算法参考开源项目洛雪音乐 lx-music-desktop）
const ZZC_PART_1_INDEXES = [23, 14, 6, 36, 16, 40, 7, 19];
const ZZC_PART_2_INDEXES = [16, 1, 32, 12, 19, 27, 8, 5];
const ZZC_SCRAMBLE_VALUES = [
  89, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143,
  161, 121, 179,
];
const PC_SEARCH_COMM = Object.freeze({
  _channelid: '0',
  _os_version: '6.2.9200-2',
  ct: '19',
  cv: '2151',
  guid: '1F70E520B2EAA7D25E11760783C53CA9',
  patch: '118',
  psrf_access_token_expiresAt: 0,
  psrf_qqaccess_token: '',
  psrf_qqopenid: '',
  psrf_qqunionid: '',
  tmeAppID: 'qqmusic',
  tmeLoginType: 0,
  uin: '0',
  wid: '7223299733393904640',
});

function zzcSign(textPayload) {
  const hash = crypto
    .createHash('sha1')
    .update(textPayload, 'utf8')
    .digest('hex');
  const part1 = ZZC_PART_1_INDEXES.map(idx => hash[idx]).join('');
  const part2 = ZZC_PART_2_INDEXES.map(idx => hash[idx]).join('');
  const bytes = ZZC_SCRAMBLE_VALUES.map(
    (value, i) => value ^ parseInt(hash.slice(i * 2, i * 2 + 2), 16)
  );
  const b64Part = Buffer.from(bytes)
    .toString('base64')
    .replace(/[\\/+=]/g, '');
  return `zzc${part1}${b64Part}${part2}`.toLowerCase();
}

function getSearchId() {
  let guid = '';
  for (let i = 0; i < 32; i += 1) {
    guid += Math.floor(Math.random() * 16).toString(16);
  }
  const suffix = String(Math.floor(Math.random() * 100000)).padStart(5, '0');
  return guid.toUpperCase() + suffix;
}

function moduleData(response, key, optional = false) {
  const block =
    response &&
    (response[key] || (key === 'req_0' && (response.req_0 || response.req)));
  if (!block || typeof block !== 'object' || Number(block.code) !== 0) {
    if (optional) return null;
    throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 资料请求失败');
  }
  if (!block.data || typeof block.data !== 'object') {
    if (optional) return null;
    throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 资料响应结构异常');
  }
  return block.data;
}

export function createQQApi(options = {}) {
  const createClient = options.createClient || createHttpClient;
  // 游客公共请求专用内存 CookieJar：autoPersist=false，绝不落盘到 qq.json，也不触碰已登录会话
  let guestClient = null;
  function getGuestClient() {
    if (!guestClient) {
      guestClient = createClient('qq', {
        autoPersist: false,
        referer: 'https://y.qq.com/',
      });
    }
    return guestClient;
  }

  // PC 客户端签名请求封装（用于游客取流等场景）：返回业务 data，统一处理限流/上游错误码
  async function zzcPost(client, moduleName, method, param, uin = '0') {
    const comm = { ...PC_SEARCH_COMM, uin: String(uin) };
    const payload = {
      comm,
      [moduleName]: { module: moduleName, method, param },
    };
    const response = await client.post(
      `${MUSICS_URL}?sign=${zzcSign(JSON.stringify(payload))}`,
      payload,
      {
        maxRedirects: 0,
        responseType: 'json',
        validateStatus: () => true,
        headers: { 'User-Agent': 'QQMusic 14090508(android 12)' },
      }
    );
    if (response && [403, 429].includes(response.status)) {
      throw providerError(ERROR_CODES.RATE_LIMITED, 'QQ 请求被限流');
    }
    if (
      !response ||
      response.status !== 200 ||
      !response.data ||
      typeof response.data !== 'object'
    ) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 请求失败');
    }
    const raw = response.data;
    const block = raw[moduleName] || raw.req_0 || raw.req;
    if (
      !block ||
      Number(block.code) !== 0 ||
      !block.data ||
      typeof block.data !== 'object'
    ) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 请求失败');
    }
    return block.data;
  }

  async function request(requestsOrBuilder, options = {}) {
    const session = read('qq');
    const isLoggedIn = session.state === 'logged_in';
    const allowGuest = options.allowGuest === true;
    if (!isLoggedIn && !allowGuest) {
      throw providerError(ERROR_CODES.NOT_LOGGED_IN, 'QQ 尚未登录');
    }
    const uin = isLoggedIn ? numericUin(session) : '0';
    const client = isLoggedIn
      ? createClient('qq', { referer: 'https://y.qq.com/' })
      : getGuestClient();
    const requests =
      typeof requestsOrBuilder === 'function'
        ? requestsOrBuilder(uin)
        : requestsOrBuilder;
    let response;
    try {
      response = await client.post(
        MUSICU_URL,
        {
          comm: {
            ct: 24,
            cv: 0,
            format: 'json',
            g_tk: gtkFromJar(client.jar),
            platform: 'yqq',
            uin,
          },
          ...requests,
        },
        { maxRedirects: 0, responseType: 'json', validateStatus: () => true }
      );
    } catch (error) {
      if (error && error.code === ERROR_CODES.RATE_LIMITED) throw error;
      if (isLoggedIn && error && error.code === ERROR_CODES.SESSION_EXPIRED) {
        throw error;
      }
      throw providerError(ERROR_CODES.NETWORK_ERROR, 'QQ 资料请求网络异常');
    }
    if (response && response.status === 401) {
      // 游客请求返回 401 只视为上游暂不可用，绝不把本地会话伪报成 SESSION_EXPIRED
      if (isLoggedIn) {
        throw providerError(ERROR_CODES.SESSION_EXPIRED, 'QQ 登录已过期');
      }
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 公开接口暂不可用');
    }
    if (response && [403, 429].includes(response.status)) {
      throw providerError(ERROR_CODES.RATE_LIMITED, 'QQ 资料请求被限流');
    }
    if (!response || response.status !== 200) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 资料请求失败');
    }
    if (!response.data || typeof response.data !== 'object') {
      throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 资料响应结构异常');
    }
    return { response: response.data, uin };
  }

  return {
    async recommendPlaylists(limit = 10) {
      const { response } = await request(
        {
          req_0: {
            module: 'playlist.HotRecommendServer',
            method: 'get_hot_recommend',
            param: { async: 1, cmd: 2, lan: 'all' },
          },
        },
        { allowGuest: true }
      );
      const data = moduleData(response, 'req_0');
      const rows = Array.isArray(data.v_hot)
        ? data.v_hot
        : Array.isArray(data.v_playlist)
        ? data.v_playlist
        : Array.isArray(data.list)
        ? data.list
        : [];
      return rows
        .map(mapPlaylist)
        .filter(playlist => playlist.id && playlist.name)
        .slice(0, Math.min(Math.max(Number(limit) || 10, 1), 20));
    },
    async userProfile() {
      const { response, uin } = await request(uin => ({
        req_0: {
          module: PROFILE_KEY,
          method: 'GetLoginUserInfo',
          param: { uin },
        },
      }));
      const data = moduleData(response, 'req_0');
      const raw = data.info || data.userinfo || data.user || data;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 用户资料结构异常');
      }
      const user = mapUser({ ...raw, uin: raw.uin || uin });
      if (!user.userId) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 用户资料缺少账号标识');
      }
      return user;
    },
    async playlistList(limit = 50) {
      const { response } = await request(uin => ({
        req_0: {
          module: PLAYLIST_KEY,
          method: 'GetPlaylistByUin',
          param: { uin },
        },
        req_1: {
          module: FAVORITES_KEY,
          method: 'CgiGetPlaylistFavInfo',
          param: { uin, offset: 0, size: Math.min(limit, 100) },
        },
      }));
      const owned = moduleData(response, 'req_0');
      const favorites = moduleData(response, 'req_1', true);
      const rows = [
        ...(Array.isArray(owned.v_playlist) ? owned.v_playlist : []),
        ...(favorites && Array.isArray(favorites.v_playlist)
          ? favorites.v_playlist
          : []),
      ];
      const unique = new Map();
      rows.forEach(row => {
        const playlist = mapPlaylist(row);
        if (playlist.id && !unique.has(playlist.id)) {
          unique.set(playlist.id, playlist);
        }
      });
      return [...unique.values()].slice(0, Math.min(limit, 100));
    },
    async playlistDetail(id) {
      const rawPlaylistId = String(
        id === null || id === undefined ? '' : id
      ).trim();
      if (!rawPlaylistId) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 歌单参数不合法');
      }
      // QQ CgiGetDiss requires a numeric disstid for real playlists. Keep
      // non-numeric fixture ids as strings so adapter contract tests remain
      // deterministic.
      const playlistId = /^\d+$/.test(rawPlaylistId)
        ? Number(rawPlaylistId)
        : rawPlaylistId;
      if (
        typeof playlistId === 'number' &&
        (!Number.isSafeInteger(playlistId) || playlistId <= 0)
      ) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 歌单参数不合法');
      }
      const songs = [];
      const seen = new Set();
      let directory = {};
      let total = null;
      let offset = 0;
      let page = 0;
      let dirId = 0;
      let dirIdResolved = false;

      while (page < 50) {
        let result = await request(
          {
            req_0: {
              module: PLAYLIST_DETAIL_KEY,
              method: 'CgiGetDiss',
              param: {
                disstid: playlistId,
                dirid: dirId,
                tag: true,
                song_begin: offset,
                song_num: 100,
                userinfo: true,
                orderlist: true,
                onlysonglist: false,
              },
            },
          },
          { allowGuest: true }
        );
        const detailBlock = result.response && result.response.req_0;
        const detailData = detailBlock && detailBlock.data;
        // 个人歌单 dirId 反查依赖用户自己的歌单列表，仅在已登录时执行
        if (
          !dirIdResolved &&
          read('qq').state === 'logged_in' &&
          typeof playlistId === 'number' &&
          detailBlock &&
          (Number(detailBlock.code) !== 0 ||
            Number(detailData && detailData.code) !== 0)
        ) {
          const lookup = await request(uin => ({
            req_0: {
              module: PLAYLIST_KEY,
              method: 'GetPlaylistByUin',
              param: { uin },
            },
            req_1: {
              module: FAVORITES_KEY,
              method: 'CgiGetPlaylistFavInfo',
              param: { uin, offset: 0, size: 100 },
            },
          }));
          const rows = [
            ...(moduleData(lookup.response, 'req_0').v_playlist || []),
            ...((moduleData(lookup.response, 'req_1', true) || {}).v_playlist ||
              []),
          ];
          const matched = rows.find(
            row =>
              String(
                row.tid !== null && row.tid !== undefined
                  ? row.tid
                  : row.dissid !== null && row.dissid !== undefined
                  ? row.dissid
                  : row.id
              ) === rawPlaylistId
          );
          if (matched && Number.isSafeInteger(Number(matched.dirId))) {
            dirId = Number(matched.dirId);
            dirIdResolved = true;
            result = await request(
              {
                req_0: {
                  module: PLAYLIST_DETAIL_KEY,
                  method: 'CgiGetDiss',
                  param: {
                    disstid: playlistId,
                    dirid: dirId,
                    tag: true,
                    song_begin: offset,
                    song_num: 100,
                    userinfo: true,
                    orderlist: true,
                    onlysonglist: false,
                  },
                },
              },
              { allowGuest: true }
            );
          }
        }
        const response = result.response;
        const data = moduleData(response, 'req_0');
        if (data.dirinfo && typeof data.dirinfo === 'object') {
          directory = data.dirinfo;
        }
        const count = Number(
          data.total_song_num !== null && data.total_song_num !== undefined
            ? data.total_song_num
            : data.songnum !== null && data.songnum !== undefined
            ? data.songnum
            : data.total
        );
        if (Number.isFinite(count) && count >= 0) total = count;
        const rows = Array.isArray(data.songlist) ? data.songlist : [];
        for (const row of rows) {
          const track = mapTrack(row);
          if (track.id && !seen.has(track.id)) {
            seen.add(track.id);
            songs.push(row);
          }
        }
        page += 1;
        offset += rows.length;
        if (
          rows.length === 0 ||
          rows.length < 100 ||
          (total !== null && offset >= total)
        ) {
          break;
        }
      }

      return mapPlaylistDetail({
        playlist: { ...directory, id: rawPlaylistId, dissid: playlistId },
        tracks: songs,
        total_song_num: total,
      });
    },
    async searchTracks(keywords, limit = 50, offset = 0) {
      // QQ 网页版 DoSearchForQQMusicDesktop 强制登录；PC 客户端签名协议支持游客搜索
      // 上游签名搜索偶发返回非零业务码，参考开源客户端做法对临时错误做有界重试（每次换新 searchid 与 sign）
      const pageSize = Math.min(Math.max(Number(limit) || 50, 1), 100);
      const start = Math.max(Number(offset) || 0, 0);
      const retryDelay = Number.isFinite(options.retryDelay)
        ? Math.max(options.retryDelay, 0)
        : 250;
      const maxAttempts = 3;
      const trimmedQuery = String(keywords).trim();

      let lastError = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const session = read('qq');
        const isLoggedIn = session.state === 'logged_in';
        const client = isLoggedIn
          ? createClient('qq', { referer: 'https://y.qq.com/' })
          : getGuestClient();
        const comm = { ...PC_SEARCH_COMM };
        if (isLoggedIn) comm.uin = numericUin(session);
        const payload = {
          comm,
          [SEARCH_KEY]: {
            module: SEARCH_KEY,
            method: 'DoSearchForQQMusicDesktop',
            param: {
              grp: 1,
              num_per_page: pageSize,
              page_num: Math.floor(start / pageSize) + 1,
              query: trimmedQuery,
              remoteplace: 'txt.newclient.top',
              search_type: 0,
              searchid: getSearchId(),
            },
          },
        };

        try {
          const response = await client.post(
            `${MUSICS_URL}?sign=${zzcSign(JSON.stringify(payload))}`,
            payload,
            {
              maxRedirects: 0,
              responseType: 'json',
              validateStatus: () => true,
              headers: { 'User-Agent': 'QQMusic 14090508(android 12)' },
            }
          );
          if (response && [403, 429].includes(response.status)) {
            // 限流属于风控信号，立即失败退出，不做自动重试
            throw providerError(ERROR_CODES.RATE_LIMITED, 'QQ 搜索请求被限流');
          }
          if (
            !response ||
            response.status !== 200 ||
            !response.data ||
            typeof response.data !== 'object'
          ) {
            throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 搜索请求失败');
          }
          const raw = response.data;
          const block = raw[SEARCH_KEY] || raw.req_0 || raw.req;
          if (
            !block ||
            Number(block.code) !== 0 ||
            !block.data ||
            typeof block.data !== 'object'
          ) {
            throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 搜索请求失败');
          }
          const data = block.data;
          const body =
            data.body && typeof data.body === 'object' ? data.body : data;
          const song =
            body.song && typeof body.song === 'object' ? body.song : body;
          if (!Array.isArray(song.list)) {
            throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 搜索响应结构异常');
          }
          const metaSum = data.meta ? Number(data.meta.sum) : NaN;
          const total =
            Number.isFinite(metaSum) && metaSum >= 0
              ? metaSum
              : Number.isFinite(song.totalnum)
              ? song.totalnum
              : null;
          return { tracks: song.list.map(mapTrack), total };
        } catch (error) {
          if (error && error.code === ERROR_CODES.RATE_LIMITED) throw error;
          lastError =
            error && error.code
              ? error
              : providerError(ERROR_CODES.NETWORK_ERROR, 'QQ 搜索请求网络异常');
          if (attempt < maxAttempts && retryDelay > 0) {
            await new Promise(resolve => setTimeout(resolve, retryDelay));
          }
        }
      }
      throw (
        lastError ||
        providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 搜索请求失败')
      );
    },
    async trackDetail(ids) {
      const songIds = Array.isArray(ids) ? ids.map(String) : [];
      if (songIds.length === 0 || songIds.length > 100) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 曲目参数不合法');
      }
      const { response } = await request({
        req_0: {
          module: TRACK_DETAIL_KEY,
          method: 'get_song_detail_yqq',
          param: { songinfo: songIds.map(songMid => ({ song_mid: songMid })) },
        },
      });
      const data = moduleData(response, 'req_0');
      const detail = data.track_info || data;
      const songinfo = Array.isArray(detail.songinfo)
        ? detail.songinfo
        : Array.isArray(detail.song_list)
        ? detail.song_list
        : null;
      if (!songinfo) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 曲目响应结构异常');
      }
      return mapTrackList(songinfo);
    },
    async trackPlayUrl(id, mediaMid) {
      const songMid = String(id || '').trim();
      if (!songMid)
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 曲目参数不合法');
      const fileMid = String(mediaMid || songMid).trim();
      if (!/^[A-Za-z0-9]+$/.test(fileMid)) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 音频文件标识不合法');
      }
      let data;
      if (read('qq').state === 'logged_in') {
        // 已登录：沿用持久会话请求，保留会员/登录权限
        const { response } = await request(uin => ({
          req_0: {
            module: VKEY_KEY,
            method: 'CgiGetVkey',
            param: {
              guid: String(Date.now()),
              songmid: [songMid],
              songtype: [0],
              // QQ 的 songmid 用于授权，实际文件名必须使用 file.media_mid。
              // 两者不同；用 songmid 会拿到存在但 404 的伪地址。
              filename: [`M500${fileMid}.mp3`, `C400${fileMid}.m4a`],
              uin,
              loginflag: 1,
              platform: '20',
            },
          },
        }));
        data = moduleData(response, 'req_0');
      } else {
        // 未登录：走 PC 签名协议取游客免费曲目音源（VIP/付费曲上游返回空 purl）
        try {
          data = await zzcPost(
            getGuestClient(),
            VKEY_KEY,
            'CgiGetVkey',
            {
              guid: String(Date.now()),
              songmid: [songMid],
              songtype: [0],
              filename: [`M500${fileMid}.mp3`, `C400${fileMid}.m4a`],
              uin: '0',
              loginflag: 1,
              platform: '20',
            },
            '0'
          );
        } catch (error) {
          if (
            error &&
            (error.code === ERROR_CODES.RATE_LIMITED ||
              error.code === ERROR_CODES.UPSTREAM_ERROR)
          ) {
            throw error;
          }
          throw providerError(
            ERROR_CODES.NETWORK_ERROR,
            'QQ 播放地址请求网络异常'
          );
        }
      }
      const infos = Array.isArray(data.midurlinfo) ? data.midurlinfo : [];
      const prefix = Array.isArray(data.sip) ? data.sip[0] : '';
      const info = infos.find(item => firstText(item && item.purl));
      const purl = firstText(info && info.purl);
      if (!purl || !prefix) {
        throw providerError(ERROR_CODES.NO_PLAY_URL, 'QQ 曲目暂无可用播放地址');
      }
      return { url: `${prefix}${purl}`.replace(/^http:/, 'https:') };
    },
    async trackLyric(id) {
      const songMid = String(id || '').trim();
      if (!songMid)
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 曲目参数不合法');
      const { response } = await request(
        {
          req_0: {
            module: LYRIC_KEY,
            method: 'GetPlayLyricInfo',
            param: {
              songMID: songMid,
              songID: 0,
              trans: 1,
              roma: 0,
              crypt: 0,
              qrc: 0,
            },
          },
        },
        { allowGuest: true }
      );
      const data = moduleData(response, 'req_0');
      const decode = value => {
        if (!value || typeof value !== 'string') return '';
        try {
          return Buffer.from(value, 'base64').toString('utf8');
        } catch (e) {
          return value;
        }
      };
      return { lyric: decode(data.lyric), trans: decode(data.trans) };
    },
  };
}
