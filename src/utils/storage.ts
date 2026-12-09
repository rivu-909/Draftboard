import { WorkspaceProjectData } from '../types/whiteboard';

const DB_NAME = 'DraftboardWorkspaceDB';
const DB_VERSION = 1;
const STORE_NAME = 'workspace';
const WORKSPACE_KEY = 'current_project';
const LS_FALLBACK_KEY = 'draftboard_workspace_fallback_v1';
const LS_FAVORITES_KEY = 'draftboard_favorite_colors_v1';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveWorkspace(data: WorkspaceProjectData): Promise<void> {
  // Always persist favorite colors to localStorage directly as well
  try {
    localStorage.setItem(LS_FAVORITES_KEY, JSON.stringify(data.favoriteColors));
  } catch {
    // Ignore storage quota errors on localStorage
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(data, WORKSPACE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
    });
    db.close();
    return;
  } catch {
    // Fallback to localStorage if IndexedDB fails
    try {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(data));
    } catch {
      // Storage full (e.g. huge embedded images in fallback mode)
    }
  }
}

export async function loadWorkspace(): Promise<WorkspaceProjectData | null> {
  try {
    const db = await openDatabase();
    const result = await new Promise<WorkspaceProjectData | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(WORKSPACE_KEY);
      req.onsuccess = () => resolve((req.result as WorkspaceProjectData) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (result && Array.isArray(result.slides) && result.slides.length > 0) {
      return result;
    }
  } catch {
    // Try localStorage fallback
  }

  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as WorkspaceProjectData;
      if (parsed && Array.isArray(parsed.slides) && parsed.slides.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignore invalid JSON
  }

  return null;
}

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
