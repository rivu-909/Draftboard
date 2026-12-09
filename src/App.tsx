import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BottomControlBar } from './components/BottomControlBar';
import { OfflineIndicator } from './components/PWAInstallButton';
import { PropertiesPanel } from './components/PropertiesPanel';
import { ShortcutsModal } from './components/ShortcutsModal';
import { SlideNavigator } from './components/SlideNavigator';
import { TopBarAndToolDock } from './components/TopBarAndToolDock';
import { WhiteboardCanvas } from './components/WhiteboardCanvas';
import {
  BrushSettings,
  Camera,
  CanvasObject,
  DEFAULT_DARK_INK,
  DEFAULT_GRID_SETTINGS,
  DEFAULT_LIGHT_INK,
  EraserSettings,
  GridSettings,
  GridStyle,
  ImageObject,
  MAX_ZOOM,
  MIN_ZOOM,
  Point,
  ShapeSettings,
  Slide,
  SlideHistory,
  TextSettings,
  ThemeMode,
  ToolType,
  WorkspaceProjectData,
} from './types/whiteboard';
import {
  exportAllSlidesAsPdf,
  exportProjectAsJson,
  exportSlideAsImage,
  normalizeGridSettings,
  validateImportedProject,
} from './utils/exportUtils';
import {
  cloneObjectsWithOffset,
  createTextObject,
  generateId,
  getCombinedBounds,
  measureTextDimensions,
  screenToWorld,
} from './utils/geometry';
import {
  loadFavoriteColorsFromLocalStorage,
  loadWorkspace,
  saveFavoriteColorsToLocalStorage,
  saveWorkspace,
} from './utils/storage';

const MAX_HISTORY_STEPS = 80;
const GRID_CYCLE: GridStyle[] = ['blank', 'dots', 'grid', 'ruled'];

const DEFAULT_FAVORITE_COLORS = ['#2563eb', '#ef4444', '#22c55e', '#f97316', '#8b5cf6'];

function createInitialSlide(name = 'Slide 1'): Slide {
  return {
    id: generateId(),
    name,
    objects: [],
    camera: { x: 0, y: 0, zoom: 1 },
  };
}

function isInputFocused(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [gridSettings, setGridSettings] = useState<GridSettings>(DEFAULT_GRID_SETTINGS);
  const [snapToGrid, setSnapToGrid] = useState(false);
  const [favoriteColors, setFavoriteColors] = useState<string[]>(DEFAULT_FAVORITE_COLORS);

  const [slides, setSlides] = useState<Slide[]>(() => [createInitialSlide('Slide 1')]);
  const [activeSlideId, setActiveSlideId] = useState<string>(() => slides[0]?.id ?? '');
  const [historyMap, setHistoryMap] = useState<Record<string, SlideHistory>>({});

  const [activeTool, setActiveTool] = useState<ToolType>('brush');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [isTextEditing, setIsTextEditing] = useState(false);

  const [slidesPanelOpen, setSlidesPanelOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [exportIncludeGrid, setExportIncludeGrid] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [brushSettings, setBrushSettings] = useState<BrushSettings>({
    size: 6,
    opacity: 1,
    flow: 1,
    color: DEFAULT_LIGHT_INK,
    adaptiveColor: true,
    pressureEnabled: true,
    palmRejection: false,
  });

  const [eraserSettings, setEraserSettings] = useState<EraserSettings>({
    size: 24,
  });

  const [shapeSettings, setShapeSettings] = useState<ShapeSettings>({
    strokeColor: DEFAULT_LIGHT_INK,
    adaptiveStroke: true,
    fillColor: 'transparent',
    strokeWidth: 3,
    opacity: 1,
    cornerRadius: 8,
  });

  const [textSettings, setTextSettings] = useState<TextSettings>({
    fontSize: 22,
    color: DEFAULT_LIGHT_INK,
    adaptiveColor: true,
    opacity: 1,
  });

  const viewportSizeRef = useRef({ width: 1280, height: 800 });
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  // Internal clipboard state & paste offset tracking
  const internalClipboardRef = useRef<CanvasObject[]>([]);
  const lastCopyTokenRef = useRef<string | null>(null);
  const pasteStepRef = useRef(0);

  // Coalesce rapid style slider updates into a single undo entry
  const lastStyleEditRef = useRef<{ slideId: string; idsKey: string; time: number } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2600);
  }, []);

  // Hydrate workspace from IndexedDB / localStorage on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const storedFavs = loadFavoriteColorsFromLocalStorage();
      const workspace = await loadWorkspace();
      if (cancelled) return;

      if (workspace) {
        setTheme(workspace.theme);
        setGridSettings(normalizeGridSettings(workspace.gridSettings, workspace.gridStyle));
        setSnapToGrid(workspace.snapToGrid);
        const favs =
          workspace.favoriteColors.length > 0
            ? workspace.favoriteColors
            : storedFavs ?? DEFAULT_FAVORITE_COLORS;
        setFavoriteColors(favs);
        setSlides(workspace.slides);
        const validActive = workspace.slides.some((s) => s.id === workspace.activeSlideId)
          ? workspace.activeSlideId
          : workspace.slides[0].id;
        setActiveSlideId(validActive);

        const ink = workspace.theme === 'dark' ? DEFAULT_DARK_INK : DEFAULT_LIGHT_INK;
        setBrushSettings((b) => (b.adaptiveColor ? { ...b, color: ink } : b));
        setShapeSettings((s) => (s.adaptiveStroke ? { ...s, strokeColor: ink } : s));
        setTextSettings((t) => (t.adaptiveColor ? { ...t, color: ink } : t));
      } else if (storedFavs) {
        setFavoriteColors(storedFavs);
      }

      setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync Tailwind dark class & PWA theme-color meta tag
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#09090b' : '#ffffff');
    }
  }, [theme]);

  // Active slide helpers
  const activeSlideIndex = useMemo(() => {
    const idx = slides.findIndex((s) => s.id === activeSlideId);
    return idx >= 0 ? idx : 0;
  }, [slides, activeSlideId]);

  const activeSlide = slides[activeSlideIndex] ?? slides[0];

  const activeHistory: SlideHistory = useMemo(
    () => historyMap[activeSlide.id] ?? { past: [], future: [] },
    [historyMap, activeSlide.id]
  );

  const selectedObjects = useMemo(
    () => activeSlide.objects.filter((o) => selectedIds.includes(o.id)),
    [activeSlide.objects, selectedIds]
  );

  // Debounced auto-save to IndexedDB + localStorage fallback
  useEffect(() => {
    if (!hydrated) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);

    saveTimerRef.current = window.setTimeout(async () => {
      const payload: WorkspaceProjectData = {
        version: 2,
        savedAt: new Date().toISOString(),
        theme,
        gridStyle: gridSettings.style,
        gridSettings,
        snapToGrid,
        favoriteColors,
        activeSlideId: activeSlide.id,
        slides,
      };
      await saveWorkspace(payload);
    }, 380);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [hydrated, slides, activeSlide.id, theme, gridSettings, snapToGrid, favoriteColors]);

  // Update active slide objects without pushing history (live preview while dragging/erasing)
  const previewSlideObjects = useCallback(
    (nextObjects: CanvasObject[]) => {
      setSlides((prev) =>
        prev.map((s) => (s.id === activeSlide.id ? { ...s, objects: nextObjects } : s))
      );
    },
    [activeSlide.id]
  );

  // Commit active slide objects with Undo/Redo snapshot
  const commitSlideObjects = useCallback(
    (nextObjects: CanvasObject[], explicitPrevSnapshot?: CanvasObject[]) => {
      const slideId = activeSlide.id;
      let capturedPrev: CanvasObject[] | null = explicitPrevSnapshot ?? null;

      setSlides((prev) =>
        prev.map((s) => {
          if (s.id !== slideId) return s;
          if (!capturedPrev) capturedPrev = s.objects;
          return { ...s, objects: nextObjects };
        })
      );

      setHistoryMap((prev) => {
        const current = prev[slideId] ?? { past: [], future: [] };
        const snapshot = capturedPrev ?? activeSlide.objects;
        const nextPast = [...current.past, snapshot].slice(-MAX_HISTORY_STEPS);
        return {
          ...prev,
          [slideId]: {
            past: nextPast,
            future: [],
          },
        };
      });
    },
    [activeSlide.id, activeSlide.objects]
  );

  // Undo / Redo for active slide
  const handleUndo = useCallback(() => {
    const slideId = activeSlide.id;
    const hist = historyMap[slideId];
    if (!hist || hist.past.length === 0) return;

    const previousObjects = hist.past[hist.past.length - 1];
    const currentObjects = activeSlide.objects;

    setSlides((prev) =>
      prev.map((s) => (s.id === slideId ? { ...s, objects: previousObjects } : s))
    );
    setHistoryMap((prev) => ({
      ...prev,
      [slideId]: {
        past: hist.past.slice(0, -1),
        future: [currentObjects, ...hist.future].slice(0, MAX_HISTORY_STEPS),
      },
    }));
    const validIds = new Set(previousObjects.map((o) => o.id));
    setSelectedIds((ids) => ids.filter((id) => validIds.has(id)));
  }, [activeSlide.id, activeSlide.objects, historyMap]);

  const handleRedo = useCallback(() => {
    const slideId = activeSlide.id;
    const hist = historyMap[slideId];
    if (!hist || hist.future.length === 0) return;

    const nextObjects = hist.future[0];
    const currentObjects = activeSlide.objects;

    setSlides((prev) =>
      prev.map((s) => (s.id === slideId ? { ...s, objects: nextObjects } : s))
    );
    setHistoryMap((prev) => ({
      ...prev,
      [slideId]: {
        past: [...hist.past, currentObjects].slice(-MAX_HISTORY_STEPS),
        future: hist.future.slice(1),
      },
    }));
    const validIds = new Set(nextObjects.map((o) => o.id));
    setSelectedIds((ids) => ids.filter((id) => validIds.has(id)));
  }, [activeSlide.id, activeSlide.objects, historyMap]);

  // Camera updates per slide
  const handleCameraChange = useCallback(
    (nextCamera: Camera) => {
      setSlides((prev) =>
        prev.map((s) => (s.id === activeSlide.id ? { ...s, camera: nextCamera } : s))
      );
    },
    [activeSlide.id]
  );

  const zoomAtViewportCenter = useCallback(
    (factor: number) => {
      const { width, height } = viewportSizeRef.current;
      const cx = width / 2;
      const cy = height / 2;
      const cam = activeSlide.camera;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * factor));
      const worldX = (cx - cam.x) / cam.zoom;
      const worldY = (cy - cam.y) / cam.zoom;
      handleCameraChange({
        zoom: nextZoom,
        x: cx - worldX * nextZoom,
        y: cy - worldY * nextZoom,
      });
    },
    [activeSlide.camera, handleCameraChange]
  );

  const handleResetZoom = useCallback(() => {
    const { width, height } = viewportSizeRef.current;
    const cam = activeSlide.camera;
    const worldX = (width / 2 - cam.x) / cam.zoom;
    const worldY = (height / 2 - cam.y) / cam.zoom;
    handleCameraChange({
      zoom: 1,
      x: width / 2 - worldX,
      y: height / 2 - worldY,
    });
  }, [activeSlide.camera, handleCameraChange]);

  const handleFitToScreen = useCallback(() => {
    const { width, height } = viewportSizeRef.current;
    const bounds = getCombinedBounds(activeSlide.objects);
    if (!bounds) {
      handleCameraChange({ x: 0, y: 0, zoom: 1 });
      return;
    }
    const pad = 96;
    const availW = Math.max(200, width - pad * 2);
    const availH = Math.max(200, height - pad * 2);
    const fitZoom = Math.max(
      MIN_ZOOM,
      Math.min(1.5, Math.min(availW / Math.max(1, bounds.width), availH / Math.max(1, bounds.height)))
    );
    const contentCx = bounds.x + bounds.width / 2;
    const contentCy = bounds.y + bounds.height / 2;
    handleCameraChange({
      zoom: fitZoom,
      x: width / 2 - contentCx * fitZoom,
      y: height / 2 - contentCy * fitZoom,
    });
  }, [activeSlide.objects, handleCameraChange]);

  // Theme toggle with automatic adaptive ink switching
  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
      const nextInk = next === 'dark' ? DEFAULT_DARK_INK : DEFAULT_LIGHT_INK;
      setBrushSettings((b) =>
        b.adaptiveColor ||
        b.color.toLowerCase() === DEFAULT_LIGHT_INK ||
        b.color.toLowerCase() === DEFAULT_DARK_INK
          ? { ...b, color: nextInk, adaptiveColor: true }
          : b
      );
      setShapeSettings((s) =>
        s.adaptiveStroke ||
        s.strokeColor.toLowerCase() === DEFAULT_LIGHT_INK ||
        s.strokeColor.toLowerCase() === DEFAULT_DARK_INK
          ? { ...s, strokeColor: nextInk, adaptiveStroke: true }
          : s
      );
      setTextSettings((t) =>
        t.adaptiveColor ||
        t.color.toLowerCase() === DEFAULT_LIGHT_INK ||
        t.color.toLowerCase() === DEFAULT_DARK_INK
          ? { ...t, color: nextInk, adaptiveColor: true }
          : t
      );
      return next;
    });
  }, []);

  // Grid & Background customization handlers
  const handleGridSettingsChange = useCallback((patch: Partial<GridSettings>) => {
    setGridSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetGridSettings = useCallback(() => {
    setGridSettings((prev) => ({
      ...DEFAULT_GRID_SETTINGS,
      style: prev.style,
    }));
    showToast('Grid & background reset to theme default');
  }, [showToast]);

  // Favorite colors
  const handleAddFavoriteColor = useCallback((hex: string) => {
    if (!hex || hex === 'transparent') return;
    setFavoriteColors((prev) => {
      if (prev.some((c) => c.toLowerCase() === hex.toLowerCase())) return prev;
      const next = [...prev, hex.toLowerCase()];
      saveFavoriteColorsToLocalStorage(next);
      return next;
    });
  }, []);

  const handleRemoveFavoriteColor = useCallback((hex: string) => {
    setFavoriteColors((prev) => {
      const next = prev.filter((c) => c.toLowerCase() !== hex.toLowerCase());
      saveFavoriteColorsToLocalStorage(next);
      return next;
    });
  }, []);

  // Style editing for selected objects (with undo coalescing for smooth sliders)
  const handleUpdateSelected = useCallback(
    (updater: (obj: CanvasObject) => CanvasObject) => {
      if (selectedIds.length === 0) return;
      const idSet = new Set(selectedIds);
      const nextObjects = activeSlide.objects.map((obj) => {
        if (!idSet.has(obj.id)) return obj;
        const updated = updater(obj);
        if (updated.type === 'text' && updated.fontSize !== (obj.type === 'text' ? obj.fontSize : 0)) {
          const dims = measureTextDimensions(updated.text, updated.fontSize);
          return { ...updated, width: dims.width, height: dims.height };
        }
        return updated;
      });

      const now = Date.now();
      const idsKey = selectedIds.join(',');
      const last = lastStyleEditRef.current;
      if (last && last.slideId === activeSlide.id && last.idsKey === idsKey && now - last.time < 400) {
        last.time = now;
        previewSlideObjects(nextObjects);
      } else {
        lastStyleEditRef.current = { slideId: activeSlide.id, idsKey, time: now };
        commitSlideObjects(nextObjects, activeSlide.objects);
      }
    },
    [selectedIds, activeSlide.id, activeSlide.objects, previewSlideObjects, commitSlideObjects]
  );

  // Changing Text settings updates both newly created text and any currently selected text objects
  const handleTextSettingsChange = useCallback(
    (patch: Partial<TextSettings>) => {
      setTextSettings((prev) => ({ ...prev, ...patch }));
      if (selectedObjects.some((o) => o.type === 'text')) {
        handleUpdateSelected((obj) => {
          if (obj.type !== 'text') return obj;
          const nextFontSize = patch.fontSize ?? obj.fontSize;
          const dims =
            patch.fontSize !== undefined
              ? measureTextDimensions(obj.text, nextFontSize)
              : { width: obj.width, height: obj.height };
          return {
            ...obj,
            fontSize: nextFontSize,
            width: dims.width,
            height: dims.height,
            color: patch.color ?? obj.color,
            adaptiveColor: patch.adaptiveColor ?? obj.adaptiveColor,
            opacity: patch.opacity ?? obj.opacity,
          };
        });
      }
    },
    [selectedObjects, handleUpdateSelected]
  );

  // Selection actions: Delete, Copy, Duplicate, Layer Order
  const handleDeleteSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    const idSet = new Set(selectedIds);
    const next = activeSlide.objects.filter((o) => !idSet.has(o.id));
    commitSlideObjects(next, activeSlide.objects);
    setSelectedIds([]);
  }, [selectedIds, activeSlide.objects, commitSlideObjects]);

  const handleCopySelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    const idSet = new Set(selectedIds);
    const toCopy = activeSlide.objects.filter((o) => idSet.has(o.id));
    if (toCopy.length === 0) return;

    internalClipboardRef.current = structuredClone(toCopy);
    pasteStepRef.current = 0;

    const token = `DRAFTBOARD_OBJECTS:${generateId()}`;
    lastCopyTokenRef.current = token;
    try {
      navigator.clipboard?.writeText(token).catch(() => {});
    } catch {
      // Clipboard API may be blocked in sandboxed iframes — internal clipboard still works
    }
    showToast(`Copied ${toCopy.length} ${toCopy.length === 1 ? 'object' : 'objects'}`);
  }, [selectedIds, activeSlide.objects, showToast]);

  const handleDuplicateSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    const idSet = new Set(selectedIds);
    const toDup = activeSlide.objects.filter((o) => idSet.has(o.id));
    if (toDup.length === 0) return;

    const clones = cloneObjectsWithOffset(toDup, 24, 24);
    commitSlideObjects([...activeSlide.objects, ...clones], activeSlide.objects);
    setSelectedIds(clones.map((c) => c.id));
    setActiveTool('select');
  }, [selectedIds, activeSlide.objects, commitSlideObjects]);

  const handleBringToFront = useCallback(() => {
    if (selectedIds.length === 0) return;
    const idSet = new Set(selectedIds);
    const rest = activeSlide.objects.filter((o) => !idSet.has(o.id));
    const sel = activeSlide.objects.filter((o) => idSet.has(o.id));
    commitSlideObjects([...rest, ...sel], activeSlide.objects);
  }, [selectedIds, activeSlide.objects, commitSlideObjects]);

  const handleSendToBack = useCallback(() => {
    if (selectedIds.length === 0) return;
    const idSet = new Set(selectedIds);
    const rest = activeSlide.objects.filter((o) => !idSet.has(o.id));
    const sel = activeSlide.objects.filter((o) => idSet.has(o.id));
    commitSlideObjects([...sel, ...rest], activeSlide.objects);
  }, [selectedIds, activeSlide.objects, commitSlideObjects]);

  // Image insertion helper (auto-scales large images to fit viewport cleanly)
  const insertImageFiles = useCallback(
    async (files: File[], targetWorldCenter?: Point) => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) return;

      const cam = activeSlide.camera;
      const { width: vpW, height: vpH } = viewportSizeRef.current;
      const center = targetWorldCenter ?? screenToWorld(vpW / 2, vpH / 2, cam);

      const maxWorldW = (vpW * 0.58) / cam.zoom;
      const maxWorldH = (vpH * 0.58) / cam.zoom;

      const createdImages: ImageObject[] = [];

      for (let i = 0; i < imageFiles.length; i++) {
        const file = imageFiles[i];
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
          });

          const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve({ w: img.naturalWidth || 400, h: img.naturalHeight || 300 });
            img.onerror = () => reject(new Error('Invalid image'));
            img.src = dataUrl;
          });

          const scale = Math.min(1, maxWorldW / Math.max(1, dims.w), maxWorldH / Math.max(1, dims.h));
          const renderW = Math.max(48, Math.round(dims.w * scale));
          const renderH = Math.max(48, Math.round(dims.h * scale));
          const stagger = i * 24;

          createdImages.push({
            id: generateId(),
            type: 'image',
            x: center.x - renderW / 2 + stagger,
            y: center.y - renderH / 2 + stagger,
            width: renderW,
            height: renderH,
            dataUrl,
            naturalWidth: dims.w,
            naturalHeight: dims.h,
            opacity: 1,
          });
        } catch {
          showToast(`Could not load image "${file.name}"`);
        }
      }

      if (createdImages.length > 0) {
        commitSlideObjects([...activeSlide.objects, ...createdImages], activeSlide.objects);
        setSelectedIds(createdImages.map((img) => img.id));
        setActiveTool('select');
        showToast(
          createdImages.length === 1 ? 'Image added to canvas' : `${createdImages.length} images added`
        );
      }
    },
    [activeSlide.camera, activeSlide.objects, commitSlideObjects, showToast]
  );

  // Global clipboard paste handler (images, copied canvas objects, or plain text)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (isInputFocused(e.target) || isInputFocused(document.activeElement) || isTextEditing) {
        return;
      }

      const items = e.clipboardData?.items;
      if (items) {
        const pastedImages: File[] = [];
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) pastedImages.push(file);
          }
        }
        if (pastedImages.length > 0) {
          e.preventDefault();
          void insertImageFiles(pastedImages);
          return;
        }
      }

      const plainText = e.clipboardData?.getData('text/plain') ?? '';

      if (
        internalClipboardRef.current.length > 0 &&
        (plainText === lastCopyTokenRef.current || !plainText.trim())
      ) {
        e.preventDefault();
        pasteStepRef.current += 1;
        const offset = pasteStepRef.current * 24;
        const clones = cloneObjectsWithOffset(internalClipboardRef.current, offset, offset);
        commitSlideObjects([...activeSlide.objects, ...clones], activeSlide.objects);
        setSelectedIds(clones.map((c) => c.id));
        setActiveTool('select');
        return;
      }

      if (plainText.trim()) {
        e.preventDefault();
        const { width, height } = viewportSizeRef.current;
        const center = screenToWorld(width / 2, height / 2, activeSlide.camera);
        const dims = measureTextDimensions(plainText, textSettings.fontSize);
        const textObj = createTextObject(
          center.x - dims.width / 2,
          center.y - dims.height / 2,
          plainText,
          textSettings.fontSize,
          textSettings.color,
          textSettings.adaptiveColor,
          textSettings.opacity
        );
        commitSlideObjects([...activeSlide.objects, textObj], activeSlide.objects);
        setSelectedIds([textObj.id]);
        setActiveTool('select');
        showToast('Pasted text onto canvas');
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [
    isTextEditing,
    activeSlide.camera,
    activeSlide.objects,
    textSettings,
    commitSlideObjects,
    insertImageFiles,
    showToast,
  ]);

  // Multi-slide management
  const handleSelectSlide = useCallback((id: string) => {
    setActiveSlideId(id);
    setSelectedIds([]);
  }, []);

  const handleAddSlide = useCallback(() => {
    const newSlide = createInitialSlide(`Slide ${slides.length + 1}`);
    setSlides((prev) => [...prev, newSlide]);
    setActiveSlideId(newSlide.id);
    setSelectedIds([]);
  }, [slides.length]);

  const handleDuplicateSlide = useCallback(
    (id: string) => {
      const idx = slides.findIndex((s) => s.id === id);
      if (idx < 0) return;
      const source = slides[idx];
      const dup: Slide = {
        id: generateId(),
        name: `${source.name} Copy`,
        objects: structuredClone(source.objects).map((o) => ({ ...o, id: generateId() })),
        camera: { ...source.camera },
      };
      setSlides((prev) => [...prev.slice(0, idx + 1), dup, ...prev.slice(idx + 1)]);
      setActiveSlideId(dup.id);
      setSelectedIds([]);
    },
    [slides]
  );

  const handleDeleteSlide = useCallback(
    (id: string) => {
      if (slides.length <= 1) return;
      const idx = slides.findIndex((s) => s.id === id);
      if (idx < 0) return;
      const nextSlides = slides.filter((s) => s.id !== id);
      setSlides(nextSlides);
      setHistoryMap((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      if (activeSlideId === id) {
        const fallback = nextSlides[Math.max(0, idx - 1)] ?? nextSlides[0];
        setActiveSlideId(fallback.id);
        setSelectedIds([]);
      }
    },
    [slides, activeSlideId]
  );

  const handleReorderSlides = useCallback((fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    setSlides((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const copy = [...prev];
      const [moved] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, moved);
      return copy;
    });
  }, []);

  const handleRenameSlide = useCallback((id: string, name: string) => {
    setSlides((prev) => prev.map((s) => (s.id === id ? { ...s, name } : s)));
  }, []);

  const goToAdjacentSlide = useCallback(
    (delta: -1 | 1) => {
      const nextIdx = activeSlideIndex + delta;
      if (nextIdx >= 0 && nextIdx < slides.length) {
        handleSelectSlide(slides[nextIdx].id);
      }
    },
    [activeSlideIndex, slides, handleSelectSlide]
  );

  // Project JSON Save / Load
  const handleSaveProjectJson = useCallback(() => {
    const data: WorkspaceProjectData = {
      version: 2,
      savedAt: new Date().toISOString(),
      theme,
      gridStyle: gridSettings.style,
      gridSettings,
      snapToGrid,
      favoriteColors,
      activeSlideId: activeSlide.id,
      slides,
    };
    exportProjectAsJson(data);
    showToast('Project exported as .json');
  }, [theme, gridSettings, snapToGrid, favoriteColors, activeSlide.id, slides, showToast]);

  const handleLoadProjectFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const valid = validateImportedProject(parsed);
        if (!valid) {
          showToast('Invalid project file format');
          return;
        }
        setTheme(valid.theme);
        setGridSettings(normalizeGridSettings(valid.gridSettings, valid.gridStyle));
        setSnapToGrid(valid.snapToGrid);
        if (valid.favoriteColors.length > 0) {
          setFavoriteColors(valid.favoriteColors);
          saveFavoriteColorsToLocalStorage(valid.favoriteColors);
        }
        setSlides(valid.slides);
        setActiveSlideId(valid.activeSlideId);
        setHistoryMap({});
        setSelectedIds([]);
        showToast(`Loaded ${valid.slides.length} ${valid.slides.length === 1 ? 'slide' : 'slides'}`);
      } catch {
        showToast('Could not read project file');
      }
    },
    [showToast]
  );

  // Export PNG / JPEG / PDF (honors full GridSettings)
  const handleExportPng = useCallback(async () => {
    setIsExporting(true);
    try {
      const { width, height } = viewportSizeRef.current;
      await exportSlideAsImage(
        activeSlide,
        theme,
        gridSettings,
        exportIncludeGrid,
        'png',
        width,
        height
      );
      showToast(`Exported ${activeSlide.name} as PNG`);
    } catch {
      showToast('Failed to export PNG');
    } finally {
      setIsExporting(false);
    }
  }, [activeSlide, theme, gridSettings, exportIncludeGrid, showToast]);

  const handleExportJpeg = useCallback(async () => {
    setIsExporting(true);
    try {
      const { width, height } = viewportSizeRef.current;
      await exportSlideAsImage(
        activeSlide,
        theme,
        gridSettings,
        exportIncludeGrid,
        'jpeg',
        width,
        height
      );
      showToast(`Exported ${activeSlide.name} as JPEG`);
    } catch {
      showToast('Failed to export JPEG');
    } finally {
      setIsExporting(false);
    }
  }, [activeSlide, theme, gridSettings, exportIncludeGrid, showToast]);

  const handleExportPdf = useCallback(async () => {
    setIsExporting(true);
    try {
      const { width, height } = viewportSizeRef.current;
      await exportAllSlidesAsPdf(
        slides,
        theme,
        gridSettings,
        exportIncludeGrid,
        width,
        height
      );
      showToast(`Exported ${slides.length}-page PDF`);
    } catch {
      showToast('Failed to export PDF');
    } finally {
      setIsExporting(false);
    }
  }, [slides, theme, gridSettings, exportIncludeGrid, showToast]);

  // Comprehensive Keyboard Shortcuts (strictly disabled whenever any input/textarea is focused)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const typing =
        isInputFocused(e.target) || isInputFocused(document.activeElement) || isTextEditing;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      // Save project works cleanly even if user just finished typing
      if (mod && key === 's') {
        e.preventDefault();
        handleSaveProjectJson();
        return;
      }

      // Completely block all single-key and canvas shortcuts while typing in text box or inputs
      if (typing) return;

      if (mod && (key === '=' || key === '+')) {
        e.preventDefault();
        zoomAtViewportCenter(1.2);
        return;
      }

      if (mod && key === '-') {
        e.preventDefault();
        zoomAtViewportCenter(1 / 1.2);
        return;
      }

      if (mod && key === '0') {
        e.preventDefault();
        handleFitToScreen();
        return;
      }

      // Spacebar hold for temporary pan
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setIsSpacePressed(true);
        return;
      }

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (mod && key === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (mod && key === 'c') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          handleCopySelected();
        }
        return;
      }

      if (mod && key === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }

      // Slide navigation
      if (e.key === 'PageUp' || (e.altKey && e.key === 'ArrowLeft')) {
        e.preventDefault();
        goToAdjacentSlide(-1);
        return;
      }
      if (e.key === 'PageDown' || (e.altKey && e.key === 'ArrowRight')) {
        e.preventDefault();
        goToAdjacentSlide(1);
        return;
      }

      // Delete selected objects
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          handleDeleteSelected();
        }
        return;
      }

      // Escape clears selection / closes shortcuts
      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else {
          setSelectedIds([]);
        }
        return;
      }

      // Shift + T toggles White / Black theme
      if (e.shiftKey && !mod && !e.altKey && key === 't') {
        e.preventDefault();
        handleToggleTheme();
        return;
      }

      // `?` opens shortcuts modal
      if (e.key === '?' && !mod && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
        return;
      }

      if (mod || e.altKey || e.shiftKey) return;

      // Single-key tool shortcuts
      switch (key) {
        case 'b':
          setActiveTool('brush');
          break;
        case 'e':
          setActiveTool('eraser');
          break;
        case 'v':
          setActiveTool('select');
          break;
        case 'h':
          setActiveTool('pan');
          break;
        case 'r':
          setActiveTool('rect');
          break;
        case 'o':
          setActiveTool('ellipse');
          break;
        case 'l':
          setActiveTool('line');
          break;
        case 't':
          setActiveTool('text');
          break;
        case 'g': {
          setGridSettings((prev) => {
            const idx = GRID_CYCLE.indexOf(prev.style);
            return { ...prev, style: GRID_CYCLE[(idx + 1) % GRID_CYCLE.length] };
          });
          break;
        }
        case '[': {
          if (activeTool === 'eraser') {
            setEraserSettings((s) => ({ size: Math.max(4, s.size - 4) }));
          } else {
            setBrushSettings((b) => ({ ...b, size: Math.max(1, b.size - 2) }));
          }
          break;
        }
        case ']': {
          if (activeTool === 'eraser') {
            setEraserSettings((s) => ({ size: Math.min(120, s.size + 4) }));
          } else {
            setBrushSettings((b) => ({ ...b, size: Math.min(100, b.size + 2) }));
          }
          break;
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePressed(false);
      }
    };

    const handleWindowBlur = () => {
      setIsSpacePressed(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [
    isTextEditing,
    activeTool,
    selectedIds,
    shortcutsOpen,
    handleUndo,
    handleRedo,
    handleCopySelected,
    handleDuplicateSelected,
    handleDeleteSelected,
    handleSaveProjectJson,
    handleFitToScreen,
    handleToggleTheme,
    zoomAtViewportCenter,
    goToAdjacentSlide,
  ]);

  const handleViewportSizeChange = useCallback((size: { width: number; height: number }) => {
    viewportSizeRef.current = size;
  }, []);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-white dark:bg-[#09090b] text-slate-900 dark:text-zinc-100">
      {/* Hidden file pickers for Image Insertion and Project JSON Import */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) void insertImageFiles(files);
          e.target.value = '';
        }}
      />
      <input
        ref={jsonInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleLoadProjectFile(file);
          e.target.value = '';
        }}
      />

      {/* Full-Screen Interactive Canvas */}
      <WhiteboardCanvas
        objects={activeSlide.objects}
        camera={activeSlide.camera}
        theme={theme}
        gridSettings={gridSettings}
        snapToGrid={snapToGrid}
        activeTool={activeTool}
        isSpacePressed={isSpacePressed}
        selectedIds={selectedIds}
        brushSettings={brushSettings}
        eraserSettings={eraserSettings}
        shapeSettings={shapeSettings}
        textSettings={textSettings}
        onCameraChange={handleCameraChange}
        onSelectIds={setSelectedIds}
        onObjectsPreview={previewSlideObjects}
        onObjectsCommit={commitSlideObjects}
        onDropImageFiles={(files, worldCenter) => void insertImageFiles(files, worldCenter)}
        onViewportSizeChange={handleViewportSizeChange}
        onNotify={showToast}
        onTextEditingChange={setIsTextEditing}
      />

      {/* Top Bar & Floating Tool Dock */}
      <TopBarAndToolDock
        theme={theme}
        activeTool={activeTool}
        slidesPanelOpen={slidesPanelOpen}
        activeSlideIndex={activeSlideIndex}
        slideCount={slides.length}
        canUndo={activeHistory.past.length > 0}
        canRedo={activeHistory.future.length > 0}
        exportIncludeGrid={exportIncludeGrid}
        isExporting={isExporting}
        onToggleSlidesPanel={() => setSlidesPanelOpen((o) => !o)}
        onSelectTool={(tool) => {
          setActiveTool(tool);
          if (tool !== 'select') setSelectedIds([]);
        }}
        onInsertImageClick={() => imageInputRef.current?.click()}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleTheme={handleToggleTheme}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onSaveProjectJson={handleSaveProjectJson}
        onLoadProjectJsonClick={() => jsonInputRef.current?.click()}
        onToggleExportIncludeGrid={() => setExportIncludeGrid((v) => !v)}
        onExportPng={() => void handleExportPng()}
        onExportJpeg={() => void handleExportJpeg()}
        onExportPdf={() => void handleExportPdf()}
      />

      {/* Collapsible Multi-Slide Navigator */}
      <SlideNavigator
        isOpen={slidesPanelOpen}
        slides={slides}
        activeSlideId={activeSlide.id}
        theme={theme}
        gridSettings={gridSettings}
        onClose={() => setSlidesPanelOpen(false)}
        onSelectSlide={handleSelectSlide}
        onAddSlide={handleAddSlide}
        onDuplicateSlide={handleDuplicateSlide}
        onDeleteSlide={handleDeleteSlide}
        onReorderSlides={handleReorderSlides}
        onRenameSlide={handleRenameSlide}
      />

      {/* Context-Sensitive Properties Panel */}
      <PropertiesPanel
        slidesPanelOpen={slidesPanelOpen}
        theme={theme}
        activeTool={activeTool}
        selectedObjects={selectedObjects}
        brushSettings={brushSettings}
        eraserSettings={eraserSettings}
        shapeSettings={shapeSettings}
        textSettings={textSettings}
        favoriteColors={favoriteColors}
        onBrushChange={(patch) => setBrushSettings((b) => ({ ...b, ...patch }))}
        onEraserChange={(patch) => setEraserSettings((s) => ({ ...s, ...patch }))}
        onShapeChange={(patch) => setShapeSettings((s) => ({ ...s, ...patch }))}
        onTextChange={handleTextSettingsChange}
        onUpdateSelected={handleUpdateSelected}
        onAddFavoriteColor={handleAddFavoriteColor}
        onRemoveFavoriteColor={handleRemoveFavoriteColor}
        onDuplicateSelected={handleDuplicateSelected}
        onDeleteSelected={handleDeleteSelected}
        onBringToFront={handleBringToFront}
        onSendToBack={handleSendToBack}
      />

      {/* Bottom-Left Zoom & Customizable Grid Controls */}
      <BottomControlBar
        zoom={activeSlide.camera.zoom}
        theme={theme}
        gridSettings={gridSettings}
        snapToGrid={snapToGrid}
        onZoomIn={() => zoomAtViewportCenter(1.25)}
        onZoomOut={() => zoomAtViewportCenter(1 / 1.25)}
        onResetZoom={handleResetZoom}
        onFitToScreen={handleFitToScreen}
        onGridSettingsChange={handleGridSettingsChange}
        onResetGridSettings={handleResetGridSettings}
        onToggleSnapToGrid={() => setSnapToGrid((s) => !s)}
      />

      {/* Subtle Bottom-Right Active Mode Hint */}
      {(brushSettings.palmRejection || isSpacePressed) && (
        <div className="pointer-events-none fixed right-3 bottom-3 z-20 rounded-lg bg-white/95 dark:bg-[#141417]/95 backdrop-blur-md border border-slate-200/90 dark:border-zinc-800 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-zinc-300 shadow-sm">
          {isSpacePressed ? 'Pan mode (Space)' : 'Pen-Only / Palm Rejection active'}
        </div>
      )}

      {/* Offline Connectivity Indicator */}
      <OfflineIndicator />

      {/* Subtle Non-Intrusive Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-50 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-3.5 py-2 text-xs font-medium shadow-lg"
        >
          {toastMessage}
        </div>
      )}

      {/* Keyboard Shortcuts Reference Modal */}
      <ShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
