import {
  AppWindow,
  Camera,
  CameraOff,
  Crop,
  ExternalLink,
  Eye,
  Mic,
  MicOff,
  Monitor,
  MonitorPlay,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CameraOverlayState,
  CaptureSurfaceMode,
  CropRegion,
  CropResizeHandle,
  MediaDeviceOption,
  OutputSettings,
  RecordingState,
  ResizeHandle,
} from '../types/studio';
import {
  buildMaskSvgPath,
  clampCameraOverlay,
  clampCropRegion,
  getCameraBoxPixels,
  resizeCameraByHandle,
  resizeCropByHandle,
} from '../utils/maskGeometry';

interface StageViewportProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  captureMode: CaptureSurfaceMode;
  onChangeCaptureMode: (mode: CaptureSurfaceMode) => void;
  cropRegion: CropRegion;
  onChangeCropRegion: (next: CropRegion) => void;
  previewCroppedOutput: boolean;
  onTogglePreviewCroppedOutput: () => void;
  cameraOverlay: CameraOverlayState;
  onChangeCameraOverlay: (next: CameraOverlayState) => void;
  hasScreenStream: boolean;
  screenSourceLabel: string | null;
  isDisplayCaptureBlocked: boolean;
  hasCameraStream: boolean;
  hasMicStream: boolean;
  hasSystemAudio: boolean;
  testSignalEnabled: boolean;
  onToggleTestSignal: () => void;
  onRequestScreenShare: (overrideMode?: CaptureSurfaceMode) => void;
  onStopScreenShare: () => void;
  onToggleCameraStream: () => void;
  onToggleMicStream: () => void;
  videoDevices: MediaDeviceOption[];
  audioDevices: MediaDeviceOption[];
  selectedCameraId: string;
  selectedMicId: string;
  onSelectCameraId: (id: string) => void;
  onSelectMicId: (id: string) => void;
  micEnabled: boolean;
  onToggleMicMute: () => void;
  systemAudioEnabled: boolean;
  onToggleSystemAudio: () => void;
  micGain: number;
  onChangeMicGain: (v: number) => void;
  systemAudioGain: number;
  onChangeSystemAudioGain: (v: number) => void;
  micLevel: number;
  systemLevel: number;
  onRefreshDevices: () => void;
  outputSettings: OutputSettings;
  onChangeOutputSettings: (next: OutputSettings) => void;
  recordingState: RecordingState;
  permissionError: string | null;
  onDismissError: () => void;
}

const CROP_HANDLES: CropResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const CAM_HANDLES: ResizeHandle[] = ['nw', 'ne', 'sw', 'se'];

export function StageViewport({
  canvasRef,
  captureMode,
  onChangeCaptureMode,
  cropRegion,
  onChangeCropRegion,
  previewCroppedOutput,
  onTogglePreviewCroppedOutput,
  cameraOverlay,
  onChangeCameraOverlay,
  hasScreenStream,
  screenSourceLabel,
  isDisplayCaptureBlocked,
  hasCameraStream,
  hasMicStream,
  hasSystemAudio,
  testSignalEnabled,
  onToggleTestSignal,
  onRequestScreenShare,
  onStopScreenShare,
  onToggleCameraStream,
  onToggleMicStream,
  videoDevices,
  audioDevices,
  selectedCameraId,
  selectedMicId,
  onSelectCameraId,
  onSelectMicId,
  micEnabled,
  onToggleMicMute,
  systemAudioEnabled,
  onToggleSystemAudio,
  micGain,
  onChangeMicGain,
  systemAudioGain,
  onChangeSystemAudioGain,
  micLevel,
  systemLevel,
  onRefreshDevices,
  outputSettings,
  onChangeOutputSettings,
  recordingState,
  permissionError,
  onDismissError,
}: StageViewportProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageRect, setStageRect] = useState({ width: 960, height: 540 });
  const [isDraggingCamera, setIsDraggingCamera] = useState(false);

  // Track stage pixel dimensions accurately for SVG mask outline & drag/resize math
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageRect({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const camBox = getCameraBoxPixels(cameraOverlay, stageRect.width, stageRect.height);
  const maskSvgPath = buildMaskSvgPath(cameraOverlay.mask, camBox.width, camBox.height);

  // Camera drag & resize pointer handlers
  const startCameraDrag = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const initial = cameraOverlay;
      setIsDraggingCamera(true);

      const onMove = (ev: PointerEvent) => {
        const el = stageRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const dxNorm = (ev.clientX - startX) / rect.width;
        const dyNorm = (ev.clientY - startY) / rect.height;
        onChangeCameraOverlay(
          clampCameraOverlay(
            {
              ...initial,
              x: initial.x + dxNorm,
              y: initial.y + dyNorm,
            },
            rect.width / Math.max(1, rect.height)
          )
        );
      };

      const onUp = () => {
        setIsDraggingCamera(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [cameraOverlay, onChangeCameraOverlay]
  );

  const startCameraResize = useCallback(
    (handle: ResizeHandle, e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const initial = cameraOverlay;
      setIsDraggingCamera(true);

      const onMove = (ev: PointerEvent) => {
        const el = stageRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const dxNorm = (ev.clientX - startX) / rect.width;
        const dyNorm = (ev.clientY - startY) / rect.height;
        onChangeCameraOverlay(
          resizeCameraByHandle(
            initial,
            handle,
            dxNorm,
            dyNorm,
            rect.width / Math.max(1, rect.height)
          )
        );
      };

      const onUp = () => {
        setIsDraggingCamera(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [cameraOverlay, onChangeCameraOverlay]
  );

  // Crop region drag & resize handlers
  const startCropDrag = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const initial = cropRegion;

      const onMove = (ev: PointerEvent) => {
        const el = stageRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const dxNorm = (ev.clientX - startX) / rect.width;
        const dyNorm = (ev.clientY - startY) / rect.height;
        onChangeCropRegion(
          clampCropRegion({
            ...initial,
            x: initial.x + dxNorm,
            y: initial.y + dyNorm,
          })
        );
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [cropRegion, onChangeCropRegion]
  );

  const startCropResize = useCallback(
    (handle: CropResizeHandle, e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const initial = cropRegion;

      const onMove = (ev: PointerEvent) => {
        const el = stageRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const dxNorm = (ev.clientX - startX) / rect.width;
        const dyNorm = (ev.clientY - startY) / rect.height;
        onChangeCropRegion(resizeCropByHandle(initial, handle, dxNorm, dyNorm));
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [cropRegion, onChangeCropRegion]
  );

  const startDrawNewCrop = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0 || captureMode !== 'custom' || previewCroppedOutput) return;
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const startX = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
      const startY = Math.min(Math.max((e.clientY - rect.top) / rect.height, 0), 1);

      const onMove = (ev: PointerEvent) => {
        const curX = Math.min(Math.max((ev.clientX - rect.left) / rect.width, 0), 1);
        const curY = Math.min(Math.max((ev.clientY - rect.top) / rect.height, 0), 1);
        const x = Math.min(startX, curX);
        const y = Math.min(startY, curY);
        const width = Math.abs(curX - startX);
        const height = Math.abs(curY - startY);
        if (width >= 0.05 && height >= 0.05) {
          onChangeCropRegion(clampCropRegion({ x, y, width, height }));
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [captureMode, previewCroppedOutput, onChangeCropRegion]
  );

  const hasVisualFeed = hasScreenStream || hasCameraStream || testSignalEnabled;

  return (
    <section
      aria-label="Escenario de captura"
      className="flex-1 min-w-0 flex flex-col gap-4 p-5 overflow-y-auto"
    >
      {/* Top source control bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Modo de captura de pantalla"
          className="flex items-center gap-1 p-1 bg-[#14161B] border border-zinc-800 rounded-lg"
        >
          <button
            type="button"
            onClick={() => onChangeCaptureMode('screen')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              captureMode === 'screen'
                ? 'bg-blue-600 text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pantalla</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeCaptureMode('window')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              captureMode === 'window'
                ? 'bg-blue-600 text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <AppWindow className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ventana</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeCaptureMode('custom')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              captureMode === 'custom'
                ? 'bg-blue-600 text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Crop className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Área personalizada</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {captureMode === 'custom' && (
            <button
              type="button"
              onClick={onTogglePreviewCroppedOutput}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                previewCroppedOutput
                  ? 'bg-blue-600/15 border-blue-500/50 text-blue-300'
                  : 'bg-[#14161B] border-zinc-800 text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{previewCroppedOutput ? 'Editando recorte' : 'Previsualizar recorte'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTestSignal}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              testSignalEnabled
                ? 'bg-blue-600/15 border-blue-500/50 text-blue-300'
                : 'bg-[#14161B] border-zinc-800 text-zinc-300 hover:border-zinc-700'
            }`}
          >
            <MonitorPlay className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{testSignalEnabled ? 'Vista de prueba activa' : 'Vista de prueba'}</span>
          </button>

          {hasScreenStream ? (
            <>
              <button
                type="button"
                onClick={() => onRequestScreenShare()}
                disabled={recordingState !== 'idle'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cambiar fuente</span>
              </button>
              <button
                type="button"
                onClick={onStopScreenShare}
                disabled={recordingState !== 'idle'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Detener pantalla</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onRequestScreenShare()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {captureMode === 'window'
                  ? 'Seleccionar ventana'
                  : captureMode === 'custom'
                    ? 'Elegir pantalla base'
                    : 'Compartir pantalla'}
              </span>
            </button>
          )}

          <label className="sr-only" htmlFor="output-quality-select">
            Resolución y cuadros por segundo
          </label>
          <select
            id="output-quality-select"
            value={`${outputSettings.resolution}-${outputSettings.fps}`}
            disabled={recordingState !== 'idle'}
            onChange={(e) => {
              const [resolution, fpsStr] = e.target.value.split('-') as [
                OutputSettings['resolution'],
                string,
              ];
              onChangeOutputSettings({
                resolution,
                fps: Number(fpsStr) === 60 ? 60 : 30,
              });
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#14161B] border border-zinc-800 text-xs font-mono tabular-nums text-zinc-200 disabled:opacity-50 cursor-pointer"
          >
            <option value="1080p-30">1080p · 30 fps</option>
            <option value="1080p-60">1080p · 60 fps</option>
            <option value="720p-30">720p · 30 fps</option>
            <option value="720p-60">720p · 60 fps</option>
          </select>
        </div>
      </div>

      {/* Permission / capture notice */}
      {permissionError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs"
        >
          <span className="flex-1 min-w-[240px]">{permissionError}</span>
          <div className="flex items-center gap-3 shrink-0">
            {isDisplayCaptureBlocked && typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 font-medium whitespace-nowrap transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Abrir en pestaña nueva</span>
              </a>
            )}
            <button
              type="button"
              onClick={onDismissError}
              className="text-amber-300 hover:text-white font-medium whitespace-nowrap cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* Primary Stage Canvas Container */}
      <div
        ref={stageRef}
        data-testid="studio-stage"
        onPointerDown={startDrawNewCrop}
        className={`relative w-full aspect-video rounded-xl overflow-hidden border border-zinc-800 bg-[#0C0D11] select-none ${
          captureMode === 'custom' && !previewCroppedOutput ? 'cursor-crosshair' : ''
        }`}
      >
        <canvas
          ref={canvasRef}
          data-testid="studio-compositor-canvas"
          className="w-full h-full block"
        />

        {/* Empty / onboarding overlay when no screen, camera, or test feed is active */}
        {!hasVisualFeed && (
          <div className="absolute inset-0 z-0 flex flex-col items-center justify-center p-6 text-center bg-[#0C0D11]/85">
            <h2 className="text-lg font-semibold text-zinc-100 mb-1.5">
              Prepara tu escena de grabación
            </h2>
            <p className="text-sm text-zinc-400 max-w-md mb-5">
              {captureMode === 'custom'
                ? 'Ajusta el recuadro azul o dibuja un área personalizada, y elige la pantalla o ventana base para capturar.'
                : 'Comparte una pantalla o ventana, activa tu cámara con máscara personalizada o usa la vista de prueba para encuadrar antes de grabar.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestScreenShare();
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                <Monitor className="w-4 h-4" aria-hidden="true" />
                <span>
                  {captureMode === 'window'
                    ? 'Elegir ventana'
                    : captureMode === 'custom'
                      ? 'Elegir pantalla para recortar'
                      : 'Compartir pantalla'}
                </span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleTestSignal();
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-sm font-medium transition-colors cursor-pointer"
              >
                <MonitorPlay className="w-4 h-4" aria-hidden="true" />
                <span>Activar vista de prueba</span>
              </button>
            </div>
          </div>
        )}

        {/* Interactive Custom Crop Box Overlay */}
        {captureMode === 'custom' && !previewCroppedOutput && (
          <div
            data-testid="custom-crop-overlay"
            style={{
              left: `${cropRegion.x * 100}%`,
              top: `${cropRegion.y * 100}%`,
              width: `${cropRegion.width * 100}%`,
              height: `${cropRegion.height * 100}%`,
            }}
            onPointerDown={startCropDrag}
            className="absolute border-2 border-dashed border-blue-400 cursor-move z-10"
          >
            <div className="absolute -top-6 left-0 px-1.5 py-0.5 rounded bg-blue-600 text-[11px] font-mono tabular-nums text-white whitespace-nowrap pointer-events-none">
              Área: {Math.round(cropRegion.width * 100)}% × {Math.round(cropRegion.height * 100)}%
            </div>

            {CROP_HANDLES.map((handle) => {
              const posClass =
                handle === 'nw'
                  ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                  : handle === 'n'
                    ? '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize'
                    : handle === 'ne'
                      ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                      : handle === 'e'
                        ? 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize'
                        : handle === 'se'
                          ? '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                          : handle === 's'
                            ? '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize'
                            : handle === 'sw'
                              ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                              : 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize';
              return (
                <button
                  key={handle}
                  type="button"
                  aria-label={`Redimensionar área ${handle}`}
                  onPointerDown={(e) => startCropResize(handle, e)}
                  className={`absolute w-3 h-3 rounded-sm bg-white border border-blue-600 shadow ${posClass}`}
                />
              );
            })}
          </div>
        )}

        {/* Interactive Camera Drag & Resize Handles */}
        {cameraOverlay.enabled && (hasCameraStream || testSignalEnabled) && !previewCroppedOutput && (
          <div
            data-testid="camera-overlay-handles"
            style={{
              left: `${camBox.x}px`,
              top: `${camBox.y}px`,
              width: `${camBox.width}px`,
              height: `${camBox.height}px`,
            }}
            onPointerDown={startCameraDrag}
            className="group absolute z-20 cursor-grab active:cursor-grabbing"
          >
            {/* Subtle mask guide outline on hover or drag */}
            <svg
              width={camBox.width}
              height={camBox.height}
              viewBox={`0 0 ${camBox.width} ${camBox.height}`}
              className={`absolute inset-0 pointer-events-none transition-opacity duration-150 ${
                isDraggingCamera ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
              }`}
            >
              <path
                d={maskSvgPath}
                fill="none"
                stroke="#60A5FA"
                strokeWidth="2"
                strokeDasharray="4 3"
              />
            </svg>

            {/* Bounding frame on hover/drag */}
            <div
              className={`absolute inset-0 border border-blue-400/70 rounded-sm pointer-events-none transition-opacity duration-150 ${
                isDraggingCamera ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
              }`}
            />

            {/* Position / Opacity HUD badge during drag */}
            {isDraggingCamera && (
              <div className="absolute -top-6 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-zinc-900/95 border border-zinc-700 text-[11px] font-mono tabular-nums text-zinc-100 whitespace-nowrap pointer-events-none">
                {Math.round(cameraOverlay.widthFraction * 100)}% · X:{Math.round(cameraOverlay.x * 100)} Y:{Math.round(cameraOverlay.y * 100)}
              </div>
            )}

            {/* 4 Corner Resize Handles */}
            {CAM_HANDLES.map((handle) => {
              const posClass =
                handle === 'nw'
                  ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                  : handle === 'ne'
                    ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                    : handle === 'sw'
                      ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                      : '-bottom-1.5 -right-1.5 cursor-nwse-resize';

              return (
                <button
                  key={handle}
                  type="button"
                  aria-label={`Redimensionar cámara ${handle}`}
                  onPointerDown={(e) => startCameraResize(handle, e)}
                  className={`absolute w-3.5 h-3.5 rounded-full bg-white border-2 border-blue-600 shadow transition-opacity duration-150 ${posClass} ${
                    isDraggingCamera ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                  }`}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Audio & Device Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 p-3.5 rounded-xl bg-[#14161B] border border-zinc-800/90">
        {/* Screen / Window / Area source selector */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="screen-source-select" className="text-xs font-medium text-zinc-300">
              Pantalla / Ventana
            </label>
            <button
              type="button"
              onClick={() => onRequestScreenShare()}
              disabled={recordingState !== 'idle'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                hasScreenStream
                  ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                  : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{hasScreenStream ? 'Cambiar' : 'Elegir'}</span>
            </button>
          </div>
          <select
            id="screen-source-select"
            value={captureMode}
            disabled={recordingState !== 'idle'}
            onChange={(e) => onChangeCaptureMode(e.target.value as CaptureSurfaceMode)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-zinc-800 text-xs text-zinc-200 truncate cursor-pointer disabled:opacity-50"
          >
            <option value="screen">Pantalla completa</option>
            <option value="window">Ventana de aplicación</option>
            <option value="custom">Área personalizada (recorte)</option>
          </select>
          <div className="text-[11px] text-zinc-400 truncate" title={screenSourceLabel ?? undefined}>
            {screenSourceLabel ?? 'Sin fuente compartida aún'}
          </div>
        </div>

        {/* Camera device selector */}
        <div className="flex flex-col gap-2 xl:border-l xl:border-zinc-800 xl:pl-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="camera-device-select" className="text-xs font-medium text-zinc-300">
              Cámara del equipo
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onRefreshDevices}
                aria-label="Actualizar lista de dispositivos"
                title="Actualizar lista de dispositivos"
                className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onToggleCameraStream}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                  hasCameraStream
                    ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                    : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                }`}
              >
                {hasCameraStream ? (
                  <>
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Activa</span>
                  </>
                ) : (
                  <>
                    <CameraOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Activar</span>
                  </>
                )}
              </button>
            </div>
          </div>
          <select
            id="camera-device-select"
            value={selectedCameraId}
            onChange={(e) => onSelectCameraId(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-zinc-800 text-xs text-zinc-200 truncate cursor-pointer"
          >
            {videoDevices.length === 0 ? (
              <option value="">Sin cámaras detectadas (o permiso pendiente)</option>
            ) : (
              videoDevices.map((dev) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.label}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Microphone device selector + gain + live VU meter */}
        <div className="flex flex-col gap-2 xl:border-l xl:border-zinc-800 xl:pl-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="mic-device-select" className="text-xs font-medium text-zinc-300">
              Micrófono
            </label>
            <div className="flex items-center gap-1.5">
              {hasMicStream && (
                <button
                  type="button"
                  onClick={onToggleMicMute}
                  aria-label={micEnabled ? 'Silenciar micrófono' : 'Activar sonido del micrófono'}
                  className={`p-1 rounded transition-colors cursor-pointer ${
                    micEnabled
                      ? 'text-emerald-400 hover:bg-zinc-800'
                      : 'text-red-400 hover:bg-zinc-800'
                  }`}
                >
                  {micEnabled ? (
                    <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onToggleMicStream}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                  hasMicStream
                    ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                    : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                }`}
              >
                {hasMicStream ? 'Conectado' : 'Conectar'}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              id="mic-device-select"
              value={selectedMicId}
              onChange={(e) => onSelectMicId(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-zinc-800 text-xs text-zinc-200 truncate cursor-pointer"
            >
              {audioDevices.length === 0 ? (
                <option value="">Sin micrófonos detectados</option>
              ) : (
                audioDevices.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label}
                  </option>
                ))
              )}
            </select>
            <input
              type="range"
              aria-label="Volumen del micrófono"
              min={0}
              max={1.5}
              step={0.05}
              value={micGain}
              onChange={(e) => onChangeMicGain(Number(e.target.value))}
              className="studio-slider w-16 shrink-0"
            />
          </div>

          {/* Live VU bar */}
          <div className="h-1 w-full rounded-full bg-zinc-800 overflow-hidden" aria-hidden="true">
            <div
              className="h-full bg-emerald-500 transition-[width] duration-75"
              style={{ width: `${Math.round(micLevel * 100)}%` }}
            />
          </div>
        </div>

        {/* System / Computer Audio control */}
        <div className="flex flex-col gap-2 xl:border-l xl:border-zinc-800 xl:pl-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-300">Audio del equipo</span>
            <button
              type="button"
              onClick={onToggleSystemAudio}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                systemAudioEnabled
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'bg-zinc-900 text-zinc-500'
              }`}
            >
              {systemAudioEnabled ? (
                <>
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Incluido</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Silenciado</span>
                </>
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-400 truncate">
              {hasSystemAudio
                ? 'Pista del sistema capturada'
                : 'Se captura al compartir pantalla/pestaña'}
            </span>
            <input
              type="range"
              aria-label="Volumen del audio del equipo"
              min={0}
              max={1.5}
              step={0.05}
              value={systemAudioGain}
              onChange={(e) => onChangeSystemAudioGain(Number(e.target.value))}
              className="studio-slider w-20 shrink-0"
            />
          </div>

          {/* System audio VU bar */}
          <div className="h-1 w-full rounded-full bg-zinc-800 overflow-hidden" aria-hidden="true">
            <div
              className="h-full bg-blue-500 transition-[width] duration-75"
              style={{ width: `${Math.round(systemLevel * 100)}%` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
