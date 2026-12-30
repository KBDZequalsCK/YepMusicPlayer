/**
 * 主进程 provider 契约常量与 typedef（02 §5.3 ~ §5.5 冻结）。
 * 本文件必须零运行时依赖：scripts/provider-smoke.mjs 会在纯 Node 下直接 import。
 */

/**
 * @typedef {Object} ProviderSession
 * @property {boolean} known        // netease 固定 false；QQ 掌握本地三态时为 true
 * @property {boolean} [loggedIn]   // QQ 仅 state='logged_in' 时为 true
 * @property {'logged_out'|'logged_in'|'expired'} [state] // QQ 本地会话状态，不代表上游刚验活
 */

/**
 * @typedef {Object} ProviderStatus
 * @property {string} id
 * @property {string} name
 * @property {boolean} available               // 适配器加载成功且开关启用
 * @property {string} [reason]                 // available=false 时给出：'disabled' | 'load_failed' | ...
 * @property {ProviderSession} session         // 网易云固定 {known:false}
 * @property {string} [lastErrorCode]          // 最近一次 invoke 的 error.code（供诊断）
 */

/**
 * @typedef {Object} Provider
 * @property {string} id            // 'netease' | 'qq' | 'kugou'
 * @property {string} name
 * @property {string[]} actions     // 白名单，registry 校验
 * @property {() => ProviderStatus} status  // 同步只读本地状态，禁止 Promise 与上游请求
 * @property {(action: string, params: object) => Promise<any>} invoke // 失败抛 ProviderError{code}
 */

/** 错误码表（10 个，新增需升版本，02 §5.3） */
export const ERROR_CODES = Object.freeze({
  UNSUPPORTED: 'UNSUPPORTED',
  NOT_LOGGED_IN: 'NOT_LOGGED_IN',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  RATE_LIMITED: 'RATE_LIMITED',
  CAPTCHA_REQUIRED: 'CAPTCHA_REQUIRED',
  UPSTREAM_ERROR: 'UPSTREAM_ERROR',
  NETWORK_ERROR: 'NETWORK_ERROR',
  PARSE_ERROR: 'PARSE_ERROR',
  NO_PLAY_URL: 'NO_PLAY_URL',
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
});

/** P1 内置平台白名单；未列入的 source 一律 PROVIDER_UNAVAILABLE */
export const PROVIDER_IDS = Object.freeze(['netease', 'qq']);

/** 参数类型上限统一在此声明，registry 据此校验（02 §5.4） */
export const PARAM_TYPES = Object.freeze({
  STRING: 'string',
  NUMBER: 'number',
  BOOLEAN: 'boolean',
  STRING_ARRAY: 'string[]',
  STRING_OR_NUMBER: 'string|number',
});

/**
 * P1 action 与参数声明（02 §G.3/G.5/G.7）。
 * registry 在 adapter 前按这些规则校验，renderer 不得传入额外字段。
 */
export const ACTION_WHITELIST = Object.freeze({
  'auth.qr.create': { phase: 'P1', params: {} },
  'auth.qr.poll': {
    phase: 'P1',
    params: {
      attemptId: {
        type: PARAM_TYPES.STRING,
        required: true,
        minLength: 1,
        maxLength: 128,
        trim: true,
      },
    },
  },
  'auth.session.status': { phase: 'P1', params: {} },
  'auth.logout': { phase: 'P1', params: {} },
  'user.profile': { phase: 'P1', params: {} },
  'playlist.recommend': {
    phase: 'P1',
    params: {
      limit: { type: PARAM_TYPES.NUMBER, min: 1, max: 20, integer: true },
    },
  },
  'playlist.list': {
    phase: 'P1',
    params: {
      limit: {
        type: PARAM_TYPES.NUMBER,
        min: 1,
        max: 100,
        integer: true,
        default: 50,
      },
    },
  },
  'playlist.detail': {
    phase: 'P1',
    params: {
      id: {
        type: PARAM_TYPES.STRING_OR_NUMBER,
        required: true,
        minLength: 1,
      },
    },
  },
  'search.tracks': {
    phase: 'P1',
    params: {
      keywords: {
        type: PARAM_TYPES.STRING,
        required: true,
        minLength: 1,
        maxLength: 100,
        trim: true,
      },
      limit: { type: PARAM_TYPES.NUMBER, min: 1, max: 100, integer: true },
      offset: { type: PARAM_TYPES.NUMBER, min: 0, integer: true },
    },
  },
  'search.albums': {
    phase: 'P1',
    params: {
      keywords: {
        type: PARAM_TYPES.STRING,
        required: true,
        minLength: 1,
        maxLength: 100,
        trim: true,
      },
      limit: { type: PARAM_TYPES.NUMBER, min: 1, max: 100, integer: true },
      offset: { type: PARAM_TYPES.NUMBER, min: 0, integer: true },
    },
  },
  'search.artists': {
    phase: 'P1',
    params: {
      keywords: {
        type: PARAM_TYPES.STRING,
        required: true,
        minLength: 1,
        maxLength: 100,
        trim: true,
      },
      limit: { type: PARAM_TYPES.NUMBER, min: 1, max: 100, integer: true },
      offset: { type: PARAM_TYPES.NUMBER, min: 0, integer: true },
    },
  },
  'search.playlists': {
    phase: 'P1',
    params: {
      keywords: {
        type: PARAM_TYPES.STRING,
        required: true,
        minLength: 1,
        maxLength: 100,
        trim: true,
      },
      limit: { type: PARAM_TYPES.NUMBER, min: 1, max: 100, integer: true },
      offset: { type: PARAM_TYPES.NUMBER, min: 0, integer: true },
    },
  },
  'track.detail': {
    phase: 'P1',
    params: {
      ids: {
        type: PARAM_TYPES.STRING_ARRAY,
        required: true,
        minItems: 1,
        maxItems: 100,
        itemMinLength: 1,
      },
    },
  },
  'track.playUrl': {
    phase: 'P1',
    params: {
      id: { type: PARAM_TYPES.STRING, required: true, minLength: 1 },
      mediaMid: {
        type: PARAM_TYPES.STRING,
        minLength: 1,
        maxLength: 64,
      },
      quality: {
        type: PARAM_TYPES.STRING,
        minLength: 1,
        maxLength: 16,
      },
    },
  },
  'track.lyric': {
    phase: 'P1',
    params: { id: { type: PARAM_TYPES.STRING, required: true, minLength: 1 } },
  },
  'track.like': {
    phase: 'P1',
    params: {
      id: {
        type: PARAM_TYPES.STRING,
        required: true,
        minLength: 1,
        maxLength: 64,
        trim: true,
      },
      like: { type: PARAM_TYPES.BOOLEAN, required: true },
    },
  },
  'track.likeStatus': {
    phase: 'P1',
    params: {
      ids: {
        type: PARAM_TYPES.STRING_ARRAY,
        required: true,
        minItems: 1,
        maxItems: 100,
        itemMinLength: 1,
      },
    },
  },
  'playlist.writable': { phase: 'P1', params: {} },
  'playlist.addTrack': {
    phase: 'P1',
    params: {
      playlistId: {
        type: PARAM_TYPES.STRING_OR_NUMBER,
        required: true,
        minLength: 1,
      },
      id: {
        type: PARAM_TYPES.STRING,
        required: true,
        minLength: 1,
        maxLength: 64,
        trim: true,
      },
    },
  },
  'playlist.create': {
    phase: 'P1',
    params: {
      name: {
        type: PARAM_TYPES.STRING,
        required: true,
        minLength: 1,
        maxLength: 40,
        trim: true,
      },
      desc: {
        type: PARAM_TYPES.STRING,
        maxLength: 200,
        trim: true,
      },
    },
  },
  'playlist.update': {
    phase: 'P1',
    params: {
      id: {
        type: PARAM_TYPES.STRING_OR_NUMBER,
        required: true,
        minLength: 1,
      },
      name: {
        type: PARAM_TYPES.STRING,
        required: true,
        minLength: 1,
        maxLength: 40,
        trim: true,
      },
      desc: {
        type: PARAM_TYPES.STRING,
        maxLength: 200,
        trim: true,
      },
    },
  },
  'playlist.delete': {
    phase: 'P1',
    params: {
      id: {
        type: PARAM_TYPES.STRING_OR_NUMBER,
        required: true,
        minLength: 1,
      },
    },
  },
  'playlist.removeTrack': {
    phase: 'P1',
    params: {
      playlistId: {
        type: PARAM_TYPES.STRING_OR_NUMBER,
        required: true,
        minLength: 1,
      },
      id: {
        type: PARAM_TYPES.STRING,
        required: true,
        minLength: 1,
        maxLength: 64,
        trim: true,
      },
    },
  },
  'album.detail': {
    phase: 'P1',
    params: {
      id: {
        type: PARAM_TYPES.STRING_OR_NUMBER,
        required: true,
        minLength: 1,
      },
    },
  },
  'artist.detail': {
    phase: 'P1',
    params: {
      id: {
        type: PARAM_TYPES.STRING_OR_NUMBER,
        required: true,
        minLength: 1,
      },
    },
  },
});

/** 主进程不提供通用网络能力：params 出现这些键直接拒绝（02 §5.1） */
export const FORBIDDEN_PARAM_KEYS = Object.freeze([
  'url',
  'headers',
  'cookie',
  'referer',
]);
