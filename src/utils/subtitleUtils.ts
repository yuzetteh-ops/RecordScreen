import type {
  SubtitleAnimation,
  SubtitleCue,
  SubtitlePositionPreset,
  SubtitleStyleConfig,
} from '../types/studio';
import { clamp } from './maskGeometry';

export function createDefaultSubtitleStyle(): SubtitleStyleConfig {
  return {
    enabled: false,
    engine: 'web-speech',
    language: 'es-ES',
    showSampleOnStage: true,
    positionPreset: 'bottom',
    yPercent: 86,
    xAlign: 'center',
    maxWidthPercent: 80,
    maxLines: 2,
    fontFamily: 'Plus Jakarta Sans',
    fontSize: 44,
    fontWeight: 700,
    italic: false,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    useGradient: false,
    gradientStart: '#60A5FA',
    gradientEnd: '#F472B6',
    gradientAngle: 0,
    outlineEnabled: true,
    outlineColor: '#09090B',
    outlineWidth: 5,
    shadowEnabled: true,
    shadowColor: '#000000',
    shadowBlur: 10,
    shadowOffsetX: 0,
    shadowOffsetY: 4,
    effect3dEnabled: false,
    effect3dDepth: 4,
    effect3dColor: '#1D4ED8',
    glowEnabled: false,
    glowColor: '#3B82F6',
    glowBlur: 16,
    highlightMode: 'none',
    highlightColor: '#09090B',
    highlightOpacity: 0,
    highlightRadius: 10,
    highlightPadding: 14,
    animation: 'pop',
  };
}

export function applyPositionPreset(
  style: SubtitleStyleConfig,
  preset: SubtitlePositionPreset
): SubtitleStyleConfig {
  const yPercent = preset === 'top' ? 14 : preset === 'center' ? 50 : 86;
  return {
    ...style,
    positionPreset: preset,
    yPercent,
  };
}

export function getActiveSubtitleCues(
  cues: SubtitleCue[],
  timeMs: number
): SubtitleCue[] {
  return cues.filter((cue) => timeMs >= cue.startMs && timeMs <= cue.endMs && cue.text.trim().length > 0);
}

export function normalizeCueOrder(cues: SubtitleCue[]): SubtitleCue[] {
  return [...cues]
    .map((cue) => {
      const startMs = Math.max(0, Math.round(cue.startMs));
      const endMs = Math.max(startMs + 250, Math.round(cue.endMs));
      return {
        ...cue,
        startMs,
        endMs,
      };
    })
    .sort((a, b) => a.startMs - b.startMs);
}

export function splitCueAtMidpoint(cue: SubtitleCue): [SubtitleCue, SubtitleCue] {
  const trimmed = cue.text.trim();
  const words = trimmed.split(/\s+/);
  const midMs = Math.round((cue.startMs + cue.endMs) / 2);

  if (words.length <= 1) {
    return [
      { ...cue, endMs: Math.max(cue.startMs + 250, midMs) },
      {
        id: `${cue.id}-b-${Date.now()}`,
        startMs: Math.max(cue.startMs + 250, midMs),
        endMs: Math.max(cue.startMs + 500, cue.endMs),
        text: trimmed,
      },
    ];
  }

  const splitIdx = Math.ceil(words.length / 2);
  const firstText = words.slice(0, splitIdx).join(' ');
  const secondText = words.slice(splitIdx).join(' ');

  return [
    {
      ...cue,
      endMs: Math.max(cue.startMs + 250, midMs),
      text: firstText,
    },
    {
      id: `${cue.id}-b-${Date.now()}`,
      startMs: Math.max(cue.startMs + 250, midMs),
      endMs: Math.max(cue.startMs + 500, cue.endMs),
      text: secondText,
    },
  ];
}

export function wrapWordsIntoLines(
  words: string[],
  maxWidth: number,
  measureText: (txt: string) => number
): string[][] {
  if (words.length === 0) return [];
  const lines: string[][] = [];
  let currentLine: string[] = [];

  for (const word of words) {
    const candidate = [...currentLine, word].join(' ');
    if (currentLine.length > 0 && measureText(candidate) > maxWidth) {
      lines.push(currentLine);
      currentLine = [word];
    } else {
      currentLine.push(word);
    }
  }

  if (currentLine.length > 0) {
    lines.push(currentLine);
  }
  return lines;
}

/**
 * Splits wrapped subtitle lines into sequential pages with at most `maxLines` rows each.
 */
export function paginateLinesIntoPages(
  lines: string[][],
  maxLines: number
): string[][][] {
  if (lines.length === 0) return [];
  const cap = Math.max(1, Math.round(maxLines));
  const pages: string[][][] = [];
  for (let i = 0; i < lines.length; i += cap) {
    pages.push(lines.slice(i, i + cap));
  }
  return pages;
}

/**
 * Selects the active page of wrapped subtitle lines so the renderer never exceeds
 * `maxLines` rows while keeping every word reachable across playback `progress` (0..1).
 */
export function selectVisibleLinePage(
  lines: string[][],
  maxLines: number,
  progress: number,
  preferTail = false
): {
  lines: string[][];
  pageWordOffset: number;
  totalWords: number;
  pageIndex: number;
  pageCount: number;
} {
  const totalWords = lines.reduce((sum, l) => sum + l.length, 0);
  if (lines.length === 0) {
    return { lines: [], pageWordOffset: 0, totalWords: 0, pageIndex: 0, pageCount: 0 };
  }

  const cap = Math.max(1, Math.round(maxLines));
  if (lines.length <= cap) {
    return {
      lines,
      pageWordOffset: 0,
      totalWords,
      pageIndex: 0,
      pageCount: 1,
    };
  }

  if (preferTail) {
    const visible = lines.slice(-cap);
    const hiddenWordCount = totalWords - visible.reduce((sum, l) => sum + l.length, 0);
    return {
      lines: visible,
      pageWordOffset: hiddenWordCount,
      totalWords,
      pageIndex: 1,
      pageCount: 2,
    };
  }

  const pages = paginateLinesIntoPages(lines, cap);
  const clampedProgress = clamp(progress, 0, 1);
  const targetWord =
    clampedProgress >= 1 ? Math.max(0, totalWords - 1) : Math.floor(clampedProgress * totalWords);

  let cumulativeWords = 0;
  for (let p = 0; p < pages.length; p++) {
    const pageWordCount = pages[p].reduce((sum, l) => sum + l.length, 0);
    if (targetWord < cumulativeWords + pageWordCount || p === pages.length - 1) {
      return {
        lines: pages[p],
        pageWordOffset: cumulativeWords,
        totalWords,
        pageIndex: p,
        pageCount: pages.length,
      };
    }
    cumulativeWords += pageWordCount;
  }

  return {
    lines: pages[0],
    pageWordOffset: 0,
    totalWords,
    pageIndex: 0,
    pageCount: pages.length,
  };
}

export function computeCueProgress(cue: Pick<SubtitleCue, 'startMs' | 'endMs'>, timeMs: number): number {
  const duration = Math.max(100, cue.endMs - cue.startMs);
  return clamp((timeMs - cue.startMs) / duration, 0, 1);
}

export function computeAnimationState(
  animation: SubtitleAnimation,
  cue: Pick<SubtitleCue, 'startMs' | 'endMs'>,
  timeMs: number
): { alpha: number; scale: number; translateYRatio: number; progress: number } {
  const progress = computeCueProgress(cue, timeMs);
  const elapsedInCue = Math.max(0, timeMs - cue.startMs);

  switch (animation) {
    case 'fade-up': {
      const t = clamp(elapsedInCue / 220, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      return {
        alpha: eased,
        scale: 1,
        translateYRatio: (1 - eased) * 0.35,
        progress,
      };
    }
    case 'pop': {
      const t = clamp(elapsedInCue / 240, 0, 1);
      // Overshoot spring curve from 0.72 -> 1.06 -> 1.0
      const overshoot =
        t < 0.65
          ? 0.72 + (t / 0.65) * 0.34
          : 1.06 - ((t - 0.65) / 0.35) * 0.06;
      return {
        alpha: clamp(t * 2, 0, 1),
        scale: overshoot,
        translateYRatio: 0,
        progress,
      };
    }
    case 'typewriter':
    case 'karaoke':
    case 'wave':
    case 'none':
    default:
      return {
        alpha: 1,
        scale: 1,
        translateYRatio: 0,
        progress,
      };
  }
}

export function formatSubtitleTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const minutes = Math.floor(safe / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  const tenths = Math.floor((safe % 1000) / 100);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(minutes)}:${pad(seconds)}.${tenths}`;
}

export function parseSubtitleTimestamp(value: string): number | null {
  const trimmed = value.trim();
  const match = /^(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?$/.exec(trimmed);
  if (!match) {
    const asSec = Number(trimmed);
    if (!Number.isNaN(asSec) && asSec >= 0) {
      return Math.round(asSec * 1000);
    }
    return null;
  }
  const min = Number(match[1]);
  const sec = Number(match[2]);
  const fracStr = match[3] ?? '0';
  const fracMs =
    fracStr.length === 1
      ? Number(fracStr) * 100
      : fracStr.length === 2
        ? Number(fracStr) * 10
        : Number(fracStr.slice(0, 3));
  if (sec >= 60) return null;
  return min * 60000 + sec * 1000 + fracMs;
}

function formatSrtClock(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3600000);
  const m = Math.floor((safe % 3600000) / 60000);
  const s = Math.floor((safe % 60000) / 1000);
  const rem = safe % 1000;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s
    .toString()
    .padStart(2, '0')},${rem.toString().padStart(3, '0')}`;
}

export function exportCuesToSrt(cues: SubtitleCue[]): string {
  const ordered = normalizeCueOrder(cues).filter((c) => c.text.trim().length > 0);
  return ordered
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatSrtClock(cue.startMs)} --> ${formatSrtClock(cue.endMs)}\n${cue.text.trim()}`
    )
    .join('\n\n');
}
