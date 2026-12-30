<template>
  <Modal
    class="playlist-info-modal"
    :show="show"
    :close="close"
    :title="title"
    width="25vw"
  >
    <template slot="default">
      <input v-model="name" type="text" placeholder="歌单标题" maxlength="40" />
      <textarea
        v-model="desc"
        class="desc"
        placeholder="歌单简介"
        maxlength="200"
      />
      <div v-if="errorText" class="error">{{ errorText }}</div>
    </template>
    <template slot="footer">
      <button class="primary block" :disabled="saving" @click="submit">
        {{ saving ? '保存中...' : confirmText }}
      </button>
    </template>
  </Modal>
</template>

<script>
import Modal from '@/components/Modal.vue';

export default {
  name: 'ModalPlaylistInfo',
  components: { Modal },
  props: {
    show: { type: Boolean, default: false },
    title: { type: String, default: '编辑歌单信息' },
    confirmText: { type: String, default: '保存' },
    initialName: { type: String, default: '' },
    initialDesc: { type: String, default: '' },
    saving: { type: Boolean, default: false },
    errorText: { type: String, default: '' },
  },
  data() {
    return {
      name: '',
      desc: '',
    };
  },
  watch: {
    show: {
      immediate: true,
      handler(value) {
        if (!value) return;
        this.name = this.initialName || '';
        this.desc = this.initialDesc || '';
      },
    },
  },
  methods: {
    close() {
      this.$emit('close');
    },
    submit() {
      const name = this.name.trim();
      if (!name) {
        this.$emit('error', '歌单名称不能为空');
        return;
      }
      this.$emit('submit', { name, desc: this.desc.trim() });
    },
  },
};
</script>

<style lang="scss" scoped>
.playlist-info-modal {
  .content {
    display: flex;
    flex-direction: column;
    input {
      margin-bottom: 12px;
    }
    input[type='text'] {
      width: calc(100% - 24px);
      flex: 1;
      background: var(--color-secondary-bg-for-transparent);
      font-size: 16px;
      border: none;
      font-weight: 600;
      padding: 8px 12px;
      border-radius: 8px;
      margin-top: -1px;
      color: var(--color-text);
      &:focus {
        background: var(--color-primary-bg-for-transparent);
        opacity: 1;
      }
      [data-theme='light'] &:focus {
        color: var(--color-primary);
      }
    }
    textarea.desc {
      width: calc(100% - 24px);
      min-height: 72px;
      resize: vertical;
      background: var(--color-secondary-bg-for-transparent);
      font-size: 13px;
      border: none;
      padding: 8px 12px;
      border-radius: 8px;
      color: var(--color-text);
      font-family: inherit;
    }
    .error {
      margin-top: 8px;
      font-size: 12px;
      color: #f24957;
    }
  }
}
</style>
