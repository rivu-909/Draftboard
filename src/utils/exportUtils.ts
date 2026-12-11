import { jsPDF } from 'jspdf';
import {
  Camera,
  DEFAULT_GRID_SETTINGS,
  GridSettings,
  GridStyle,
  Slide,
  ThemeMode,
  WorkspaceProjectData,
} from '../types/whiteboard';
import { preloadSlideImages, renderWhiteboardScene } from './canvasRenderer';
import { getCombinedBounds, measureTextDimensions } from './geometry';

const EXPORT_WIDTH = 1920;
const EXPORT_HEIGHT = 1080;

function normalizeSlideObjectsForExport(slide: Slide): Slide {
  return {
    ...slide,
    objects: slide.objects.map((obj) => {
      if (obj.type !== 'text') return obj;
      const dims = measureTextDimensions(obj.text, obj.fontSize);
      return { ...obj, width: dims.width, height: dims.height };
    }),
  };
}

function computeExportCamera(
  slide: Slide,
  targetW: number,
  targetH: number,
  viewportWidth: number,
  viewportHeight: number
): Camera {
  const bounds = getCombinedBounds(slide.objects);

  // Gracefully frame empty slides using the current viewport center
  if (!bounds) {
    const scale = Math.min(
      targetW / Math.max(1, viewportWidth),
      targetH / Math.max(1, viewportHeight)
    );
    return {
      zoom: slide.camera.zoom * scale,
      x: slide.camera.x * scale + (targetW - viewportWidth * scale) / 2,
      y: slide.camera.y * scale + (targetH - viewportHeight * scale) / 2,
    };
  }

  const padding = 80;
  const minContentW = Math.max(bounds.width + padding * 2, 960);
  const minContentH = Math.max(bounds.height + padding * 2, 540);
  const zoom = Math.min(targetW / minContentW, targetH / minContentH);

  const contentCenterX = bounds.x + bounds.width / 2;
  const contentCenterY = bounds.y + bounds.height / 2;

  return {
    zoom,
    x: targetW / 2 - contentCenterX * zoom,
    y: targetH / 2 - contentCenterY * zoom,
  };
}

async function renderSlideToDataUrl(
  rawSlide: Slide,
  theme: ThemeMode,
  gridSettings: GridSettings,
  includeGrid: boolean,
  format: 'image/png' | 'image/jpeg',
  viewportWidth: number,
  viewportHeight: number,
  scale = 2
): Promise<string> {
  const slide = normalizeSlideObjectsForExport(rawSlide);
  await preloadSlideImages(slide.objects);

  const canvas = document.createElement('canvas');
  canvas.width = EXPORT_WIDTH * scale;
  canvas.height = EXPORT_HEIGHT * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create export canvas context');
  }

  const exportCamera = computeExportCamera(
    slide,
    EXPORT_WIDTH,
    EXPORT_HEIGHT,
    viewportWidth,
    viewportHeight
  );

  // Preserve custom background tint even when Include Grid is unchecked
  const effectiveGridSettings: GridSettings = includeGrid
    ? gridSettings
    : { ...gridSettings, style: 'blank' };

  renderWhiteboardScene(ctx, {
    width: EXPORT_WIDTH,
    height: EXPORT_HEIGHT,
    dpr: scale,
    camera: exportCamera,
    theme,
    gridSettings: effectiveGridSettings,
    objects: slide.objects,
  });

  return format === 'image/jpeg'
    ? canvas.toDataURL('image/jpeg', 0.92)
    : canvas.toDataURL('image/png');
}

function triggerDownload(href: string, filename: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function sanitizeFileName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-|-$/g, '') || 'slide';
}

export async function exportSlideAsImage(
  slide: Slide,
  theme: ThemeMode,
  gridSettings: GridSettings,
  includeGrid: boolean,
  format: 'png' | 'jpeg',
  viewportWidth: number,
  viewportHeight: number
): Promise<void> {
  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const dataUrl = await renderSlideToDataUrl(
    slide,
    theme,
    gridSettings,
    includeGrid,
    mime,
    viewportWidth,
    viewportHeight,
    2
  );
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  triggerDownload(dataUrl, `draftboard-${sanitizeFileName(slide.name)}.${ext}`);
}

export async function exportAllSlidesAsPdf(
  slides: Slide[],
  theme: ThemeMode,
  gridSettings: GridSettings,
  includeGrid: boolean,
  viewportWidth: number,
  viewportHeight: number
): Promise<void> {
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: [960, 540],
  });

  for (let i = 0; i < slides.length; i++) {
    if (i > 0) {
      pdf.addPage([960, 540], 'landscape');
    }
    const dataUrl = await renderSlideToDataUrl(
      slides[i],
      theme,
      gridSettings,
      includeGrid,
      'image/jpeg',
      viewportWidth,
      viewportHeight,
      1.5
    );
    pdf.addImage(dataUrl, 'JPEG', 0, 0, 960, 540, undefined, 'FAST');
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  pdf.save(`draftboard-deck-${dateStamp}.pdf`);
}

export function exportProjectAsJson(data: WorkspaceProjectData): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const baseName = data.name ? sanitizeFileName(data.name) : `draftboard-project-${dateStamp}`;
  triggerDownload(url, `${baseName}.json`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseGridStyle(val: unknown): GridStyle {
  if (val === 'blank' || val === 'dots' || val === 'grid' || val === 'ruled') {
    return val;
  }
  return 'dots';
}

export function normalizeGridSettings(
  rawGridSettings: unknown,
  fallbackStyle: unknown
): GridSettings {
  const baseStyle = parseGridStyle(fallbackStyle);
  if (!rawGridSettings || typeof rawGridSettings !== 'object') {
    return { ...DEFAULT_GRID_SETTINGS, style: baseStyle };
  }
  const g = rawGridSettings as Partial<GridSettings>;
  return {
    style: g.style ? parseGridStyle(g.style) : baseStyle,
    spacing:
      typeof g.spacing === 'number' && !Number.isNaN(g.spacing)
        ? Math.max(10, Math.min(100, Math.round(g.spacing)))
        : DEFAULT_GRID_SETTINGS.spacing,
    thickness:
      typeof g.thickness === 'number' && !Number.isNaN(g.thickness)
        ? Math.max(0.5, Math.min(5, g.thickness))
        : DEFAULT_GRID_SETTINGS.thickness,
    color: typeof g.color === 'string' && g.color.trim() ? g.color : null,
    opacity:
      typeof g.opacity === 'number' && !Number.isNaN(g.opacity)
        ? Math.max(0.05, Math.min(1, g.opacity))
        : DEFAULT_GRID_SETTINGS.opacity,
    backgroundColor:
      typeof g.backgroundColor === 'string' && g.backgroundColor.trim()
        ? g.backgroundColor
        : null,
  };
}

export function validateImportedProject(raw: unknown): WorkspaceProjectData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<WorkspaceProjectData>;
  if (!Array.isArray(obj.slides) || obj.slides.length === 0) return null;

  const validSlides: Slide[] = obj.slides
    .filter((s): s is Slide => Boolean(s && typeof s.id === 'string' && Array.isArray(s.objects)))
    .map((s, idx) => ({
      id: s.id,
      name: typeof s.name === 'string' && s.name.trim() ? s.name : `Slide ${idx + 1}`,
      objects: s.objects,
      camera:
        s.camera &&
        typeof s.camera.x === 'number' &&
        typeof s.camera.y === 'number' &&
        typeof s.camera.zoom === 'number'
          ? s.camera
          : { x: 0, y: 0, zoom: 1 },
    }));

  if (validSlides.length === 0) return null;

  const theme: ThemeMode = obj.theme === 'dark' ? 'dark' : 'light';
  const gridSettings = normalizeGridSettings(obj.gridSettings, obj.gridStyle);

  return {
    version: typeof obj.version === 'number' ? obj.version : 2,
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : undefined,
    tags: Array.isArray(obj.tags)
      ? obj.tags.filter((t): t is string => typeof t === 'string')
      : undefined,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
    theme,
    gridStyle: gridSettings.style,
    gridSettings,
    snapToGrid: Boolean(obj.snapToGrid),
    favoriteColors: Array.isArray(obj.favoriteColors)
      ? obj.favoriteColors.filter((c): c is string => typeof c === 'string')
      : [],
    activeSlideId:
      typeof obj.activeSlideId === 'string' &&
      validSlides.some((s) => s.id === obj.activeSlideId)
        ? obj.activeSlideId
        : validSlides[0].id,
    slides: validSlides,
  };
}
