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
const PLAYLIST_WRITE_KEY = 'music.musicasset.PlaylistDetailWrite';
const PLAYLIST_BASE_WRITE_KEY = 'music.musicasset.PlaylistBaseWrite';
const SONG_FAV_KEY = 'music.musicasset.SongFavRead';
const SONG_FAV_DIR_ID = 201;
const DUPLICATE_WRITE_CODES = new Set([80092, 200105]);
// QQ 音质档位 → 上游 filename 模板（按可用性从高到低逐档尝试）
// 实测：上游 vkey 只会给“请求列表里排第一且自己有的”那个文件签发 purl，
// 高档位不可用时同请求里的低档位也会拿不到地址，所以必须一档一档单独请求。
const QUALITY_FILE_NAMES = Object.freeze({
  standard: ['M500{fileMid}.mp3', 'C400{fileMid}.m4a'],
  higher: ['M800{fileMid}.mp3', 'M500{fileMid}.mp3'],
  flac: ['F000{fileMid}.flac', 'M800{fileMid}.mp3', 'M500{fileMid}.mp3'],
});
// 公开网页 CGI：专辑详情 / 歌手专辑列表（游客可读，不写 qq.json）
const ALBUM_INFO_URL = 'https://c.y.qq.com/v8/fcg-bin/fcg_v8_album_info_cp.fcg';
const SINGER_ALBUM_URL =
  'https://c.y.qq.com/v8/fcg-bin/fcg_v8_singer_album.fcg';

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

// 专辑 mid → 500×500 封面（上游 CGI 不返回封面 URL，按官方图床规则拼接）
function qqAlbumCoverByMid(albumMid) {
  const mid = text(albumMid).trim();
  return mid
    ? `https://y.gtimg.cn/music/photo_new/T002R500x500M000${mid}_3.jpg`
    : '';
}

// 歌手 mid → 300×300 头像（同上，上游歌手接口只返回 mid）
function qqArtistAvatar(singerMid) {
  const mid = text(singerMid).trim();
  return mid
    ? `https://y.gtimg.cn/music/photo_new/T001R300x300M000${mid}.jpg`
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

function hash33Seed(value, seed = 5381) {
  let hash = seed;
  for (const character of String(value)) {
    hash = (hash + (hash << 5) + character.charCodeAt(0)) | 0;
  }
  return hash & 0x7fffffff;
}

function cookiesForUrl(jar, targetUrl) {
  const all = jar && typeof jar.all === 'function' ? jar.all() : [];
  if (!Array.isArray(all)) return [];
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch (error) {
    return [];
  }
  return all.filter(cookie => {
    if (!cookie || !cookie.name || typeof cookie.value !== 'string')
      return false;
    const domain = String(cookie.domain || '').replace(/^\./, '');
    if (!domain) return false;
    const hostMatches =
      parsed.hostname === domain || parsed.hostname.endsWith(`.${domain}`);
    if (!hostMatches) return false;
    return parsed.pathname.startsWith(cookie.path || '/');
  });
}

function webCsrfTokens(cookies) {
  const pick = names => {
    for (const name of names) {
      const found = cookies.find(c => c && c.name === name && c.value);
      if (found) return String(found.value);
    }
    return '';
  };
  return {
    g_tk: hash33Seed(pick(['skey', 'qqmusic_key', 'qm_keyst'])),
    g_tk_new_20200303: hash33Seed(
      pick(['qqmusic_key', 'p_skey', 'skey', 'qm_keyst'])
    ),
  };
}

function throwUpstreamWriteCode(rawCode) {
  const code = Number(rawCode);
  if (code === 401 || code === 1000 || code === 104400 || code === 104401) {
    throw providerError(ERROR_CODES.SESSION_EXPIRED, 'QQ 登录已过期');
  }
  if (code === 2001) {
    throw providerError(ERROR_CODES.RATE_LIMITED, 'QQ 请求被限流');
  }
  throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 歌单写入请求被拒绝');
}

// 各搜索分区自带 totalnum，作为 meta.sum 缺失时的兜底
function sectionTotal(section) {
  if (!section || typeof section !== 'object') return null;
  const raw = section.totalnum !== undefined ? section.totalnum : section.total;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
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

  function normalizeWriteSongMid(value) {
    const mid = text(value).trim();
    if (!mid || mid.length > 64) {
      throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 曲目参数不合法');
    }
    return mid;
  }

  async function requireLoggedInUin() {
    const session = read('qq');
    if (!session || session.state !== 'logged_in') {
      throw providerError(ERROR_CODES.NOT_LOGGED_IN, 'QQ 尚未登录');
    }
    return numericUin(session);
  }

  async function resolveNumericSongId(songMid) {
    const { response } = await request({
      req_0: {
        module: TRACK_DETAIL_KEY,
        method: 'get_song_detail_yqq',
        param: { song_mid: songMid, song_type: 0 },
      },
    });
    const block = response && response.req_0;
    if (block && Number(block.code) !== 0) {
      throwUpstreamWriteCode(block.code);
    }
    const data = moduleData(response, 'req_0');
    const trackInfo =
      data.track_info && typeof data.track_info === 'object'
        ? data.track_info
        : null;
    const songId = trackInfo ? Number(trackInfo.id) : NaN;
    if (!trackInfo || !Number.isSafeInteger(songId) || songId <= 0) {
      throw providerError(
        ERROR_CODES.UPSTREAM_ERROR,
        'QQ 曲目数字 ID 解析失败'
      );
    }
    const returnedMid = firstText(trackInfo.mid, trackInfo.songmid);
    if (returnedMid && returnedMid !== songMid) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 曲目 ID 校验不一致');
    }
    return songId;
  }

  async function fetchOwnedPlaylistRows() {
    const rows = [];
    let offset = 0;
    for (let page = 0; page < 20; page += 1) {
      const { response } = await request(uin => ({
        req_0: {
          module: PLAYLIST_KEY,
          method: 'GetPlaylistByUin',
          param: { uin, offset, size: 100 },
        },
      }));
      const data = moduleData(response, 'req_0');
      const pageRows = Array.isArray(data.v_playlist) ? data.v_playlist : [];
      rows.push(...pageRows);
      offset += pageRows.length;
      if (
        pageRows.length === 0 ||
        pageRows.length < 100 ||
        data.bFinish === true ||
        data.bFinish === 1
      ) {
        break;
      }
    }
    return rows;
  }

  // 网页写接口通道：musics.fcg + zzcSign + 网页 CSRF comm（Cookie 由持久 client 按域附带）
  async function playlistWriteRequest(method, param) {
    const uin = await requireLoggedInUin();
    const client = createClient('qq', { referer: 'https://y.qq.com/' });
    const csrf = webCsrfTokens(cookiesForUrl(client.jar, MUSICS_URL));
    const payload = {
      comm: {
        uin,
        ct: 24,
        cv: 4747474,
        g_tk: csrf.g_tk,
        g_tk_new_20200303: csrf.g_tk_new_20200303,
        format: 'json',
        inCharset: 'utf-8',
        outCharset: 'utf-8',
        notice: 0,
        platform: 'yqq.json',
        needNewCode: 1,
      },
      req_0: { module: PLAYLIST_WRITE_KEY, method, param },
    };
    const body = JSON.stringify(payload);
    let response;
    try {
      response = await client.post(
        `${MUSICS_URL}?sign=${zzcSign(body)}`,
        body,
        {
          maxRedirects: 0,
          responseType: 'json',
          validateStatus: () => true,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            Referer: 'https://y.qq.com/',
            Origin: 'https://y.qq.com',
          },
        }
      );
    } catch (error) {
      if (
        error &&
        typeof error.code === 'string' &&
        Object.prototype.hasOwnProperty.call(ERROR_CODES, error.code)
      ) {
        throw error;
      }
      throw providerError(ERROR_CODES.NETWORK_ERROR, 'QQ 歌单写入网络异常');
    }
    if (response && response.status === 401) {
      throw providerError(ERROR_CODES.SESSION_EXPIRED, 'QQ 登录已过期');
    }
    if (response && [403, 429].includes(response.status)) {
      throw providerError(ERROR_CODES.RATE_LIMITED, 'QQ 歌单写入请求被限流');
    }
    if (!response || response.status !== 200) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 歌单写入请求失败');
    }
    const raw = response.data;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 歌单写入响应结构异常');
    }
    if (raw.code !== undefined && raw.code !== null && Number(raw.code) !== 0) {
      throwUpstreamWriteCode(raw.code);
    }
    const block = raw.req_0 || raw[PLAYLIST_WRITE_KEY];
    if (!block || typeof block !== 'object') {
      throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 歌单写入响应缺少模块块');
    }
    if (Number(block.code) !== 0) {
      throwUpstreamWriteCode(block.code);
    }
    const data = block.data;
    if (!data || typeof data !== 'object') {
      throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 歌单写入响应缺少 data');
    }
    const retCode =
      data.retCode !== undefined && data.retCode !== null
        ? Number(data.retCode)
        : NaN;
    if (!Number.isFinite(retCode)) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 歌单写入结果未确认');
    }
    if (retCode === 0) return { duplicate: false, data };
    if (DUPLICATE_WRITE_CODES.has(retCode)) return { duplicate: true, data };
    throwUpstreamWriteCode(retCode);
  }

  // 公开网页 CGI（专辑详情 / 歌手专辑列表）：游客可读，用不落盘的内存 client，绝不写 qq.json
  async function publicCgi(url) {
    const client = getGuestClient();
    let response;
    try {
      response = await client.get(url, {
        maxRedirects: 0,
        responseType: 'json',
        validateStatus: () => true,
      });
    } catch (error) {
      throw providerError(ERROR_CODES.NETWORK_ERROR, 'QQ 公开接口网络异常');
    }
    if (response && [403, 429].includes(response.status)) {
      throw providerError(ERROR_CODES.RATE_LIMITED, 'QQ 请求被限流');
    }
    if (
      !response ||
      response.status !== 200 ||
      !response.data ||
      typeof response.data !== 'object'
    ) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 公开接口请求失败');
    }
    if (Number(response.data.code) !== 0) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 公开接口返回异常');
    }
    const data = response.data.data;
    return data && typeof data === 'object' ? data : {};
  }

  async function albumDetail(id) {
    const albumMid = text(id).trim();
    if (!albumMid) {
      throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 专辑参数不合法');
    }
    const data = await publicCgi(
      `${ALBUM_INFO_URL}?albummid=${encodeURIComponent(albumMid)}&format=json`
    );
    const cover = qqAlbumCoverByMid(albumMid);
    const albumName = firstText(data.name, data.albumname);
    const songs = Array.isArray(data.list) ? data.list : [];
    const tracks = songs
      .map(raw => {
        const track = mapTrack(raw);
        track.al = {
          id: firstText(raw.albummid, albumMid),
          name: firstText(raw.albumname, albumName),
          picUrl: cover,
        };
        return track;
      })
      .filter(track => track.id);
    return {
      id: albumMid,
      uid: `qq:album:${albumMid}`,
      source: 'qq',
      name: albumName,
      cover,
      description: firstText(data.desc),
      company: firstText(data.company),
      publishDate: firstText(data.aDate),
      genre: firstText(data.genre, data.lan),
      artist: {
        id: firstText(data.singermid),
        name: firstText(data.singername),
      },
      total: Number(data.total_song_num) || tracks.length,
      tracks,
    };
  }

  async function artistDetail(id) {
    const singerMid = text(id).trim();
    if (!singerMid) {
      throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 歌手参数不合法');
    }
    const data = await publicCgi(
      `${SINGER_ALBUM_URL}?singermid=${encodeURIComponent(
        singerMid
      )}&format=json&num=100&begin=0`
    );
    const rows = Array.isArray(data.list) ? data.list : [];
    const albums = rows
      .map(row => {
        const albumMid = firstText(row.albumMID, row.albummid);
        return {
          id: albumMid,
          name: firstText(row.albumName, row.albumname),
          cover: qqAlbumCoverByMid(albumMid),
          type: firstText(row.albumtype),
          company: firstText(row.company),
          publishDate: firstText(row.pubTime),
          trackCount: Number(
            (row.latest_song || {}).song_count || row.song_count || 0
          ),
          artist: {
            id: firstText(row.singerMID, singerMid),
            name: firstText(row.singerName),
          },
        };
      })
      .filter(album => album.id && album.name);
    return {
      id: singerMid,
      uid: `qq:artist:${singerMid}`,
      source: 'qq',
      name: firstText(data.singer_name, data.singername),
      avatar: qqArtistAvatar(singerMid),
      total: Number(data.total) || albums.length,
      albums,
    };
  }

  // 取播放地址：已登录走持久会话，未登录走 PC 签名游客通道
  async function requestVkey(songMid, fileNames) {
    if (read('qq').state === 'logged_in') {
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
            filename: fileNames,
            uin,
            loginflag: 1,
            platform: '20',
          },
        },
      }));
      return moduleData(response, 'req_0');
    }
    try {
      return await zzcPost(
        getGuestClient(),
        VKEY_KEY,
        'CgiGetVkey',
        {
          guid: String(Date.now()),
          songmid: [songMid],
          songtype: [0],
          filename: fileNames,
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
      throw providerError(ERROR_CODES.NETWORK_ERROR, 'QQ 播放地址请求网络异常');
    }
  }

  // PC 客户端签名搜索：search_type 决定结果类型（0 单曲 / 1 歌手 / 2 专辑 / 3 歌单 / 4 MV）
  // 上游签名搜索偶发返回非零业务码，按既有实现做有界重试（每次换新 searchid 与 sign）
  async function searchRequest(keywords, limit, offset, searchType) {
    const pageSize = Math.min(Math.max(Number(limit) || 20, 1), 100);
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
            search_type: searchType,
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
        const metaSum = data.meta ? Number(data.meta.sum) : NaN;
        const total = Number.isFinite(metaSum) ? metaSum : null;
        return { body, total };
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
      lastError || providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 搜索请求失败')
    );
  }

  // 自建歌单写通道（musicu.fcg 普通通道）：AddPlaylist / EditPlaylist / DelPlaylist 已实测可用
  async function playlistBaseWrite(method, param) {
    const { response } = await request({
      req_0: {
        module: PLAYLIST_BASE_WRITE_KEY,
        method,
        param,
      },
    });
    const data = moduleData(response, 'req_0');
    const retCode =
      data.retCode !== undefined && data.retCode !== null
        ? Number(data.retCode)
        : NaN;
    if (!Number.isFinite(retCode)) {
      throw providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 歌单写入结果未确认');
    }
    if (retCode === 0) return { duplicate: false, data };
    if (DUPLICATE_WRITE_CODES.has(retCode)) return { duplicate: true, data };
    throwUpstreamWriteCode(retCode);
  }

  // 把外部传入的歌单标识（tid / dirId / 数字）解析成本人自建歌单的 dirId
  async function resolveOwnedDirId(playlistId) {
    const targetKey = text(playlistId).trim();
    if (!targetKey) {
      throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 歌单参数不合法');
    }
    const rows = await fetchOwnedPlaylistRows();
    const matched = rows.find(row => {
      if (!row) return false;
      const publicId = firstText(row.tid, row.dissid, row.id);
      return publicId === targetKey || String(row.dirId) === targetKey;
    });
    const dirId = matched ? Number(matched.dirId) : NaN;
    if (!matched || !Number.isSafeInteger(dirId) || dirId <= 0) {
      throw providerError(
        ERROR_CODES.UPSTREAM_ERROR,
        'QQ 目标歌单不在当前账号自建歌单中或不可写'
      );
    }
    const tid = Number(firstText(matched.tid, matched.dissid, matched.id));
    return { dirId, tid: Number.isSafeInteger(tid) ? tid : 0 };
  }

  return {
    albumDetail,
    artistDetail,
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

      async function doDissRequest(beginOffset, dirIdValue) {
        const result = await request(
          {
            req_0: {
              module: PLAYLIST_DETAIL_KEY,
              method: 'CgiGetDiss',
              param: {
                disstid: playlistId,
                dirid: dirIdValue,
                tag: true,
                song_begin: beginOffset,
                song_num: 100,
                userinfo: true,
                orderlist: true,
                onlysonglist: false,
              },
            },
          },
          { allowGuest: true }
        );
        return result.response;
      }

      let dirId = 0;
      let firstResponse = await doDissRequest(0, dirId);
      let detailBlock = firstResponse && firstResponse.req_0;
      let detailData = detailBlock && detailBlock.data;
      // 个人歌单 dirId 反查依赖用户自己的歌单列表，仅在已登录时执行
      if (
        typeof playlistId === 'number' &&
        detailBlock &&
        (Number(detailBlock.code) !== 0 ||
          Number(detailData && detailData.code) !== 0)
      ) {
        if (read('qq').state === 'logged_in') {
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
            firstResponse = await doDissRequest(0, dirId);
          }
        }
      }

      const firstData = moduleData(firstResponse, 'req_0');
      const directory =
        firstData.dirinfo && typeof firstData.dirinfo === 'object'
          ? firstData.dirinfo
          : {};
      const count = Number(
        firstData.total_song_num !== null &&
          firstData.total_song_num !== undefined
          ? firstData.total_song_num
          : firstData.songnum !== null && firstData.songnum !== undefined
          ? firstData.songnum
          : firstData.total
      );
      const total = Number.isFinite(count) && count >= 0 ? count : null;
      const firstRows = Array.isArray(firstData.songlist)
        ? firstData.songlist
        : [];
      const pages = [firstRows];

      if (total !== null && total > firstRows.length) {
        // 已知总页数：按 offset 顺序启动、并发 4 路拉取剩余页，避免串行逐页等待
        const offsets = [];
        for (let off = 100; off < total && offsets.length < 49; off += 100) {
          offsets.push(off);
        }
        const resultsByIndex = new Array(offsets.length);
        let cursor = 0;
        const worker = async () => {
          while (cursor < offsets.length) {
            const index = cursor;
            cursor += 1;
            const response = await doDissRequest(offsets[index], dirId);
            const pageData = moduleData(response, 'req_0');
            resultsByIndex[index] = Array.isArray(pageData.songlist)
              ? pageData.songlist
              : [];
          }
        };
        const workers = [];
        for (let i = 0; i < Math.min(4, offsets.length); i += 1) {
          workers.push(worker());
        }
        await Promise.all(workers);
        for (const rows of resultsByIndex) pages.push(rows || []);
      } else if (total === null && firstRows.length >= 100) {
        // total 未知：保留原有串行翻页直到短页，避免漏歌或空翻
        let offset = firstRows.length;
        for (let page = 1; page < 50; page += 1) {
          const response = await doDissRequest(offset, dirId);
          const pageData = moduleData(response, 'req_0');
          const rows = Array.isArray(pageData.songlist)
            ? pageData.songlist
            : [];
          pages.push(rows);
          offset += rows.length;
          if (rows.length === 0 || rows.length < 100) break;
        }
      }

      const songs = [];
      const seen = new Set();
      for (const rows of pages) {
        for (const row of rows) {
          const track = mapTrack(row);
          if (track.id && !seen.has(track.id)) {
            seen.add(track.id);
            songs.push(row);
          }
        }
      }

      return mapPlaylistDetail({
        playlist: { ...directory, id: rawPlaylistId, dissid: playlistId },
        tracks: songs,
        total_song_num: total,
      });
    },
    async searchTracks(keywords, limit = 50, offset = 0) {
      const { body, total } = await searchRequest(keywords, limit, offset, 0);
      const song =
        body.song && typeof body.song === 'object' ? body.song : body;
      if (!Array.isArray(song.list)) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 搜索响应结构异常');
      }
      return {
        tracks: song.list.map(mapTrack),
        total: total === null ? sectionTotal(song) : total,
      };
    },
    async searchAlbums(keywords, limit = 20, offset = 0) {
      const { body, total } = await searchRequest(keywords, limit, offset, 2);
      const album =
        body.album && typeof body.album === 'object' ? body.album : body;
      const rows = Array.isArray(album.list) ? album.list : [];
      return {
        albums: rows.map(row => ({
          id: firstText(row.albumMID, row.albumId),
          name: firstText(row.albumName, row.name),
          picUrl: firstText(row.albumPic, row.picUrl).replace(
            /^http:/,
            'https:'
          ),
          publishDate: firstText(row.publicTime),
          trackCount: Number(row.song_count || 0),
          artist: {
            id: firstText(row.singerMID),
            name: firstText(row.singerName),
          },
        })),
        total: total === null ? sectionTotal(album) : total,
      };
    },
    async searchArtists(keywords, limit = 20, offset = 0) {
      const { body, total } = await searchRequest(keywords, limit, offset, 1);
      const singer =
        body.singer && typeof body.singer === 'object' ? body.singer : body;
      const rows = Array.isArray(singer.list) ? singer.list : [];
      return {
        artists: rows.map(row => ({
          id: firstText(row.singerMID, row.singerId),
          name: firstText(row.singerName, row.name),
          picUrl: firstText(row.singerPic, row.picUrl).replace(
            /^http:/,
            'https:'
          ),
          albumCount: Number(row.albumNum || 0),
          trackCount: Number(row.songNum || 0),
        })),
        total: total === null ? sectionTotal(singer) : total,
      };
    },
    async searchPlaylists(keywords, limit = 20, offset = 0) {
      const { body, total } = await searchRequest(keywords, limit, offset, 3);
      const songlist =
        body.songlist && typeof body.songlist === 'object'
          ? body.songlist
          : body;
      const rows = Array.isArray(songlist.list) ? songlist.list : [];
      return {
        playlists: rows.map(row => ({
          id: firstText(row.dissid, row.id),
          name: firstText(row.dissname, row.name),
          picUrl: firstText(row.imgurl, row.picUrl).replace(/^http:/, 'https:'),
          description: firstText(row.introduction, row.desc),
          trackCount: Number(row.song_count || 0),
          creator: {
            userId: firstText(row.creator && row.creator.qq),
            nickname: firstText(row.creator && row.creator.name),
          },
        })),
        total: total === null ? sectionTotal(songlist) : total,
      };
    },
    async trackDetail(ids) {
      if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 曲目参数不合法');
      }
      const songIds = [];
      const seen = new Set();
      for (const value of ids) {
        if (value === null || value === undefined) continue;
        const songMid = String(value).trim();
        if (!songMid || seen.has(songMid)) continue;
        seen.add(songMid);
        songIds.push(songMid);
      }
      if (songIds.length === 0) return { tracks: [] };

      async function fetchOne(songMid) {
        const { response } = await request(
          {
            req_0: {
              module: TRACK_DETAIL_KEY,
              method: 'get_song_detail_yqq',
              param: { song_mid: songMid, song_type: 0 },
            },
          },
          { allowGuest: true }
        );
        const data = moduleData(response, 'req_0');
        const trackInfo = data.track_info;
        if (
          !trackInfo ||
          typeof trackInfo !== 'object' ||
          Array.isArray(trackInfo)
        ) {
          throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 曲目响应结构异常');
        }
        const rawTrack = Array.isArray(trackInfo.songinfo)
          ? trackInfo.songinfo[0]
          : trackInfo;
        if (
          !rawTrack ||
          typeof rawTrack !== 'object' ||
          Array.isArray(rawTrack)
        ) {
          throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 曲目响应结构异常');
        }
        return mapTrack({
          ...rawTrack,
          songmid: firstText(rawTrack.songmid, rawTrack.mid) || songMid,
        });
      }

      // 单个 mid 失败不影响其它曲目：全部失败才抛首个错误；限流/会话过期为全局信号，停止派发新请求
      const results = new Array(songIds.length);
      const errors = new Array(songIds.length);
      let cursor = 0;
      let fatalError = null;
      const worker = async () => {
        while (cursor < songIds.length && !fatalError) {
          const index = cursor;
          cursor += 1;
          try {
            results[index] = await fetchOne(songIds[index]);
          } catch (error) {
            const mapped =
              error &&
              typeof error.code === 'string' &&
              Object.prototype.hasOwnProperty.call(ERROR_CODES, error.code)
                ? error
                : providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 曲目请求失败');
            errors[index] = mapped;
            if (
              mapped.code === ERROR_CODES.RATE_LIMITED ||
              mapped.code === ERROR_CODES.SESSION_EXPIRED
            ) {
              fatalError = mapped;
            }
          }
        }
      };
      const workers = [];
      for (let i = 0; i < Math.min(4, songIds.length); i += 1) {
        workers.push(worker());
      }
      await Promise.all(workers);
      if (fatalError) throw fatalError;
      const tracks = results.filter(Boolean);
      if (tracks.length === 0) {
        throw (
          errors.find(Boolean) ||
          providerError(ERROR_CODES.UPSTREAM_ERROR, 'QQ 曲目请求失败')
        );
      }
      return { tracks };
    },
    async trackPlayUrl(id, mediaMid, quality) {
      const songMid = String(id || '').trim();
      if (!songMid)
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 曲目参数不合法');
      const fileMid = String(mediaMid || songMid).trim();
      if (!/^[A-Za-z0-9]+$/.test(fileMid)) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 音频文件标识不合法');
      }
      const templates =
        QUALITY_FILE_NAMES[quality] || QUALITY_FILE_NAMES.standard;
      let lastError = null;
      for (const template of templates) {
        const fileNames = [template.replace('{fileMid}', fileMid)];
        let data;
        try {
          data = await requestVkey(songMid, fileNames);
        } catch (error) {
          // 限流 / 会话过期等全局错误直接抛出，不继续降级
          if (
            error &&
            (error.code === ERROR_CODES.RATE_LIMITED ||
              error.code === ERROR_CODES.SESSION_EXPIRED ||
              error.code === ERROR_CODES.NETWORK_ERROR)
          ) {
            throw error;
          }
          lastError = error;
          continue;
        }
        const infos = Array.isArray(data.midurlinfo) ? data.midurlinfo : [];
        const prefix = Array.isArray(data.sip) ? data.sip[0] : '';
        const info =
          fileNames
            .map(name =>
              infos.find(
                item => item && firstText(item.purl) && item.filename === name
              )
            )
            .find(Boolean) || infos.find(item => firstText(item && item.purl));
        const purl = firstText(info && info.purl);
        if (purl && prefix) {
          return { url: `${prefix}${purl}`.replace(/^http:/, 'https:') };
        }
        lastError = providerError(
          ERROR_CODES.NO_PLAY_URL,
          'QQ 曲目暂无可用播放地址'
        );
      }
      throw (
        lastError ||
        providerError(ERROR_CODES.NO_PLAY_URL, 'QQ 曲目暂无可用播放地址')
      );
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
    async trackLike(id, like) {
      const songMid = normalizeWriteSongMid(id);
      if (typeof like !== 'boolean') {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 喜欢参数不合法');
      }
      await requireLoggedInUin();
      const songId = await resolveNumericSongId(songMid);
      await playlistWriteRequest(like ? 'AddSonglist' : 'DelSonglist', {
        dirId: SONG_FAV_DIR_ID,
        bFmtUtf8: true,
        v_songInfo: [{ songId, songType: 0 }],
      });
      return { id: songMid, like };
    },
    async trackLikeStatus(ids) {
      if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 曲目参数不合法');
      }
      const songMids = ids.map(item => normalizeWriteSongMid(item));
      const { response } = await request({
        req_0: {
          module: SONG_FAV_KEY,
          method: 'IsSongFanByMid',
          param: { v_songMid: songMids },
        },
      });
      const data = moduleData(response, 'req_0');
      const fan =
        data.m_fan && typeof data.m_fan === 'object' ? data.m_fan : {};
      return {
        likedIds: songMids.filter(mid => fan[mid] === true || fan[mid] === 1),
      };
    },
    async playlistWritable() {
      await requireLoggedInUin();
      const rows = await fetchOwnedPlaylistRows();
      const seen = new Set();
      const list = [];
      for (const row of rows) {
        const dirId = Number(row && row.dirId);
        const id = firstText(row && row.tid, row && row.dissid, row && row.id);
        if (
          !row ||
          !Number.isSafeInteger(dirId) ||
          dirId <= 0 ||
          dirId === SONG_FAV_DIR_ID ||
          !id ||
          seen.has(dirId)
        ) {
          continue;
        }
        seen.add(dirId);
        const rawCount =
          row.songNum !== undefined && row.songNum !== null
            ? row.songNum
            : row.song_count;
        const trackCount = Number.isFinite(Number(rawCount))
          ? Number(rawCount)
          : null;
        list.push({
          id,
          dirId,
          name: firstText(row.dirName, row.dissname, row.name),
          coverImgUrl: firstText(
            row.picUrl,
            row.picurl,
            row.bigpicUrl,
            row.dirPicUrl
          ).replace(/^http:/, 'https:'),
          trackCount,
        });
      }
      return list;
    },
    async playlistCreate(name, desc) {
      const dirName = text(name).trim();
      if (!dirName) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 歌单名称不合法');
      }
      const dirDesc = text(desc).trim();
      const { data } = await playlistBaseWrite('AddPlaylist', {
        dirName,
        ...(dirDesc ? { dirDesc } : {}),
      });
      const result = (data && data.result) || {};
      const dirId = Number(result.dirId);
      const tid = Number(result.tid);
      if (!Number.isSafeInteger(dirId) || dirId <= 0) {
        throw providerError(
          ERROR_CODES.UPSTREAM_ERROR,
          'QQ 歌单创建结果未确认'
        );
      }
      // id/tid 用字符串，与 playlist.writable 返回的公开 id 形态一致
      const publicId = String(
        Number.isSafeInteger(tid) && tid > 0 ? tid : dirId
      );
      return {
        id: publicId,
        dirId,
        tid: publicId,
        name: dirName,
      };
    },
    async playlistUpdate(playlistId, name, desc) {
      const dirName = text(name).trim();
      if (!dirName) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 歌单名称不合法');
      }
      const { dirId } = await resolveOwnedDirId(playlistId);
      const dirDesc = text(desc).trim();
      // mask：1=名称、2=简介（实测 mask=1|2 生效）
      const mask = dirDesc ? 3 : 1;
      await playlistBaseWrite('EditPlaylist', {
        dirId,
        mask,
        dirNewName: dirName,
        ...(dirDesc ? { dirNewDesc: dirDesc } : {}),
      });
      // 上游普通通道返回的中文是 GBK，不能直接透传，这里用自己发出的名称
      return {
        id: String(dirId),
        dirId,
        name: dirName,
      };
    },
    async playlistDelete(playlistId) {
      const { dirId } = await resolveOwnedDirId(playlistId);
      await playlistBaseWrite('DelPlaylist', { dirId });
      return { id: String(dirId), dirId };
    },
    async playlistRemoveTrack(playlistId, id) {
      const songMid = normalizeWriteSongMid(id);
      const { dirId, tid } = await resolveOwnedDirId(playlistId);
      const songId = await resolveNumericSongId(songMid);
      const { response } = await request({
        req_0: {
          module: PLAYLIST_WRITE_KEY,
          method: 'DelSonglist',
          param: {
            dirId,
            ...(tid ? { tid } : {}),
            bFmtUtf8: true,
            v_songInfo: [{ songId, songType: 0 }],
          },
        },
      });
      const data = moduleData(response, 'req_0');
      const retCode =
        data.retCode !== undefined && data.retCode !== null
          ? Number(data.retCode)
          : NaN;
      if (!Number.isFinite(retCode)) {
        throw providerError(
          ERROR_CODES.UPSTREAM_ERROR,
          'QQ 歌单删歌结果未确认'
        );
      }
      // 重复删除上游同样返回 80092/200105，按幂等成功处理
      if (retCode !== 0 && !DUPLICATE_WRITE_CODES.has(retCode)) {
        throwUpstreamWriteCode(retCode);
      }
      return { playlistId: String(dirId), id: songMid };
    },
    async playlistAddTrack(playlistId, id) {
      const targetKey = text(playlistId).trim();
      if (!targetKey || targetKey.length > 128) {
        throw providerError(ERROR_CODES.PARSE_ERROR, 'QQ 歌单参数不合法');
      }
      const songMid = normalizeWriteSongMid(id);
      await requireLoggedInUin();
      const rows = await fetchOwnedPlaylistRows();
      const matched = rows.find(row => {
        if (!row) return false;
        const publicId = firstText(row.tid, row.dissid, row.id);
        return publicId === targetKey || String(row.dirId) === targetKey;
      });
      const dirId = matched ? Number(matched.dirId) : NaN;
      if (!matched || !Number.isSafeInteger(dirId) || dirId <= 0) {
        throw providerError(
          ERROR_CODES.UPSTREAM_ERROR,
          'QQ 目标歌单不在当前账号自建歌单中或不可写'
        );
      }
      const tid = Number(firstText(matched.tid, matched.dissid, matched.id));
      const songId = await resolveNumericSongId(songMid);
      const param = {
        dirId,
        ...(Number.isSafeInteger(tid) && tid > 0 ? { tid } : {}),
        bFmtUtf8: true,
        v_songInfo: [{ songId, songType: 0 }],
      };
      await playlistWriteRequest('AddSonglist', param);
      return { playlistId: String(playlistId), id: songMid };
    },
  };
}
