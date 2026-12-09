import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bounds,
  BrushSettings,
  Camera,
  CanvasObject,
  EllipseObject,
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
import { renderWhiteboardScene } from '../utils/canvasRenderer';
import {
  applyEraserSegment,
  boundsIntersect,
  createTextObject,
  generateId,
  getCombinedBounds,
  getCursorForHandle,
  getObjectBounds,
  hitTestHandle,
  hitTestObject,
  measureTextDimensions,
  resizeObjectToBounds,
  resolveInkColor,
  screenToWorld,
  snapPoint,
  snapValue,
  translateObject,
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
  onObjectsPreview: (nextObjects: CanvasObject[]) => void;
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
  | { mode: 'pan'; startScreen: Point; startCamera: Camera }
  | { mode: 'draw'; draft: StrokeObject; lastPressure: number }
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

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({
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
  onObjectsPreview,
  onObjectsCommit,
  onDropImageFiles,
  onViewportSizeChange,
  onNotify,
  onTextEditingChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const [cursorStyle, setCursorStyle] = useState('default');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [editingText, setEditingText] = useState<ActiveTextEdit | null>(null);
  const [renderTick, setRenderTick] = useState(0);

  // Refs for low-latency 60fps drawing without excessive React re-renders
  const interactionRef = useRef<InteractionState>({ mode: 'idle' });
  const draftObjectRef = useRef<CanvasObject | null>(null);
  const marqueeBoundsRef = useRef<Bounds | null>(null);
  const eraserCursorRef = useRef<{ worldPoint: Point; radius: number } | null>(null);
  const objectsRef = useRef<CanvasObject[]>(objects);
  const cameraRef = useRef<Camera>(camera);
  const palmNoticeShownRef = useRef(false);
  const editingTextRef = useRef<ActiveTextEdit | null>(null);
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
  editingTextRef.current = editingText;

  useEffect(() => {
    if (!brushSettings.palmRejection) {
      palmNoticeShownRef.current = false;
    }
  }, [brushSettings.palmRejection]);

  useEffect(() => {
    onTextEditingChange(editingText !== null);
  }, [editingText, onTextEditingChange]);

  // Keep active inline text editor synced when user updates Text settings in the Properties panel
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

  // Main render pass
  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetW = Math.round(viewport.width * dpr);
    const targetH = Math.round(viewport.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    renderWhiteboardScene(ctx, {
      width: viewport.width,
      height: viewport.height,
      dpr,
      camera: cameraRef.current,
      theme,
      gridSettings,
      objects: objectsRef.current,
      draftObject: draftObjectRef.current,
      selectedIds,
      editingTextId: editingText?.id ?? null,
      marqueeBounds: marqueeBoundsRef.current,
      eraserCursor: activeTool === 'eraser' ? eraserCursorRef.current : null,
      onImageLoad: () => setRenderTick((t) => t + 1),
    });
  }, [viewport, theme, gridSettings, selectedIds, editingText?.id, activeTool]);

  useEffect(() => {
    drawFrame();
  }, [drawFrame, objects, camera, renderTick]);

  // Idempotent commit for inline text editing
  const commitTextEdit = useCallback(
    (editState: ActiveTextEdit | null) => {
      if (!editState) return;
      if (committedSessionIdRef.current === editState.sessionId) return;
      committedSessionIdRef.current = editState.sessionId;

      const normalizedText = editState.value.replace(/\r\n/g, '\n');
      const trimmed = normalizedText.trim();
      const prev = objectsRef.current;

      if (editState.id) {
        if (!trimmed) {
          const next = prev.filter((o) => o.id !== editState.id);
          onObjectsCommit(next, prev);
          onSelectIds([]);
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
          onObjectsCommit(next, prev);
          onSelectIds([editState.id]);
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
        onObjectsCommit([...prev, newObj], prev);
        onSelectIds([newObj.id]);
      }

      setEditingText(null);
    },
    [onObjectsCommit, onSelectIds]
  );

  // Cancel inline text edit cleanly (Escape key)
  const cancelTextEdit = useCallback((editState: ActiveTextEdit | null) => {
    if (!editState) return;
    committedSessionIdRef.current = editState.sessionId;
    setEditingText(null);
  }, []);

  // Wheel zoom (Ctrl/Cmd + Scroll) & smooth two-finger trackpad pan
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const cam = cameraRef.current;

      if (e.ctrlKey || e.metaKey) {
        const zoomFactor = Math.exp(-e.deltaY * 0.0025);
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * zoomFactor));
        const worldX = (sx - cam.x) / cam.zoom;
        const worldY = (sy - cam.y) / cam.zoom;
        const nextCam: Camera = {
          zoom: nextZoom,
          x: sx - worldX * nextZoom,
          y: sy - worldY * nextZoom,
        };
        cameraRef.current = nextCam;
        onCameraChange(nextCam);
      } else {
        const nextCam: Camera = {
          ...cam,
          x: cam.x - e.deltaX,
          y: cam.y - e.deltaY,
        };
        cameraRef.current = nextCam;
        onCameraChange(nextCam);
      }
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [onCameraChange]);

  const getLocalPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const getEffectivePressure = (e: React.PointerEvent<HTMLCanvasElement>): number => {
    if (e.pointerType === 'pen') {
      return e.pressure > 0 ? e.pressure : 0.5;
    }
    if (e.pointerType === 'touch' && e.pressure > 0 && e.pressure !== 0.5) {
      return e.pressure;
    }
    return 0.5;
  };

  const isDrawingOrShapeTool =
    activeTool === 'brush' ||
    activeTool === 'eraser' ||
    activeTool === 'rect' ||
    activeTool === 'ellipse' ||
    activeTool === 'line';

  const openExistingTextEditor = useCallback(
    (obj: CanvasObject): boolean => {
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
      onSelectIds([obj.id]);
      return true;
    },
    [onSelectIds]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return; // ignore right-click

    // Commit any active text editor when clicking outside onto the canvas
    if (editingTextRef.current) {
      e.preventDefault();
      commitTextEdit(editingTextRef.current);
      return;
    }

    const screenPt = getLocalPoint(e);
    const cam = cameraRef.current;
    const worldPt = screenToWorld(screenPt.x, screenPt.y, cam);
    const gridStep = gridSettings.spacing;

    // Text tool: prevent default canvas focus-stealing and NEVER capture pointer!
    if (activeTool === 'text' && e.button === 0 && !isSpacePressed) {
      e.preventDefault();

      // If clicking directly on an existing text object, open it for editing
      for (let i = objectsRef.current.length - 1; i >= 0; i--) {
        const obj = objectsRef.current[i];
        if (obj.type === 'text' && hitTestObject(obj, worldPt, cam.zoom)) {
          openExistingTextEditor(obj);
          return;
        }
      }

      // Otherwise place a new inline text editor at the clicked world point
      const pt = snapPoint(worldPt, snapToGrid, gridStep);
      setEditingText({
        sessionId: generateId(),
        id: null,
        worldX: pt.x,
        worldY: pt.y,
        value: '',
        fontSize: textSettings.fontSize,
        color: textSettings.color,
        adaptiveColor: textSettings.adaptiveColor,
        opacity: textSettings.opacity,
      });
      onSelectIds([]);
      return;
    }

    // Track touch pointers for pinch-to-zoom
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.set(e.pointerId, screenPt);
      if (activeTouchesRef.current.size === 2) {
        draftObjectRef.current = null;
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
        drawFrame();
        return;
      }
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    // Middle mouse, Space held, or Hand tool -> Pan
    if (e.button === 1 || isSpacePressed || activeTool === 'pan') {
      interactionRef.current = {
        mode: 'pan',
        startScreen: screenPt,
        startCamera: { ...cam },
      };
      setCursorStyle('grabbing');
      return;
    }

    // Pen-Only / Palm Rejection check
    if (brushSettings.palmRejection && isDrawingOrShapeTool && e.pointerType !== 'pen') {
      interactionRef.current = {
        mode: 'pan',
        startScreen: screenPt,
        startCamera: { ...cam },
      };
      setCursorStyle('grabbing');
      if (e.pointerType === 'mouse' && !palmNoticeShownRef.current) {
        palmNoticeShownRef.current = true;
        onNotify('Pen-Only mode is enabled — only stylus draws (finger/mouse pans)');
      }
      return;
    }

    // Brush / Pen tool
    if (activeTool === 'brush') {
      const pressure = getEffectivePressure(e);
      const draft: StrokeObject = {
        id: generateId(),
        type: 'stroke',
        points: [{ x: worldPt.x, y: worldPt.y, pressure }],
        color: brushSettings.color,
        adaptiveColor: brushSettings.adaptiveColor,
        size: brushSettings.size,
        opacity: brushSettings.opacity,
        flow: brushSettings.flow,
        pressureEnabled: brushSettings.pressureEnabled,
      };
      draftObjectRef.current = draft;
      interactionRef.current = { mode: 'draw', draft, lastPressure: pressure };
      onSelectIds([]);
      drawFrame();
      return;
    }

    // Eraser tool
    if (activeTool === 'eraser') {
      const snapshotBefore = objectsRef.current;
      const eraserRadius = eraserSettings.size / 2;
      eraserCursorRef.current = { worldPoint: worldPt, radius: eraserRadius };
      const { changed, nextObjects } = applyEraserSegment(
        snapshotBefore,
        worldPt,
        worldPt,
        eraserRadius
      );
      if (changed) {
        objectsRef.current = nextObjects;
        onObjectsPreview(nextObjects);
      }
      interactionRef.current = {
        mode: 'erase',
        lastWorld: worldPt,
        snapshotBefore,
        didErase: changed,
      };
      onSelectIds([]);
      drawFrame();
      return;
    }

    // Shape creation (Rect, Ellipse, Line)
    if (activeTool === 'rect' || activeTool === 'ellipse' || activeTool === 'line') {
      const start = snapPoint(worldPt, snapToGrid, gridStep);
      let draft: CanvasObject;
      if (activeTool === 'rect') {
        draft = {
          id: generateId(),
          type: 'rect',
          x: start.x,
          y: start.y,
          width: 0,
          height: 0,
          strokeColor: shapeSettings.strokeColor,
          adaptiveStroke: shapeSettings.adaptiveStroke,
          fillColor: shapeSettings.fillColor,
          strokeWidth: shapeSettings.strokeWidth,
          opacity: shapeSettings.opacity,
          cornerRadius: shapeSettings.cornerRadius,
        } satisfies RectObject;
      } else if (activeTool === 'ellipse') {
        draft = {
          id: generateId(),
          type: 'ellipse',
          x: start.x,
          y: start.y,
          width: 0,
          height: 0,
          strokeColor: shapeSettings.strokeColor,
          adaptiveStroke: shapeSettings.adaptiveStroke,
          fillColor: shapeSettings.fillColor,
          strokeWidth: shapeSettings.strokeWidth,
          opacity: shapeSettings.opacity,
        } satisfies EllipseObject;
      } else {
        draft = {
          id: generateId(),
          type: 'line',
          x1: start.x,
          y1: start.y,
          x2: start.x,
          y2: start.y,
          strokeColor: shapeSettings.strokeColor,
          adaptiveStroke: shapeSettings.adaptiveStroke,
          strokeWidth: shapeSettings.strokeWidth,
          opacity: shapeSettings.opacity,
        } satisfies LineObject;
      }

      draftObjectRef.current = draft;
      interactionRef.current = {
        mode: 'shape',
        shapeType: activeTool,
        startWorld: start,
        draft,
      };
      onSelectIds([]);
      drawFrame();
      return;
    }

    // Select tool
    if (activeTool === 'select') {
      const selectedObjects = objectsRef.current.filter((o) => selectedIds.includes(o.id));

      // 1. Check resize handles first if something is selected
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

      // 2. Hit test objects from topmost to bottommost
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
          nextSelectedIds = selectedIds.includes(hitObj.id)
            ? selectedIds.filter((id) => id !== hitObj!.id)
            : [...selectedIds, hitObj.id];
          onSelectIds(nextSelectedIds);
        } else if (!selectedIds.includes(hitObj.id)) {
          nextSelectedIds = [hitObj.id];
          onSelectIds(nextSelectedIds);
        } else {
          nextSelectedIds = selectedIds;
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
        if (!e.shiftKey) {
          onSelectIds([]);
        }
        interactionRef.current = {
          mode: 'marquee',
          startWorld: worldPt,
          currentWorld: worldPt,
        };
        marqueeBoundsRef.current = { x: worldPt.x, y: worldPt.y, width: 0, height: 0 };
        drawFrame();
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const screenPt = getLocalPoint(e);

    // Handle active two-finger pinch zoom & pan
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
        const nextCam: Camera = {
          zoom: nextZoom,
          x: mid.x - worldMidX * nextZoom,
          y: mid.y - worldMidY * nextZoom,
        };
        cameraRef.current = nextCam;
        onCameraChange(nextCam);
        drawFrame();
        return;
      }
    }

    const cam = cameraRef.current;
    const worldPt = screenToWorld(screenPt.x, screenPt.y, cam);
    const state = interactionRef.current;
    const gridStep = gridSettings.spacing;

    if (activeTool === 'eraser') {
      eraserCursorRef.current = { worldPoint: worldPt, radius: eraserSettings.size / 2 };
      if (state.mode === 'idle') {
        drawFrame();
      }
    }

    // Hover cursor feedback when idle
    if (state.mode === 'idle') {
      if (isSpacePressed || activeTool === 'pan') {
        setCursorStyle('grab');
      } else if (activeTool === 'select') {
        const selectedObjects = objectsRef.current.filter((o) => selectedIds.includes(o.id));
        if (selectedObjects.length > 0) {
          const singleLine =
            selectedObjects.length === 1 && selectedObjects[0].type === 'line'
              ? selectedObjects[0]
              : null;
          const combined = getCombinedBounds(selectedObjects);
          if (combined) {
            const handle = hitTestHandle(worldPt, combined, cam.zoom, singleLine);
            if (handle) {
              setCursorStyle(getCursorForHandle(handle));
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
        setCursorStyle(hoveringObj ? 'move' : 'default');
      } else if (activeTool === 'text') {
        setCursorStyle('text');
      } else if (activeTool === 'eraser') {
        setCursorStyle('none');
      } else {
        setCursorStyle('crosshair');
      }
      return;
    }

    if (state.mode === 'pan') {
      const dx = screenPt.x - state.startScreen.x;
      const dy = screenPt.y - state.startScreen.y;
      const nextCam: Camera = {
        ...state.startCamera,
        x: state.startCamera.x + dx,
        y: state.startCamera.y + dy,
      };
      cameraRef.current = nextCam;
      onCameraChange(nextCam);
      drawFrame();
      return;
    }

    if (state.mode === 'draw') {
      const pts = state.draft.points;
      const last = pts[pts.length - 1];
      const dist = Math.hypot(worldPt.x - last.x, worldPt.y - last.y);
      if (dist < 1.2 / Math.max(0.5, cam.zoom)) return;

      const rawPressure = getEffectivePressure(e);
      const smoothedPressure = state.lastPressure * 0.45 + rawPressure * 0.55;
      state.lastPressure = smoothedPressure;
      pts.push({ x: worldPt.x, y: worldPt.y, pressure: smoothedPressure });
      drawFrame();
      return;
    }

    if (state.mode === 'erase') {
      const eraserRadius = eraserSettings.size / 2;
      const { changed, nextObjects } = applyEraserSegment(
        objectsRef.current,
        state.lastWorld,
        worldPt,
        eraserRadius
      );
      state.lastWorld = worldPt;
      if (changed) {
        state.didErase = true;
        objectsRef.current = nextObjects;
        onObjectsPreview(nextObjects);
      }
      drawFrame();
      return;
    }

    if (state.mode === 'shape') {
      const end = snapPoint(worldPt, snapToGrid, gridStep);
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
        draftObjectRef.current = updated;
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
        draftObjectRef.current = updated;
      }
      drawFrame();
      return;
    }

    if (state.mode === 'marquee') {
      state.currentWorld = worldPt;
      const x = Math.min(state.startWorld.x, worldPt.x);
      const y = Math.min(state.startWorld.y, worldPt.y);
      const width = Math.abs(worldPt.x - state.startWorld.x);
      const height = Math.abs(worldPt.y - state.startWorld.y);
      marqueeBoundsRef.current = { x, y, width, height };
      drawFrame();
      return;
    }

    if (state.mode === 'move') {
      let dx = worldPt.x - state.startWorld.x;
      let dy = worldPt.y - state.startWorld.y;

      if (snapToGrid) {
        const snappedX = snapValue(state.origBounds.x + dx, true, gridStep);
        const snappedY = snapValue(state.origBounds.y + dy, true, gridStep);
        dx = snappedX - state.origBounds.x;
        dy = snappedY - state.origBounds.y;
      }

      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        state.hasMoved = true;
      }

      const idSet = new Set(selectedIds);
      const moved = state.snapshotBefore.map((o) =>
        idSet.has(o.id) ? translateObject(o, dx, dy) : o
      );
      objectsRef.current = moved;
      onObjectsPreview(moved);
      drawFrame();
      return;
    }

    if (state.mode === 'resize') {
      state.hasResized = true;

      if (state.singleLineOrig && (state.handle === 'line-start' || state.handle === 'line-end')) {
        const snapped = snapPoint(worldPt, snapToGrid, gridStep);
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

        const resized = state.snapshotBefore.map((o) => {
          if (o.id !== state.singleLineOrig!.id || o.type !== 'line') return o;
          return state.handle === 'line-start'
            ? { ...o, x1: nx, y1: ny }
            : { ...o, x2: nx, y2: ny };
        });
        objectsRef.current = resized;
        onObjectsPreview(resized);
        drawFrame();
        return;
      }

      const orig = state.origBounds;
      const targetPt = snapPoint(worldPt, snapToGrid, gridStep);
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
      const idSet = new Set(selectedIds);
      const resized = state.snapshotBefore.map((o) =>
        idSet.has(o.id) ? resizeObjectToBounds(o, orig, nextBounds) : o
      );
      objectsRef.current = resized;
      onObjectsPreview(resized);
      drawFrame();
    }
  };

  const finishInteraction = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.delete(e.pointerId);
      if (activeTouchesRef.current.size < 2) {
        pinchStartRef.current = null;
      }
    }

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const state = interactionRef.current;
    interactionRef.current = { mode: 'idle' };

    if (state.mode === 'pan') {
      setCursorStyle(isSpacePressed || activeTool === 'pan' ? 'grab' : 'default');
      return;
    }

    if (state.mode === 'draw') {
      const completed = draftObjectRef.current;
      draftObjectRef.current = null;
      if (completed) {
        const prev = objectsRef.current;
        onObjectsCommit([...prev, completed], prev);
      }
      drawFrame();
      return;
    }

    if (state.mode === 'erase') {
      if (state.didErase) {
        onObjectsCommit(objectsRef.current, state.snapshotBefore);
      }
      drawFrame();
      return;
    }

    if (state.mode === 'shape') {
      const completed = draftObjectRef.current;
      draftObjectRef.current = null;
      if (completed) {
        const b = getObjectBounds(completed);
        const valid =
          completed.type === 'line'
            ? Math.hypot(completed.x2 - completed.x1, completed.y2 - completed.y1) > 4
            : b.width > 4 || b.height > 4;
        if (valid) {
          const prev = objectsRef.current;
          onObjectsCommit([...prev, completed], prev);
          onSelectIds([completed.id]);
        }
      }
      drawFrame();
      return;
    }

    if (state.mode === 'marquee') {
      const mb = marqueeBoundsRef.current;
      marqueeBoundsRef.current = null;
      if (mb && (mb.width > 3 || mb.height > 3)) {
        const matched = objectsRef.current
          .filter((o) => boundsIntersect(getObjectBounds(o), mb))
          .map((o) => o.id);
        onSelectIds(matched);
      }
      drawFrame();
      return;
    }

    if (state.mode === 'move') {
      if (state.hasMoved) {
        onObjectsCommit(objectsRef.current, state.snapshotBefore);
      }
      return;
    }

    if (state.mode === 'resize') {
      if (state.hasResized) {
        onObjectsCommit(objectsRef.current, state.snapshotBefore);
      }
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (activeTool !== 'select' && activeTool !== 'text') return;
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
  };

  const handlePointerLeave = () => {
    if (activeTool === 'eraser') {
      eraserCursorRef.current = null;
      drawFrame();
    }
  };

  // Drag & Drop image files onto canvas
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDraggingFile(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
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
    onDropImageFiles(files, dropWorld);
  };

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
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishInteraction}
        onPointerCancel={finishInteraction}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={handleDoubleClick}
        style={{
          touchAction: 'none',
          cursor: cursorStyle,
          width: '100%',
          height: '100%',
          display: 'block',
        }}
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
            // Ignore spurious immediate blur during initial mount race
            if (performance.now() - textOpenedAtRef.current < 120) {
              e.currentTarget.focus({ preventScroll: true });
              return;
            }
            // Keep editing open if user clicked a control inside the Properties panel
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
