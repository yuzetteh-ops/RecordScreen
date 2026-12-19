import {
  ArrowLeft,
  Captions,
  CheckCircle2,
  Download,
  FileText,
  Film,
  Loader2,
  Palette,
  Play,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExportFormatId, ExportQuality, RecordedClip, SubtitleCue } from '../types/studio';
import { exportVideoInBrowser } from '../utils/clientExporter';
import {
  EXPORT_FORMATS,
  EXPORT_QUALITY_OPTIONS,
  buildExportFilename,
} from '../utils/exportFormats';
import { transcribeBlobWithLocalWhisper } from '../utils/localWhisper';
import { formatBytes, formatDuration } from '../utils/maskGeometry';
import { renderSubtitlesOnCanvas } from '../utils/subtitleRenderer';
import {
  exportCuesToSrt,
  formatSubtitleTimestamp,
  normalizeCueOrder,
  parseSubtitleTimestamp,
  splitCueAtMidpoint,
} from '../utils/subtitleUtils';
import {
  EXPORT_BUNDLE_CONTENT_TYPE,
  buildSubtitleOverlayBundle,
  packExportBundle,
  type SubtitleOverlayBundle,
} from '../utils/subtitleOverlayExport';
import { SubtitleStyleControls } from './SubtitleStyleControls';

interface ExportLibraryViewProps {
  clips: RecordedClip[];
  selectedClipId: string | null;
  onSelectClip: (id: string) => void;
  onDeleteClip: (id: string) => void;
  onUpdateClip: (id: string, patch: Partial<RecordedClip>) => void;
  onBackToStudio: () => void;
  pendingWhisperClipId?: string | null;
  onClearPendingWhisper?: () => void;
}

function CueTimestampInput({
  valueMs,
  ariaLabel,
  onCommitMs,
}: {
  valueMs: number;
  ariaLabel: string;
  onCommitMs: (ms: number) => void;
}) {
  const [draft, setDraft] = useState(() => formatSubtitleTimestamp(valueMs));

  useEffect(() => {
    setDraft(formatSubtitleTimestamp(valueMs));
  }, [valueMs]);

  const commit = () => {
    const parsed = parseSubtitleTimestamp(draft);
    if (parsed !== null) {
      onCommitMs(parsed);
      setDraft(formatSubtitleTimestamp(parsed));
    } else {
      setDraft(formatSubtitleTimestamp(valueMs));
    }
  };

  return (
    <input
      type="text"
      aria-label={ariaLabel}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      className="w-20 px-2 py-1 rounded bg-[#0D0E12] border border-zinc-800 focus:border-blue-500 text-xs font-mono tabular-nums text-zinc-200 text-center focus:outline-none"
    />
  );
}

export function ExportLibraryView({
  clips,
  selectedClipId,
  onSelectClip,
  onDeleteClip,
  onUpdateClip,
  onBackToStudio,
  pendingWhisperClipId = null,
  onClearPendingWhisper,
}: ExportLibraryViewProps) {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormatId>('mp4');
  const [selectedQuality, setSelectedQuality] = useState<ExportQuality>('high');
  const [burnSubtitles, setBurnSubtitles] = useState(true);
  const [libraryTab, setLibraryTab] = useState<'subtitles' | 'styles' | 'clips'>('subtitles');

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportStageLabel, setExportStageLabel] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [isTranscribingWhisper, setIsTranscribingWhisper] = useState(false);
  const [whisperStatus, setWhisperStatus] = useState<string | null>(null);
  const [whisperError, setWhisperError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeClip = clips.find((c) => c.id === selectedClipId) ?? clips[0] ?? null;

  const drawSubtitleOverlay = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    const video = videoRef.current;
    if (!canvas || !activeClip) return;

    const rawW = video?.videoWidth || activeClip.width || 1280;
    const rawH = video?.videoHeight || activeClip.height || 720;
    const downscale = rawW > 1280 ? 1280 / rawW : 1;
    const targetW = Math.max(2, Math.round(rawW * downscale));
    const targetH = Math.max(2, Math.round(rawH * downscale));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!burnSubtitles || activeClip.subtitles.length === 0) return;

    const currentMs = (video?.currentTime ?? 0) * 1000;
    renderSubtitlesOnCanvas(
      ctx,
      canvas.width,
      canvas.height,
      activeClip.subtitles,
      activeClip.subtitleStyle,
      currentMs
    );
  }, [activeClip, burnSubtitles]);

  // Keep canvas subtitle overlay synced with video playback & style/cue edits
  useEffect(() => {
    drawSubtitleOverlay();
    const video = videoRef.current;
    if (!video) return;

    let rafId = 0;
    const tick = () => {
      drawSubtitleOverlay();
      if (!video.paused && !video.ended) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const onPlay = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(tick);
    };
    const onPauseOrSeek = () => {
      cancelAnimationFrame(rafId);
      drawSubtitleOverlay();
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPauseOrSeek);
    video.addEventListener('ended', onPauseOrSeek);
    video.addEventListener('seeked', onPauseOrSeek);
    video.addEventListener('timeupdate', onPauseOrSeek);
    video.addEventListener('loadedmetadata', onPauseOrSeek);

    if (!video.paused && !video.ended) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(rafId);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPauseOrSeek);
      video.removeEventListener('ended', onPauseOrSeek);
      video.removeEventListener('seeked', onPauseOrSeek);
      video.removeEventListener('timeupdate', onPauseOrSeek);
      video.removeEventListener('loadedmetadata', onPauseOrSeek);
    };
  }, [drawSubtitleOverlay]);

  const handleRunWhisper = useCallback(
    async (clip: RecordedClip) => {
      if (isTranscribingWhisper) return;
      setIsTranscribingWhisper(true);
      setWhisperError(null);
      setWhisperStatus('Preparando audio para IA local (Whisper)...');

      try {
        const cues = await transcribeBlobWithLocalWhisper(
          clip.blob,
          clip.subtitleStyle.language,
          clip.durationMs,
          (msg) => setWhisperStatus(msg)
        );
        if (cues.length === 0) {
          setWhisperStatus('No se detectó voz hablada en el audio de esta grabación.');
        } else {
          onUpdateClip(clip.id, { subtitles: normalizeCueOrder(cues) });
          setWhisperStatus(`Se transcribieron ${cues.length} bloques de subtítulos localmente.`);
          setBurnSubtitles(true);
        }
      } catch (err) {
        setWhisperError(
          err instanceof Error
            ? err.message
            : 'No se pudo transcribir el audio con Whisper local.'
        );
        setWhisperStatus(null);
      } finally {
        setIsTranscribingWhisper(false);
      }
    },
    [isTranscribingWhisper, onUpdateClip]
  );

  // Auto-trigger Whisper if the user configured local-whisper before stopping recording
  useEffect(() => {
    if (!pendingWhisperClipId || !activeClip || activeClip.id !== pendingWhisperClipId) return;
    onClearPendingWhisper?.();
    void handleRunWhisper(activeClip);
  }, [pendingWhisperClipId, activeClip, onClearPendingWhisper, handleRunWhisper]);

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleDirectDownload = () => {
    if (!activeClip) return;
    const ext = activeClip.mimeType.includes('mp4') ? 'mp4' : 'webm';
    const filename = buildExportFilename(activeClip.name, ext);
    triggerDownload(activeClip.blob, filename);
    setExportStatus(`Descargado como ${filename}`);
    setExportError(null);
  };

  const handleExportFormat = async () => {
    if (!activeClip || isExporting) return;

    const shouldBurn = burnSubtitles && activeClip.subtitles.length > 0;

    // Fast path: only bypass processing when NO subtitle burn-in is needed and source is already high-quality WebM
    if (
      !shouldBurn &&
      selectedFormat === 'webm' &&
      selectedQuality === 'high' &&
      activeClip.mimeType.includes('webm')
    ) {
      const filename = buildExportFilename(activeClip.name, 'webm');
      triggerDownload(activeClip.blob, filename);
      setExportStatus(`Exportado correctamente como ${filename}`);
      setExportError(null);
      return;
    }

    setIsExporting(true);
    setExportProgress(null);
    setExportStageLabel(null);
    setExportError(null);
    setExportStatus(null);

    try {
      const sourceBlob = activeClip.blob;
      const inputExt = activeClip.mimeType.includes('mp4') ? 'mp4' : 'webm';
      let overlayBundle: SubtitleOverlayBundle | null = null;

      if (shouldBurn) {
        setExportStageLabel('Preparando subtítulos');
        setExportProgress(1);
        const videoDurationMs =
          videoRef.current &&
          Number.isFinite(videoRef.current.duration) &&
          videoRef.current.duration > 0
            ? Math.round(videoRef.current.duration * 1000)
            : activeClip.durationMs;

        overlayBundle = await buildSubtitleOverlayBundle(
          activeClip.subtitles,
          activeClip.subtitleStyle,
          videoRef.current?.videoWidth || activeClip.width,
          videoRef.current?.videoHeight || activeClip.height,
          selectedQuality,
          videoDurationMs,
          (pct) => setExportProgress(pct)
        );
      }

      setExportStageLabel(`Exportando a ${selectedFormat.toUpperCase()}`);
      setExportProgress(null);

      let exportedBlob: Blob | null = null;

      // Try server-side FFmpeg when backend is available (dev/Node server);
      // otherwise run single-pass client-side FFmpeg WebAssembly for static hosts like GitHub Pages.
      let backendAvailable = false;
      try {
        const health = await fetch('./api/health');
        const ctype = health.headers.get('content-type') || '';
        backendAvailable = health.ok && ctype.includes('application/json');
      } catch {
        backendAvailable = false;
      }

      if (backendAvailable) {
        const payload = overlayBundle
          ? await packExportBundle(sourceBlob, overlayBundle)
          : sourceBlob;
        const response = await fetch(
          `./api/export?format=${encodeURIComponent(selectedFormat)}&quality=${encodeURIComponent(
            selectedQuality
          )}&inputExt=${encodeURIComponent(inputExt)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': overlayBundle
                ? EXPORT_BUNDLE_CONTENT_TYPE
                : 'application/octet-stream',
            },
            body: payload,
          }
        );

        if (!response.ok) {
          const errBody = await response.json().catch(() => ({}));
          throw new Error(errBody.error || 'Error al convertir el video.');
        }

        exportedBlob = await response.blob();
      } else {
        setExportProgress(1);
        exportedBlob = await exportVideoInBrowser(
          sourceBlob,
          inputExt,
          selectedFormat,
          selectedQuality,
          (pct) => setExportProgress(pct),
          overlayBundle
        );
      }

      const filename = buildExportFilename(activeClip.name, selectedFormat);
      triggerDownload(exportedBlob, filename);
      setExportStatus(
        `Video exportado (${formatBytes(exportedBlob.size)}) como ${filename}`
      );
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar la exportación del video.'
      );
    } finally {
      setIsExporting(false);
      setExportProgress(null);
      setExportStageLabel(null);
    }
  };

  if (!activeClip) {
    return (
      <section className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <div className="w-12 h-12 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-400 mb-4">
          <Film className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-semibold text-zinc-100 mb-1.5">
          Aún no hay grabaciones en esta sesión
        </h2>
        <p className="text-sm text-zinc-400 max-w-md mb-5">
          Inicia una grabación desde el estudio de captura para previsualizar el resultado, editar los subtítulos y exportarlo a MP4, WebM, MOV, MKV o GIF.
        </p>
        <button
          type="button"
          onClick={onBackToStudio}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Volver al estudio</span>
        </button>
      </section>
    );
  }

  const updateCues = (nextCues: SubtitleCue[]) => {
    onUpdateClip(activeClip.id, { subtitles: nextCues });
  };

  const handleAddCueAtCurrentTime = () => {
    const curMs = Math.round((videoRef.current?.currentTime ?? 0) * 1000);
    const maxMs = Math.max(curMs + 2500, activeClip.durationMs);
    const newCue: SubtitleCue = {
      id: `cue-manual-${Date.now()}`,
      startMs: curMs,
      endMs: Math.min(maxMs, curMs + 2500),
      text: 'Nuevo subtítulo',
    };
    updateCues(normalizeCueOrder([...activeClip.subtitles, newCue]));
    setBurnSubtitles(true);
    setLibraryTab('subtitles');
  };

  const handleDownloadSrt = () => {
    const srtContent = exportCuesToSrt(activeClip.subtitles);
    if (!srtContent) return;
    const blob = new Blob([srtContent], { type: 'text/plain;charset=utf-8' });
    const filename = buildExportFilename(activeClip.name, 'srt');
    triggerDownload(blob, filename);
  };

  return (
    <section
      aria-label="Biblioteca y exportación de video"
      className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
    >
      {/* Left: Video Player + Synchronized Subtitle Overlay + Subtitle Editor / Clips */}
      <div className="flex-1 min-w-0 p-6 flex flex-col gap-5 overflow-y-auto">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-zinc-100">{activeClip.name}</h1>
            <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5">
              {formatDuration(activeClip.durationMs)} · {activeClip.width}×{activeClip.height} ·{' '}
              {formatBytes(activeClip.sizeBytes)} ·{' '}
              {activeClip.captureMode === 'custom'
                ? 'Área personalizada'
                : activeClip.captureMode === 'window'
                  ? 'Ventana'
                  : 'Pantalla'}
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToStudio}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Nueva grabación</span>
          </button>
        </div>

        {/* Video player with live Canvas 2D subtitle preview overlay */}
        <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-zinc-800 bg-black shrink-0">
          <video
            ref={videoRef}
            key={activeClip.id}
            src={activeClip.sizeBytes > 0 ? activeClip.url : undefined}
            controls
            playsInline
            data-testid="clip-preview-player"
            className="w-full h-full object-contain"
          />
          <canvas
            ref={overlayCanvasRef}
            data-testid="clip-subtitle-overlay"
            className="absolute inset-0 w-full h-full object-contain pointer-events-none"
          />
        </div>

        {/* Tabbed panel: Subtitle Editor / Style & Effects / Recorded Clips */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 pb-2.5">
            <div role="tablist" aria-label="Herramientas del clip" className="flex items-center gap-1.5">
              <button
                type="button"
                role="tab"
                aria-selected={libraryTab === 'subtitles'}
                data-testid="library-tab-subtitles"
                onClick={() => setLibraryTab('subtitles')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  libraryTab === 'subtitles'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Captions className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Subtítulos ({activeClip.subtitles.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={libraryTab === 'styles'}
                data-testid="library-tab-styles"
                onClick={() => setLibraryTab('styles')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  libraryTab === 'styles'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Palette className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Estilo y efectos</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={libraryTab === 'clips'}
                data-testid="library-tab-clips"
                onClick={() => setLibraryTab('clips')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  libraryTab === 'clips'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Film className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Grabaciones ({clips.length})</span>
              </button>
            </div>

            {libraryTab === 'subtitles' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="add-subtitle-cue-button"
                  onClick={handleAddCueAtCurrentTime}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-100 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Añadir en tiempo actual</span>
                </button>
                <button
                  type="button"
                  data-testid="run-whisper-button"
                  disabled={isTranscribingWhisper}
                  onClick={() => handleRunWhisper(activeClip)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 disabled:opacity-60 text-xs font-medium text-blue-200 transition-colors cursor-pointer"
                >
                  {isTranscribingWhisper ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {isTranscribingWhisper ? 'Transcribiendo...' : 'Transcribir con IA local (Whisper)'}
                  </span>
                </button>
                {activeClip.subtitles.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDownloadSrt}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#14161B] hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-300 transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>.SRT</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {whisperStatus && (
            <div
              role="status"
              className="px-3 py-2 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-200 text-xs"
            >
              {whisperStatus}
            </div>
          )}

          {whisperError && (
            <div
              role="alert"
              className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs"
            >
              {whisperError}
            </div>
          )}

          {libraryTab === 'subtitles' && (
            <div className="flex flex-col gap-2">
              {activeClip.subtitles.length === 0 ? (
                <div className="p-6 rounded-xl border border-zinc-800 bg-[#14161B] text-center flex flex-col items-center gap-2">
                  <p className="text-sm text-zinc-300 font-medium">
                    No hay subtítulos capturados para este video aún
                  </p>
                  <p className="text-xs text-zinc-400 max-w-md">
                    Puedes transcribir el audio localmente en tu navegador con IA local (Whisper) sin APIs externas, o añadir subtítulos manualmente en el punto exacto del video.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden bg-[#14161B]">
                  {activeClip.subtitles.map((cue, index) => (
                    <div
                      key={cue.id}
                      data-testid={`subtitle-cue-row-${index}`}
                      className="p-3 flex flex-col sm:flex-row sm:items-center gap-2.5"
                    >
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          title="Ir a este momento del video"
                          aria-label={`Reproducir desde ${formatSubtitleTimestamp(cue.startMs)}`}
                          onClick={() => {
                            if (videoRef.current) {
                              videoRef.current.currentTime = cue.startMs / 1000;
                              drawSubtitleOverlay();
                            }
                          }}
                          className="p-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                        >
                          <Play className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <CueTimestampInput
                          valueMs={cue.startMs}
                          ariaLabel={`Inicio del subtítulo ${index + 1}`}
                          onCommitMs={(ms) => {
                            const updated = activeClip.subtitles.map((c) =>
                              c.id === cue.id
                                ? { ...c, startMs: ms, endMs: Math.max(ms + 250, c.endMs) }
                                : c
                            );
                            updateCues(normalizeCueOrder(updated));
                          }}
                        />
                        <span className="text-zinc-500 text-xs">→</span>
                        <CueTimestampInput
                          valueMs={cue.endMs}
                          ariaLabel={`Fin del subtítulo ${index + 1}`}
                          onCommitMs={(ms) => {
                            const updated = activeClip.subtitles.map((c) =>
                              c.id === cue.id
                                ? { ...c, endMs: Math.max(c.startMs + 250, ms) }
                                : c
                            );
                            updateCues(normalizeCueOrder(updated));
                          }}
                        />
                      </div>

                      <input
                        type="text"
                        aria-label={`Texto del subtítulo ${index + 1}`}
                        data-testid={`subtitle-cue-text-${index}`}
                        value={cue.text}
                        onChange={(e) => {
                          const nextText = e.target.value;
                          updateCues(
                            activeClip.subtitles.map((c) =>
                              c.id === cue.id ? { ...c, text: nextText } : c
                            )
                          );
                        }}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-zinc-800 focus:border-blue-500 text-xs text-zinc-100 focus:outline-none"
                      />

                      <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          title="Dividir bloque en dos"
                          aria-label={`Dividir subtítulo ${index + 1}`}
                          onClick={() => {
                            const [first, second] = splitCueAtMidpoint(cue);
                            const next = activeClip.subtitles.flatMap((c) =>
                              c.id === cue.id ? [first, second] : [c]
                            );
                            updateCues(normalizeCueOrder(next));
                          }}
                          className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
                        >
                          <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          title="Eliminar subtítulo"
                          aria-label={`Eliminar subtítulo ${index + 1}`}
                          onClick={() =>
                            updateCues(activeClip.subtitles.filter((c) => c.id !== cue.id))
                          }
                          className="p-1.5 rounded-md text-zinc-400 hover:text-red-400 hover:bg-zinc-800 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {libraryTab === 'styles' && (
            <div className="p-4 rounded-xl border border-zinc-800 bg-[#14161B]">
              <SubtitleStyleControls
                mode="library"
                style={activeClip.subtitleStyle}
                onChange={(nextStyle) =>
                  onUpdateClip(activeClip.id, { subtitleStyle: nextStyle })
                }
              />
            </div>
          )}

          {libraryTab === 'clips' && (
            <div className="divide-y divide-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden bg-[#14161B]">
              {clips.map((clip) => {
                const selected = clip.id === activeClip.id;
                return (
                  <div
                    key={clip.id}
                    className={`flex items-center justify-between gap-3 px-4 py-2.5 transition-colors ${
                      selected ? 'bg-blue-600/10' : 'hover:bg-zinc-900/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectClip(clip.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="text-sm font-medium text-zinc-100 truncate">
                        {clip.name}
                      </div>
                      <div className="text-xs text-zinc-400 font-mono tabular-nums">
                        {formatDuration(clip.durationMs)} · {clip.width}×{clip.height} ·{' '}
                        {formatBytes(clip.sizeBytes)} · {clip.subtitles.length} subtítulos
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-label={`Eliminar ${clip.name}`}
                      onClick={() => onDeleteClip(clip.id)}
                      className="p-1.5 rounded-md text-zinc-400 hover:text-red-400 hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right: Multi-Format Export Dock */}
      <aside className="w-full lg:w-[380px] shrink-0 border-t lg:border-t-0 lg:border-l border-zinc-800/90 bg-[#111217] p-6 flex flex-col gap-5 overflow-y-auto">
        <div>
          <h2 className="text-base font-semibold text-zinc-100">Exportar video</h2>
          <p className="text-xs text-zinc-400 mt-1">
            Los subtítulos editados se incrustan directamente en el archivo final únicamente al exportar.
          </p>
        </div>

        {/* Burn subtitles toggle */}
        <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#16181F] border border-zinc-800">
          <div className="min-w-0">
            <div className="text-xs font-medium text-zinc-200">
              Incrustar subtítulos al exportar
            </div>
            <div className="text-[11px] text-zinc-400 truncate">
              {activeClip.subtitles.length > 0
                ? `${activeClip.subtitles.length} bloques listos para renderizar`
                : 'Añade o transcribe subtítulos primero'}
            </div>
          </div>
          <button
            type="button"
            data-testid="toggle-burn-subtitles"
            onClick={() => setBurnSubtitles((v) => !v)}
            className={`px-2.5 py-1 rounded text-xs font-medium shrink-0 transition-colors cursor-pointer ${
              burnSubtitles
                ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                : 'bg-zinc-800 text-zinc-400'
            }`}
          >
            {burnSubtitles ? 'Activado' : 'Omitir'}
          </button>
        </div>

        {/* Format options */}
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Formato de salida">
          {EXPORT_FORMATS.map((fmt) => {
            const active = selectedFormat === fmt.id;
            return (
              <button
                key={fmt.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setSelectedFormat(fmt.id)}
                className={`text-left px-3.5 py-3 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-600/15 border-blue-500 text-zinc-100'
                    : 'bg-[#16181F] border-zinc-800 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{fmt.label}</span>
                  <span className="text-[11px] font-mono text-zinc-400">{fmt.codecLabel}</span>
                </div>
                <p className="text-xs text-zinc-400 mt-1">{fmt.description}</p>
              </button>
            );
          })}
        </div>

        {/* Quality selector */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-zinc-300">Calidad de exportación</span>
          <div className="grid grid-cols-3 gap-1.5">
            {EXPORT_QUALITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedQuality(opt.id)}
                className={`px-2 py-2 rounded-lg border text-center transition-colors cursor-pointer ${
                  selectedQuality === opt.id
                    ? 'bg-blue-600/15 border-blue-500 text-blue-200'
                    : 'bg-[#16181F] border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <div className="text-xs font-medium">{opt.label.split(' ')[0]}</div>
                <div className="text-[10px] text-zinc-400 truncate">{opt.detail}</div>
              </button>
            ))}
          </div>
        </div>

        {exportStatus && (
          <div
            role="status"
            data-testid="export-success-banner"
            className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{exportStatus}</span>
          </div>
        )}

        {exportError && (
          <div
            role="alert"
            className="px-3 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs"
          >
            {exportError}
          </div>
        )}

        <div className="flex flex-col gap-2.5 mt-auto pt-2">
          <button
            type="button"
            onClick={handleExportFormat}
            disabled={isExporting}
            data-testid="export-video-button"
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>
                  {exportStageLabel || `Convirtiendo a ${selectedFormat.toUpperCase()}`}
                  {exportProgress !== null ? ` (${exportProgress}%)...` : '...'}
                </span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Exportar a {selectedFormat.toUpperCase()}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDirectDownload}
            disabled={isExporting}
            className="w-full px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium transition-colors cursor-pointer"
          >
            Descarga directa sin subtítulos (original)
          </button>
        </div>
      </aside>
    </section>
  );
}
