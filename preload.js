const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('photoRatator', {
  savePng: (payload) => ipcRenderer.invoke('save-png', payload),
  removeBackground: (payload) => ipcRenderer.invoke('remove-background', payload),
  onRemoveBackgroundProgress: (callback) => {
    const subscription = (_event, value) => callback(value);
    ipcRenderer.on('bg-removal-progress', subscription);
    return () => ipcRenderer.removeListener('bg-removal-progress', subscription);
  },
});


