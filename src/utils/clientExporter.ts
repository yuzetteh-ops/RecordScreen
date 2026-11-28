import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import type { ExportFormatId, ExportQuality } from '../types/studio';
import { getExportFormatSpec } from './exportFormats';

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadingPromise: Promise<FFmpeg> | null = null;

async function loadClientFfmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance?.loaded) {
    return ffmpegInstance;
  }
  if (ffmpegLoadingPromise) {
    return ffmpegLoadingPromise;
  }

  ffmpegLoadingPromise = (async () => {
    const ffmpeg = new FFmpeg();
    const bases = [
      'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm',
      'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm',
    ];

    let lastErr: unknown = null;
    for (const baseURL of bases) {
      try {
        await ffmpeg.load({
          coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
          wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
        });
        ffmpegInstance = ffmpeg;
        return ffmpeg;
      } catch (err) {
        lastErr = err;
      }
    }

    throw lastErr instanceof Error
      ? lastErr
      : new Error('No se pudo cargar el motor FFmpeg WebAssembly.');
  })();

  try {
    return await ffmpegLoadingPromise;
  } catch (err) {
    ffmpegLoadingPromise = null;
    throw err;
  }
}

function buildClientFfmpegArgs(
  inputName: string,
  outputName: string,
  format: ExportFormatId,
  quality: ExportQuality
): string[] {
  const scaleFilter =
    quality === 'compact'
      ? 'scale=-2:480:flags=lanczos'
      : quality === 'medium'
        ? 'scale=-2:720:flags=lanczos'
        : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';

  const crfH264 = quality === 'high' ? '22' : quality === 'medium' ? '26' : '30';

  if (format === 'gif') {
    const gifWidth = quality === 'high' ? 800 : quality === 'medium' ? 640 : 480;
    const gifFps = quality === 'high' ? 14 : 10;
    const filter = `fps=${gifFps},scale=${gifWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5`;
    return ['-y', '-i', inputName, '-vf', filter, '-loop', '0', outputName];
  }

  if (format === 'webm') {
    const crfVp9 = quality === 'high' ? '30' : quality === 'medium' ? '34' : '38';
    return [
      '-y',
      '-i',
      inputName,
      '-vf',
      scaleFilter,
      '-c:v',
      'libvpx-vp9',
      '-crf',
      crfVp9,
      '-b:v',
      '0',
      '-deadline',
      'realtime',
      '-cpu-used',
      '5',
      '-c:a',
      'libopus',
      '-b:a',
      '128k',
      outputName,
    ];
  }

  const args = [
    '-y',
    '-i',
    inputName,
    '-vf',
    scaleFilter,
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    crfH264,
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
  ];

  if (format === 'mp4' || format === 'mov') {
    args.push('-movflags', '+faststart');
  }

  args.push(outputName);
  return args;
}

export async function exportVideoInBrowser(
  sourceBlob: Blob,
  inputExt: string,
  format: ExportFormatId,
  quality: ExportQuality,
  onProgress?: (percent: number) => void
): Promise<Blob> {
  const ffmpeg = await loadClientFfmpeg();
  const spec = getExportFormatSpec(format);
  const inputName = `input-${Date.now()}.${inputExt}`;
  const outputName = `output-${Date.now()}.${spec.extension}`;

  const progressListener = ({ progress }: { progress: number }) => {
    if (onProgress) {
      const pct = Math.min(99, Math.max(1, Math.round(progress * 100)));
      onProgress(pct);
    }
  };

  ffmpeg.on('progress', progressListener);
  try {
    await ffmpeg.writeFile(inputName, await fetchFile(sourceBlob));
    const args = buildClientFfmpegArgs(inputName, outputName, format, quality);
    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) {
      throw new Error('FFmpeg devolvió un error al convertir el video en el navegador.');
    }
    const data = await ffmpeg.readFile(outputName);
    const bytes = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    onProgress?.(100);
    return new Blob([copy.buffer], { type: spec.mimeType });
  } finally {
    ffmpeg.off('progress', progressListener);
    await ffmpeg.deleteFile(inputName).catch(() => {});
    await ffmpeg.deleteFile(outputName).catch(() => {});
  }
}
