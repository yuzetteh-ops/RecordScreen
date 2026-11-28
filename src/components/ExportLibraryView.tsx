import { ArrowLeft, CheckCircle2, Download, Film, Loader2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ExportFormatId, ExportQuality, RecordedClip } from '../types/studio';
import {
  EXPORT_FORMATS,
  EXPORT_QUALITY_OPTIONS,
  buildExportFilename,
} from '../utils/exportFormats';
import { formatBytes, formatDuration } from '../utils/maskGeometry';
import { exportVideoInBrowser } from '../utils/clientExporter';

interface ExportLibraryViewProps {
  clips: RecordedClip[];
  selectedClipId: string | null;
  onSelectClip: (id: string) => void;
  onDeleteClip: (id: string) => void;
  onBackToStudio: () => void;
}

export function ExportLibraryView({
  clips,
  selectedClipId,
  onSelectClip,
  onDeleteClip,
  onBackToStudio,
}: ExportLibraryViewProps) {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormatId>('mp4');
  const [selectedQuality, setSelectedQuality] = useState<ExportQuality>('high');
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const activeClip = clips.find((c) => c.id === selectedClipId) ?? clips[0] ?? null;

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

    // Fast path: if user selected WebM at original high quality and source is already WebM
    if (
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
    setExportError(null);
    setExportStatus(null);

    try {
      const inputExt = activeClip.mimeType.includes('mp4') ? 'mp4' : 'webm';
      let exportedBlob: Blob | null = null;

      // Try server-side FFmpeg when backend is available (dev/Node server);
      // otherwise run client-side FFmpeg WebAssembly for static hosts like GitHub Pages.
      let backendAvailable = false;
      try {
        const health = await fetch('./api/health');
        const ctype = health.headers.get('content-type') || '';
        backendAvailable = health.ok && ctype.includes('application/json');
      } catch {
        backendAvailable = false;
      }

      if (backendAvailable) {
        const response = await fetch(
          `./api/export?format=${encodeURIComponent(selectedFormat)}&quality=${encodeURIComponent(
            selectedQuality
          )}&inputExt=${encodeURIComponent(inputExt)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
            },
            body: activeClip.blob,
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
          activeClip.blob,
          inputExt,
          selectedFormat,
          selectedQuality,
          (pct) => setExportProgress(pct)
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
          Inicia una grabación desde el estudio de captura para previsualizar el resultado y exportarlo a MP4, WebM, MOV, MKV o GIF.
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

  return (
    <section
      aria-label="Biblioteca y exportación de video"
      className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden"
    >
      {/* Left: Video Player & Clip List */}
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

        <div className="w-full aspect-video rounded-xl overflow-hidden border border-zinc-800 bg-black">
          <video
            key={activeClip.id}
            src={activeClip.url}
            controls
            playsInline
            data-testid="clip-preview-player"
            className="w-full h-full object-contain"
          />
        </div>

        {/* Recorded clips list */}
        <div className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold text-zinc-300">
            Grabaciones recientes ({clips.length})
          </h2>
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
                      {formatBytes(clip.sizeBytes)}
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
        </div>
      </div>

      {/* Right: Multi-Format Export Dock */}
      <aside className="w-full lg:w-[380px] shrink-0 border-t lg:border-t-0 lg:border-l border-zinc-800/90 bg-[#111217] p-6 flex flex-col gap-5 overflow-y-auto">
        <div>
          <h2 className="text-base font-semibold text-zinc-100">Exportar video</h2>
          <p className="text-xs text-zinc-400 mt-1">
            Convierte y descarga tu grabación en el formato compatible con tu flujo de trabajo.
          </p>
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
                  {exportProgress !== null
                    ? `Convirtiendo a ${selectedFormat.toUpperCase()} (${exportProgress}%)...`
                    : `Convirtiendo a ${selectedFormat.toUpperCase()}...`}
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
            Descarga directa (original)
          </button>
        </div>
      </aside>
    </section>
  );
}
