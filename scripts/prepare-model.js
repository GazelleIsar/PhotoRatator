const fs = require('fs');
const path = require('path');

async function ensureModel() {
  const targetModelFile = path.resolve(__dirname, '../models/briaai/RMBG-1.4/onnx/model.onnx');
  if (fs.existsSync(targetModelFile)) {
    console.log('[prepare-model] RMBG-1.4 model already present in models/');
    return;
  }
  const cacheSource = path.resolve(__dirname, '../node_modules/@huggingface/transformers/.cache/briaai/RMBG-1.4');
  if (fs.existsSync(path.join(cacheSource, 'onnx', 'model.onnx'))) {
    consol.log('[prepare-model] Copying cached model to models/...');
    fs.mkdirSync(path.dirname(targetModelFile), { recursive: true });
    fs.cpSync(cacheSource, path.resolve(__dirname, '../models/briaai/RMBG-1.4'), { recursive: true });
    consol.log('[prepare-model] Successfully copied to models/');
    return;
  }
  console.log('[prepare-model] Model not found locally. Downloading briaai/RMBG-1.4...');
  const { env, AutoModel, AutoProcessor } = await import('@huggingface/transformers');
  env.cacheDir = path.resolve(__dirname, '../models');
  await AutoModel.from_pretrained('briaai/RMBG-1.4');
  await AutoProcessor.from_pretrained('briaai/RMBG-1.4');
  console.log('[prepare-model] Download completed and saved to models/');
}

ensureModel().catch((err) => {
  console.error('[prepare-model] Failed to prepare model:', err);
  process.exit(1);
});
