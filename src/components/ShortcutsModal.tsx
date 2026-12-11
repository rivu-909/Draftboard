import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS = [
  {
    title: 'Drawing & Tools',
    items: [
      { keys: ['B'], desc: 'Pen / Brush tool' },
      { keys: ['E'], desc: 'Eraser tool' },
      { keys: ['V'], desc: 'Selection tool' },
      { keys: ['H', 'Space'], desc: 'Pan / Hand tool (or hold Space)' },
      { keys: ['R'], desc: 'Rectangle tool' },
      { keys: ['O'], desc: 'Circle / Ellipse tool' },
      { keys: ['L'], desc: 'Line tool' },
      { keys: ['T'], desc: 'Text tool' },
      { keys: ['[', ']'], desc: 'Decrease / Increase brush or eraser size' },
    ],
  },
  {
    title: 'Edit & Clipboard',
    items: [
      { keys: ['Ctrl/⌘', 'Z'], desc: 'Undo' },
      { keys: ['Ctrl/⌘', 'Shift', 'Z'], desc: 'Redo (or Ctrl/⌘ + Y)' },
      { keys: ['Ctrl/⌘', 'C'], desc: 'Copy selected object(s)' },
      { keys: ['Ctrl/⌘', 'V'], desc: 'Paste object(s), clipboard image, or text' },
      { keys: ['Ctrl/⌘', 'D'], desc: 'Duplicate selected object(s)' },
      { keys: ['Del / Backspace'], desc: 'Delete selected object(s)' },
    ],
  },
  {
    title: 'Canvas, Slides & File',
    items: [
      { keys: ['Ctrl/⌘', '+ / -'], desc: 'Zoom in / Zoom out' },
      { keys: ['Z'], desc: 'Reset zoom to 100% & re-center' },
      { keys: ['Ctrl/⌘', '0'], desc: 'Fit content to screen' },
      { keys: ['Ctrl/⌘', 'Scroll'], desc: 'Zoom centered on cursor' },
      { keys: ['G'], desc: 'Cycle background grid style' },
      { keys: ['Shift', 'T'], desc: 'Toggle White / Black theme' },
      { keys: ['PageUp / PageDown'], desc: 'Previous / Next slide (or Alt + ←/→)' },
      { keys: ['Ctrl/⌘', 'S'], desc: 'Save project (.json)' },
      { keys: ['?'], desc: 'Show keyboard shortcuts' },
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[85vh] overflow-y-auto studio-scroll rounded-2xl bg-white dark:bg-[#141417] border border-slate-200 dark:border-zinc-800 shadow-2xl"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-zinc-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              Keyboard Shortcuts
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Single-key shortcuts automatically pause while typing in text fields.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                {group.title}
              </h3>
              <div className="space-y-1.5">
                {group.items.map((item) => (
                  <div
                    key={item.desc}
                    className="flex items-center justify-between gap-3 py-1 border-b border-slate-100/80 dark:border-zinc-800/60 last:border-0"
                  >
                    <span className="text-xs text-slate-700 dark:text-zinc-300">{item.desc}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="px-1.5 py-0.5 text-[11px] font-mono-tabular font-medium rounded-md bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-zinc-700"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
