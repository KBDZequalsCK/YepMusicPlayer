<template>
  <img v-bind="imgAttrs" v-on="imgListeners" />
</template>

<script>
import {
  normalizeImageUrl,
  placeholderImage,
  inferImageSource,
} from '@/utils/imageUrl';

// 重试计数上限：0 原图 → 1 去尺寸参数的原图 → 2 占位，到位后不再发任何请求
const MAX_ATTEMPT = 2;

export default {
  name: 'AppImage',
  // 关闭 attrs 自动透传：loading 必须由本组件按 lazy 决定，否则父级透传的 loading 会覆盖判定
  inheritAttrs: false,
  props: {
    src: { type: String, default: '' },
    size: { type: Number, default: 0 },
    source: { type: String, default: '' },
    fallback: { type: String, default: 'cover' },
    lazy: { type: Boolean, default: true },
    alt: { type: String, default: '' },
  },
  data() {
    return { currentSrc: '', attempt: 0, state: 'loading' };
  },
  computed: {
    resolvedSource() {
      // 未显式指定时按域名推断（与 normalizeImageUrl 的 https 白名单共用同一份域名清单）；
      // 推断不出返回 ''，归一化时就不追加尺寸参数（宁可慢，不要拼坏）
      return this.source || inferImageSource(this.src);
    },
    imgAttrs() {
      return {
        ...this.$attrs,
        src: this.currentSrc,
        alt: this.alt,
        loading: this.lazy ? 'lazy' : 'eager',
        decoding: 'async',
      };
    },
    imgListeners() {
      // 父级监听全部透传；load/error 由本组件接管后再 $emit 给父级，
      // 避免父级的 @load 既收到 DOM 原生事件又收到组件事件
      return { ...this.$listeners, load: this.onLoad, error: this.onError };
    },
  },
  watch: {
    src() {
      this.reload();
    },
    size() {
      this.reload();
    },
    source() {
      this.reload();
    },
  },
  created() {
    this.reload();
  },
  methods: {
    // 重置 attempt 并从原始 src 重新请求（不写任何缓存，重进页面自然重试）
    reload() {
      this.attempt = 0;
      this.state = 'loading';
      const url = normalizeImageUrl(this.src, {
        size: this.size,
        source: this.resolvedSource,
      });
      if (!url) {
        // 无有效地址：直接渲染占位，不创建任何请求（AC-IMG-03/06）
        this.showFallback();
        return;
      }
      this.currentSrc = url;
    },
    onLoad() {
      // 占位 data URI 也会触发 load，不能算加载成功
      if (this.state === 'fallback') return;
      this.state = 'loaded';
      this.$emit('load', { src: this.currentSrc });
    },
    onError() {
      if (this.attempt >= MAX_ATTEMPT) return;
      this.attempt += 1;
      if (this.attempt === 1) {
        // 首次失败先退回"去掉尺寸参数的原图"重试 1 次（缩略图参数是最常见的失败原因）
        const retry = normalizeImageUrl(this.src, {
          size: 0,
          source: this.resolvedSource,
          stripParam: true,
        });
        // 地址没变说明重试不会产生新请求，直接进占位，避免停在 loading 态
        if (retry && retry !== this.currentSrc) {
          this.state = 'loading';
          this.currentSrc = retry;
          return;
        }
      }
      this.attempt = MAX_ATTEMPT;
      this.showFallback();
    },
    showFallback() {
      this.state = 'fallback';
      this.currentSrc = placeholderImage(this.fallback);
      if (process.env.NODE_ENV !== 'production') {
        console.debug('[img-fallback]', this.src, {
          size: this.size,
          source: this.resolvedSource,
          attempt: this.attempt,
        });
      }
      this.$emit('fallback', { kind: this.fallback, raw: this.src });
    },
  },
};
</script>
