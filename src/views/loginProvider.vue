<template>
  <div class="login">
    <div class="login-container">
      <div class="section-1">
        <img
          v-if="source === 'qq'"
          class="provider-logo"
          src="/img/logos/qq-music.svg"
          alt="QQ音乐"
        />
      </div>
      <div class="title">
        {{ source === 'qq' ? '登录 QQ音乐' : '该平台暂未接入' }}
      </div>
      <div v-if="source === 'qq' && switchLoginMessage" class="login-context">
        {{ switchLoginMessage }}
      </div>
      <div class="section-2">
        <div v-if="source === 'qq'" class="qr-code-container">
          <img v-show="qrCodeSvg" :src="qrCodeSvg" alt="QQ音乐登录二维码" />
        </div>
        <div class="qr-code-info">{{ qrCodeInformation }}</div>
        <a
          v-if="
            source === 'qq' && (qrState === 'expired' || qrState === 'error')
          "
          class="qr-refresh"
          @click="refreshQrCode"
          >重新获取二维码</a
        >
      </div>
      <div v-if="source === 'qq'" class="notice">
        非官方登录方式，存在失效可能；暂不承诺 VIP 与版权受限内容。
      </div>
    </div>
  </div>
</template>

<script>
import QRCode from 'qrcode';
import { invokeProvider, setProviderUser } from '@/services/music';

const ERROR_MESSAGES = {
  NETWORK_ERROR: '网络异常，点击重试',
  RATE_LIMITED: '请求过于频繁，请稍后再试',
  UPSTREAM_ERROR: '平台服务异常，请稍后再试',
  CAPTCHA_REQUIRED: '该平台暂不支持验证码流程，请稍后再试',
  PARSE_ERROR: '平台接口可能已变更，请稍后再试',
  PROVIDER_UNAVAILABLE: '平台未启用',
  SESSION_EXPIRED: '登录已过期，请重新扫码',
};

const POLL_MESSAGES = {
  waiting_scan: '请使用手机 QQ 扫码登录',
  scanned: '扫描成功，请在手机上确认登录',
  confirmed: '已确认，正在完成登录...',
  expired: '二维码已过期，请重新获取',
  success: '登录成功，请稍等...',
};

export default {
  name: 'LoginProvider',
  data() {
    return {
      attemptId: '',
      qrCodeSvg: '',
      qrCodeInformation: '正在获取二维码，请稍候...',
      qrState: 'creating',
      timer: null,
      generation: 0,
      creating: false,
      pollPending: false,
      leaving: false,
    };
  },
  computed: {
    source() {
      return this.$route.params.source;
    },
    switchLoginMessage() {
      if (this.$route.query?.from !== 'switch') return '';
      // 切换恢复期间持续显示原因，不被二维码轮询状态文案覆盖。
      return this.$route.query?.reason === 'expired'
        ? 'QQ音乐登录已过期，请重新扫码；其他平台登录状态不受影响。'
        : 'QQ音乐与网易云音乐账号不互通，请使用手机 QQ 扫码；其他平台登录状态不受影响。';
    },
  },
  created() {
    if (this.source !== 'qq') {
      this.qrState = 'unsupported';
      this.qrCodeInformation = '该平台暂未接入';
      return;
    }
    this.createQrCode();
    // D3 只传公开过期原因；新二维码就绪后仍由 waiting_scan 接管文案
    if (this.$route.query?.reason === 'expired') {
      this.qrCodeInformation = '登录已过期，请重新扫码';
    }
  },
  beforeDestroy() {
    this.leaving = true;
    this.generation += 1;
    this.clearTimer();
  },
  methods: {
    isCurrent(generation) {
      return !this.leaving && generation === this.generation;
    },
    clearTimer() {
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = null;
    },
    showError(code) {
      this.clearTimer();
      this.attemptId = '';
      this.qrState = 'error';
      this.qrCodeInformation =
        ERROR_MESSAGES[code] || ERROR_MESSAGES.PARSE_ERROR;
    },
    async createQrCode() {
      if (this.creating || this.leaving || this.source !== 'qq') return;
      const generation = ++this.generation;
      this.clearTimer();
      this.creating = true;
      this.pollPending = false;
      this.attemptId = '';
      this.qrCodeSvg = '';
      this.qrState = 'creating';
      this.qrCodeInformation = '正在获取二维码，请稍候...';

      let response;
      try {
        response = await invokeProvider('qq', 'auth.qr.create', {});
      } catch (e) {
        if (this.isCurrent(generation)) this.showError('NETWORK_ERROR');
        return;
      } finally {
        if (this.isCurrent(generation)) this.creating = false;
      }
      if (!this.isCurrent(generation)) return;
      if (!response?.ok) {
        this.showError(response?.error?.code);
        return;
      }

      const data = response.data || {};
      const hasContent = !!data.qrContent;
      const hasImage = !!data.qrImage;
      if (!data.attemptId || hasContent === hasImage) {
        this.showError('PARSE_ERROR');
        return;
      }

      let qrCodeSvg = data.qrImage || '';
      if (hasContent) {
        try {
          const svg = await QRCode.toString(data.qrContent, {
            width: 192,
            margin: 0,
            color: { dark: '#335eea', light: '#00000000' },
            type: 'svg',
          });
          qrCodeSvg = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
        } catch (e) {
          if (this.isCurrent(generation)) this.showError('PARSE_ERROR');
          return;
        }
      }
      if (!this.isCurrent(generation)) return;
      this.attemptId = data.attemptId;
      this.qrCodeSvg = qrCodeSvg;
      this.qrState = 'waiting_scan';
      this.qrCodeInformation = POLL_MESSAGES.waiting_scan;
      this.schedulePoll(generation);
    },
    refreshQrCode() {
      return this.createQrCode();
    },
    schedulePoll(generation) {
      this.clearTimer();
      if (!this.isCurrent(generation) || !this.attemptId) return;
      // 仅在上次 poll 完成后排下一次，刷新会通过 generation 使旧响应失效
      this.timer = setTimeout(() => {
        this.timer = null;
        return this.pollQrCode(generation);
      }, 1500);
    },
    async pollQrCode(generation) {
      if (!this.isCurrent(generation) || this.pollPending || !this.attemptId) {
        return;
      }
      this.pollPending = true;
      let response;
      try {
        response = await invokeProvider('qq', 'auth.qr.poll', {
          attemptId: this.attemptId,
        });
      } catch (e) {
        response = null;
      }
      if (!this.isCurrent(generation)) return;
      this.pollPending = false;
      if (!response?.ok) {
        this.showError(response?.error?.code || 'NETWORK_ERROR');
        return;
      }

      const state = response.data?.state;
      if (!POLL_MESSAGES[state]) {
        this.showError('PARSE_ERROR');
        return;
      }
      this.qrState = state;
      this.qrCodeInformation = POLL_MESSAGES[state];
      if (state === 'expired') {
        this.clearTimer();
        this.attemptId = '';
        return;
      }
      if (state === 'success') {
        this.clearTimer();
        this.attemptId = '';
        await this.finishLogin(generation);
        return;
      }
      this.schedulePoll(generation);
    },
    async finishLogin(generation) {
      try {
        const response = await invokeProvider('qq', 'user.profile', {});
        if (!this.isCurrent(generation)) return;
        if (response?.ok && response.data) {
          setProviderUser('qq', response.data);
        }
      } catch (e) {
        // 会话已成功，公开资料失败只保留占位，不回滚登录状态
      }
      if (this.isCurrent(generation)) this.$router.push('/library');
    },
  },
};
</script>

<style lang="scss" scoped>
.login {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  margin-top: 32px;
}

.login-container,
.section-2 {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.section-1 {
  margin-bottom: 16px;
  display: flex;
  align-items: center;

  .provider-logo {
    display: block;
    width: 72px;
    height: 72px;
    margin: 20px;
    border-radius: 18px;
    object-fit: cover;
    user-select: none;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.08);
  }
}

.title {
  font-size: 24px;
  font-weight: 700;
  margin-bottom: 48px;
  color: var(--color-text);
}

.login-context {
  max-width: 320px;
  margin: -24px 0 24px;
  color: var(--color-text);
  font-size: 13px;
  line-height: 1.6;
  text-align: center;
  opacity: 0.68;
}

.qr-code-container {
  box-sizing: border-box;
  width: 240px;
  height: 240px;
  padding: 24px 24px 21px;
  border-radius: 1.25rem;
  margin-bottom: 12px;
  background-color: var(--color-primary-bg);

  img {
    width: 192px;
    height: 192px;
  }
}

.qr-code-info {
  color: var(--color-text);
  text-align: center;
  margin-bottom: 28px;
}

.qr-refresh {
  font-size: 13px;
  color: var(--color-primary);
  margin-bottom: 28px;
  cursor: pointer;
}

.notice {
  width: 240px;
  padding-top: 12px;
  border-top: 1px solid var(--color-text);
  font-size: 12px;
  line-height: 1.6;
  text-align: center;
  opacity: 0.48;
  color: var(--color-text);
}
</style>
