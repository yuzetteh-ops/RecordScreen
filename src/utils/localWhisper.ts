import type { SubtitleCue } from '../types/studio';

interface WhisperChunk {
  timestamp: [number | null, number | null];
  text: string;
}

interface WhisperOutput {
  text?: string;
  chunks?: WhisperChunk[];
}

type AsrPipelineFn = (
  audio: Float32Array,
  options: {
    chunk_length_s?: number;
    stride_length_s?: number;
    language?: string;
    task?: string;
    return_timestamps?: boolean;
  }
) => Promise<WhisperOutput>;

let cachedPipeline: AsrPipelineFn | null = null;
let pipelineLoadPromise: Promise<AsrPipelineFn> | null = null;

const TRANSFORMERS_CDN_URL =
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3/dist/transformers.min.js';

function mapBcp47ToWhisperLanguage(bcp47: string): string {
  const code = bcp47.split('-')[0].toLowerCase();
  const map: Record<string, string> = {
    es: 'spanish',
    en: 'english',
    pt: 'portuguese',
    fr: 'french',
    de: 'german',
    it: 'italian',
  };
  return map[code] ?? 'spanish';
}

async function decodeBlobTo16kMono(blob: Blob): Promise<Float32Array> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Tu navegador no admite Web Audio API para decodificar el audio.');
  }

  const arrayBuffer = await blob.arrayBuffer();
  const tempCtx = new AudioCtx();
  let audioBuffer: AudioBuffer;
  try {
    audioBuffer = await tempCtx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    throw new Error(
      'Esta grabación no contiene una pista de audio legible para transcribir.'
    );
  } finally {
    await tempCtx.close().catch(() => {});
  }

  const targetRate = 16000;
  const frameCount = Math.max(1, Math.ceil(audioBuffer.duration * targetRate));
  const offline = new OfflineAudioContext(1, frameCount, targetRate);
  const src = offline.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

async function loadWhisperPipeline(
  onStatus?: (msg: string) => void
): Promise<AsrPipelineFn> {
  if (cachedPipeline) return cachedPipeline;
  if (pipelineLoadPromise) return pipelineLoadPromise;

  pipelineLoadPromise = (async () => {
    onStatus?.('Descargando motor Whisper local en el navegador...');
    const mod = (await import(/* @vite-ignore */ TRANSFORMERS_CDN_URL)) as {
      pipeline: (
        task: string,
        model: string,
        opts?: Record<string, unknown>
      ) => Promise<AsrPipelineFn>;
      env?: { allowLocalModels?: boolean; useBrowserCache?: boolean };
    };

    if (mod.env) {
      mod.env.allowLocalModels = false;
      mod.env.useBrowserCache = true;
    }

    const device = 'gpu' in navigator ? 'webgpu' : 'wasm';
    const asr = await mod.pipeline(
      'automatic-speech-recognition',
      'onnx-community/whisper-tiny',
      {
        dtype: 'q8',
        device,
        progress_callback: (info: { status?: string; progress?: number }) => {
          if (info.status === 'progress' && typeof info.progress === 'number') {
            onStatus?.(`Descargando modelo Whisper local (${Math.round(info.progress)}%)...`);
          }
        },
      }
    );

    cachedPipeline = asr;
    return asr;
  })();

  try {
    return await pipelineLoadPromise;
  } catch (err) {
    pipelineLoadPromise = null;
    throw err;
  }
}

export async function transcribeBlobWithLocalWhisper(
  blob: Blob,
  language: string,
  durationMs: number,
  onStatus?: (msg: string) => void
): Promise<SubtitleCue[]> {
  onStatus?.('Extrayendo pista de audio de la grabación...');
  const pcm16k = await decodeBlobTo16kMono(blob);
  const asr = await loadWhisperPipeline(onStatus);

  onStatus?.('Transcribiendo voz localmente en Chrome...');
  const result = await asr(pcm16k, {
    chunk_length_s: 30,
    stride_length_s: 5,
    language: mapBcp47ToWhisperLanguage(language),
    task: 'transcribe',
    return_timestamps: true,
  });

  if (result.chunks && result.chunks.length > 0) {
    const cues: SubtitleCue[] = [];
    for (let i = 0; i < result.chunks.length; i++) {
      const ch = result.chunks[i];
      const text = ch.text.trim();
      if (!text) continue;
      const startSec = ch.timestamp?.[0] ?? 0;
      const endSec = ch.timestamp?.[1] ?? startSec + 2.5;
      cues.push({
        id: `whisper-${Date.now()}-${i}`,
        startMs: Math.max(0, Math.round(startSec * 1000)),
        endMs: Math.max(Math.round(startSec * 1000) + 400, Math.round(endSec * 1000)),
        text,
      });
    }
    if (cues.length > 0) return cues;
  }

  const fallbackText = result.text?.trim();
  if (!fallbackText) return [];
  return [
    {
      id: `whisper-${Date.now()}-0`,
      startMs: 0,
      endMs: Math.max(1500, durationMs),
      text: fallbackText,
    },
  ];
}
