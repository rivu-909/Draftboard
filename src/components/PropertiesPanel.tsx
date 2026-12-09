import React, { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  Copy,
  Hand,
  PenTool,
  Plus,
  Slash,
  Trash2,
  X,
} from 'lucide-react';
import {
  BrushSettings,
  CanvasObject,
  DEFAULT_DARK_INK,
  DEFAULT_LIGHT_INK,
  EraserSettings,
  QUICK_PALETTE_COLORS,
  ShapeSettings,
  TextSettings,
  ThemeMode,
  ToolType,
} from '../types/whiteboard';

interface PropertiesPanelProps {
  slidesPanelOpen: boolean;
  theme: ThemeMode;
  activeTool: ToolType;
  selectedObjects: CanvasObject[];
  brushSettings: BrushSettings;
  eraserSettings: EraserSettings;
  shapeSettings: ShapeSettings;
  textSettings: TextSettings;
  favoriteColors: string[];
  onBrushChange: (patch: Partial<BrushSettings>) => void;
  onEraserChange: (patch: Partial<EraserSettings>) => void;
  onShapeChange: (patch: Partial<ShapeSettings>) => void;
  onTextChange: (patch: Partial<TextSettings>) => void;
  onUpdateSelected: (updater: (obj: CanvasObject) => CanvasObject) => void;
  onAddFavoriteColor: (color: string) => void;
  onRemoveFavoriteColor: (color: string) => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
}

interface NumericSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  onChange: (val: number) => void;
}

const NumericSlider: React.FC<NumericSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}) => {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">{label}</label>
        <div className="flex items-center gap-0.5 rounded-md border border-slate-200 dark:border-zinc-700/80 bg-slate-50 dark:bg-zinc-900 px-1.5 py-0.5">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={Math.round(value)}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              if (!Number.isNaN(parsed)) {
                onChange(Math.max(min, Math.min(max, parsed)));
              }
            }}
            className="w-10 bg-transparent text-right text-xs font-mono-tabular font-medium text-slate-800 dark:text-zinc-100 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
          <span className="text-[11px] font-mono-tabular text-slate-400 dark:text-zinc-500">
            {unit}
          </span>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="studio-slider w-full bg-slate-200 dark:bg-zinc-700"
      />
    </div>
  );
};

interface ColorSectionProps {
  label: string;
  color: string;
  allowTransparent?: boolean;
  favoriteColors: string[];
  onSelectColor: (hex: string) => void;
  onAddFavorite: (hex: string) => void;
  onRemoveFavorite: (hex: string) => void;
}

const ColorSection: React.FC<ColorSectionProps> = ({
  label,
  color,
  allowTransparent = false,
  favoriteColors,
  onSelectColor,
  onAddFavorite,
  onRemoveFavorite,
}) => {
  const isTransparent = color === 'transparent';
  const pickerHex = isTransparent ? '#2563eb' : color;
  const isAlreadyFav =
    !isTransparent && favoriteColors.some((c) => c.toLowerCase() === color.toLowerCase());

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">{label}</span>
        <div className="flex items-center gap-1.5">
          {allowTransparent && (
            <button
              type="button"
              onClick={() => onSelectColor('transparent')}
              title="No fill (transparent)"
              className={`inline-flex items-center justify-center w-6 h-6 rounded-md border transition-colors ${
                isTransparent
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400'
                  : 'border-slate-200 dark:border-zinc-700 text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
              }`}
            >
              <Slash className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Full spectrum native color picker */}
          <label
            title="Pick custom color"
            className="relative inline-flex items-center justify-center w-6 h-6 rounded-md border border-slate-300 dark:border-zinc-600 overflow-hidden cursor-pointer shrink-0"
            style={{
              backgroundColor: isTransparent ? 'transparent' : pickerHex,
              backgroundImage: isTransparent
                ? 'linear-gradient(45deg, #cbd5e1 25%, transparent 25%, transparent 75%, #cbd5e1 75%, #cbd5e1), linear-gradient(45deg, #cbd5e1 25%, transparent 25%, transparent 75%, #cbd5e1 75%, #cbd5e1)'
                : undefined,
              backgroundSize: '8px 8px',
              backgroundPosition: '0 0, 4px 4px',
            }}
          >
            <input
              type="color"
              value={pickerHex}
              onChange={(e) => onSelectColor(e.target.value)}
              className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
            />
          </label>

          {/* Hex readout */}
          <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-zinc-400 w-14 text-right truncate">
            {isTransparent ? 'None' : color.toUpperCase()}
          </span>
        </div>
      </div>

      {/* Curated quick swatches */}
      <div className="grid grid-cols-5 gap-1.5">
        {QUICK_PALETTE_COLORS.map((swatch) => {
          const active = !isTransparent && color.toLowerCase() === swatch.toLowerCase();
          return (
            <button
              key={swatch}
              type="button"
              onClick={() => onSelectColor(swatch)}
              title={swatch}
              className={`h-6 rounded-md border transition-transform hover:scale-105 ${
                active
                  ? 'ring-2 ring-blue-500 ring-offset-1 dark:ring-offset-zinc-900 border-transparent'
                  : 'border-slate-300/80 dark:border-zinc-700'
              }`}
              style={{ backgroundColor: swatch }}
            />
          );
        })}
      </div>

      {/* Favorite Colors Palette */}
      <div className="pt-1.5 border-t border-slate-100 dark:border-zinc-800/80 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            Favorite colors
          </span>
          {!isTransparent && (
            <button
              type="button"
              onClick={() => onAddFavorite(color)}
              disabled={isAlreadyFav}
              title={isAlreadyFav ? 'Color already saved' : 'Save current color to favorites'}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 disabled:opacity-40 transition-colors"
            >
              <Plus className="w-3 h-3" />
              Save
            </button>
          )}
        </div>

        {favoriteColors.length === 0 ? (
          <p className="text-[11px] text-slate-400 dark:text-zinc-500">
            Save swatches for quick reuse.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {favoriteColors.map((fav) => {
              const active = !isTransparent && color.toLowerCase() === fav.toLowerCase();
              return (
                <div key={fav} className="group relative">
                  <button
                    type="button"
                    onClick={() => onSelectColor(fav)}
                    title={`Apply ${fav}`}
                    className={`w-6 h-6 rounded-md border transition-transform hover:scale-105 ${
                      active
                        ? 'ring-2 ring-blue-500 ring-offset-1 dark:ring-offset-zinc-900 border-transparent'
                        : 'border-slate-300/80 dark:border-zinc-700'
                    }`}
                    style={{ backgroundColor: fav }}
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveFavorite(fav);
                    }}
                    title="Remove favorite"
                    className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-slate-800 dark:bg-zinc-200 text-white dark:text-zinc-900 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity shadow-sm"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

interface ToggleRowProps {
  icon: React.ReactNode;
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({
  icon,
  label,
  description,
  checked,
  onToggle,
}) => (
  <button
    type="button"
    onClick={onToggle}
    aria-pressed={checked}
    className="w-full flex items-center justify-between gap-2.5 py-1.5 px-2 -mx-2 rounded-lg hover:bg-slate-100/80 dark:hover:bg-zinc-800/70 transition-colors text-left"
  >
    <div className="flex items-start gap-2 min-w-0">
      <span className="mt-0.5 text-slate-500 dark:text-zinc-400 shrink-0">{icon}</span>
      <div className="min-w-0">
        <div className="text-xs font-medium text-slate-800 dark:text-zinc-200 leading-tight">
          {label}
        </div>
        <div className="text-[11px] text-slate-500 dark:text-zinc-400 leading-tight mt-0.5">
          {description}
        </div>
      </div>
    </div>
    <span
      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
        checked ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-300 dark:bg-zinc-700'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
          checked ? 'translate-x-4.5' : 'translate-x-0.5'
        }`}
      />
    </span>
  </button>
);

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
  slidesPanelOpen,
  theme,
  activeTool,
  selectedObjects,
  brushSettings,
  eraserSettings,
  shapeSettings,
  textSettings,
  favoriteColors,
  onBrushChange,
  onEraserChange,
  onShapeChange,
  onTextChange,
  onUpdateSelected,
  onAddFavoriteColor,
  onRemoveFavoriteColor,
  onDuplicateSelected,
  onDeleteSelected,
  onBringToFront,
  onSendToBack,
}) => {
  const [isMinimized, setIsMinimized] = useState(false);

  const isDefaultInk = (hex: string) =>
    hex.toLowerCase() === DEFAULT_LIGHT_INK || hex.toLowerCase() === DEFAULT_DARK_INK;

  // Determine which contextual panel to show
  const singleSelected = selectedObjects.length === 1 ? selectedObjects[0] : null;
  const hasSelection = selectedObjects.length > 0;

  let panelMode:
    | 'brush'
    | 'eraser'
    | 'shape-tool'
    | 'text-tool'
    | 'selected-rect'
    | 'selected-ellipse'
    | 'selected-line'
    | 'selected-text'
    | 'selected-stroke'
    | 'selected-image'
    | 'selected-multi'
    | null = null;

  if (activeTool === 'brush') {
    panelMode = 'brush';
  } else if (activeTool === 'eraser') {
    panelMode = 'eraser';
  } else if (activeTool === 'rect' || activeTool === 'ellipse' || activeTool === 'line') {
    panelMode = 'shape-tool';
  } else if (activeTool === 'text') {
    panelMode = 'text-tool';
  } else if (activeTool === 'select' && hasSelection) {
    if (singleSelected) {
      if (singleSelected.type === 'rect') panelMode = 'selected-rect';
      else if (singleSelected.type === 'ellipse') panelMode = 'selected-ellipse';
      else if (singleSelected.type === 'line') panelMode = 'selected-line';
      else if (singleSelected.type === 'text') panelMode = 'selected-text';
      else if (singleSelected.type === 'stroke') panelMode = 'selected-stroke';
      else if (singleSelected.type === 'image') panelMode = 'selected-image';
    } else {
      panelMode = 'selected-multi';
    }
  }

  if (!panelMode) return null;

  const panelTitle: Record<NonNullable<typeof panelMode>, string> = {
    brush: 'Pen & Brush',
    eraser: 'Eraser',
    'shape-tool':
      activeTool === 'rect'
        ? 'Rectangle'
        : activeTool === 'ellipse'
          ? 'Circle / Ellipse'
          : 'Line',
    'text-tool': 'Text',
    'selected-rect': 'Rectangle Properties',
    'selected-ellipse': 'Ellipse Properties',
    'selected-line': 'Line Properties',
    'selected-text': 'Text Properties',
    'selected-stroke': 'Stroke Properties',
    'selected-image': 'Image Properties',
    'selected-multi': `${selectedObjects.length} Objects Selected`,
  };

  return (
    <aside
      aria-label="Tool properties"
      data-properties-panel="true"
      className={`fixed top-16 z-20 rounded-xl bg-white/95 dark:bg-[#141417]/95 backdrop-blur-md border border-slate-200/90 dark:border-zinc-800 shadow-lg transition-[left,width] duration-150 ${
        isMinimized
          ? 'w-auto px-3 py-2'
          : 'w-64 max-h-[calc(100vh-8.5rem)] overflow-y-auto studio-scroll p-3.5 space-y-3.5'
      } ${slidesPanelOpen ? 'left-[15.25rem]' : 'left-3'}`}
    >
      <div
        className={`flex items-center justify-between gap-2 ${
          isMinimized ? '' : 'pb-2 border-b border-slate-100 dark:border-zinc-800/80'
        }`}
      >
        <button
          type="button"
          onClick={() => setIsMinimized((prev) => !prev)}
          title={isMinimized ? 'Expand properties panel' : 'Minimize properties panel'}
          aria-expanded={!isMinimized}
          className="flex items-center gap-2 min-w-0 text-left group"
        >
          <h2 className="text-xs font-semibold text-slate-900 dark:text-zinc-100 whitespace-nowrap truncate">
            {panelTitle[panelMode]}
          </h2>
          {panelMode === 'brush' && (
            <span
              className="inline-block rounded-full border border-slate-300/70 dark:border-zinc-600 shrink-0"
              style={{
                width: `${Math.max(6, Math.min(18, brushSettings.size * 0.42))}px`,
                height: `${Math.max(6, Math.min(18, brushSettings.size * 0.42))}px`,
                backgroundColor: brushSettings.adaptiveColor
                  ? theme === 'dark'
                    ? DEFAULT_DARK_INK
                    : DEFAULT_LIGHT_INK
                  : brushSettings.color,
                opacity: brushSettings.opacity,
              }}
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => setIsMinimized((prev) => !prev)}
          title={isMinimized ? 'Expand properties panel' : 'Minimize properties panel'}
          aria-label={isMinimized ? 'Expand properties panel' : 'Minimize properties panel'}
          className="inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-zinc-100 transition-colors shrink-0"
        >
          {isMinimized ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
      </div>

      {!isMinimized && (
        <>

      {/* BRUSH PANEL */}
      {panelMode === 'brush' && (
        <>
          <NumericSlider
            label="Brush size"
            value={brushSettings.size}
            min={1}
            max={100}
            unit="px"
            onChange={(size) => onBrushChange({ size })}
          />
          <NumericSlider
            label="Opacity"
            value={Math.round(brushSettings.opacity * 100)}
            min={0}
            max={100}
            unit="%"
            onChange={(pct) => onBrushChange({ opacity: pct / 100 })}
          />
          <NumericSlider
            label="Flow"
            value={Math.round(brushSettings.flow * 100)}
            min={1}
            max={100}
            unit="%"
            onChange={(pct) => onBrushChange({ flow: pct / 100 })}
          />
          <ColorSection
            label="Color"
            color={
              brushSettings.adaptiveColor
                ? theme === 'dark'
                  ? DEFAULT_DARK_INK
                  : DEFAULT_LIGHT_INK
                : brushSettings.color
            }
            favoriteColors={favoriteColors}
            onSelectColor={(hex) =>
              onBrushChange({ color: hex, adaptiveColor: isDefaultInk(hex) })
            }
            onAddFavorite={onAddFavoriteColor}
            onRemoveFavorite={onRemoveFavoriteColor}
          />
          <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80 space-y-1">
            <ToggleRow
              icon={<PenTool className="w-3.5 h-3.5" />}
              label="Stylus pressure"
              description="Vary width with pen force"
              checked={brushSettings.pressureEnabled}
              onToggle={() =>
                onBrushChange({ pressureEnabled: !brushSettings.pressureEnabled })
              }
            />
            <ToggleRow
              icon={<Hand className="w-3.5 h-3.5" />}
              label="Pen-only / Palm reject"
              description="Touch pans; only stylus draws"
              checked={brushSettings.palmRejection}
              onToggle={() => onBrushChange({ palmRejection: !brushSettings.palmRejection })}
            />
          </div>
        </>
      )}

      {/* ERASER PANEL */}
      {panelMode === 'eraser' && (
        <>
          <NumericSlider
            label="Eraser size"
            value={eraserSettings.size}
            min={4}
            max={120}
            unit="px"
            onChange={(size) => onEraserChange({ size })}
          />
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
            Drag over freehand strokes to erase smoothly, or touch shapes, text, and images to
            remove them.
          </p>
          <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80">
            <ToggleRow
              icon={<Hand className="w-3.5 h-3.5" />}
              label="Pen-only / Palm reject"
              description="Touch pans; only stylus erases"
              checked={brushSettings.palmRejection}
              onToggle={() => onBrushChange({ palmRejection: !brushSettings.palmRejection })}
            />
          </div>
        </>
      )}

      {/* SHAPE TOOL CREATION PANEL */}
      {panelMode === 'shape-tool' && (
        <>
          <NumericSlider
            label="Stroke thickness"
            value={shapeSettings.strokeWidth}
            min={1}
            max={40}
            unit="px"
            onChange={(strokeWidth) => onShapeChange({ strokeWidth })}
          />
          <NumericSlider
            label="Opacity"
            value={Math.round(shapeSettings.opacity * 100)}
            min={0}
            max={100}
            unit="%"
            onChange={(pct) => onShapeChange({ opacity: pct / 100 })}
          />
          {activeTool === 'rect' && (
            <NumericSlider
              label="Corner radius"
              value={shapeSettings.cornerRadius}
              min={0}
              max={100}
              unit="px"
              onChange={(cornerRadius) => onShapeChange({ cornerRadius })}
            />
          )}
          <ColorSection
            label="Stroke color"
            color={
              shapeSettings.adaptiveStroke
                ? theme === 'dark'
                  ? DEFAULT_DARK_INK
                  : DEFAULT_LIGHT_INK
                : shapeSettings.strokeColor
            }
            favoriteColors={favoriteColors}
            onSelectColor={(hex) =>
              onShapeChange({ strokeColor: hex, adaptiveStroke: isDefaultInk(hex) })
            }
            onAddFavorite={onAddFavoriteColor}
            onRemoveFavorite={onRemoveFavoriteColor}
          />
          {activeTool !== 'line' && (
            <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80">
              <ColorSection
                label="Fill color"
                color={shapeSettings.fillColor}
                allowTransparent
                favoriteColors={favoriteColors}
                onSelectColor={(hex) => onShapeChange({ fillColor: hex })}
                onAddFavorite={onAddFavoriteColor}
                onRemoveFavorite={onRemoveFavoriteColor}
              />
            </div>
          )}
          <p className="text-[11px] text-slate-400 dark:text-zinc-500">
            Hold Shift while dragging to lock proportions or 45° angles.
          </p>
        </>
      )}

      {/* TEXT TOOL PANEL */}
      {panelMode === 'text-tool' && (
        <>
          <NumericSlider
            label="Font size"
            value={textSettings.fontSize}
            min={12}
            max={120}
            unit="px"
            onChange={(fontSize) => onTextChange({ fontSize })}
          />
          <NumericSlider
            label="Opacity"
            value={Math.round(textSettings.opacity * 100)}
            min={0}
            max={100}
            unit="%"
            onChange={(pct) => onTextChange({ opacity: pct / 100 })}
          />
          <ColorSection
            label="Text color"
            color={
              textSettings.adaptiveColor
                ? theme === 'dark'
                  ? DEFAULT_DARK_INK
                  : DEFAULT_LIGHT_INK
                : textSettings.color
            }
            favoriteColors={favoriteColors}
            onSelectColor={(hex) =>
              onTextChange({ color: hex, adaptiveColor: isDefaultInk(hex) })
            }
            onAddFavorite={onAddFavoriteColor}
            onRemoveFavorite={onRemoveFavoriteColor}
          />
          <p className="text-[11px] text-slate-400 dark:text-zinc-500">
            Click anywhere on the canvas to place text. Double-click existing text to edit.
          </p>
        </>
      )}

      {/* SELECTED RECTANGLE / ELLIPSE / LINE */}
      {(panelMode === 'selected-rect' ||
        panelMode === 'selected-ellipse' ||
        panelMode === 'selected-line') &&
        singleSelected &&
        (singleSelected.type === 'rect' ||
          singleSelected.type === 'ellipse' ||
          singleSelected.type === 'line') && (
          <>
            <NumericSlider
              label="Stroke thickness"
              value={singleSelected.strokeWidth}
              min={1}
              max={40}
              unit="px"
              onChange={(strokeWidth) =>
                onUpdateSelected((obj) =>
                  obj.type === 'rect' || obj.type === 'ellipse' || obj.type === 'line'
                    ? { ...obj, strokeWidth }
                    : obj
                )
              }
            />
            <NumericSlider
              label="Opacity"
              value={Math.round(singleSelected.opacity * 100)}
              min={0}
              max={100}
              unit="%"
              onChange={(pct) => onUpdateSelected((obj) => ({ ...obj, opacity: pct / 100 }))}
            />
            {singleSelected.type === 'rect' && (
              <NumericSlider
                label="Corner radius"
                value={singleSelected.cornerRadius}
                min={0}
                max={100}
                unit="px"
                onChange={(cornerRadius) =>
                  onUpdateSelected((obj) =>
                    obj.type === 'rect' ? { ...obj, cornerRadius } : obj
                  )
                }
              />
            )}
            <ColorSection
              label="Stroke color"
              color={
                singleSelected.adaptiveStroke
                  ? theme === 'dark'
                    ? DEFAULT_DARK_INK
                    : DEFAULT_LIGHT_INK
                  : singleSelected.strokeColor
              }
              favoriteColors={favoriteColors}
              onSelectColor={(hex) =>
                onUpdateSelected((obj) =>
                  obj.type === 'rect' || obj.type === 'ellipse' || obj.type === 'line'
                    ? { ...obj, strokeColor: hex, adaptiveStroke: isDefaultInk(hex) }
                    : obj
                )
              }
              onAddFavorite={onAddFavoriteColor}
              onRemoveFavorite={onRemoveFavoriteColor}
            />
            {(singleSelected.type === 'rect' || singleSelected.type === 'ellipse') && (
              <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80">
                <ColorSection
                  label="Fill color"
                  color={singleSelected.fillColor}
                  allowTransparent
                  favoriteColors={favoriteColors}
                  onSelectColor={(hex) =>
                    onUpdateSelected((obj) =>
                      obj.type === 'rect' || obj.type === 'ellipse'
                        ? { ...obj, fillColor: hex }
                        : obj
                    )
                  }
                  onAddFavorite={onAddFavoriteColor}
                  onRemoveFavorite={onRemoveFavoriteColor}
                />
              </div>
            )}
          </>
        )}

      {/* SELECTED TEXT */}
      {panelMode === 'selected-text' && singleSelected && singleSelected.type === 'text' && (
        <>
          <NumericSlider
            label="Font size"
            value={singleSelected.fontSize}
            min={12}
            max={120}
            unit="px"
            onChange={(fontSize) =>
              onUpdateSelected((obj) => (obj.type === 'text' ? { ...obj, fontSize } : obj))
            }
          />
          <NumericSlider
            label="Opacity"
            value={Math.round(singleSelected.opacity * 100)}
            min={0}
            max={100}
            unit="%"
            onChange={(pct) => onUpdateSelected((obj) => ({ ...obj, opacity: pct / 100 }))}
          />
          <ColorSection
            label="Text color"
            color={
              singleSelected.adaptiveColor
                ? theme === 'dark'
                  ? DEFAULT_DARK_INK
                  : DEFAULT_LIGHT_INK
                : singleSelected.color
            }
            favoriteColors={favoriteColors}
            onSelectColor={(hex) =>
              onUpdateSelected((obj) =>
                obj.type === 'text'
                  ? { ...obj, color: hex, adaptiveColor: isDefaultInk(hex) }
                  : obj
              )
            }
            onAddFavorite={onAddFavoriteColor}
            onRemoveFavorite={onRemoveFavoriteColor}
          />
        </>
      )}

      {/* SELECTED STROKE */}
      {panelMode === 'selected-stroke' && singleSelected && singleSelected.type === 'stroke' && (
        <>
          <NumericSlider
            label="Stroke size"
            value={singleSelected.size}
            min={1}
            max={100}
            unit="px"
            onChange={(size) =>
              onUpdateSelected((obj) => (obj.type === 'stroke' ? { ...obj, size } : obj))
            }
          />
          <NumericSlider
            label="Opacity"
            value={Math.round(singleSelected.opacity * 100)}
            min={0}
            max={100}
            unit="%"
            onChange={(pct) => onUpdateSelected((obj) => ({ ...obj, opacity: pct / 100 }))}
          />
          <ColorSection
            label="Stroke color"
            color={
              singleSelected.adaptiveColor
                ? theme === 'dark'
                  ? DEFAULT_DARK_INK
                  : DEFAULT_LIGHT_INK
                : singleSelected.color
            }
            favoriteColors={favoriteColors}
            onSelectColor={(hex) =>
              onUpdateSelected((obj) =>
                obj.type === 'stroke'
                  ? { ...obj, color: hex, adaptiveColor: isDefaultInk(hex) }
                  : obj
              )
            }
            onAddFavorite={onAddFavoriteColor}
            onRemoveFavorite={onRemoveFavoriteColor}
          />
        </>
      )}

      {/* SELECTED IMAGE OR MULTI-SELECT */}
      {(panelMode === 'selected-image' || panelMode === 'selected-multi') && (
        <NumericSlider
          label="Opacity"
          value={Math.round((selectedObjects[0]?.opacity ?? 1) * 100)}
          min={0}
          max={100}
          unit="%"
          onChange={(pct) => onUpdateSelected((obj) => ({ ...obj, opacity: pct / 100 }))}
        />
      )}

      {/* SELECTION ACTIONS FOOTER */}
      {activeTool === 'select' && hasSelection && (
        <div className="pt-2.5 border-t border-slate-100 dark:border-zinc-800/80 grid grid-cols-4 gap-1">
          <button
            type="button"
            onClick={onBringToFront}
            title="Bring to front"
            className="inline-flex items-center justify-center h-8 rounded-md border border-slate-200 dark:border-zinc-700/80 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <ArrowUpToLine className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onSendToBack}
            title="Send to back"
            className="inline-flex items-center justify-center h-8 rounded-md border border-slate-200 dark:border-zinc-700/80 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDuplicateSelected}
            title="Duplicate (Ctrl/Cmd + D)"
            className="inline-flex items-center justify-center h-8 rounded-md border border-slate-200 dark:border-zinc-700/80 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDeleteSelected}
            title="Delete (Del / Backspace)"
            className="inline-flex items-center justify-center h-8 rounded-md border border-red-200/80 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
        </>
      )}
    </aside>
  );
};
