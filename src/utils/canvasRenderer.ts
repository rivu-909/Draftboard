import {
  Bounds,
  BrushStyle,
  Camera,
  CanvasObject,
  DEFAULT_DARK_GRID_COLOR,
  DEFAULT_LIGHT_GRID_COLOR,
  EraserMode,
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
import {
  getCombinedBounds,
  getHandlePositions,
  getObjectBounds,
  getStrokeEffectiveHalfWidth,
  resolveInkColor,
} from './geometry';

const imageCache = new Map<string, HTMLImageElement>();
const imageLoadingSet = new Set<string>();

export function cacheDecodedImage(
  dataUrl: string,
  img: HTMLImageElement,
  externalCache?: Map<string, HTMLImageElement>
): void {
  if (img.complete && img.naturalWidth > 0) {
    imageCache.set(dataUrl, img);
    externalCache?.set(dataUrl, img);
  }
}

export function getCachedImage(
  dataUrl: string,
  onLoad?: () => void,
  externalCache?: Map<string, HTMLImageElement>
): HTMLImageElement | null {
  const fromExternal = externalCache?.get(dataUrl);
  if (fromExternal && fromExternal.complete && fromExternal.naturalWidth > 0) {
    return fromExternal;
  }

  const existing = imageCache.get(dataUrl);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    externalCache?.set(dataUrl, existing);
    return existing;
  }

  if (!imageLoadingSet.has(dataUrl)) {
    imageLoadingSet.add(dataUrl);
    const img = new Image();
    img.onload = () => {
      imageCache.set(dataUrl, img);
      externalCache?.set(dataUrl, img);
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

export async function preloadSlideImages(
  objects: CanvasObject[],
  externalCache?: Map<string, HTMLImageElement>
): Promise<void> {
  const imageObjs = objects.filter((o): o is ImageObject => o.type === 'image');
  await Promise.all(
    imageObjs.map(
      (obj) =>
        new Promise<void>((resolve) => {
          const cached = externalCache?.get(obj.dataUrl) ?? imageCache.get(obj.dataUrl);
          if (cached && cached.complete && cached.naturalWidth > 0) {
            externalCache?.set(obj.dataUrl, cached);
            imageCache.set(obj.dataUrl, cached);
            resolve();
            return;
          }
          const img = new Image();
          img.onload = () => {
            imageCache.set(obj.dataUrl, img);
            externalCache?.set(obj.dataUrl, img);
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

const rgbCache = new Map<string, { r: number; g: number; b: number }>();

function parseHexToRgb(color: string): { r: number; g: number; b: number } {
  const cached = rgbCache.get(color);
  if (cached) return cached;

  let hex = color.trim().replace(/^#/, '');
  if (hex.length === 3) {
    hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  }
  const num = Number.parseInt(hex, 16);
  const rgb =
    !Number.isNaN(num) && hex.length === 6
      ? { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 }
      : { r: 15, g: 23, b: 42 };

  if (rgbCache.size > 256) rgbCache.clear();
  rgbCache.set(color, rgb);
  return rgb;
}

const airbrushSpriteCache = new Map<string, HTMLCanvasElement>();

function getAirbrushSprite(color: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const cached = airbrushSpriteCache.get(color);
  if (cached) return cached;

  const size = 128;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const { r, g, b } = parseHexToRgb(color);
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`);
  grad.addColorStop(0.38, `rgba(${r}, ${g}, ${b}, 0.48)`);
  grad.addColorStop(0.72, `rgba(${r}, ${g}, ${b}, 0.14)`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  if (airbrushSpriteCache.size >= 64) {
    airbrushSpriteCache.clear();
  }
  airbrushSpriteCache.set(color, canvas);
  return canvas;
}

function hashStrokeSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function deterministicFloat(seed: number, n: number): number {
  let x = (seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function computePressureRadius(baseSize: number, pressure: number, enabled: boolean): number {
  if (!enabled) return Math.max(0.5, baseSize / 2);
  const clamped = Math.max(0.05, Math.min(1, pressure));
  // Smooth expressive pressure curve: 0.2x at feather touch up to 1.25x at firm press
  const factor = 0.2 + 1.05 * Math.pow(clamped, 0.85);
  return Math.max(0.5, (baseSize / 2) * factor);
}

function walkStrokeDabs(
  stroke: StrokeObject,
  computeStep: (avgRadius: number) => number,
  onDab: (x: number, y: number, pressure: number, dabIndex: number) => void
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  let dabIndex = 0;

  if (pts.length === 1) {
    onDab(pts[0].x, pts[0].y, pts[0].pressure, dabIndex);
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
    const step = computeStep(avgR);

    let dist = carryDist;
    while (dist <= segLen) {
      const t = dist / segLen;
      const x = x0 + dx * t;
      const y = y0 + dy * t;
      const p = p0 + (p1 - p0) * t;
      onDab(x, y, p, dabIndex++);
      dist += step;
    }
    carryDist = dist - segLen;
  };

  onDab(pts[0].x, pts[0].y, pts[0].pressure, dabIndex++);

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

      const chord =
        Math.hypot(midX - prevX, midY - prevY) + Math.hypot(curr.x - prevX, curr.y - prevY);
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

function drawStyledDabsOnContext(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeObject,
  color: string,
  style: BrushStyle
): void {
  if (style === 'pen') {
    const dabAlpha =
      stroke.flow >= 0.99 ? 1 : Math.max(0.012, 1 - Math.pow(1 - stroke.flow, 0.26));
    ctx.fillStyle = color;
    ctx.globalAlpha = dabAlpha;
    walkStrokeDabs(
      stroke,
      (avgR) => Math.max(0.55, Math.min(avgR * 0.3, 6)),
      (x, y, p) => {
        const r = computePressureRadius(stroke.size, p, stroke.pressureEnabled);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    );
    return;
  }

  if (style === 'calligraphy') {
    // 45° angled italic chisel nib whose thickness varies naturally with direction & pressure
    const nibAngle = -Math.PI / 4;
    const dabAlpha =
      stroke.flow >= 0.99 ? 1 : Math.max(0.018, 1 - Math.pow(1 - stroke.flow, 0.28));
    ctx.fillStyle = color;
    ctx.globalAlpha = dabAlpha;
    walkStrokeDabs(
      stroke,
      (avgR) => Math.max(0.5, Math.min(avgR * 0.18, 2.2)),
      (x, y, p) => {
        const r = computePressureRadius(stroke.size, p, stroke.pressureEnabled);
        const rMajor = Math.max(0.8, r * 1.25);
        const rMinor = Math.max(0.45, rMajor * 0.22);
        ctx.beginPath();
        ctx.ellipse(x, y, rMajor, rMinor, nibAngle, 0, Math.PI * 2);
        ctx.fill();
      }
    );
    return;
  }

  if (style === 'highlighter') {
    // Broad flat-tip marker drawn at solid alpha onto offscreen buffer so self-overlap stays uniform
    const tipAngle = -Math.PI / 10;
    const cosA = Math.cos(tipAngle);
    const sinA = Math.sin(tipAngle);
    ctx.fillStyle = color;
    ctx.globalAlpha = 1;
    walkStrokeDabs(
      stroke,
      (avgR) => Math.max(0.7, Math.min(avgR * 0.22, 3.2)),
      (x, y, p) => {
        const r = computePressureRadius(stroke.size, p, stroke.pressureEnabled);
        const halfW = Math.max(1.5, r * 1.2);
        const halfH = Math.max(0.9, r * 0.38);
        const wx = halfW * cosA;
        const wy = halfW * sinA;
        const hx = -halfH * sinA;
        const hy = halfH * cosA;
        ctx.beginPath();
        ctx.moveTo(x - wx - hx, y - wy - hy);
        ctx.lineTo(x + wx - hx, y + wy - hy);
        ctx.lineTo(x + wx + hx, y + wy + hy);
        ctx.lineTo(x - wx + hx, y - wy + hy);
        ctx.closePath();
        ctx.fill();
      }
    );
    return;
  }

  if (style === 'pencil') {
    // Deterministic textured graphite grain responding gently to pressure & flow
    const seed = hashStrokeSeed(stroke.id);
    const flowFactor = 0.22 + 0.78 * Math.pow(Math.max(0.01, stroke.flow), 0.65);
    ctx.fillStyle = color;

    walkStrokeDabs(
      stroke,
      (avgR) => Math.max(0.85, Math.min(avgR * 0.38, 3.2)),
      (x, y, p, dabIdx) => {
        const clampedP = Math.max(0.05, Math.min(1, p));
        const pScale = stroke.pressureEnabled ? 0.45 + 0.68 * Math.pow(clampedP, 0.75) : 0.92;
        const r = Math.max(0.6, (stroke.size / 2) * pScale);

        // Soft graphite core keeps thin strokes readable
        ctx.globalAlpha = Math.min(0.45, 0.16 * flowFactor * pScale);
        ctx.beginPath();
        ctx.arc(x, y, Math.max(0.45, r * 0.62), 0, Math.PI * 2);
        ctx.fill();

        // Paper-tooth micro-grains deterministically scattered around dab
        const grainCount = Math.max(4, Math.min(9, Math.round(3 + r * 0.55)));
        const baseN = dabIdx * 19;
        for (let g = 0; g < grainCount; g++) {
          const u1 = deterministicFloat(seed, baseN + g * 3);
          const u2 = deterministicFloat(seed, baseN + g * 3 + 1);
          const u3 = deterministicFloat(seed, baseN + g * 3 + 2);
          const angle = u1 * Math.PI * 2;
          const dist = Math.pow(u2, 0.62) * r * 1.02;
          const gx = x + Math.cos(angle) * dist;
          const gy = y + Math.sin(angle) * dist;
          const grainSize = Math.max(0.65, Math.min(2.4, (0.55 + u3 * 0.85) * Math.sqrt(Math.max(0.6, r * 0.45))));
          const edgeFade = 1 - Math.min(0.7, (dist / Math.max(0.5, r)) * 0.55);
          ctx.globalAlpha = Math.min(0.85, (0.18 + u3 * 0.34) * flowFactor * pScale * edgeFade);
          ctx.fillRect(gx - grainSize * 0.5, gy - grainSize * 0.5, grainSize, grainSize);
        }
      }
    );
    return;
  }

  // Soft Airbrush: feathered radial falloff using pre-baked sprite when available
  const sprite = getAirbrushSprite(color);
  const flowBase = Math.max(0.015, 0.22 * Math.pow(Math.max(0.01, stroke.flow), 0.72));

  if (sprite) {
    walkStrokeDabs(
      stroke,
      (avgR) => Math.max(1.2, Math.min(avgR * 0.42, 6.5)),
      (x, y, p) => {
        const r = computePressureRadius(stroke.size, p, stroke.pressureEnabled);
        const outerR = Math.max(2, r * 1.65);
        const pAlpha = stroke.pressureEnabled ? 0.45 + 0.65 * Math.max(0.05, Math.min(1, p)) : 1;
        ctx.globalAlpha = Math.min(0.65, flowBase * pAlpha);
        ctx.drawImage(sprite, x - outerR, y - outerR, outerR * 2, outerR * 2);
      }
    );
    return;
  }

  const { r: cr, g: cg, b: cb } = parseHexToRgb(color);
  walkStrokeDabs(
    stroke,
    (avgR) => Math.max(1.2, Math.min(avgR * 0.42, 6.5)),
    (x, y, p) => {
      const r = computePressureRadius(stroke.size, p, stroke.pressureEnabled);
      const outerR = Math.max(2, r * 1.65);
      const pAlpha = stroke.pressureEnabled ? 0.45 + 0.65 * Math.max(0.05, Math.min(1, p)) : 1;
      const coreAlpha = Math.min(0.65, flowBase * pAlpha);

      const grad = ctx.createRadialGradient(x, y, 0, x, y, outerR);
      grad.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${coreAlpha.toFixed(4)})`);
      grad.addColorStop(0.38, `rgba(${cr}, ${cg}, ${cb}, ${(coreAlpha * 0.48).toFixed(4)})`);
      grad.addColorStop(0.72, `rgba(${cr}, ${cg}, ${cb}, ${(coreAlpha * 0.14).toFixed(4)})`);
      grad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);

      ctx.fillStyle = grad;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(x, y, outerR, 0, Math.PI * 2);
      ctx.fill();
    }
  );
}

// --- Incremental Live Stroke Engine (O(new points) per display frame) ---

export interface LiveStrokeIncrementalState {
  strokeId: string;
  nextPointIndex: number;
  prevX: number;
  prevY: number;
  prevP: number;
  carryDist: number;
  dabIndex: number;
  stampedFirst: boolean;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function createLiveStrokeState(stroke: StrokeObject): LiveStrokeIncrementalState {
  const first = stroke.points[0] ?? { x: 0, y: 0, pressure: 0.5 };
  return {
    strokeId: stroke.id,
    nextPointIndex: 1,
    prevX: first.x,
    prevY: first.y,
    prevP: first.pressure,
    carryDist: 0,
    dabIndex: 0,
    stampedFirst: false,
    minX: first.x,
    minY: first.y,
    maxX: first.x,
    maxY: first.y,
  };
}

function getDabStepForStyle(style: BrushStyle, avgR: number): number {
  switch (style) {
    case 'calligraphy':
      return Math.max(0.5, Math.min(avgR * 0.18, 2.2));
    case 'highlighter':
      return Math.max(0.7, Math.min(avgR * 0.22, 3.2));
    case 'pencil':
      return Math.max(0.85, Math.min(avgR * 0.38, 3.2));
    case 'airbrush':
      return Math.max(1.2, Math.min(avgR * 0.42, 6.5));
    case 'pen':
    default:
      return Math.max(0.55, Math.min(avgR * 0.3, 6));
  }
}

function stampSingleStyleDab(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeObject,
  color: string,
  style: BrushStyle,
  seed: number,
  airbrushSprite: HTMLCanvasElement | null,
  x: number,
  y: number,
  p: number,
  dabIdx: number
): void {
  if (style === 'pen') {
    const dabAlpha =
      stroke.flow >= 0.99 ? 1 : Math.max(0.012, 1 - Math.pow(1 - stroke.flow, 0.26));
    const r = computePressureRadius(stroke.size, p, stroke.pressureEnabled);
    ctx.fillStyle = color;
    ctx.globalAlpha = dabAlpha;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (style === 'calligraphy') {
    const nibAngle = -Math.PI / 4;
    const dabAlpha =
      stroke.flow >= 0.99 ? 1 : Math.max(0.018, 1 - Math.pow(1 - stroke.flow, 0.28));
    const r = computePressureRadius(stroke.size, p, stroke.pressureEnabled);
    const rMajor = Math.max(0.8, r * 1.25);
    const rMinor = Math.max(0.45, rMajor * 0.22);
    ctx.fillStyle = color;
    ctx.globalAlpha = dabAlpha;
    ctx.beginPath();
    ctx.ellipse(x, y, rMajor, rMinor, nibAngle, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (style === 'highlighter') {
    const tipAngle = -Math.PI / 10;
    const cosA = Math.cos(tipAngle);
    const sinA = Math.sin(tipAngle);
    const r = computePressureRadius(stroke.size, p, stroke.pressureEnabled);
    const halfW = Math.max(1.5, r * 1.2);
    const halfH = Math.max(0.9, r * 0.38);
    const wx = halfW * cosA;
    const wy = halfW * sinA;
    const hx = -halfH * sinA;
    const hy = halfH * cosA;
    ctx.fillStyle = color;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(x - wx - hx, y - wy - hy);
    ctx.lineTo(x + wx - hx, y + wy - hy);
    ctx.lineTo(x + wx + hx, y + wy + hy);
    ctx.lineTo(x - wx + hx, y - wy + hy);
    ctx.closePath();
    ctx.fill();
    return;
  }

  if (style === 'pencil') {
    const flowFactor = 0.22 + 0.78 * Math.pow(Math.max(0.01, stroke.flow), 0.65);
    const clampedP = Math.max(0.05, Math.min(1, p));
    const pScale = stroke.pressureEnabled ? 0.45 + 0.68 * Math.pow(clampedP, 0.75) : 0.92;
    const r = Math.max(0.6, (stroke.size / 2) * pScale);
    ctx.fillStyle = color;

    ctx.globalAlpha = Math.min(0.45, 0.16 * flowFactor * pScale);
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.45, r * 0.62), 0, Math.PI * 2);
    ctx.fill();

    const grainCount = Math.max(4, Math.min(9, Math.round(3 + r * 0.55)));
    const baseN = dabIdx * 19;
    for (let g = 0; g < grainCount; g++) {
      const u1 = deterministicFloat(seed, baseN + g * 3);
      const u2 = deterministicFloat(seed, baseN + g * 3 + 1);
      const u3 = deterministicFloat(seed, baseN + g * 3 + 2);
      const angle = u1 * Math.PI * 2;
      const dist = Math.pow(u2, 0.62) * r * 1.02;
      const gx = x + Math.cos(angle) * dist;
      const gy = y + Math.sin(angle) * dist;
      const grainSize = Math.max(
        0.65,
        Math.min(2.4, (0.55 + u3 * 0.85) * Math.sqrt(Math.max(0.6, r * 0.45)))
      );
      const edgeFade = 1 - Math.min(0.7, (dist / Math.max(0.5, r)) * 0.55);
      ctx.globalAlpha = Math.min(0.85, (0.18 + u3 * 0.34) * flowFactor * pScale * edgeFade);
      ctx.fillRect(gx - grainSize * 0.5, gy - grainSize * 0.5, grainSize, grainSize);
    }
    return;
  }

  // Soft Airbrush
  const flowBase = Math.max(0.015, 0.22 * Math.pow(Math.max(0.01, stroke.flow), 0.72));
  const r = computePressureRadius(stroke.size, p, stroke.pressureEnabled);
  const outerR = Math.max(2, r * 1.65);
  const pAlpha = stroke.pressureEnabled ? 0.45 + 0.65 * Math.max(0.05, Math.min(1, p)) : 1;
  const coreAlpha = Math.min(0.65, flowBase * pAlpha);

  if (airbrushSprite) {
    ctx.globalAlpha = coreAlpha;
    ctx.drawImage(airbrushSprite, x - outerR, y - outerR, outerR * 2, outerR * 2);
  } else {
    const { r: cr, g: cg, b: cb } = parseHexToRgb(color);
    const grad = ctx.createRadialGradient(x, y, 0, x, y, outerR);
    grad.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${coreAlpha.toFixed(4)})`);
    grad.addColorStop(0.38, `rgba(${cr}, ${cg}, ${cb}, ${(coreAlpha * 0.48).toFixed(4)})`);
    grad.addColorStop(0.72, `rgba(${cr}, ${cg}, ${cb}, ${(coreAlpha * 0.14).toFixed(4)})`);
    grad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
    ctx.fillStyle = grad;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(x, y, outerR, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function renderLiveStrokeIncremental(
  accumCanvas: HTMLCanvasElement,
  accumCtx: CanvasRenderingContext2D,
  overlayCtx: CanvasRenderingContext2D,
  stroke: StrokeObject,
  state: LiveStrokeIncrementalState,
  camera: Camera,
  dpr: number,
  viewportW: number,
  viewportH: number,
  theme: ThemeMode
): void {
  const pts = stroke.points;
  if (pts.length === 0 || stroke.opacity <= 0) return;

  const style: BrushStyle = stroke.brushStyle ?? 'pen';
  const color = resolveInkColor(stroke.color, stroke.adaptiveColor, theme);
  const isFastPen = style === 'pen' && !stroke.pressureEnabled && stroke.flow >= 0.99;
  const seed = style === 'pencil' ? hashStrokeSeed(stroke.id) : 0;
  const airbrushSprite = style === 'airbrush' ? getAirbrushSprite(color) : null;

  const pixelW = Math.max(1, Math.round(viewportW * dpr));
  const pixelH = Math.max(1, Math.round(viewportH * dpr));

  const expandBounds = (x: number, y: number) => {
    if (x < state.minX) state.minX = x;
    if (y < state.minY) state.minY = y;
    if (x > state.maxX) state.maxX = x;
    if (y > state.maxY) state.maxY = y;
  };

  // 1. Incrementally advance accumCanvas for newly finalized quadratic segments (0 .. pts.length - 2)
  const hasNewFinalized = !state.stampedFirst || state.nextPointIndex < pts.length - 1;
  if (hasNewFinalized) {
    accumCtx.save();
    accumCtx.setTransform(
      camera.zoom * dpr,
      0,
      0,
      camera.zoom * dpr,
      camera.x * dpr,
      camera.y * dpr
    );

    if (isFastPen) {
      accumCtx.strokeStyle = color;
      accumCtx.fillStyle = color;
      accumCtx.lineWidth = stroke.size;
      accumCtx.lineCap = 'round';
      accumCtx.lineJoin = 'round';
      accumCtx.globalAlpha = 1;

      if (!state.stampedFirst) {
        const p0 = pts[0];
        expandBounds(p0.x, p0.y);
        accumCtx.beginPath();
        accumCtx.arc(p0.x, p0.y, stroke.size / 2, 0, Math.PI * 2);
        accumCtx.fill();
        state.stampedFirst = true;
      }

      if (state.nextPointIndex < pts.length - 1) {
        accumCtx.beginPath();
        accumCtx.moveTo(state.prevX, state.prevY);
        for (let i = state.nextPointIndex; i < pts.length - 1; i++) {
          const curr = pts[i];
          const next = pts[i + 1];
          const midX = (curr.x + next.x) * 0.5;
          const midY = (curr.y + next.y) * 0.5;
          expandBounds(curr.x, curr.y);
          expandBounds(midX, midY);
          accumCtx.quadraticCurveTo(curr.x, curr.y, midX, midY);
          state.prevX = midX;
          state.prevY = midY;
          state.prevP = (curr.pressure + next.pressure) * 0.5;
        }
        accumCtx.stroke();
        state.nextPointIndex = pts.length - 1;
      }
    } else {
      const stampSegmentIntoAccum = (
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
        const step = getDabStepForStyle(style, avgR);

        let dist = state.carryDist;
        while (dist <= segLen) {
          const t = dist / segLen;
          const x = x0 + dx * t;
          const y = y0 + dy * t;
          const p = p0 + (p1 - p0) * t;
          stampSingleStyleDab(
            accumCtx,
            stroke,
            color,
            style,
            seed,
            airbrushSprite,
            x,
            y,
            p,
            state.dabIndex++
          );
          dist += step;
        }
        state.carryDist = dist - segLen;
      };

      if (!state.stampedFirst) {
        const p0 = pts[0];
        expandBounds(p0.x, p0.y);
        stampSingleStyleDab(
          accumCtx,
          stroke,
          color,
          style,
          seed,
          airbrushSprite,
          p0.x,
          p0.y,
          p0.pressure,
          state.dabIndex++
        );
        state.stampedFirst = true;
      }

      if (state.nextPointIndex < pts.length - 1) {
        for (let i = state.nextPointIndex; i < pts.length - 1; i++) {
          const curr = pts[i];
          const next = pts[i + 1];
          const midX = (curr.x + next.x) * 0.5;
          const midY = (curr.y + next.y) * 0.5;
          const midP = (curr.pressure + next.pressure) * 0.5;
          expandBounds(curr.x, curr.y);
          expandBounds(midX, midY);

          const chord =
            Math.hypot(midX - state.prevX, midY - state.prevY) +
            Math.hypot(curr.x - state.prevX, curr.y - state.prevY);
          const subSteps = Math.max(2, Math.min(16, Math.ceil(chord / 4)));
          let sx = state.prevX;
          let sy = state.prevY;
          let sp = state.prevP;

          for (let s = 1; s <= subSteps; s++) {
            const t = s / subSteps;
            const inv = 1 - t;
            const qx = inv * inv * state.prevX + 2 * inv * t * curr.x + t * t * midX;
            const qy = inv * inv * state.prevY + 2 * inv * t * curr.y + t * t * midY;
            const qp = inv * inv * state.prevP + 2 * inv * t * curr.pressure + t * t * midP;
            stampSegmentIntoAccum(sx, sy, sp, qx, qy, qp);
            sx = qx;
            sy = qy;
            sp = qp;
          }

          state.prevX = midX;
          state.prevY = midY;
          state.prevP = midP;
        }
        state.nextPointIndex = pts.length - 1;
      }
    }

    accumCtx.restore();
  }

  // 2. Blit only the dirty bounding box from accumCanvas to overlayCtx at compositeAlpha
  const compositeAlpha =
    style === 'highlighter'
      ? Math.max(0.03, stroke.opacity * 0.44 * (0.35 + 0.65 * Math.max(0.01, stroke.flow)))
      : stroke.opacity;

  const halfW = getStrokeEffectiveHalfWidth(stroke);
  const pad = Math.ceil((halfW * 1.4 + 14) * camera.zoom * dpr);
  const sx = Math.max(0, Math.floor((state.minX * camera.zoom + camera.x) * dpr) - pad);
  const sy = Math.max(0, Math.floor((state.minY * camera.zoom + camera.y) * dpr) - pad);
  const ex = Math.min(pixelW, Math.ceil((state.maxX * camera.zoom + camera.x) * dpr) + pad);
  const ey = Math.min(pixelH, Math.ceil((state.maxY * camera.zoom + camera.y) * dpr) + pad);
  const sw = ex - sx;
  const sh = ey - sy;

  if (sw > 0 && sh > 0) {
    overlayCtx.save();
    overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
    overlayCtx.globalAlpha = compositeAlpha;
    overlayCtx.drawImage(accumCanvas, sx, sy, sw, sh, sx, sy, sw, sh);
    overlayCtx.restore();
  }

  // 3. Draw the single provisional tail segment to the latest point for 0ms visual lag
  if (pts.length >= 2) {
    const last = pts[pts.length - 1];
    const tailDx = last.x - state.prevX;
    const tailDy = last.y - state.prevY;
    const tailLen = Math.hypot(tailDx, tailDy);
    if (tailLen > 0.05) {
      // Skip tiny tail on highlighter after 3+ points to prevent tip overlap blotch
      if (style === 'highlighter' && pts.length >= 3 && tailLen < stroke.size * 0.45) {
        return;
      }

      overlayCtx.save();
      overlayCtx.setTransform(
        camera.zoom * dpr,
        0,
        0,
        camera.zoom * dpr,
        camera.x * dpr,
        camera.y * dpr
      );

      if (isFastPen) {
        overlayCtx.globalAlpha = compositeAlpha;
        overlayCtx.strokeStyle = color;
        overlayCtx.lineWidth = stroke.size;
        overlayCtx.lineCap = 'round';
        overlayCtx.lineJoin = 'round';
        overlayCtx.beginPath();
        overlayCtx.moveTo(state.prevX, state.prevY);
        overlayCtx.lineTo(last.x, last.y);
        overlayCtx.stroke();
      } else {
        const avgR = computePressureRadius(
          stroke.size,
          (state.prevP + last.pressure) * 0.5,
          stroke.pressureEnabled
        );
        const step = getDabStepForStyle(style, avgR);
        let dist = Math.max(step * 0.5, state.carryDist);
        let tailDabIdx = state.dabIndex;
        // Wrap alpha cleanly for styles drawn directly onto overlay
        const alphaMult = compositeAlpha;
        while (dist <= tailLen) {
          const t = dist / tailLen;
          const x = state.prevX + tailDx * t;
          const y = state.prevY + tailDy * t;
          const p = state.prevP + (last.pressure - state.prevP) * t;
          overlayCtx.save();
          if (alphaMult < 0.99) {
            // Multiply globalAlpha cleanly for non-highlighter tail preview
            stampSingleStyleDab(
              overlayCtx,
              { ...stroke, flow: style === 'highlighter' ? 1 : stroke.flow * alphaMult },
              color,
              style,
              seed,
              airbrushSprite,
              x,
              y,
              p,
              tailDabIdx++
            );
          } else {
            stampSingleStyleDab(
              overlayCtx,
              stroke,
              color,
              style,
              seed,
              airbrushSprite,
              x,
              y,
              p,
              tailDabIdx++
            );
          }
          overlayCtx.restore();
          dist += step;
        }
      }

      overlayCtx.restore();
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
  theme: ThemeMode,
  opacityMultiplier = 1
): void {
  const effectiveOpacity = stroke.opacity * opacityMultiplier;
  if (stroke.points.length === 0 || effectiveOpacity <= 0) return;

  const style: BrushStyle = stroke.brushStyle ?? 'pen';
  const color = resolveInkColor(stroke.color, stroke.adaptiveColor, theme);

  // Fast path for Smooth Pen with uniform width & full flow
  if (style === 'pen' && !stroke.pressureEnabled && stroke.flow >= 0.99) {
    ctx.save();
    ctx.globalAlpha = effectiveOpacity;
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

  // Highlighter ALWAYS uses scratch canvas so self-overlapping turns never produce dark blotches.
  // Other styles use scratch canvas whenever effectiveOpacity < 0.99 to cap total stroke opacity.
  const compositeAlpha =
    style === 'highlighter'
      ? Math.max(0.03, effectiveOpacity * 0.44 * (0.35 + 0.65 * Math.max(0.01, stroke.flow)))
      : effectiveOpacity;

  const needsScratch = style === 'highlighter' || compositeAlpha < 0.99;

  if (needsScratch) {
    const pixelW = Math.max(1, Math.round(viewportW * dpr));
    const pixelH = Math.max(1, Math.round(viewportH * dpr));
    const scratch = getScratchCanvas(pixelW, pixelH);
    if (scratch) {
      const { canvas: sc, ctx: sctx } = scratch;
      const b = getObjectBounds(stroke);
      const halfW = getStrokeEffectiveHalfWidth(stroke);
      const pad = Math.ceil((halfW * 0.8 + 10) * camera.zoom * dpr);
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
      drawStyledDabsOnContext(sctx, stroke, color, style);
      sctx.restore();

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = compositeAlpha;
      ctx.drawImage(sc, sx, sy, sw, sh, sx, sy, sw, sh);
      ctx.restore();
      return;
    }
  }

  // Direct draw when full opacity (non-highlighter)
  ctx.save();
  drawStyledDabsOnContext(ctx, stroke, color, style);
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
  onImageLoad?: () => void,
  externalCache?: Map<string, HTMLImageElement>
): void {
  const b = getObjectBounds(obj);
  const img = getCachedImage(obj.dataUrl, onImageLoad, externalCache);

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
  erasingGhosts?: Array<{ obj: CanvasObject; progress: number }>;
  selectedIds?: string[];
  editingTextId?: string | null;
  marqueeBounds?: Bounds | null;
  eraserCursor?: {
    worldPoint: Point;
    radius: number;
    mode?: EraserMode;
    isActive?: boolean;
    isHovering?: boolean;
  } | null;
  imageCache?: Map<string, HTMLImageElement>;
  onImageLoad?: () => void;
}

export interface OverlayRenderOptions {
  width: number;
  height: number;
  dpr: number;
  camera: Camera;
  theme: ThemeMode;
  draftShape?: CanvasObject | null;
  erasingGhosts?: Array<{ obj: CanvasObject; progress: number }>;
  marqueeBounds?: Bounds | null;
  eraserCursor?: {
    worldPoint: Point;
    radius: number;
    mode?: EraserMode;
    isActive?: boolean;
    isHovering?: boolean;
  } | null;
  imageCache?: Map<string, HTMLImageElement>;
  onImageLoad?: () => void;
}

export function renderOverlayDecorations(
  ctx: CanvasRenderingContext2D,
  opts: OverlayRenderOptions
): void {
  const {
    width,
    height,
    dpr,
    camera,
    theme,
    draftShape,
    erasingGhosts = [],
    marqueeBounds,
    eraserCursor,
    imageCache: externalImageCache,
    onImageLoad,
  } = opts;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (draftShape || erasingGhosts.length > 0) {
    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    const drawSingle = (obj: CanvasObject, opacityScale = 1) => {
      switch (obj.type) {
        case 'stroke':
          drawStrokeObject(ctx, obj, camera, dpr, width, height, theme, opacityScale);
          break;
        case 'rect':
          drawRectObject(
            ctx,
            opacityScale < 1 ? { ...obj, opacity: obj.opacity * opacityScale } : obj,
            theme
          );
          break;
        case 'ellipse':
          drawEllipseObject(
            ctx,
            opacityScale < 1 ? { ...obj, opacity: obj.opacity * opacityScale } : obj,
            theme
          );
          break;
        case 'line':
          drawLineObject(
            ctx,
            opacityScale < 1 ? { ...obj, opacity: obj.opacity * opacityScale } : obj,
            theme
          );
          break;
        case 'text':
          drawTextObject(
            ctx,
            opacityScale < 1 ? { ...obj, opacity: obj.opacity * opacityScale } : obj,
            theme
          );
          break;
        case 'image':
          drawImageObject(
            ctx,
            opacityScale < 1 ? { ...obj, opacity: obj.opacity * opacityScale } : obj,
            onImageLoad,
            externalImageCache
          );
          break;
      }
    };

    if (draftShape) {
      drawSingle(draftShape);
    }

    for (const ghost of erasingGhosts) {
      const fade = Math.max(0, 1 - ghost.progress);
      if (fade > 0.01) {
        drawSingle(ghost.obj, fade * 0.6);
      }
    }

    ctx.restore();
  }

  if (erasingGhosts.length > 0) {
    ctx.save();
    for (const ghost of erasingGhosts) {
      const fade = Math.max(0, 1 - ghost.progress);
      if (fade <= 0.01) continue;
      const b = getObjectBounds(ghost.obj);
      const pad = 3;
      const bx = b.x * camera.zoom + camera.x - pad;
      const by = b.y * camera.zoom + camera.y - pad;
      const bw = b.width * camera.zoom + pad * 2;
      const bh = b.height * camera.zoom + pad * 2;
      ctx.strokeStyle = `rgba(239, 68, 68, ${(fade * 0.5).toFixed(3)})`;
      ctx.fillStyle = `rgba(239, 68, 68, ${(fade * 0.07).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 4);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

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

  if (eraserCursor) {
    const ex = eraserCursor.worldPoint.x * camera.zoom + camera.x;
    const ey = eraserCursor.worldPoint.y * camera.zoom + camera.y;
    const er = Math.max(4, eraserCursor.radius * camera.zoom);
    const isObjectMode = (eraserCursor.mode ?? 'object') === 'object';
    const highlightRose = isObjectMode && (eraserCursor.isActive || eraserCursor.isHovering);

    ctx.save();
    ctx.strokeStyle = highlightRose
      ? 'rgba(239, 68, 68, 0.85)'
      : theme === 'dark'
        ? 'rgba(244, 244, 245, 0.8)'
        : 'rgba(15, 23, 42, 0.7)';
    ctx.fillStyle = highlightRose
      ? 'rgba(239, 68, 68, 0.12)'
      : theme === 'dark'
        ? 'rgba(244, 244, 245, 0.08)'
        : 'rgba(15, 23, 42, 0.06)';
    ctx.lineWidth = highlightRose ? 1.5 : 1.25;
    if (isObjectMode && !highlightRose) {
      ctx.setLineDash([3, 3]);
    }
    ctx.beginPath();
    ctx.arc(ex, ey, er, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (isObjectMode) {
      ctx.setLineDash([]);
      ctx.fillStyle = highlightRose
        ? 'rgba(239, 68, 68, 0.85)'
        : theme === 'dark'
          ? 'rgba(244, 244, 245, 0.6)'
          : 'rgba(15, 23, 42, 0.5)';
      ctx.beginPath();
      ctx.arc(ex, ey, 1.75, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.restore();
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
    erasingGhosts = [],
    selectedIds = [],
    editingTextId,
    marqueeBounds,
    eraserCursor,
    imageCache: externalImageCache,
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
  const viewMinX = -camera.x / camera.zoom - 140;
  const viewMinY = -camera.y / camera.zoom - 140;
  const viewMaxX = (width - camera.x) / camera.zoom + 140;
  const viewMaxY = (height - camera.y) / camera.zoom + 140;

  const renderSingle = (obj: CanvasObject, opacityScale = 1) => {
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
        drawStrokeObject(ctx, obj, camera, dpr, width, height, theme, opacityScale);
        break;
      case 'rect':
        drawRectObject(
          ctx,
          opacityScale < 1 ? { ...obj, opacity: obj.opacity * opacityScale } : obj,
          theme
        );
        break;
      case 'ellipse':
        drawEllipseObject(
          ctx,
          opacityScale < 1 ? { ...obj, opacity: obj.opacity * opacityScale } : obj,
          theme
        );
        break;
      case 'line':
        drawLineObject(
          ctx,
          opacityScale < 1 ? { ...obj, opacity: obj.opacity * opacityScale } : obj,
          theme
        );
        break;
      case 'text':
        drawTextObject(
          ctx,
          opacityScale < 1 ? { ...obj, opacity: obj.opacity * opacityScale } : obj,
          theme
        );
        break;
      case 'image':
        drawImageObject(
          ctx,
          opacityScale < 1 ? { ...obj, opacity: obj.opacity * opacityScale } : obj,
          onImageLoad,
          externalImageCache
        );
        break;
    }
  };

  for (const obj of objects) {
    renderSingle(obj);
  }
  if (draftObject) {
    renderSingle(draftObject);
  }
  // Brief fade-out ghosts of objects deleted by the Object Eraser
  for (const ghost of erasingGhosts) {
    const fade = Math.max(0, 1 - ghost.progress);
    if (fade > 0.01) {
      renderSingle(ghost.obj, fade * 0.6);
    }
  }

  ctx.restore();

  // Soft rose highlight pulse on freshly erased objects (in screen space)
  if (erasingGhosts.length > 0) {
    ctx.save();
    for (const ghost of erasingGhosts) {
      const fade = Math.max(0, 1 - ghost.progress);
      if (fade <= 0.01) continue;
      const b = getObjectBounds(ghost.obj);
      const pad = 3;
      const bx = b.x * camera.zoom + camera.x - pad;
      const by = b.y * camera.zoom + camera.y - pad;
      const bw = b.width * camera.zoom + pad * 2;
      const bh = b.height * camera.zoom + pad * 2;
      ctx.strokeStyle = `rgba(239, 68, 68, ${(fade * 0.5).toFixed(3)})`;
      ctx.fillStyle = `rgba(239, 68, 68, ${(fade * 0.07).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 4);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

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
    const er = Math.max(4, eraserCursor.radius * camera.zoom);
    const isObjectMode = (eraserCursor.mode ?? 'object') === 'object';
    const highlightRose = isObjectMode && (eraserCursor.isActive || eraserCursor.isHovering);

    ctx.save();
    ctx.strokeStyle = highlightRose
      ? 'rgba(239, 68, 68, 0.85)'
      : theme === 'dark'
        ? 'rgba(244, 244, 245, 0.8)'
        : 'rgba(15, 23, 42, 0.7)';
    ctx.fillStyle = highlightRose
      ? 'rgba(239, 68, 68, 0.12)'
      : theme === 'dark'
        ? 'rgba(244, 244, 245, 0.08)'
        : 'rgba(15, 23, 42, 0.06)';
    ctx.lineWidth = highlightRose ? 1.5 : 1.25;
    if (isObjectMode && !highlightRose) {
      ctx.setLineDash([3, 3]);
    }
    ctx.beginPath();
    ctx.arc(ex, ey, er, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Subtle center dot for precision targeting in Object Eraser mode
    if (isObjectMode) {
      ctx.setLineDash([]);
      ctx.fillStyle = highlightRose
        ? 'rgba(239, 68, 68, 0.85)'
        : theme === 'dark'
          ? 'rgba(244, 244, 245, 0.6)'
          : 'rgba(15, 23, 42, 0.5)';
      ctx.beginPath();
      ctx.arc(ex, ey, 1.75, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.restore();
}
