<template>
  <div class="login">
    <div class="login-container">
      <div class="section-1">
        <img src="/img/logos/netease-music.png" alt="网易云音乐" />
      </div>
      <div class="title">{{ $t('login.loginText') }}</div>
      <div class="section-2">
        <div class="qr-code-container">
          <img v-show="qrCodeSvg" :src="qrCodeSvg" loading="lazy" />
        </div>
        <div class="qr-code-info">
          {{ qrCodeInformation }}
        </div>
        <a
          v-if="qrState === 'expired' || qrState === 'error'"
          class="qr-refresh"
          @click="refreshQrCode"
          >重新获取二维码</a
        >
      </div>
    </div>
  </div>
</template>

<script>
import QRCode from 'qrcode';
import NProgress from 'nprogress';
import { mapMutations } from 'vuex';
import { setCookies } from '@/utils/auth';
import nativeAlert from '@/utils/nativeAlert';
import { loginQrCodeKey, loginQrCodeCheck } from '@/api/auth';

export default {
  name: 'Login',
  data() {
    return {
      qrCodeKey: '',
      qrCodeSvg: '',
      qrCodeCheckInterval: null,
      qrCodeInformation: '打开网易云音乐APP扫码登录',
      // 提示层状态：只驱动「重新获取二维码」文字链的显隐，不参与 800/801/802/803 判定
      qrState: 'init',
      qrCodeFailCount: 0,
      qrRefreshing: false,
    };
  },
  computed: {
    isElectron() {
      return process.env.IS_ELECTRON;
    },
  },
  created() {
    this.getQrCodeKey();
  },
  beforeDestroy() {
    clearInterval(this.qrCodeCheckInterval);
  },
  methods: {
    ...mapMutations(['updateData']),
    handleLoginResponse(data) {
      if (!data) {
        return;
      }
      if (data.code === 200) {
        setCookies(data.cookie);
        this.updateData({ key: 'loginMode', value: 'account' });
        this.$store.dispatch('fetchUserProfile').then(() => {
          this.$store.dispatch('fetchLikedPlaylist').then(() => {
            this.$router.push({ path: '/library' });
          });
        });
      } else {
        nativeAlert(data.msg ?? data.message ?? '账号或密码错误，请检查');
      }
    },
    getQrCodeKey() {
      return loginQrCodeKey()
        .then(result => {
          if (result.code === 200) {
            this.qrCodeKey = result.data.unikey;
            QRCode.toString(
              `https://music.163.com/login?codekey=${this.qrCodeKey}`,
              {
                width: 192,
                margin: 0,
                color: {
                  dark: '#335eea',
                  light: '#00000000',
                },
                type: 'svg',
              }
            )
              .then(svg => {
                this.qrCodeSvg = `data:image/svg+xml;utf8,${encodeURIComponent(
                  svg
                )}`;
              })
              .catch(err => {
                console.error(err);
              })
              .finally(() => {
                NProgress.done();
              });
          }
          this.checkQrCodeLogin();
        })
        .catch(err => {
          // 取 key 失败时清掉旧 key，避免轮询继续用旧 key 打无效请求
          console.error(err);
          this.qrCodeKey = '';
          this.qrState = 'error';
          this.qrCodeInformation = '网络异常，点击重试';
        });
    },
    checkQrCodeLogin() {
      // 清除二维码检测
      clearInterval(this.qrCodeCheckInterval);
      this.qrCodeFailCount = 0;
      this.qrCodeCheckInterval = setInterval(() => {
        if (this.qrCodeKey === '') return;
        loginQrCodeCheck(this.qrCodeKey)
          .then(result => {
            this.qrCodeFailCount = 0;
            if (result.code === 800) {
              this.getQrCodeKey(); // 重新生成QrCode
              this.qrState = 'expired';
              this.qrCodeInformation = '二维码已过期，正在刷新…';
            } else if (result.code === 802) {
              this.qrState = 'confirm';
              this.qrCodeInformation = '扫描成功，请在手机上确认登录';
            } else if (result.code === 801) {
              this.qrState = 'scan';
              this.qrCodeInformation = '打开网易云音乐APP扫码登录';
            } else if (result.code === 803) {
              clearInterval(this.qrCodeCheckInterval);
              this.qrState = 'success';
              this.qrCodeInformation = '登录成功，请稍等...';
              result.code = 200;
              result.cookie = result.cookie.replaceAll(' HTTPOnly', '');
              this.handleLoginResponse(result);
            }
          })
          .catch(err => {
            // 轮询失败不停止、不弹窗、不清二维码：连续失败达 3 次才切异常提示，任一次成功即自动复原
            console.error(err);
            this.qrCodeFailCount += 1;
            if (this.qrCodeFailCount >= 3) {
              this.qrState = 'error';
              this.qrCodeInformation = '网络异常，点击重试';
            }
          });
      }, 1000);
    },
    refreshQrCode() {
      // 防连点：刷新进行中忽略重复点击，保证只生成一份二维码、一条轮询
      if (this.qrRefreshing) return;
      if (this.qrState !== 'error' && this.qrState !== 'expired') return;
      this.qrRefreshing = true;
      // getQrCodeKey 内部 checkQrCodeLogin 会先 clearInterval，始终只有一条轮询
      this.getQrCodeKey().finally(() => {
        this.qrRefreshing = false;
      });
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

.login-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.title {
  font-size: 24px;
  font-weight: 700;
  margin-bottom: 48px;
  color: var(--color-text);
}

.section-1 {
  margin-bottom: 16px;
  display: flex;
  align-items: center;
  img {
    height: 64px;
    margin: 20px;
    user-select: none;
  }
}

.section-2 {
  display: flex;
  align-items: center;
  flex-direction: column;
}

.qr-code-container {
  background-color: var(--color-primary-bg);
  padding: 24px 24px 21px 24px;
  border-radius: 1.25rem;
  margin-bottom: 12px;
  box-sizing: border-box;
  width: 240px;
  height: 240px;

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
</style>
