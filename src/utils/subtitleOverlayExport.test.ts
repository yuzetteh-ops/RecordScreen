import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFfconcatContent,
  computeOutputDimensions,
  computeSubtitleStripBounds,
} from './subtitleOverlayExport';
import { createDefaultSubtitleStyle } from './subtitleUtils';

test('computeOutputDimensions keeps even dimensions matching quality presets', () => {
  assert.deepEqual(computeOutputDimensions(1920, 1080, 'high'), {
    width: 1920,
    height: 1080,
  });
  assert.deepEqual(computeOutputDimensions(1921, 1081, 'high'), {
    width: 1920,
    height: 1080,
  });
  assert.deepEqual(computeOutputDimensions(1920, 1080, 'medium'), {
    width: 1280,
    height: 720,
  });
  assert.deepEqual(computeOutputDimensions(1920, 1080, 'compact'), {
    width: 854,
    height: 480,
  });
});

test('computeSubtitleStripBounds returns tight even-aligned band inside output frame', () => {
  const style = createDefaultSubtitleStyle();
  const bottom = computeSubtitleStripBounds(1920, 1080, { ...style, yPercent: 86, maxLines: 2 });
  assert.equal(bottom.bandY % 2, 0);
  assert.equal(bottom.bandH % 2, 0);
  assert.ok(bottom.bandY >= 0);
  assert.ok(bottom.bandY + bottom.bandH <= 1080);
  assert.ok(bottom.bandH < 450, 'strip should be much smaller than full frame height');

  const top = computeSubtitleStripBounds(1280, 720, { ...style, yPercent: 10, maxLines: 1 });
  assert.equal(top.bandY % 2, 0);
  assert.equal(top.bandH % 2, 0);
  assert.ok(top.bandY >= 0);
  assert.ok(top.bandY + top.bandH <= 720);
});

test('buildFfconcatContent formats durations in seconds and repeats trailing blank frame', () => {
  const text = buildFfconcatContent([
    { assetName: 'blank.png', durationMs: 500 },
    { assetName: 'sub_1.png', durationMs: 1750 },
    { assetName: 'blank.png', durationMs: 1000 },
  ]);
  assert.ok(text.startsWith('ffconcat version 1.0\n'));
  assert.ok(text.includes("file 'sub_1.png'\nduration 1.750"));
  assert.ok(text.endsWith("file 'blank.png'"));
});
