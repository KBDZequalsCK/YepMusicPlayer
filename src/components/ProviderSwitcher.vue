<template>
  <div
    v-if="sources.length > 1 || (variant === 'menu' && sources.length === 1)"
    class="provider-switcher"
    :class="`provider-switcher--${variant}`"
  >
    <div v-if="variant === 'setting'" class="left">
      <div class="title">当前平台</div>
    </div>
    <div v-else class="group-title">音乐平台</div>
    <div :class="variant === 'setting' ? 'right' : 'provider-list'">
      <div
        v-for="item in sources"
        :key="item.id"
        class="provider-item"
        :class="`provider-item--${statusOf(item)}`"
        :title="itemTitle(item)"
        @click="onSelect(item)"
      >
        <AppImage
          class="provider-avatar"
          :src="item.avatarUrl || ''"
          :size="item.id === 'qq' ? 0 : 96"
          :source="item.id"
          :alt="`${item.name}头像`"
          fallback="avatar"
          :lazy="false"
        />
        <div class="item-main">
          <div class="item-heading">
            <div class="item-name">{{ item.name }}</div>
            <span v-if="isCurrent(item)" class="item-badge">当前</span>
          </div>
          <div v-if="subText(item)" class="item-sub">
            {{ subText(item) }}
          </div>
        </div>
        <div class="item-actions">
          <button
            v-if="canLogout(item)"
            class="item-logout"
            type="button"
            @click.stop="onLogout(item)"
          >
            退出登录
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import Vue from 'vue';
import AppImage from '@/components/AppImage.vue';
import {
  clearProviderUser,
  getProviderStatuses,
  invokeProvider,
} from '@/services/music';
import { switchProvider } from '@/services/music/switch';
import { doLogout, isLooseLoggedIn } from '@/utils/auth';

// Navbar/settings 多实例共用操作锁，迟到 finally 只能释放自己的 generation
const operationState = Vue.observable({ busy: '', generation: 0 });

export default {
  name: 'ProviderSwitcher',
  components: { AppImage },
  props: {
    variant: {
      type: String,
      default: 'menu',
    },
  },
  data() {
    return { statuses: [], statusGeneration: 0 };
  },
  computed: {
    busy() {
      return operationState.busy;
    },
    active() {
      return this.$store.state.data.activeSource || 'netease';
    },
    sources() {
      const data = this.$store.state.data;
      return this.statuses
        .filter(item => ['netease', 'qq'].includes(item.id))
        .map(item => ({
          ...item,
          nickname:
            item.id === 'qq'
              ? data.providerUsers?.qq?.nickname
              : data.user?.nickname,
          avatarUrl:
            item.id === 'qq'
              ? data.providerUsers?.qq?.avatarUrl
              : data.user?.avatarUrl,
        }));
    },
  },
  created() {
    this.loadSources();
  },
  methods: {
    async loadSources() {
      const generation = ++this.statusGeneration;
      const statuses = await getProviderStatuses();
      if (generation === this.statusGeneration) this.statuses = statuses;
    },
    beginOperation(source) {
      if (operationState.busy) return 0;
      operationState.busy = source;
      return ++operationState.generation;
    },
    isOperationCurrent(generation) {
      return operationState.generation === generation;
    },
    finishOperation(generation) {
      if (this.isOperationCurrent(generation)) operationState.busy = '';
    },
    statusOf(item) {
      if (!item.available) return 'unavailable';
      if (this.isExpired(item)) return 'expired';
      if (item.id === this.active) return 'current';
      if (item.id === this.busy) return 'busy';
      return item.loggedIn ? 'loggedIn' : 'loggedOut';
    },
    isExpired(item) {
      return (
        item.state === 'expired' ||
        String(item.reason || '').toUpperCase() === 'SESSION_EXPIRED'
      );
    },
    isCurrent(item) {
      return item.id === this.active;
    },
    // 不可用原因：主进程只给 code，界面文案在此映射（硬编码中文，P1 再 i18n）
    reasonInfo(reason) {
      if (reason === 'disabled') {
        return { label: '已关闭', detail: '该平台适配器已关闭' };
      }
      if (reason === 'load_failed') {
        return { label: '加载失败', detail: '该平台适配器未加载，已跳过' };
      }
      return { label: '未接入', detail: '该平台适配器未加载，已跳过' };
    },
    hasLogin(item) {
      return item.id === 'netease' && this.isCurrent(item)
        ? isLooseLoggedIn()
        : item.loggedIn;
    },
    subText(item) {
      switch (this.statusOf(item)) {
        case 'unavailable':
          return this.reasonInfo(item.reason).label;
        case 'busy':
          return '切换中…';
        case 'expired':
          return '登录已过期';
        case 'loggedOut':
          return '未登录';
        default:
          if (!this.hasLogin(item)) return '未登录';
          return item.nickname ? `已登录 · ${item.nickname}` : '已登录';
      }
    },
    // 仅不可用项挂 title 详述原因，其余态不用 title 干扰 hover 提示
    itemTitle(item) {
      return this.statusOf(item) === 'unavailable'
        ? this.reasonInfo(item.reason).detail
        : null;
    },
    canLogout(item) {
      if (this.busy) return false;
      if (item.id === 'netease') {
        return (
          this.variant === 'menu' && this.isCurrent(item) && this.hasLogin(item)
        );
      }
      return item.id === 'qq' && item.available && item.loggedIn;
    },
    async onSelect(item) {
      if (!item.available || this.isCurrent(item) || this.busy) return;
      const generation = this.beginOperation(item.id);
      if (!generation) return;
      this.$emit('select', item.id);
      try {
        await switchProvider(item.id);
        if (this.isOperationCurrent(generation)) await this.loadSources();
      } finally {
        this.finishOperation(generation);
      }
    },
    async onLogout(item) {
      if (!this.canLogout(item)) return;
      const isNetease = item.id === 'netease';
      const message = isNetease
        ? '确定要退出网易云音乐登录吗？'
        : '确定退出 QQ音乐 吗？仅退出该平台，不影响其他平台账号。';
      if (!window.confirm(message)) return;
      // confirm 后再次获取共享锁，另一实例已开始时不得 reset/logout/route
      const generation = this.beginOperation(item.id);
      if (!generation) return;
      const current = this.isCurrent(item);
      this.$emit('logout', item.id);
      try {
        if (isNetease) {
          if (!current) return;
          doLogout();
          if (this.isOperationCurrent(generation)) {
            await this.loadSources();
            if (this.isOperationCurrent(generation)) {
              this.$router.push({ name: 'home' });
            }
          }
          return;
        }
        // 当前 QQ 先同步清播放器；非当前 QQ 不触碰播放器与路由
        if (current) this.$store.state.player.resetForSourceSwitch();
        const result = await invokeProvider('qq', 'auth.logout', {});
        if (!result?.ok) {
          this.$store.dispatch('showToast', '退出失败，请稍后重试');
          return;
        }
        // 已成功退出就必须清资料；迟到操作仅不再刷新状态或跳路由
        clearProviderUser('qq');
        if (this.isOperationCurrent(generation)) {
          await this.loadSources();
          if (current && this.isOperationCurrent(generation)) {
            this.$router.push('/login/qq');
          }
        }
      } finally {
        this.finishOperation(generation);
      }
    },
  },
};
</script>

<style lang="scss" scoped>
.provider-switcher {
  color: var(--color-text);
  font-size: 14px;
  user-select: none;
}

.group-title {
  padding: 4px 10px 10px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  opacity: 0.48;
  cursor: default;
}

.provider-list {
  display: grid;
  gap: 4px;
}

.provider-item {
  display: flex;
  align-items: center;
  min-width: 0;
  padding: 10px;
  border: 1px solid transparent;
  border-radius: 10px;
  cursor: pointer;
  transition: background 0.2s, border-color 0.2s;

  &:hover {
    background: var(--color-secondary-bg);
  }
}

// 当前 / 不可用 / 切换中：不可点，且不给 hover 反馈（避免误以为可点）
.provider-item--current,
.provider-item--unavailable,
.provider-item--busy {
  cursor: default;

  &:hover {
    background: none;
  }
}

.provider-item--current {
  background: var(--color-primary-bg-for-transparent);
  border-color: rgba(128, 128, 128, 0.12);

  &:hover {
    background: var(--color-primary-bg-for-transparent);
  }

  .item-name {
    font-weight: 600;
  }
}

.provider-item--unavailable {
  opacity: 0.38;
}

.provider-avatar {
  flex-shrink: 0;
  width: 38px;
  height: 38px;
  margin-right: 10px;
  border: 1px solid rgba(128, 128, 128, 0.14);
  border-radius: 50%;
  background: var(--color-secondary-bg);
  object-fit: cover;
}

.item-main {
  flex: 1;
  min-width: 0;
}

.item-heading {
  display: flex;
  align-items: center;
  gap: 7px;
}

.item-name {
  font-weight: 500;
  line-height: 20px;
}

.item-sub {
  margin-top: 2px;
  overflow: hidden;
  font-size: 12px;
  line-height: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 0.62;
}

.item-actions {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  margin-left: 10px;
}

.item-badge {
  padding: 2px 6px;
  border-radius: 20px;
  color: var(--color-primary);
  background: var(--color-primary-bg-for-transparent);
  font-size: 10px;
  font-weight: 600;
  line-height: 14px;
  white-space: nowrap;
}

.item-logout {
  flex-shrink: 0;
  padding: 5px 8px;
  border: 1px solid rgba(128, 128, 128, 0.2);
  border-radius: 7px;
  color: var(--color-text);
  background: var(--color-secondary-bg);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  opacity: 0.76;
  transition: color 0.2s, background 0.2s, border-color 0.2s, opacity 0.2s;

  &:hover {
    color: #d64f4f;
    background: rgba(214, 79, 79, 0.1);
    border-color: rgba(214, 79, 79, 0.24);
    opacity: 1;
  }
}

// setting 变体：设置行左侧标题、右侧平台项；menu 不渲染 left/right
.provider-switcher--setting {
  display: flex;
  align-items: center;
  justify-content: space-between;

  .left .title {
    font-size: 16px;
    font-weight: 500;
    opacity: 0.78;
  }

  .right {
    display: flex;
    align-items: center;
  }

  .provider-item {
    padding: 6px 10px;
    margin-right: 8px;
  }

  .provider-item:last-child {
    margin-right: 0;
  }

  .provider-avatar {
    width: 32px;
    height: 32px;
    margin-right: 8px;
  }

  .item-sub {
    max-width: 120px;
  }

  .item-logout {
    padding: 4px 6px;
  }
}
</style>
