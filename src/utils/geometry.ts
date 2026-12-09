import {
  Bounds,
  Camera,
  CanvasObject,
  DEFAULT_DARK_INK,
  DEFAULT_LIGHT_INK,
  GRID_UNIT,
  LineObject,
  Point,
  ResizeHandle,
  StrokePoint,
  TEXT_FONT_FAMILY,
  TEXT_LINE_HEIGHT_RATIO,
  TextObject,
  ThemeMode,
} from '../types/whiteboard';

let sharedMeasureCanvas: HTMLCanvasElement | null = null;
let sharedMeasureCtx: CanvasRenderingContext2D | null = null;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedMeasureCanvas) {
    sharedMeasureCanvas = document.createElement('canvas');
    sharedMeasureCtx = sharedMeasureCanvas.getContext('2d');
  }
  return sharedMeasureCtx;
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function screenToWorld(screenX: number, screenY: number, camera: Camera): Point {
  return {
    x: (screenX - camera.x) / camera.zoom,
    y: (screenY - camera.y) / camera.zoom,
  };
}

export function worldToScreen(worldX: number, worldY: number, camera: Camera): Point {
  return {
    x: worldX * camera.zoom + camera.x,
    y: worldY * camera.zoom + camera.y,
  };
}

export function snapValue(value: number, enabled: boolean, gridSize = GRID_UNIT): number {
  if (!enabled) return value;
  const safeStep = Math.max(1, gridSize);
  return Math.round(value / safeStep) * safeStep;
}

export function snapPoint(point: Point, enabled: boolean, gridSize = GRID_UNIT): Point {
  if (!enabled) return point;
  const safeStep = Math.max(1, gridSize);
  return {
    x: Math.round(point.x / safeStep) * safeStep,
    y: Math.round(point.y / safeStep) * safeStep,
  };
}

export function resolveInkColor(
  color: string,
  adaptive: boolean | undefined,
  theme: ThemeMode
): string {
  if (adaptive) {
    return theme === 'dark' ? DEFAULT_DARK_INK : DEFAULT_LIGHT_INK;
  }
  const lower = color.toLowerCase();
  if (theme === 'dark' && (lower === '#0f172a' || lower === '#000000')) {
    return DEFAULT_DARK_INK;
  }
  if (theme === 'light' && (lower === '#f8fafc' || lower === '#ffffff')) {
    return DEFAULT_LIGHT_INK;
  }
  return color;
}

export function measureTextDimensions(
  text: string,
  fontSize: number
): { width: number; height: number } {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = (normalized.length > 0 ? normalized : ' ').split('\n');
  const lineHeight = fontSize * TEXT_LINE_HEIGHT_RATIO;
  let maxWidth = Math.max(24, fontSize * 1.2);

  const ctx = getMeasureContext();
  if (ctx) {
    ctx.font = `500 ${fontSize}px ${TEXT_FONT_FAMILY}`;
    for (const line of lines) {
      const m = ctx.measureText(line.length > 0 ? line : ' ');
      const tightW =
        typeof m.actualBoundingBoxRight === 'number' &&
        typeof m.actualBoundingBoxLeft === 'number'
          ? m.actualBoundingBoxRight + Math.max(0, m.actualBoundingBoxLeft)
          : m.width;
      const lineW = Math.max(m.width, tightW);
      if (lineW > maxWidth) maxWidth = lineW;
    }
  } else {
    for (const line of lines) {
      maxWidth = Math.max(maxWidth, line.length * fontSize * 0.62);
    }
  }

  return {
    width: Math.max(24, Math.ceil(maxWidth + 6)),
    height: Math.max(Math.ceil(lineHeight), Math.ceil(lines.length * lineHeight)),
  };
}

export function getObjectBounds(obj: CanvasObject): Bounds {
  switch (obj.type) {
    case 'stroke': {
      if (obj.points.length === 0) {
        return { x: 0, y: 0, width: 0, height: 0 };
      }
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const pt of obj.points) {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }
      const pad = obj.size / 2;
      return {
        x: minX - pad,
        y: minY - pad,
        width: Math.max(4, maxX - minX + obj.size),
        height: Math.max(4, maxY - minY + obj.size),
      };
    }
    case 'rect':
    case 'ellipse':
    case 'image':
    case 'text': {
      const x = obj.width >= 0 ? obj.x : obj.x + obj.width;
      const y = obj.height >= 0 ? obj.y : obj.y + obj.height;
      return {
        x,
        y,
        width: Math.abs(obj.width),
        height: Math.abs(obj.height),
      };
    }
    case 'line': {
      const minX = Math.min(obj.x1, obj.x2);
      const minY = Math.min(obj.y1, obj.y2);
      const maxX = Math.max(obj.x1, obj.x2);
      const maxY = Math.max(obj.y1, obj.y2);
      return {
        x: minX,
        y: minY,
        width: Math.max(2, maxX - minX),
        height: Math.max(2, maxY - minY),
      };
    }
  }
}

export function getCombinedBounds(objects: CanvasObject[]): Bounds | null {
  if (objects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const obj of objects) {
    const b = getObjectBounds(obj);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(4, maxX - minX),
    height: Math.max(4, maxY - minY),
  };
}

export function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

export function hitTestObject(obj: CanvasObject, worldPoint: Point, zoom: number): boolean {
  const hitMargin = Math.max(6 / zoom, 4);

  switch (obj.type) {
    case 'stroke': {
      const bounds = getObjectBounds(obj);
      if (
        worldPoint.x < bounds.x - hitMargin ||
        worldPoint.x > bounds.x + bounds.width + hitMargin ||
        worldPoint.y < bounds.y - hitMargin ||
        worldPoint.y > bounds.y + bounds.height + hitMargin
      ) {
        return false;
      }
      const threshold = Math.max(obj.size / 2, 4) + hitMargin;
      if (obj.points.length === 1) {
        return Math.hypot(worldPoint.x - obj.points[0].x, worldPoint.y - obj.points[0].y) <= threshold;
      }
      for (let i = 1; i < obj.points.length; i++) {
        if (distanceToSegment(worldPoint, obj.points[i - 1], obj.points[i]) <= threshold) {
          return true;
        }
      }
      return false;
    }

    case 'rect': {
      const b = getObjectBounds(obj);
      const pad = obj.strokeWidth / 2 + hitMargin;
      const inOuter =
        worldPoint.x >= b.x - pad &&
        worldPoint.x <= b.x + b.width + pad &&
        worldPoint.y >= b.y - pad &&
        worldPoint.y <= b.y + b.height + pad;
      if (!inOuter) return false;

      if (obj.fillColor && obj.fillColor !== 'transparent') {
        return true;
      }
      // Hollow rectangle: check border hit
      const innerPad = Math.max(obj.strokeWidth / 2 + hitMargin, 4);
      const inInner =
        worldPoint.x > b.x + innerPad &&
        worldPoint.x < b.x + b.width - innerPad &&
        worldPoint.y > b.y + innerPad &&
        worldPoint.y < b.y + b.height - innerPad;
      return !inInner;
    }

    case 'ellipse': {
      const b = getObjectBounds(obj);
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const rx = Math.max(1, b.width / 2);
      const ry = Math.max(1, b.height / 2);
      const pad = obj.strokeWidth / 2 + hitMargin;

      const normOuter =
        ((worldPoint.x - cx) ** 2) / ((rx + pad) ** 2) +
        ((worldPoint.y - cy) ** 2) / ((ry + pad) ** 2);
      if (normOuter > 1) return false;

      if (obj.fillColor && obj.fillColor !== 'transparent') {
        return true;
      }
      const rxIn = Math.max(0.1, rx - pad);
      const ryIn = Math.max(0.1, ry - pad);
      if (rx <= pad || ry <= pad) return true;
      const normInner =
        ((worldPoint.x - cx) ** 2) / (rxIn ** 2) + ((worldPoint.y - cy) ** 2) / (ryIn ** 2);
      return normInner >= 1;
    }

    case 'line': {
      const threshold = Math.max(obj.strokeWidth / 2, 4) + hitMargin;
      return (
        distanceToSegment(
          worldPoint,
          { x: obj.x1, y: obj.y1 },
          { x: obj.x2, y: obj.y2 }
        ) <= threshold
      );
    }

    case 'text':
    case 'image': {
      const b = getObjectBounds(obj);
      return (
        worldPoint.x >= b.x - hitMargin &&
        worldPoint.x <= b.x + b.width + hitMargin &&
        worldPoint.y >= b.y - hitMargin &&
        worldPoint.y <= b.y + b.height + hitMargin
      );
    }
  }
}

export function translateObject(obj: CanvasObject, dx: number, dy: number): CanvasObject {
  switch (obj.type) {
    case 'stroke':
      return {
        ...obj,
        points: obj.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
      };
    case 'line':
      return {
        ...obj,
        x1: obj.x1 + dx,
        y1: obj.y1 + dy,
        x2: obj.x2 + dx,
        y2: obj.y2 + dy,
      };
    case 'rect':
    case 'ellipse':
    case 'text':
    case 'image':
      return {
        ...obj,
        x: obj.x + dx,
        y: obj.y + dy,
      };
  }
}

export function resizeObjectToBounds(
  original: CanvasObject,
  origGroupBounds: Bounds,
  newGroupBounds: Bounds
): CanvasObject {
  const safeOrigW = Math.max(1, origGroupBounds.width);
  const safeOrigH = Math.max(1, origGroupBounds.height);
  const scaleX = newGroupBounds.width / safeOrigW;
  const scaleY = newGroupBounds.height / safeOrigH;

  const mapX = (x: number) => newGroupBounds.x + (x - origGroupBounds.x) * scaleX;
  const mapY = (y: number) => newGroupBounds.y + (y - origGroupBounds.y) * scaleY;

  switch (original.type) {
    case 'stroke': {
      const pad = original.size / 2;
      const origBounds = getObjectBounds(original);
      const innerW = Math.max(1, origBounds.width - original.size);
      const innerH = Math.max(1, origBounds.height - original.size);
      const newObjX = mapX(origBounds.x);
      const newObjY = mapY(origBounds.y);
      const newObjW = Math.max(4, origBounds.width * scaleX);
      const newObjH = Math.max(4, origBounds.height * scaleY);
      const newInnerW = Math.max(1, newObjW - original.size);
      const newInnerH = Math.max(1, newObjH - original.size);

      return {
        ...original,
        points: original.points.map((p) => ({
          ...p,
          x:
            origBounds.width <= original.size + 1
              ? newObjX + newObjW / 2
              : newObjX + pad + ((p.x - (origBounds.x + pad)) / innerW) * newInnerW,
          y:
            origBounds.height <= original.size + 1
              ? newObjY + newObjH / 2
              : newObjY + pad + ((p.y - (origBounds.y + pad)) / innerH) * newInnerH,
        })),
      };
    }
    case 'rect':
    case 'ellipse':
    case 'image': {
      const b = getObjectBounds(original);
      return {
        ...original,
        x: mapX(b.x),
        y: mapY(b.y),
        width: Math.max(8, b.width * scaleX),
        height: Math.max(8, b.height * scaleY),
      };
    }
    case 'text': {
      const b = getObjectBounds(original);
      const avgScale = (scaleX + scaleY) / 2;
      const newFontSize = Math.max(10, Math.min(200, Math.round(original.fontSize * avgScale)));
      const dims = measureTextDimensions(original.text, newFontSize);
      return {
        ...original,
        x: mapX(b.x),
        y: mapY(b.y),
        fontSize: newFontSize,
        width: dims.width,
        height: dims.height,
      };
    }
    case 'line': {
      return {
        ...original,
        x1: mapX(original.x1),
        y1: mapY(original.y1),
        x2: mapX(original.x2),
        y2: mapY(original.y2),
      };
    }
  }
}

export function getHandlePositions(
  bounds: Bounds,
  singleLine?: LineObject | null
): Array<{ handle: ResizeHandle; x: number; y: number }> {
  if (singleLine) {
    return [
      { handle: 'line-start', x: singleLine.x1, y: singleLine.y1 },
      { handle: 'line-end', x: singleLine.x2, y: singleLine.y2 },
    ];
  }
  const { x, y, width, height } = bounds;
  return [
    { handle: 'nw', x, y },
    { handle: 'n', x: x + width / 2, y },
    { handle: 'ne', x: x + width, y },
    { handle: 'e', x: x + width, y: y + height / 2 },
    { handle: 'se', x: x + width, y: y + height },
    { handle: 's', x: x + width / 2, y: y + height },
    { handle: 'sw', x, y: y + height },
    { handle: 'w', x, y: y + height / 2 },
  ];
}

export function hitTestHandle(
  worldPoint: Point,
  bounds: Bounds,
  zoom: number,
  singleLine?: LineObject | null
): ResizeHandle | null {
  const handles = getHandlePositions(bounds, singleLine);
  const hitRadius = 9 / zoom;
  for (const h of handles) {
    if (Math.hypot(worldPoint.x - h.x, worldPoint.y - h.y) <= hitRadius) {
      return h.handle;
    }
  }
  return null;
}

export function getCursorForHandle(handle: ResizeHandle | null): string {
  switch (handle) {
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
    case 'line-start':
    case 'line-end':
      return 'crosshair';
    default:
      return 'default';
  }
}

/**
 * Smoothly erases parts of strokes or removes objects touched by an eraser segment.
 * Returns { changed, nextObjects }.
 */
export function applyEraserSegment(
  objects: CanvasObject[],
  p1: Point,
  p2: Point,
  eraserRadius: number
): { changed: boolean; nextObjects: CanvasObject[] } {
  let changed = false;
  const nextObjects: CanvasObject[] = [];

  for (const obj of objects) {
    if (obj.type === 'stroke') {
      const b = getObjectBounds(obj);
      const segMinX = Math.min(p1.x, p2.x) - eraserRadius;
      const segMaxX = Math.max(p1.x, p2.x) + eraserRadius;
      const segMinY = Math.min(p1.y, p2.y) - eraserRadius;
      const segMaxY = Math.max(p1.y, p2.y) + eraserRadius;

      if (
        b.x > segMaxX ||
        b.x + b.width < segMinX ||
        b.y > segMaxY ||
        b.y + b.height < segMinY
      ) {
        nextObjects.push(obj);
        continue;
      }

      const hitDist = eraserRadius + obj.size * 0.45;
      const segments: StrokePoint[][] = [];
      let currentSeg: StrokePoint[] = [];
      let strokeTouched = false;

      for (const pt of obj.points) {
        const d = distanceToSegment(pt, p1, p2);
        if (d <= hitDist) {
          strokeTouched = true;
          if (currentSeg.length > 0) {
            segments.push(currentSeg);
            currentSeg = [];
          }
        } else {
          currentSeg.push(pt);
        }
      }
      if (currentSeg.length > 0) {
        segments.push(currentSeg);
      }

      if (!strokeTouched) {
        nextObjects.push(obj);
      } else {
        changed = true;
        segments.forEach((seg, idx) => {
          // Keep meaningful remaining segments
          if (seg.length >= 2 || (obj.points.length === 1 && seg.length === 1)) {
            nextObjects.push({
              ...obj,
              id: idx === 0 ? obj.id : generateId(),
              points: seg,
            });
          }
        });
      }
    } else {
      // Check contact with non-stroke objects (shapes, lines, text, images)
      const hitAtP2 = hitTestObjectWithRadius(obj, p2, eraserRadius);
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const hitAtMid = hitTestObjectWithRadius(obj, mid, eraserRadius);
      if (hitAtP2 || hitAtMid) {
        changed = true;
        // Object removed
      } else {
        nextObjects.push(obj);
      }
    }
  }

  return { changed, nextObjects };
}

function hitTestObjectWithRadius(obj: CanvasObject, point: Point, radius: number): boolean {
  switch (obj.type) {
    case 'line':
      return (
        distanceToSegment(point, { x: obj.x1, y: obj.y1 }, { x: obj.x2, y: obj.y2 }) <=
        radius + obj.strokeWidth / 2
      );
    case 'rect': {
      const b = getObjectBounds(obj);
      const pad = radius + obj.strokeWidth / 2;
      const inOuter =
        point.x >= b.x - pad &&
        point.x <= b.x + b.width + pad &&
        point.y >= b.y - pad &&
        point.y <= b.y + b.height + pad;
      if (!inOuter) return false;
      if (obj.fillColor && obj.fillColor !== 'transparent') return true;
      const inInner =
        point.x > b.x + pad &&
        point.x < b.x + b.width - pad &&
        point.y > b.y + pad &&
        point.y < b.y + b.height - pad;
      return !inInner;
    }
    case 'ellipse': {
      const b = getObjectBounds(obj);
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const rx = Math.max(1, b.width / 2);
      const ry = Math.max(1, b.height / 2);
      const pad = radius + obj.strokeWidth / 2;
      const outer =
        ((point.x - cx) ** 2) / ((rx + pad) ** 2) + ((point.y - cy) ** 2) / ((ry + pad) ** 2);
      if (outer > 1) return false;
      if (obj.fillColor && obj.fillColor !== 'transparent') return true;
      if (rx <= pad || ry <= pad) return true;
      const inner =
        ((point.x - cx) ** 2) / ((rx - pad) ** 2) + ((point.y - cy) ** 2) / ((ry - pad) ** 2);
      return inner >= 1;
    }
    case 'text':
    case 'image': {
      const b = getObjectBounds(obj);
      return (
        point.x >= b.x - radius &&
        point.x <= b.x + b.width + radius &&
        point.y >= b.y - radius &&
        point.y <= b.y + b.height + radius
      );
    }
    default:
      return false;
  }
}

export function cloneObjectsWithOffset(
  objects: CanvasObject[],
  offsetX = 24,
  offsetY = 24
): CanvasObject[] {
  return objects.map((obj) => {
    const translated = translateObject(obj, offsetX, offsetY);
    return {
      ...translated,
      id: generateId(),
    };
  });
}

export function createTextObject(
  x: number,
  y: number,
  text: string,
  fontSize: number,
  color: string,
  adaptiveColor: boolean,
  opacity: number
): TextObject {
  const dims = measureTextDimensions(text, fontSize);
  return {
    id: generateId(),
    type: 'text',
    x,
    y,
    width: dims.width,
    height: dims.height,
    text,
    fontSize,
    color,
    adaptiveColor,
    opacity,
  };
}
