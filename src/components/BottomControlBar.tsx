import React, { useEffect, useRef, useState } from 'react';
import {
  AlignJustify,
  Grid3x3,
  Grip,
  Magnet,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import {
  CANVAS_BG_TINTS,
  GridSettings,
  GridStyle,
  ThemeMode,
} from '../types/whiteboard';
import { getEffectiveGridColor, getThemeBackground } from '../utils/canvasRenderer';

interface BottomControlBarProps {
  zoom: number;
  theme: ThemeMode;
  gridSettings: GridSettings;
  snapToGrid: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFitToScreen: () => void;
  onGridSettingsChange: (patch: Partial<GridSettings>) => void;
  onResetGridSettings: () => void;
  onToggleSnapToGrid: () => void;
}

const GRID_OPTIONS: Array<{ id: GridStyle; label: string; icon: React.ReactNode }> = [
  { id: 'blank', label: 'Blank', icon: <Square className="w-3.5 h-3.5" /> },
  { id: 'dots', label: 'Dot Grid', icon: <Grip className="w-3.5 h-3.5" /> },
  { id: 'grid', label: 'Square Grid', icon: <Grid3x3 className="w-3.5 h-3.5" /> },
  { id: 'ruled', label: 'Ruled Lines', icon: <AlignJustify className="w-3.5 h-3.5" /> },
];

export const BottomControlBar: React.FC<BottomControlBarProps> = ({
  zoom,
  theme,
  gridSettings,
  snapToGrid,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFitToScreen,
  onGridSettingsChange,
  onResetGridSettings,
  onToggleSnapToGrid,
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const gridAreaRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!popoverOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (gridAreaRef.current && !gridAreaRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [popoverOpen]);

  const effectivePatternColor = getEffectiveGridColor(theme, gridSettings.color);
  const effectiveBgColor = getThemeBackground(theme, gridSettings.backgroundColor);
  const hasCustomGrid =
    gridSettings.color !== null ||
    gridSettings.backgroundColor !== null ||
    gridSettings.spacing !== 28 ||
    gridSettings.thickness !== 1.5 ||
    Math.round(gridSettings.opacity * 100) !== 35;

  return (
    <div className="fixed left-3 bottom-3 z-30 flex flex-wrap items-center gap-2">
      {/* Zoom Control Cluster */}
      <div className="flex items-center gap-0.5 rounded-xl bg-white/95 dark:bg-[#141417]/95 backdrop-blur-md border border-slate-200/90 dark:border-zinc-800 shadow-sm px-1.5 py-1">
        <button
          type="button"
          onClick={onZoomOut}
          title="Zoom out (Ctrl/Cmd + -)"
          aria-label="Zoom out"
          className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onResetZoom}
          title="Reset zoom to 100%"
          className="px-2 h-7 rounded-lg text-xs font-mono-tabular font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors min-w-[3.25rem]"
        >
          {Math.round(zoom * 100)}%
        </button>

        <button
          type="button"
          onClick={onZoomIn}
          title="Zoom in (Ctrl/Cmd + +)"
          aria-label="Zoom in"
          className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 mx-1 bg-slate-200 dark:bg-zinc-800" />

        <button
          type="button"
          onClick={onFitToScreen}
          title="Fit content to screen (Ctrl/Cmd + 0)"
          aria-label="Fit to screen"
          className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Grid Style, Snap & Collapsible Background/Grid Settings Popover */}
      <div ref={gridAreaRef} className="relative">
        <div className="flex items-center gap-0.5 rounded-xl bg-white/95 dark:bg-[#141417]/95 backdrop-blur-md border border-slate-200/90 dark:border-zinc-800 shadow-sm px-1.5 py-1">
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
                className={`inline-flex items-center justify-center w-7 h-7 rounded-lg transition-colors ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-800 dark:hover:text-zinc-200'
                }`}
              >
                {opt.icon}
              </button>
            );
          })}

          <div className="w-px h-4 mx-1 bg-slate-200 dark:bg-zinc-800" />

          <button
            type="button"
            onClick={() => setPopoverOpen((v) => !v)}
            title="Background & Grid Settings"
            aria-label="Background and grid settings"
            aria-expanded={popoverOpen}
            className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              popoverOpen || hasCustomGrid
                ? 'bg-blue-50 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Grid</span>
          </button>

          <button
            type="button"
            onClick={onToggleSnapToGrid}
            title={`Snap to grid (${gridSettings.spacing}px spacing)`}
            aria-pressed={snapToGrid}
            className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              snapToGrid
                ? 'bg-blue-600 dark:bg-blue-500 text-white'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Snap</span>
          </button>
        </div>

        {/* Collapsible Background / Grid Settings Popover */}
        {popoverOpen && (
          <div
            role="dialog"
            aria-label="Background and Grid Settings"
            className="absolute left-0 bottom-11 w-72 max-h-[calc(100vh-7rem)] overflow-y-auto studio-scroll rounded-xl bg-white/98 dark:bg-[#141417]/98 backdrop-blur-md border border-slate-200/90 dark:border-zinc-800 shadow-xl p-3.5 space-y-3.5 z-50"
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-zinc-800">
              <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                Background & Grid Settings
              </span>
              <button
                type="button"
                onClick={() => setPopoverOpen(false)}
                aria-label="Close grid settings"
                className="inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Pattern Type */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                Pattern type
              </span>
              <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-zinc-900">
                {GRID_OPTIONS.map((opt) => {
                  const active = gridSettings.style === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onGridSettingsChange({ style: opt.id })}
                      className={`flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-md text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                          : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      {opt.icon}
                      <span className="truncate leading-none">
                        {opt.id === 'dots'
                          ? 'Dots'
                          : opt.id === 'grid'
                            ? 'Grid'
                            : opt.id === 'ruled'
                              ? 'Ruled'
                              : 'Blank'}
                      </span>
                    </button>
                  );
                })}
              </div>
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

            {/* Pattern Size / Thickness */}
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
    </div>
  );
};
