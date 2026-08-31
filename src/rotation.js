(function exposeRotationMath(global) {
  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function normalizeAngle(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 0;
    return clamp(numeric, -360, 360);
  }

  function projectedCorners(width, height, xyDegrees, xzDegrees, yzDegrees, perspective = 2.4, flipX = false, flipY = false) {
    const rz = (xyDegrees * Math.PI) / 180;
    const ry = (xzDegrees * Math.PI) / 180;
    const rx = (yzDegrees * Math.PI) / 180;
    const cosZ = Math.cos(rz);
    const sinZ = Math.sin(rz);
    const cosY = Math.cos(ry);
    const sinY = Math.sin(ry);
    const cosX = Math.cos(rx);
    const sinX = Math.sin(rx);
    const distance = Math.max(width, height) * perspective;
    const fx = flipX ? -1 : 1;
    const fy = flipY ? -1 : 1;
    const source = [
      [(-width / 2) * fx, (-height / 2) * fy, 0, 0],
      [(width / 2) * fx, (-height / 2) * fy, 1, 0],
      [(-width / 2) * fx, (height / 2) * fy, 0, 1],
      [(width / 2) * fx, (height / 2) * fy, 1, 1],
    ];

    return source.map(([x, y, u, v]) => {
      const zx = x * cosZ - y * sinZ;
      const zy = x * sinZ + y * cosZ;
      const yx = zx * cosY;
      const yzDepth = -zx * sinY;
      const xy = zy * cosX - yzDepth * sinX;
      const xzDepth = zy * sinX + yzDepth * cosX;
      const w = Math.max(0.08, (distance - xzDepth) / distance);
      return { x: yx / w, y: xy / w, w, u, v };
    });
  }

  const api = { clamp, normalizeAngle, projectedCorners };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RotationMath = api;
})(typeof window === 'undefined' ? globalThis : window);
