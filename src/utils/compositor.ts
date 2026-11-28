import type {
  CameraOverlayState,
  CaptureSurfaceMode,
  CropRegion,
} from '../types/studio';
import {
  clamp,
  computeSourceCropRect,
  getCameraBoxPixels,
  traceCanvasMaskPath,
} from './maskGeometry';

export interface CompositorFrameInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  screenVideo: HTMLVideoElement | null;
  hasScreenStream: boolean;
  cameraVideo: HTMLVideoElement | null;
  hasCameraStream: boolean;
  testSignalEnabled: boolean;
  captureMode: CaptureSurfaceMode;
  cropRegion: CropRegion;
  applyCropToOutput: boolean;
  cameraOverlay: CameraOverlayState;
  timeMs: number;
}

/**
 * Draws a crisp, deterministic studio desktop simulation when test signal is enabled
 * and no real screen share stream is active yet.
 */
function drawTestScreenBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeMs: number,
  captureMode: CaptureSurfaceMode
) {
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#0F172A');
  grad.addColorStop(0.55, '#131A2E');
  grad.addColorStop(1, '#1E1B2E');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.lineWidth = 1;
  const step = Math.round(width / 24);
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Simulated application window inside screen
  const winX = width * 0.08;
  const winY = height * 0.1;
  const winW = width * 0.84;
  const winH = height * 0.78;
  const radius = Math.max(8, width * 0.01);

  ctx.save();
  ctx.fillStyle = 'rgba(17, 24, 39, 0.9)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(winX, winY, winW, winH, radius);
  ctx.fill();
  ctx.stroke();

  // Window titlebar
  ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
  ctx.beginPath();
  ctx.roundRect(winX, winY, winW, height * 0.055, [radius, radius, 0, 0]);
  ctx.fill();

  // Window dots
  const dotY = winY + height * 0.0275;
  const dotR = Math.max(4, width * 0.0045);
  ['#EF4444', '#F59E0B', '#22C55E'].forEach((color, idx) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(winX + width * 0.022 + idx * (dotR * 3.2), dotY, dotR, 0, Math.PI * 2);
    ctx.fill();
  });

  // Animated waveform / timeline bars to verify live motion in recordings
  const phase = timeMs / 1000;
  const barCount = 24;
  const areaX = winX + winW * 0.06;
  const areaY = winY + winH * 0.3;
  const areaW = winW * 0.56;
  const areaH = winH * 0.45;
  const barW = areaW / barCount;

  for (let i = 0; i < barCount; i++) {
    const val = 0.25 + 0.65 * Math.abs(Math.sin(phase * 2.1 + i * 0.42));
    const bh = areaH * val;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(59, 130, 246, 0.75)' : 'rgba(148, 163, 184, 0.28)';
    ctx.beginPath();
    ctx.roundRect(
      areaX + i * barW + 2,
      areaY + (areaH - bh),
      Math.max(4, barW - 5),
      bh,
      4
    );
    ctx.fill();
  }

  // Labels inside simulated screen
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `600 ${Math.round(width * 0.02)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(
    captureMode === 'window'
      ? 'Ventana de demostración'
      : captureMode === 'custom'
        ? 'Lienzo para área personalizada'
        : 'Pantalla de demostración',
    areaX,
    winY + winH * 0.18
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = `400 ${Math.round(width * 0.012)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(
    'Señal de prueba activa · Comparte tu pantalla real cuando estés listo',
    areaX,
    winY + winH * 0.23
  );

  ctx.restore();
}

/**
 * Draws a synthetic studio portrait silhouette/gradient for camera mask testing
 * when testSignalEnabled is true and no hardware webcam is connected.
 */
function drawTestCameraFeed(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  timeMs: number
) {
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, '#1D4ED8');
  grad.addColorStop(0.5, '#0F172A');
  grad.addColorStop(1, '#312E81');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Subtle moving studio key-light orb
  const pulse = Math.sin(timeMs / 900) * 0.06;
  const cx = x + w * (0.5 + pulse * 0.4);
  const cy = y + h * 0.42;

  const glow = ctx.createRadialGradient(cx, cy, w * 0.05, cx, cy, w * 0.55);
  glow.addColorStop(0, 'rgba(96, 165, 250, 0.42)');
  glow.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, w, h);

  // Clean minimalist presenter silhouette
  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.arc(cx, y + h * 0.38, Math.min(w, h) * 0.17, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(cx, y + h * 0.86, Math.min(w, h) * 0.32, Math.min(w, h) * 0.28, 0, Math.PI, Math.PI * 2);
  ctx.fill();
}

function drawIdleEmptyStage(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.fillStyle = '#0C0D11';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.lineWidth = 1;
  const step = Math.round(width / 20);
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
}

function drawVideoCover(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  mirrored: boolean
) {
  const vw = video.videoWidth || dw;
  const vh = video.videoHeight || dh;
  const videoRatio = vw / vh;
  const boxRatio = dw / dh;

  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;

  if (videoRatio > boxRatio) {
    sw = vh * boxRatio;
    sx = (vw - sw) / 2;
  } else {
    sh = vw / boxRatio;
    sy = (vh - sh) / 2;
  }

  ctx.save();
  if (mirrored) {
    ctx.translate(dx + dw, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh);
  } else {
    ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
  }
  ctx.restore();
}

function drawVideoContain(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number
) {
  ctx.fillStyle = '#09090B';
  ctx.fillRect(0, 0, dw, dh);

  const srcRatio = sw / sh;
  const dstRatio = dw / dh;
  let drawW = dw;
  let drawH = dh;
  let drawX = 0;
  let drawY = 0;

  if (srcRatio > dstRatio) {
    drawH = dw / srcRatio;
    drawY = (dh - drawH) / 2;
  } else {
    drawW = dh * srcRatio;
    drawX = (dw - drawW) / 2;
  }

  ctx.drawImage(video, sx, sy, sw, sh, drawX, drawY, drawW, drawH);
}

/**
 * Renders one composite frame onto the target CanvasRenderingContext2D.
 * Used both for the live interactive stage preview and the MediaRecorder output canvas.
 */
export function renderCompositorFrame(input: CompositorFrameInput): void {
  const {
    ctx,
    width,
    height,
    screenVideo,
    hasScreenStream,
    cameraVideo,
    hasCameraStream,
    testSignalEnabled,
    captureMode,
    cropRegion,
    applyCropToOutput,
    cameraOverlay,
    timeMs,
  } = input;

  ctx.clearRect(0, 0, width, height);

  // 1. Background / Screen / Window layer
  const screenReady =
    hasScreenStream &&
    screenVideo !== null &&
    screenVideo.readyState >= 2 &&
    screenVideo.videoWidth > 0;

  if (screenReady && screenVideo) {
    if (captureMode === 'custom' && applyCropToOutput) {
      const rect = computeSourceCropRect(
        screenVideo.videoWidth,
        screenVideo.videoHeight,
        cropRegion
      );
      drawVideoContain(ctx, screenVideo, rect.sx, rect.sy, rect.sw, rect.sh, width, height);
    } else {
      drawVideoContain(
        ctx,
        screenVideo,
        0,
        0,
        screenVideo.videoWidth,
        screenVideo.videoHeight,
        width,
        height
      );
    }
  } else if (testSignalEnabled) {
    if (captureMode === 'custom' && applyCropToOutput) {
      // Draw simulated full desktop into a temp region crop transform
      ctx.save();
      const scaleX = 1 / Math.max(0.1, cropRegion.width);
      const scaleY = 1 / Math.max(0.1, cropRegion.height);
      const scale = Math.min(scaleX, scaleY);
      ctx.fillStyle = '#09090B';
      ctx.fillRect(0, 0, width, height);
      const offsetX = (width - width * cropRegion.width * scale) / 2;
      const offsetY = (height - height * cropRegion.height * scale) / 2;
      ctx.translate(offsetX - cropRegion.x * width * scale, offsetY - cropRegion.y * height * scale);
      ctx.scale(scale, scale);
      drawTestScreenBackdrop(ctx, width, height, timeMs, captureMode);
      ctx.restore();
    } else {
      drawTestScreenBackdrop(ctx, width, height, timeMs, captureMode);
    }
  } else {
    drawIdleEmptyStage(ctx, width, height);
  }

  // 2. Dim outside crop area on the interactive preview stage (when not outputting final crop)
  if (captureMode === 'custom' && !applyCropToOutput) {
    const cx = cropRegion.x * width;
    const cy = cropRegion.y * height;
    const cw = cropRegion.width * width;
    const ch = cropRegion.height * height;

    ctx.save();
    ctx.fillStyle = 'rgba(9, 9, 11, 0.65)';
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.rect(cx, cy, cw, ch);
    ctx.fill('evenodd');
    ctx.restore();
  }

  // 3. Camera Overlay layer with Mask, Opacity, Mirror, and Border
  const cameraReady =
    hasCameraStream &&
    cameraVideo !== null &&
    cameraVideo.readyState >= 2 &&
    cameraVideo.videoWidth > 0;

  if (cameraOverlay.enabled && (cameraReady || testSignalEnabled)) {
    let adjustedOverlay = cameraOverlay;

    // When recording a custom crop region, map camera position relative to the cropped frame
    if (captureMode === 'custom' && applyCropToOutput) {
      const relX = (cameraOverlay.x - cropRegion.x) / Math.max(0.1, cropRegion.width);
      const relY = (cameraOverlay.y - cropRegion.y) / Math.max(0.1, cropRegion.height);
      const relW = clamp(cameraOverlay.widthFraction / Math.max(0.25, cropRegion.width), 0.1, 0.65);
      adjustedOverlay = {
        ...cameraOverlay,
        x: clamp(relX, 0.1, 0.9),
        y: clamp(relY, 0.1, 0.9),
        widthFraction: relW,
      };
    }

    const box = getCameraBoxPixels(adjustedOverlay, width, height);

    ctx.save();
    ctx.globalAlpha = clamp(adjustedOverlay.opacity, 0.1, 1);

    // Fast crisp outer shadow ring around masked camera (avoids expensive software shadowBlur)
    ctx.save();
    traceCanvasMaskPath(ctx, adjustedOverlay.mask, box.x, box.y, box.width, box.height);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.lineWidth = Math.max(6, width * 0.008);
    ctx.stroke();
    ctx.restore();

    // Clip to mask and draw camera video or test camera portrait
    ctx.save();
    traceCanvasMaskPath(ctx, adjustedOverlay.mask, box.x, box.y, box.width, box.height);
    ctx.clip();

    if (cameraReady && cameraVideo) {
      drawVideoCover(
        ctx,
        cameraVideo,
        box.x,
        box.y,
        box.width,
        box.height,
        adjustedOverlay.mirrored
      );
    } else {
      drawTestCameraFeed(ctx, box.x, box.y, box.width, box.height, timeMs);
    }
    ctx.restore();

    // Optional border stroke along the exact mask path
    if (adjustedOverlay.mask.borderWidth > 0) {
      const scaledBorder = (adjustedOverlay.mask.borderWidth * width) / 1280;
      ctx.save();
      traceCanvasMaskPath(ctx, adjustedOverlay.mask, box.x, box.y, box.width, box.height);
      ctx.strokeStyle = adjustedOverlay.mask.borderColor;
      ctx.lineWidth = Math.max(1.5, scaledBorder);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }
}
