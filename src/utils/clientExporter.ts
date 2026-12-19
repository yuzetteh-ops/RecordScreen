import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import type { ExportFormatId, ExportQuality } from '../types/studio';
import { getExportFormatSpec } from './exportFormats';
import {
  buildFfconcatContent,
  type SubtitleOverlayBundle,
} from './subtitleOverlayExport';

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
  quality: ExportQuality,
  overlay?: { concatName: string; bandY: number }
): string[] {
  const scaleFilter =
    quality === 'compact'
      ? 'fps=30,scale=-2:480:flags=bilinear'
      : quality === 'medium'
        ? 'fps=30,scale=-2:720:flags=bilinear'
        : 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2';

  const crfH264 = quality === 'high' ? '22' : quality === 'medium' ? '26' : '30';
  const inputArgs = ['-y', '-fflags', '+genpts', '-i', inputName];

  if (overlay) {
    inputArgs.push('-f', 'concat', '-safe', '0', '-i', overlay.concatName);
  }

  if (format === 'gif') {
    const gifWidth = quality === 'high' ? 800 : quality === 'medium' ? 640 : 480;
    const gifFps = quality === 'high' ? 14 : 10;
    const gifBaseScale =
      quality === 'compact'
        ? 'scale=-2:480:flags=bilinear'
        : quality === 'medium'
          ? 'scale=-2:720:flags=bilinear'
          : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
    if (overlay) {
      const filter = `[0:v]fps=${gifFps},${gifBaseScale}[base];[1:v]format=rgba[ov];[base][ov]overlay=x=0:y=${overlay.bandY}:eof_action=pass:shortest=0,scale=${gifWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5[vout]`;
      return [...inputArgs, '-filter_complex', filter, '-map', '[vout]', '-loop', '0', outputName];
    }
    const filter = `fps=${gifFps},scale=${gifWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5`;
    return [...inputArgs, '-vf', filter, '-loop', '0', outputName];
  }

  const videoArgs = overlay
    ? [
        '-filter_complex',
        `[0:v]${scaleFilter}[base];[1:v]format=rgba[ov];[base][ov]overlay=x=0:y=${overlay.bandY}:eof_action=pass:shortest=0[vout]`,
        '-map',
        '[vout]',
        '-map',
        '0:a:0?',
        '-vsync',
        'cfr',
        '-r',
        '30',
      ]
    : ['-vf', scaleFilter, '-map', '0:v:0', '-map', '0:a:0?', '-vsync', 'cfr', '-r', '30'];

  if (format === 'webm') {
    const crfVp9 = quality === 'high' ? '30' : quality === 'medium' ? '34' : '38';
    return [
      ...inputArgs,
      ...videoArgs,
      '-c:v',
      'libvpx-vp9',
      '-crf',
      crfVp9,
      '-b:v',
      '0',
      '-deadline',
      'realtime',
      '-cpu-used',
      '8',
      '-row-mt',
      '1',
      '-af',
      'aresample=async=1:first_pts=0',
      '-c:a',
      'libopus',
      '-b:a',
      '160k',
      '-ar',
      '48000',
      '-avoid_negative_ts',
      'make_zero',
      '-shortest',
      outputName,
    ];
  }

  const args = [
    ...inputArgs,
    ...videoArgs,
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    crfH264,
    '-pix_fmt',
    'yuv420p',
    '-af',
    'aresample=async=1:first_pts=0',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-avoid_negative_ts',
    'make_zero',
    '-shortest',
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
  onProgress?: (percent: number) => void,
  overlayBundle?: SubtitleOverlayBundle | null
): Promise<Blob> {
  const ffmpeg = await loadClientFfmpeg();
  const spec = getExportFormatSpec(format);
  const stamp = Date.now();
  const inputName = `input-${stamp}.${inputExt}`;
  const outputName = `output-${stamp}.${spec.extension}`;
  const createdFiles: string[] = [inputName, outputName];

  const progressListener = ({ progress }: { progress: number }) => {
    if (onProgress) {
      const pct = Math.min(99, Math.max(1, Math.round(progress * 100)));
      onProgress(pct);
    }
  };

  ffmpeg.on('progress', progressListener);
  try {
    await ffmpeg.writeFile(inputName, await fetchFile(sourceBlob));

    let overlayOpts: { concatName: string; bandY: number } | undefined;
    if (overlayBundle && overlayBundle.timeline.length > 0 && overlayBundle.assets.length > 0) {
      for (const asset of overlayBundle.assets) {
        await ffmpeg.writeFile(asset.name, asset.bytes);
        createdFiles.push(asset.name);
      }
      const concatName = `subs-${stamp}.ffconcat`;
      const concatText = buildFfconcatContent(overlayBundle.timeline);
      await ffmpeg.writeFile(concatName, new TextEncoder().encode(concatText));
      createdFiles.push(concatName);
      overlayOpts = { concatName, bandY: overlayBundle.bandY };
    }

    const args = buildClientFfmpegArgs(inputName, outputName, format, quality, overlayOpts);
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
    for (const file of createdFiles) {
      await ffmpeg.deleteFile(file).catch(() => {});
    }
  }
}
