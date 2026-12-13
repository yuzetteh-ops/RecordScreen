import { useCallback, useEffect, useRef, useState } from 'react';
import { ExportLibraryView } from './components/ExportLibraryView';
import { InspectorPanel } from './components/InspectorPanel';
import { StageViewport } from './components/StageViewport';
import { TopBar } from './components/TopBar';
import { useMediaDevices } from './hooks/useMediaDevices';
import { useSpeechDictation } from './hooks/useSpeechDictation';
import type {
  CameraOverlayState,
  CaptureSurfaceMode,
  CropRegion,
  OutputSettings,
  RecordedClip,
  RecordingState,
  SubtitleCue,
  SubtitleStyleConfig,
  WorkspaceTab,
} from './types/studio';
import { renderCompositorFrame } from './utils/compositor';
import { pickSupportedRecorderMimeType } from './utils/exportFormats';
import { createDefaultPolygonConfig } from './utils/maskGeometry';
import { renderStageSubtitlePreview } from './utils/subtitleRenderer';
import { createDefaultSubtitleStyle, normalizeCueOrder } from './utils/subtitleUtils';

const INITIAL_CAMERA_OVERLAY: CameraOverlayState = {
  enabled: true,
  x: 0.86,
  y: 0.78,
  widthFraction: 0.22,
  opacity: 1,
  mirrored: true,
  mask: {
    preset: 'circle',
    cornerRadiusPercent: 20,
    aspectRatio: '1:1',
    polygon: createDefaultPolygonConfig(),
    borderWidth: 2,
    borderColor: '#3B82F6',
  },
};

const INITIAL_CROP_REGION: CropRegion = {
  x: 0.1,
  y: 0.1,
  width: 0.8,
  height: 0.8,
};

export default function App() {
  const media = useMediaDevices();
  const dictation = useSpeechDictation();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('studio');
  const [captureMode, setCaptureMode] = useState<CaptureSurfaceMode>('screen');
  const [cropRegion, setCropRegion] = useState<CropRegion>(INITIAL_CROP_REGION);
  const [previewCroppedOutput, setPreviewCroppedOutput] = useState(false);
  const [cameraOverlay, setCameraOverlay] = useState<CameraOverlayState>(
    INITIAL_CAMERA_OVERLAY
  );
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyleConfig>(() =>
    createDefaultSubtitleStyle()
  );
  const [testSignalEnabled, setTestSignalEnabled] = useState(false);
  const [outputSettings, setOutputSettings] = useState<OutputSettings>({
    resolution: '1080p',
    fps: 30,
  });

  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [clips, setClips] = useState<RecordedClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [pendingWhisperClipId, setPendingWhisperClipId] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const recordingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const activeStartTimeRef = useRef<number>(0);
  const accumulatedMsRef = useRef<number>(0);
  const recordingStateRef = useRef<RecordingState>('idle');
  const capturedCuesRef = useRef<SubtitleCue[]>([]);
  const lastFinalTextRef = useRef<{ text: string; untilMs: number }>({
    text: '',
    untilMs: 0,
  });

  // Keep latest studio state in a ref for smooth animation loop without re-subscribing
  const renderStateRef = useRef({
    captureMode,
    cropRegion,
    previewCroppedOutput,
    cameraOverlay,
    subtitleStyle,
    liveInterimText: '',
    testSignalEnabled,
    hasScreenStream: false,
    hasCameraStream: false,
    outputSettings,
  });

  useEffect(() => {
    renderStateRef.current = {
      captureMode,
      cropRegion,
      previewCroppedOutput,
      cameraOverlay,
      subtitleStyle,
      liveInterimText: dictation.liveInterimText,
      testSignalEnabled,
      hasScreenStream: Boolean(media.screenStream),
      hasCameraStream: Boolean(media.cameraStream),
      outputSettings,
    };
  }, [
    captureMode,
    cropRegion,
    previewCroppedOutput,
    cameraOverlay,
    subtitleStyle,
    dictation.liveInterimText,
    testSignalEnabled,
    media.screenStream,
    media.cameraStream,
    outputSettings,
  ]);

  useEffect(() => {
    recordingStateRef.current = recordingState;
  }, [recordingState]);

  // Attach media streams to hidden <video> elements
  useEffect(() => {
    const vid = screenVideoRef.current;
    if (!vid) return;
    vid.srcObject = media.screenStream;
    if (media.screenStream) {
      vid.play().catch(() => {});
    }
  }, [media.screenStream]);

  useEffect(() => {
    const vid = cameraVideoRef.current;
    if (!vid) return;
    vid.srcObject = media.cameraStream;
    if (media.cameraStream) {
      vid.play().catch(() => {});
    }
  }, [media.cameraStream]);

  // Create offscreen recording canvas once
  useEffect(() => {
    if (!recordingCanvasRef.current) {
      recordingCanvasRef.current = document.createElement('canvas');
    }
  }, []);

  const lastRecDrawTimeRef = useRef<number>(0);

  const drawRecordingCanvasFrame = useCallback((timeMs: number) => {
    const state = renderStateRef.current;
    const recCanvas = recordingCanvasRef.current;
    if (recordingStateRef.current !== 'recording' || !recCanvas) return;

    const frameInterval = 1000 / state.outputSettings.fps;
    if (timeMs - lastRecDrawTimeRef.current < frameInterval - 4) return;
    lastRecDrawTimeRef.current = timeMs;

    const targetHeight = state.outputSettings.resolution === '1080p' ? 1080 : 720;
    const targetWidth = state.outputSettings.resolution === '1080p' ? 1920 : 1280;
    if (recCanvas.width !== targetWidth || recCanvas.height !== targetHeight) {
      recCanvas.width = targetWidth;
      recCanvas.height = targetHeight;
    }
    const rCtx = recCanvas.getContext('2d');
    if (rCtx) {
      renderCompositorFrame({
        ctx: rCtx,
        width: recCanvas.width,
        height: recCanvas.height,
        screenVideo: screenVideoRef.current,
        hasScreenStream: state.hasScreenStream,
        cameraVideo: cameraVideoRef.current,
        hasCameraStream: state.hasCameraStream,
        testSignalEnabled: state.testSignalEnabled,
        captureMode: state.captureMode,
        cropRegion: state.cropRegion,
        applyCropToOutput: state.captureMode === 'custom',
        cameraOverlay: state.cameraOverlay,
        timeMs,
      });
    }
  }, []);

  // Main Compositor Loop (paced to configured FPS for smooth performance)
  useEffect(() => {
    let rafId = 0;
    let lastDrawTime = 0;

    const loop = (timeMs: number) => {
      const state = renderStateRef.current;
      const frameInterval = 1000 / state.outputSettings.fps;

      if (timeMs - lastDrawTime >= frameInterval - 2) {
        lastDrawTime = timeMs;
        const isRec = recordingStateRef.current === 'recording';
        const recCanvas = recordingCanvasRef.current;
        const previewCanvas = previewCanvasRef.current;

        if (isRec) {
          drawRecordingCanvasFrame(timeMs);
        }

        if (previewCanvas) {
          if (previewCanvas.width !== 1280 || previewCanvas.height !== 720) {
            previewCanvas.width = 1280;
            previewCanvas.height = 720;
          }
          const pCtx = previewCanvas.getContext('2d');
          if (pCtx) {
            if (isRec && recCanvas && (state.captureMode !== 'custom' || state.previewCroppedOutput)) {
              pCtx.drawImage(recCanvas, 0, 0, previewCanvas.width, previewCanvas.height);
            } else {
              renderCompositorFrame({
                ctx: pCtx,
                width: previewCanvas.width,
                height: previewCanvas.height,
                screenVideo: screenVideoRef.current,
                hasScreenStream: state.hasScreenStream,
                cameraVideo: cameraVideoRef.current,
                hasCameraStream: state.hasCameraStream,
                testSignalEnabled: state.testSignalEnabled,
                captureMode: state.captureMode,
                cropRegion: state.cropRegion,
                applyCropToOutput: state.previewCroppedOutput,
                cameraOverlay: state.cameraOverlay,
                timeMs,
              });
            }

            // Render live subtitle style/dictation preview ONLY on previewCanvasRef
            // so subtitles are NOT burned into recordingCanvasRef until export.
            const liveText =
              state.liveInterimText ||
              (isRec && timeMs < lastFinalTextRef.current.untilMs
                ? lastFinalTextRef.current.text
                : '');
            renderStageSubtitlePreview(
              pCtx,
              previewCanvas.width,
              previewCanvas.height,
              state.subtitleStyle,
              liveText,
              timeMs,
              isRec
            );
          }
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [drawRecordingCanvasFrame]);

  // Background frame pump while recording so MediaRecorder keeps receiving frames even if tab is switched or rAF is throttled
  useEffect(() => {
    if (recordingState !== 'recording') return;
    const intervalMs = Math.max(16, Math.round(1000 / outputSettings.fps));
    const timer = window.setInterval(() => {
      drawRecordingCanvasFrame(performance.now());
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [recordingState, outputSettings.fps, drawRecordingCanvasFrame]);

  // Recording elapsed timer (updates state only when displayed second changes)
  useEffect(() => {
    if (recordingState !== 'recording') return;
    const interval = window.setInterval(() => {
      const nextMs = accumulatedMsRef.current + (performance.now() - activeStartTimeRef.current);
      setElapsedMs((prevMs) =>
        Math.floor(nextMs / 1000) !== Math.floor(prevMs / 1000) ? nextMs : prevMs
      );
    }, 200);
    return () => window.clearInterval(interval);
  }, [recordingState]);

  const handleToggleCameraStream = useCallback(async () => {
    if (media.cameraStream) {
      media.stopCamera();
    } else {
      await media.startCamera(media.selectedCameraId);
    }
  }, [media]);

  const handleSelectCameraId = useCallback(
    async (id: string) => {
      media.setSelectedCameraId(id);
      if (media.cameraStream) {
        await media.startCamera(id);
      }
    },
    [media]
  );

  const handleToggleMicStream = useCallback(async () => {
    if (media.micStream) {
      media.stopMic();
    } else {
      await media.startMic(media.selectedMicId);
    }
  }, [media]);

  const handleSelectMicId = useCallback(
    async (id: string) => {
      media.setSelectedMicId(id);
      if (media.micStream) {
        await media.startMic(id);
      }
    },
    [media]
  );

  const handleStartRecording = useCallback(async () => {
    if (recordingState !== 'idle') return;

    const hasAnyVisual =
      Boolean(media.screenStream) || Boolean(media.cameraStream) || testSignalEnabled;

    if (!hasAnyVisual) {
      const stream = await media.startScreenShare(captureMode);
      if (!stream) return;
    }

    setActiveTab('studio');

    const recCanvas = recordingCanvasRef.current;
    if (!recCanvas) return;

    const targetHeight = outputSettings.resolution === '1080p' ? 1080 : 720;
    const targetWidth = outputSettings.resolution === '1080p' ? 1920 : 1280;
    recCanvas.width = targetWidth;
    recCanvas.height = targetHeight;

    // Draw immediate initial frame so stream has valid pixels at t=0
    const rCtx = recCanvas.getContext('2d');
    if (rCtx) {
      renderCompositorFrame({
        ctx: rCtx,
        width: targetWidth,
        height: targetHeight,
        screenVideo: screenVideoRef.current,
        hasScreenStream: Boolean(media.screenStream),
        cameraVideo: cameraVideoRef.current,
        hasCameraStream: Boolean(media.cameraStream),
        testSignalEnabled,
        captureMode,
        cropRegion,
        applyCropToOutput: captureMode === 'custom',
        cameraOverlay,
        timeMs: performance.now(),
      });
    }

    const canvasStream = recCanvas.captureStream(outputSettings.fps);
    const mixedAudioTrack = media.buildMixedAudioTrack();
    if (mixedAudioTrack) {
      canvasStream.addTrack(mixedAudioTrack);
    }

    const mimeType = pickSupportedRecorderMimeType(Boolean(mixedAudioTrack));
    chunksRef.current = [];
    accumulatedMsRef.current = 0;
    lastRecDrawTimeRef.current = 0;
    capturedCuesRef.current = [];
    lastFinalTextRef.current = { text: '', untilMs: 0 };
    setElapsedMs(0);

    const recorder = new MediaRecorder(canvasStream, {
      mimeType,
      videoBitsPerSecond: outputSettings.resolution === '1080p' ? 6_000_000 : 3_500_000,
    });

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    const capturedMode = captureMode;
    const capturedSubtitleStyle: SubtitleStyleConfig = { ...subtitleStyle };

    recorder.onstop = () => {
      const finalDuration = accumulatedMsRef.current;

      const blob = new Blob(chunksRef.current, { type: mimeType });
      const url = URL.createObjectURL(blob);
      const id = `clip-${Date.now()}`;
      const newClip: RecordedClip = {
        id,
        name: `Grabación ${new Date().toLocaleTimeString('es-ES', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })}`,
        blob,
        url,
        mimeType,
        durationMs: Math.max(1000, finalDuration),
        sizeBytes: blob.size,
        width: targetWidth,
        height: targetHeight,
        createdAt: Date.now(),
        captureMode: capturedMode,
        subtitles: normalizeCueOrder(capturedCuesRef.current),
        subtitleStyle: capturedSubtitleStyle,
      };

      setClips((prev) => [newClip, ...prev]);
      setSelectedClipId(id);
      recordingStateRef.current = 'idle';
      setRecordingState('idle');
      setElapsedMs(0);
      if (capturedSubtitleStyle.enabled && capturedSubtitleStyle.engine === 'local-whisper') {
        setPendingWhisperClipId(id);
      }
      setActiveTab('library');
    };

    mediaRecorderRef.current = recorder;
    activeStartTimeRef.current = performance.now();
    recordingStateRef.current = 'recording';
    recorder.start(250);
    setRecordingState('recording');

    // Immediately push an initial post-start frame so MediaRecorder emits chunks right away
    lastRecDrawTimeRef.current = 0;
    drawRecordingCanvasFrame(performance.now());
    const videoTrack = canvasStream.getVideoTracks()[0] as
      | (MediaStreamTrack & { requestFrame?: () => void })
      | undefined;
    try {
      videoTrack?.requestFrame?.();
    } catch {
      // ignore if requestFrame is unavailable
    }

    if (subtitleStyle.enabled && subtitleStyle.engine === 'web-speech') {
      const getActiveElapsedMs = () =>
        accumulatedMsRef.current +
        (recordingStateRef.current === 'recording'
          ? performance.now() - activeStartTimeRef.current
          : 0);

      dictation.startDictation(subtitleStyle.language, getActiveElapsedMs, (cue) => {
        capturedCuesRef.current.push(cue);
        lastFinalTextRef.current = {
          text: cue.text,
          untilMs: performance.now() + 2600,
        };
      });
    }
  }, [
    recordingState,
    media,
    testSignalEnabled,
    captureMode,
    outputSettings,
    cropRegion,
    cameraOverlay,
    subtitleStyle,
    dictation,
  ]);

  const handlePauseRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state !== 'recording') return;
    dictation.pauseDictation();
    rec.pause();
    accumulatedMsRef.current += performance.now() - activeStartTimeRef.current;
    setElapsedMs(accumulatedMsRef.current);
    recordingStateRef.current = 'paused';
    setRecordingState('paused');
  }, [dictation]);

  const handleResumeRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state !== 'paused') return;
    rec.resume();
    activeStartTimeRef.current = performance.now();
    recordingStateRef.current = 'recording';
    setRecordingState('recording');
    if (subtitleStyle.enabled && subtitleStyle.engine === 'web-speech') {
      dictation.resumeDictation();
    }
  }, [dictation, subtitleStyle.enabled, subtitleStyle.engine]);

  const handleStopRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    if (rec.state === 'recording') {
      lastRecDrawTimeRef.current = 0;
      drawRecordingCanvasFrame(performance.now());
      accumulatedMsRef.current += performance.now() - activeStartTimeRef.current;
    }
    recordingStateRef.current = 'idle';
    dictation.stopDictation();
    try {
      if (rec.state === 'recording') {
        rec.requestData();
      }
    } catch {
      // ignore
    }
    rec.stop();
  }, [dictation, drawRecordingCanvasFrame]);

  const handleDeleteClip = useCallback((id: string) => {
    setClips((prev) => {
      const target = prev.find((c) => c.id === id);
      if (target) {
        URL.revokeObjectURL(target.url);
      }
      const next = prev.filter((c) => c.id !== id);
      setSelectedClipId((curr) => (curr === id ? (next[0]?.id ?? null) : curr));
      return next;
    });
  }, []);

  const handleUpdateClip = useCallback((id: string, patch: Partial<RecordedClip>) => {
    setClips((prev) =>
      prev.map((clip) => (clip.id === id ? { ...clip, ...patch } : clip))
    );
  }, []);

  return (
    <div
      className="min-h-screen h-screen flex flex-col bg-[#09090B] text-zinc-100 overflow-hidden"
      data-recording-state={recordingState}
    >
      {/* Hidden hardware video elements feeding the Canvas compositor */}
      <video ref={screenVideoRef} muted playsInline autoPlay className="hidden" />
      <video ref={cameraVideoRef} muted playsInline autoPlay className="hidden" />

      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        clipCount={clips.length}
        recordingState={recordingState}
        elapsedMs={elapsedMs}
        canRecord={true}
        onStartRecording={handleStartRecording}
        onPauseRecording={handlePauseRecording}
        onResumeRecording={handleResumeRecording}
        onStopRecording={handleStopRecording}
      />

      {activeTab === 'studio' ? (
        <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          <StageViewport
            canvasRef={previewCanvasRef}
            captureMode={captureMode}
            onChangeCaptureMode={async (mode) => {
              setCaptureMode(mode);
              if (mode !== 'custom') setPreviewCroppedOutput(false);
              if (
                recordingState === 'idle' &&
                (mode === 'screen' || mode === 'window') &&
                (!media.screenStream || mode !== captureMode)
              ) {
                await media.startScreenShare(mode);
              }
            }}
            cropRegion={cropRegion}
            onChangeCropRegion={setCropRegion}
            previewCroppedOutput={previewCroppedOutput}
            onTogglePreviewCroppedOutput={() => setPreviewCroppedOutput((v) => !v)}
            cameraOverlay={cameraOverlay}
            onChangeCameraOverlay={setCameraOverlay}
            hasScreenStream={Boolean(media.screenStream)}
            screenSourceLabel={media.screenSourceLabel}
            isDisplayCaptureBlocked={media.isDisplayCaptureBlocked}
            hasCameraStream={Boolean(media.cameraStream)}
            hasMicStream={Boolean(media.micStream)}
            hasSystemAudio={media.hasSystemAudio}
            testSignalEnabled={testSignalEnabled}
            onToggleTestSignal={() => setTestSignalEnabled((v) => !v)}
            onRequestScreenShare={(overrideMode) =>
              media.startScreenShare(overrideMode ?? captureMode)
            }
            onStopScreenShare={media.stopScreenShare}
            onToggleCameraStream={handleToggleCameraStream}
            onToggleMicStream={handleToggleMicStream}
            videoDevices={media.videoDevices}
            audioDevices={media.audioDevices}
            selectedCameraId={media.selectedCameraId}
            selectedMicId={media.selectedMicId}
            onSelectCameraId={handleSelectCameraId}
            onSelectMicId={handleSelectMicId}
            micEnabled={media.micEnabled}
            onToggleMicMute={() => media.setMicEnabled(!media.micEnabled)}
            systemAudioEnabled={media.systemAudioEnabled}
            onToggleSystemAudio={() =>
              media.setSystemAudioEnabled(!media.systemAudioEnabled)
            }
            micGain={media.micGain}
            onChangeMicGain={media.setMicGain}
            systemAudioGain={media.systemAudioGain}
            onChangeSystemAudioGain={media.setSystemAudioGain}
            micLevel={media.micLevel}
            systemLevel={media.systemLevel}
            onRefreshDevices={media.refreshDevices}
            outputSettings={outputSettings}
            onChangeOutputSettings={setOutputSettings}
            recordingState={recordingState}
            permissionError={media.permissionError ?? dictation.dictationError}
            onDismissError={() => {
              media.clearError();
              dictation.clearDictationError();
            }}
          />

          <InspectorPanel
            cameraOverlay={cameraOverlay}
            onChangeCameraOverlay={setCameraOverlay}
            captureMode={captureMode}
            cropRegion={cropRegion}
            onChangeCropRegion={setCropRegion}
            subtitleStyle={subtitleStyle}
            onChangeSubtitleStyle={setSubtitleStyle}
            speechSupported={dictation.isSupported}
          />
        </main>
      ) : (
        <main className="flex-1 min-h-0 flex overflow-hidden">
          <ExportLibraryView
            clips={clips}
            selectedClipId={selectedClipId}
            onSelectClip={setSelectedClipId}
            onDeleteClip={handleDeleteClip}
            onUpdateClip={handleUpdateClip}
            onBackToStudio={() => setActiveTab('studio')}
            pendingWhisperClipId={pendingWhisperClipId}
            onClearPendingWhisper={() => setPendingWhisperClipId(null)}
          />
        </main>
      )}
    </div>
  );
}
