import { Camera, Captions, FlipHorizontal2, Plus, RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import type {
  CameraAnchor,
  CameraAspectRatio,
  CameraMaskConfig,
  CameraMaskPreset,
  CameraOverlayState,
  CaptureSurfaceMode,
  CropAspectPreset,
  CropRegion,
  Point2D,
  SubtitleStyleConfig,
} from '../types/studio';
import {
  applyCameraAnchor,
  applyCropAspectPreset,
  buildMaskSvgPath,
  clamp,
  clampCameraOverlay,
  clampCropRegion,
  computePolygonPoints,
  createDefaultPolygonConfig,
} from '../utils/maskGeometry';
import { SubtitleStyleControls } from './SubtitleStyleControls';

interface InspectorPanelProps {
  cameraOverlay: CameraOverlayState;
  onChangeCameraOverlay: (next: CameraOverlayState) => void;
  captureMode: CaptureSurfaceMode;
  cropRegion: CropRegion;
  onChangeCropRegion: (next: CropRegion) => void;
  subtitleStyle: SubtitleStyleConfig;
  onChangeSubtitleStyle: (next: SubtitleStyleConfig) => void;
  speechSupported: boolean;
}

const MASK_PRESETS: Array<{ id: CameraMaskPreset; label: string }> = [
  { id: 'circle', label: 'Circular' },
  { id: 'rounded-square', label: 'Cuadrada' },
  { id: 'triangle', label: 'Triángulo' },
  { id: 'diamond', label: 'Rombo' },
  { id: 'pentagon', label: 'Pentágono' },
  { id: 'hexagon', label: 'Hexágono' },
  { id: 'octagon', label: 'Octágono' },
  { id: 'star', label: 'Estrella' },
  { id: 'custom-polygon', label: 'Personalizado' },
];

const BORDER_COLORS = ['#3B82F6', '#F4F4F5', '#EF4444', '#10B981', '#F59E0B'];

const ANCHORS: Array<{ id: CameraAnchor; label: string }> = [
  { id: 'top-left', label: 'Sup. Izq' },
  { id: 'top-right', label: 'Sup. Der' },
  { id: 'center', label: 'Centro' },
  { id: 'bottom-left', label: 'Inf. Izq' },
  { id: 'bottom-right', label: 'Inf. Der' },
];

function MaskThumbnail({ preset }: { preset: CameraMaskPreset }) {
  const sampleMask: CameraMaskConfig = {
    preset,
    cornerRadiusPercent: 22,
    aspectRatio: '1:1',
    polygon: {
      ...createDefaultPolygonConfig(),
      sides: 7,
      isStar: false,
      vertexSmoothing: 0.08,
    },
    borderWidth: 0,
    borderColor: '#3B82F6',
  };
  const d = buildMaskSvgPath(sampleMask, 28, 28);
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <path d={d} fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export function InspectorPanel({
  cameraOverlay,
  onChangeCameraOverlay,
  captureMode,
  cropRegion,
  onChangeCropRegion,
  subtitleStyle,
  onChangeSubtitleStyle,
  speechSupported,
}: InspectorPanelProps) {
  const [activeSection, setActiveSection] = useState<'camera' | 'subtitles'>('camera');
  const vertexPadRef = useRef<SVGSVGElement | null>(null);
  const { mask } = cameraOverlay;

  const updateMask = (patch: Partial<CameraMaskConfig>) => {
    const nextOverlay = clampCameraOverlay({
      ...cameraOverlay,
      mask: { ...mask, ...patch },
    });
    onChangeCameraOverlay(nextOverlay);
  };

  const updatePolygon = (patch: Partial<CameraMaskConfig['polygon']>) => {
    updateMask({
      polygon: { ...mask.polygon, ...patch },
    });
  };

  const isPolygonPreset =
    mask.preset !== 'circle' && mask.preset !== 'rounded-square';

  const startVertexDrag = (index: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const onMove = (ev: PointerEvent) => {
      const svg = vertexPadRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const nx = clamp((ev.clientX - rect.left) / rect.width, 0.04, 0.96);
      const ny = clamp((ev.clientY - rect.top) / rect.height, 0.04, 0.96);
      const nextVertices = mask.polygon.customVertices.map((pt, idx) =>
        idx === index ? { x: nx, y: ny } : pt
      );
      updatePolygon({ customVertices: nextVertices, useCustomVertices: true });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleAddVertex = () => {
    const verts = mask.polygon.customVertices;
    if (verts.length >= 12) return;
    const last = verts[verts.length - 1];
    const first = verts[0];
    const mid: Point2D = {
      x: clamp((last.x + first.x) / 2, 0.05, 0.95),
      y: clamp((last.y + first.y) / 2, 0.05, 0.95),
    };
    updatePolygon({
      customVertices: [...verts, mid],
      useCustomVertices: true,
    });
  };

  const handleCopyCurrentToCustomVertices = () => {
    const pts = computePolygonPoints({
      ...mask,
      polygon: { ...mask.polygon, useCustomVertices: false },
    });
    updatePolygon({
      customVertices: pts,
      useCustomVertices: true,
    });
  };

  return (
    <aside
      aria-label="Inspector de cámara, máscara y subtítulos"
      className="w-full lg:w-[372px] shrink-0 border-t lg:border-t-0 lg:border-l border-zinc-800/90 bg-[#111217] overflow-y-auto p-5 flex flex-col gap-5"
    >
      {/* Inspector Mode Switcher: Cámara vs Subtítulos */}
      <div
        role="tablist"
        aria-label="Secciones del inspector"
        className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0D0E12] border border-zinc-800 shrink-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'camera'}
          data-testid="inspector-tab-camera"
          onClick={() => setActiveSection('camera')}
          className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
            activeSection === 'camera'
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Camera className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Cámara</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'subtitles'}
          data-testid="inspector-tab-subtitles"
          onClick={() => setActiveSection('subtitles')}
          className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
            activeSection === 'subtitles'
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Captions className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Subtítulos</span>
          {subtitleStyle.enabled && (
            <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" aria-hidden="true" />
          )}
        </button>
      </div>

      {activeSection === 'subtitles' ? (
        <SubtitleStyleControls
          style={subtitleStyle}
          onChange={onChangeSubtitleStyle}
          mode="studio"
          speechSupported={speechSupported}
        />
      ) : (
        <>
          {/* Section 1: Camera Toggle & Mask Presets */}
          <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-100">Máscara de cámara</h2>
          <button
            type="button"
            onClick={() =>
              onChangeCameraOverlay({
                ...cameraOverlay,
                enabled: !cameraOverlay.enabled,
              })
            }
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              cameraOverlay.enabled
                ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                : 'bg-zinc-800 text-zinc-400'
            }`}
          >
            {cameraOverlay.enabled ? 'Visible' : 'Oculta'}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tipo de máscara">
          {MASK_PRESETS.map((item) => {
            const active = mask.preset === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => updateMask({ preset: item.id })}
                className={`flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-600/15 border-blue-500 text-blue-200'
                    : 'bg-[#16181F] border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                }`}
              >
                <MaskThumbnail preset={item.id} />
                <span className="text-[11px] leading-tight text-center whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Rounded Square controls */}
        {mask.preset === 'rounded-square' && (
          <div className="flex flex-col gap-3.5 pt-2 border-t border-zinc-800/80">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="corner-radius-slider" className="text-zinc-300">
                  Redondez de esquinas
                </label>
                <span className="font-mono tabular-nums text-zinc-400">
                  {mask.cornerRadiusPercent}%
                </span>
              </div>
              <input
                id="corner-radius-slider"
                type="range"
                min={0}
                max={50}
                step={1}
                value={mask.cornerRadiusPercent}
                onChange={(e) => updateMask({ cornerRadiusPercent: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-zinc-300">Proporción del marco</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(['1:1', '4:3', '16:9'] as CameraAspectRatio[]).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => updateMask({ aspectRatio: ratio })}
                    className={`py-1.5 rounded-md border text-xs font-mono transition-colors cursor-pointer ${
                      mask.aspectRatio === ratio
                        ? 'bg-blue-600/15 border-blue-500 text-blue-200'
                        : 'bg-[#16181F] border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Polygon controls */}
        {isPolygonPreset && (
          <div className="flex flex-col gap-3.5 pt-2 border-t border-zinc-800/80">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="vertex-smooth-slider" className="text-zinc-300">
                  Suavizado de vértices
                </label>
                <span className="font-mono tabular-nums text-zinc-400">
                  {Math.round(mask.polygon.vertexSmoothing * 100)}%
                </span>
              </div>
              <input
                id="vertex-smooth-slider"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={mask.polygon.vertexSmoothing}
                onChange={(e) =>
                  updatePolygon({ vertexSmoothing: Number(e.target.value) })
                }
                className="studio-slider w-full"
              />
            </div>

            {mask.preset === 'custom-polygon' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-zinc-300">Modo de polígono</span>
                  <div className="flex items-center gap-1 p-0.5 bg-[#16181F] border border-zinc-800 rounded-md">
                    <button
                      type="button"
                      onClick={() => updatePolygon({ useCustomVertices: false })}
                      className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                        !mask.polygon.useCustomVertices
                          ? 'bg-zinc-800 text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Regular
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!mask.polygon.useCustomVertices) {
                          handleCopyCurrentToCustomVertices();
                        }
                      }}
                      className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                        mask.polygon.useCustomVertices
                          ? 'bg-zinc-800 text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Vértices libres
                    </button>
                  </div>
                </div>

                {!mask.polygon.useCustomVertices ? (
                  <>
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <label htmlFor="poly-sides-slider" className="text-zinc-300">
                          Número de lados
                        </label>
                        <span className="font-mono tabular-nums text-zinc-400">
                          {mask.polygon.sides}
                        </span>
                      </div>
                      <input
                        id="poly-sides-slider"
                        type="range"
                        min={3}
                        max={12}
                        step={1}
                        value={mask.polygon.sides}
                        onChange={(e) => updatePolygon({ sides: Number(e.target.value) })}
                        className="studio-slider w-full"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <label htmlFor="poly-rotation-slider" className="text-zinc-300">
                          Rotación
                        </label>
                        <span className="font-mono tabular-nums text-zinc-400">
                          {mask.polygon.rotationDeg}°
                        </span>
                      </div>
                      <input
                        id="poly-rotation-slider"
                        type="range"
                        min={-180}
                        max={180}
                        step={5}
                        value={mask.polygon.rotationDeg}
                        onChange={(e) =>
                          updatePolygon({ rotationDeg: Number(e.target.value) })
                        }
                        className="studio-slider w-full"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="poly-star-toggle" className="text-xs text-zinc-300">
                        Puntas de estrella
                      </label>
                      <button
                        id="poly-star-toggle"
                        type="button"
                        onClick={() => updatePolygon({ isStar: !mask.polygon.isStar })}
                        className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                          mask.polygon.isStar
                            ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {mask.polygon.isStar ? 'Activado' : 'Desactivado'}
                      </button>
                    </div>

                    {mask.polygon.isStar && (
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label htmlFor="poly-inner-radius" className="text-zinc-300">
                            Radio interior
                          </label>
                          <span className="font-mono tabular-nums text-zinc-400">
                            {Math.round(mask.polygon.innerRadiusRatio * 100)}%
                          </span>
                        </div>
                        <input
                          id="poly-inner-radius"
                          type="range"
                          min={0.25}
                          max={0.85}
                          step={0.02}
                          value={mask.polygon.innerRadiusRatio}
                          onChange={(e) =>
                            updatePolygon({ innerRadiusRatio: Number(e.target.value) })
                          }
                          className="studio-slider w-full"
                        />
                      </div>
                    )}
                  </>
                ) : (
                  /* Interactive free-vertex polygon editor */
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span>Arrastra los puntos azules</span>
                      <button
                        type="button"
                        onClick={handleAddVertex}
                        disabled={mask.polygon.customVertices.length >= 12}
                        className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        <span>Añadir</span>
                      </button>
                    </div>
                    <div className="flex justify-center p-2 rounded-lg bg-[#0D0E12] border border-zinc-800">
                      <svg
                        ref={vertexPadRef}
                        width="148"
                        height="148"
                        viewBox="0 0 148 148"
                        className="touch-none select-none"
                        aria-label="Editor de vértices del polígono"
                      >
                        <path
                          d={buildMaskSvgPath(mask, 148, 148)}
                          fill="rgba(59, 130, 246, 0.2)"
                          stroke="#3B82F6"
                          strokeWidth="1.5"
                        />
                        {mask.polygon.customVertices.map((pt, idx) => (
                          <circle
                            key={idx}
                            cx={pt.x * 148}
                            cy={pt.y * 148}
                            r={6}
                            fill="#F4F4F5"
                            stroke="#2563EB"
                            strokeWidth="2"
                            className="cursor-grab active:cursor-grabbing"
                            onPointerDown={(e) => startVertexDrag(idx, e)}
                          />
                        ))}
                      </svg>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {/* Section 2: Opacity, Size, Anchors, Mirror & Border */}
      <section className="flex flex-col gap-4 pt-5 border-t border-zinc-800/90">
        <h2 className="text-sm font-semibold text-zinc-100">
          Tamaño, opacidad y posición
        </h2>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="camera-opacity-slider" className="text-zinc-300">
              Opacidad de cámara
            </label>
            <span className="font-mono tabular-nums text-zinc-400">
              {Math.round(cameraOverlay.opacity * 100)}%
            </span>
          </div>
          <input
            id="camera-opacity-slider"
            type="range"
            min={0.1}
            max={1}
            step={0.02}
            value={cameraOverlay.opacity}
            onChange={(e) =>
              onChangeCameraOverlay({
                ...cameraOverlay,
                opacity: Number(e.target.value),
              })
            }
            className="studio-slider w-full"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="camera-size-slider" className="text-zinc-300">
              Tamaño en pantalla
            </label>
            <span className="font-mono tabular-nums text-zinc-400">
              {Math.round(cameraOverlay.widthFraction * 100)}%
            </span>
          </div>
          <input
            id="camera-size-slider"
            type="range"
            min={0.1}
            max={0.65}
            step={0.01}
            value={cameraOverlay.widthFraction}
            onChange={(e) =>
              onChangeCameraOverlay(
                clampCameraOverlay({
                  ...cameraOverlay,
                  widthFraction: Number(e.target.value),
                })
              )
            }
            className="studio-slider w-full"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-zinc-300">Posición rápida (o arrastra en el lienzo)</span>
          <div className="grid grid-cols-5 gap-1">
            {ANCHORS.map((anchor) => (
              <button
                key={anchor.id}
                type="button"
                onClick={() =>
                  onChangeCameraOverlay(applyCameraAnchor(cameraOverlay, anchor.id))
                }
                className="py-1.5 px-1 rounded bg-[#16181F] hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 transition-colors truncate cursor-pointer"
              >
                {anchor.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-zinc-300">Voltear cámara (espejo)</span>
          <button
            type="button"
            onClick={() =>
              onChangeCameraOverlay({
                ...cameraOverlay,
                mirrored: !cameraOverlay.mirrored,
              })
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
              cameraOverlay.mirrored
                ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                : 'bg-zinc-800 text-zinc-400'
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{cameraOverlay.mirrored ? 'Espejo' : 'Normal'}</span>
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="camera-border-slider" className="text-zinc-300">
              Borde de máscara
            </label>
            <span className="font-mono tabular-nums text-zinc-400">
              {mask.borderWidth} px
            </span>
          </div>
          <div className="flex items-center gap-3">
            <input
              id="camera-border-slider"
              type="range"
              min={0}
              max={8}
              step={1}
              value={mask.borderWidth}
              onChange={(e) => updateMask({ borderWidth: Number(e.target.value) })}
              className="studio-slider flex-1"
            />
            <div className="flex items-center gap-1.5 shrink-0">
              {BORDER_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Color de borde ${color}`}
                  onClick={() => updateMask({ borderColor: color })}
                  style={{ backgroundColor: color }}
                  className={`w-4 h-4 rounded-full border transition-transform cursor-pointer ${
                    mask.borderColor === color
                      ? 'border-white scale-115'
                      : 'border-zinc-700 opacity-75 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Custom Area Crop Inspector */}
      {captureMode === 'custom' && (
        <section className="flex flex-col gap-3.5 pt-5 border-t border-zinc-800/90">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-zinc-100">Área personalizada</h2>
            <button
              type="button"
              onClick={() => onChangeCropRegion({ x: 0.1, y: 0.1, width: 0.8, height: 0.8 })}
              className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Restablecer</span>
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1">
            {(['free', '16:9', '9:16', '4:3', '1:1'] as CropAspectPreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChangeCropRegion(applyCropAspectPreset(preset))}
                className="py-1.5 rounded bg-[#16181F] hover:bg-zinc-800 border border-zinc-800 text-[11px] font-mono text-zinc-300 transition-colors cursor-pointer"
              >
                {preset === 'free' ? 'Libre' : preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums text-zinc-400">
            <label className="px-2.5 py-1.5 rounded bg-[#16181F] border border-zinc-800 flex items-center justify-between gap-2">
              <span>X (%)</span>
              <input
                type="number"
                min={0}
                max={88}
                value={Math.round(cropRegion.x * 100)}
                onChange={(e) =>
                  onChangeCropRegion(
                    clampCropRegion({
                      ...cropRegion,
                      x: Number(e.target.value) / 100,
                    })
                  )
                }
                className="w-12 bg-transparent text-right text-zinc-200 focus:outline-none"
              />
            </label>
            <label className="px-2.5 py-1.5 rounded bg-[#16181F] border border-zinc-800 flex items-center justify-between gap-2">
              <span>Y (%)</span>
              <input
                type="number"
                min={0}
                max={88}
                value={Math.round(cropRegion.y * 100)}
                onChange={(e) =>
                  onChangeCropRegion(
                    clampCropRegion({
                      ...cropRegion,
                      y: Number(e.target.value) / 100,
                    })
                  )
                }
                className="w-12 bg-transparent text-right text-zinc-200 focus:outline-none"
              />
            </label>
            <label className="px-2.5 py-1.5 rounded bg-[#16181F] border border-zinc-800 flex items-center justify-between gap-2">
              <span>Ancho (%)</span>
              <input
                type="number"
                min={12}
                max={100}
                value={Math.round(cropRegion.width * 100)}
                onChange={(e) =>
                  onChangeCropRegion(
                    clampCropRegion({
                      ...cropRegion,
                      width: Number(e.target.value) / 100,
                    })
                  )
                }
                className="w-12 bg-transparent text-right text-zinc-200 focus:outline-none"
              />
            </label>
            <label className="px-2.5 py-1.5 rounded bg-[#16181F] border border-zinc-800 flex items-center justify-between gap-2">
              <span>Alto (%)</span>
              <input
                type="number"
                min={12}
                max={100}
                value={Math.round(cropRegion.height * 100)}
                onChange={(e) =>
                  onChangeCropRegion(
                    clampCropRegion({
                      ...cropRegion,
                      height: Number(e.target.value) / 100,
                    })
                  )
                }
                className="w-12 bg-transparent text-right text-zinc-200 focus:outline-none"
              />
            </label>
          </div>
        </section>
      )}
        </>
      )}
    </aside>
  );
}
