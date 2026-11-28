import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCameraAnchor,
  applyCropAspectPreset,
  buildMaskSvgPath,
  clampCameraOverlay,
  computePolygonPoints,
  computeSourceCropRect,
  createDefaultPolygonConfig,
  formatBytes,
  formatDuration,
  getCameraBoxPixels,
  resizeCameraByHandle,
  resizeCropByHandle,
} from './maskGeometry';
import { buildExportFilename, getExportFormatSpec } from './exportFormats';
import type { CameraOverlayState } from '../types/studio';

function makeOverlay(overrides: Partial<CameraOverlayState> = {}): CameraOverlayState {
  return {
    enabled: true,
    x: 0.85,
    y: 0.8,
    widthFraction: 0.22,
    opacity: 1,
    mirrored: true,
    mask: {
      preset: 'circle',
      cornerRadiusPercent: 20,
      aspectRatio: '1:1',
      polygon: createDefaultPolygonConfig(),
      borderWidth: 2,
      borderColor: '#3B82F6',
    },
    ...overrides,
  };
}

test('computePolygonPoints returns exact vertex counts for presets and star mode', () => {
  const base = makeOverlay().mask;
  assert.equal(computePolygonPoints({ ...base, preset: 'triangle' }).length, 3);
  assert.equal(computePolygonPoints({ ...base, preset: 'diamond' }).length, 4);
  assert.equal(computePolygonPoints({ ...base, preset: 'pentagon' }).length, 5);
  assert.equal(computePolygonPoints({ ...base, preset: 'hexagon' }).length, 6);
  assert.equal(computePolygonPoints({ ...base, preset: 'octagon' }).length, 8);
  assert.equal(computePolygonPoints({ ...base, preset: 'star' }).length, 10);

  const customStar = computePolygonPoints({
    ...base,
    preset: 'custom-polygon',
    polygon: { ...base.polygon, sides: 7, isStar: true },
  });
  assert.equal(customStar.length, 14);
});

test('clampCameraOverlay keeps camera completely inside stage bounds', () => {
  const overlay = makeOverlay({ x: 0.99, y: 0.01, widthFraction: 0.3, opacity: 1.5 });
  const clamped = clampCameraOverlay(overlay, 16 / 9);
  assert.equal(clamped.opacity, 1);
  assert.ok(clamped.x <= 1 - 0.15 + 1e-6);
  assert.ok(clamped.y >= (0.3 * (16 / 9)) / 2 - 1e-6);
});

test('applyCameraAnchor positions camera in requested corner cleanly', () => {
  const overlay = makeOverlay();
  const topLeft = applyCameraAnchor(overlay, 'top-left', 16 / 9, 0.03);
  const bottomRight = applyCameraAnchor(overlay, 'bottom-right', 16 / 9, 0.03);
  assert.ok(topLeft.x < 0.25 && topLeft.y < 0.35);
  assert.ok(bottomRight.x > 0.75 && bottomRight.y > 0.65);
});

test('resizeCameraByHandle scales widthFraction within [0.10, 0.65]', () => {
  const overlay = makeOverlay({ widthFraction: 0.24 });
  const grown = resizeCameraByHandle(overlay, 'se', 0.1, 0.1, 16 / 9);
  assert.ok(grown.widthFraction > 0.24);
  const maxCapped = resizeCameraByHandle(overlay, 'se', 2, 2, 16 / 9);
  assert.equal(maxCapped.widthFraction, 0.65);
});

test('getCameraBoxPixels respects rounded-square aspect ratio and bounding box', () => {
  const overlay = makeOverlay({
    x: 0.5,
    y: 0.5,
    widthFraction: 0.25,
    mask: {
      ...makeOverlay().mask,
      preset: 'rounded-square',
      aspectRatio: '16:9',
    },
  });
  const box = getCameraBoxPixels(overlay, 1920, 1080);
  assert.equal(Math.round(box.width), 480);
  assert.equal(Math.round(box.height), 270);
});

test('buildMaskSvgPath produces valid SVG path commands for circle, rounded-square, and smoothed polygon', () => {
  const mask = makeOverlay().mask;
  assert.ok(buildMaskSvgPath(mask, 200, 200).includes('A 100 100'));

  const sq = buildMaskSvgPath({ ...mask, preset: 'rounded-square', cornerRadiusPercent: 25 }, 200, 200);
  assert.ok(sq.startsWith('M 50 0') && sq.includes('Q 200 0 200 50'));

  const hex = buildMaskSvgPath({ ...mask, preset: 'hexagon' }, 200, 200);
  assert.ok(hex.startsWith('M ') && hex.endsWith('Z'));
});

test('crop region presets, handle resizing, and source rect calculation work accurately', () => {
  const vertical = applyCropAspectPreset('9:16', 16 / 9);
  assert.ok(vertical.width < vertical.height);

  const resized = resizeCropByHandle({ x: 0.2, y: 0.2, width: 0.5, height: 0.5 }, 'nw', -0.1, -0.1);
  assert.ok(Math.abs(resized.x - 0.1) < 1e-6);
  assert.ok(Math.abs(resized.width - 0.6) < 1e-6);

  const srcRect = computeSourceCropRect(1920, 1080, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
  assert.deepEqual(srcRect, { sx: 480, sy: 270, sw: 960, sh: 540 });
});

test('duration, byte formatting, and export filenames format cleanly', () => {
  assert.equal(formatDuration(65_000), '01:05');
  assert.equal(formatDuration(3661_000), '01:01:01');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(buildExportFilename('Demo Cámara #1!', 'mp4'), 'demo-c-mara-1.mp4');
  assert.equal(getExportFormatSpec('gif').extension, 'gif');
});
