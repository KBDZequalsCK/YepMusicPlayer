import { ERROR_CODES } from '../types.js';

/**
 * 网易云占位适配器（P0）：网易云的登录与数据请求走既有 renderer 链路
 * （api/* + utils/request.js + loginAccount.vue），不经过 provider:invoke（02 §5.4 注）。
 * 因此这里只上报健康状态，不实现任何 action，也不读 renderer 存储、不发请求。
 */
export default {
  id: 'netease',
  name: '网易云音乐',
  actions: [],
  status() {
    // 主进程不读 renderer 的 localStorage/document.cookie → 会话状态"未知"才是如实结果，禁止伪造 loggedIn
    return {
      id: 'netease',
      name: '网易云音乐',
      available: true,
      session: { known: false },
    };
  },
  async invoke() {
    const err = new Error('netease 不使用 provider:invoke');
    err.code = ERROR_CODES.UNSUPPORTED;
    throw err;
  },
};
