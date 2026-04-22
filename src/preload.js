const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('protectedBrowser', {
  openUrl: (url) => ipcRenderer.invoke('open-url', url)
});
