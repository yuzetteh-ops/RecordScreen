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

function buildFfmpegArgs(
  inputPath: string,
  outputPath: string,
  format: ExportFormat,
  quality: ExportQuality
): string[] {
  const scaleFilter =
    quality === 'compact'
      ? 'scale=-2:480:flags=lanczos'
      : quality === 'medium'
        ? 'scale=-2:720:flags=lanczos'
        : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';

  const crfH264 = quality === 'high' ? '20' : quality === 'medium' ? '24' : '28';

  if (format === 'gif') {
    const gifWidth = quality === 'high' ? 960 : quality === 'medium' ? 720 : 480;
    const gifFps = quality === 'high' ? 15 : 12;
    const filter = `fps=${gifFps},scale=${gifWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5`;
    return ['-y', '-i', inputPath, '-vf', filter, '-loop', '0', outputPath];
  }

  if (format === 'webm') {
    const crfVp9 = quality === 'high' ? '28' : quality === 'medium' ? '33' : '37';
    return [
      '-y',
      '-i',
      inputPath,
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
      '4',
      '-c:a',
      'libopus',
      '-b:a',
      '128k',
      outputPath,
    ];
  }

  // mp4, mov, mkv
  const args = [
    '-y',
    '-i',
    inputPath,
    '-vf',
    scaleFilter,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    crfH264,
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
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
      type: ['application/octet-stream', 'video/*'],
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
        await fs.writeFile(inputPath, bodyBuffer);
        const ffmpegArgs = buildFfmpegArgs(inputPath, outputPath, formatParam, qualityParam);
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
