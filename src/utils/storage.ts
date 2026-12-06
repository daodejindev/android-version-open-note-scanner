import { AppSettings, ScannedDoc, STANDARD_TAG_IDS, StandardTagId } from '../types/scanner';

const DB_NAME = 'OpenNoteScannerDB';
const DB_VERSION = 1;
const STORE_NAME = 'documents';
const SETTINGS_KEY = 'open_note_scanner_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  matchAspect: true,
  documentPageFormat: '0',
  customPageFormatWidth: 0,
  customPageFormatHeight: 0,
  savePng: false,
  bugRotate: false,
  storageFolder: 'OpenNoteScanner',
  customScanTopic: false,
  tags: {
    rocket: 'rocket',
    gift: 'gift',
    tv: 'tv',
    bell: 'bell',
    game: 'game',
    star: 'star',
    magnet: 'magnet',
  },
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, tags: { ...DEFAULT_SETTINGS.tags } };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      tags: {
        ...DEFAULT_SETTINGS.tags,
        ...(parsed.tags ?? {}),
      },
    };
  } catch {
    return { ...DEFAULT_SETTINGS, tags: { ...DEFAULT_SETTINGS.tags } };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors
  }
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllDocuments(): Promise<ScannedDoc[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as ScannedDoc[]) ?? [];
      // Sort newest / filename descending matching Utils.filePaths
      items.sort((a, b) => b.fileName.localeCompare(a.fileName));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function putDocument(doc: ScannedDoc): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(doc);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function deleteDocuments(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const id of ids) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllDocuments(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function createFileName(scanTopic: string | null | undefined, savePng: boolean): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const suffix = savePng ? '.png' : '.jpg';
  const topicPrefix = scanTopic && scanTopic.trim() ? `${scanTopic.trim()}-` : '';
  return `${topicPrefix}DOC-${stamp}${suffix}`;
}

export function buildUserCommentWithTags(
  baseComment: string,
  activeTags: StandardTagId[]
): string {
  let result = baseComment || 'Generated using Open Note Scanner';
  for (const tag of STANDARD_TAG_IDS) {
    const token = `<${tag}>`;
    const hasToken = result.includes(token);
    const shouldHave = activeTags.includes(tag);
    if (shouldHave && !hasToken) {
      result += token;
    } else if (!shouldHave && hasToken) {
      result = result.replaceAll(token, '');
    }
  }
  return result;
}

export function parseTagsFromComment(userComment: string): StandardTagId[] {
  return STANDARD_TAG_IDS.filter((tag) => userComment.includes(`<${tag}>`));
}
