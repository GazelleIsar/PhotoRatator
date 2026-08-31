const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('photoRatator', {
  savePng: (payload) => ipcRenderer.invoke('save-png', payload),
});
