const $ = (selector) => document.querySelector(selector);
const elements = {
  dropZone: $('#dropZone'), fileInput: $('#fileInput'), fileInfo: $('#fileInfo'),
  fileName: $('#fileName'), fileMeta: $('#fileMeta'), replaceButton: $('#replaceButton'),
  xySlider: $('#xySlider'), xyNumber: $('#xyNumber'), xzSlider: $('#xzSlider'),
  xzNumber: $('#xzNumber'), yzSlider: $('#yzSlider'), yzNumber: $('#yzNumber'),
  exportButton: $('#exportButton'), exportHint: $('#exportHint'),
  resetButton: $('#resetButton'), canvas: $('#previewCanvas'), emptyState: $('#emptyState'),
  angleReadout: $('#angleReadout'), dimensions: $('#dimensions'), toast: $('#toast'),
  previewStage: $('#previewStage'),
};

const state = { image: null, file: null, objectUrl: null, xy: 0, xz: 0, yz: 0, renderer: null };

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
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  render(image, xy, xz, yz) {
    const gl = this.gl;
    const maxDimension = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    const corners = RotationMath.projectedCorners(width, height, xy, xz, yz);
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
  ['xySlider', 'xyNumber', 'xzSlider', 'xzNumber', 'yzSlider', 'yzNumber', 'exportButton', 'resetButton']
    .forEach((key) => { elements[key].disabled = !enabled; });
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
  state.renderer.render(state.image, state.xy, state.xz, state.yz);
  elements.angleReadout.innerHTML = `照片&nbsp; ${state.xy}° &nbsp;·&nbsp; 左右&nbsp; ${state.xz}° &nbsp;·&nbsp; 上下&nbsp; ${state.yz}°`;
  elements.xySlider.value = String(Math.max(-180, Math.min(180, state.xy)));
  elements.xzSlider.value = String(Math.max(-180, Math.min(180, state.xz)));
  elements.yzSlider.value = String(Math.max(-180, Math.min(180, state.yz)));
  elements.xyNumber.value = String(state.xy);
  elements.xzNumber.value = String(state.xz);
  elements.yzNumber.value = String(state.yz);
}

async function loadFile(file) {
  if (!file || (file.type !== 'image/png' && !file.name.toLowerCase().endsWith('.png'))) {
    showToast('請選擇 PNG 格式的圖片。', true);
    return;
  }
  if (file.size > 80 * 1024 * 1024) {
    showToast('圖片超過 80 MB，請選擇較小的檔案。', true);
    return;
  }

  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
    state.objectUrl = objectUrl;
    state.image = image;
    state.file = file;
    state.xy = 0;
    state.xz = 0;
    state.yz = 0;
    state.renderer.setImage(image);
    elements.dropZone.hidden = true;
    elements.fileInfo.hidden = false;
    elements.fileName.textContent = file.name;
    elements.fileMeta.textContent = `${image.naturalWidth} × ${image.naturalHeight} px · ${(file.size / 1024 / 1024).toFixed(2)} MB`;
    elements.emptyState.hidden = true;
    elements.canvas.classList.add('visible');
    elements.dimensions.textContent = `${image.naturalWidth} × ${image.naturalHeight} px`;
    const hardwareLimit = state.renderer.gl.getParameter(state.renderer.gl.MAX_TEXTURE_SIZE);
    const outputScale = Math.min(1, hardwareLimit / Math.max(image.naturalWidth, image.naturalHeight));
    const outputWidth = Math.round(image.naturalWidth * outputScale);
    const outputHeight = Math.round(image.naturalHeight * outputScale);
    const isOriginalSize = outputWidth === image.naturalWidth && outputHeight === image.naturalHeight;
    elements.exportHint.textContent = isOriginalSize
      ? '輸出尺寸與原圖相同，保留透明區域'
      : `硬體限制：將輸出為 ${outputWidth} × ${outputHeight} px`;
    setControlsEnabled(true);
    updatePreview();
  };
  image.onerror = () => {
    URL.revokeObjectURL(objectUrl);
    showToast('無法讀取這張 PNG，檔案可能已損壞。', true);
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

elements.resetButton.addEventListener('click', () => {
  state.xy = 0;
  state.xz = 0;
  state.yz = 0;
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
    const baseName = state.file.name.replace(/\.png$/i, '');
    const result = await window.photoRatator.savePng({
      bytes,
      suggestedName: `${baseName}-xy${state.xy}-xz${state.xz}-yz${state.yz}.png`,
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

try {
  state.renderer = new WebGLImageRenderer(elements.canvas);
} catch (error) {
  showToast(error.message, true);
  elements.dropZone.classList.add('disabled');
}
