import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPositionPreset,
  computeAnimationState,
  createDefaultSubtitleStyle,
  exportCuesToSrt,
  formatSubtitleTimestamp,
  getActiveSubtitleCues,
  normalizeCueOrder,
  paginateLinesIntoPages,
  parseSubtitleTimestamp,
  selectVisibleLinePage,
  splitCueAtMidpoint,
  wrapWordsIntoLines,
} from './subtitleUtils';
import type { SubtitleCue } from '../types/studio';

test('createDefaultSubtitleStyle and applyPositionPreset set valid defaults and positions', () => {
  const base = createDefaultSubtitleStyle();
  assert.equal(base.positionPreset, 'bottom');
  assert.equal(base.yPercent, 86);
  assert.equal(base.highlightMode, 'none');
  assert.equal(base.highlightOpacity, 0);
  assert.equal(base.maxLines, 2);

  const top = applyPositionPreset(base, 'top');
  assert.equal(top.yPercent, 14);
  const center = applyPositionPreset(base, 'center');
  assert.equal(center.yPercent, 50);
});

test('getActiveSubtitleCues filters cues strictly by active time range', () => {
  const cues: SubtitleCue[] = [
    { id: '1', startMs: 0, endMs: 2000, text: 'Hola mundo' },
    { id: '2', startMs: 2500, endMs: 4500, text: 'Segundo bloque' },
    { id: '3', startMs: 4600, endMs: 5600, text: '   ' },
  ];
  assert.equal(getActiveSubtitleCues(cues, 1000).length, 1);
  assert.equal(getActiveSubtitleCues(cues, 2200).length, 0);
  assert.equal(getActiveSubtitleCues(cues, 3000)[0].id, '2');
  assert.equal(getActiveSubtitleCues(cues, 5000).length, 0);
});

test('splitCueAtMidpoint and normalizeCueOrder preserve valid chronological bounds', () => {
  const cue: SubtitleCue = {
    id: 'c1',
    startMs: 1000,
    endMs: 3000,
    text: 'Uno dos tres cuatro',
  };
  const [a, b] = splitCueAtMidpoint(cue);
  assert.equal(a.text, 'Uno dos');
  assert.equal(b.text, 'tres cuatro');
  assert.equal(a.endMs, 2000);
  assert.equal(b.startMs, 2000);

  const normalized = normalizeCueOrder([b, a]);
  assert.equal(normalized[0].text, 'Uno dos');
  assert.equal(normalized[1].text, 'tres cuatro');
});

test('wrapWordsIntoLines breaks lines accurately against maxWidth', () => {
  const words = ['Hola', 'a', 'todos', 'bienvenidos', 'al', 'estudio'];
  // Measure as char count * 10
  const lines = wrapWordsIntoLines(words, 160, (txt) => txt.length * 10);
  assert.ok(lines.length >= 2);
  for (const line of lines) {
    assert.ok(line.join(' ').length * 10 <= 160 || line.length === 1);
  }
});

test('computeAnimationState computes fade-up, pop, and progress smoothly', () => {
  const cue = { startMs: 1000, endMs: 3000 };
  const fadeStart = computeAnimationState('fade-up', cue, 1000);
  assert.equal(fadeStart.alpha, 0);
  assert.ok(fadeStart.translateYRatio > 0);

  const fadeSettled = computeAnimationState('fade-up', cue, 1500);
  assert.equal(fadeSettled.alpha, 1);
  assert.equal(fadeSettled.translateYRatio, 0);

  const popMid = computeAnimationState('pop', cue, 1150);
  assert.ok(popMid.scale > 1);
});

test('timestamp formatting, parsing, and SRT export work accurately', () => {
  assert.equal(formatSubtitleTimestamp(65400), '01:05.4');
  assert.equal(parseSubtitleTimestamp('01:05.4'), 65400);
  assert.equal(parseSubtitleTimestamp('12.5'), 12500);
  assert.equal(parseSubtitleTimestamp('invalid'), null);

  const srt = exportCuesToSrt([
    { id: '1', startMs: 500, endMs: 2500, text: 'Primera línea' },
  ]);
  assert.ok(srt.includes('00:00:00,500 --> 00:00:02,500'));
  assert.ok(srt.includes('Primera línea'));
});

test('paginateLinesIntoPages and selectVisibleLinePage strictly enforce maxLines and track word offsets', () => {
  const lines = [
    ['uno', 'dos'],
    ['tres', 'cuatro'],
    ['cinco', 'seis'],
    ['siete', 'ocho'],
    ['nueve'],
  ];

  const pages2 = paginateLinesIntoPages(lines, 2);
  assert.equal(pages2.length, 3);
  assert.equal(pages2[0].length, 2);
  assert.equal(pages2[1].length, 2);
  assert.equal(pages2[2].length, 1);

  const start = selectVisibleLinePage(lines, 2, 0.1);
  assert.equal(start.pageIndex, 0);
  assert.equal(start.lines.length, 2);
  assert.equal(start.pageWordOffset, 0);

  const mid = selectVisibleLinePage(lines, 2, 0.55);
  assert.equal(mid.pageIndex, 1);
  assert.equal(mid.lines.length, 2);
  assert.equal(mid.pageWordOffset, 4);

  const end = selectVisibleLinePage(lines, 2, 0.99);
  assert.equal(end.pageIndex, 2);
  assert.equal(end.lines.length, 1);
  assert.equal(end.pageWordOffset, 8);

  const tail = selectVisibleLinePage(lines, 2, 0.2, true);
  assert.equal(tail.lines.length, 2);
  assert.deepEqual(tail.lines, [['siete', 'ocho'], ['nueve']]);
  assert.equal(tail.pageWordOffset, 6);

  const oneLine = selectVisibleLinePage(lines, 1, 0.5);
  assert.equal(oneLine.lines.length, 1);
  assert.equal(oneLine.pageCount, 5);
});
