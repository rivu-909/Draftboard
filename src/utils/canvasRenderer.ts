import {
  Bounds,
  Camera,
  CanvasObject,
  DEFAULT_DARK_GRID_COLOR,
  DEFAULT_LIGHT_GRID_COLOR,
  GridSettings,
  ImageObject,
  LineObject,
  Point,
  RectObject,
  StrokeObject,
  TEXT_FONT_FAMILY,
  TEXT_LINE_HEIGHT_RATIO,
  TextObject,
  ThemeMode,
} from '../types/whiteboard';
import { getCombinedBounds, getHandlePositions, getObjectBounds, resolveInkColor } from './geometry';

const imageCache = new Map<string, HTMLImageElement>();
const imageLoadingSet = new Set<string>();

export function getCachedImage(
  dataUrl: string,
  onLoad?: () => void
): HTMLImageElement | null {
  const existing = imageCache.get(dataUrl);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return existing;
  }
  if (!imageLoadingSet.has(dataUrl)) {
    imageLoadingSet.add(dataUrl);
    const img = new Image();
    img.onload = () => {
      imageCache.set(dataUrl, img);
      imageLoadingSet.delete(dataUrl);
      onLoad?.();
    };
    img.onerror = () => {
      imageLoadingSet.delete(dataUrl);
    };
    img.src = dataUrl;
  }
  return null;
}

export async function preloadSlideImages(objects: CanvasObject[]): Promise<void> {
  const imageObjs = objects.filter((o): o is ImageObject => o.type === 'image');
  await Promise.all(
    imageObjs.map(
      (obj) =>
        new Promise<void>((resolve) => {
          const cached = imageCache.get(obj.dataUrl);
          if (cached && cached.complete && cached.naturalWidth > 0) {
            resolve();
            return;
          }
          const img = new Image();
          img.onload = () => {
            imageCache.set(obj.dataUrl, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = obj.dataUrl;
        })
    )
  );
}

let sharedScratchCanvas: HTMLCanvasElement | null = null;
let sharedScratchCtx: CanvasRenderingContext2D | null = null;

function getScratchCanvas(pixelWidth: number, pixelHeight: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  if (typeof document === 'undefined') return null;
  if (!sharedScratchCanvas) {
    sharedScratchCanvas = document.createElement('canvas');
    sharedScratchCtx = sharedScratchCanvas.getContext('2d');
  }
  if (!sharedScratchCtx) return null;
  if (
    sharedScratchCanvas.width !== pixelWidth ||
    sharedScratchCanvas.height !== pixelHeight
  ) {
    sharedScratchCanvas.width = pixelWidth;
    sharedScratchCanvas.height = pixelHeight;
  }
  return { canvas: sharedScratchCanvas, ctx: sharedScratchCtx };
}

export function getThemeBackground(theme: ThemeMode, backgroundColor?: string | null): string {
  if (backgroundColor) return backgroundColor;
  return theme === 'dark' ? '#09090b' : '#ffffff';
}

export function getEffectiveGridColor(theme: ThemeMode, customColor?: string | null): string {
  if (customColor) return customColor;
  return theme === 'dark' ? DEFAULT_DARK_GRID_COLOR : DEFAULT_LIGHT_GRID_COLOR;
}

export function drawBackgroundAndGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera,
  theme: ThemeMode,
  gridSettings: GridSettings
): void {
  // Fill canvas background (respecting optional custom background tint)
  ctx.save();
  ctx.fillStyle = getThemeBackground(theme, gridSettings.backgroundColor);
  ctx.fillRect(0, 0, width, height);

  if (gridSettings.style === 'blank') {
    ctx.restore();
    return;
  }

  const baseSpacing = Math.max(10, Math.min(100, gridSettings.spacing));
  // Smoothly scale up step only when zoomed far out so patterns never become solid mud
  let worldStep = baseSpacing;
  while (worldStep * camera.zoom < 7) {
    worldStep *= 2;
  }

  const startWorldX = Math.floor((-camera.x / camera.zoom) / worldStep) * worldStep;
  const endWorldX = Math.ceil(((width - camera.x) / camera.zoom) / worldStep) * worldStep;
  const startWorldY = Math.floor((-camera.y / camera.zoom) / worldStep) * worldStep;
  const endWorldY = Math.ceil(((height - camera.y) / camera.zoom) / worldStep) * worldStep;

  const patternColor = getEffectiveGridColor(theme, gridSettings.color);
  const baseOpacity = Math.max(0.05, Math.min(1, gridSettings.opacity));
  const thickness = Math.max(0.5, Math.min(5, gridSettings.thickness));
  const pixelOffset = thickness <= 1 ? 0.5 : thickness % 2 === 1 ? 0.5 : 0;

  if (gridSettings.style === 'dots') {
    ctx.fillStyle = patternColor;
    ctx.globalAlpha = baseOpacity;
    const dotRadius = Math.max(0.5, Math.min(8, thickness * Math.sqrt(Math.max(0.35, camera.zoom))));
    for (let wx = startWorldX; wx <= endWorldX; wx += worldStep) {
      const sx = wx * camera.zoom + camera.x;
      for (let wy = startWorldY; wy <= endWorldY; wy += worldStep) {
        const sy = wy * camera.zoom + camera.y;
        ctx.beginPath();
        ctx.arc(sx, sy, dotRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (gridSettings.style === 'grid') {
    const majorInterval = worldStep * 5;
    ctx.strokeStyle = patternColor;
    ctx.lineWidth = thickness;

    // Minor lines
    ctx.globalAlpha = baseOpacity;
    ctx.beginPath();
    for (let wx = startWorldX; wx <= endWorldX; wx += worldStep) {
      if (Math.abs(wx % majorInterval) < 0.001) continue;
      const sx = Math.round(wx * camera.zoom + camera.x) + pixelOffset;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let wy = startWorldY; wy <= endWorldY; wy += worldStep) {
      if (Math.abs(wy % majorInterval) < 0.001) continue;
      const sy = Math.round(wy * camera.zoom + camera.y) + pixelOffset;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();

    // Major lines every 5 steps (slightly stronger contrast)
    ctx.globalAlpha = Math.min(1, baseOpacity * 1.45);
    ctx.beginPath();
    for (let wx = startWorldX; wx <= endWorldX; wx += worldStep) {
      if (Math.abs(wx % majorInterval) >= 0.001) continue;
      const sx = Math.round(wx * camera.zoom + camera.x) + pixelOffset;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let wy = startWorldY; wy <= endWorldY; wy += worldStep) {
      if (Math.abs(wy % majorInterval) >= 0.001) continue;
      const sy = Math.round(wy * camera.zoom + camera.y) + pixelOffset;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();
  } else if (gridSettings.style === 'ruled') {
    ctx.strokeStyle = patternColor;
    ctx.globalAlpha = baseOpacity;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    for (let wy = startWorldY; wy <= endWorldY; wy += worldStep) {
      const sy = Math.round(wy * camera.zoom + camera.y) + pixelOffset;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();
  }

  ctx.restore();
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.max(0, Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  if (r > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  if (r > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  if (r > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  if (r > 0) ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function computePressureRadius(baseSize: number, pressure: number, enabled: boolean): number {
  if (!enabled) return Math.max(0.5, baseSize / 2);
  const clamped = Math.max(0.05, Math.min(1, pressure));
  // Smooth expressive pressure curve: 0.2x at feather touch up to 1.25x at firm press
  const factor = 0.2 + 1.05 * Math.pow(clamped, 0.85);
  return Math.max(0.5, (baseSize / 2) * factor);
}

function drawDabbedStrokeOnContext(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeObject,
  color: string
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  // Map flow (0.01..1) to per-dab alpha so low flow builds smoothly per pass
  const dabAlpha =
    stroke.flow >= 0.99 ? 1 : Math.max(0.012, 1 - Math.pow(1 - stroke.flow, 0.26));

  ctx.fillStyle = color;
  ctx.globalAlpha = dabAlpha;

  const stamp = (x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };

  if (pts.length === 1) {
    const r = computePressureRadius(stroke.size, pts[0].pressure, stroke.pressureEnabled);
    stamp(pts[0].x, pts[0].y, r);
    return;
  }

  let carryDist = 0;

  const stampSegment = (
    x0: number,
    y0: number,
    p0: number,
    x1: number,
    y1: number,
    p1: number
  ) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 0.001) return;

    const avgR = computePressureRadius(stroke.size, (p0 + p1) * 0.5, stroke.pressureEnabled);
    const step = Math.max(0.55, Math.min(avgR * 0.3, 6));

    let dist = carryDist;
    while (dist <= segLen) {
      const t = dist / segLen;
      const x = x0 + dx * t;
      const y = y0 + dy * t;
      const p = p0 + (p1 - p0) * t;
      const r = computePressureRadius(stroke.size, p, stroke.pressureEnabled);
      stamp(x, y, r);
      dist += step;
    }
    carryDist = dist - segLen;
  };

  // First stamp
  stamp(
    pts[0].x,
    pts[0].y,
    computePressureRadius(stroke.size, pts[0].pressure, stroke.pressureEnabled)
  );

  // Smooth quadratic interpolation between midpoints
  let prevX = pts[0].x;
  let prevY = pts[0].y;
  let prevP = pts[0].pressure;

  for (let i = 1; i < pts.length; i++) {
    const curr = pts[i];
    const next = pts[i + 1];

    if (next) {
      const midX = (curr.x + next.x) * 0.5;
      const midY = (curr.y + next.y) * 0.5;
      const midP = (curr.pressure + next.pressure) * 0.5;

      // Subdivide quadratic curve (prev -> curr -> mid) into smooth micro-segments
      const chord = Math.hypot(midX - prevX, midY - prevY) + Math.hypot(curr.x - prevX, curr.y - prevY);
      const subSteps = Math.max(2, Math.min(16, Math.ceil(chord / 4)));
      let sx = prevX;
      let sy = prevY;
      let sp = prevP;

      for (let s = 1; s <= subSteps; s++) {
        const t = s / subSteps;
        const inv = 1 - t;
        const qx = inv * inv * prevX + 2 * inv * t * curr.x + t * t * midX;
        const qy = inv * inv * prevY + 2 * inv * t * curr.y + t * t * midY;
        const qp = inv * inv * prevP + 2 * inv * t * curr.pressure + t * t * midP;
        stampSegment(sx, sy, sp, qx, qy, qp);
        sx = qx;
        sy = qy;
        sp = qp;
      }

      prevX = midX;
      prevY = midY;
      prevP = midP;
    } else {
      stampSegment(prevX, prevY, prevP, curr.x, curr.y, curr.pressure);
    }
  }
}

function drawStrokeObject(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeObject,
  camera: Camera,
  dpr: number,
  viewportW: number,
  viewportH: number,
  theme: ThemeMode
): void {
  if (stroke.points.length === 0 || stroke.opacity <= 0) return;

  const color = resolveInkColor(stroke.color, stroke.adaptiveColor, theme);
  const needsDabs = stroke.pressureEnabled || stroke.flow < 0.99;

  // Fast path: uniform stroke width and full flow (single path guarantees uniform opacity without self-overlap)
  if (!needsDabs) {
    ctx.save();
    ctx.globalAlpha = stroke.opacity;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = stroke.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const pts = stroke.points;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, stroke.size / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = (pts[i].x + pts[i + 1].x) * 0.5;
        const midY = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Complex brush path (pressure sensitivity and/or flow < 100%):
  // If opacity < 1, render onto offscreen scratch canvas first so opacity caps the whole stroke cleanly.
  if (stroke.opacity < 0.99) {
    const pixelW = Math.max(1, Math.round(viewportW * dpr));
    const pixelH = Math.max(1, Math.round(viewportH * dpr));
    const scratch = getScratchCanvas(pixelW, pixelH);
    if (scratch) {
      const { canvas: sc, ctx: sctx } = scratch;
      // Clear only the stroke's projected screen bounding box for high performance
      const b = getObjectBounds(stroke);
      const pad = Math.ceil((stroke.size * 0.8 + 8) * camera.zoom * dpr);
      const sx = Math.max(0, Math.floor((b.x * camera.zoom + camera.x) * dpr) - pad);
      const sy = Math.max(0, Math.floor((b.y * camera.zoom + camera.y) * dpr) - pad);
      const sw = Math.min(pixelW - sx, Math.ceil(b.width * camera.zoom * dpr) + pad * 2);
      const sh = Math.min(pixelH - sy, Math.ceil(b.height * camera.zoom * dpr) + pad * 2);

      if (sw <= 0 || sh <= 0) return;

      sctx.save();
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(sx, sy, sw, sh);
      sctx.setTransform(
        camera.zoom * dpr,
        0,
        0,
        camera.zoom * dpr,
        camera.x * dpr,
        camera.y * dpr
      );
      drawDabbedStrokeOnContext(sctx, stroke, color);
      sctx.restore();

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = stroke.opacity;
      ctx.drawImage(sc, sx, sy, sw, sh, sx, sy, sw, sh);
      ctx.restore();
      return;
    }
  }

  // Opacity === 1 with pressure or flow < 1: draw dabs directly
  ctx.save();
  drawDabbedStrokeOnContext(ctx, stroke, color);
  ctx.restore();
}

function drawRectObject(ctx: CanvasRenderingContext2D, rect: RectObject, theme: ThemeMode): void {
  const b = getObjectBounds(rect);
  if (b.width <= 0 && b.height <= 0) return;

  ctx.save();
  ctx.globalAlpha = rect.opacity;
  drawRoundedRectPath(ctx, b.x, b.y, b.width, b.height, rect.cornerRadius);

  if (rect.fillColor && rect.fillColor !== 'transparent') {
    ctx.fillStyle = rect.fillColor;
    ctx.fill();
  }
  if (rect.strokeWidth > 0) {
    ctx.strokeStyle = resolveInkColor(rect.strokeColor, rect.adaptiveStroke, theme);
    ctx.lineWidth = rect.strokeWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

function drawEllipseObject(
  ctx: CanvasRenderingContext2D,
  ellipse: {
    x: number;
    y: number;
    width: number;
    height: number;
    strokeColor: string;
    adaptiveStroke?: boolean;
    fillColor: string;
    strokeWidth: number;
    opacity: number;
  },
  theme: ThemeMode
): void {
  const b = getObjectBounds({ ...ellipse, id: '', type: 'ellipse' });
  const rx = b.width / 2;
  const ry = b.height / 2;
  if (rx <= 0 && ry <= 0) return;

  ctx.save();
  ctx.globalAlpha = ellipse.opacity;
  ctx.beginPath();
  ctx.ellipse(b.x + rx, b.y + ry, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2);

  if (ellipse.fillColor && ellipse.fillColor !== 'transparent') {
    ctx.fillStyle = ellipse.fillColor;
    ctx.fill();
  }
  if (ellipse.strokeWidth > 0) {
    ctx.strokeStyle = resolveInkColor(ellipse.strokeColor, ellipse.adaptiveStroke, theme);
    ctx.lineWidth = ellipse.strokeWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function drawLineObject(ctx: CanvasRenderingContext2D, line: LineObject, theme: ThemeMode): void {
  ctx.save();
  ctx.globalAlpha = line.opacity;
  ctx.strokeStyle = resolveInkColor(line.strokeColor, line.adaptiveStroke, theme);
  ctx.lineWidth = line.strokeWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(line.x1, line.y1);
  ctx.lineTo(line.x2, line.y2);
  ctx.stroke();
  ctx.restore();
}

function drawTextObject(ctx: CanvasRenderingContext2D, obj: TextObject, theme: ThemeMode): void {
  if (!obj.text) return;
  ctx.save();
  ctx.globalAlpha = obj.opacity;
  ctx.fillStyle = resolveInkColor(obj.color, obj.adaptiveColor, theme);
  ctx.font = `500 ${obj.fontSize}px ${TEXT_FONT_FAMILY}`;
  ctx.textBaseline = 'top';

  const lines = obj.text.replace(/\r\n/g, '\n').split('\n');
  const lineHeight = obj.fontSize * TEXT_LINE_HEIGHT_RATIO;
  lines.forEach((line, index) => {
    ctx.fillText(line, obj.x, obj.y + index * lineHeight);
  });
  ctx.restore();
}

function drawImageObject(
  ctx: CanvasRenderingContext2D,
  obj: ImageObject,
  onImageLoad?: () => void
): void {
  const b = getObjectBounds(obj);
  const img = getCachedImage(obj.dataUrl, onImageLoad);

  ctx.save();
  ctx.globalAlpha = obj.opacity;
  if (img) {
    ctx.drawImage(img, b.x, b.y, b.width, b.height);
  } else {
    ctx.fillStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.fillRect(b.x, b.y, b.width, b.height);
  }
  ctx.restore();
}

export interface RenderOptions {
  width: number;
  height: number;
  dpr: number;
  camera: Camera;
  theme: ThemeMode;
  gridSettings: GridSettings;
  objects: CanvasObject[];
  draftObject?: CanvasObject | null;
  selectedIds?: string[];
  editingTextId?: string | null;
  marqueeBounds?: Bounds | null;
  eraserCursor?: { worldPoint: Point; radius: number } | null;
  onImageLoad?: () => void;
}

export function renderWhiteboardScene(
  ctx: CanvasRenderingContext2D,
  opts: RenderOptions
): void {
  const {
    width,
    height,
    dpr,
    camera,
    theme,
    gridSettings,
    objects,
    draftObject,
    selectedIds = [],
    editingTextId,
    marqueeBounds,
    eraserCursor,
    onImageLoad,
  } = opts;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Background & adaptive customizable grid
  drawBackgroundAndGrid(ctx, width, height, camera, theme, gridSettings);

  // 2. World-space objects
  ctx.save();
  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.zoom, camera.zoom);

  // Viewport culling bounds in world space
  const viewMinX = -camera.x / camera.zoom - 120;
  const viewMinY = -camera.y / camera.zoom - 120;
  const viewMaxX = (width - camera.x) / camera.zoom + 120;
  const viewMaxY = (height - camera.y) / camera.zoom + 120;

  const renderSingle = (obj: CanvasObject) => {
    if (obj.type === 'text' && obj.id === editingTextId) return;

    const b = getObjectBounds(obj);
    if (
      b.x + b.width < viewMinX ||
      b.x > viewMaxX ||
      b.y + b.height < viewMinY ||
      b.y > viewMaxY
    ) {
      return;
    }

    switch (obj.type) {
      case 'stroke':
        drawStrokeObject(ctx, obj, camera, dpr, width, height, theme);
        break;
      case 'rect':
        drawRectObject(ctx, obj, theme);
        break;
      case 'ellipse':
        drawEllipseObject(ctx, obj, theme);
        break;
      case 'line':
        drawLineObject(ctx, obj, theme);
        break;
      case 'text':
        drawTextObject(ctx, obj, theme);
        break;
      case 'image':
        drawImageObject(ctx, obj, onImageLoad);
        break;
    }
  };

  for (const obj of objects) {
    renderSingle(obj);
  }
  if (draftObject) {
    renderSingle(draftObject);
  }

  ctx.restore();

  // 3. Selection handles & marquee overlay (drawn in crisp screen space)
  if (selectedIds.length > 0) {
    const selectedObjects = objects.filter((o) => selectedIds.includes(o.id));
    if (selectedObjects.length > 0) {
      const singleLine =
        selectedObjects.length === 1 && selectedObjects[0].type === 'line'
          ? selectedObjects[0]
          : null;
      const accent = theme === 'dark' ? '#3b82f6' : '#2563eb';
      const handleFill = theme === 'dark' ? '#18181b' : '#ffffff';

      if (singleLine) {
        const sx1 = singleLine.x1 * camera.zoom + camera.x;
        const sy1 = singleLine.y1 * camera.zoom + camera.y;
        const sx2 = singleLine.x2 * camera.zoom + camera.x;
        const sy2 = singleLine.y2 * camera.zoom + camera.y;

        ctx.save();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(sx1, sy1);
        ctx.lineTo(sx2, sy2);
        ctx.stroke();
        ctx.setLineDash([]);

        for (const pt of [
          { x: sx1, y: sy1 },
          { x: sx2, y: sy2 },
        ]) {
          ctx.fillStyle = handleFill;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.75;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      } else {
        const combined = getCombinedBounds(selectedObjects);
        if (combined) {
          // Subtle individual outlines when multi-selected
          if (selectedObjects.length > 1) {
            ctx.save();
            ctx.strokeStyle =
              theme === 'dark' ? 'rgba(59, 130, 246, 0.35)' : 'rgba(37, 99, 235, 0.35)';
            ctx.lineWidth = 1;
            for (const so of selectedObjects) {
              const sb = getObjectBounds(so);
              ctx.strokeRect(
                sb.x * camera.zoom + camera.x,
                sb.y * camera.zoom + camera.y,
                sb.width * camera.zoom,
                sb.height * camera.zoom
              );
            }
            ctx.restore();
          }

          const pad = 4;
          const bx = combined.x * camera.zoom + camera.x - pad;
          const by = combined.y * camera.zoom + camera.y - pad;
          const bw = combined.width * camera.zoom + pad * 2;
          const bh = combined.height * camera.zoom + pad * 2;

          ctx.save();
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(bx, by, bw, bh);

          const handles = getHandlePositions(combined);
          const hs = 8;
          ctx.fillStyle = handleFill;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.5;
          for (const h of handles) {
            const hx = h.x * camera.zoom + camera.x;
            const hy = h.y * camera.zoom + camera.y;
            ctx.beginPath();
            ctx.roundRect(hx - hs / 2, hy - hs / 2, hs, hs, 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }
  }

  // Marquee selection box
  if (marqueeBounds) {
    const mx = marqueeBounds.x * camera.zoom + camera.x;
    const my = marqueeBounds.y * camera.zoom + camera.y;
    const mw = marqueeBounds.width * camera.zoom;
    const mh = marqueeBounds.height * camera.zoom;
    ctx.save();
    ctx.fillStyle = theme === 'dark' ? 'rgba(59, 130, 246, 0.14)' : 'rgba(37, 99, 235, 0.1)';
    ctx.strokeStyle = theme === 'dark' ? '#3b82f6' : '#2563eb';
    ctx.lineWidth = 1.25;
    ctx.fillRect(mx, my, mw, mh);
    ctx.strokeRect(mx, my, mw, mh);
    ctx.restore();
  }

  // Eraser circular live cursor
  if (eraserCursor) {
    const ex = eraserCursor.worldPoint.x * camera.zoom + camera.x;
    const ey = eraserCursor.worldPoint.y * camera.zoom + camera.y;
    const er = Math.max(3, eraserCursor.radius * camera.zoom);
    ctx.save();
    ctx.strokeStyle = theme === 'dark' ? 'rgba(244, 244, 245, 0.8)' : 'rgba(15, 23, 42, 0.7)';
    ctx.fillStyle = theme === 'dark' ? 'rgba(244, 244, 245, 0.08)' : 'rgba(15, 23, 42, 0.06)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(ex, ey, er, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}
