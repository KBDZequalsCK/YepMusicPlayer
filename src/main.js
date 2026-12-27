import Vue from 'vue';
import VueGtag from 'vue-gtag';
import App from './App.vue';
import router from './router';
import store from './store';
import i18n from '@/locale';
import '@/assets/icons';
import '@/utils/filters';
import './registerServiceWorker';
import { dailyTask } from '@/utils/common';
import '@/assets/css/global.scss';
import NProgress from 'nprogress';
import '@/assets/css/nprogress.css';
import { getActiveSource, getProviderActive } from '@/services/music';

window.resetApp = () => {
  localStorage.clear();
  indexedDB.deleteDatabase('yesplaymusic');
  document.cookie.split(';').forEach(function (c) {
    document.cookie = c
      .replace(/^ +/, '')
      .replace(/=.*/, '=;expires=' + new Date().toUTCString() + ';path=/');
  });
  return '已重置应用，请刷新页面（按Ctrl/Command + R）';
};
console.log(
  '如出现问题，可尝试在本页输入 %cresetApp()%c 然后按回车重置应用。',
  'background: #eaeffd;color:#335eea;padding: 4px 6px;border-radius:3px;',
  'background:unset;color:unset;'
);

Vue.use(
  VueGtag,
  {
    config: { id: 'G-KMJJCFZDKF' },
  },
  router
);
Vue.config.productionTip = false;

NProgress.configure({ showSpinner: false, trickleSpeed: 100 });

export async function syncActiveSource() {
  const response = await getProviderActive();
  // IPC/web 不可用才使用本地镜像；有效但 disabled 的 QQ 不在此回退。
  let activeSource = response.ok
    ? response.data && response.data.activeSource
    : getActiveSource();
  if (!['netease', 'qq'].includes(activeSource)) {
    activeSource = 'netease';
    store.dispatch('showToast', '平台配置异常，已恢复为网易云音乐');
  }
  if (store.state.data.activeSource !== activeSource) {
    store.commit('updateData', { key: 'activeSource', value: activeSource });
  }
  return activeSource;
}

export const ready = syncActiveSource().then(activeSource => {
  if (activeSource === 'netease') dailyTask();

  new Vue({
    i18n,
    store,
    router,
    render: h => h(App),
  }).$mount('#app');
});
