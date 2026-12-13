import type { SubtitleCue, SubtitleStyleConfig } from '../types/studio';
import { pickSupportedRecorderMimeType } from './exportFormats';
import { renderSubtitlesOnCanvas } from './subtitleRenderer';

/**
 * Burns edited & styled Canvas 2D subtitles onto a recorded video Blob
 * while preserving the original audio track cleanly.
 */
export async function burnSubtitlesOntoVideoBlob(
  sourceBlob: Blob,
  cues: SubtitleCue[],
  style: SubtitleStyleConfig,
  fallbackWidth: number,
  fallbackHeight: number,
  onProgress?: (percent: number) => void,
  fallbackDurationMs?: number
): Promise<{ blob: Blob; mimeType: string }> {
  const activeCues = cues.filter((c) => c.text.trim().length > 0);
  if (activeCues.length === 0) {
    return { blob: sourceBlob, mimeType: sourceBlob.type || 'video/webm' };
  }

  const url = URL.createObjectURL(sourceBlob);
  const video = document.createElement('video');
  video.src = url;
  video.playsInline = true;
  video.preload = 'auto';

  let audioCtx: AudioContext | null = null;

  try {
    if (video.readyState < 1) {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          reject(new Error('Tiempo agotado al cargar el video para incrustar subtítulos.'));
        }, 12000);
        const onLoaded = () => {
          window.clearTimeout(timer);
          resolve();
        };
        const onErr = () => {
          window.clearTimeout(timer);
          reject(new Error('No se pudo leer el video para incrustar subtítulos.'));
        };
        video.addEventListener('loadedmetadata', onLoaded, { once: true });
        video.addEventListener('error', onErr, { once: true });
      });
    }

    const width = video.videoWidth || fallbackWidth || 1280;
    const height = video.videoHeight || fallbackHeight || 720;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto Canvas 2D.');
    }

    const canvasStream = canvas.captureStream(30);
    let hasAudioTrack = false;

    // Route video's audio track through Web Audio into the recorder stream (muted from speakers)
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        const sourceNode = audioCtx.createMediaElementSource(video);
        const destNode = audioCtx.createMediaStreamDestination();
        sourceNode.connect(destNode);
        const audioTrack = destNode.stream.getAudioTracks()[0];
        if (audioTrack) {
          canvasStream.addTrack(audioTrack);
          hasAudioTrack = true;
        }
      }
    } catch {
      // Proceed silently if clip has no audio or browser blocks element source
      video.muted = true;
    }

    const mimeType = pickSupportedRecorderMimeType(hasAudioTrack);
    const recorder = new MediaRecorder(canvasStream, {
      mimeType,
      videoBitsPerSecond: height >= 1080 ? 6_000_000 : 3_500_000,
    });

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const effectiveDurationSec =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : fallbackDurationMs
          ? Math.max(0.5, fallbackDurationMs / 1000)
          : 0;

    const drawCurrentFrame = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(video, 0, 0, width, height);
      const timeMs = video.currentTime * 1000;
      renderSubtitlesOnCanvas(ctx, width, height, activeCues, style, timeMs);
      if (effectiveDurationSec > 0) {
        onProgress?.(Math.min(99, Math.round((video.currentTime / effectiveDurationSec) * 100)));
      }
    };

    const stoppedPromise = new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        onProgress?.(100);
        resolve(new Blob(chunks, { type: mimeType }));
      };
    });

    let rafId = 0;
    const renderLoop = () => {
      drawCurrentFrame();
      if (!video.paused && !video.ended) {
        rafId = requestAnimationFrame(renderLoop);
      }
    };

    video.currentTime = 0;
    drawCurrentFrame();
    recorder.start(200);
    onProgress?.(1);

    try {
      await video.play();
    } catch {
      video.muted = true;
      await video.play();
    }

    rafId = requestAnimationFrame(renderLoop);
    const intervalId = window.setInterval(drawCurrentFrame, 33);

    await new Promise<void>((resolve, reject) => {
      const maxWaitMs = Math.max(20000, (effectiveDurationSec || 15) * 3000 + 10000);
      const timer = window.setTimeout(() => {
        cleanup();
        resolve();
      }, maxWaitMs);
      const finish = () => {
        cleanup();
        resolve();
      };
      const fail = () => {
        cleanup();
        reject(new Error('Error durante la reproducción para incrustar subtítulos.'));
      };
      const cleanup = () => {
        window.clearTimeout(timer);
        video.removeEventListener('ended', finish);
        video.removeEventListener('error', fail);
      };
      if (video.ended) {
        finish();
        return;
      }
      video.addEventListener('ended', finish, { once: true });
      video.addEventListener('error', fail, { once: true });
    });

    window.clearInterval(intervalId);
    cancelAnimationFrame(rafId);
    drawCurrentFrame();
    try {
      if (recorder.state === 'recording') {
        recorder.requestData();
      }
    } catch {
      // ignore
    }
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }

    const burnedBlob = await stoppedPromise;
    return { blob: burnedBlob, mimeType };
  } finally {
    video.pause();
    video.src = '';
    URL.revokeObjectURL(url);
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
  }
}
