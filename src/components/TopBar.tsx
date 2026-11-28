import { Pause, Play, Radio, Square, Video } from 'lucide-react';
import type { RecordingState, WorkspaceTab } from '../types/studio';
import { formatDuration } from '../utils/maskGeometry';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  clipCount: number;
  recordingState: RecordingState;
  elapsedMs: number;
  canRecord: boolean;
  onStartRecording: () => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onStopRecording: () => void;
}

export function TopBar({
  activeTab,
  onSelectTab,
  clipCount,
  recordingState,
  elapsedMs,
  canRecord,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onStopRecording,
}: TopBarProps) {
  return (
    <header className="h-16 border-b border-zinc-800/90 bg-[#0D0E12] px-6 flex items-center justify-between gap-8 shrink-0">
      {/* Zone 1: Brand wordmark */}
      <div className="flex items-center gap-2.5 shrink-0">
        <span className="w-7 h-7 rounded-lg bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
          <Video className="w-4 h-4" aria-hidden="true" />
        </span>
        <span className="text-base font-semibold tracking-tight text-zinc-100 whitespace-nowrap">
          Enfoke Studio
        </span>
      </div>

      {/* Zone 2: Primary workspace navigation */}
      <nav aria-label="Navegación principal" className="flex items-center gap-1 p-1 bg-zinc-900/90 border border-zinc-800 rounded-lg shrink-0">
        <button
          type="button"
          onClick={() => onSelectTab('studio')}
          className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'studio'
              ? 'bg-zinc-800 text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          Estudio de captura
        </button>
        <button
          type="button"
          onClick={() => onSelectTab('library')}
          className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'library'
              ? 'bg-zinc-800 text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          {clipCount > 0 ? `Biblioteca y exportación (${clipCount})` : 'Biblioteca y exportación'}
        </button>
      </nav>

      {/* Zone 3: Recording status & primary action */}
      <div className="flex items-center gap-3 shrink-0">
        {recordingState !== 'idle' && (
          <div
            className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 shrink-0"
            data-testid="recording-status-indicator"
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                recordingState === 'recording' ? 'bg-red-500' : 'bg-amber-400'
              }`}
              aria-hidden="true"
            />
            <span className="text-xs font-medium text-zinc-300 whitespace-nowrap w-14">
              {recordingState === 'recording' ? 'Grabando' : 'Pausada'}
            </span>
            <span
              className="text-xs font-mono tabular-nums text-zinc-100 min-w-[46px] text-right"
              data-testid="recording-timer"
            >
              {formatDuration(elapsedMs)}
            </span>
          </div>
        )}

        {recordingState === 'idle' ? (
          <button
            type="button"
            onClick={onStartRecording}
            disabled={!canRecord}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Radio className="w-4 h-4" aria-hidden="true" />
            <span>Iniciar grabación</span>
          </button>
        ) : (
          <div className="flex items-center gap-2">
            {recordingState === 'recording' ? (
              <button
                type="button"
                onClick={onPauseRecording}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Pause className="w-4 h-4" aria-hidden="true" />
                <span>Pausar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onResumeRecording}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                <span>Reanudar</span>
              </button>
            )}
            <button
              type="button"
              onClick={onStopRecording}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Detener</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
