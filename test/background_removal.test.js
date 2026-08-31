const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fork } = require('node:child_process');
const sharp = require('sharp');

test('RMBG-1.4 高清去背管線：能將 JPEG 圖像去背轉換為透明 RGBA PNG', async () => {
  const inputBuffer = await sharp({
    create: {
      width: 60,
      height: 60,
      channels: 3,
      background: { r: 240, g: 240, b: 240 },
    },
  }).jpeg().toBuffer();

  const outBytes = await new Promise((resolve, reject) => {
    const workerPath = path.join(__dirname, '../src/rmbg-worker.js');
    const worker = fork(workerPath, [], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });

    worker.on('message', (msg) => {
      if (msg.type === 'done') {
        worker.kill();
        resolve(msg.bytes);
      } else if (msg.type === 'error') {
        worker.kill();
        reject(new Error(msg.error));
      }
    });

    worker.on('error', (err) => {
      worker.kill();
      reject(err);
    });

    worker.send({
      type: 'remove-bg',
      bytes: Array.from(inputBuffer),
      mimeType: 'image/jpeg',
      modelCacheDir: path.resolve(__dirname, '../models'),
    });
  });

  assert.ok(outBytes.length > 0, '去背後的 bytes 長度大於 0');
  const outBuffer = Buffer.from(outBytes);
  const meta = await sharp(outBuffer).metadata();
  assert.equal(meta.format, 'png', '輸出格式應為 PNG');
  assert.equal(meta.channels, 4, '應包含 4 通道 (RGBA)');
  assert.equal(meta.hasAlpha, true, '必須具有透明 Alpha 通道');
});

test('自動裁切透明留白 (Trim Margins)：能正確裁剪四周透明像素', async () => {
  const transparentWithDot = await sharp({
    create: {
      width: 120,
      height: 120,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
  .composite([{
    input: await sharp({
      create: {
        width: 40,
        height: 30,
        channels: 4,
        background: { r: 20, g: 180, b: 90, alpha: 1 },
      },
    }).png().toBuffer(),
    top: 45,
    left: 40,
  }])
  .png()
  .toBuffer();

  const trimmed = await sharp(transparentWithDot).trim().toBuffer();
  const meta = await sharp(trimmed).metadata();
  assert.equal(meta.width, 40, '寬度應被裁切至 40px');
  assert.equal(meta.height, 30, '高度應被裁切至 30px');
});

