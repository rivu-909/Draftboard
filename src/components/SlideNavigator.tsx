import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  GripVertical,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { GridSettings, Slide, ThemeMode } from '../types/whiteboard';
import { renderWhiteboardScene } from '../utils/canvasRenderer';
import { getCombinedBounds } from '../utils/geometry';

interface SlideThumbnailProps {
  slide: Slide;
  theme: ThemeMode;
  gridSettings: GridSettings;
}

const SlideThumbnail: React.FC<SlideThumbnailProps> = ({ slide, theme, gridSettings }) => {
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
};

interface SlideNavigatorProps {
  isOpen: boolean;
  slides: Slide[];
  activeSlideId: string;
  theme: ThemeMode;
  gridSettings: GridSettings;
  onClose: () => void;
  onSelectSlide: (id: string) => void;
  onAddSlide: () => void;
  onDuplicateSlide: (id: string) => void;
  onDeleteSlide: (id: string) => void;
  onReorderSlides: (fromIndex: number, toIndex: number) => void;
  onRenameSlide: (id: string, name: string) => void;
}

export const SlideNavigator: React.FC<SlideNavigatorProps> = ({
  isOpen,
  slides,
  activeSlideId,
  theme,
  gridSettings,
  onClose,
  onSelectSlide,
  onAddSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onReorderSlides,
  onRenameSlide,
}) => {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  if (!isOpen) return null;

  const commitRename = () => {
    if (editingId && editingName.trim()) {
      onRenameSlide(editingId, editingName.trim());
    }
    setEditingId(null);
  };

  return (
    <aside
      aria-label="Slide navigator"
      className="fixed left-3 top-16 bottom-16 z-30 w-56 flex flex-col rounded-xl bg-white/95 dark:bg-[#141417]/95 backdrop-blur-md border border-slate-200/90 dark:border-zinc-800 shadow-lg overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-slate-200/80 dark:border-zinc-800">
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
      <div className="flex-1 overflow-y-auto studio-scroll p-2.5 space-y-2.5">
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

                {/* Slide index number overlay */}
                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono-tabular font-semibold bg-white/90 dark:bg-zinc-900/90 text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-zinc-700/80">
                  {idx + 1}
                </span>

                {/* Drag handle indicator */}
                <span
                  title="Drag to reorder"
                  className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded bg-white/85 dark:bg-zinc-900/85 text-slate-500 dark:text-zinc-400 cursor-grab"
                >
                  <GripVertical className="w-3 h-3" />
                </span>
              </div>

              {/* Footer row: slide name + actions */}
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

      {/* Add slide CTA */}
      <div className="p-2.5 border-t border-slate-200/80 dark:border-zinc-800">
        <button
          type="button"
          onClick={onAddSlide}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium bg-slate-100 dark:bg-zinc-800/90 text-slate-800 dark:text-zinc-100 hover:bg-slate-200/80 dark:hover:bg-zinc-700 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Slide
        </button>
      </div>
    </aside>
  );
};
