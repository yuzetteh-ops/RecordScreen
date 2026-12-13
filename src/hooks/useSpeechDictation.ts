import { useCallback, useEffect, useRef, useState } from 'react';
import type { SubtitleCue } from '../types/studio';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export interface SpeechDictationControls {
  isSupported: boolean;
  isListening: boolean;
  liveInterimText: string;
  dictationError: string | null;
  startDictation: (
    language: string,
    getActiveElapsedMs: () => number,
    onCue: (cue: SubtitleCue) => void
  ) => void;
  pauseDictation: () => void;
  resumeDictation: () => void;
  stopDictation: () => void;
  clearDictationError: () => void;
}

export function useSpeechDictation(): SpeechDictationControls {
  const isSupported = Boolean(getSpeechRecognitionCtor());
  const [isListening, setIsListening] = useState(false);
  const [liveInterimText, setLiveInterimText] = useState('');
  const [dictationError, setDictationError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeFlagRef = useRef(false);
  const pausedFlagRef = useRef(false);
  const languageRef = useRef('es-ES');
  const getTimeRef = useRef<() => number>(() => 0);
  const onCueRef = useRef<(cue: SubtitleCue) => void>(() => {});
  const segmentStartMsRef = useRef<number | null>(null);
  const interimTextRef = useRef('');

  const flushPendingInterim = useCallback(() => {
    const text = interimTextRef.current.trim();
    if (!text) return;
    const endMs = Math.max(0, getTimeRef.current());
    const startMs =
      segmentStartMsRef.current !== null
        ? Math.min(segmentStartMsRef.current, Math.max(0, endMs - 400))
        : Math.max(0, endMs - Math.max(1200, text.split(/\s+/).length * 360));

    onCueRef.current({
      id: `cue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      startMs: Math.round(startMs),
      endMs: Math.round(Math.max(startMs + 600, endMs)),
      text,
    });
    interimTextRef.current = '';
    segmentStartMsRef.current = null;
    setLiveInterimText('');
  }, []);

  const launchInstance = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setDictationError(
        'Tu navegador no admite dictado directo (Web Speech API). Usa Google Chrome o cambia al motor de IA local (Whisper).'
      );
      return;
    }

    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = languageRef.current;
      rec.maxAlternatives = 1;

      rec.onresult = (event) => {
        if (pausedFlagRef.current) return;

        let interimAggregate = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result[0]?.transcript?.trim() ?? '';
          if (!transcript) continue;

          if (result.isFinal) {
            const endMs = Math.max(0, getTimeRef.current());
            const estimatedWordMs = Math.max(1000, transcript.split(/\s+/).length * 380);
            const startMs =
              segmentStartMsRef.current !== null
                ? Math.min(segmentStartMsRef.current, Math.max(0, endMs - 400))
                : Math.max(0, endMs - estimatedWordMs);

            onCueRef.current({
              id: `cue-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
              startMs: Math.round(startMs),
              endMs: Math.round(Math.max(startMs + 650, endMs)),
              text: transcript,
            });

            segmentStartMsRef.current = null;
            interimTextRef.current = '';
          } else {
            if (segmentStartMsRef.current === null) {
              segmentStartMsRef.current = Math.max(0, getTimeRef.current());
            }
            interimAggregate = interimAggregate
              ? `${interimAggregate} ${transcript}`
              : transcript;
          }
        }

        interimTextRef.current = interimAggregate;
        setLiveInterimText(interimAggregate);
      };

      rec.onerror = (ev) => {
        if (ev.error === 'no-speech' || ev.error === 'aborted') {
          return;
        }
        activeFlagRef.current = false;
        setIsListening(false);
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setDictationError(
            'El navegador denegó el permiso de reconocimiento de voz para dictado en vivo.'
          );
        } else if (ev.error === 'audio-capture') {
          setDictationError(
            'No se detectó entrada de micrófono para el dictado en vivo; puedes usar IA local (Whisper) o añadir subtítulos manualmente.'
          );
        } else if (ev.error === 'network') {
          setDictationError(
            'El dictado nativo de Chrome necesita conexión de red; también puedes usar IA local (Whisper) en Biblioteca.'
          );
        } else if (ev.error === 'language-not-supported') {
          setDictationError(
            'El idioma seleccionado no es compatible con el dictado nativo de este navegador.'
          );
        }
      };

      rec.onend = () => {
        if (activeFlagRef.current && !pausedFlagRef.current) {
          // Chrome automatically stops SpeechRecognition after ~60s of silence; restart seamlessly
          window.setTimeout(() => {
            if (activeFlagRef.current && !pausedFlagRef.current) {
              launchInstance();
            }
          }, 120);
        } else {
          setIsListening(false);
        }
      };

      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
      setDictationError(null);
    } catch {
      setDictationError('No se pudo iniciar el dictado de voz en el navegador.');
      setIsListening(false);
    }
  }, []);

  const startDictation = useCallback(
    (
      language: string,
      getActiveElapsedMs: () => number,
      onCue: (cue: SubtitleCue) => void
    ) => {
      languageRef.current = language;
      getTimeRef.current = getActiveElapsedMs;
      onCueRef.current = onCue;
      activeFlagRef.current = true;
      pausedFlagRef.current = false;
      segmentStartMsRef.current = null;
      interimTextRef.current = '';
      setLiveInterimText('');
      launchInstance();
    },
    [launchInstance]
  );

  const pauseDictation = useCallback(() => {
    pausedFlagRef.current = true;
    flushPendingInterim();
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setIsListening(false);
  }, [flushPendingInterim]);

  const resumeDictation = useCallback(() => {
    if (!activeFlagRef.current) return;
    pausedFlagRef.current = false;
    segmentStartMsRef.current = null;
    launchInstance();
  }, [launchInstance]);

  const stopDictation = useCallback(() => {
    activeFlagRef.current = false;
    pausedFlagRef.current = false;
    flushPendingInterim();
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setIsListening(false);
  }, [flushPendingInterim]);

  useEffect(() => {
    return () => {
      activeFlagRef.current = false;
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    liveInterimText,
    dictationError,
    startDictation,
    pauseDictation,
    resumeDictation,
    stopDictation,
    clearDictationError: () => setDictationError(null),
  };
}
