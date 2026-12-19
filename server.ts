import express from 'express';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createServer as createViteServer } from 'vite';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type ExportFormat = 'mp4' | 'webm' | 'mov' | 'mkv' | 'gif';
type ExportQuality = 'high' | 'medium' | 'compact';

const ALLOWED_FORMATS: Record<
  ExportFormat,
  { ext: string; mime: string }
> = {
  mp4: { ext: 'mp4', mime: 'video/mp4' },
  webm: { ext: 'webm', mime: 'video/webm' },
  mov: { ext: 'mov', mime: 'video/quicktime' },
  mkv: { ext: 'mkv', mime: 'video/x-matroska' },
  gif: { ext: 'gif', mime: 'image/gif' },
};

const ALLOWED_QUALITIES = new Set<ExportQuality>(['high', 'medium', 'compact']);

const EXPORT_BUNDLE_CONTENT_TYPE = 'application/vnd.enfoke-export-bundle';
const SAFE_ASSET_NAME_RE = /^[a-zA-Z0-9_-]+\.png$/;

interface BundleManifest {
  videoByteLength: number;
  outW: number;
  outH: number;
  bandY: number;
  bandH: number;
  assets: Array<{ name: string; byteLength: number }>;
  timeline: Array<{ assetName: string; durationMs: number }>;
}

interface ParsedBundle {
  videoBuffer: Buffer;
  bandY: number;
  assets: Array<{ name: string; buffer: Buffer }>;
  ffconcatText: string;
}

function parseExportBundle(raw: Buffer): ParsedBundle {
  if (raw.byteLength < 8) {
    throw new Error('Paquete de exportación inválido.');
  }
  const headerLen = raw.readUInt32LE(0);
  if (headerLen <= 0 || headerLen > 5 * 1024 * 1024 || 4 + headerLen > raw.byteLength) {
    throw new Error('Encabezado de exportación inválido.');
  }

  const manifest = JSON.parse(
    raw.subarray(4, 4 + headerLen).toString('utf8')
  ) as BundleManifest;

  if (
    !Number.isInteger(manifest.videoByteLength) ||
    manifest.videoByteLength <= 0 ||
    !Array.isArray(manifest.assets) ||
    !Array.isArray(manifest.timeline)
  ) {
    throw new Error('Estructura de paquete de exportación inválida.');
  }

  let offset = 4 + headerLen;
  if (offset + manifest.videoByteLength > raw.byteLength) {
    throw new Error('Datos de video incompletos en el paquete de exportación.');
  }
  const videoBuffer = raw.subarray(offset, offset + manifest.videoByteLength);
  offset += manifest.videoByteLength;

  const allowedAssets = new Set<string>();
  const assets: Array<{ name: string; buffer: Buffer }> = [];

  for (const spec of manifest.assets) {
    if (!SAFE_ASSET_NAME_RE.test(spec.name)) {
      throw new Error('Nombre de recurso de subtítulo no válido.');
    }
    if (!Number.isInteger(spec.byteLength) || spec.byteLength <= 0 || offset + spec.byteLength > raw.byteLength) {
      throw new Error('Datos de subtítulo incompletos.');
    }
    assets.push({
      name: spec.name,
      buffer: raw.subarray(offset, offset + spec.byteLength),
    });
    allowedAssets.add(spec.name);
    offset += spec.byteLength;
  }

  const concatLines: string[] = ['ffconcat version 1.0'];
  for (const seg of manifest.timeline) {
    if (!allowedAssets.has(seg.assetName)) {
      throw new Error('Referencia de subtítulo no válida en la línea de tiempo.');
    }
    const safeSec = Math.max(0.016, Number(seg.durationMs || 0) / 1000).toFixed(3);
    concatLines.push(`file '${seg.assetName}'`);
    concatLines.push(`duration ${safeSec}`);
  }
  if (allowedAssets.has('blank.png')) {
    concatLines.push(`file 'blank.png'`);
    concatLines.push('duration 0.100');
    concatLines.push(`file 'blank.png'`);
  }

  const bandY = Math.max(0, Math.round(Number(manifest.bandY) || 0));
  return {
    videoBuffer,
    bandY,
    assets,
    ffconcatText: concatLines.join('\n'),
  };
}

function buildFfmpegArgs(
  inputPath: string,
  outputPath: string,
  format: ExportFormat,
  quality: ExportQuality,
  overlay?: { concatPath: string; bandY: number }
): string[] {
  const scaleFilter =
    quality === 'compact'
      ? 'fps=30,scale=-2:480:flags=bilinear'
      : quality === 'medium'
        ? 'fps=30,scale=-2:720:flags=bilinear'
        : 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2';

  const crfH264 = quality === 'high' ? '20' : quality === 'medium' ? '24' : '28';
  const inputArgs = ['-y', '-fflags', '+genpts', '-i', inputPath];

  if (overlay) {
    inputArgs.push('-f', 'concat', '-safe', '0', '-i', overlay.concatPath);
  }

  if (format === 'gif') {
    const gifWidth = quality === 'high' ? 960 : quality === 'medium' ? 720 : 480;
    const gifFps = quality === 'high' ? 15 : 12;
    const gifBaseScale =
      quality === 'compact'
        ? 'scale=-2:480:flags=bilinear'
        : quality === 'medium'
          ? 'scale=-2:720:flags=bilinear'
          : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
    if (overlay) {
      const filter = `[0:v]fps=${gifFps},${gifBaseScale}[base];[1:v]format=rgba[ov];[base][ov]overlay=x=0:y=${overlay.bandY}:eof_action=pass:shortest=0,scale=${gifWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5[vout]`;
      return [...inputArgs, '-filter_complex', filter, '-map', '[vout]', '-loop', '0', outputPath];
    }
    const filter = `fps=${gifFps},scale=${gifWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5`;
    return [...inputArgs, '-vf', filter, '-loop', '0', outputPath];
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
    const crfVp9 = quality === 'high' ? '28' : quality === 'medium' ? '33' : '37';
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
      '6',
      '-row-mt',
      '1',
      '-threads',
      '0',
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
      outputPath,
    ];
  }

  // mp4, mov, mkv
  const args = [
    ...inputArgs,
    ...videoArgs,
    '-c:v',
    'libx264',
    '-preset',
    'superfast',
    '-threads',
    '0',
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

  args.push(outputPath);
  return args;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post(
    '/api/export',
    express.raw({
      type: ['application/octet-stream', 'video/*', EXPORT_BUNDLE_CONTENT_TYPE],
      limit: '500mb',
    }),
    async (req, res) => {
      const formatParam = String(req.query.format ?? 'mp4').toLowerCase() as ExportFormat;
      const qualityParam = String(req.query.quality ?? 'high').toLowerCase() as ExportQuality;

      if (!(formatParam in ALLOWED_FORMATS)) {
        res.status(400).json({ error: 'Formato de exportación no soportado.' });
        return;
      }
      if (!ALLOWED_QUALITIES.has(qualityParam)) {
        res.status(400).json({ error: 'Calidad de exportación no válida.' });
        return;
      }

      const bodyBuffer = req.body;
      if (!Buffer.isBuffer(bodyBuffer) || bodyBuffer.length === 0) {
        res.status(400).json({ error: 'No se recibió contenido de video para exportar.' });
        return;
      }

      const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'enfoke-export-'));
      const inputExt = String(req.query.inputExt ?? 'webm').replace(/[^a-z0-9]/gi, '') || 'webm';
      const inputPath = path.join(workDir, `input-${randomUUID()}.${inputExt}`);
      const formatSpec = ALLOWED_FORMATS[formatParam];
      const outputPath = path.join(workDir, `output-${randomUUID()}.${formatSpec.ext}`);

      try {
        const contentType = String(req.headers['content-type'] ?? '');
        let overlay: { concatPath: string; bandY: number } | undefined;

        if (contentType.includes(EXPORT_BUNDLE_CONTENT_TYPE)) {
          const parsed = parseExportBundle(bodyBuffer);
          await fs.writeFile(inputPath, parsed.videoBuffer);
          for (const asset of parsed.assets) {
            await fs.writeFile(path.join(workDir, asset.name), asset.buffer);
          }
          const concatPath = path.join(workDir, 'subs.ffconcat');
          await fs.writeFile(concatPath, parsed.ffconcatText, 'utf8');
          overlay = { concatPath, bandY: parsed.bandY };
        } else {
          await fs.writeFile(inputPath, bodyBuffer);
        }

        const ffmpegArgs = buildFfmpegArgs(inputPath, outputPath, formatParam, qualityParam, overlay);
        await execFileAsync('ffmpeg', ffmpegArgs, { maxBuffer: 64 * 1024 * 1024 });

        const outputBuffer = await fs.readFile(outputPath);
        res.setHeader('Content-Type', formatSpec.mime);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="enfoke-export.${formatSpec.ext}"`
        );
        res.setHeader('Content-Length', String(outputBuffer.length));
        res.status(200).send(outputBuffer);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Error al procesar el video con FFmpeg.';
        console.error('[export error]', message);
        res.status(500).json({
          error: 'No se pudo convertir el video al formato solicitado.',
        });
      } finally {
        await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  );

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Enfoke Studio listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
