import React, { memo, useEffect, useRef, useState } from 'react';
import {
  AlignJustify,
  ChevronDown,
  ChevronUp,
  Copy,
  Grid3x3,
  Grip,
  GripVertical,
  Magnet,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  CANVAS_BG_TINTS,
  GridSettings,
  GridStyle,
  Slide,
  ThemeMode,
} from '../types/whiteboard';
import {
  getEffectiveGridColor,
  getThemeBackground,
  renderWhiteboardScene,
} from '../utils/canvasRenderer';
import { getCombinedBounds } from '../utils/geometry';

const GRID_OPTIONS: Array<{ id: GridStyle; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'blank', label: 'Blank', shortLabel: 'Blank', icon: <Square className="w-3.5 h-3.5" /> },
  { id: 'dots', label: 'Dot Grid', shortLabel: 'Dots', icon: <Grip className="w-3.5 h-3.5" /> },
  { id: 'grid', label: 'Square Grid', shortLabel: 'Grid', icon: <Grid3x3 className="w-3.5 h-3.5" /> },
  { id: 'ruled', label: 'Ruled Lines', shortLabel: 'Ruled', icon: <AlignJustify className="w-3.5 h-3.5" /> },
];

interface SlideThumbnailProps {
  slide: Slide;
  theme: ThemeMode;
  gridSettings: GridSettings;
}

const SlideThumbnail: React.FC<SlideThumbnailProps> = memo(({ slide, theme, gridSettings }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const thumbW = 192;
    const thumbH = 108;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = thumbW * dpr;
    canvas.height = thumbH * dpr;

    const bounds = getCombinedBounds(slide.objects);
    let cam = { x: 0, y: 0, zoom: 0.14 };

    if (bounds) {
      const pad = 64;
      const contentW = Math.max(bounds.width + pad * 2, 720);
      const contentH = Math.max(bounds.height + pad * 2, 405);
      const zoom = Math.min(thumbW / contentW, thumbH / contentH);
      const cx = bounds.x + bounds.width / 2;
      const cy = bounds.y + bounds.height / 2;
      cam = {
        zoom,
        x: thumbW / 2 - cx * zoom,
        y: thumbH / 2 - cy * zoom,
      };
    }

    renderWhiteboardScene(ctx, {
      width: thumbW,
      height: thumbH,
      dpr,
      camera: cam,
      theme,
      gridSettings,
      objects: slide.objects,
    });
  }, [slide.objects, theme, gridSettings]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full aspect-video block rounded-md border border-slate-200/80 dark:border-zinc-800"
    />
  );
});

interface SlideNavigatorProps {
  isOpen: boolean;
  slides: Slide[];
  activeSlideId: string;
  theme: ThemeMode;
  gridSettings: GridSettings;
  snapToGrid: boolean;
  onClose: () => void;
  onSelectSlide: (id: string) => void;
  onAddSlide: () => void;
  onDuplicateSlide: (id: string) => void;
  onDeleteSlide: (id: string) => void;
  onReorderSlides: (fromIndex: number, toIndex: number) => void;
  onRenameSlide: (id: string, name: string) => void;
  onGridSettingsChange: (patch: Partial<GridSettings>) => void;
  onResetGridSettings: () => void;
  onToggleSnapToGrid: () => void;
}

export const SlideNavigator: React.FC<SlideNavigatorProps> = memo(({
  isOpen,
  slides,
  activeSlideId,
  theme,
  gridSettings,
  snapToGrid,
  onClose,
  onSelectSlide,
  onAddSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onReorderSlides,
  onRenameSlide,
  onGridSettingsChange,
  onResetGridSettings,
  onToggleSnapToGrid,
}) => {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [gridPopoverOpen, setGridPopoverOpen] = useState(false);
  const gridFooterRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setGridPopoverOpen(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!gridPopoverOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (gridFooterRef.current && !gridFooterRef.current.contains(e.target as Node)) {
        setGridPopoverOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGridPopoverOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [gridPopoverOpen]);

  if (!isOpen) return null;

  const commitRename = () => {
    if (editingId && editingName.trim()) {
      onRenameSlide(editingId, editingName.trim());
    }
    setEditingId(null);
  };

  const effectivePatternColor = getEffectiveGridColor(theme, gridSettings.color);
  const effectiveBgColor = getThemeBackground(theme, gridSettings.backgroundColor);
  const hasCustomGrid =
    gridSettings.color !== null ||
    gridSettings.backgroundColor !== null ||
    gridSettings.spacing !== 28 ||
    gridSettings.thickness !== 1.5 ||
    Math.round(gridSettings.opacity * 100) !== 35;

  return (
    <aside
      aria-label="Slide navigator"
      className="fixed left-3 top-16 bottom-3 z-30 w-60 flex flex-col rounded-xl bg-white/95 dark:bg-[#141417]/95 backdrop-blur-md border border-slate-200/90 dark:border-zinc-800 shadow-lg"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-slate-200/80 dark:border-zinc-800 rounded-t-xl">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">Slides</span>
          <span className="text-xs font-mono-tabular text-slate-500 dark:text-zinc-400">
            {slides.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onAddSlide}
            title="New slide"
            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close slides panel"
            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Slide List */}
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-2.5 space-y-2.5">
        {slides.map((slide, idx) => {
          const isActive = slide.id === activeSlideId;
          const isDropTarget = dragOverIndex === idx && dragIndex !== null && dragIndex !== idx;

          return (
            <div
              key={slide.id}
              draggable
              onDragStart={() => setDragIndex(idx)}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverIndex(idx);
              }}
              onDragLeave={() => {
                if (dragOverIndex === idx) setDragOverIndex(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null && dragIndex !== idx) {
                  onReorderSlides(dragIndex, idx);
                }
                setDragIndex(null);
                setDragOverIndex(null);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setDragOverIndex(null);
              }}
              onClick={() => onSelectSlide(slide.id)}
              className={`group relative rounded-lg p-2 cursor-pointer transition-all border ${
                isActive
                  ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-500/10'
                  : 'border-transparent hover:border-slate-200 dark:hover:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800/60'
              } ${isDropTarget ? 'ring-2 ring-blue-500/70' : ''}`}
            >
              <div className="relative">
                <SlideThumbnail slide={slide} theme={theme} gridSettings={gridSettings} />

                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono-tabular font-semibold bg-white/90 dark:bg-zinc-900/90 text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-zinc-700/80">
                  {idx + 1}
                </span>

                <span
                  title="Drag to reorder"
                  className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded bg-white/85 dark:bg-zinc-900/85 text-slate-500 dark:text-zinc-400 cursor-grab"
                >
                  <GripVertical className="w-3 h-3" />
                </span>
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-1">
                {editingId === slide.id ? (
                  <input
                    type="text"
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename();
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    onClick={(e) => e.stopPropagation()}
                    autoFocus
                    className="w-full text-xs px-1 py-0.5 rounded bg-white dark:bg-zinc-900 border border-blue-500 text-slate-900 dark:text-zinc-100 outline-none"
                  />
                ) : (
                  <span
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingId(slide.id);
                      setEditingName(slide.name);
                    }}
                    title="Double-click to rename"
                    className="text-xs font-medium text-slate-700 dark:text-zinc-300 truncate"
                  >
                    {slide.name}
                  </span>
                )}

                <div
                  className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onReorderSlides(idx, idx - 1)}
                    title="Move up"
                    className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white disabled:opacity-30"
                  >
                    <ChevronUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === slides.length - 1}
                    onClick={() => onReorderSlides(idx, idx + 1)}
                    title="Move down"
                    className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white disabled:opacity-30"
                  >
                    <ChevronDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateSlide(slide.id)}
                    title="Duplicate slide"
                    className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={slides.length <= 1}
                    onClick={() => onDeleteSlide(slide.id)}
                    title={slides.length <= 1 ? 'At least one slide is required' : 'Delete slide'}
                    className="p-1 rounded text-slate-500 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400 disabled:opacity-30"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer: Add Slide + Background & Grid Controls */}
      <div
        ref={gridFooterRef}
        className="relative p-2.5 border-t border-slate-200/80 dark:border-zinc-800 space-y-2.5 rounded-b-xl"
      >
        <button
          type="button"
          onClick={onAddSlide}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium bg-slate-100 dark:bg-zinc-800/90 text-slate-800 dark:text-zinc-100 hover:bg-slate-200/80 dark:hover:bg-zinc-700 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Slide
        </button>

        {/* Background & Grid Controls */}
        <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
              Background &amp; Grid
            </span>
            <span className="text-[11px] font-mono-tabular text-slate-400 dark:text-zinc-500">
              {gridSettings.spacing}px
            </span>
          </div>

          {/* Pattern Type Selector */}
          <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-zinc-900">
            {GRID_OPTIONS.map((opt) => {
              const active = gridSettings.style === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onGridSettingsChange({ style: opt.id })}
                  title={`${opt.label} (G to cycle)`}
                  aria-label={opt.label}
                  aria-pressed={active}
                  className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md text-[10px] font-medium transition-colors ${
                    active
                      ? 'bg-white dark:bg-zinc-800 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
                  }`}
                >
                  {opt.icon}
                  <span className="leading-none">{opt.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Grid Settings & Snap to Grid Row */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setGridPopoverOpen((v) => !v)}
              aria-expanded={gridPopoverOpen}
              title="Customize grid spacing, thickness, color, and background"
              className={`inline-flex items-center justify-center gap-1.5 h-8 px-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                gridPopoverOpen || hasCustomGrid
                  ? 'border-blue-500/50 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400'
                  : 'border-slate-200 dark:border-zinc-700/80 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>Settings</span>
            </button>

            <button
              type="button"
              onClick={onToggleSnapToGrid}
              aria-pressed={snapToGrid}
              title={`Snap shapes & text to grid (${gridSettings.spacing}px)`}
              className={`inline-flex items-center justify-center gap-1.5 h-8 px-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                snapToGrid
                  ? 'border-blue-600 bg-blue-600 dark:border-blue-500 dark:bg-blue-500 text-white'
                  : 'border-slate-200 dark:border-zinc-700/80 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800'
              }`}
            >
              <Magnet className="w-3.5 h-3.5 shrink-0" />
              <span>Snap</span>
            </button>
          </div>
        </div>

        {/* Unclipped Grid Settings Popover opening cleanly to the right of the Slides sidebar */}
        {gridPopoverOpen && (
          <div
            role="dialog"
            aria-label="Background and Grid Settings"
            className="absolute left-0 sm:left-[calc(100%+0.625rem)] bottom-full sm:bottom-0 mb-2 sm:mb-0 w-72 max-h-[calc(100vh-6rem)] overflow-y-auto studio-scroll rounded-xl bg-white/98 dark:bg-[#141417]/98 backdrop-blur-md border border-slate-200/90 dark:border-zinc-800 shadow-xl p-3.5 space-y-3.5 z-50"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                Grid &amp; Background Settings
              </span>
              <button
                type="button"
                onClick={() => setGridPopoverOpen(false)}
                aria-label="Close grid settings"
                className="inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Spacing Slider + Numeric Input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  Grid / dot spacing
                </label>
                <div className="flex items-center gap-0.5 rounded-md border border-slate-200 dark:border-zinc-700/80 bg-slate-50 dark:bg-zinc-900 px-1.5 py-0.5">
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={Math.round(gridSettings.spacing)}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isNaN(val)) {
                        onGridSettingsChange({
                          spacing: Math.max(10, Math.min(100, Math.round(val))),
                        });
                      }
                    }}
                    className="w-10 bg-transparent text-right text-xs font-mono-tabular font-medium text-slate-800 dark:text-zinc-100 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <span className="text-[11px] font-mono-tabular text-slate-400 dark:text-zinc-500">
                    px
                  </span>
                </div>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                step={1}
                value={gridSettings.spacing}
                onChange={(e) => onGridSettingsChange({ spacing: Number(e.target.value) })}
                className="studio-slider w-full bg-slate-200 dark:bg-zinc-700"
              />
            </div>

            {/* Line Thickness / Dot Radius (0.5px–5px) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  {gridSettings.style === 'dots' ? 'Dot radius' : 'Line thickness'}
                </label>
                <span className="text-xs font-mono-tabular font-medium text-slate-700 dark:text-zinc-200">
                  {gridSettings.thickness.toFixed(1)}px
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={5}
                step={0.5}
                value={gridSettings.thickness}
                onChange={(e) => onGridSettingsChange({ thickness: Number(e.target.value) })}
                className="studio-slider w-full bg-slate-200 dark:bg-zinc-700"
              />
            </div>

            {/* Pattern Color & Opacity */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-zinc-800/80">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  Pattern color
                </span>
                <div className="flex items-center gap-1.5">
                  <label
                    title="Choose grid pattern color"
                    className="relative inline-flex items-center justify-center w-6 h-6 rounded-md border border-slate-300 dark:border-zinc-600 overflow-hidden cursor-pointer shrink-0"
                    style={{ backgroundColor: effectivePatternColor }}
                  >
                    <input
                      type="color"
                      value={effectivePatternColor}
                      onChange={(e) => onGridSettingsChange({ color: e.target.value })}
                      className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                    />
                  </label>
                  <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-zinc-400">
                    {gridSettings.color ? gridSettings.color.toUpperCase() : 'Default'}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    Pattern opacity
                  </label>
                  <div className="flex items-center gap-0.5 rounded-md border border-slate-200 dark:border-zinc-700/80 bg-slate-50 dark:bg-zinc-900 px-1.5 py-0.5">
                    <input
                      type="number"
                      min={5}
                      max={100}
                      value={Math.round(gridSettings.opacity * 100)}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isNaN(val)) {
                          onGridSettingsChange({
                            opacity: Math.max(5, Math.min(100, val)) / 100,
                          });
                        }
                      }}
                      className="w-9 bg-transparent text-right text-xs font-mono-tabular font-medium text-slate-800 dark:text-zinc-100 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <span className="text-[11px] font-mono-tabular text-slate-400 dark:text-zinc-500">
                      %
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={1}
                  value={Math.round(gridSettings.opacity * 100)}
                  onChange={(e) =>
                    onGridSettingsChange({ opacity: Number(e.target.value) / 100 })
                  }
                  className="studio-slider w-full bg-slate-200 dark:bg-zinc-700"
                />
              </div>
            </div>

            {/* Canvas Background Color Override */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-zinc-800/80">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                  Canvas background
                </span>
                <div className="flex items-center gap-1.5">
                  <label
                    title="Pick custom canvas background color"
                    className="relative inline-flex items-center justify-center w-6 h-6 rounded-md border border-slate-300 dark:border-zinc-600 overflow-hidden cursor-pointer shrink-0"
                    style={{ backgroundColor: effectiveBgColor }}
                  >
                    <input
                      type="color"
                      value={effectiveBgColor}
                      onChange={(e) => onGridSettingsChange({ backgroundColor: e.target.value })}
                      className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                    />
                  </label>
                  <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-zinc-400">
                    {gridSettings.backgroundColor
                      ? gridSettings.backgroundColor.toUpperCase()
                      : 'Theme'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-8 gap-1">
                {CANVAS_BG_TINTS.map((tint) => {
                  const isSelected = gridSettings.backgroundColor === tint.color;
                  const previewBg =
                    tint.color ?? (theme === 'dark' ? '#09090b' : '#ffffff');
                  return (
                    <button
                      key={tint.label}
                      type="button"
                      onClick={() => onGridSettingsChange({ backgroundColor: tint.color })}
                      title={tint.label}
                      className={`h-6 rounded-md border transition-transform hover:scale-105 ${
                        isSelected
                          ? 'ring-2 ring-blue-500 ring-offset-1 dark:ring-offset-zinc-900 border-transparent'
                          : 'border-slate-300/80 dark:border-zinc-700'
                      }`}
                      style={{
                        backgroundColor: previewBg,
                        backgroundImage:
                          tint.color === null
                            ? 'linear-gradient(135deg, #ffffff 50%, #09090b 50%)'
                            : undefined,
                      }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Reset to Theme Default */}
            <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80">
              <button
                type="button"
                onClick={onResetGridSettings}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200/80 dark:hover:bg-zinc-700 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset to Theme Default
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});
