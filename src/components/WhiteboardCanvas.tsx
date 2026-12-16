import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Bounds,
  BrushSettings,
  Camera,
  CanvasObject,
  EllipseObject,
  EraserMode,
  EraserSettings,
  GridSettings,
  LineObject,
  MAX_ZOOM,
  MIN_ZOOM,
  Point,
  RectObject,
  ResizeHandle,
  ShapeSettings,
  StrokeObject,
  TEXT_FONT_FAMILY,
  TEXT_LINE_HEIGHT_RATIO,
  TextSettings,
  ThemeMode,
  ToolType,
} from '../types/whiteboard';
import {
  LiveStrokeIncrementalState,
  createLiveStrokeState,
  renderLiveStrokeIncremental,
  renderOverlayDecorations,
  renderWhiteboardScene,
} from '../utils/canvasRenderer';
import {
  applyEraserSegment,
  boundsIntersect,
  createTextObject,
  generateId,
  getCombinedBounds,
  getCursorForHandle,
  getObjectBounds,
  hasErasableObjectAtPoint,
  hitTestHandle,
  hitTestObject,
  measureTextDimensions,
  resizeObjectToBounds,
  resolveInkColor,
  screenToWorld,
  snapPoint,
  snapValue,
  translateObject,
  withStrokeBounds,
  worldToScreen,
} from '../utils/geometry';

interface WhiteboardCanvasProps {
  objects: CanvasObject[];
  camera: Camera;
  theme: ThemeMode;
  gridSettings: GridSettings;
  snapToGrid: boolean;
  activeTool: ToolType;
  isSpacePressed: boolean;
  selectedIds: string[];
  brushSettings: BrushSettings;
  eraserSettings: EraserSettings;
  shapeSettings: ShapeSettings;
  textSettings: TextSettings;
  onCameraChange: (nextCamera: Camera) => void;
  onSelectIds: (ids: string[]) => void;
  onObjectsCommit: (nextObjects: CanvasObject[], prevSnapshot?: CanvasObject[]) => void;
  onDropImageFiles: (files: File[], worldCenter: Point) => void;
  onViewportSizeChange: (size: { width: number; height: number }) => void;
  onNotify: (message: string) => void;
  onTextEditingChange: (editing: boolean) => void;
}

interface ActiveTextEdit {
  sessionId: string;
  id: string | null; // null when creating a new text object
  worldX: number;
  worldY: number;
  value: string;
  fontSize: number;
  color: string;
  adaptiveColor: boolean;
  opacity: number;
}

type InteractionState =
  | { mode: 'idle' }
  | { mode: 'pan'; startScreen: Point; startCamera: Camera; didPan: boolean }
  | { mode: 'draw'; draft: StrokeObject; lastPressure: number; lastScreenPt: Point }
  | { mode: 'erase'; lastWorld: Point; snapshotBefore: CanvasObject[]; didErase: boolean }
  | { mode: 'shape'; shapeType: 'rect' | 'ellipse' | 'line'; startWorld: Point; draft: CanvasObject }
  | { mode: 'marquee'; startWorld: Point; currentWorld: Point }
  | {
      mode: 'move';
      startWorld: Point;
      snapshotBefore: CanvasObject[];
      origBounds: Bounds;
      hasMoved: boolean;
    }
  | {
      mode: 'resize';
      handle: ResizeHandle;
      startWorld: Point;
      snapshotBefore: CanvasObject[];
      origBounds: Bounds;
      singleLineOrig: LineObject | null;
      hasResized: boolean;
    };

function getLowLatencyOverlayContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    const ctx = canvas.getContext('2d', { desynchronized: true });
    if (ctx) return ctx;
  } catch {
    // Safe fallback if desynchronized 2D context is unsupported
  }
  return canvas.getContext('2d');
}

function getEffectivePressureValues(pointerType: string, pressure: number): number {
  if (pointerType === 'pen') {
    return pressure > 0 ? pressure : 0.5;
  }
  if (pointerType === 'touch' && pressure > 0 && pressure !== 0.5) {
    return pressure;
  }
  return 0.5;
}

const WhiteboardCanvasInner: React.FC<WhiteboardCanvasProps> = ({
  objects,
  camera,
  theme,
  gridSettings,
  snapToGrid,
  activeTool,
  isSpacePressed,
  selectedIds,
  brushSettings,
  eraserSettings,
  shapeSettings,
  textSettings,
  onCameraChange,
  onSelectIds,
  onObjectsCommit,
  onDropImageFiles,
  onViewportSizeChange,
  onNotify,
  onTextEditingChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const liveAccumCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveAccumCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [editingText, setEditingText] = useState<ActiveTextEdit | null>(null);

  // Cached decoded HTMLImageElement objects so image redraws never recreate Image instances
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());

  // Mutable refs for zero-React-re-render pointermove handling
  const interactionRef = useRef<InteractionState>({ mode: 'idle' });
  const draftStrokeRef = useRef<StrokeObject | null>(null);
  const draftShapeRef = useRef<CanvasObject | null>(null);
  const liveStrokeStateRef = useRef<LiveStrokeIncrementalState | null>(null);
  const marqueeBoundsRef = useRef<Bounds | null>(null);
  const eraserCursorRef = useRef<{
    worldPoint: Point;
    radius: number;
    mode: EraserMode;
    isActive: boolean;
    isHovering: boolean;
  } | null>(null);
  const fadingErasedRef = useRef<Array<{ obj: CanvasObject; startTime: number }>>([]);
  const cursorStyleRef = useRef<string>('default');

  // RAF scheduling refs (at most one base/overlay draw per display frame)
  const baseRafRef = useRef<number | null>(null);
  const overlayRafRef = useRef<number | null>(null);
  const fadeRafRef = useRef<number | null>(null);
  const wheelCommitTimerRef = useRef<number | null>(null);

  // Mirrored prop refs so pointer handlers never re-subscribe or change identity during drawing
  const objectsRef = useRef<CanvasObject[]>(objects);
  const cameraRef = useRef<Camera>(camera);
  const viewportRef = useRef(viewport);
  const themeRef = useRef<ThemeMode>(theme);
  const gridSettingsRef = useRef<GridSettings>(gridSettings);
  const snapToGridRef = useRef<boolean>(snapToGrid);
  const activeToolRef = useRef<ToolType>(activeTool);
  const isSpacePressedRef = useRef<boolean>(isSpacePressed);
  const selectedIdsRef = useRef<string[]>(selectedIds);
  const brushSettingsRef = useRef<BrushSettings>(brushSettings);
  const eraserSettingsRef = useRef<EraserSettings>(eraserSettings);
  const shapeSettingsRef = useRef<ShapeSettings>(shapeSettings);
  const textSettingsRef = useRef<TextSettings>(textSettings);
  const editingTextRef = useRef<ActiveTextEdit | null>(editingText);

  // Mirrored callback refs
  const onCameraChangeRef = useRef(onCameraChange);
  const onSelectIdsRef = useRef(onSelectIds);
  const onObjectsCommitRef = useRef(onObjectsCommit);
  const onDropImageFilesRef = useRef(onDropImageFiles);
  const onNotifyRef = useRef(onNotify);

  const palmNoticeShownRef = useRef(false);
  const committedSessionIdRef = useRef<string | null>(null);
  const textOpenedAtRef = useRef<number>(0);

  // Multi-touch pinch zoom state
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    distance: number;
    midpoint: Point;
    camera: Camera;
  } | null>(null);

  objectsRef.current = objects;
  cameraRef.current = camera;
  viewportRef.current = viewport;
  themeRef.current = theme;
  gridSettingsRef.current = gridSettings;
  snapToGridRef.current = snapToGrid;
  activeToolRef.current = activeTool;
  isSpacePressedRef.current = isSpacePressed;
  selectedIdsRef.current = selectedIds;
  brushSettingsRef.current = brushSettings;
  eraserSettingsRef.current = eraserSettings;
  shapeSettingsRef.current = shapeSettings;
  textSettingsRef.current = textSettings;
  editingTextRef.current = editingText;

  onCameraChangeRef.current = onCameraChange;
  onSelectIdsRef.current = onSelectIds;
  onObjectsCommitRef.current = onObjectsCommit;
  onDropImageFilesRef.current = onDropImageFiles;
  onNotifyRef.current = onNotify;

  const setCanvasCursor = useCallback((nextCursor: string) => {
    if (cursorStyleRef.current === nextCursor) return;
    cursorStyleRef.current = nextCursor;
    if (baseCanvasRef.current) {
      baseCanvasRef.current.style.cursor = nextCursor;
    }
  }, []);

  useEffect(() => {
    if (!brushSettings.palmRejection) {
      palmNoticeShownRef.current = false;
    }
  }, [brushSettings.palmRejection]);

  useEffect(() => {
    onTextEditingChange(editingText !== null);
  }, [editingText, onTextEditingChange]);

  // Sync active inline text editor if user adjusts Text settings in Properties panel
  useEffect(() => {
    setEditingText((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        fontSize: textSettings.fontSize,
        color: textSettings.color,
        adaptiveColor: textSettings.adaptiveColor,
        opacity: textSettings.opacity,
      };
    });
  }, [
    textSettings.fontSize,
    textSettings.color,
    textSettings.adaptiveColor,
    textSettings.opacity,
  ]);

  // Reliably focus textarea after mount without losing focus to canvas pointer release
  useEffect(() => {
    if (!editingText?.sessionId) return;
    textOpenedAtRef.current = performance.now();
    committedSessionIdRef.current = null;

    const rafId = window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus({ preventScroll: true });
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [editingText?.sessionId]);

  // Measure container cleanly with ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      setViewport({ width: w, height: h });
      onViewportSizeChange({ width: w, height: h });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onViewportSizeChange]);

  const ensureCanvasSizes = useCallback(() => {
    const vp = viewportRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetW = Math.max(1, Math.round(vp.width * dpr));
    const targetH = Math.max(1, Math.round(vp.height * dpr));

    const base = baseCanvasRef.current;
    if (base && (base.width !== targetW || base.height !== targetH)) {
      base.width = targetW;
      base.height = targetH;
    }

    const overlay = overlayCanvasRef.current;
    if (overlay && (overlay.width !== targetW || overlay.height !== targetH)) {
      overlay.width = targetW;
      overlay.height = targetH;
    }

    if (!liveAccumCanvasRef.current && typeof document !== 'undefined') {
      liveAccumCanvasRef.current = document.createElement('canvas');
      liveAccumCtxRef.current = liveAccumCanvasRef.current.getContext('2d');
    }
    const accum = liveAccumCanvasRef.current;
    if (accum && (accum.width !== targetW || accum.height !== targetH)) {
      accum.width = targetW;
      accum.height = targetH;
    }

    return { vp, dpr, targetW, targetH };
  }, []);

  const scheduleBaseRenderRef = useRef<() => void>(() => {});

  // Layer 1: Base Canvas (Static background, grid, committed objects, selection handles)
  const drawBaseLayer = useCallback(() => {
    const base = baseCanvasRef.current;
    if (!base) return;
    const ctx = base.getContext('2d');
    if (!ctx) return;

    const { vp, dpr } = ensureCanvasSizes();

    renderWhiteboardScene(ctx, {
      width: vp.width,
      height: vp.height,
      dpr,
      camera: cameraRef.current,
      theme: themeRef.current,
      gridSettings: gridSettingsRef.current,
      objects: objectsRef.current,
      selectedIds: selectedIdsRef.current,
      editingTextId: editingTextRef.current?.id ?? null,
      imageCache: imageCacheRef.current,
      onImageLoad: () => scheduleBaseRenderRef.current(),
    });
  }, [ensureCanvasSizes]);

  const scheduleBaseRender = useCallback(() => {
    if (baseRafRef.current !== null) return;
    baseRafRef.current = window.requestAnimationFrame(() => {
      baseRafRef.current = null;
      drawBaseLayer();
    });
  }, [drawBaseLayer]);

  scheduleBaseRenderRef.current = scheduleBaseRender;

  // Layer 2: Live Overlay Canvas (In-progress stroke, shape preview, marquee, eraser cursor/ghosts)
  const drawOverlayLayer = useCallback(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    if (!overlayCtxRef.current) {
      overlayCtxRef.current = getLowLatencyOverlayContext(overlay);
    }
    const ctx = overlayCtxRef.current;
    if (!ctx) return;

    const { vp, dpr, targetW, targetH } = ensureCanvasSizes();

    // Clear transparent overlay cleanly
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.restore();

    const now = performance.now();
    const FADE_MS = 185;
    const activeGhosts: Array<{ obj: CanvasObject; progress: number }> = [];
    if (fadingErasedRef.current.length > 0) {
      const remaining: Array<{ obj: CanvasObject; startTime: number }> = [];
      for (const item of fadingErasedRef.current) {
        const progress = (now - item.startTime) / FADE_MS;
        if (progress < 1) {
          remaining.push(item);
          activeGhosts.push({ obj: item.obj, progress: Math.max(0, progress) });
        }
      }
      fadingErasedRef.current = remaining;
    }

    const activeDraftStroke = draftStrokeRef.current;
    const accum = liveAccumCanvasRef.current;
    const accumCtx = liveAccumCtxRef.current;
    const liveState = liveStrokeStateRef.current;

    if (activeDraftStroke && accum && accumCtx && liveState) {
      renderLiveStrokeIncremental(
        accum,
        accumCtx,
        ctx,
        activeDraftStroke,
        liveState,
        cameraRef.current,
        dpr,
        vp.width,
        vp.height,
        themeRef.current
      );
    }

    const eraserCursor = activeToolRef.current === 'eraser' ? eraserCursorRef.current : null;
    const draftShape = draftShapeRef.current;
    const marqueeBounds = marqueeBoundsRef.current;

    if (draftShape || activeGhosts.length > 0 || marqueeBounds || eraserCursor) {
      renderOverlayDecorations(ctx, {
        width: vp.width,
        height: vp.height,
        dpr,
        camera: cameraRef.current,
        theme: themeRef.current,
        draftShape,
        erasingGhosts: activeGhosts,
        marqueeBounds,
        eraserCursor,
        imageCache: imageCacheRef.current,
        onImageLoad: () => scheduleBaseRenderRef.current(),
      });
    }
  }, [ensureCanvasSizes]);

  const scheduleOverlayRender = useCallback(() => {
    if (overlayRafRef.current !== null) return;
    overlayRafRef.current = window.requestAnimationFrame(() => {
      overlayRafRef.current = null;
      drawOverlayLayer();
    });
  }, [drawOverlayLayer]);

  const clearOverlayCanvasNow = useCallback(() => {
    if (overlayRafRef.current !== null) {
      window.cancelAnimationFrame(overlayRafRef.current);
      overlayRafRef.current = null;
    }
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    if (!overlayCtxRef.current) {
      overlayCtxRef.current = getLowLatencyOverlayContext(overlay);
    }
    const ctx = overlayCtxRef.current;
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    ctx.restore();
  }, []);

  const scheduleErasedFade = useCallback(
    (erasedObjects: CanvasObject[]) => {
      if (erasedObjects.length === 0) return;
      const now = performance.now();
      for (const obj of erasedObjects) {
        fadingErasedRef.current.push({ obj, startTime: now });
      }
      if (fadeRafRef.current === null) {
        const tick = () => {
          drawOverlayLayer();
          if (fadingErasedRef.current.length > 0) {
            fadeRafRef.current = window.requestAnimationFrame(tick);
          } else {
            fadeRafRef.current = null;
          }
        };
        fadeRafRef.current = window.requestAnimationFrame(tick);
      }
    },
    [drawOverlayLayer]
  );

  // Cleanup animation frames & timers on unmount
  useEffect(() => {
    return () => {
      if (baseRafRef.current !== null) window.cancelAnimationFrame(baseRafRef.current);
      if (overlayRafRef.current !== null) window.cancelAnimationFrame(overlayRafRef.current);
      if (fadeRafRef.current !== null) window.cancelAnimationFrame(fadeRafRef.current);
      if (wheelCommitTimerRef.current !== null) window.clearTimeout(wheelCommitTimerRef.current);
    };
  }, []);

  // Redraw Base Canvas ONLY when committed state, view, theme, grid, or selection changes
  useEffect(() => {
    drawBaseLayer();
  }, [drawBaseLayer, viewport, theme, gridSettings, selectedIds, editingText?.id, objects, camera]);

  // Keep overlay synced when tool/theme/camera changes (e.g. switching away from eraser)
  useEffect(() => {
    if (activeTool !== 'eraser') {
      eraserCursorRef.current = null;
    }
    if (
      draftStrokeRef.current ||
      draftShapeRef.current ||
      marqueeBoundsRef.current ||
      fadingErasedRef.current.length > 0 ||
      eraserCursorRef.current
    ) {
      drawOverlayLayer();
    } else {
      clearOverlayCanvasNow();
    }
  }, [drawOverlayLayer, clearOverlayCanvasNow, activeTool, theme, camera, viewport]);

  // Update idle cursor immediately when activeTool or Space modifier changes
  useEffect(() => {
    if (interactionRef.current.mode !== 'idle') return;
    if (isSpacePressed || activeTool === 'pan') {
      setCanvasCursor('grab');
    } else if (activeTool === 'text') {
      setCanvasCursor('text');
    } else if (activeTool === 'eraser') {
      setCanvasCursor('none');
    } else if (activeTool === 'select') {
      setCanvasCursor('default');
    } else {
      setCanvasCursor('crosshair');
    }
  }, [activeTool, isSpacePressed, setCanvasCursor]);

  // Idempotent commit for inline text editing
  const commitTextEdit = useCallback((editState: ActiveTextEdit | null) => {
    if (!editState) return;
    if (committedSessionIdRef.current === editState.sessionId) return;
    committedSessionIdRef.current = editState.sessionId;

    const normalizedText = editState.value.replace(/\r\n/g, '\n');
    const trimmed = normalizedText.trim();
    const prev = objectsRef.current;

    if (editState.id) {
      if (!trimmed) {
        const next = prev.filter((o) => o.id !== editState.id);
        onObjectsCommitRef.current(next, prev);
        onSelectIdsRef.current([]);
      } else {
        const dims = measureTextDimensions(normalizedText, editState.fontSize);
        const next = prev.map((o) =>
          o.id === editState.id && o.type === 'text'
            ? {
                ...o,
                text: normalizedText,
                width: dims.width,
                height: dims.height,
                fontSize: editState.fontSize,
                color: editState.color,
                adaptiveColor: editState.adaptiveColor,
                opacity: editState.opacity,
              }
            : o
        );
        onObjectsCommitRef.current(next, prev);
        onSelectIdsRef.current([editState.id]);
      }
    } else if (trimmed) {
      const newObj = createTextObject(
        editState.worldX,
        editState.worldY,
        normalizedText,
        editState.fontSize,
        editState.color,
        editState.adaptiveColor,
        editState.opacity
      );
      onObjectsCommitRef.current([...prev, newObj], prev);
      onSelectIdsRef.current([newObj.id]);
    }

    setEditingText(null);
  }, []);

  const cancelTextEdit = useCallback((editState: ActiveTextEdit | null) => {
    if (!editState) return;
    committedSessionIdRef.current = editState.sessionId;
    setEditingText(null);
  }, []);

  // Wheel zoom (Ctrl/Cmd + Scroll) & smooth two-finger trackpad pan
  useEffect(() => {
    const canvas = baseCanvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const cam = cameraRef.current;

      let nextCam: Camera;
      if (e.ctrlKey || e.metaKey) {
        const zoomFactor = Math.exp(-e.deltaY * 0.0025);
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * zoomFactor));
        const worldX = (sx - cam.x) / cam.zoom;
        const worldY = (sy - cam.y) / cam.zoom;
        nextCam = {
          zoom: nextZoom,
          x: sx - worldX * nextZoom,
          y: sy - worldY * nextZoom,
        };
      } else {
        nextCam = {
          ...cam,
          x: cam.x - e.deltaX,
          y: cam.y - e.deltaY,
        };
      }

      cameraRef.current = nextCam;
      scheduleBaseRender();

      if (editingTextRef.current) {
        onCameraChangeRef.current(nextCam);
      } else {
        if (wheelCommitTimerRef.current !== null) {
          window.clearTimeout(wheelCommitTimerRef.current);
        }
        wheelCommitTimerRef.current = window.setTimeout(() => {
          wheelCommitTimerRef.current = null;
          onCameraChangeRef.current(cameraRef.current);
        }, 50);
      }
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [scheduleBaseRender]);

  const openExistingTextEditor = useCallback((obj: CanvasObject): boolean => {
    if (obj.type !== 'text') return false;
    setEditingText({
      sessionId: generateId(),
      id: obj.id,
      worldX: obj.x,
      worldY: obj.y,
      value: obj.text,
      fontSize: obj.fontSize,
      color: obj.color,
      adaptiveColor: Boolean(obj.adaptiveColor),
      opacity: obj.opacity,
    });
    onSelectIdsRef.current([obj.id]);
    return true;
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button === 2) return;

      // Flush any pending wheel camera commit before interaction
      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
        wheelCommitTimerRef.current = null;
        onCameraChangeRef.current(cameraRef.current);
      }

      if (editingTextRef.current) {
        e.preventDefault();
        commitTextEdit(editingTextRef.current);
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const screenPt: Point = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      const cam = cameraRef.current;
      const worldPt = screenToWorld(screenPt.x, screenPt.y, cam);
      const tool = activeToolRef.current;
      const space = isSpacePressedRef.current;
      const gridStep = gridSettingsRef.current.spacing;
      const snap = snapToGridRef.current;
      const brush = brushSettingsRef.current;
      const eraser = eraserSettingsRef.current;
      const shape = shapeSettingsRef.current;
      const textCfg = textSettingsRef.current;

      // Text tool: prevent canvas focus-stealing and NEVER capture pointer
      if (tool === 'text' && e.button === 0 && !space) {
        e.preventDefault();

        for (let i = objectsRef.current.length - 1; i >= 0; i--) {
          const obj = objectsRef.current[i];
          if (obj.type === 'text' && hitTestObject(obj, worldPt, cam.zoom)) {
            openExistingTextEditor(obj);
            return;
          }
        }

        const pt = snapPoint(worldPt, snap, gridStep);
        setEditingText({
          sessionId: generateId(),
          id: null,
          worldX: pt.x,
          worldY: pt.y,
          value: '',
          fontSize: textCfg.fontSize,
          color: textCfg.color,
          adaptiveColor: textCfg.adaptiveColor,
          opacity: textCfg.opacity,
        });
        if (selectedIdsRef.current.length > 0) {
          onSelectIdsRef.current([]);
        }
        return;
      }

      // Track touch pointers for pinch-to-zoom
      if (e.pointerType === 'touch') {
        activeTouchesRef.current.set(e.pointerId, screenPt);
        if (activeTouchesRef.current.size === 2) {
          draftStrokeRef.current = null;
          draftShapeRef.current = null;
          liveStrokeStateRef.current = null;
          marqueeBoundsRef.current = null;
          interactionRef.current = { mode: 'idle' };
          const pts = Array.from(activeTouchesRef.current.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
          pinchStartRef.current = {
            distance: Math.max(1, dist),
            midpoint: mid,
            camera: { ...cameraRef.current },
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          scheduleOverlayRender();
          return;
        }
      }

      e.currentTarget.setPointerCapture(e.pointerId);

      // Middle mouse, Space held, or Hand tool -> Pan
      if (e.button === 1 || space || tool === 'pan') {
        interactionRef.current = {
          mode: 'pan',
          startScreen: screenPt,
          startCamera: { ...cam },
          didPan: false,
        };
        setCanvasCursor('grabbing');
        return;
      }

      const isDrawingOrShapeTool =
        tool === 'brush' ||
        tool === 'eraser' ||
        tool === 'rect' ||
        tool === 'ellipse' ||
        tool === 'line';

      // Pen-Only / Palm Rejection check
      if (brush.palmRejection && isDrawingOrShapeTool && e.pointerType !== 'pen') {
        interactionRef.current = {
          mode: 'pan',
          startScreen: screenPt,
          startCamera: { ...cam },
          didPan: false,
        };
        setCanvasCursor('grabbing');
        if (e.pointerType === 'mouse' && !palmNoticeShownRef.current) {
          palmNoticeShownRef.current = true;
          onNotifyRef.current(
            'Pen-Only mode is enabled — only stylus draws (finger/mouse pans)'
          );
        }
        return;
      }

      // Brush / Pen tool (renders exclusively on Live Overlay Canvas with incremental state)
      if (tool === 'brush') {
        const pressure = getEffectivePressureValues(e.pointerType, e.pressure);
        const draft: StrokeObject = {
          id: generateId(),
          type: 'stroke',
          points: [{ x: worldPt.x, y: worldPt.y, pressure }],
          color: brush.color,
          adaptiveColor: brush.adaptiveColor,
          size: brush.size,
          opacity: brush.opacity,
          flow: brush.flow,
          pressureEnabled: brush.pressureEnabled,
          brushStyle: brush.style,
        };
        draftStrokeRef.current = draft;
        liveStrokeStateRef.current = createLiveStrokeState(draft);

        // Reset offscreen accumulator once per stroke
        ensureCanvasSizes();
        if (liveAccumCanvasRef.current && liveAccumCtxRef.current) {
          liveAccumCtxRef.current.save();
          liveAccumCtxRef.current.setTransform(1, 0, 0, 1, 0, 0);
          liveAccumCtxRef.current.clearRect(
            0,
            0,
            liveAccumCanvasRef.current.width,
            liveAccumCanvasRef.current.height
          );
          liveAccumCtxRef.current.restore();
        }

        interactionRef.current = {
          mode: 'draw',
          draft,
          lastPressure: pressure,
          lastScreenPt: screenPt,
        };
        if (selectedIdsRef.current.length > 0) {
          onSelectIdsRef.current([]);
        }
        drawOverlayLayer();
        return;
      }

      // Eraser tool (Object Eraser by default, or Partial mode — zero React setState until pointerup)
      if (tool === 'eraser') {
        const snapshotBefore = objectsRef.current;
        const eraserRadius = eraser.size / 2;
        eraserCursorRef.current = {
          worldPoint: worldPt,
          radius: eraserRadius,
          mode: eraser.mode,
          isActive: true,
          isHovering: false,
        };
        const { changed, nextObjects, erasedObjects } = applyEraserSegment(
          snapshotBefore,
          worldPt,
          worldPt,
          eraserRadius,
          eraser.mode
        );
        if (changed) {
          objectsRef.current = nextObjects;
          scheduleBaseRender();
          scheduleErasedFade(erasedObjects);
        }
        interactionRef.current = {
          mode: 'erase',
          lastWorld: worldPt,
          snapshotBefore,
          didErase: changed,
        };
        if (selectedIdsRef.current.length > 0) {
          onSelectIdsRef.current([]);
        }
        drawOverlayLayer();
        return;
      }

      // Shape creation (Rect, Ellipse, Line)
      if (tool === 'rect' || tool === 'ellipse' || tool === 'line') {
        const start = snapPoint(worldPt, snap, gridStep);
        let draft: CanvasObject;
        if (tool === 'rect') {
          draft = {
            id: generateId(),
            type: 'rect',
            x: start.x,
            y: start.y,
            width: 0,
            height: 0,
            strokeColor: shape.strokeColor,
            adaptiveStroke: shape.adaptiveStroke,
            fillColor: shape.fillColor,
            strokeWidth: shape.strokeWidth,
            opacity: shape.opacity,
            cornerRadius: shape.cornerRadius,
          } satisfies RectObject;
        } else if (tool === 'ellipse') {
          draft = {
            id: generateId(),
            type: 'ellipse',
            x: start.x,
            y: start.y,
            width: 0,
            height: 0,
            strokeColor: shape.strokeColor,
            adaptiveStroke: shape.adaptiveStroke,
            fillColor: shape.fillColor,
            strokeWidth: shape.strokeWidth,
            opacity: shape.opacity,
          } satisfies EllipseObject;
        } else {
          draft = {
            id: generateId(),
            type: 'line',
            x1: start.x,
            y1: start.y,
            x2: start.x,
            y2: start.y,
            strokeColor: shape.strokeColor,
            adaptiveStroke: shape.adaptiveStroke,
            strokeWidth: shape.strokeWidth,
            opacity: shape.opacity,
          } satisfies LineObject;
        }

        draftShapeRef.current = draft;
        interactionRef.current = {
          mode: 'shape',
          shapeType: tool,
          startWorld: start,
          draft,
        };
        if (selectedIdsRef.current.length > 0) {
          onSelectIdsRef.current([]);
        }
        scheduleOverlayRender();
        return;
      }

      // Select tool
      if (tool === 'select') {
        const curSelectedIds = selectedIdsRef.current;
        const selectedObjects = objectsRef.current.filter((o) => curSelectedIds.includes(o.id));

        if (selectedObjects.length > 0) {
          const singleLine =
            selectedObjects.length === 1 && selectedObjects[0].type === 'line'
              ? selectedObjects[0]
              : null;
          const combined = getCombinedBounds(selectedObjects);
          if (combined) {
            const hitHandle = hitTestHandle(worldPt, combined, cam.zoom, singleLine);
            if (hitHandle) {
              interactionRef.current = {
                mode: 'resize',
                handle: hitHandle,
                startWorld: worldPt,
                snapshotBefore: objectsRef.current,
                origBounds: combined,
                singleLineOrig: singleLine ? { ...singleLine } : null,
                hasResized: false,
              };
              return;
            }
          }
        }

        let hitObj: CanvasObject | null = null;
        for (let i = objectsRef.current.length - 1; i >= 0; i--) {
          if (hitTestObject(objectsRef.current[i], worldPt, cam.zoom)) {
            hitObj = objectsRef.current[i];
            break;
          }
        }

        if (hitObj) {
          let nextSelectedIds: string[];
          if (e.shiftKey) {
            nextSelectedIds = curSelectedIds.includes(hitObj.id)
              ? curSelectedIds.filter((id) => id !== hitObj!.id)
              : [...curSelectedIds, hitObj.id];
            onSelectIdsRef.current(nextSelectedIds);
          } else if (!curSelectedIds.includes(hitObj.id)) {
            nextSelectedIds = [hitObj.id];
            onSelectIdsRef.current(nextSelectedIds);
          } else {
            nextSelectedIds = curSelectedIds;
          }

          const movingObjects = objectsRef.current.filter((o) => nextSelectedIds.includes(o.id));
          const origBounds = getCombinedBounds(movingObjects);
          if (origBounds) {
            interactionRef.current = {
              mode: 'move',
              startWorld: worldPt,
              snapshotBefore: objectsRef.current,
              origBounds,
              hasMoved: false,
            };
          }
        } else {
          if (!e.shiftKey && curSelectedIds.length > 0) {
            onSelectIdsRef.current([]);
          }
          interactionRef.current = {
            mode: 'marquee',
            startWorld: worldPt,
            currentWorld: worldPt,
          };
          marqueeBoundsRef.current = { x: worldPt.x, y: worldPt.y, width: 0, height: 0 };
          scheduleOverlayRender();
        }
      }
    },
    [
      commitTextEdit,
      drawOverlayLayer,
      ensureCanvasSizes,
      openExistingTextEditor,
      scheduleBaseRender,
      scheduleErasedFade,
      scheduleOverlayRender,
      setCanvasCursor,
    ]
  );

  // Zero React setState inside handlePointerMove!
  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const screenPt: Point = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };

      // Handle active two-finger pinch zoom & pan (imperative cameraRef + RAF Base render)
      if (e.pointerType === 'touch' && activeTouchesRef.current.has(e.pointerId)) {
        activeTouchesRef.current.set(e.pointerId, screenPt);
        if (activeTouchesRef.current.size === 2 && pinchStartRef.current) {
          const pts = Array.from(activeTouchesRef.current.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
          const start = pinchStartRef.current;

          const scaleRatio = dist / start.distance;
          const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, start.camera.zoom * scaleRatio));
          const worldMidX = (start.midpoint.x - start.camera.x) / start.camera.zoom;
          const worldMidY = (start.midpoint.y - start.camera.y) / start.camera.zoom;
          cameraRef.current = {
            zoom: nextZoom,
            x: mid.x - worldMidX * nextZoom,
            y: mid.y - worldMidY * nextZoom,
          };
          scheduleBaseRender();
          return;
        }
      }

      const cam = cameraRef.current;
      const worldPt = screenToWorld(screenPt.x, screenPt.y, cam);
      const state = interactionRef.current;
      const tool = activeToolRef.current;
      const eraser = eraserSettingsRef.current;
      const gridStep = gridSettingsRef.current.spacing;
      const snap = snapToGridRef.current;

      if (tool === 'eraser') {
        const eraserRadius = eraser.size / 2;
        const isHovering =
          state.mode === 'idle' &&
          eraser.mode === 'object' &&
          hasErasableObjectAtPoint(objectsRef.current, worldPt, eraserRadius);
        eraserCursorRef.current = {
          worldPoint: worldPt,
          radius: eraserRadius,
          mode: eraser.mode,
          isActive: state.mode === 'erase',
          isHovering,
        };
        if (state.mode === 'idle') {
          scheduleOverlayRender();
        }
      }

      // Hover cursor feedback when idle (updates DOM cursor directly with zero React setState)
      if (state.mode === 'idle') {
        if (isSpacePressedRef.current || tool === 'pan') {
          setCanvasCursor('grab');
        } else if (tool === 'select') {
          const curSelectedIds = selectedIdsRef.current;
          const selectedObjects = objectsRef.current.filter((o) => curSelectedIds.includes(o.id));
          if (selectedObjects.length > 0) {
            const singleLine =
              selectedObjects.length === 1 && selectedObjects[0].type === 'line'
                ? selectedObjects[0]
                : null;
            const combined = getCombinedBounds(selectedObjects);
            if (combined) {
              const handle = hitTestHandle(worldPt, combined, cam.zoom, singleLine);
              if (handle) {
                setCanvasCursor(getCursorForHandle(handle));
                return;
              }
            }
          }
          let hoveringObj = false;
          for (let i = objectsRef.current.length - 1; i >= 0; i--) {
            if (hitTestObject(objectsRef.current[i], worldPt, cam.zoom)) {
              hoveringObj = true;
              break;
            }
          }
          setCanvasCursor(hoveringObj ? 'move' : 'default');
        } else if (tool === 'text') {
          setCanvasCursor('text');
        } else if (tool === 'eraser') {
          setCanvasCursor('none');
        } else {
          setCanvasCursor('crosshair');
        }
        return;
      }

      if (state.mode === 'pan') {
        const dx = screenPt.x - state.startScreen.x;
        const dy = screenPt.y - state.startScreen.y;
        state.didPan = true;
        cameraRef.current = {
          ...state.startCamera,
          x: state.startCamera.x + dx,
          y: state.startCamera.y + dy,
        };
        scheduleBaseRender();
        return;
      }

      // High-frequency stylus drawing: coalesced events + 1px screen-space jitter filter + RAF batching
      if (state.mode === 'draw') {
        const native = e.nativeEvent;
        const coalesced =
          typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : null;
        const events = coalesced && coalesced.length > 0 ? coalesced : [native];
        const pts = state.draft.points;
        let addedAny = false;

        for (let i = 0; i < events.length; i++) {
          const ce = events[i];
          const sx = ce.clientX - rect.left;
          const sy = ce.clientY - rect.top;
          const screenDist = Math.hypot(sx - state.lastScreenPt.x, sy - state.lastScreenPt.y);
          if (screenDist < 1.0) continue;

          const wx = (sx - cam.x) / cam.zoom;
          const wy = (sy - cam.y) / cam.zoom;
          const rawPressure = getEffectivePressureValues(ce.pointerType || e.pointerType, ce.pressure);
          const smoothedPressure = state.lastPressure * 0.45 + rawPressure * 0.55;
          state.lastPressure = smoothedPressure;
          state.lastScreenPt.x = sx;
          state.lastScreenPt.y = sy;
          pts.push({ x: wx, y: wy, pressure: smoothedPressure });
          addedAny = true;
        }

        if (addedAny) {
          scheduleOverlayRender();
        }
        return;
      }

      if (state.mode === 'erase') {
        const eraserRadius = eraser.size / 2;
        const { changed, nextObjects, erasedObjects } = applyEraserSegment(
          objectsRef.current,
          state.lastWorld,
          worldPt,
          eraserRadius,
          eraser.mode
        );
        state.lastWorld = worldPt;
        if (changed) {
          state.didErase = true;
          objectsRef.current = nextObjects;
          scheduleBaseRender();
          scheduleErasedFade(erasedObjects);
        } else {
          scheduleOverlayRender();
        }
        return;
      }

      if (state.mode === 'shape') {
        const end = snapPoint(worldPt, snap, gridStep);
        const { startWorld, shapeType } = state;

        if (shapeType === 'rect' || shapeType === 'ellipse') {
          let dx = end.x - startWorld.x;
          let dy = end.y - startWorld.y;
          if (e.shiftKey) {
            const size = Math.max(Math.abs(dx), Math.abs(dy));
            dx = Math.sign(dx || 1) * size;
            dy = Math.sign(dy || 1) * size;
          }
          const x = dx >= 0 ? startWorld.x : startWorld.x + dx;
          const y = dy >= 0 ? startWorld.y : startWorld.y + dy;
          const w = Math.abs(dx);
          const h = Math.abs(dy);

          const updated: CanvasObject =
            shapeType === 'rect'
              ? { ...(state.draft as RectObject), x, y, width: w, height: h }
              : { ...(state.draft as EllipseObject), x, y, width: w, height: h };
          state.draft = updated;
          draftShapeRef.current = updated;
        } else {
          let x2 = end.x;
          let y2 = end.y;
          if (e.shiftKey) {
            const dx = end.x - startWorld.x;
            const dy = end.y - startWorld.y;
            const len = Math.hypot(dx, dy);
            const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
            x2 = startWorld.x + Math.cos(angle) * len;
            y2 = startWorld.y + Math.sin(angle) * len;
          }
          const updated: LineObject = {
            ...(state.draft as LineObject),
            x2,
            y2,
          };
          state.draft = updated;
          draftShapeRef.current = updated;
        }
        scheduleOverlayRender();
        return;
      }

      if (state.mode === 'marquee') {
        state.currentWorld = worldPt;
        const x = Math.min(state.startWorld.x, worldPt.x);
        const y = Math.min(state.startWorld.y, worldPt.y);
        const width = Math.abs(worldPt.x - state.startWorld.x);
        const height = Math.abs(worldPt.y - state.startWorld.y);
        marqueeBoundsRef.current = { x, y, width, height };
        scheduleOverlayRender();
        return;
      }

      if (state.mode === 'move') {
        let dx = worldPt.x - state.startWorld.x;
        let dy = worldPt.y - state.startWorld.y;

        if (snap) {
          const snappedX = snapValue(state.origBounds.x + dx, true, gridStep);
          const snappedY = snapValue(state.origBounds.y + dy, true, gridStep);
          dx = snappedX - state.origBounds.x;
          dy = snappedY - state.origBounds.y;
        }

        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          state.hasMoved = true;
        }

        const idSet = new Set(selectedIdsRef.current);
        objectsRef.current = state.snapshotBefore.map((o) =>
          idSet.has(o.id) ? translateObject(o, dx, dy) : o
        );
        scheduleBaseRender();
        return;
      }

      if (state.mode === 'resize') {
        state.hasResized = true;

        if (state.singleLineOrig && (state.handle === 'line-start' || state.handle === 'line-end')) {
          const snapped = snapPoint(worldPt, snap, gridStep);
          let nx = snapped.x;
          let ny = snapped.y;
          const anchor =
            state.handle === 'line-start'
              ? { x: state.singleLineOrig.x2, y: state.singleLineOrig.y2 }
              : { x: state.singleLineOrig.x1, y: state.singleLineOrig.y1 };

          if (e.shiftKey) {
            const dx = nx - anchor.x;
            const dy = ny - anchor.y;
            const len = Math.hypot(dx, dy);
            const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
            nx = anchor.x + Math.cos(angle) * len;
            ny = anchor.y + Math.sin(angle) * len;
          }

          objectsRef.current = state.snapshotBefore.map((o) => {
            if (o.id !== state.singleLineOrig!.id || o.type !== 'line') return o;
            return state.handle === 'line-start'
              ? { ...o, x1: nx, y1: ny }
              : { ...o, x2: nx, y2: ny };
          });
          scheduleBaseRender();
          return;
        }

        const orig = state.origBounds;
        const targetPt = snapPoint(worldPt, snap, gridStep);
        let left = orig.x;
        let top = orig.y;
        let right = orig.x + orig.width;
        let bottom = orig.y + orig.height;
        const minSize = 12;

        if (state.handle.includes('w')) left = Math.min(right - minSize, targetPt.x);
        if (state.handle.includes('e')) right = Math.max(left + minSize, targetPt.x);
        if (state.handle.includes('n')) top = Math.min(bottom - minSize, targetPt.y);
        if (state.handle.includes('s')) bottom = Math.max(top + minSize, targetPt.y);

        let newW = right - left;
        let newH = bottom - top;

        if (e.shiftKey && state.handle.length === 2 && orig.width > 0 && orig.height > 0) {
          const aspect = orig.width / orig.height;
          if (newW / newH > aspect) {
            newW = newH * aspect;
          } else {
            newH = newW / aspect;
          }
          if (state.handle.includes('w')) left = right - newW;
          if (state.handle.includes('n')) top = bottom - newH;
        }

        const nextBounds: Bounds = { x: left, y: top, width: newW, height: newH };
        const idSet = new Set(selectedIdsRef.current);
        objectsRef.current = state.snapshotBefore.map((o) =>
          idSet.has(o.id) ? resizeObjectToBounds(o, orig, nextBounds) : o
        );
        scheduleBaseRender();
      }
    },
    [scheduleBaseRender, scheduleErasedFade, scheduleOverlayRender, setCanvasCursor]
  );

  const finishInteraction = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.pointerType === 'touch') {
        activeTouchesRef.current.delete(e.pointerId);
        if (activeTouchesRef.current.size < 2 && pinchStartRef.current) {
          pinchStartRef.current = null;
          onCameraChangeRef.current(cameraRef.current);
        }
      }

      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      const state = interactionRef.current;
      interactionRef.current = { mode: 'idle' };

      if (state.mode === 'pan') {
        setCanvasCursor(
          isSpacePressedRef.current || activeToolRef.current === 'pan' ? 'grab' : 'default'
        );
        if (state.didPan) {
          onCameraChangeRef.current(cameraRef.current);
        }
        return;
      }

      if (state.mode === 'draw') {
        const rawCompleted = draftStrokeRef.current;
        draftStrokeRef.current = null;
        liveStrokeStateRef.current = null;
        if (rawCompleted) {
          const completed = withStrokeBounds(rawCompleted);
          const prev = objectsRef.current;
          const next = [...prev, completed];
          objectsRef.current = next;
          // Draw synchronously onto Base Canvas before clearing Overlay so transfer has zero blink
          drawBaseLayer();
          clearOverlayCanvasNow();
          onObjectsCommitRef.current(next, prev);
        } else {
          clearOverlayCanvasNow();
        }
        return;
      }

      if (state.mode === 'erase') {
        if (eraserCursorRef.current) {
          eraserCursorRef.current = { ...eraserCursorRef.current, isActive: false };
        }
        if (state.didErase) {
          onObjectsCommitRef.current(objectsRef.current, state.snapshotBefore);
        }
        drawOverlayLayer();
        return;
      }

      if (state.mode === 'shape') {
        const completed = draftShapeRef.current;
        draftShapeRef.current = null;
        if (completed) {
          const b = getObjectBounds(completed);
          const valid =
            completed.type === 'line'
              ? Math.hypot(completed.x2 - completed.x1, completed.y2 - completed.y1) > 4
              : b.width > 4 || b.height > 4;
          if (valid) {
            const prev = objectsRef.current;
            const next = [...prev, completed];
            objectsRef.current = next;
            drawBaseLayer();
            clearOverlayCanvasNow();
            onObjectsCommitRef.current(next, prev);
            onSelectIdsRef.current([completed.id]);
            return;
          }
        }
        clearOverlayCanvasNow();
        return;
      }

      if (state.mode === 'marquee') {
        const mb = marqueeBoundsRef.current;
        marqueeBoundsRef.current = null;
        clearOverlayCanvasNow();
        if (mb && (mb.width > 3 || mb.height > 3)) {
          const matched = objectsRef.current
            .filter((o) => boundsIntersect(getObjectBounds(o), mb))
            .map((o) => o.id);
          onSelectIdsRef.current(matched);
        }
        return;
      }

      if (state.mode === 'move') {
        if (state.hasMoved) {
          onObjectsCommitRef.current(objectsRef.current, state.snapshotBefore);
        }
        return;
      }

      if (state.mode === 'resize') {
        if (state.hasResized) {
          onObjectsCommitRef.current(objectsRef.current, state.snapshotBefore);
        }
      }
    },
    [clearOverlayCanvasNow, drawBaseLayer, drawOverlayLayer, setCanvasCursor]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const tool = activeToolRef.current;
      if (tool !== 'select' && tool !== 'text') return;
      const rect = e.currentTarget.getBoundingClientRect();
      const worldPt = screenToWorld(
        e.clientX - rect.left,
        e.clientY - rect.top,
        cameraRef.current
      );

      for (let i = objectsRef.current.length - 1; i >= 0; i--) {
        const obj = objectsRef.current[i];
        if (obj.type === 'text' && hitTestObject(obj, worldPt, cameraRef.current.zoom)) {
          e.preventDefault();
          openExistingTextEditor(obj);
          return;
        }
      }
    },
    [openExistingTextEditor]
  );

  const handlePointerLeave = useCallback(() => {
    if (activeToolRef.current === 'eraser') {
      eraserCursorRef.current = null;
      scheduleOverlayRender();
    }
  }, [scheduleOverlayRender]);

  // Drag & Drop image files onto canvas
  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDraggingFile(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const dropWorld = screenToWorld(
      e.clientX - rect.left,
      e.clientY - rect.top,
      cameraRef.current
    );
    onDropImageFilesRef.current(files, dropWorld);
  }, []);

  // Exact world-to-screen geometry for inline floating textarea
  const textScreenPos = editingText
    ? worldToScreen(editingText.worldX, editingText.worldY, camera)
    : null;
  const textEditorDims = editingText
    ? measureTextDimensions(editingText.value || 'Type text...', editingText.fontSize)
    : null;

  return (
    <div
      ref={containerRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative w-full h-full overflow-hidden select-none"
    >
      {/* Layer 1: Static Base Canvas (background, grid, committed objects, selection) */}
      <canvas
        ref={baseCanvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishInteraction}
        onPointerCancel={finishInteraction}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={handleDoubleClick}
        style={{
          touchAction: 'none',
          cursor: cursorStyleRef.current,
          width: '100%',
          height: '100%',
          display: 'block',
        }}
      />

      {/* Layer 2: Low-Latency Live Overlay Canvas (active stroke, shape preview, marquee, eraser) */}
      <canvas
        ref={overlayCanvasRef}
        className="pointer-events-none absolute inset-0 w-full h-full block"
      />

      {/* Inline Floating Text Editor */}
      {editingText && textScreenPos && textEditorDims && (
        <textarea
          ref={textareaRef}
          value={editingText.value}
          wrap="off"
          spellCheck={false}
          onChange={(e) =>
            setEditingText((prev) => (prev ? { ...prev, value: e.target.value } : null))
          }
          onPointerDown={(e) => e.stopPropagation()}
          onPointerMove={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onBlur={(e) => {
            if (performance.now() - textOpenedAtRef.current < 120) {
              e.currentTarget.focus({ preventScroll: true });
              return;
            }
            const related = e.relatedTarget as HTMLElement | null;
            if (related && related.closest('[data-properties-panel="true"]')) {
              return;
            }
            commitTextEdit(editingTextRef.current);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
              e.preventDefault();
              cancelTextEdit(editingTextRef.current);
            } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              commitTextEdit(editingTextRef.current);
            }
          }}
          placeholder="Type text..."
          style={{
            position: 'absolute',
            left: `${textScreenPos.x - 4}px`,
            top: `${textScreenPos.y - 2}px`,
            width: `${Math.max(110, Math.ceil(textEditorDims.width * camera.zoom + 24))}px`,
            height: `${Math.max(
              Math.ceil(editingText.fontSize * TEXT_LINE_HEIGHT_RATIO * camera.zoom + 6),
              Math.ceil(textEditorDims.height * camera.zoom + 6)
            )}px`,
            fontFamily: TEXT_FONT_FAMILY,
            fontWeight: 500,
            fontSize: `${Math.max(8, editingText.fontSize * camera.zoom)}px`,
            lineHeight: TEXT_LINE_HEIGHT_RATIO,
            color: resolveInkColor(editingText.color, editingText.adaptiveColor, theme),
            opacity: editingText.opacity,
            padding: '1px 3px',
          }}
          className="z-30 bg-transparent border border-blue-500/80 rounded outline-none resize-none overflow-hidden whitespace-pre select-text caret-blue-500 placeholder:text-slate-400/70 dark:placeholder:text-zinc-500/70"
        />
      )}

      {/* Drag & Drop Image Overlay */}
      {isDraggingFile && (
        <div className="pointer-events-none absolute inset-4 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-blue-500 bg-blue-500/10 backdrop-blur-[2px]">
          <div className="rounded-xl bg-white/95 dark:bg-zinc-900/95 px-6 py-4 text-center shadow-lg border border-slate-200 dark:border-zinc-700">
            <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Drop image to place on canvas
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              PNG, JPG, WebP, or GIF — automatically scaled to fit your view
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export const WhiteboardCanvas = memo(WhiteboardCanvasInner);
