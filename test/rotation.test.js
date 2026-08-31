const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeAngle, projectedCorners } = require('../src/rotation.js');

test('angle values are numeric and constrained', () => {
  assert.equal(normalizeAngle('45'), 45);
  assert.equal(normalizeAngle(900), 360);
  assert.equal(normalizeAngle(-900), -360);
  assert.equal(normalizeAngle('bad'), 0);
});

test('zero rotation produces the original rectangle', () => {
  const points = projectedCorners(200, 100, 0, 0, 0);
  assert.deepEqual(points.map(({ x, y }) => [x, y]), [
    [-100, -50], [100, -50], [-100, 50], [100, 50],
  ]);
  assert.ok(points.every((point) => point.w === 1));
});

test('full rotations return to the original projection', () => {
  const original = projectedCorners(240, 180, 0, 0, 0);
  const rotated = projectedCorners(240, 180, 360, 360, 360);
  rotated.forEach((point, index) => {
    assert.ok(Math.abs(point.x - original[index].x) < 1e-9);
    assert.ok(Math.abs(point.y - original[index].y) < 1e-9);
  });
});

test('a 180 degree vertical flip reverses top and bottom', () => {
  const points = projectedCorners(200, 100, 0, 0, 180);
  assert.ok(points[0].y > 0);
  assert.ok(points[2].y < 0);
  assert.ok(Math.abs(points[0].x + 100) < 1e-9);
});

test('flipX inverts horizontal x-coordinates symmetrically', () => {
  const normal = projectedCorners(200, 100, 0, 0, 0, 2.4, false, false);
  const flippedX = projectedCorners(200, 100, 0, 0, 0, 2.4, true, false);
  assert.equal(flippedX[0].x, -normal[0].x);
  assert.equal(flippedX[1].x, -normal[1].x);
  assert.equal(flippedX[0].y, normal[0].y);
});

test('flipY inverts vertical y-coordinates symmetrically', () => {
  const normal = projectedCorners(200, 100, 0, 0, 0, 2.4, false, false);
  const flippedY = projectedCorners(200, 100, 0, 0, 0, 2.4, false, true);
  assert.equal(flippedY[0].y, -normal[0].y);
  assert.equal(flippedY[2].y, -normal[2].y);
  assert.equal(flippedY[0].x, normal[0].x);
});

