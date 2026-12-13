import type { ExportFormatId, ExportFormatSpec, ExportQuality } from '../types/studio';

export const EXPORT_FORMATS: ExportFormatSpec[] = [
  {
    id: 'mp4',
    label: 'MP4 (H.264)',
    extension: 'mp4',
    mimeType: 'video/mp4',
    codecLabel: 'H.264 · AAC',
    description: 'Máxima compatibilidad con redes sociales, macOS, Windows y móviles.',
  },
  {
    id: 'webm',
    label: 'WebM (VP9)',
    extension: 'webm',
    mimeType: 'video/webm',
    codecLabel: 'VP9 · Opus',
    description: 'Formato web ligero con alta nitidez para navegadores y documentación.',
  },
  {
    id: 'mov',
    label: 'MOV (QuickTime)',
    extension: 'mov',
    mimeType: 'video/quicktime',
    codecLabel: 'H.264 · AAC',
    description: 'Ideal para flujos de edición en Final Cut Pro, Premiere y macOS.',
  },
  {
    id: 'mkv',
    label: 'MKV (Matroska)',
    extension: 'mkv',
    mimeType: 'video/x-matroska',
    codecLabel: 'H.264 · AAC',
    description: 'Contenedor flexible de código abierto para archivo y streaming.',
  },
  {
    id: 'gif',
    label: 'GIF animado',
    extension: 'gif',
    mimeType: 'image/gif',
    codecLabel: 'Paleta adaptativa',
    description: 'Animación en bucle sin sonido lista para presentaciones, Notion o GitHub.',
  },
];

export const EXPORT_QUALITY_OPTIONS: Array<{
  id: ExportQuality;
  label: string;
  detail: string;
}> = [
  { id: 'high', label: 'Alta (Original)', detail: 'Máxima nitidez' },
  { id: 'medium', label: 'Media (720p)', detail: 'Equilibrada' },
  { id: 'compact', label: 'Compacta (480p)', detail: 'Archivo ligero' },
];

export function getExportFormatSpec(id: ExportFormatId): ExportFormatSpec {
  return EXPORT_FORMATS.find((item) => item.id === id) ?? EXPORT_FORMATS[0];
}

export function buildExportFilename(clipName: string, format: ExportFormatId | 'srt'): string {
  const ext = format === 'srt' ? 'srt' : getExportFormatSpec(format).extension;
  const sanitized = clipName
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  const base = sanitized || 'grabacion-enfoke';
  return `${base}.${ext}`;
}

export function pickSupportedRecorderMimeType(hasAudio = true): string {
  if (typeof MediaRecorder === 'undefined') {
    return 'video/webm';
  }
  const candidates = hasAudio
    ? [
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=h264,opus',
        'video/webm',
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4',
      ]
    : [
        'video/webm;codecs=vp8',
        'video/webm;codecs=vp9',
        'video/webm;codecs=h264',
        'video/webm',
        'video/mp4;codecs=avc1',
        'video/mp4',
      ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}
