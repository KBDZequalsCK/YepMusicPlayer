import { createHttpClient } from '../httpClient.js';
import { ERROR_CODES } from '../types.js';
import { read } from '../sessionStore.js';

const MUSICU_URL = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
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

  async function request(requestsOrBuilder) {
    const session = read('qq');
    if (session.state !== 'logged_in') {
      throw providerError(ERROR_CODES.NOT_LOGGED_IN, 'QQ 尚未登录');
    }
    const uin = numericUin(session);
    const requests =
      typeof requestsOrBuilder === 'function'
        ? requestsOrBuilder(uin)
        : requestsOrBuilder;
    const client = createClient('qq', { referer: 'https://y.qq.com/' });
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
      if (error && error.code === ERROR_CODES.SESSION_EXPIRED) throw error;
      throw providerError(ERROR_CODES.NETWORK_ERROR, 'QQ 资料请求网络异常');
    }
    if (response && response.status === 401) {
      throw providerError(ERROR_CODES.SESSION_EXPIRED, 'QQ 登录已过期');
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
      const { response } = await request({
        req_0: {
          module: 'playlist.HotRecommendServer',
          method: 'get_hot_recommend',
          param: { async: 1, cmd: 2, lan: 'all' },
        },
      });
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
        let result = await request({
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
        });
        let detailBlock = result.response && result.response.req_0;
        const detailData = detailBlock && detailBlock.data;
        if (
          !dirIdResolved &&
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
            result = await request({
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
            });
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
      const pageSize = Math.min(Math.max(Number(limit) || 50, 1), 100);
      const start = Math.max(Number(offset) || 0, 0);
      const { response } = await request({
        req_0: {
          module: SEARCH_KEY,
          method: 'DoSearchForQQMusicDesktop',
          param: {
            query: String(keywords).trim(),
            page_num: Math.floor(start / pageSize) + 1,
            num_per_page: pageSize,
            search_type: 0,
            searchid: String(Date.now()),
            highlight: 1,
          },
        },
      });
      const data = moduleData(response, 'req_0');
      const body =
        data.body && typeof data.body === 'object' ? data.body : data;
      const song =
        body.song && typeof body.song === 'object' ? body.song : body;
      if (!Array.isArray(song.list)) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 搜索响应结构异常');
      }
      return mapSearchPage({ list: song.list, total: song.totalnum });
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
      const data = moduleData(response, 'req_0');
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
      const { response } = await request({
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
      });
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
