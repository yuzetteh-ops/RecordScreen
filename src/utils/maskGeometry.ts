import type {
  CameraAnchor,
  CameraAspectRatio,
  CameraMaskConfig,
  CameraOverlayState,
  CropAspectPreset,
  CropRegion,
  CropResizeHandle,
  Point2D,
  PolygonConfig,
  ResizeHandle,
} from '../types/studio';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function getAspectMultiplier(aspectRatio: CameraAspectRatio): number {
  switch (aspectRatio) {
    case '1:1':
      return 1;
    case '4:3':
      return 3 / 4;
    case '16:9':
      return 9 / 16;
  }
}

/**
 * Computes the camera overlay dimensions in stage pixel coordinates.
 */
export function getCameraBoxPixels(
  overlay: CameraOverlayState,
  stageWidth: number,
  stageHeight: number
): { x: number; y: number; width: number; height: number } {
  const width = clamp(overlay.widthFraction, 0.1, 0.65) * stageWidth;
  const effectiveAspect =
    overlay.mask.preset === 'rounded-square'
      ? getAspectMultiplier(overlay.mask.aspectRatio)
      : 1;
  const height = width * effectiveAspect;
  const halfW = width / 2;
  const halfH = height / 2;

  const minCenterX = halfW / stageWidth;
  const maxCenterX = 1 - halfW / stageWidth;
  const minCenterY = halfH / stageHeight;
  const maxCenterY = 1 - halfH / stageHeight;

  const clampedX =
    minCenterX <= maxCenterX ? clamp(overlay.x, minCenterX, maxCenterX) : 0.5;
  const clampedY =
    minCenterY <= maxCenterY ? clamp(overlay.y, minCenterY, maxCenterY) : 0.5;

  return {
    x: clampedX * stageWidth - halfW,
    y: clampedY * stageHeight - halfH,
    width,
    height,
  };
}

/**
 * Clamps normalized camera center coordinates so the overlay stays completely inside the stage.
 */
export function clampCameraOverlay(
  overlay: CameraOverlayState,
  stageAspect = 16 / 9
): CameraOverlayState {
  const widthFraction = clamp(overlay.widthFraction, 0.1, 0.65);
  const effectiveAspect =
    overlay.mask.preset === 'rounded-square'
      ? getAspectMultiplier(overlay.mask.aspectRatio)
      : 1;
  const heightFraction = widthFraction * effectiveAspect * stageAspect;

  const halfW = Math.min(widthFraction / 2, 0.49);
  const halfH = Math.min(heightFraction / 2, 0.49);

  return {
    ...overlay,
    widthFraction,
    opacity: clamp(overlay.opacity, 0.1, 1),
    x: clamp(overlay.x, halfW, 1 - halfW),
    y: clamp(overlay.y, halfH, 1 - halfH),
  };
}

/**
 * Places the camera overlay at a standard anchor with safe margin.
 */
export function applyCameraAnchor(
  overlay: CameraOverlayState,
  anchor: CameraAnchor,
  stageAspect = 16 / 9,
  margin = 0.03
): CameraOverlayState {
  const effectiveAspect =
    overlay.mask.preset === 'rounded-square'
      ? getAspectMultiplier(overlay.mask.aspectRatio)
      : 1;
  const halfW = overlay.widthFraction / 2;
  const halfH = (overlay.widthFraction * effectiveAspect * stageAspect) / 2;

  let x = 0.5;
  let y = 0.5;

  if (anchor === 'top-left' || anchor === 'bottom-left') {
    x = halfW + margin;
  } else if (anchor === 'top-right' || anchor === 'bottom-right') {
    x = 1 - halfW - margin;
  }

  if (anchor === 'top-left' || anchor === 'top-right') {
    y = halfH + margin * stageAspect;
  } else if (anchor === 'bottom-left' || anchor === 'bottom-right') {
    y = 1 - halfH - margin * stageAspect;
  }

  return clampCameraOverlay({ ...overlay, x, y }, stageAspect);
}

/**
 * Computes updated widthFraction from a corner resize drag delta (in normalized stage units).
 */
export function resizeCameraByHandle(
  initialOverlay: CameraOverlayState,
  handle: ResizeHandle,
  dxNorm: number,
  dyNorm: number,
  stageAspect = 16 / 9
): CameraOverlayState {
  const signX = handle === 'ne' || handle === 'se' ? 1 : -1;
  const signY = handle === 'sw' || handle === 'se' ? 1 : -1;
  const delta = (dxNorm * signX + (dyNorm * signY) / stageAspect) / 2;
  const nextWidth = clamp(initialOverlay.widthFraction + delta * 2, 0.1, 0.65);

  return clampCameraOverlay(
    {
      ...initialOverlay,
      widthFraction: nextWidth,
    },
    stageAspect
  );
}

/**
 * Generates normalized (0..1) polygon vertices inside a unit square for a mask preset or custom polygon.
 */
export function computePolygonPoints(mask: CameraMaskConfig): Point2D[] {
  const { preset, polygon } = mask;

  if (preset === 'custom-polygon' && polygon.useCustomVertices && polygon.customVertices.length >= 3) {
    return polygon.customVertices.map((pt) => ({
      x: clamp(pt.x, 0.02, 0.98),
      y: clamp(pt.y, 0.02, 0.98),
    }));
  }

  let sides = polygon.sides;
  let rotationDeg = polygon.rotationDeg;
  let isStar = polygon.isStar;
  let innerRadiusRatio = polygon.innerRadiusRatio;

  switch (preset) {
    case 'triangle':
      sides = 3;
      rotationDeg = -90;
      isStar = false;
      break;
    case 'diamond':
      sides = 4;
      rotationDeg = -90;
      isStar = false;
      break;
    case 'pentagon':
      sides = 5;
      rotationDeg = -90;
      isStar = false;
      break;
    case 'hexagon':
      sides = 6;
      rotationDeg = -90;
      isStar = false;
      break;
    case 'octagon':
      sides = 8;
      rotationDeg = -67.5;
      isStar = false;
      break;
    case 'star':
      sides = 5;
      rotationDeg = -90;
      isStar = true;
      innerRadiusRatio = 0.44;
      break;
    case 'custom-polygon':
      sides = clamp(Math.round(polygon.sides), 3, 12);
      isStar = polygon.isStar;
      innerRadiusRatio = clamp(polygon.innerRadiusRatio, 0.2, 0.88);
      break;
    default:
      sides = 6;
      rotationDeg = -90;
      isStar = false;
  }

  const totalVertices = isStar ? sides * 2 : sides;
  const baseRad = (rotationDeg * Math.PI) / 180;
  const outerRadius = 0.48;
  const points: Point2D[] = [];

  for (let i = 0; i < totalVertices; i++) {
    const angle = baseRad + (i * Math.PI * 2) / totalVertices;
    const radius = isStar && i % 2 === 1 ? outerRadius * innerRadiusRatio : outerRadius;
    points.push({
      x: 0.5 + Math.cos(angle) * radius,
      y: 0.5 + Math.sin(angle) * radius,
    });
  }

  return points;
}

/**
 * Generates an SVG path data string for a given bounding box (width x height),
 * supporting circle, rounded-square, and arbitrary polygons with optional vertex smoothing.
 */
export function buildMaskSvgPath(
  mask: CameraMaskConfig,
  width: number,
  height: number
): string {
  if (mask.preset === 'circle') {
    const rx = width / 2;
    const ry = height / 2;
    return `M ${rx} 0 A ${rx} ${ry} 0 1 0 ${rx} ${height} A ${rx} ${ry} 0 1 0 ${rx} 0 Z`;
  }

  if (mask.preset === 'rounded-square') {
    const r = (clamp(mask.cornerRadiusPercent, 0, 50) / 100) * Math.min(width, height);
    const w = width;
    const h = height;
    return [
      `M ${r} 0`,
      `L ${w - r} 0`,
      `Q ${w} 0 ${w} ${r}`,
      `L ${w} ${h - r}`,
      `Q ${w} ${h} ${w - r} ${h}`,
      `L ${r} ${h}`,
      `Q 0 ${h} 0 ${h - r}`,
      `L 0 ${r}`,
      `Q 0 0 ${r} 0`,
      'Z',
    ].join(' ');
  }

  const pts = computePolygonPoints(mask).map((p) => ({
    x: p.x * width,
    y: p.y * height,
  }));

  return polygonPointsToSmoothSvgPath(pts, mask.polygon.vertexSmoothing);
}

export function polygonPointsToSmoothSvgPath(
  points: Point2D[],
  smoothing: number
): string {
  if (points.length < 3) return '';
  const t = clamp(smoothing, 0, 1) * 0.45;

  if (t <= 0.005) {
    return (
      points
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
        .join(' ') + ' Z'
    );
  }

  const segments: string[] = [];
  const n = points.length;

  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];

    const startX = curr.x + (prev.x - curr.x) * t;
    const startY = curr.y + (prev.y - curr.y) * t;
    const endX = curr.x + (next.x - curr.x) * t;
    const endY = curr.y + (next.y - curr.y) * t;

    if (i === 0) {
      segments.push(`M ${startX.toFixed(2)} ${startY.toFixed(2)}`);
    } else {
      segments.push(`L ${startX.toFixed(2)} ${startY.toFixed(2)}`);
    }
    segments.push(
      `Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${endX.toFixed(2)} ${endY.toFixed(2)}`
    );
  }

  segments.push('Z');
  return segments.join(' ');
}

/**
 * Traces a mask path onto a 2D canvas context inside [x, y, width, height].
 */
export function traceCanvasMaskPath(
  ctx: CanvasRenderingContext2D,
  mask: CameraMaskConfig,
  x: number,
  y: number,
  width: number,
  height: number
): void {
  ctx.beginPath();

  if (mask.preset === 'circle') {
    ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
    ctx.closePath();
    return;
  }

  if (mask.preset === 'rounded-square') {
    const r = (clamp(mask.cornerRadiusPercent, 0, 50) / 100) * Math.min(width, height);
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    return;
  }

  const pts = computePolygonPoints(mask).map((p) => ({
    x: x + p.x * width,
    y: y + p.y * height,
  }));

  const t = clamp(mask.polygon.vertexSmoothing, 0, 1) * 0.45;
  const n = pts.length;
  if (n < 3) return;

  if (t <= 0.005) {
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < n; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
    return;
  }

  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const startX = curr.x + (prev.x - curr.x) * t;
    const startY = curr.y + (prev.y - curr.y) * t;
    const endX = curr.x + (next.x - curr.x) * t;
    const endY = curr.y + (next.y - curr.y) * t;

    if (i === 0) {
      ctx.moveTo(startX, startY);
    } else {
      ctx.lineTo(startX, startY);
    }
    ctx.quadraticCurveTo(curr.x, curr.y, endX, endY);
  }
  ctx.closePath();
}

export function clampCropRegion(crop: CropRegion): CropRegion {
  const width = clamp(crop.width, 0.12, 1);
  const height = clamp(crop.height, 0.12, 1);
  const x = clamp(crop.x, 0, 1 - width);
  const y = clamp(crop.y, 0, 1 - height);
  return { x, y, width, height };
}

export function applyCropAspectPreset(
  preset: CropAspectPreset,
  stageAspect = 16 / 9
): CropRegion {
  if (preset === 'free') {
    return { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
  }
  const targetRatio =
    preset === '16:9'
      ? 16 / 9
      : preset === '9:16'
        ? 9 / 16
        : preset === '4:3'
          ? 4 / 3
          : 1;

  // Compute normalized width & height in a 16:9 stage
  let width = 0.72;
  let height = (width * stageAspect) / targetRatio;

  if (height > 0.84) {
    height = 0.84;
    width = (height * targetRatio) / stageAspect;
  }

  return clampCropRegion({
    x: (1 - width) / 2,
    y: (1 - height) / 2,
    width,
    height,
  });
}

export function resizeCropByHandle(
  initial: CropRegion,
  handle: CropResizeHandle,
  dxNorm: number,
  dyNorm: number
): CropRegion {
  const minSize = 0.12;
  let left = initial.x;
  let top = initial.y;
  let right = initial.x + initial.width;
  let bottom = initial.y + initial.height;

  if (handle.includes('w')) {
    left = clamp(initial.x + dxNorm, 0, right - minSize);
  }
  if (handle.includes('e')) {
    right = clamp(initial.x + initial.width + dxNorm, left + minSize, 1);
  }
  if (handle.includes('n')) {
    top = clamp(initial.y + dyNorm, 0, bottom - minSize);
  }
  if (handle.includes('s')) {
    bottom = clamp(initial.y + initial.height + dyNorm, top + minSize, 1);
  }

  return clampCropRegion({
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  });
}

export function computeSourceCropRect(
  sourceWidth: number,
  sourceHeight: number,
  crop: CropRegion
): { sx: number; sy: number; sw: number; sh: number } {
  const safe = clampCropRegion(crop);
  return {
    sx: Math.round(safe.x * sourceWidth),
    sy: Math.round(safe.y * sourceHeight),
    sw: Math.max(2, Math.round(safe.width * sourceWidth)),
    sh: Math.max(2, Math.round(safe.height * sourceHeight)),
  };
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function createDefaultPolygonConfig(): PolygonConfig {
  return {
    sides: 6,
    rotationDeg: -90,
    isStar: false,
    innerRadiusRatio: 0.45,
    vertexSmoothing: 0.15,
    useCustomVertices: false,
    customVertices: [
      { x: 0.5, y: 0.04 },
      { x: 0.92, y: 0.28 },
      { x: 0.82, y: 0.88 },
      { x: 0.18, y: 0.88 },
      { x: 0.08, y: 0.28 },
    ],
  };
}
