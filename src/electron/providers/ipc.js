import { ERROR_CODES } from './types.js';
import { redact } from './sessionStore.js';
import { providerRegistry } from './registry.js';

/**
 * provider IPC 注册（02 §5.1）。
 * 由 background.js 在 initIpcMain 之后调用；ipcMain.js 不新增逻辑（避免继续膨胀，§B.5）。
 */

// initIpcMain 会在窗口重建流程里再次被调用，ipcMain.handle 重复注册会抛
// "Attempted to register a second handler" → 必须幂等守卫
let registered = false;

export function registerProviderIpc({ store } = {}) {
  providerRegistry.init({ store });
  if (registered) return false;
  try {
    const { ipcMain } = require('electron');

    ipcMain.handle('provider:health', () => {
      try {
        return { ok: true, data: providerRegistry.health() };
      } catch (e) {
        return {
          ok: false,
          error: {
            code: ERROR_CODES.UPSTREAM_ERROR,
            message: '读取平台状态失败',
            retryable: false,
          },
        };
      }
    });

    ipcMain.handle('provider:active', () => {
      try {
        return {
          ok: true,
          data: { activeSource: providerRegistry.active() },
        };
      } catch (e) {
        return {
          ok: false,
          error: {
            code: ERROR_CODES.UPSTREAM_ERROR,
            message: '读取激活平台失败',
            retryable: false,
          },
        };
      }
    });

    // invoke 内部已保证不 throw；这里再兜一层，确保 renderer 永远拿到 {ok:false} 而不是 reject
    ipcMain.handle('provider:invoke', async (event, payload) => {
      let source;
      let action;
      try {
        source = payload && payload.source;
        action = payload && payload.action;
        return await providerRegistry.invoke(
          source,
          action,
          payload && payload.params
        );
      } catch (e) {
        const safeSource = typeof source === 'string' ? source : 'invalid';
        const safeAction = typeof action === 'string' ? action : 'invalid';
        // 异常载荷不做 String/属性键转换，日志兜底本身也不能再次抛错
        console.error(
          `[provider:invoke] 未捕获异常 source=${safeSource} action=${safeAction}`
        );
        return {
          ok: false,
          error: {
            code: ERROR_CODES.UPSTREAM_ERROR,
            message: '平台调用失败',
            retryable: false,
          },
        };
      }
    });

    ipcMain.handle('provider:activate', (event, payload) => {
      try {
        return providerRegistry.activate(payload && payload.source);
      } catch (e) {
        return {
          ok: false,
          error: {
            code: ERROR_CODES.UPSTREAM_ERROR,
            message: '激活平台失败',
            retryable: false,
          },
        };
      }
    });

    registered = true;
    return true;
  } catch (e) {
    // provider 初始化失败不得影响窗口、网易云等既有功能
    console.error(
      `[provider:ipc] 注册失败 detail=${JSON.stringify(
        redact(String((e && e.message) || e))
      )}`
    );
    return false;
  }
}

/**
 * main → renderer 推送会话变化（P0 尚无主进程持有的会话，无人调用；P1 由 QQ 适配器在会话过期/被踢时调用）
 */
export function sendSessionChanged(source, status, reason) {
  try {
    const { BrowserWindow } = require('electron');
    BrowserWindow.getAllWindows().forEach(win => {
      win.webContents.send('provider:session-changed', {
        source,
        status,
        reason,
      });
    });
    return true;
  } catch (e) {
    return false;
  }
}
