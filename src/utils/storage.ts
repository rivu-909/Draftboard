import {
  DEFAULT_GRID_SETTINGS,
  ProjectTag,
  SavedBrushPreset,
  ThemeMode,
  WhiteboardProject,
  WorkspaceProjectData,
} from '../types/whiteboard';
import { normalizeGridSettings } from './exportUtils';
import { generateId } from './geometry';
import { generateSlideThumbnail } from './thumbnail';

const DB_NAME = 'DraftboardWorkspaceDB';
const DB_VERSION = 2;

const LEGACY_STORE = 'workspace';
const LEGACY_KEY = 'current_project';
const PROJECTS_STORE = 'projects';
const TAGS_STORE = 'tags';
const META_STORE = 'meta';

const LS_FALLBACK_LEGACY = 'draftboard_workspace_fallback_v1';
const LS_FALLBACK_PROJECTS = 'draftboard_projects_fallback_v2';
const LS_FALLBACK_TAGS = 'draftboard_tags_fallback_v2';
const LS_MIGRATED_KEY = 'draftboard_migrated_v2';
const LS_FAVORITES_KEY = 'draftboard_favorite_colors_v1';
const LS_DASHBOARD_THEME_KEY = 'draftboard_dashboard_theme_v1';
const LS_SAVED_BRUSHES_KEY = 'draftboard_saved_brushes_v1';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(LEGACY_STORE)) {
        db.createObjectStore(LEGACY_STORE);
      }
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(TAGS_STORE)) {
        db.createObjectStore(TAGS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

function sortProjectsByUpdated(projects: WhiteboardProject[]): WhiteboardProject[] {
  return [...projects].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

// --- Projects CRUD ---

export async function listProjects(): Promise<WhiteboardProject[]> {
  try {
    const db = await openDatabase();
    const rows = await new Promise<WhiteboardProject[]>((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readonly');
      const store = tx.objectStore(PROJECTS_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as WhiteboardProject[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return sortProjectsByUpdated(rows);
  } catch {
    try {
      const raw = localStorage.getItem(LS_FALLBACK_PROJECTS);
      if (raw) {
        const parsed = JSON.parse(raw) as WhiteboardProject[];
        if (Array.isArray(parsed)) return sortProjectsByUpdated(parsed);
      }
    } catch {
      // ignore
    }
    return [];
  }
}

export async function getProject(id: string): Promise<WhiteboardProject | null> {
  try {
    const db = await openDatabase();
    const row = await new Promise<WhiteboardProject | null>((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readonly');
      const store = tx.objectStore(PROJECTS_STORE);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as WhiteboardProject) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return row;
  } catch {
    const all = await listProjects();
    return all.find((p) => p.id === id) ?? null;
  }
}

export async function saveProject(project: WhiteboardProject): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readwrite');
      const store = tx.objectStore(PROJECTS_STORE);
      store.put(project);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save project'));
    });
    db.close();
    return;
  } catch {
    try {
      const current = await listProjects();
      const filtered = current.filter((p) => p.id !== project.id);
      localStorage.setItem(LS_FALLBACK_PROJECTS, JSON.stringify([project, ...filtered]));
    } catch {
      // ignore quota error
    }
  }
}

export async function deleteProject(id: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readwrite');
      const store = tx.objectStore(PROJECTS_STORE);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete project'));
    });
    db.close();
    return;
  } catch {
    try {
      const current = await listProjects();
      const filtered = current.filter((p) => p.id !== id);
      localStorage.setItem(LS_FALLBACK_PROJECTS, JSON.stringify(filtered));
    } catch {
      // ignore
    }
  }
}

// --- Tags CRUD ---

export async function listTags(): Promise<ProjectTag[]> {
  try {
    const db = await openDatabase();
    const rows = await new Promise<ProjectTag[]>((resolve, reject) => {
      const tx = db.transaction(TAGS_STORE, 'readonly');
      const store = tx.objectStore(TAGS_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as ProjectTag[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    try {
      const raw = localStorage.getItem(LS_FALLBACK_TAGS);
      if (raw) {
        const parsed = JSON.parse(raw) as ProjectTag[];
        if (Array.isArray(parsed)) return parsed.sort((a, b) => a.name.localeCompare(b.name));
      }
    } catch {
      // ignore
    }
    return [];
  }
}

export async function saveTag(tag: ProjectTag): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TAGS_STORE, 'readwrite');
      const store = tx.objectStore(TAGS_STORE);
      store.put(tag);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save tag'));
    });
    db.close();
    return;
  } catch {
    try {
      const current = await listTags();
      const filtered = current.filter((t) => t.id !== tag.id);
      localStorage.setItem(LS_FALLBACK_TAGS, JSON.stringify([...filtered, tag]));
    } catch {
      // ignore
    }
  }
}

export async function deleteTagAndUnassign(tagId: string): Promise<void> {
  // Delete tag itself
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([TAGS_STORE, PROJECTS_STORE], 'readwrite');
      const tagStore = tx.objectStore(TAGS_STORE);
      const projStore = tx.objectStore(PROJECTS_STORE);

      tagStore.delete(tagId);

      const getAllReq = projStore.getAll();
      getAllReq.onsuccess = () => {
        const projects = (getAllReq.result as WhiteboardProject[]) ?? [];
        for (const proj of projects) {
          if (proj.tags.includes(tagId)) {
            projStore.put({
              ...proj,
              tags: proj.tags.filter((id) => id !== tagId),
            });
          }
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete tag'));
    });
    db.close();
    return;
  } catch {
    try {
      const tags = (await listTags()).filter((t) => t.id !== tagId);
      localStorage.setItem(LS_FALLBACK_TAGS, JSON.stringify(tags));
      const projects = (await listProjects()).map((p) =>
        p.tags.includes(tagId) ? { ...p, tags: p.tags.filter((id) => id !== tagId) } : p
      );
      localStorage.setItem(LS_FALLBACK_PROJECTS, JSON.stringify(projects));
    } catch {
      // ignore
    }
  }
}

// --- One-time Migration from Legacy Single Board to Multi-Project Storage ---

async function readLegacyWorkspace(): Promise<WorkspaceProjectData | null> {
  try {
    const db = await openDatabase();
    const legacy = await new Promise<WorkspaceProjectData | null>((resolve, reject) => {
      const tx = db.transaction(LEGACY_STORE, 'readonly');
      const store = tx.objectStore(LEGACY_STORE);
      const req = store.get(LEGACY_KEY);
      req.onsuccess = () => resolve((req.result as WorkspaceProjectData) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (legacy && Array.isArray(legacy.slides) && legacy.slides.length > 0) {
      return legacy;
    }
  } catch {
    // ignore
  }

  try {
    const raw = localStorage.getItem(LS_FALLBACK_LEGACY);
    if (raw) {
      const parsed = JSON.parse(raw) as WorkspaceProjectData;
      if (parsed && Array.isArray(parsed.slides) && parsed.slides.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }

  return null;
}

async function isMigratedV2(): Promise<boolean> {
  try {
    const db = await openDatabase();
    const flag = await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readonly');
      const store = tx.objectStore(META_STORE);
      const req = store.get('migratedV2');
      req.onsuccess = () => resolve(Boolean(req.result));
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (flag) return true;
  } catch {
    // fall through
  }
  try {
    return localStorage.getItem(LS_MIGRATED_KEY) === 'true';
  } catch {
    return false;
  }
}

async function markMigratedV2(): Promise<void> {
  try {
    localStorage.setItem(LS_MIGRATED_KEY, 'true');
  } catch {
    // ignore
  }
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put(true, 'migratedV2');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function migrateLegacyWorkspaceIfNeeded(): Promise<void> {
  const alreadyMigrated = await isMigratedV2();
  if (alreadyMigrated) return;

  const existingProjects = await listProjects();
  if (existingProjects.length === 0) {
    const legacy = await readLegacyWorkspace();
    if (legacy) {
      const hasContent =
        legacy.slides.length > 1 || legacy.slides.some((s) => s.objects.length > 0);
      if (hasContent) {
        const theme: ThemeMode = legacy.theme === 'dark' ? 'dark' : 'light';
        const gridSettings = normalizeGridSettings(
          legacy.gridSettings ?? DEFAULT_GRID_SETTINGS,
          legacy.gridStyle
        );
        const now = legacy.savedAt || new Date().toISOString();
        const thumbnail = await generateSlideThumbnail(legacy.slides[0], theme, gridSettings);
        const migrated: WhiteboardProject = {
          id: generateId(),
          name: 'My First Board',
          tags: [],
          slides: legacy.slides,
          activeSlideId:
            legacy.slides.some((s) => s.id === legacy.activeSlideId)
              ? legacy.activeSlideId
              : legacy.slides[0].id,
          theme,
          gridSettings,
          snapToGrid: Boolean(legacy.snapToGrid),
          thumbnail,
          slideCount: legacy.slides.length,
          createdAt: now,
          updatedAt: now,
        };
        await saveProject(migrated);
      }
    }
  }

  await markMigratedV2();
}

// --- Preferences (Favorite Colors & Dashboard Theme) ---

export function loadFavoriteColorsFromLocalStorage(): string[] | null {
  try {
    const raw = localStorage.getItem(LS_FAVORITES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((c) => typeof c === 'string')) {
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveFavoriteColorsToLocalStorage(colors: string[]): void {
  try {
    localStorage.setItem(LS_FAVORITES_KEY, JSON.stringify(colors));
  } catch {
    // ignore
  }
}

export function loadDashboardTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem(LS_DASHBOARD_THEME_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // ignore
  }
  return 'light';
}

export function saveDashboardTheme(theme: ThemeMode): void {
  try {
    localStorage.setItem(LS_DASHBOARD_THEME_KEY, theme);
  } catch {
    // ignore
  }
}

// --- Saved Brush Presets (Global across projects, IndexedDB + localStorage mirror) ---

function isValidBrushPreset(item: unknown): item is SavedBrushPreset {
  if (!item || typeof item !== 'object') return false;
  const p = item as Partial<SavedBrushPreset>;
  return (
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.brushStyle === 'string' &&
    typeof p.size === 'number' &&
    typeof p.opacity === 'number' &&
    typeof p.flow === 'number' &&
    typeof p.color === 'string' &&
    typeof p.pressureEnabled === 'boolean'
  );
}

export async function loadSavedBrushPresets(): Promise<SavedBrushPreset[] | null> {
  try {
    const db = await openDatabase();
    const stored = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readonly');
      const req = tx.objectStore(META_STORE).get('savedBrushes');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (Array.isArray(stored)) {
      return stored.filter(isValidBrushPreset);
    }
  } catch {
    // fall back to localStorage
  }

  try {
    const raw = localStorage.getItem(LS_SAVED_BRUSHES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(isValidBrushPreset);
    }
  } catch {
    // ignore
  }
  return null;
}

export async function saveBrushPresets(presets: SavedBrushPreset[]): Promise<void> {
  try {
    localStorage.setItem(LS_SAVED_BRUSHES_KEY, JSON.stringify(presets));
  } catch {
    // ignore
  }
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put(presets, 'savedBrushes');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

