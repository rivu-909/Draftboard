import { GridSettings, Slide, ThemeMode } from '../types/whiteboard';
import { preloadSlideImages, renderWhiteboardScene } from './canvasRenderer';
import { getCombinedBounds } from './geometry';

const THUMB_WIDTH = 480;
const THUMB_HEIGHT = 270;

export async function generateSlideThumbnail(
  slide: Slide | undefined,
  theme: ThemeMode,
  gridSettings: GridSettings
): Promise<string> {
  if (typeof document === 'undefined' || !slide) return '';

  try {
    await preloadSlideImages(slide.objects);

    const canvas = document.createElement('canvas');
    canvas.width = THUMB_WIDTH;
    canvas.height = THUMB_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const bounds = getCombinedBounds(slide.objects);
    let cam = { x: 0, y: 0, zoom: 0.35 };

    if (bounds) {
      const pad = 72;
      const contentW = Math.max(bounds.width + pad * 2, 800);
      const contentH = Math.max(bounds.height + pad * 2, 450);
      const zoom = Math.min(THUMB_WIDTH / contentW, THUMB_HEIGHT / contentH);
      const cx = bounds.x + bounds.width / 2;
      const cy = bounds.y + bounds.height / 2;
      cam = {
        zoom,
        x: THUMB_WIDTH / 2 - cx * zoom,
        y: THUMB_HEIGHT / 2 - cy * zoom,
      };
    }

    renderWhiteboardScene(ctx, {
      width: THUMB_WIDTH,
      height: THUMB_HEIGHT,
      dpr: 1,
      camera: cam,
      theme,
      gridSettings,
      objects: slide.objects,
    });

    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}
