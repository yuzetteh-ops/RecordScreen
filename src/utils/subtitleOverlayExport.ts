import type { ExportQuality, SubtitleCue, SubtitleStyleConfig } from '../types/studio';
import { clamp } from './maskGeometry';
import { renderSingleCue } from './subtitleRenderer';
import {
  getActiveSubtitleCues,
  normalizeCueOrder,
  paginateLinesIntoPages,
  wrapWordsIntoLines,
} from './subtitleUtils';

export interface SubtitleOverlayAsset {
  name: string;
  bytes: Uint8Array;
}

export interface SubtitleOverlaySegment {
  assetName: string;
  durationMs: number;
}

export interface SubtitleOverlayBundle {
  outW: number;
  outH: number;
  bandY: number;
  bandH: number;
  assets: SubtitleOverlayAsset[];
  timeline: SubtitleOverlaySegment[];
}

export const EXPORT_BUNDLE_CONTENT_TYPE = 'application/vnd.enfoke-export-bundle';

/**
 * Computes exact even output dimensions matching FFmpeg's scale filter for each quality preset.
 */
export function computeOutputDimensions(
  sourceWidth: number,
  sourceHeight: number,
  quality: ExportQuality
): { width: number; height: number } {
  const safeW = Math.max(2, Math.round(sourceWidth || 1280));
  const safeH = Math.max(2, Math.round(sourceHeight || 720));

  if (quality === 'high') {
    return {
      width: Math.max(2, Math.floor(safeW / 2) * 2),
      height: Math.max(2, Math.floor(safeH / 2) * 2),
    };
  }

  const targetH = quality === 'medium' ? 720 : 480;
  const scaledW = (safeW / safeH) * targetH;
  return {
    width: Math.max(2, Math.round(scaledW / 2) * 2),
    height: targetH,
  };
}

/**
 * Computes a tight horizontal strip (full output width, minimal height around subtitle anchor)
 * with even Y and height so FFmpeg overlays far fewer pixels per frame with zero clipping.
 */
export function computeSubtitleStripBounds(
  outW: number,
  outH: number,
  style: SubtitleStyleConfig
): { bandY: number; bandH: number } {
  const scaleFactor = outH / 1080;
  const fontSize = Math.max(12, Math.round(style.fontSize * scaleFactor));
  const lineHeight = fontSize * 1.24;
  const maxLines = clamp(Math.round(style.maxLines ?? 2), 1, 5);

  const glowMargin = style.glowEnabled ? style.glowBlur * 1.4 : 0;
  const shadowMargin = style.shadowEnabled
    ? style.shadowBlur * 0.8 + Math.abs(style.shadowOffsetY)
    : 0;
  const effect3dMargin = style.effect3dEnabled ? style.effect3dDepth * 2 : 0;
  const waveMargin = style.animation === 'wave' ? fontSize * 0.25 : 0;
  const verticalPad = Math.ceil(
    (style.highlightPadding * 1.25 +
      style.outlineWidth * 2 +
      effect3dMargin +
      Math.max(glowMargin, shadowMargin)) *
      scaleFactor +
      waveMargin +
      fontSize * 0.65
  );

  const anchorY = clamp(style.yPercent / 100, 0.06, 0.94) * outH;
  const halfBand = Math.ceil((maxLines * lineHeight) / 2 + verticalPad);

  let bandY = Math.max(0, Math.floor(anchorY - halfBand));
  bandY -= bandY % 2;

  const rawBottom = Math.min(outH, Math.ceil(anchorY + halfBand));
  let bandH = Math.max(16, rawBottom - bandY);
  if (bandH % 2 !== 0) bandH += 1;
  if (bandY + bandH > outH) {
    bandH = Math.max(2, Math.floor((outH - bandY) / 2) * 2);
  }

  return { bandY, bandH: Math.max(2, bandH) };
}

/**
 * Generates an FFmpeg ffconcat v1.0 script with exact millisecond durations and
 * a trailing transparent frame so the final subtitle always holds for its full duration.
 */
export function buildFfconcatContent(
  timeline: SubtitleOverlaySegment[],
  trailingBlankName = 'blank.png'
): string {
  const lines: string[] = ['ffconcat version 1.0'];
  for (const seg of timeline) {
    const safeSec = Math.max(0.016, seg.durationMs / 1000).toFixed(3);
    lines.push(`file '${seg.assetName}'`);
    lines.push(`duration ${safeSec}`);
  }
  // Repeat trailing blank frame so FFmpeg honors the duration of the preceding segment
  lines.push(`file '${trailingBlankName}'`);
  lines.push('duration 0.100');
  lines.push(`file '${trailingBlankName}'`);
  return lines.join('\n');
}

function buildFontString(style: SubtitleStyleConfig, fontSizePx: number): string {
  const italicPrefix = style.italic ? 'italic ' : '';
  return `${italicPrefix}${style.fontWeight} ${fontSizePx}px "${style.fontFamily}", sans-serif`;
}

function measureWithSpacing(
  ctx: CanvasRenderingContext2D,
  text: string,
  letterSpacingPx: number
): number {
  if (!text) return 0;
  if (Math.abs(letterSpacingPx) < 0.05) {
    return ctx.measureText(text).width;
  }
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    width += ctx.measureText(text[i]).width;
    if (i < text.length - 1) width += letterSpacingPx;
  }
  return width;
}

function collectCueBoundaries(
  ctx: CanvasRenderingContext2D,
  cue: SubtitleCue,
  style: SubtitleStyleConfig,
  outW: number,
  outH: number
): number[] {
  const boundaries: number[] = [cue.startMs, cue.endMs];
  const rawText = cue.text.trim();
  if (!rawText) return boundaries;

  const duration = Math.max(100, cue.endMs - cue.startMs);
  const scaleFactor = outH / 1080;
  const fontSize = Math.max(12, Math.round(style.fontSize * scaleFactor));
  const letterSpacing = style.letterSpacing * scaleFactor;
  const maxBoxWidth = outW * clamp(style.maxWidthPercent / 100, 0.35, 0.96);

  const displayText = style.uppercase ? rawText.toUpperCase() : rawText;
  const words = displayText.split(/\s+/).filter(Boolean);
  if (words.length === 0) return boundaries;

  ctx.font = buildFontString(style, fontSize);
  const allLines = wrapWordsIntoLines(words, maxBoxWidth, (txt) =>
    measureWithSpacing(ctx, txt, letterSpacing)
  );
  const maxLines = clamp(Math.round(style.maxLines ?? 2), 1, 5);
  const pages = paginateLinesIntoPages(allLines, maxLines);

  if (style.animation === 'karaoke') {
    const totalWords = Math.max(1, words.length);
    for (let i = 1; i < totalWords; i++) {
      boundaries.push(cue.startMs + (duration * i) / totalWords);
    }
    return boundaries;
  }

  if (style.animation === 'typewriter') {
    const steps = Math.min(16, Math.max(2, words.length));
    for (let i = 1; i < steps; i++) {
      boundaries.push(cue.startMs + (duration * i) / steps);
    }
    return boundaries;
  }

  if (style.animation === 'wave') {
    const frameCount = Math.min(24, Math.max(4, Math.ceil(duration / 125)));
    for (let i = 1; i < frameCount; i++) {
      boundaries.push(cue.startMs + (duration * i) / frameCount);
    }
    return boundaries;
  }

  // Static / fade-up / pop: 1 frame per paginated page, timed proportionally by word count
  if (pages.length > 1) {
    const totalWords = Math.max(
      1,
      pages.reduce((sum, p) => sum + p.reduce((s, l) => s + l.length, 0), 0)
    );
    let accWords = 0;
    for (let p = 0; p < pages.length - 1; p++) {
      accWords += pages[p].reduce((s, l) => s + l.length, 0);
      boundaries.push(cue.startMs + (duration * accWords) / totalWords);
    }
  }

  return boundaries;
}

function getEffectiveSampleTime(
  cue: SubtitleCue,
  style: SubtitleStyleConfig,
  midMs: number
): number {
  // For entry animations, sample once settled so static overlay PNGs stay crisp and fully opaque
  if (style.animation === 'fade-up' || style.animation === 'pop') {
    return Math.max(midMs, Math.min(cue.endMs, cue.startMs + 260));
  }
  return midMs;
}

function computeVisualKey(
  activeCues: SubtitleCue[],
  style: SubtitleStyleConfig,
  midMs: number
): string {
  return activeCues
    .map((cue) => {
      const duration = Math.max(100, cue.endMs - cue.startMs);
      const progress = clamp((midMs - cue.startMs) / duration, 0, 1);
      if (style.animation === 'karaoke') {
        const wordCount = Math.max(1, cue.text.trim().split(/\s+/).length);
        return `${cue.id}:k:${Math.min(wordCount - 1, Math.floor(progress * wordCount))}`;
      }
      if (style.animation === 'typewriter') {
        const bucket = Math.round(progress * 16);
        return `${cue.id}:t:${bucket}`;
      }
      if (style.animation === 'wave') {
        const phase = Math.floor(midMs / 125);
        return `${cue.id}:w:${phase}`;
      }
      const maxLines = clamp(Math.round(style.maxLines ?? 2), 1, 5);
      const approxPage = Math.floor(progress * 4 * (2 / maxLines));
      return `${cue.id}:p:${approxPage}:${Math.round((midMs - cue.startMs) / 250)}`;
    })
    .join('|');
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('No se pudo renderizar la imagen de subtítulo.'));
    }, 'image/png');
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Renders all active subtitle cues into compact transparent PNG strips and an exact
 * millisecond timeline so FFmpeg can burn subtitles in a single fast pass while keeping
 * the original recording's audio and frame timestamps completely untouched.
 */
export async function buildSubtitleOverlayBundle(
  cues: SubtitleCue[],
  style: SubtitleStyleConfig,
  sourceWidth: number,
  sourceHeight: number,
  quality: ExportQuality,
  durationMs: number,
  onProgress?: (percent: number) => void
): Promise<SubtitleOverlayBundle> {
  const activeCues = normalizeCueOrder(cues).filter((c) => c.text.trim().length > 0);
  const { width: outW, height: outH } = computeOutputDimensions(
    sourceWidth,
    sourceHeight,
    quality
  );
  const { bandY, bandH } = computeSubtitleStripBounds(outW, outH, style);

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = bandH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el contexto Canvas 2D para subtítulos.');
  }

  // Always create a blank transparent strip of exact dimensions (outW x bandH)
  ctx.clearRect(0, 0, outW, bandH);
  const blankBytes = await canvasToPngBytes(canvas);
  const assets: SubtitleOverlayAsset[] = [{ name: 'blank.png', bytes: blankBytes }];
  const assetCache = new Map<string, string>();
  const timeline: SubtitleOverlaySegment[] = [];

  if (activeCues.length === 0) {
    return { outW, outH, bandY, bandH, assets, timeline: [{ assetName: 'blank.png', durationMs: Math.max(100, durationMs) }] };
  }

  // Collect all sorted unique timeline boundary points starting at 0
  const maxEndMs = Math.max(
    durationMs || 0,
    ...activeCues.map((c) => c.endMs)
  );
  const rawPoints: number[] = [0, maxEndMs];
  for (const cue of activeCues) {
    rawPoints.push(...collectCueBoundaries(ctx, cue, style, outW, outH));
  }
  rawPoints.sort((a, b) => a - b);

  const points: number[] = [];
  for (const pt of rawPoints) {
    const rounded = Math.max(0, Math.round(pt));
    if (points.length === 0 || rounded - points[points.length - 1] >= 16) {
      points.push(rounded);
    }
  }

  // Also deduplicate exact consecutive rendered images for static/paginated cues
  const totalSteps = Math.max(1, points.length - 1);
  let lastCueSignature = '';
  let lastAssetName = 'blank.png';

  for (let i = 0; i < points.length - 1; i++) {
    const startMs = points[i];
    const endMs = points[i + 1];
    const segDurationMs = endMs - startMs;
    if (segDurationMs < 16) continue;

    const midMs = startMs + segDurationMs / 2;
    const cuesAtMid = getActiveSubtitleCues(activeCues, midMs);

    let assetName = 'blank.png';
    if (cuesAtMid.length > 0) {
      const signature =
        style.animation === 'none' || style.animation === 'fade-up' || style.animation === 'pop'
          ? `${cuesAtMid.map((c) => c.id).join('|')}:${Math.round(midMs / 100)}`
          : computeVisualKey(cuesAtMid, style, midMs);

      const cached = assetCache.get(signature);
      if (cached) {
        assetName = cached;
      } else {
        ctx.clearRect(0, 0, outW, bandH);
        ctx.save();
        ctx.translate(0, -bandY);
        for (const cue of cuesAtMid) {
          const sampleMs = getEffectiveSampleTime(cue, style, midMs);
          renderSingleCue(ctx, outW, outH, cue, style, sampleMs);
        }
        ctx.restore();

        const pngBytes = await canvasToPngBytes(canvas);
        // Check if identical to immediately preceding rendered cue frame (for multi-interval static cues)
        if (
          lastCueSignature &&
          lastAssetName !== 'blank.png' &&
          bytesEqual(pngBytes, assets[assets.length - 1].bytes)
        ) {
          assetName = lastAssetName;
        } else {
          const name = `sub_${assets.length}.png`;
          assets.push({ name, bytes: pngBytes });
          assetName = name;
        }
        assetCache.set(signature, assetName);
        lastCueSignature = signature;
        lastAssetName = assetName;
      }
    } else {
      lastCueSignature = '';
      lastAssetName = 'blank.png';
    }

    const prev = timeline[timeline.length - 1];
    if (prev && prev.assetName === assetName) {
      prev.durationMs += segDurationMs;
    } else {
      timeline.push({ assetName, durationMs: segDurationMs });
    }

    if (onProgress) {
      onProgress(Math.min(100, Math.round(((i + 1) / totalSteps) * 100)));
    }
  }

  return { outW, outH, bandY, bandH, assets, timeline };
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Packs original video bytes + subtitle PNG overlay bundle into a compact binary envelope:
 * [uint32le headerByteLen][UTF-8 JSON manifest][video bytes][png bytes...]
 */
export async function packExportBundle(
  videoBlob: Blob,
  bundle: SubtitleOverlayBundle
): Promise<Blob> {
  const videoBytes = new Uint8Array(await videoBlob.arrayBuffer());
  const manifest = {
    videoByteLength: videoBytes.byteLength,
    outW: bundle.outW,
    outH: bundle.outH,
    bandY: bundle.bandY,
    bandH: bundle.bandH,
    assets: bundle.assets.map((a) => ({ name: a.name, byteLength: a.bytes.byteLength })),
    timeline: bundle.timeline,
  };

  const headerBytes = new TextEncoder().encode(JSON.stringify(manifest));
  const lengthPrefix = new ArrayBuffer(4);
  new DataView(lengthPrefix).setUint32(0, headerBytes.byteLength, true);

  const parts: BlobPart[] = [
    new Uint8Array(lengthPrefix),
    headerBytes,
    videoBytes,
    ...bundle.assets.map((a) => {
      const copy = new Uint8Array(a.bytes.byteLength);
      copy.set(a.bytes);
      return copy;
    }),
  ];

  return new Blob(parts, { type: EXPORT_BUNDLE_CONTENT_TYPE });
}
