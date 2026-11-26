const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('skillDockDesktop', {
  readPreferences: () => ipcRenderer.sendSync('desktop:read-preferences'),
  writePreference: (key, value) => ipcRenderer.invoke('desktop:write-preference', key, value),
  copyText: (value) => ipcRenderer.invoke('desktop:copy-text', value),
});
