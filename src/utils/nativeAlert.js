/**
 * Returns an alert-like function that fits current runtime environment.
 * Uses Electron's native dialog in Electron and window.alert in the browser.
 *
 * @returns { (message:string) => void }
 */
const nativeAlert = (() => {
  if (process.env.IS_ELECTRON === true) {
    const { dialog } = require('electron');
    if (dialog) {
      return message => {
        var options = {
          type: 'warning',
          message,
        };
        dialog.showMessageBoxSync(null, options);
      };
    }
  }
  return alert;
})();

export default nativeAlert;
