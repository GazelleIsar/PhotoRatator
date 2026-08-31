const $ = (selector) => document.querySelector(selector);
const elements = {
  dropZone: $('#dropZone'), fileInput: $('#fileInput'), fileInfo: $('#fileInfo'),
  fileName: $('#fileName'), fileMeta: $('#fileMeta'), fileBadge: $('#fileBadge'), replaceButton: $('#replaceButton'),
  bgRemovalControls: $('#bgRemovalControls'), removeBgButton: $('#removeBgButton'),
  removeBgLabel: $('#removeBgLabel'), restoreBgButton: $('#restoreBgButton'),
  bgRemovalProgress: $('#bgRemovalProgress'), bgProgressBar: $('#bgProgressBar'),
  bgProgressText: $('#bgProgressText'),
  flipXButton: $('#flipXButton'), flipYButton: $('#flipYButton'),
  xySlider: $('#xySlider'), xyNumber: $('#xyNumber'), xzSlider: $('#xzSlider'),
  xzNumber: $('#xzNumber'), yzSlider: $('#yzSlider'), yzNumber: $('#yzNumber'),
  trimCheckbox: $('#trimCheckbox'),
  exportButton: $('#exportButton'), exportHint: $('#exportHint'),
  resetButton: $('#resetButton'), canvas: $('#previewCanvas'), emptyState: $('#emptyState'),
  angleReadout: $('#angleReadout'), dimensions: $('#dimensions'), toast: $('#toast'),
  previewStage: $('#previewStage'),
  brushToolbar: $('#brushToolbar'),
  brushModeRestore: $('#brushModeRestore'),
  brushModeErase: $('#brushModeErase'),
  brushSizeInput: $('#brushSizeInput'),
  brushSizeVal: $('#brushSizeVal'),
  brushSoftnessInput: $('#brushSoftnessInput'),
  brushSoftnessVal: $('#brushSoftnessVal'),
  resetBrushButton: $('#resetBrushButton'),
  brushCursor: $('#brushCursor'),
};

const state = {
  image: null,
  file: null,
  objectUrl: null,
  originalImage: null,
  originalObjectUrl: null,
  processedImage: null,
  processedObjectUrl: null,
  baseProcessedImage: null,
  isBgRemoved: false,
  flipX: false,
  flipY: false,
  xy: 0,
  xz: 0,
  yz: 0,
  renderer: null,
  brushMode: 'restore',
  brushSize: 28,
  brushSoftness: 30,
  isPainting: false,
  lastPaintPos: null,
  maskCanvas: null,
  maskCtx: null,
  compositeCanvas: null,
  compositeCtx: null,
};

class WebGLImageRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', {
      alpha: true, antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: true,
    });
    if (!this.gl) throw new Error('此電腦不支援 WebGL 圖片預覽。');
    this.program = this.createProgram();
    this.positionBuffer = this.gl.createBuffer();
    this.uvBuffer = this.gl.createBuffer();
    this.texture = this.gl.createTexture();
  }

  compile(type, source) {
    const shader = this.gl.createShader(type);
    this.gl.shaderSource(shader, source);
    this.gl.compileShader(shader);
    if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) {
      throw new Error(this.gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  createProgram() {
    const vertex = this.compile(this.gl.VERTEX_SHADER, `
      attribute vec3 a_position;
      attribute vec2 a_uv;
      varying vec2 v_uv;
      void main() {
        gl_Position = vec4(a_position.xy * a_position.z, 0.0, a_position.z);
        v_uv = a_uv;
      }
    `);
    const fragment = this.compile(this.gl.FRAGMENT_SHADER, `
      precision mediump float;
      uniform sampler2D u_image;
      varying vec2 v_uv;
      void main() { gl_FragColor = texture2D(u_image, v_uv); }
    `);
    const program = this.gl.createProgram();
    this.gl.attachShader(program, vertex);
    this.gl.attachShader(program, fragment);
    this.gl.linkProgram(program);
    if (!this.gl.getProgramParameter(program, this.gl.LINK_STATUS)) {
      throw new Error(this.gl.getProgramInfoLog(program));
    }
    return program;
  }

  setImage(image) {
    const gl = this.gl;
    const hardwareLimit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const scale = Math.min(1, hardwareLimit / Math.max(image.naturalWidth, image.naturalHeight));
    let source = image;
    if (scale < 1) {
      source = document.createElement('canvas');
      source.width = Math.round(image.naturalWidth * scale);
      source.height = Math.round(image.naturalHeight * scale);
      source.getContext('2d').drawImage(image, 0, 0, source.width, source.height);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  render(image, xy, xz, yz, flipX = false, flipY = false) {
    const gl = this.gl;
    const maxDimension = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const imgWidth = image.naturalWidth || image.width || 1;
    const imgHeight = image.naturalHeight || image.height || 1;
    const scale = Math.min(1, maxDimension / Math.max(imgWidth, imgHeight));
    const width = Math.max(1, Math.round(imgWidth * scale));
    const height = Math.max(1, Math.round(imgHeight * scale));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    const corners = RotationMath.projectedCorners(width, height, xy, xz, yz, 2.4, flipX, flipY);
    const maxX = Math.max(...corners.map((p) => Math.abs(p.x)));
    const maxY = Math.max(...corners.map((p) => Math.abs(p.y)));
    const fit = Math.min((width * 0.92) / (maxX * 2 || 1), (height * 0.92) / (maxY * 2 || 1));
    const clip = corners.map((p) => ({
      x: (p.x * fit) / (width / 2),
      y: -(p.y * fit) / (height / 2),
      w: p.w,
      u: p.u,
      v: p.v,
    }));
    const order = [0, 1, 2, 2, 1, 3];
    const positions = new Float32Array(order.flatMap((i) => [clip[i].x, clip[i].y, clip[i].w]));
    const uvs = new Float32Array(order.flatMap((i) => [clip[i].u, clip[i].v]));


    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);

    const positionLocation = gl.getAttribLocation(this.program, 'a_position');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 3, gl.FLOAT, false, 0, 0);

    const uvLocation = gl.getAttribLocation(this.program, 'a_uv');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(uvLocation);
    gl.vertexAttribPointer(uvLocation, 2, gl.FLOAT, false, 0, 0);

    // Direct writes preserve the texture's straight-alpha values exactly.
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}

function setControlsEnabled(enabled) {
  ['xySlider', 'xyNumber', 'xzSlider', 'xzNumber', 'yzSlider', 'yzNumber', 'exportButton', 'resetButton', 'removeBgButton', 'restoreBgButton', 'flipXButton', 'flipYButton']
    .forEach((key) => { if (elements[key]) elements[key].disabled = !enabled; });
}

function showToast(message, isError = false) {
  elements.toast.textContent = message;
  elements.toast.classList.toggle('error', isError);
  elements.toast.classList.add('visible');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => elements.toast.classList.remove('visible'), 2800);
}

function updatePreview() {
  if (!state.image) return;
  state.renderer.render(state.image, state.xy, state.xz, state.yz, state.flipX, state.flipY);
  elements.angleReadout.innerHTML = `照片&nbsp; ${state.xy}° &nbsp;·&nbsp; 左右&nbsp; ${state.xz}° &nbsp;·&nbsp; 上下&nbsp; ${state.yz}°${state.flipX ? ' · 翻轉X' : ''}${state.flipY ? ' · 翻轉Y' : ''}`;
  elements.xySlider.value = String(Math.max(-180, Math.min(180, state.xy)));
  elements.xzSlider.value = String(Math.max(-180, Math.min(180, state.xz)));
  elements.yzSlider.value = String(Math.max(-180, Math.min(180, state.yz)));
  elements.xyNumber.value = String(state.xy);
  elements.xzNumber.value = String(state.xz);
  elements.yzNumber.value = String(state.yz);
  elements.flipXButton.classList.toggle('active', state.flipX);
  elements.flipYButton.classList.toggle('active', state.flipY);
}


function isSupportedImage(file) {
  if (!file) return false;
  const validTypes = ['image/png', 'image/jpeg', 'image/webp'];
  if (validTypes.includes(file.type)) return true;
  const lower = file.name.toLowerCase();
  return lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.webp');
}

function getFileExtension(file) {
  const parts = file.name.split('.');
  return parts.length > 1 ? parts.pop().toUpperCase() : 'IMG';
}

function updateImageMetadata(image, file) {
  const imgW = image.naturalWidth || image.width || 1;
  const imgH = image.naturalHeight || image.height || 1;
  elements.fileName.textContent = file.name;
  elements.fileBadge.textContent = state.isBgRemoved ? 'PNG (去背)' : getFileExtension(file);
  elements.fileMeta.textContent = `${imgW} × ${imgH} px · ${(file.size / 1024 / 1024).toFixed(2)} MB`;
  elements.dimensions.textContent = `${imgW} × ${imgH} px`;

  const hardwareLimit = state.renderer.gl.getParameter(state.renderer.gl.MAX_TEXTURE_SIZE);
  const outputScale = Math.min(1, hardwareLimit / Math.max(imgW, imgH));
  const outputWidth = Math.round(imgW * outputScale);
  const outputHeight = Math.round(imgH * outputScale);
  const isOriginalSize = outputWidth === imgW && outputHeight === imgH;
  elements.exportHint.textContent = isOriginalSize
    ? '輸出尺寸與原圖相同，保留透明區域'
    : `硬體限制：將輸出為 ${outputWidth} × ${outputHeight} px`;
}

function setupBrushEngine(baseImg) {
  if (!state.originalImage || !baseImg) return;
  const width = state.originalImage.naturalWidth || state.originalImage.width;
  const height = state.originalImage.naturalHeight || state.originalImage.height;

  state.maskCanvas = document.createElement('canvas');
  state.maskCanvas.width = width;
  state.maskCanvas.height = height;
  state.maskCtx = state.maskCanvas.getContext('2d');

  // 將 baseImg 繪製到 maskCanvas
  state.maskCtx.drawImage(baseImg, 0, 0);
  const imgData = state.maskCtx.getImageData(0, 0, width, height);
  const data = imgData.data;
  // 將所有可見像素的 RGB 都標記為白色，保持 Alpha 遮罩
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 0) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
    }
  }
  state.maskCtx.putImageData(imgData, 0, 0);

  state.compositeCanvas = document.createElement('canvas');
  state.compositeCanvas.width = width;
  state.compositeCanvas.height = height;
  state.compositeCtx = state.compositeCanvas.getContext('2d');

  updateBrushComposite();
}

function updateBrushComposite() {
  if (!state.originalImage || !state.maskCanvas || !state.compositeCanvas) return;
  const ctx = state.compositeCtx;
  const w = state.compositeCanvas.width;
  const h = state.compositeCanvas.height;

  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(state.originalImage, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(state.maskCanvas, 0, 0);
  ctx.globalCompositeOperation = 'source-over';

  state.processedImage = state.compositeCanvas;
  state.renderer.setImage(state.compositeCanvas);
  updatePreview();
}

function paintBrushAt(imgX, imgY) {
  if (!state.maskCtx) return;
  const ctx = state.maskCtx;
  const radius = state.brushSize / 2;
  const softness = Math.max(0, Math.min(100, state.brushSoftness)) / 100;
  const rInner = radius * (1 - softness);

  ctx.save();
  if (state.brushMode === 'restore') {
    ctx.globalCompositeOperation = 'source-over';
    const grad = ctx.createRadialGradient(imgX, imgY, Math.max(0, rInner), imgX, imgY, radius);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(imgX, imgY, radius, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.globalCompositeOperation = 'destination-out';
    const grad = ctx.createRadialGradient(imgX, imgY, Math.max(0, rInner), imgX, imgY, radius);
    grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(imgX, imgY, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function paintBrushStroke(fromX, fromY, toX, toY) {
  const dist = Math.hypot(toX - fromX, toY - fromY);
  const step = Math.max(2, (state.brushSize / 2) * 0.25);
  const count = Math.ceil(dist / step);
  for (let i = 0; i <= count; i++) {
    const t = count === 0 ? 1 : i / count;
    const x = fromX + (toX - fromX) * t;
    const y = fromY + (toY - fromY) * t;
    paintBrushAt(x, y);
  }
  updateBrushComposite();
}

function getImageCoordsFromMouseEvent(event) {
  if (!state.image || !elements.canvas) return null;
  const canvasRect = elements.canvas.getBoundingClientRect();
  if (canvasRect.width === 0 || canvasRect.height === 0) return null;

  // 判斷是否在預覽畫布範圍內
  if (
    event.clientX < canvasRect.left ||
    event.clientX > canvasRect.right ||
    event.clientY < canvasRect.top ||
    event.clientY > canvasRect.bottom
  ) {
    return null;
  }

  const normX = (event.clientX - canvasRect.left) / canvasRect.width;
  const normY = (event.clientY - canvasRect.top) / canvasRect.height;
  const imgW = state.originalImage.naturalWidth || state.originalImage.width || 1;
  const imgH = state.originalImage.naturalHeight || state.originalImage.height || 1;

  return {
    x: normX * imgW,
    y: normY * imgH,
  };
}

function updateBrushCursor(event) {
  if (!state.isBgRemoved || !elements.brushToolbar || elements.brushToolbar.hidden) {
    elements.brushCursor.hidden = true;
    return;
  }

  const stageRect = elements.previewStage.getBoundingClientRect();
  const stageX = event.clientX - stageRect.left;
  const stageY = event.clientY - stageRect.top;

  if (stageX < 0 || stageX > stageRect.width || stageY < 0 || stageY > stageRect.height) {
    elements.brushCursor.hidden = true;
    return;
  }

  elements.brushCursor.hidden = false;
  elements.brushCursor.style.left = `${stageX}px`;
  elements.brushCursor.style.top = `${stageY}px`;

  // 計算在螢幕上的縮放大小
  const canvasRect = elements.canvas.getBoundingClientRect();
  const origW = state.originalImage ? (state.originalImage.naturalWidth || state.originalImage.width || 1) : 1;
  const scale = canvasRect.width / origW;
  const displayDiameter = Math.max(10, Math.min(180, state.brushSize * scale));
  elements.brushCursor.style.width = `${displayDiameter}px`;
  elements.brushCursor.style.height = `${displayDiameter}px`;
}

function setActiveImage(image, objectUrl, isBgRemoved) {
  state.image = image;
  state.objectUrl = objectUrl;
  state.isBgRemoved = isBgRemoved;
  state.renderer.setImage(image);
  updateImageMetadata(image, state.file);
  updatePreview();

  if (isBgRemoved) {
    elements.removeBgButton.hidden = true;
    elements.restoreBgButton.hidden = false;
    elements.brushToolbar.hidden = false;
  } else {
    elements.removeBgButton.hidden = false;
    elements.restoreBgButton.hidden = !state.processedImage;
    elements.brushToolbar.hidden = true;
    elements.brushCursor.hidden = true;
  }
}

async function loadFile(file) {
  if (!isSupportedImage(file)) {
    showToast('請選擇 PNG、JPG 或 WEBP 格式的圖片。', true);
    return;
  }
  if (file.size > 80 * 1024 * 1024) {
    showToast('圖片超過 80 MB，請選擇較小的檔案。', true);
    return;
  }

  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    if (state.originalObjectUrl) URL.revokeObjectURL(state.originalObjectUrl);
    if (state.processedObjectUrl) URL.revokeObjectURL(state.processedObjectUrl);

    state.file = file;
    state.originalImage = image;
    state.originalObjectUrl = objectUrl;
    state.processedImage = null;
    state.processedObjectUrl = null;
    state.xy = 0;
    state.xz = 0;
    state.yz = 0;

    elements.dropZone.hidden = true;
    elements.fileInfo.hidden = false;
    elements.bgRemovalControls.hidden = false;
    elements.emptyState.hidden = true;
    elements.canvas.classList.add('visible');

    setActiveImage(image, objectUrl, false);
    setControlsEnabled(true);
  };
  image.onerror = () => {
    URL.revokeObjectURL(objectUrl);
    showToast('無法讀取這張圖片，檔案可能已損壞。', true);
  };
  image.src = objectUrl;
}


function bindAngle(slider, number, key) {
  slider.addEventListener('input', () => {
    state[key] = Number(slider.value);
    number.value = slider.value;
    updatePreview();
  });
  number.addEventListener('input', () => {
    state[key] = RotationMath.normalizeAngle(number.value);
    updatePreview();
  });
  number.addEventListener('blur', () => {
    number.value = String(state[key]);
  });
}

elements.fileInput.addEventListener('change', (event) => loadFile(event.target.files[0]));
elements.replaceButton.addEventListener('click', () => elements.fileInput.click());
elements.dropZone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') elements.fileInput.click();
});
['dragenter', 'dragover'].forEach((type) => elements.dropZone.addEventListener(type, (event) => {
  event.preventDefault();
  elements.dropZone.classList.add('dragging');
}));
['dragleave', 'drop'].forEach((type) => elements.dropZone.addEventListener(type, (event) => {
  event.preventDefault();
  elements.dropZone.classList.remove('dragging');
}));
elements.dropZone.addEventListener('drop', (event) => loadFile(event.dataTransfer.files[0]));
document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('drop', (event) => {
  event.preventDefault();
  if (!elements.dropZone.contains(event.target)) loadFile(event.dataTransfer.files[0]);
});

bindAngle(elements.xySlider, elements.xyNumber, 'xy');
bindAngle(elements.xzSlider, elements.xzNumber, 'xz');
bindAngle(elements.yzSlider, elements.yzNumber, 'yz');


elements.flipXButton.addEventListener('click', () => {
  state.flipX = !state.flipX;
  updatePreview();
});

elements.flipYButton.addEventListener('click', () => {
  state.flipY = !state.flipY;
  updatePreview();
});

elements.resetButton.addEventListener('click', () => {
  state.xy = 0;
  state.xz = 0;
  state.yz = 0;
  state.flipX = false;
  state.flipY = false;
  updatePreview();
});

elements.exportButton.addEventListener('click', async () => {
  if (!state.image) return;
  elements.exportButton.disabled = true;
  elements.exportButton.querySelector('span').textContent = '正在準備 PNG…';
  try {
    updatePreview();
    const blob = await new Promise((resolve) => elements.canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG 編碼失敗');
    const bytes = await blob.arrayBuffer();
    const baseName = state.file.name.replace(/\.[^/.]+$/, '');
    const flipSuffix = `${state.flipX ? '-flipx' : ''}${state.flipY ? '-flipy' : ''}`;
    const result = await window.photoRatator.savePng({
      bytes,
      suggestedName: `${baseName}-xy${state.xy}-xz${state.xz}-yz${state.yz}${flipSuffix}.png`,
      trim: elements.trimCheckbox.checked,
    });
    if (!result.canceled) showToast('PNG 已成功匯出。');
  } catch (error) {
    console.error(error);
    showToast('匯出失敗，請再試一次。', true);
  } finally {
    elements.exportButton.disabled = false;
    elements.exportButton.querySelector('span').textContent = '匯出透明 PNG';
  }
});

elements.removeBgButton.addEventListener('click', async () => {
  if (!state.file || !window.photoRatator?.removeBackground) return;

  // 如果之前已經對當前圖片去背過，直接切換
  if (state.processedImage && state.processedObjectUrl) {
    setActiveImage(state.processedImage, state.processedObjectUrl, true);
    showToast('已切換為去背圖片。');
    return;
  }

  elements.removeBgButton.disabled = true;
  elements.removeBgLabel.textContent = '去背處理中…';
  elements.bgRemovalProgress.hidden = false;
  elements.bgProgressBar.style.width = '5%';
  elements.bgProgressText.textContent = '準備中…';

  try {
    const fileBytes = await state.file.arrayBuffer();
    const mimeType = state.file.type || 'image/png';
    const result = await window.photoRatator.removeBackground({
      bytes: fileBytes,
      mimeType,
    });

    if (!result.success) {
      throw new Error(result.error || '去背失敗');
    }

    const uint8 = new Uint8Array(result.bytes);
    const pngBlob = new Blob([uint8], { type: 'image/png' });
    const processedUrl = URL.createObjectURL(pngBlob);
    const processedImg = new Image();

    await new Promise((resolve, reject) => {
      processedImg.onload = resolve;
      processedImg.onerror = reject;
      processedImg.src = processedUrl;
    });

    state.baseProcessedImage = processedImg;
    state.processedImage = processedImg;
    state.processedObjectUrl = processedUrl;
    setActiveImage(processedImg, processedUrl, true);
    setupBrushEngine(processedImg);

    showToast('去背完成！(已套用 RMBG-1.4 高清模型，可使用上方筆刷微調)');
  } catch (err) {
    console.error(err);
    showToast(err.message || '去背處理失敗，請再試一次。', true);
  } finally {
    elements.removeBgButton.disabled = false;
    elements.removeBgLabel.textContent = 'AI 一鍵去背 (RMBG-1.4)';
    elements.bgRemovalProgress.hidden = true;
  }
});

elements.restoreBgButton.addEventListener('click', () => {
  if (!state.originalImage || !state.originalObjectUrl) return;
  setActiveImage(state.originalImage, state.originalObjectUrl, false);
  showToast('已復原為原始圖片。');
});

if (window.photoRatator?.onRemoveBackgroundProgress) {
  window.photoRatator.onRemoveBackgroundProgress(({ key, current, total }) => {
    const percent = Math.min(100, Math.round((current / (total || 1)) * 100));
    elements.bgProgressBar.style.width = `${percent}%`;
    if (key.startsWith('fetch:rmbg') || key.startsWith('fetch:')) {
      elements.bgProgressText.textContent = `下載 RMBG-1.4 模型 (${percent}%)…`;
    } else {
      elements.bgProgressText.textContent = `RMBG-1.4 智慧去背計算中 (${percent}%)…`;
    }
  });
}

// 筆刷工具列模式切換
if (elements.brushModeRestore && elements.brushModeErase) {
  elements.brushModeRestore.addEventListener('click', () => {
    state.brushMode = 'restore';
    elements.brushModeRestore.classList.add('active');
    elements.brushModeErase.classList.remove('active');
  });

  elements.brushModeErase.addEventListener('click', () => {
    state.brushMode = 'erase';
    elements.brushModeErase.classList.add('active');
    elements.brushModeRestore.classList.remove('active');
  });
}

// 筆刷大小與柔邊度滑桿
if (elements.brushSizeInput) {
  elements.brushSizeInput.addEventListener('input', (e) => {
    state.brushSize = Number(e.target.value);
    elements.brushSizeVal.textContent = state.brushSize;
  });
}

if (elements.brushSoftnessInput) {
  elements.brushSoftnessInput.addEventListener('input', (e) => {
    state.brushSoftness = Number(e.target.value);
    elements.brushSoftnessVal.textContent = state.brushSoftness;
  });
}

// 重設筆刷回剛去完背的原始狀態
if (elements.resetBrushButton) {
  elements.resetBrushButton.addEventListener('click', () => {
    if (!state.baseProcessedImage) return;
    setupBrushEngine(state.baseProcessedImage);
    showToast('已重設為 AI 原始去背結果。');
  });
}

// 畫布筆刷游標與塗抹互動
if (elements.previewStage) {
  elements.previewStage.addEventListener('pointermove', (event) => {
    updateBrushCursor(event);
  });

  elements.previewStage.addEventListener('pointerleave', () => {
    if (elements.brushCursor) elements.brushCursor.hidden = true;
  });

  elements.previewStage.addEventListener('pointerdown', (event) => {
    if (!state.isBgRemoved || !elements.brushToolbar || elements.brushToolbar.hidden) return;
    // 忽略點擊在工具列上的事件
    if (elements.brushToolbar.contains(event.target)) return;

    // 若當前有 3D 旋轉或鏡像翻轉，暫時自動歸零以提供正面 1:1 準確塗抹體驗
    if (state.xy !== 0 || state.xz !== 0 || state.yz !== 0 || state.flipX || state.flipY) {
      state.xy = 0;
      state.xz = 0;
      state.yz = 0;
      state.flipX = false;
      state.flipY = false;
      updatePreview();
      showToast('筆刷修圖時視角已暫時重設為正面，修圖完成後可再次調整角度。');
    }

    const coords = getImageCoordsFromMouseEvent(event);
    if (!coords) return;

    state.isPainting = true;
    state.lastPaintPos = coords;
    paintBrushAt(coords.x, coords.y);
    updateBrushComposite();
  });

  window.addEventListener('pointermove', (event) => {
    if (!state.isPainting) return;
    const coords = getImageCoordsFromMouseEvent(event);
    if (!coords) return;

    if (state.lastPaintPos) {
      paintBrushStroke(state.lastPaintPos.x, state.lastPaintPos.y, coords.x, coords.y);
    } else {
      paintBrushAt(coords.x, coords.y);
      updateBrushComposite();
    }
    state.lastPaintPos = coords;
  });

  window.addEventListener('pointerup', () => {
    if (state.isPainting) {
      state.isPainting = false;
      state.lastPaintPos = null;
    }
  });
}



try {
  state.renderer = new WebGLImageRenderer(elements.canvas);
} catch (error) {
  showToast(error.message, true);
  elements.dropZone.classList.add('disabled');
}
