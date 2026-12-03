const { contextBridge, ipcRenderer } = require('electron');

const whatsappPort = process.env.QUICKBILL_WA_PORT || '3777';

contextBridge.exposeInMainWorld('electronAPI', {
  isElectronApp: true,
  platform: process.platform,
  whatsappBackendUrl: `http://127.0.0.1:${whatsappPort}`,
  silentPrint: (payload) => ipcRenderer.invoke('quickbill:silent-print', payload),
  getPrinters: () => ipcRenderer.invoke('quickbill:get-printers'),
  openPrinterPrefs: (payload) => ipcRenderer.invoke('quickbill:open-printer-prefs', payload),
  setShopUrl: (url) => ipcRenderer.invoke('quickbill:set-shop-url', url),
  cancelShopUrl: () => ipcRenderer.invoke('quickbill:cancel-shop-url'),
  setAuthRole: (payload) => ipcRenderer.invoke('quickbill:set-auth-role', payload),
  reloadIgnoringCache: () => ipcRenderer.invoke('quickbill:reload-ignore-cache'),
  checkDesktopUpdates: () => ipcRenderer.invoke('quickbill:check-desktop-updates'),
  installDesktopUpdate: () => ipcRenderer.invoke('quickbill:install-desktop-update'),
  onDesktopUpdateEvent: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => {
      try {
        callback(data);
      } catch {
        // ignore listener errors
      }
    };
    ipcRenderer.on('quickbill:update-status', listener);
    return () => {
      ipcRenderer.removeListener('quickbill:update-status', listener);
    };
  },
});
