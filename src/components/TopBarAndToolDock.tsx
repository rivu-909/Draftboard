import React, { memo, useEffect, useRef, useState } from 'react';
import {
  Circle,
  Download,
  Eraser,
  FileDown,
  FileImage,
  FileJson,
  FileText,
  FolderOpen,
  Hand,
  HelpCircle,
  Home,
  ImagePlus,
  Layers,
  Minus,
  Moon,
  MousePointer2,
  Paintbrush,
  Pen,
  Redo2,
  Save,
  Square,
  Sun,
  Type,
  Undo2,
} from 'lucide-react';
import { ThemeMode, ToolType } from '../types/whiteboard';
import { PWAInstallButton } from './PWAInstallButton';

export type LeftPanelType = 'none' | 'slides' | 'brush';

interface TopBarAndToolDockProps {
  theme: ThemeMode;
  activeTool: ToolType;
  activeLeftPanel: LeftPanelType;
  activeSlideIndex: number;
  slideCount: number;
  canUndo: boolean;
  canRedo: boolean;
  exportIncludeGrid: boolean;
  isExporting: boolean;
  onReturnToDashboard: () => void;
  onToggleSlidesPanel: () => void;
  onToggleBrushPanel: () => void;
  onSelectTool: (tool: ToolType) => void;
  onInsertImageClick: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onSaveProjectJson: () => void;
  onLoadProjectJsonClick: () => void;
  onToggleExportIncludeGrid: () => void;
  onExportPng: () => void;
  onExportJpeg: () => void;
  onExportPdf: () => void;
}

const TOOL_ITEMS: Array<{
  id: ToolType;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
}> = [
  { id: 'select', label: 'Select', shortcut: 'V', icon: <MousePointer2 className="w-4 h-4" /> },
  { id: 'pan', label: 'Pan / Hand', shortcut: 'H', icon: <Hand className="w-4 h-4" /> },
  { id: 'brush', label: 'Pen / Brush', shortcut: 'B', icon: <Pen className="w-4 h-4" /> },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: <Eraser className="w-4 h-4" /> },
  { id: 'rect', label: 'Rectangle', shortcut: 'R', icon: <Square className="w-4 h-4" /> },
  { id: 'ellipse', label: 'Circle / Ellipse', shortcut: 'O', icon: <Circle className="w-4 h-4" /> },
  { id: 'line', label: 'Line', shortcut: 'L', icon: <Minus className="w-4 h-4 -rotate-45" /> },
  { id: 'text', label: 'Text', shortcut: 'T', icon: <Type className="w-4 h-4" /> },
];

export const TopBarAndToolDock: React.FC<TopBarAndToolDockProps> = memo(({
  theme,
  activeTool,
  activeLeftPanel,
  activeSlideIndex,
  slideCount,
  canUndo,
  canRedo,
  exportIncludeGrid,
  isExporting,
  onReturnToDashboard,
  onToggleSlidesPanel,
  onToggleBrushPanel,
  onSelectTool,
  onInsertImageClick,
  onUndo,
  onRedo,
  onToggleTheme,
  onOpenShortcuts,
  onSaveProjectJson,
  onLoadProjectJsonClick,
  onToggleExportIncludeGrid,
  onExportPng,
  onExportJpeg,
  onExportPdf,
}) => {
  const [openMenu, setOpenMenu] = useState<'project' | 'export' | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [openMenu]);

  return (
    <header className="pointer-events-none fixed inset-x-0 top-3 z-30 px-3 flex items-center justify-between gap-3">
      {/* Left Cluster: Home, Slides, Pen & Brush Settings, Undo/Redo */}
      <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl bg-white/95 dark:bg-[#141417]/95 backdrop-blur-md border border-slate-200/90 dark:border-zinc-800 shadow-sm px-2 py-1.5">
        <button
          type="button"
          onClick={onReturnToDashboard}
          title="Back to Dashboard"
          aria-label="Back to Dashboard"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
        >
          <Home className="w-4 h-4" />
        </button>

        <div className="flex items-center pl-1.5 border-l border-slate-200/80 dark:border-zinc-800">
          <button
            type="button"
            onClick={onToggleSlidesPanel}
            title="Slides & background settings"
            aria-pressed={activeLeftPanel === 'slides'}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeLeftPanel === 'slides'
                ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400'
                : 'text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="font-mono-tabular">
              {activeSlideIndex + 1}/{slideCount}
            </span>
          </button>
        </div>

        <div className="flex items-center pl-1.5 border-l border-slate-200/80 dark:border-zinc-800">
          <button
            type="button"
            onClick={onToggleBrushPanel}
            title="Pen & Brush / tool settings"
            aria-pressed={activeLeftPanel === 'brush'}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeLeftPanel === 'brush'
                ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400'
                : 'text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Paintbrush className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Pen &amp; Brush</span>
          </button>
        </div>

        <div className="flex items-center gap-0.5 pl-1 border-l border-slate-200/80 dark:border-zinc-800">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl/Cmd + Z)"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl/Cmd + Shift + Z)"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Center Floating Main Tool Dock */}
      <nav
        aria-label="Drawing tools"
        className="pointer-events-auto flex items-center gap-0.5 rounded-xl bg-white/95 dark:bg-[#141417]/95 backdrop-blur-md border border-slate-200/90 dark:border-zinc-800 shadow-md px-1.5 py-1.5 overflow-x-auto max-w-[calc(100vw-24rem)] sm:max-w-none"
      >
        {TOOL_ITEMS.map((item) => {
          const active = activeTool === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTool(item.id)}
              title={`${item.label} (${item.shortcut})`}
              aria-label={`${item.label} (${item.shortcut})`}
              aria-pressed={active}
              className={`group relative inline-flex items-center justify-center w-9 h-9 rounded-lg transition-colors shrink-0 ${
                active
                  ? 'bg-blue-600 dark:bg-blue-500 text-white shadow-xs'
                  : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.icon}
              <span
                className={`absolute bottom-0.5 right-1 text-[9px] font-mono-tabular leading-none ${
                  active ? 'text-blue-100' : 'text-slate-400 dark:text-zinc-500'
                }`}
              >
                {item.shortcut}
              </span>
            </button>
          );
        })}

        <div className="w-px h-5 mx-1 bg-slate-200 dark:bg-zinc-800 shrink-0" />

        <button
          type="button"
          onClick={onInsertImageClick}
          title="Insert image (or drag & drop / Ctrl+V paste)"
          aria-label="Insert image"
          className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0"
        >
          <ImagePlus className="w-4 h-4" />
        </button>
      </nav>

      {/* Right Cluster: Install App, Theme, Shortcuts, Project Save/Load, Export */}
      <div
        ref={menuContainerRef}
        className="pointer-events-auto relative flex items-center gap-1 rounded-xl bg-white/95 dark:bg-[#141417]/95 backdrop-blur-md border border-slate-200/90 dark:border-zinc-800 shadow-sm px-2 py-1.5"
      >
        <PWAInstallButton />

        <button
          type="button"
          onClick={onToggleTheme}
          title={`Switch to ${theme === 'light' ? 'Black' : 'White'} theme (Shift + T)`}
          aria-label="Toggle theme"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white transition-colors"
        >
          {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Keyboard shortcuts (?)"
          aria-label="Keyboard shortcuts"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white transition-colors"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        {/* Project JSON menu */}
        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'project' ? null : 'project')}
          title="Save or load project (.json)"
          className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            openMenu === 'project'
              ? 'bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white'
              : 'text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800'
          }`}
        >
          <Save className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Project</span>
        </button>

        {/* Primary Export Button */}
        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'export' ? null : 'export')}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export</span>
        </button>

        {/* Project Dropdown */}
        {openMenu === 'project' && (
          <div className="absolute right-0 top-12 w-56 rounded-xl bg-white dark:bg-[#141417] border border-slate-200 dark:border-zinc-800 shadow-xl p-1.5 z-50">
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onSaveProjectJson();
              }}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <span className="flex items-center gap-2">
                <FileJson className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Save Project (.json)
              </span>
              <span className="text-[10px] font-mono-tabular text-slate-400 dark:text-zinc-500">
                ⌘S
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onLoadProjectJsonClick();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />
              Load Project (.json)
            </button>
          </div>
        )}

        {/* Export Dropdown */}
        {openMenu === 'export' && (
          <div className="absolute right-0 top-12 w-64 rounded-xl bg-white dark:bg-[#141417] border border-slate-200 dark:border-zinc-800 shadow-xl p-2 z-50 space-y-1.5">
            <div className="px-2 py-1 text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
              Export Options
            </div>
            <label className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-zinc-800/70 cursor-pointer">
              <span className="text-xs text-slate-700 dark:text-zinc-300">
                Include grid background
              </span>
              <input
                type="checkbox"
                checked={exportIncludeGrid}
                onChange={onToggleExportIncludeGrid}
                className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
              />
            </label>

            <div className="border-t border-slate-100 dark:border-zinc-800 pt-1 space-y-0.5">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => {
                  setOpenMenu(null);
                  onExportPng();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-50 transition-colors"
              >
                <FileImage className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Current Slide as PNG
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => {
                  setOpenMenu(null);
                  onExportJpeg();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-50 transition-colors"
              >
                <FileDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Current Slide as JPEG
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => {
                  setOpenMenu(null);
                  onExportPdf();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-50 transition-colors"
              >
                <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                <span>
                  All Slides as PDF ({slideCount} {slideCount === 1 ? 'page' : 'pages'})
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
  );
});
