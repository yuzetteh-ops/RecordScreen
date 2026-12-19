import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Captions,
  Italic,
  RotateCcw,
} from 'lucide-react';
import type {
  SubtitleAlign,
  SubtitleAnimation,
  SubtitleFontFamily,
  SubtitleHighlightMode,
  SubtitlePositionPreset,
  SubtitleStyleConfig,
} from '../types/studio';
import { applyPositionPreset, createDefaultSubtitleStyle } from '../utils/subtitleUtils';

interface SubtitleStyleControlsProps {
  style: SubtitleStyleConfig;
  onChange: (next: SubtitleStyleConfig) => void;
  mode: 'studio' | 'library';
  speechSupported?: boolean;
}

const FONT_OPTIONS: Array<{ id: SubtitleFontFamily; label: string }> = [
  { id: 'Plus Jakarta Sans', label: 'Plus Jakarta Sans (Moderna)' },
  { id: 'Outfit', label: 'Outfit (Geométrica)' },
  { id: 'Bricolage Grotesque', label: 'Bricolage (Expresiva)' },
  { id: 'Oswald', label: 'Oswald (Condensada / Reels)' },
  { id: 'Playfair Display', label: 'Playfair Display (Editorial)' },
  { id: 'JetBrains Mono', label: 'JetBrains Mono (Técnica)' },
];

const LANGUAGE_OPTIONS = [
  { code: 'es-ES', label: 'Español (España)' },
  { code: 'es-MX', label: 'Español (México)' },
  { code: 'es-AR', label: 'Español (Argentina)' },
  { code: 'en-US', label: 'Inglés (EE. UU.)' },
  { code: 'pt-BR', label: 'Portugués (Brasil)' },
  { code: 'fr-FR', label: 'Francés' },
];

const TEXT_COLOR_SWATCHES = ['#FFFFFF', '#FACC15', '#38BDF8', '#34D399', '#F472B6', '#18181B'];

const GRADIENT_PRESETS = [
  { label: 'Cielo', start: '#60A5FA', end: '#A78BFA' },
  { label: 'Dorado', start: '#FDE047', end: '#F97316' },
  { label: 'Esmeralda', start: '#34D399', end: '#06B6D4' },
  { label: 'Fuego', start: '#FB7185', end: '#F59E0B' },
];

const ANIMATION_OPTIONS: Array<{ id: SubtitleAnimation; label: string }> = [
  { id: 'none', label: 'Estático' },
  { id: 'fade-up', label: 'Aparición' },
  { id: 'pop', label: 'Rebote' },
  { id: 'typewriter', label: 'Máquina' },
  { id: 'karaoke', label: 'Karaoke' },
  { id: 'wave', label: 'Onda' },
];

export function SubtitleStyleControls({
  style,
  onChange,
  mode,
  speechSupported = true,
}: SubtitleStyleControlsProps) {
  const patch = (partial: Partial<SubtitleStyleConfig>) => {
    onChange({ ...style, ...partial });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Studio Engine & Activation */}
      {mode === 'studio' && (
        <section className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Captions className="w-4 h-4 text-blue-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-zinc-100">Dictado a subtítulos</h2>
            </div>
            <button
              type="button"
              data-testid="toggle-subtitles-enabled"
              onClick={() => patch({ enabled: !style.enabled })}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                style.enabled
                  ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                  : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              {style.enabled ? 'Activado' : 'Desactivado'}
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-zinc-300">Motor de transcripción (sin API externa)</span>
            <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Motor de subtítulos">
              <button
                type="button"
                role="radio"
                aria-checked={style.engine === 'web-speech'}
                onClick={() => patch({ engine: 'web-speech' })}
                className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  style.engine === 'web-speech'
                    ? 'bg-blue-600/15 border-blue-500 text-blue-200'
                    : 'bg-[#16181F] border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <div className="text-xs font-medium">Dictado Chrome</div>
                <div className="text-[10px] text-zinc-400">En vivo al hablar</div>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={style.engine === 'local-whisper'}
                onClick={() => patch({ engine: 'local-whisper' })}
                className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  style.engine === 'local-whisper'
                    ? 'bg-blue-600/15 border-blue-500 text-blue-200'
                    : 'bg-[#16181F] border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <div className="text-xs font-medium">IA Local (Whisper)</div>
                <div className="text-[10px] text-zinc-400">En el navegador</div>
              </button>
            </div>
            {style.engine === 'web-speech' && !speechSupported && (
              <p className="text-[11px] text-amber-300/90 leading-snug">
                Este navegador no expone dictado Web Speech nativo; al detener la grabación podrás transcribir con IA Local (Whisper) o usar Google Chrome.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="subtitle-lang-select" className="text-xs text-zinc-300">
                Idioma hablado
              </label>
              <select
                id="subtitle-lang-select"
                value={style.language}
                onChange={(e) => patch({ language: e.target.value })}
                className="w-full px-2 py-1.5 rounded-lg bg-[#0D0E12] border border-zinc-800 text-xs text-zinc-200 cursor-pointer"
              >
                {LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col justify-end">
              <button
                type="button"
                onClick={() => patch({ showSampleOnStage: !style.showSampleOnStage })}
                className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                  style.showSampleOnStage
                    ? 'bg-zinc-800 border-zinc-700 text-zinc-100'
                    : 'bg-[#16181F] border-zinc-800 text-zinc-400'
                }`}
              >
                {style.showSampleOnStage ? 'Muestra visible' : 'Muestra oculta'}
              </button>
            </div>
          </div>

          <p className="text-[11px] text-zinc-400 leading-relaxed">
            Los subtítulos se capturan y editan por separado; se incrustan en el video únicamente al exportar.
          </p>
        </section>
      )}

      {/* Position & Alignment */}
      <section
        className={`flex flex-col gap-3 ${
          mode === 'studio' ? 'pt-4 border-t border-zinc-800/90' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-zinc-200">Posición y alineación</h3>
          <button
            type="button"
            onClick={() =>
              onChange({
                ...createDefaultSubtitleStyle(),
                enabled: style.enabled,
                engine: style.engine,
                language: style.language,
              })
            }
            className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Restablecer estilo</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'top', label: 'Superior' },
              { id: 'center', label: 'Centro' },
              { id: 'bottom', label: 'Inferior' },
            ] as Array<{ id: SubtitlePositionPreset; label: string }>
          ).map((pos) => (
            <button
              key={pos.id}
              type="button"
              onClick={() => onChange(applyPositionPreset(style, pos.id))}
              className={`py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                style.positionPreset === pos.id
                  ? 'bg-blue-600/15 border-blue-500 text-blue-200'
                  : 'bg-[#16181F] border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {pos.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="sub-y-slider" className="text-zinc-300">
                Altura (Y)
              </label>
              <span className="font-mono tabular-nums text-zinc-400">{style.yPercent}%</span>
            </div>
            <input
              id="sub-y-slider"
              type="range"
              min={8}
              max={92}
              step={1}
              value={style.yPercent}
              onChange={(e) => patch({ yPercent: Number(e.target.value) })}
              className="studio-slider w-full"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="sub-width-slider" className="text-zinc-300">
                Ancho máx.
              </label>
              <span className="font-mono tabular-nums text-zinc-400">
                {style.maxWidthPercent}%
              </span>
            </div>
            <input
              id="sub-width-slider"
              type="range"
              min={40}
              max={95}
              step={1}
              value={style.maxWidthPercent}
              onChange={(e) => patch({ maxWidthPercent: Number(e.target.value) })}
              className="studio-slider w-full"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="sub-max-lines-slider" className="text-zinc-300">
              Máximo de filas
            </label>
            <span
              data-testid="subtitle-max-lines-value"
              className="font-mono tabular-nums text-zinc-400"
            >
              {style.maxLines ?? 2} {(style.maxLines ?? 2) === 1 ? 'fila' : 'filas'}
            </span>
          </div>
          <input
            id="sub-max-lines-slider"
            data-testid="subtitle-max-lines-slider"
            type="range"
            min={1}
            max={5}
            step={1}
            value={style.maxLines ?? 2}
            onChange={(e) => patch({ maxLines: Number(e.target.value) })}
            className="studio-slider w-full"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-zinc-300">Alineación</span>
          <div className="flex items-center gap-1 p-0.5 bg-[#16181F] border border-zinc-800 rounded-md">
            {(
              [
                { id: 'left', icon: AlignLeft, label: 'Izquierda' },
                { id: 'center', icon: AlignCenter, label: 'Centrado' },
                { id: 'right', icon: AlignRight, label: 'Derecha' },
              ] as Array<{ id: SubtitleAlign; icon: typeof AlignCenter; label: string }>
            ).map((al) => {
              const Icon = al.icon;
              return (
                <button
                  key={al.id}
                  type="button"
                  aria-label={`Alinear ${al.label}`}
                  onClick={() => patch({ xAlign: al.id })}
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    style.xAlign === al.id
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Font & Typography */}
      <section className="flex flex-col gap-3 pt-4 border-t border-zinc-800/90">
        <h3 className="text-xs font-semibold text-zinc-200">Fuente y tamaño</h3>

        <div className="flex flex-col gap-1">
          <label htmlFor="sub-font-select" className="sr-only">
            Estilo de fuente
          </label>
          <select
            id="sub-font-select"
            value={style.fontFamily}
            onChange={(e) => patch({ fontFamily: e.target.value as SubtitleFontFamily })}
            className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-zinc-800 text-xs text-zinc-200 cursor-pointer"
          >
            {FONT_OPTIONS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="sub-size-slider" className="text-zinc-300">
                Tamaño
              </label>
              <span className="font-mono tabular-nums text-zinc-400">{style.fontSize} px</span>
            </div>
            <input
              id="sub-size-slider"
              type="range"
              min={20}
              max={76}
              step={1}
              value={style.fontSize}
              onChange={(e) => patch({ fontSize: Number(e.target.value) })}
              className="studio-slider w-full"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="sub-spacing-slider" className="text-zinc-300">
                Espaciado
              </label>
              <span className="font-mono tabular-nums text-zinc-400">
                {style.letterSpacing} px
              </span>
            </div>
            <input
              id="sub-spacing-slider"
              type="range"
              min={-1}
              max={8}
              step={0.5}
              value={style.letterSpacing}
              onChange={(e) => patch({ letterSpacing: Number(e.target.value) })}
              className="studio-slider w-full"
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              patch({
                fontWeight:
                  style.fontWeight === 400
                    ? 600
                    : style.fontWeight === 600
                      ? 700
                      : style.fontWeight === 700
                        ? 800
                        : 400,
              })
            }
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md bg-[#16181F] hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-200 cursor-pointer"
          >
            <Bold className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Peso {style.fontWeight}</span>
          </button>

          <button
            type="button"
            onClick={() => patch({ italic: !style.italic })}
            className={`inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-md border text-xs cursor-pointer ${
              style.italic
                ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                : 'bg-[#16181F] border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Italic className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cursiva</span>
          </button>

          <button
            type="button"
            onClick={() => patch({ uppercase: !style.uppercase })}
            className={`py-1.5 px-2.5 rounded-md border text-xs font-medium cursor-pointer ${
              style.uppercase
                ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                : 'bg-[#16181F] border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            MAYÚS
          </button>
        </div>
      </section>

      {/* Color & Gradients */}
      <section className="flex flex-col gap-3 pt-4 border-t border-zinc-800/90">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-zinc-200">Color y degradado</h3>
          <button
            type="button"
            onClick={() => patch({ useGradient: !style.useGradient })}
            className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
              style.useGradient
                ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                : 'bg-zinc-800 text-zinc-400'
            }`}
          >
            {style.useGradient ? 'Degradado activo' : 'Color sólido'}
          </button>
        </div>

        {!style.useGradient ? (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {TEXT_COLOR_SWATCHES.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Color de texto ${color}`}
                  onClick={() => patch({ textColor: color })}
                  style={{ backgroundColor: color }}
                  className={`w-5 h-5 rounded-full border cursor-pointer ${
                    style.textColor.toLowerCase() === color.toLowerCase()
                      ? 'border-blue-400 scale-110'
                      : 'border-zinc-700'
                  }`}
                />
              ))}
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer">
              <span>Otro</span>
              <input
                type="color"
                aria-label="Selector de color de texto"
                value={style.textColor}
                onChange={(e) => patch({ textColor: e.target.value })}
                className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
              />
            </label>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <div className="grid grid-cols-4 gap-1.5">
              {GRADIENT_PRESETS.map((gp) => (
                <button
                  key={gp.label}
                  type="button"
                  onClick={() =>
                    patch({ gradientStart: gp.start, gradientEnd: gp.end })
                  }
                  className="py-1 px-1.5 rounded bg-[#16181F] hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{
                      background: `linear-gradient(135deg, ${gp.start}, ${gp.end})`,
                    }}
                  />
                  <span className="truncate">{gp.label}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-[11px] text-zinc-300">
                <span>Inicio</span>
                <input
                  type="color"
                  aria-label="Color inicial del degradado"
                  value={style.gradientStart}
                  onChange={(e) => patch({ gradientStart: e.target.value })}
                  className="w-6 h-6 rounded bg-transparent cursor-pointer"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-zinc-300">
                <span>Fin</span>
                <input
                  type="color"
                  aria-label="Color final del degradado"
                  value={style.gradientEnd}
                  onChange={(e) => patch({ gradientEnd: e.target.value })}
                  className="w-6 h-6 rounded bg-transparent cursor-pointer"
                />
              </label>
              <div className="flex-1 flex items-center gap-2">
                <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                  {style.gradientAngle}°
                </span>
                <input
                  type="range"
                  aria-label="Ángulo del degradado"
                  min={0}
                  max={180}
                  step={15}
                  value={style.gradientAngle}
                  onChange={(e) => patch({ gradientAngle: Number(e.target.value) })}
                  className="studio-slider flex-1"
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Text Effects: Outline, Shadow, 3D, Glow, Highlight */}
      <section className="flex flex-col gap-3 pt-4 border-t border-zinc-800/90">
        <h3 className="text-xs font-semibold text-zinc-200">Efectos de texto</h3>

        {/* Outline */}
        <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-[#16181F] border border-zinc-800/80">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-200">Contorno (Outline)</span>
            <button
              type="button"
              onClick={() => patch({ outlineEnabled: !style.outlineEnabled })}
              className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                style.outlineEnabled
                  ? 'bg-blue-600/20 text-blue-300'
                  : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              {style.outlineEnabled ? 'Sí' : 'No'}
            </button>
          </div>
          {style.outlineEnabled && (
            <div className="flex items-center gap-2.5">
              <input
                type="color"
                aria-label="Color de contorno"
                value={style.outlineColor}
                onChange={(e) => patch({ outlineColor: e.target.value })}
                className="w-6 h-6 rounded bg-transparent cursor-pointer shrink-0"
              />
              <input
                type="range"
                aria-label="Grosor del contorno"
                min={1}
                max={12}
                step={1}
                value={style.outlineWidth}
                onChange={(e) => patch({ outlineWidth: Number(e.target.value) })}
                className="studio-slider flex-1"
              />
              <span className="text-[11px] font-mono tabular-nums text-zinc-400 w-9 text-right">
                {style.outlineWidth}px
              </span>
            </div>
          )}
        </div>

        {/* Drop Shadow */}
        <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-[#16181F] border border-zinc-800/80">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-200">Sombra</span>
            <button
              type="button"
              onClick={() => patch({ shadowEnabled: !style.shadowEnabled })}
              className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                style.shadowEnabled
                  ? 'bg-blue-600/20 text-blue-300'
                  : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              {style.shadowEnabled ? 'Sí' : 'No'}
            </button>
          </div>
          {style.shadowEnabled && (
            <div className="flex items-center gap-2.5">
              <input
                type="color"
                aria-label="Color de sombra"
                value={style.shadowColor}
                onChange={(e) => patch({ shadowColor: e.target.value })}
                className="w-6 h-6 rounded bg-transparent cursor-pointer shrink-0"
              />
              <input
                type="range"
                aria-label="Desenfoque de sombra"
                min={0}
                max={24}
                step={1}
                value={style.shadowBlur}
                onChange={(e) => patch({ shadowBlur: Number(e.target.value) })}
                className="studio-slider flex-1"
              />
              <span className="text-[11px] font-mono tabular-nums text-zinc-400 w-9 text-right">
                {style.shadowBlur}px
              </span>
            </div>
          )}
        </div>

        {/* 3D Extrusion */}
        <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-[#16181F] border border-zinc-800/80">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-200">Efecto 3D (Extrusión)</span>
            <button
              type="button"
              data-testid="toggle-3d-effect"
              onClick={() => patch({ effect3dEnabled: !style.effect3dEnabled })}
              className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                style.effect3dEnabled
                  ? 'bg-blue-600/20 text-blue-300'
                  : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              {style.effect3dEnabled ? 'Sí' : 'No'}
            </button>
          </div>
          {style.effect3dEnabled && (
            <div className="flex items-center gap-2.5">
              <input
                type="color"
                aria-label="Color de extrusión 3D"
                value={style.effect3dColor}
                onChange={(e) => patch({ effect3dColor: e.target.value })}
                className="w-6 h-6 rounded bg-transparent cursor-pointer shrink-0"
              />
              <input
                type="range"
                aria-label="Profundidad 3D"
                min={1}
                max={10}
                step={1}
                value={style.effect3dDepth}
                onChange={(e) => patch({ effect3dDepth: Number(e.target.value) })}
                className="studio-slider flex-1"
              />
              <span className="text-[11px] font-mono tabular-nums text-zinc-400 w-9 text-right">
                {style.effect3dDepth}x
              </span>
            </div>
          )}
        </div>

        {/* Glow */}
        <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-[#16181F] border border-zinc-800/80">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-200">Resplandor (Glow)</span>
            <button
              type="button"
              onClick={() => patch({ glowEnabled: !style.glowEnabled })}
              className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                style.glowEnabled
                  ? 'bg-blue-600/20 text-blue-300'
                  : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              {style.glowEnabled ? 'Sí' : 'No'}
            </button>
          </div>
          {style.glowEnabled && (
            <div className="flex items-center gap-2.5">
              <input
                type="color"
                aria-label="Color de resplandor"
                value={style.glowColor}
                onChange={(e) => patch({ glowColor: e.target.value })}
                className="w-6 h-6 rounded bg-transparent cursor-pointer shrink-0"
              />
              <input
                type="range"
                aria-label="Intensidad de resplandor"
                min={4}
                max={32}
                step={2}
                value={style.glowBlur}
                onChange={(e) => patch({ glowBlur: Number(e.target.value) })}
                className="studio-slider flex-1"
              />
              <span className="text-[11px] font-mono tabular-nums text-zinc-400 w-9 text-right">
                {style.glowBlur}px
              </span>
            </div>
          )}
        </div>

        {/* Highlight Box / Word Pill Background */}
        <div className="flex flex-col gap-2.5 p-2.5 rounded-lg bg-[#16181F] border border-zinc-800/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-200 whitespace-nowrap">Fondo de subtítulos</span>
            <div className="flex items-center gap-1" role="radiogroup" aria-label="Estilo de fondo de subtítulos">
              {(
                [
                  { id: 'none', label: 'Sin fondo' },
                  { id: 'box', label: 'Caja' },
                  { id: 'word-pill', label: 'Palabra' },
                ] as Array<{ id: SubtitleHighlightMode; label: string }>
              ).map((hm) => (
                <button
                  key={hm.id}
                  type="button"
                  role="radio"
                  aria-checked={style.highlightMode === hm.id}
                  data-testid={`subtitle-bg-mode-${hm.id}`}
                  onClick={() =>
                    patch({
                      highlightMode: hm.id,
                      ...(hm.id !== 'none' && style.highlightOpacity <= 0
                        ? { highlightOpacity: 0.65 }
                        : {}),
                    })
                  }
                  className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                    style.highlightMode === hm.id
                      ? 'bg-blue-600/20 text-blue-300'
                      : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {hm.label}
                </button>
              ))}
            </div>
          </div>

          {style.highlightMode === 'none' ? (
            <p className="text-[11px] text-zinc-400">
              Transparente al 100% (sin recuadro detrás del texto).
            </p>
          ) : (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2.5">
                <input
                  type="color"
                  aria-label="Color de fondo"
                  value={style.highlightColor}
                  onChange={(e) => patch({ highlightColor: e.target.value })}
                  className="w-6 h-6 rounded bg-transparent cursor-pointer shrink-0"
                />
                <input
                  type="range"
                  data-testid="subtitle-bg-opacity-slider"
                  aria-label="Opacidad de fondo"
                  min={0}
                  max={1}
                  step={0.05}
                  value={style.highlightOpacity}
                  onChange={(e) => patch({ highlightOpacity: Number(e.target.value) })}
                  className="studio-slider flex-1"
                />
                <span
                  data-testid="subtitle-bg-opacity-value"
                  className="text-[11px] font-mono tabular-nums text-zinc-400 w-9 text-right"
                >
                  {Math.round(style.highlightOpacity * 100)}%
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="sub-bg-radius-slider" className="text-zinc-400">
                      Redondez
                    </label>
                    <span className="font-mono tabular-nums text-zinc-400">
                      {style.highlightRadius}px
                    </span>
                  </div>
                  <input
                    id="sub-bg-radius-slider"
                    type="range"
                    min={0}
                    max={24}
                    step={1}
                    value={style.highlightRadius}
                    onChange={(e) => patch({ highlightRadius: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="sub-bg-padding-slider" className="text-zinc-400">
                      Relleno
                    </label>
                    <span className="font-mono tabular-nums text-zinc-400">
                      {style.highlightPadding}px
                    </span>
                  </div>
                  <input
                    id="sub-bg-padding-slider"
                    type="range"
                    min={4}
                    max={24}
                    step={1}
                    value={style.highlightPadding}
                    onChange={(e) => patch({ highlightPadding: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Animations */}
      <section className="flex flex-col gap-2.5 pt-4 border-t border-zinc-800/90">
        <h3 className="text-xs font-semibold text-zinc-200">Animación de subtítulos</h3>
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Animación de subtítulos">
          {ANIMATION_OPTIONS.map((anim) => (
            <button
              key={anim.id}
              type="button"
              role="radio"
              aria-checked={style.animation === anim.id}
              onClick={() => patch({ animation: anim.id })}
              className={`py-1.5 px-2 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                style.animation === anim.id
                  ? 'bg-blue-600/15 border-blue-500 text-blue-200'
                  : 'bg-[#16181F] border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {anim.label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
