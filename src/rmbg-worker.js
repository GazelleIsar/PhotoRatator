let modelPromise = null;
let processorPromise = null;

async function getModelAndProcessor(modelCacheDir, onProgress) {
  if (!modelPromise || !processorPromise) {
    const { env, AutoModel, AutoProcessor } = await import('@huggingface/transformers');
    if (modelCacheDir) {
      env.cacheDir = modelCacheDir;
    }
    onProgress?.({ key: 'fetch:rmbg', current: 20, total: 100 });
    modelPromise = AutoModel.from_pretrained('briaai/RMBG-1.4', {
      progress_callback: (info) => {
        if (info.status === 'progress' && typeof info.progress === 'number') {
          onProgress?.({ key: 'fetch:rmbg', current: Math.round(info.progress), total: 100 });
        }
      },
    });
    processorPromise = AutoProcessor.from_pretrained('briaai/RMBG-1.4');
  }
  const [model, processor] = await Promise.all([modelPromise, processorPromise]);
  return { model, processor };
}

process.on('message', async (msg) => {
  if (msg.type === 'remove-bg') {
    try {
      process.send({ type: 'progress', key: 'fetch:rmbg', current: 10, total: 100 });
      const { model, processor } = await getModelAndProcessor(msg.modelCacheDir, (p) => {
        process.send({ type: 'progress', key: p.key, current: p.current, total: p.total });
      });

      process.send({ type: 'progress', key: 'compute:rmbg', current: 30, total: 100 });
      const { RawImage } = await import('@huggingface/transformers');

      let inputBuffer;
      if (Buffer.isBuffer(msg.bytes)) {
        inputBuffer = msg.bytes;
      } else if (msg.bytes && msg.bytes.type === 'Buffer' && Array.isArray(msg.bytes.data)) {
        inputBuffer = Buffer.from(msg.bytes.data);
      } else if (Array.isArray(msg.bytes) || ArrayBuffer.isView(msg.bytes) || msg.bytes instanceof ArrayBuffer) {
        inputBuffer = Buffer.from(msg.bytes);
      } else if (typeof msg.bytes === 'object' && msg.bytes !== null) {
        inputBuffer = Buffer.from(Object.values(msg.bytes));
      } else {
        inputBuffer = Buffer.from(msg.bytes);
      }


      const blob = new Blob([inputBuffer], { type: msg.mimeType || 'image/png' });
      const rawImg = await RawImage.fromBlob(blob);

      process.send({ type: 'progress', key: 'compute:rmbg', current: 50, total: 100 });
      const { pixel_values } = await processor(rawImg);

      process.send({ type: 'progress', key: 'compute:rmbg', current: 70, total: 100 });
      const outputs = await model({ input: pixel_values });
      const outputTensor = outputs.output_gl || outputs.output || Object.values(outputs)[0];

      process.send({ type: 'progress', key: 'compute:rmbg', current: 85, total: 100 });
      const mask = await RawImage.fromTensor(outputTensor[0].mul(255).to('uint8')).resize(rawImg.width, rawImg.height);

      const rgba = rawImg.rgba();
      rgba.putAlpha(mask);
      const outBuf = await rgba.toSharp().png().toBuffer();

      process.send({ type: 'progress', key: 'compute:rmbg', current: 100, total: 100 });
      process.send({ type: 'done', bytes: Array.from(new Uint8Array(outBuf)) });
    } catch (err) {
      process.send({ type: 'error', error: err.message || '去背處理失敗' });
    }
  }
});
