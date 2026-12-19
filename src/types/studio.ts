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

export type SubtitleEngine = 'web-speech' | 'local-whisper';

export type SubtitlePositionPreset = 'bottom' | 'center' | 'top';

export type SubtitleAlign = 'left' | 'center' | 'right';

export type SubtitleFontFamily =
  | 'Plus Jakarta Sans'
  | 'Outfit'
  | 'Bricolage Grotesque'
  | 'Oswald'
  | 'Playfair Display'
  | 'JetBrains Mono';

export type SubtitleAnimation =
  | 'none'
  | 'fade-up'
  | 'pop'
  | 'typewriter'
  | 'karaoke'
  | 'wave';

export type SubtitleHighlightMode = 'none' | 'box' | 'word-pill';

export interface SubtitleStyleConfig {
  enabled: boolean;
  engine: SubtitleEngine;
  language: string;
  showSampleOnStage: boolean;
  positionPreset: SubtitlePositionPreset;
  yPercent: number; // 8..92
  xAlign: SubtitleAlign;
  maxWidthPercent: number; // 40..95
  maxLines: number; // 1..5
  fontFamily: SubtitleFontFamily;
  fontSize: number; // 20..76 px at 1080p
  fontWeight: 400 | 600 | 700 | 800;
  italic: boolean;
  uppercase: boolean;
  letterSpacing: number; // -1..8
  textColor: string;
  useGradient: boolean;
  gradientStart: string;
  gradientEnd: string;
  gradientAngle: number; // 0..180
  outlineEnabled: boolean;
  outlineColor: string;
  outlineWidth: number; // 1..12
  shadowEnabled: boolean;
  shadowColor: string;
  shadowBlur: number; // 0..24
  shadowOffsetX: number; // -12..12
  shadowOffsetY: number; // -12..12
  effect3dEnabled: boolean;
  effect3dDepth: number; // 1..10
  effect3dColor: string;
  glowEnabled: boolean;
  glowColor: string;
  glowBlur: number; // 4..32
  highlightMode: SubtitleHighlightMode;
  highlightColor: string;
  highlightOpacity: number; // 0.15..1
  highlightRadius: number; // 0..24
  highlightPadding: number; // 4..24
  animation: SubtitleAnimation;
}

export interface SubtitleCue {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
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
  subtitles: SubtitleCue[];
  subtitleStyle: SubtitleStyleConfig;
}

export interface ExportFormatSpec {
  id: ExportFormatId;
  label: string;
  extension: string;
  mimeType: string;
  codecLabel: string;
  description: string;
}
