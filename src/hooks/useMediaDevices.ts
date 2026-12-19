import { useCallback, useEffect, useRef, useState } from 'react';
import type { CaptureSurfaceMode, MediaDeviceOption } from '../types/studio';

export interface MediaDevicesState {
  videoDevices: MediaDeviceOption[];
  audioDevices: MediaDeviceOption[];
  selectedCameraId: string;
  selectedMicId: string;
  screenStream: MediaStream | null;
  cameraStream: MediaStream | null;
  micStream: MediaStream | null;
  hasSystemAudio: boolean;
  micEnabled: boolean;
  systemAudioEnabled: boolean;
  micGain: number;
  systemAudioGain: number;
  micLevel: number;
  systemLevel: number;
  permissionError: string | null;
  screenSourceLabel: string | null;
  isDisplayCaptureBlocked: boolean;
  setSelectedCameraId: (id: string) => void;
  setSelectedMicId: (id: string) => void;
  setMicEnabled: (enabled: boolean) => void;
  setSystemAudioEnabled: (enabled: boolean) => void;
  setMicGain: (gain: number) => void;
  setSystemAudioGain: (gain: number) => void;
  refreshDevices: () => Promise<void>;
  startScreenShare: (mode: CaptureSurfaceMode) => Promise<MediaStream | null>;
  stopScreenShare: () => void;
  startCamera: (deviceId?: string) => Promise<MediaStream | null>;
  stopCamera: () => void;
  startMic: (deviceId?: string) => Promise<MediaStream | null>;
  stopMic: () => void;
  buildMixedAudioTrack: () => MediaStreamTrack | null;
  clearError: () => void;
}

export function useMediaDevices(): MediaDevicesState {
  const [videoDevices, setVideoDevices] = useState<MediaDeviceOption[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [selectedMicId, setSelectedMicId] = useState<string>('');

  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [micStream, setMicStream] = useState<MediaStream | null>(null);

  const [hasSystemAudio, setHasSystemAudio] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [systemAudioEnabled, setSystemAudioEnabled] = useState(true);
  const [micGain, setMicGain] = useState(1.0);
  const [systemAudioGain, setSystemAudioGain] = useState(1.0);
  const [micLevel, setMicLevel] = useState(0);
  const [systemLevel, setSystemLevel] = useState(0);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [screenSourceLabel, setScreenSourceLabel] = useState<string | null>(null);
  const [isDisplayCaptureBlocked, setIsDisplayCaptureBlocked] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const sysAnalyserRef = useRef<AnalyserNode | null>(null);
  const micGainNodeRef = useRef<GainNode | null>(null);
  const sysGainNodeRef = useRef<GainNode | null>(null);
  const mixedDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const sysSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);

  const ensureAudioGraph = useCallback(() => {
    if (typeof window === 'undefined') return null;
    if (!audioCtxRef.current) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      const ctx = new Ctx();
      const dest = ctx.createMediaStreamDestination();
      const micGainNode = ctx.createGain();
      const sysGainNode = ctx.createGain();
      const micAnalyser = ctx.createAnalyser();
      const sysAnalyser = ctx.createAnalyser();
      micAnalyser.fftSize = 256;
      sysAnalyser.fftSize = 256;

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.1;

      micGainNode.connect(micAnalyser);
      micGainNode.connect(limiter);
      sysGainNode.connect(sysAnalyser);
      sysGainNode.connect(limiter);
      limiter.connect(dest);

      audioCtxRef.current = ctx;
      mixedDestRef.current = dest;
      micGainNodeRef.current = micGainNode;
      sysGainNodeRef.current = sysGainNode;
      micAnalyserRef.current = micAnalyser;
      sysAnalyserRef.current = sysAnalyser;
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  // Update Gain nodes whenever toggles or gain sliders change
  useEffect(() => {
    if (micGainNodeRef.current) {
      micGainNodeRef.current.gain.value = micEnabled ? micGain : 0;
    }
  }, [micEnabled, micGain]);

  useEffect(() => {
    if (sysGainNodeRef.current) {
      sysGainNodeRef.current.gain.value = systemAudioEnabled ? systemAudioGain : 0;
    }
  }, [systemAudioEnabled, systemAudioGain]);

  // Poll audio levels gently at ~12fps only when an audio stream is active
  useEffect(() => {
    const micActive = Boolean(micStream) && micEnabled;
    const sysActive = hasSystemAudio && systemAudioEnabled;

    if (!micActive && !sysActive) {
      setMicLevel(0);
      setSystemLevel(0);
      return;
    }

    let rafId = 0;
    let lastTick = 0;
    const dataArray = new Uint8Array(128);

    const computePeak = (analyser: AnalyserNode | null, active: boolean): number => {
      if (!analyser || !active) return 0;
      analyser.getByteTimeDomainData(dataArray);
      let maxDev = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const dev = Math.abs(dataArray[i] - 128) / 128;
        if (dev > maxDev) maxDev = dev;
      }
      return Math.min(1, maxDev * 2.2);
    };

    const tick = (now: number) => {
      if (now - lastTick > 85) {
        lastTick = now;
        if (micActive) setMicLevel(computePeak(micAnalyserRef.current, true));
        if (sysActive) setSystemLevel(computePeak(sysAnalyserRef.current, true));
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [micStream, micEnabled, hasSystemAudio, systemAudioEnabled]);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const vids: MediaDeviceOption[] = list
        .filter((d) => d.kind === 'videoinput')
        .map((d, i) => ({
          deviceId: d.deviceId,
          kind: 'videoinput',
          label: d.label || `Cámara ${i + 1}`,
        }));

      const auds: MediaDeviceOption[] = list
        .filter((d) => d.kind === 'audioinput')
        .map((d, i) => ({
          deviceId: d.deviceId,
          kind: 'audioinput',
          label: d.label || `Micrófono ${i + 1}`,
        }));

      setVideoDevices(vids);
      setAudioDevices(auds);

      if (vids.length > 0 && !selectedCameraId) {
        setSelectedCameraId(vids[0].deviceId);
      }
      if (auds.length > 0 && !selectedMicId) {
        setSelectedMicId(auds[0].deviceId);
      }
    } catch {
      // Ignore silent enumerate errors
    }
  }, [selectedCameraId, selectedMicId]);

  useEffect(() => {
    refreshDevices();
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    md.addEventListener('devicechange', refreshDevices);
    return () => md.removeEventListener('devicechange', refreshDevices);
  }, [refreshDevices]);

  const stopScreenShare = useCallback(() => {
    setScreenStream((prev) => {
      prev?.getTracks().forEach((t) => t.stop());
      return null;
    });
    if (sysSourceRef.current) {
      sysSourceRef.current.disconnect();
      sysSourceRef.current = null;
    }
    setHasSystemAudio(false);
    setScreenSourceLabel(null);
  }, []);

  const startScreenShare = useCallback(
    async (mode: CaptureSurfaceMode): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        setIsDisplayCaptureBlocked(window.self !== window.top);
        setPermissionError(
          'Tu navegador o esta vista integrada no permite capturar pantalla aquí. Ábrelo en una pestaña nueva para elegir pantalla o ventana.'
        );
        return null;
      }

      const displaySurface = mode === 'window' ? 'window' : 'monitor';

      const tryGetDisplay = async (): Promise<MediaStream> => {
        try {
          return await navigator.mediaDevices.getDisplayMedia({
            video: {
              displaySurface,
              frameRate: { ideal: 60 },
            } as MediaTrackConstraints,
            audio: true,
          });
        } catch (firstErr) {
          if (
            firstErr instanceof DOMException &&
            (firstErr.name === 'OverconstrainedError' || firstErr.name === 'TypeError')
          ) {
            try {
              return await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: true,
              });
            } catch {
              return await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: false,
              });
            }
          }
          throw firstErr;
        }
      };

      try {
        setPermissionError(null);
        setIsDisplayCaptureBlocked(false);
        const stream = await tryGetDisplay();

        setScreenStream((prev) => {
          prev?.getTracks().forEach((t) => t.stop());
          return stream;
        });

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          const settings = videoTrack.getSettings();
          const dims =
            settings.width && settings.height
              ? ` (${settings.width}×${settings.height})`
              : '';
          const surfacePrefix =
            settings.displaySurface === 'window'
              ? 'Ventana'
              : settings.displaySurface === 'browser'
                ? 'Pestaña'
                : 'Pantalla';
          setScreenSourceLabel(
            videoTrack.label ? `${surfacePrefix}: ${videoTrack.label}${dims}` : `${surfacePrefix}${dims}`
          );

          videoTrack.onended = () => {
            setScreenStream(null);
            setHasSystemAudio(false);
            setScreenSourceLabel(null);
            if (sysSourceRef.current) {
              sysSourceRef.current.disconnect();
              sysSourceRef.current = null;
            }
          };
        }

        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length > 0) {
          const ctx = ensureAudioGraph();
          if (ctx && sysGainNodeRef.current) {
            if (sysSourceRef.current) {
              sysSourceRef.current.disconnect();
            }
            const audioOnly = new MediaStream(audioTracks);
            const src = ctx.createMediaStreamSource(audioOnly);
            src.connect(sysGainNodeRef.current);
            sysSourceRef.current = src;
          }
          setHasSystemAudio(true);
        } else {
          setHasSystemAudio(false);
        }

        return stream;
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        const blockedByPolicy =
          msg.includes('permissions policy') ||
          msg.includes('disallowed') ||
          (err instanceof DOMException && err.name === 'SecurityError');

        if (blockedByPolicy) {
          setIsDisplayCaptureBlocked(true);
          setPermissionError(
            'El visor integrado bloquea la captura de pantalla por política del navegador. Abre la app en una pestaña nueva para elegir pantalla o ventana.'
          );
        } else if (err instanceof DOMException && err.name === 'NotAllowedError') {
          const inIframe = window.self !== window.top;
          setIsDisplayCaptureBlocked(inIframe);
          setPermissionError(
            inIframe
              ? 'Permiso denegado o bloqueado en el marco integrado. Si no apareció el selector del sistema, abre la app en una pestaña nueva.'
              : 'Selección de pantalla cancelada o permiso denegado.'
          );
        } else {
          setPermissionError('No fue posible iniciar la captura de pantalla.');
        }
        return null;
      }
    },
    [ensureAudioGraph]
  );

  const stopCamera = useCallback(() => {
    setCameraStream((prev) => {
      prev?.getTracks().forEach((t) => t.stop());
      return null;
    });
  }, []);

  const startCamera = useCallback(
    async (deviceId?: string): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPermissionError('El acceso a cámara no está disponible en este navegador.');
        return null;
      }
      try {
        setPermissionError(null);
        const targetId = deviceId ?? selectedCameraId;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: targetId
            ? { deviceId: { exact: targetId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });

        setCameraStream((prev) => {
          prev?.getTracks().forEach((t) => t.stop());
          return stream;
        });

        await refreshDevices();
        return stream;
      } catch {
        setPermissionError(
          'No se detectó cámara física o el permiso fue denegado. Puedes usar "Vista de prueba" para ajustar máscaras.'
        );
        return null;
      }
    },
    [selectedCameraId, refreshDevices]
  );

  const stopMic = useCallback(() => {
    setMicStream((prev) => {
      prev?.getTracks().forEach((t) => t.stop());
      return null;
    });
    if (micSourceRef.current) {
      micSourceRef.current.disconnect();
      micSourceRef.current = null;
    }
  }, []);

  const startMic = useCallback(
    async (deviceId?: string): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPermissionError('El acceso a micrófono no está disponible en este navegador.');
        return null;
      }
      try {
        setPermissionError(null);
        const targetId = deviceId ?? selectedMicId;
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: targetId
            ? {
                deviceId: { exact: targetId },
                echoCancellation: true,
                noiseSuppression: true,
              }
            : { echoCancellation: true, noiseSuppression: true },
          video: false,
        });

        setMicStream((prev) => {
          prev?.getTracks().forEach((t) => t.stop());
          return stream;
        });

        const ctx = ensureAudioGraph();
        if (ctx && micGainNodeRef.current) {
          if (micSourceRef.current) {
            micSourceRef.current.disconnect();
          }
          const src = ctx.createMediaStreamSource(stream);
          src.connect(micGainNodeRef.current);
          micSourceRef.current = src;
        }

        await refreshDevices();
        return stream;
      } catch {
        setPermissionError(
          'No se detectó micrófono disponible o se denegó el permiso de audio.'
        );
        return null;
      }
    },
    [selectedMicId, ensureAudioGraph, refreshDevices]
  );

  const buildMixedAudioTrack = useCallback((): MediaStreamTrack | null => {
    const hasAnyAudio =
      (Boolean(micStream) && micEnabled) || (hasSystemAudio && systemAudioEnabled);
    if (!hasAnyAudio) return null;
    ensureAudioGraph();
    const track = mixedDestRef.current?.stream.getAudioTracks()[0] ?? null;
    return track;
  }, [micStream, micEnabled, hasSystemAudio, systemAudioEnabled, ensureAudioGraph]);

  // Cleanup streams on unmount
  useEffect(() => {
    return () => {
      screenStream?.getTracks().forEach((t) => t.stop());
      cameraStream?.getTracks().forEach((t) => t.stop());
      micStream?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    videoDevices,
    audioDevices,
    selectedCameraId,
    selectedMicId,
    screenStream,
    cameraStream,
    micStream,
    hasSystemAudio,
    micEnabled,
    systemAudioEnabled,
    micGain,
    systemAudioGain,
    micLevel,
    systemLevel,
    permissionError,
    screenSourceLabel,
    isDisplayCaptureBlocked,
    setSelectedCameraId,
    setSelectedMicId,
    setMicEnabled,
    setSystemAudioEnabled,
    setMicGain,
    setSystemAudioGain,
    refreshDevices,
    startScreenShare,
    stopScreenShare,
    startCamera,
    stopCamera,
    startMic,
    stopMic,
    buildMixedAudioTrack,
    clearError: () => {
      setPermissionError(null);
      setIsDisplayCaptureBlocked(false);
    },
  };
}
