import Vue from 'vue';
import VueRouter from 'vue-router';
import { isLooseLoggedIn, isAccountLoggedIn } from '@/utils/auth';
import store from '@/store';
import { getActiveSource, getStatus } from '@/services/music';

Vue.use(VueRouter);

const ProviderNotice = {
  name: 'ProviderNotice',
  render(h) {
    const messages = {
      providerUnavailable: 'QQ音乐当前不可用，请手动选择其他平台',
      providerMismatch: '当前页面与所选音乐平台不匹配',
      providerUnsupported: '该页面暂仅支持网易云音乐',
    };
    return h('div', { class: 'provider-notice' }, messages[this.$route.name]);
  },
};

const NETEASE_ONLY_ROUTES = [
  'album',
  'artist',
  'artistMV',
  'mv',
  'searchType',
  'newAlbum',
  'likedSongs',
  'dailySongs',
];
const QQ_ROUTE_BYPASS = [
  'login',
  'loginUsername',
  'loginAccount',
  'loginProvider',
  'settings',
  'lastfmCallback',
  'providerUnavailable',
  'providerMismatch',
  'providerUnsupported',
];
// QQ 未登录也可浏览的公开内容页（只走 QQ provider，不触发网易云接口）
const QQ_GUEST_ROUTES = [
  'home',
  'explore',
  'search',
  'playlist',
  'qqAlbum',
  'qqArtist',
];

const routes = [
  {
    path: '/',
    name: 'home',
    component: () => import('@/views/home.vue'),
    meta: {
      keepAlive: true,
      savePosition: true,
    },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/login.vue'),
  },
  {
    path: '/login/username',
    name: 'loginUsername',
    component: () => import('@/views/loginUsername.vue'),
  },
  {
    path: '/login/account',
    name: 'loginAccount',
    component: () => import('@/views/loginAccount.vue'),
  },
  {
    path: '/login/:source',
    name: 'loginProvider',
    component: () => import('@/views/loginProvider.vue'),
    beforeEnter(to, from, next) {
      next(
        to.params.source === 'netease' ? { path: '/login/account' } : undefined
      );
    },
  },
  {
    path: '/playlist/:id',
    name: 'playlist',
    component: () => import('@/views/playlist.vue'),
    meta: {
      keepAlive: true,
    },
  },
  {
    path: '/album/:id',
    name: 'album',
    component: () => import('@/views/album.vue'),
  },
  {
    path: '/artist/:id',
    name: 'artist',
    component: () => import('@/views/artist.vue'),
    meta: {
      keepAlive: true,
      savePosition: true,
    },
  },
  {
    path: '/artist/:id/mv',
    name: 'artistMV',
    component: () => import('@/views/artistMV.vue'),
    meta: {
      keepAlive: true,
    },
  },
  {
    path: '/mv/:id',
    name: 'mv',
    component: () => import('@/views/mv.vue'),
  },
  {
    path: '/next',
    name: 'next',
    component: () => import('@/views/next.vue'),
    meta: {
      keepAlive: true,
      savePosition: true,
    },
  },
  {
    path: '/search/:keywords?',
    name: 'search',
    component: () => import('@/views/search.vue'),
    meta: {
      keepAlive: true,
    },
  },
  {
    path: '/search/:keywords/:type',
    name: 'searchType',
    component: () => import('@/views/searchType.vue'),
  },
  {
    path: '/new-album',
    name: 'newAlbum',
    component: () => import('@/views/newAlbum.vue'),
  },
  {
    path: '/explore',
    name: 'explore',
    component: () => import('@/views/explore.vue'),
    meta: {
      keepAlive: true,
      savePosition: true,
    },
  },
  {
    path: '/library',
    name: 'library',
    component: () => import('@/views/library.vue'),
    meta: {
      requireLogin: true,
      keepAlive: true,
      savePosition: true,
    },
  },
  {
    path: '/library/liked-songs',
    name: 'likedSongs',
    component: () => import('@/views/playlist.vue'),
    meta: {
      requireLogin: true,
    },
  },
  {
    path: '/settings',
    name: 'settings',
    component: () => import('@/views/settings.vue'),
  },
  {
    path: '/daily/songs',
    name: 'dailySongs',
    component: () => import('@/views/dailyTracks.vue'),
    meta: {
      requireAccountLogin: true,
    },
  },
  {
    path: '/lastfm/callback',
    name: 'lastfmCallback',
    component: () => import('@/views/lastfmCallback.vue'),
  },
  {
    path: '/provider/:source/unavailable',
    name: 'providerUnavailable',
    component: ProviderNotice,
  },
  {
    path: '/provider/:source/mismatch',
    name: 'providerMismatch',
    component: ProviderNotice,
  },
  {
    path: '/provider/:source/unsupported',
    name: 'providerUnsupported',
    component: ProviderNotice,
  },
  {
    path: '/qq/album/:id',
    name: 'qqAlbum',
    component: () => import('@/views/qqAlbum.vue'),
    meta: { provider: 'qq' },
  },
  {
    path: '/qq/artist/:id',
    name: 'qqArtist',
    component: () => import('@/views/qqArtist.vue'),
    meta: { provider: 'qq' },
  },
];

const router = new VueRouter({
  mode: process.env.IS_ELECTRON ? 'hash' : 'history',
  routes,
});

const originalPush = VueRouter.prototype.push;
VueRouter.prototype.push = function push(location) {
  return originalPush.call(this, location).catch(err => err);
};

router.beforeEach(async (to, from, next) => {
  let activeSource = getActiveSource();
  if (!['netease', 'qq'].includes(activeSource)) {
    activeSource = 'netease';
    store.commit('updateData', { key: 'activeSource', value: activeSource });
    store.dispatch('showToast', '平台配置异常，已恢复为网易云音乐');
  }

  const requestedSource = to.query.source || to.params.source;
  if (
    requestedSource &&
    requestedSource !== activeSource &&
    !QQ_ROUTE_BYPASS.includes(to.name)
  ) {
    // 来源不匹配的直达 URL 只提示，绝不发另一平台请求或切换 active。
    return next({
      name: 'providerMismatch',
      params: { source: activeSource },
      query: { from: to.fullPath },
    });
  }

  // QQ 专属页面（QQ 专辑/歌手）：当前平台不是 QQ 时同样只提示，不跨平台取数
  if (
    to.meta.provider &&
    to.meta.provider !== activeSource &&
    !QQ_ROUTE_BYPASS.includes(to.name)
  ) {
    return next({
      name: 'providerMismatch',
      params: { source: activeSource },
      query: { from: to.fullPath },
    });
  }

  if (activeSource === 'qq' && !QQ_ROUTE_BYPASS.includes(to.name)) {
    // 网易云专属页面在任何 QQ 登录态下都只提示不支持，不进入 QQ 登录也不加载网易云内容
    if (NETEASE_ONLY_ROUTES.includes(to.name)) {
      return next({
        name: 'providerUnsupported',
        params: { source: 'qq' },
      });
    }
    const status = await getStatus('qq');
    if (!status || !status.available) {
      return next({
        name: 'providerUnavailable',
        params: { source: 'qq' },
      });
    }
    const isQQLoggedIn = status.state === 'logged_in';
    // QQ 未登录/过期：首页、发现、搜索、QQ 歌单详情直接放行；个人音乐库等仍引导扫码，不自动回退网易云
    if (!isQQLoggedIn && !QQ_GUEST_ROUTES.includes(to.name)) {
      return next({
        name: 'loginProvider',
        params: { source: 'qq' },
        query: status.state === 'expired' ? { reason: 'expired' } : {},
      });
    }
    if (isQQLoggedIn && !from.name && to.name === 'home') {
      return next({ name: 'library' });
    }
    return next();
  }

  // 网易云登录 guard 绝不能拦截 QQ active 的内容路由。
  if (activeSource === 'netease' && to.meta.requireAccountLogin) {
    return next(isAccountLoggedIn() ? undefined : { path: '/login/account' });
  }
  if (activeSource === 'netease' && to.meta.requireLogin) {
    if (isLooseLoggedIn()) return next();
    return next({
      path: process.env.IS_ELECTRON === true ? '/login/account' : '/login',
    });
  }
  next();
});

export default router;
