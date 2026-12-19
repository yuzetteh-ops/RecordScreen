import type { SubtitleCue, SubtitleStyleConfig } from '../types/studio';
import { clamp } from './maskGeometry';
import {
  computeAnimationState,
  getActiveSubtitleCues,
  selectVisibleLinePage,
  wrapWordsIntoLines,
} from './subtitleUtils';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

function buildFontString(style: SubtitleStyleConfig, fontSizePx: number): string {
  const italicPrefix = style.italic ? 'italic ' : '';
  return `${italicPrefix}${style.fontWeight} ${fontSizePx}px "${style.fontFamily}", sans-serif`;
}

function measureWithLetterSpacing(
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

function drawTextWithLetterSpacing(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  letterSpacingPx: number,
  mode: 'fill' | 'stroke'
) {
  if (Math.abs(letterSpacingPx) < 0.05) {
    if (mode === 'stroke') {
      ctx.strokeText(text, x, y);
    } else {
      ctx.fillText(text, x, y);
    }
    return;
  }

  let cursorX = x;
  const savedAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  const totalW = measureWithLetterSpacing(ctx, text, letterSpacingPx);
  if (savedAlign === 'center') cursorX -= totalW / 2;
  else if (savedAlign === 'right') cursorX -= totalW;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (mode === 'stroke') {
      ctx.strokeText(ch, cursorX, y);
    } else {
      ctx.fillText(ch, cursorX, y);
    }
    cursorX += ctx.measureText(ch).width + letterSpacingPx;
  }
  ctx.textAlign = savedAlign;
}

function createGradientFill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  height: number,
  style: SubtitleStyleConfig
): CanvasGradient {
  const rad = (style.gradientAngle * Math.PI) / 180;
  const halfDiag = Math.max(width, height) * 0.55;
  const dx = Math.cos(rad) * halfDiag;
  const dy = Math.sin(rad) * halfDiag;
  const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  grad.addColorStop(0, style.gradientStart);
  grad.addColorStop(1, style.gradientEnd);
  return grad;
}

export function renderSingleCue(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  cue: SubtitleCue,
  style: SubtitleStyleConfig,
  timeMs: number,
  options?: { preferTailLines?: boolean }
): void {
  const rawText = cue.text.trim();
  if (!rawText) return;

  const scaleFactor = canvasHeight / 1080;
  const fontSize = Math.max(12, Math.round(style.fontSize * scaleFactor));
  const letterSpacing = style.letterSpacing * scaleFactor;
  const lineHeight = fontSize * 1.24;
  const maxBoxWidth = canvasWidth * clamp(style.maxWidthPercent / 100, 0.35, 0.96);

  const anim = computeAnimationState(style.animation, cue, timeMs);

  let displayText = style.uppercase ? rawText.toUpperCase() : rawText;
  if (style.animation === 'typewriter') {
    const visibleChars = Math.max(1, Math.ceil(displayText.length * anim.progress));
    displayText = displayText.slice(0, visibleChars);
  }

  const words = displayText.split(/\s+/).filter(Boolean);
  if (words.length === 0) return;

  ctx.save();
  ctx.font = buildFontString(style, fontSize);
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const measureFn = (txt: string) => measureWithLetterSpacing(ctx, txt, letterSpacing);
  const allLines = wrapWordsIntoLines(words, maxBoxWidth, measureFn);
  if (allLines.length === 0) {
    ctx.restore();
    return;
  }

  const maxLines = clamp(Math.round(style.maxLines ?? 2), 1, 5);
  const preferTail = Boolean(options?.preferTailLines) || style.animation === 'typewriter';
  const page = selectVisibleLinePage(allLines, maxLines, anim.progress, preferTail);
  const lines = page.lines;
  if (lines.length === 0) {
    ctx.restore();
    return;
  }

  const lineWidths = lines.map((lineWords) => measureFn(lineWords.join(' ')));
  const blockWidth = Math.max(...lineWidths);
  const blockHeight = lines.length * lineHeight;

  const padX = style.highlightPadding * 1.35 * scaleFactor;
  const padY = style.highlightPadding * 0.85 * scaleFactor;

  const marginX = canvasWidth * 0.05;
  let centerX = canvasWidth / 2;
  if (style.xAlign === 'left') {
    centerX = marginX + blockWidth / 2 + padX;
  } else if (style.xAlign === 'right') {
    centerX = canvasWidth - marginX - blockWidth / 2 - padX;
  }

  const anchorY =
    clamp(style.yPercent / 100, 0.06, 0.94) * canvasHeight +
    anim.translateYRatio * fontSize;

  ctx.globalAlpha = clamp(anim.alpha, 0, 1);

  // Apply scale transform around subtitle anchor
  ctx.translate(centerX, anchorY);
  ctx.scale(anim.scale, anim.scale);

  const topY = -blockHeight / 2 + lineHeight / 2;
  const bgOpacity = clamp(style.highlightOpacity, 0, 1);

  // 1. Highlight Box (behind whole subtitle block)
  if (style.highlightMode === 'box' && bgOpacity > 0.001) {
    const bx = -blockWidth / 2 - padX;
    const by = -blockHeight / 2 - padY;
    const bw = blockWidth + padX * 2;
    const bh = blockHeight + padY * 2;
    const radius = Math.min(style.highlightRadius * scaleFactor, Math.min(bw, bh) / 2);

    ctx.save();
    ctx.fillStyle = hexToRgba(style.highlightColor, bgOpacity);
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, radius);
    ctx.fill();
    ctx.restore();
  }

  // Track global word index for karaoke & wave animations across paginated pages
  const totalWords = page.totalWords;
  const activeWordFloat = anim.progress * totalWords;
  const activeWordIdx = Math.min(totalWords - 1, Math.floor(activeWordFloat));
  let globalWordIndex = page.pageWordOffset;

  const spaceWidth = measureFn(' ');

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineWords = lines[lineIdx];
    const lineW = lineWidths[lineIdx];
    const lineY = topY + lineIdx * lineHeight;

    let cursorX = -lineW / 2;
    if (style.xAlign === 'left') cursorX = -blockWidth / 2;
    else if (style.xAlign === 'right') cursorX = blockWidth / 2 - lineW;

    for (let wIdx = 0; wIdx < lineWords.length; wIdx++) {
      const word = lineWords[wIdx];
      const wordW = measureFn(word);
      const wordCenterX = cursorX + wordW / 2;

      let wordOffsetY = 0;
      if (style.animation === 'wave') {
        const phase = timeMs / 170 - globalWordIndex * 0.65;
        wordOffsetY = Math.sin(phase) * fontSize * 0.14;
      }

      const isActiveWord =
        style.animation === 'karaoke' && globalWordIndex === activeWordIdx;
      const isSpokenWord =
        style.animation === 'karaoke' && globalWordIndex <= activeWordIdx;

      const drawY = lineY + wordOffsetY;

      // 1b. Word Pill Highlight (per-word background)
      if (
        style.highlightMode === 'word-pill' &&
        bgOpacity > 0.001 &&
        (style.animation !== 'karaoke' || isActiveWord)
      ) {
        const pillPadX = Math.max(5, style.highlightPadding * 0.65 * scaleFactor);
        const pillPadY = Math.max(3, style.highlightPadding * 0.35 * scaleFactor);
        const rx = wordCenterX - wordW / 2 - pillPadX;
        const ry = drawY - fontSize * 0.56 - pillPadY;
        const rw = wordW + pillPadX * 2;
        const rh = fontSize * 1.12 + pillPadY * 2;
        const rr = Math.min(style.highlightRadius * scaleFactor, Math.min(rw, rh) / 2);

        ctx.save();
        ctx.fillStyle = hexToRgba(style.highlightColor, bgOpacity);
        ctx.beginPath();
        ctx.roundRect(rx, ry, rw, rh, rr);
        ctx.fill();
        ctx.restore();
      }

      ctx.textAlign = 'center';

      // 2. 3D Extrusion layers (back-to-front)
      if (style.effect3dEnabled && style.effect3dDepth > 0) {
        const steps = Math.max(1, Math.round(style.effect3dDepth));
        const stepPx = Math.max(0.8, 1.4 * scaleFactor);
        ctx.save();
        ctx.fillStyle = style.effect3dColor;
        for (let d = steps; d >= 1; d--) {
          drawTextWithLetterSpacing(
            ctx,
            word,
            wordCenterX + d * stepPx * 0.75,
            drawY + d * stepPx,
            letterSpacing,
            'fill'
          );
        }
        ctx.restore();
      }

      // 3. Glow & Drop Shadow (fast multi-pass software-safe rendering without expensive shadowBlur)
      ctx.save();
      if (style.glowEnabled) {
        const glowSpread = Math.max(2, style.glowBlur * scaleFactor);
        ctx.strokeStyle = hexToRgba(style.glowColor, 0.24);
        ctx.lineWidth = glowSpread * 1.15;
        drawTextWithLetterSpacing(ctx, word, wordCenterX, drawY, letterSpacing, 'stroke');
        ctx.strokeStyle = hexToRgba(style.glowColor, 0.42);
        ctx.lineWidth = glowSpread * 0.55;
        drawTextWithLetterSpacing(ctx, word, wordCenterX, drawY, letterSpacing, 'stroke');
      } else if (style.shadowEnabled) {
        const sx = style.shadowOffsetX * scaleFactor;
        const sy = style.shadowOffsetY * scaleFactor;
        const soft = clamp(style.shadowBlur, 0, 24) * scaleFactor * 0.35;
        ctx.fillStyle = hexToRgba(style.shadowColor, 0.55);
        drawTextWithLetterSpacing(
          ctx,
          word,
          wordCenterX + sx,
          drawY + sy + soft * 0.4,
          letterSpacing,
          'fill'
        );
        if (soft > 0.8) {
          ctx.strokeStyle = hexToRgba(style.shadowColor, 0.28);
          ctx.lineWidth = Math.max(1, soft);
          drawTextWithLetterSpacing(
            ctx,
            word,
            wordCenterX + sx,
            drawY + sy,
            letterSpacing,
            'stroke'
          );
        }
      }

      // 4. Outline (stroke)
      if (style.outlineEnabled && style.outlineWidth > 0) {
        ctx.strokeStyle = style.outlineColor;
        ctx.lineWidth = Math.max(1, style.outlineWidth * scaleFactor * 1.6);
        drawTextWithLetterSpacing(ctx, word, wordCenterX, drawY, letterSpacing, 'stroke');
      }

      // 5. Fill (solid color, gradient, or karaoke highlight)
      if (style.animation === 'karaoke' && isActiveWord) {
        ctx.fillStyle = style.useGradient ? style.gradientEnd : '#FACC15';
      } else if (style.animation === 'karaoke' && !isSpokenWord) {
        ctx.fillStyle = hexToRgba(style.textColor, 0.72);
      } else if (style.useGradient) {
        ctx.fillStyle = createGradientFill(
          ctx,
          0,
          0,
          blockWidth,
          blockHeight,
          style
        );
      } else {
        ctx.fillStyle = style.textColor;
      }

      drawTextWithLetterSpacing(ctx, word, wordCenterX, drawY, letterSpacing, 'fill');
      ctx.restore();

      cursorX += wordW + spaceWidth;
      globalWordIndex++;
    }
  }

  ctx.restore();
}

/**
 * Renders active subtitle cues at `timeMs` onto the target Canvas 2D context.
 */
export function renderSubtitlesOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cues: SubtitleCue[],
  style: SubtitleStyleConfig,
  timeMs: number
): void {
  const active = getActiveSubtitleCues(cues, timeMs);
  for (const cue of active) {
    renderSingleCue(ctx, width, height, cue, style, timeMs);
  }
}

/**
 * Renders live preview subtitle on the capture stage (either dictated text during recording
 * or an animated sample phrase while configuring subtitle styles).
 */
export function renderStageSubtitlePreview(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  style: SubtitleStyleConfig,
  liveText: string,
  timeMs: number,
  isRecording: boolean
): void {
  if (!style.enabled) return;

  const trimmed = liveText.trim();
  const sampleText =
    trimmed ||
    (!isRecording && style.showSampleOnStage
      ? 'Así lucirán tus subtítulos en pantalla'
      : '');

  if (!sampleText) return;

  // Cycle a 2.8s loop when showing the idle style sample so animations (karaoke/wave/pop) are visible live
  const loopMs = trimmed ? timeMs : timeMs % 2800;
  const syntheticCue: SubtitleCue = {
    id: 'preview',
    startMs: trimmed ? Math.max(0, timeMs - 600) : 0,
    endMs: trimmed ? timeMs + 3000 : 2800,
    text: sampleText,
  };

  renderSingleCue(ctx, width, height, syntheticCue, style, loopMs, {
    preferTailLines: Boolean(trimmed),
  });
}
