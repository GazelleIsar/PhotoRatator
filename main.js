const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

function createWindow() {
  const window = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 920,
    minHeight: 680,
    backgroundColor: '#f4f1ea',
    titleBarStyle: 'hiddenInset',
    title: 'Photo Ratator',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.loadFile(path.join(__dirname, 'src', 'index.html'));
}

ipcMain.handle('save-png', async (_event, { bytes, suggestedName }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: '匯出旋轉後的圖片',
    defaultPath: suggestedName,
    filters: [{ name: 'PNG 圖片', extensions: ['png'] }],
  });

  if (canceled || !filePath) return { canceled: true };
  await fs.writeFile(filePath, Buffer.from(bytes));
  return { canceled: false, filePath };
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
