export type CaptureSurfaceMode = 'screen' | 'window' | 'custom';

export type RecordingState = 'idle' | 'recording' | 'paused';

export type WorkspaceTab = 'studio' | 'library';

export type CameraMaskPreset =
  | 'circle'
  | 'rounded-square'
  | 'triangle'
  | 'diamond'
  | 'pentagon'
  | 'hexagon'
  | 'octagon'
  | 'star'
  | 'custom-polygon';

export type CameraAspectRatio = '1:1' | '4:3' | '16:9';

export type CameraAnchor =
  | 'top-left'
  | 'top-right'
  | 'center'
  | 'bottom-left'
  | 'bottom-right';

export type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';

export type CropResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export type CropAspectPreset = 'free' | '16:9' | '9:16' | '4:3' | '1:1';

export type ExportFormatId = 'mp4' | 'webm' | 'mov' | 'mkv' | 'gif';

export type ExportQuality = 'high' | 'medium' | 'compact';

export interface Point2D {
  x: number; // Normalized 0..1 inside bounding box
  y: number; // Normalized 0..1 inside bounding box
}

export interface PolygonConfig {
  sides: number; // 3..12
  rotationDeg: number; // -180..180
  isStar: boolean;
  innerRadiusRatio: number; // 0.25..0.85
  vertexSmoothing: number; // 0..1
  useCustomVertices: boolean;
  customVertices: Point2D[];
}

export interface CameraMaskConfig {
  preset: CameraMaskPreset;
  cornerRadiusPercent: number; // 0..50 for rounded-square
  aspectRatio: CameraAspectRatio;
  polygon: PolygonConfig;
  borderWidth: number; // 0..8 px
  borderColor: string;
}

export interface CameraOverlayState {
  enabled: boolean;
  x: number; // Normalized 0..1 center X on stage
  y: number; // Normalized 0..1 center Y on stage
  widthFraction: number; // 0.10..0.65 relative to stage width
  opacity: number; // 0.1..1.0
  mirrored: boolean;
  mask: CameraMaskConfig;
}

export interface CropRegion {
  x: number; // Normalized 0..1 left
  y: number; // Normalized 0..1 top
  width: number; // Normalized 0.1..1
  height: number; // Normalized 0.1..1
}

export interface OutputSettings {
  resolution: '1080p' | '720p';
  fps: 30 | 60;
}

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  kind: 'videoinput' | 'audioinput';
}

export interface RecordedClip {
  id: string;
  name: string;
  blob: Blob;
  url: string;
  mimeType: string;
  durationMs: number;
  sizeBytes: number;
  width: number;
  height: number;
  createdAt: number;
  captureMode: CaptureSurfaceMode;
}

export interface ExportFormatSpec {
  id: ExportFormatId;
  label: string;
  extension: string;
  mimeType: string;
  codecLabel: string;
  description: string;
}
