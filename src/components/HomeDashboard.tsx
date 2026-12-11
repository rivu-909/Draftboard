import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileUp,
  FolderOpen,
  Layers,
  Moon,
  MoreHorizontal,
  Pencil,
  Plus,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  ProjectTag,
  TAG_ACCENT_COLORS,
  ThemeMode,
  WhiteboardProject,
} from '../types/whiteboard';
import { PWAInstallButton } from './PWAInstallButton';

interface HomeDashboardProps {
  projects: WhiteboardProject[];
  tags: ProjectTag[];
  activeTagFilter: string; // 'all' | 'untagged' | tagId
  theme: ThemeMode;
  onSelectTagFilter: (filter: string) => void;
  onToggleTheme: () => void;
  onCreateProject: (preAssignedTagId?: string) => void;
  onOpenProject: (project: WhiteboardProject) => void;
  onImportProjectJson: (file: File) => void;
  onRenameProject: (projectId: string, name: string) => void;
  onUpdateProjectTags: (projectId: string, tagIds: string[]) => void;
  onDuplicateProject: (project: WhiteboardProject) => void;
  onDeleteProject: (projectId: string) => void;
  onCreateTag: (name: string, color: string) => Promise<ProjectTag | null>;
  onUpdateTag: (tag: ProjectTag) => void;
  onDeleteTag: (tagId: string) => void;
}

function formatRelativeTime(isoDate: string): string {
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return 'Recently';
  const now = Date.now();
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));

  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return diffMin === 1 ? '1 min ago' : `${diffMin} mins ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return diffHr === 1 ? '1 hour ago' : `${diffHr} hours ago`;

  const date = new Date(ts);
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return 'Yesterday';
  }

  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays} days ago`;

  const sameYear = date.getFullYear() === today.getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  projects,
  tags,
  activeTagFilter,
  theme,
  onSelectTagFilter,
  onToggleTheme,
  onCreateProject,
  onOpenProject,
  onImportProjectJson,
  onRenameProject,
  onUpdateProjectTags,
  onDuplicateProject,
  onDeleteProject,
  onCreateTag,
  onUpdateTag,
  onDeleteTag,
}) => {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  const [openMenuProjectId, setOpenMenuProjectId] = useState<string | null>(null);
  const [renamingProjectId, setRenamingProjectId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Modals
  const [manageTagsOpen, setManageTagsOpen] = useState(false);
  const [editingTagsProjectId, setEditingTagsProjectId] = useState<string | null>(null);
  const [deleteTargetProject, setDeleteTargetProject] = useState<WhiteboardProject | null>(null);

  // Manage Tags modal state
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(TAG_ACCENT_COLORS[0]);
  const [editingTagRowId, setEditingTagRowId] = useState<string | null>(null);
  const [editingTagRowName, setEditingTagRowName] = useState('');

  // Edit Project Tags modal quick-create state
  const [quickTagName, setQuickTagName] = useState('');
  const [quickTagColor, setQuickTagColor] = useState(TAG_ACCENT_COLORS[0]);

  const tagMap = useMemo(() => {
    const map = new Map<string, ProjectTag>();
    for (const t of tags) map.set(t.id, t);
    return map;
  }, [tags]);

  // Count per tag + untagged count
  const { untaggedCount, tagCounts } = useMemo(() => {
    const counts = new Map<string, number>();
    let untagged = 0;
    for (const p of projects) {
      const validTags = p.tags.filter((id) => tagMap.has(id));
      if (validTags.length === 0) {
        untagged += 1;
      } else {
        for (const id of validTags) {
          counts.set(id, (counts.get(id) ?? 0) + 1);
        }
      }
    }
    return { untaggedCount: untagged, tagCounts: counts };
  }, [projects, tagMap]);

  const activeTagObj = useMemo(
    () => (activeTagFilter !== 'all' && activeTagFilter !== 'untagged' ? tagMap.get(activeTagFilter) ?? null : null),
    [activeTagFilter, tagMap]
  );

  const filteredProjects = useMemo(() => {
    if (activeTagFilter === 'all') return projects;
    if (activeTagFilter === 'untagged') {
      return projects.filter((p) => p.tags.filter((id) => tagMap.has(id)).length === 0);
    }
    return projects.filter((p) => p.tags.includes(activeTagFilter));
  }, [projects, activeTagFilter, tagMap]);

  const editingTagsProject = useMemo(
    () => (editingTagsProjectId ? projects.find((p) => p.id === editingTagsProjectId) ?? null : null),
    [editingTagsProjectId, projects]
  );

  // Close card dropdown on outside click or Escape
  useEffect(() => {
    if (!openMenuProjectId) return;
    const handleMouseDown = () => setOpenMenuProjectId(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuProjectId(null);
    };
    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuProjectId]);

  // Focus inline rename input when opened
  useEffect(() => {
    if (renamingProjectId) {
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [renamingProjectId]);

  // Escape closes any open modal
  useEffect(() => {
    if (!manageTagsOpen && !editingTagsProjectId && !deleteTargetProject) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setManageTagsOpen(false);
        setEditingTagsProjectId(null);
        setDeleteTargetProject(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [manageTagsOpen, editingTagsProjectId, deleteTargetProject]);

  const startRename = (project: WhiteboardProject) => {
    setOpenMenuProjectId(null);
    setRenamingProjectId(project.id);
    setRenameDraft(project.name);
  };

  const commitRename = (projectId: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) {
      onRenameProject(projectId, trimmed);
    }
    setRenamingProjectId(null);
  };

  const handleCreateTagInManager = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTagName.trim();
    if (!trimmed) return;
    const created = await onCreateTag(trimmed, newTagColor);
    if (created) {
      setNewTagName('');
      const nextColorIdx = (TAG_ACCENT_COLORS.indexOf(newTagColor) + 1) % TAG_ACCENT_COLORS.length;
      setNewTagColor(TAG_ACCENT_COLORS[nextColorIdx]);
    }
  };

  const handleQuickCreateAndAttachTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTagsProject) return;
    const trimmed = quickTagName.trim();
    if (!trimmed) return;
    const created = await onCreateTag(trimmed, quickTagColor);
    if (created) {
      const nextIds = editingTagsProject.tags.includes(created.id)
        ? editingTagsProject.tags
        : [...editingTagsProject.tags, created.id];
      onUpdateProjectTags(editingTagsProject.id, nextIds);
      setQuickTagName('');
      const nextColorIdx =
        (TAG_ACCENT_COLORS.indexOf(quickTagColor) + 1) % TAG_ACCENT_COLORS.length;
      setQuickTagColor(TAG_ACCENT_COLORS[nextColorIdx]);
    }
  };

  const toggleProjectTag = (project: WhiteboardProject, tagId: string) => {
    const hasTag = project.tags.includes(tagId);
    const next = hasTag ? project.tags.filter((id) => id !== tagId) : [...project.tags, tagId];
    onUpdateProjectTags(project.id, next);
  };

  const handleNewProjectClick = () => {
    onCreateProject(activeTagObj ? activeTagObj.id : undefined);
  };

  return (
    <div className="w-screen h-screen overflow-y-auto studio-scroll bg-slate-50/70 dark:bg-[#09090b] text-slate-900 dark:text-zinc-100">
      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImportProjectJson(file);
          e.target.value = '';
        }}
      />

      {/* Sticky Header Bar */}
      <header className="sticky top-0 z-20 bg-white/90 dark:bg-[#0f0f12]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-zinc-800/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          {/* App Brand */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-zinc-100 flex items-center justify-center shrink-0 shadow-xs">
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4 text-white dark:text-zinc-900"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 19l7-7 3 3-7 7-3-3z" />
                <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
                <path d="M2 2l7.586 7.586" />
              </svg>
            </div>
            <h1 className="text-base font-semibold tracking-tight text-slate-900 dark:text-zinc-100 truncate">
              Draftboard
            </h1>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />

            <button
              type="button"
              onClick={onToggleTheme}
              title={`Switch to ${theme === 'light' ? 'Black' : 'White'} theme`}
              aria-label="Toggle theme"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#141417] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#141417] text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Import .json</span>
            </button>

            <button
              type="button"
              onClick={handleNewProjectClick}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-blue-600 dark:bg-blue-500 text-xs font-medium text-white hover:bg-blue-700 dark:hover:bg-blue-400 shadow-xs transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>New Project</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-16 space-y-6">
        {/* Horizontal Scrollable Tag Filter Bar */}
        <section aria-label="Filter boards by tag" className="flex items-center gap-2">
          <div className="flex-1 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            <button
              type="button"
              onClick={() => onSelectTagFilter('all')}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                activeTagFilter === 'all'
                  ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-slate-900 dark:border-zinc-100'
                  : 'bg-white dark:bg-[#141417] text-slate-700 dark:text-zinc-300 border-slate-200/90 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
              }`}
            >
              <span>All</span>
              <span
                className={`font-mono-tabular text-[11px] ${
                  activeTagFilter === 'all'
                    ? 'text-slate-300 dark:text-zinc-600'
                    : 'text-slate-400 dark:text-zinc-500'
                }`}
              >
                ({projects.length})
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectTagFilter('untagged')}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                activeTagFilter === 'untagged'
                  ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-slate-900 dark:border-zinc-100'
                  : 'bg-white dark:bg-[#141417] text-slate-700 dark:text-zinc-300 border-slate-200/90 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
              }`}
            >
              <span>Untagged</span>
              <span
                className={`font-mono-tabular text-[11px] ${
                  activeTagFilter === 'untagged'
                    ? 'text-slate-300 dark:text-zinc-600'
                    : 'text-slate-400 dark:text-zinc-500'
                }`}
              >
                ({untaggedCount})
              </span>
            </button>

            {tags.map((tag) => {
              const active = activeTagFilter === tag.id;
              const count = tagCounts.get(tag.id) ?? 0;
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => onSelectTagFilter(tag.id)}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                    active
                      ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-slate-900 dark:border-zinc-100'
                      : 'bg-white dark:bg-[#141417] text-slate-700 dark:text-zinc-300 border-slate-200/90 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: tag.color }}
                  />
                  <span className="max-w-[140px] truncate">{tag.name}</span>
                  <span
                    className={`font-mono-tabular text-[11px] ${
                      active
                        ? 'text-slate-300 dark:text-zinc-600'
                        : 'text-slate-400 dark:text-zinc-500'
                    }`}
                  >
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setManageTagsOpen(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-dashed border-slate-300 dark:border-zinc-700 text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-[#141417] hover:border-slate-400 dark:hover:border-zinc-600 transition-colors whitespace-nowrap shrink-0 mb-1"
          >
            <Tag className="w-3.5 h-3.5" />
            <span>{tags.length === 0 ? '+ New Tag' : 'Manage Tags'}</span>
          </button>
        </section>

        {/* Section Heading */}
        {projects.length > 0 && (
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              {activeTagFilter === 'all'
                ? 'Recent Boards'
                : activeTagFilter === 'untagged'
                  ? 'Untagged Boards'
                  : activeTagObj
                    ? activeTagObj.name
                    : 'Boards'}
            </h2>
            <span className="text-xs font-mono-tabular text-slate-400 dark:text-zinc-500">
              {filteredProjects.length} {filteredProjects.length === 1 ? 'board' : 'boards'}
            </span>
          </div>
        )}

        {/* Empty States vs Projects Grid */}
        {projects.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center rounded-2xl border border-dashed border-slate-300 dark:border-zinc-800 bg-white/70 dark:bg-[#111114]/70 py-20 px-6">
            <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-zinc-800/80 flex items-center justify-center text-slate-500 dark:text-zinc-400 mb-4">
              <Layers className="w-6 h-6" />
            </div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              Your workspace is ready
            </h2>
            <p className="text-sm text-slate-500 dark:text-zinc-400 max-w-sm mt-1.5">
              Create a multi-slide whiteboard to sketch ideas, organize notes with tags, and work
              offline anytime.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-6">
              <button
                type="button"
                onClick={() => onCreateProject()}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-blue-600 dark:bg-blue-500 text-sm font-medium text-white hover:bg-blue-700 dark:hover:bg-blue-400 shadow-xs transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Create Your First Board</span>
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#141417] text-sm font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <FolderOpen className="w-4 h-4" />
                <span>Import .json</span>
              </button>
            </div>
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center rounded-2xl border border-dashed border-slate-300 dark:border-zinc-800 bg-white/70 dark:bg-[#111114]/70 py-16 px-6">
            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-zinc-800/80 flex items-center justify-center text-slate-500 dark:text-zinc-400 mb-3">
              <Tag className="w-5 h-5" />
            </div>
            {activeTagObj ? (
              <>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  No boards in {activeTagObj.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                  Start a fresh board tagged with {activeTagObj.name} or assign existing boards to
                  this tag.
                </p>
                <button
                  type="button"
                  onClick={() => onCreateProject(activeTagObj.id)}
                  className="mt-5 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-blue-600 dark:bg-blue-500 text-xs font-medium text-white hover:bg-blue-700 dark:hover:bg-blue-400 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Board in {activeTagObj.name}</span>
                </button>
              </>
            ) : (
              <>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  No untagged boards
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                  Every board in your workspace has at least one tag assigned.
                </p>
                <button
                  type="button"
                  onClick={() => onSelectTagFilter('all')}
                  className="mt-5 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#141417] text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  <span>Show All Boards</span>
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {filteredProjects.map((project) => {
              const projectTags = project.tags
                .map((id) => tagMap.get(id))
                .filter((t): t is ProjectTag => Boolean(t));
              const visibleTags = projectTags.slice(0, 3);
              const overflowTagCount = Math.max(0, projectTags.length - 3);
              const isRenaming = renamingProjectId === project.id;
              const isMenuOpen = openMenuProjectId === project.id;
              const slideCount = project.slideCount || project.slides.length || 1;

              return (
                <article
                  key={project.id}
                  onClick={() => {
                    if (!isRenaming) onOpenProject(project);
                  }}
                  className="group relative flex flex-col rounded-2xl bg-white dark:bg-[#141417] border border-slate-200/90 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700 shadow-xs hover:shadow-md transition-all cursor-pointer"
                >
                  {/* Slide 1 Thumbnail Preview */}
                  <div
                    className={`relative aspect-video w-full overflow-hidden rounded-t-2xl border-b border-slate-200/80 dark:border-zinc-800 ${
                      project.theme === 'dark' ? 'bg-[#09090b]' : 'bg-white'
                    }`}
                  >
                    {project.thumbnail ? (
                      <img
                        src={project.thumbnail}
                        alt={`${project.name} preview`}
                        draggable={false}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-300 dark:text-zinc-700">
                        <Layers className="w-7 h-7" />
                      </div>
                    )}
                  </div>

                  {/* Card Body */}
                  <div className="p-3.5 flex flex-col gap-2.5 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        {isRenaming ? (
                          <input
                            ref={renameInputRef}
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => e.stopPropagation()}
                            onBlur={() => commitRename(project.id)}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') {
                                commitRename(project.id);
                              } else if (e.key === 'Escape') {
                                setRenamingProjectId(null);
                              }
                            }}
                            className="w-full text-sm font-semibold px-1.5 py-0.5 -ml-1.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 outline-none ring-2 ring-blue-500/70"
                          />
                        ) : (
                          <h3
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              startRename(project);
                            }}
                            title="Double-click to rename"
                            className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate leading-snug"
                          >
                            {project.name}
                          </h3>
                        )}
                      </div>

                      {/* Card "..." Action Menu */}
                      <div
                        className="relative shrink-0"
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          aria-label={`Actions for ${project.name}`}
                          aria-expanded={isMenuOpen}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuProjectId(isMenuOpen ? null : project.id);
                          }}
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-lg transition-colors ${
                            isMenuOpen
                              ? 'bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100'
                              : 'text-slate-400 dark:text-zinc-500 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-700 dark:hover:text-zinc-200'
                          }`}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {isMenuOpen && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-8 w-44 rounded-xl bg-white dark:bg-[#18181b] border border-slate-200 dark:border-zinc-800 shadow-xl p-1 z-30"
                          >
                            <button
                              type="button"
                              onClick={() => startRename(project)}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500" />
                              Rename
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuProjectId(null);
                                setEditingTagsProjectId(project.id);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <Tag className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500" />
                              Edit Tags
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuProjectId(null);
                                onDuplicateProject(project);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <Copy className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500" />
                              Duplicate
                            </button>
                            <div className="my-1 border-t border-slate-100 dark:border-zinc-800" />
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuProjectId(null);
                                setDeleteTargetProject(project);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Compact Tag Pills (up to 3 + overflow badge) */}
                    {visibleTags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {visibleTags.map((tag) => (
                          <span
                            key={tag.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-zinc-800/90 text-slate-700 dark:text-zinc-300 max-w-[116px]"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: tag.color }}
                            />
                            <span className="truncate">{tag.name}</span>
                          </span>
                        ))}
                        {overflowTagCount > 0 && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-mono-tabular font-medium bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400">
                            +{overflowTagCount}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Metadata Footer: Slide Count & Last Edited */}
                    <div className="mt-auto pt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1 font-mono-tabular">
                        <Layers className="w-3 h-3 text-slate-400 dark:text-zinc-500" />
                        {slideCount} {slideCount === 1 ? 'slide' : 'slides'}
                      </span>
                      <span>{formatRelativeTime(project.updatedAt)}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Edit Project Tags Modal */}
      {editingTagsProject && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit project tags"
          onClick={() => setEditingTagsProjectId(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141417] border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-zinc-800">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Edit Tags
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                  {editingTagsProject.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTagsProjectId(null)}
                aria-label="Close"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {tags.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 text-center py-3">
                  No tags created yet. Add one below to organize this board.
                </p>
              ) : (
                <div className="max-h-56 overflow-y-auto studio-scroll space-y-1 pr-1">
                  {tags.map((tag) => {
                    const checked = editingTagsProject.tags.includes(tag.id);
                    return (
                      <label
                        key={tag.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-zinc-800/70 cursor-pointer transition-colors"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: tag.color }}
                          />
                          <span className="text-xs font-medium text-slate-800 dark:text-zinc-200 truncate">
                            {tag.name}
                          </span>
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleProjectTag(editingTagsProject, tag.id)}
                          className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                        />
                      </label>
                    );
                  })}
                </div>
              )}

              {/* Quick Create & Attach New Tag */}
              <form
                onSubmit={(e) => void handleQuickCreateAndAttachTag(e)}
                className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2.5"
              >
                <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                  Create &amp; attach new tag
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={quickTagName}
                    onChange={(e) => setQuickTagName(e.target.value)}
                    placeholder="e.g., Physics, Client Work..."
                    maxLength={32}
                    className="flex-1 h-9 px-3 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 outline-none focus:border-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={!quickTagName.trim()}
                    className="h-9 px-3 rounded-lg bg-blue-600 dark:bg-blue-500 text-xs font-medium text-white hover:bg-blue-700 dark:hover:bg-blue-400 disabled:opacity-40 transition-colors shrink-0"
                  >
                    Add
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  {TAG_ACCENT_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setQuickTagColor(color)}
                      aria-label={`Select color ${color}`}
                      className={`w-5 h-5 rounded-full flex items-center justify-center transition-transform ${
                        quickTagColor === color
                          ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-zinc-100 dark:ring-offset-[#141417] scale-105'
                          : 'hover:scale-110'
                      }`}
                      style={{ backgroundColor: color }}
                    >
                      {quickTagColor === color && <Check className="w-3 h-3 text-white" />}
                    </button>
                  ))}
                </div>
              </form>
            </div>

            <div className="px-5 py-3 bg-slate-50/80 dark:bg-zinc-900/50 border-t border-slate-100 dark:border-zinc-800 flex justify-end">
              <button
                type="button"
                onClick={() => setEditingTagsProjectId(null)}
                className="h-8 px-4 rounded-lg bg-slate-900 dark:bg-zinc-100 text-xs font-medium text-white dark:text-zinc-900 hover:bg-slate-800 dark:hover:bg-white transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manage Tags Modal */}
      {manageTagsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Manage tags"
          onClick={() => {
            setManageTagsOpen(false);
            setEditingTagRowId(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141417] border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-zinc-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Manage Tags
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Organize boards by subject, client, or project type.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setManageTagsOpen(false);
                  setEditingTagRowId(null);
                }}
                aria-label="Close"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Create Tag Form */}
              <form onSubmit={(e) => void handleCreateTagInManager(e)} className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newTagName}
                    onChange={(e) => setNewTagName(e.target.value)}
                    placeholder="New tag name (e.g., Maths, Architecture)"
                    maxLength={32}
                    className="flex-1 h-9 px-3 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 outline-none focus:border-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={!newTagName.trim()}
                    className="h-9 px-3.5 rounded-lg bg-blue-600 dark:bg-blue-500 text-xs font-medium text-white hover:bg-blue-700 dark:hover:bg-blue-400 disabled:opacity-40 transition-colors shrink-0"
                  >
                    Create
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  {TAG_ACCENT_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setNewTagColor(color)}
                      aria-label={`Select tag color ${color}`}
                      className={`w-5 h-5 rounded-full flex items-center justify-center transition-transform ${
                        newTagColor === color
                          ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-zinc-100 dark:ring-offset-[#141417] scale-105'
                          : 'hover:scale-110'
                      }`}
                      style={{ backgroundColor: color }}
                    >
                      {newTagColor === color && <Check className="w-3 h-3 text-white" />}
                    </button>
                  ))}
                </div>
              </form>

              {/* Existing Tags List */}
              <div className="border-t border-slate-100 dark:border-zinc-800 pt-3">
                {tags.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 text-center py-4">
                    No tags yet. Create your first tag above.
                  </p>
                ) : (
                  <div className="max-h-60 overflow-y-auto studio-scroll space-y-2 pr-1">
                    {tags.map((tag) => {
                      const isEditing = editingTagRowId === tag.id;
                      const count = tagCounts.get(tag.id) ?? 0;
                      return (
                        <div
                          key={tag.id}
                          className="rounded-xl border border-slate-200/80 dark:border-zinc-800 p-2.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span
                                className="w-3 h-3 rounded-full shrink-0"
                                style={{ backgroundColor: tag.color }}
                              />
                              {isEditing ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingTagRowName}
                                  maxLength={32}
                                  onChange={(e) => setEditingTagRowName(e.target.value)}
                                  onBlur={() => {
                                    const trimmed = editingTagRowName.trim();
                                    if (trimmed && trimmed !== tag.name) {
                                      onUpdateTag({ ...tag, name: trimmed });
                                    }
                                    setEditingTagRowId(null);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      const trimmed = editingTagRowName.trim();
                                      if (trimmed && trimmed !== tag.name) {
                                        onUpdateTag({ ...tag, name: trimmed });
                                      }
                                      setEditingTagRowId(null);
                                    } else if (e.key === 'Escape') {
                                      setEditingTagRowId(null);
                                    }
                                  }}
                                  className="flex-1 text-xs font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 outline-none ring-1 ring-blue-500"
                                />
                              ) : (
                                <span className="text-xs font-medium text-slate-800 dark:text-zinc-200 truncate">
                                  {tag.name}
                                </span>
                              )}
                              <span className="text-[11px] font-mono-tabular text-slate-400 dark:text-zinc-500 shrink-0">
                                ({count})
                              </span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                title="Rename tag"
                                onClick={() => {
                                  setEditingTagRowId(tag.id);
                                  setEditingTagRowName(tag.name);
                                }}
                                className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Delete tag (boards will not be deleted)"
                                onClick={() => onDeleteTag(tag.id)}
                                className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-red-50 dark:hover:bg-red-500/15 hover:text-red-600 dark:hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Color Swatch Row */}
                          <div className="flex items-center gap-1.5 pl-5">
                            {TAG_ACCENT_COLORS.map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => onUpdateTag({ ...tag, color: c })}
                                aria-label={`Change ${tag.name} color`}
                                className={`w-4 h-4 rounded-full transition-transform ${
                                  tag.color === c
                                    ? 'ring-2 ring-offset-1 ring-slate-700 dark:ring-zinc-200 dark:ring-offset-[#141417] scale-110'
                                    : 'opacity-70 hover:opacity-100'
                                }`}
                                style={{ backgroundColor: c }}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {tags.length > 0 && (
                  <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-3">
                    Deleting a tag only unassigns it from boards — your boards are never deleted.
                  </p>
                )}
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50/80 dark:bg-zinc-900/50 border-t border-slate-100 dark:border-zinc-800 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setManageTagsOpen(false);
                  setEditingTagRowId(null);
                }}
                className="h-8 px-4 rounded-lg bg-slate-900 dark:bg-zinc-100 text-xs font-medium text-white dark:text-zinc-900 hover:bg-slate-800 dark:hover:bg-white transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Project Confirmation Modal */}
      {deleteTargetProject && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete project"
          onClick={() => setDeleteTargetProject(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#141417] border border-slate-200 dark:border-zinc-800 shadow-2xl p-5 space-y-4"
          >
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Delete &ldquo;{deleteTargetProject.name}&rdquo;?
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                This will permanently remove this board and all of its slides from offline storage.
                This cannot be undone.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTargetProject(null)}
                className="h-8 px-3.5 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetId = deleteTargetProject.id;
                  setDeleteTargetProject(null);
                  onDeleteProject(targetId);
                }}
                className="h-8 px-3.5 rounded-lg bg-red-600 text-xs font-medium text-white hover:bg-red-700 transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
