export type ToolType =
  | 'select'
  | 'pan'
  | 'brush'
  | 'eraser'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'text';

export type BrushStyle = 'pen' | 'calligraphy' | 'highlighter' | 'pencil' | 'airbrush';

export type EraserMode = 'object' | 'partial';

export type ThemeMode = 'light' | 'dark';

export type GridStyle = 'blank' | 'dots' | 'grid' | 'ruled';

export interface GridSettings {
  style: GridStyle;
  spacing: number; // 10–100 px (world space)
  thickness: number; // 0.5–5 px (dot radius or line thickness)
  color: string | null; // null = theme default
  opacity: number; // 0.05–1
  backgroundColor: string | null; // null = theme default (#ffffff or #09090b)
}

export interface Point {
  x: number;
  y: number;
}

export interface StrokePoint {
  x: number;
  y: number;
  pressure: number;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface StrokeBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface BaseCanvasObject {
  id: string;
  opacity: number; // 0 to 1
}

export interface StrokeObject extends BaseCanvasObject {
  type: 'stroke';
  points: StrokePoint[];
  color: string;
  adaptiveColor?: boolean;
  size: number; // 1 to 100
  flow: number; // 0.01 to 1
  pressureEnabled: boolean;
  brushStyle?: BrushStyle; // defaults to 'pen' for backward compatibility
  bounds?: StrokeBounds; // precomputed padded world-space AABB for O(1) culling & hit-testing
}

export interface RectObject extends BaseCanvasObject {
  type: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  adaptiveStroke?: boolean;
  fillColor: string; // 'transparent' or hex
  strokeWidth: number;
  cornerRadius: number; // 0 to 100
}

export interface EllipseObject extends BaseCanvasObject {
  type: 'ellipse';
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  adaptiveStroke?: boolean;
  fillColor: string; // 'transparent' or hex
  strokeWidth: number;
}

export interface LineObject extends BaseCanvasObject {
  type: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strokeColor: string;
  adaptiveStroke?: boolean;
  strokeWidth: number;
}

export interface TextObject extends BaseCanvasObject {
  type: 'text';
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontSize: number;
  color: string;
  adaptiveColor?: boolean;
}

export interface ImageObject extends BaseCanvasObject {
  type: 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  dataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
}

export type CanvasObject =
  | StrokeObject
  | RectObject
  | EllipseObject
  | LineObject
  | TextObject
  | ImageObject;

export interface Slide {
  id: string;
  name: string;
  objects: CanvasObject[];
  camera: Camera;
}

export interface SlideHistory {
  past: CanvasObject[][];
  future: CanvasObject[][];
}

export interface BrushSettings {
  style: BrushStyle;
  size: number; // 1–100
  opacity: number; // 0–1
  flow: number; // 0.01–1
  color: string;
  adaptiveColor: boolean;
  pressureEnabled: boolean;
  palmRejection: boolean;
}

export interface SavedBrushPreset {
  id: string;
  name: string;
  brushStyle: BrushStyle;
  size: number;
  opacity: number;
  flow: number;
  color: string;
  adaptiveColor: boolean;
  pressureEnabled: boolean;
}

export interface EraserSettings {
  size: number; // 4–120
  mode: EraserMode;
}

export interface ShapeSettings {
  strokeColor: string;
  adaptiveStroke: boolean;
  fillColor: string; // 'transparent' or hex
  strokeWidth: number; // 1–40
  opacity: number; // 0–1
  cornerRadius: number; // 0–100
}

export interface TextSettings {
  fontSize: number; // 12–120
  color: string;
  adaptiveColor: boolean;
  opacity: number; // 0–1
}

export interface ProjectTag {
  id: string;
  name: string;
  color: string;
}

export interface WhiteboardProject {
  id: string;
  name: string;
  tags: string[]; // tag IDs
  slides: Slide[];
  activeSlideId: string;
  theme: ThemeMode;
  gridSettings: GridSettings;
  snapToGrid: boolean;
  thumbnail: string; // PNG data URL of Slide 1
  slideCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceProjectData {
  version: number;
  name?: string;
  tags?: string[];
  savedAt: string;
  theme: ThemeMode;
  gridStyle: GridStyle; // kept for backward compatibility
  gridSettings?: GridSettings;
  snapToGrid: boolean;
  favoriteColors: string[];
  activeSlideId: string;
  slides: Slide[];
}

export const TAG_ACCENT_COLORS = [
  '#2563eb',
  '#7c3aed',
  '#db2777',
  '#dc2626',
  '#ea580c',
  '#ca8a04',
  '#16a34a',
  '#0891b2',
];

export type ResizeHandle =
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'line-start'
  | 'line-end';

export const DEFAULT_LIGHT_INK = '#0f172a';
export const DEFAULT_DARK_INK = '#f8fafc';
export const DEFAULT_LIGHT_GRID_COLOR = '#64748b';
export const DEFAULT_DARK_GRID_COLOR = '#a1a1aa';
export const GRID_UNIT = 28;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4.0;

export const TEXT_LINE_HEIGHT_RATIO = 1.35;
export const TEXT_FONT_FAMILY =
  '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export const BRUSH_STYLE_LABELS: Record<BrushStyle, string> = {
  pen: 'Smooth Pen',
  calligraphy: 'Calligraphy',
  highlighter: 'Highlighter',
  pencil: 'Pencil',
  airbrush: 'Soft Airbrush',
};

export const BRUSH_STYLE_SHORT_LABELS: Record<BrushStyle, string> = {
  pen: 'Pen',
  calligraphy: 'Calligraphy',
  highlighter: 'Highlighter',
  pencil: 'Pencil',
  airbrush: 'Airbrush',
};

export const DEFAULT_GRID_SETTINGS: GridSettings = {
  style: 'dots',
  spacing: GRID_UNIT,
  thickness: 1.5,
  color: null,
  opacity: 0.35,
  backgroundColor: null,
};

export const QUICK_PALETTE_COLORS = [
  '#0f172a',
  '#f8fafc',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#06b6d4',
  '#2563eb',
  '#8b5cf6',
  '#ec4899',
];

export const CANVAS_BG_TINTS: Array<{ label: string; color: string | null }> = [
  { label: 'Theme Default', color: null },
  { label: 'Pure White', color: '#ffffff' },
  { label: 'Warm Paper', color: '#faf8f3' },
  { label: 'Soft Slate', color: '#f1f5f9' },
  { label: 'Drafting Blue', color: '#eff6ff' },
  { label: 'Deep Black', color: '#09090b' },
  { label: 'Charcoal', color: '#18181b' },
  { label: 'Blueprint Navy', color: '#0f172a' },
];
