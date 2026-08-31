const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const { fork } = require('node:child_process');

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

ipcMain.handle('save-png', async (_event, { bytes, suggestedName, trim }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: '匯出旋轉後的圖片',
    defaultPath: suggestedName,
    filters: [{ name: 'PNG 圖片', extensions: ['png'] }],
  });

  if (canceled || !filePath) return { canceled: true };
  let buffer = Buffer.from(bytes);
  if (trim) {
    try {
      const sharp = require('sharp');
      buffer = await sharp(buffer).trim().toBuffer();
    } catch (trimErr) {
      console.warn('Trim failed, saving original buffer:', trimErr);
    }
  }
  await fs.writeFile(filePath, buffer);
  return { canceled: false, filePath };
});

function getModelCacheDir() {
  const isPackaged = app.isPackaged;
  const packagedModelDir = isPackaged
    ? path.join(process.resourcesPath, 'models')
    : path.join(__dirname, 'models');

  const onnxFile = path.join(packagedModelDir, 'briaai', 'RMBG-1.4', 'onnx', 'model.onnx');
  if (fsSync.existsSync(onnxFile)) {
    return packagedModelDir;
  }

  return path.join(app.getPath('userData'), 'models');
}

function runRmbgInWorker(bytes, mimeType, onProgress) {
  return new Promise((resolve, reject) => {
    const workerPath = path.join(__dirname, 'src', 'rmbg-worker.js');
    const worker = fork(workerPath, [], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    });

    worker.on('message', (msg) => {
      if (msg.type === 'progress') {
        onProgress?.(msg.key, msg.current, msg.total);
      } else if (msg.type === 'done') {
        worker.kill();
        resolve(msg.bytes);
      } else if (msg.type === 'error') {
        worker.kill();
        reject(new Error(msg.error || 'AI 去背處理失敗'));
      }
    });

    worker.on('error', (err) => {
      worker.kill();
      reject(err);
    });

    worker.on('exit', (code) => {
      if (code !== 0 && code !== null) {
        reject(new Error(`RMBG worker process exited with code ${code}`));
      }
    });

    const payloadBytes = Array.from(new Uint8Array(bytes));
    const modelCacheDir = getModelCacheDir();
    worker.send({ type: 'remove-bg', bytes: payloadBytes, mimeType, modelCacheDir });
  });
}

ipcMain.handle('remove-background', async (event, { bytes, mimeType }) => {
  try {
    const outBytes = await runRmbgInWorker(bytes, mimeType, (key, current, total) => {
      event.sender.send('bg-removal-progress', { key, current, total });
    });
    return { success: true, bytes: outBytes };
  } catch (error) {
    console.error('remove-background failed:', error);
    return { success: false, error: error.message || '去背處理失敗' };
  }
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
