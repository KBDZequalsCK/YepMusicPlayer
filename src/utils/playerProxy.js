export function createPlayerProxy(player) {
  return new Proxy(player, {
    set(target, prop, val) {
      target[prop] = val;
      if (prop === '_howler' || prop === '_progress') return true;
      target.saveSelfToLocalStorage();
      target.sendSelfToIpcMain();
      return true;
    },
  });
}
