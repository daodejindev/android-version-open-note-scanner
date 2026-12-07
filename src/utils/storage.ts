import {
  AppSettings,
  ExportFormat,
  ScannedDoc,
  ScannedPage,
  STANDARD_TAG_IDS,
  StandardTagId,
} from '../types/scanner';
import {
  clearAppFolderFiles,
  removeDocumentFromAppFolder,
  syncDocumentToAppFolder,
} from './localFileSaver';

const DB_NAME = 'OpenNoteScannerDB';
const DB_VERSION = 1;
const STORE_NAME = 'documents';
const SETTINGS_KEY = 'open_note_scanner_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  autoDetectBorders: true,
  matchAspect: true,
  documentPageFormat: '0',
  customPageFormatWidth: 0,
  customPageFormatHeight: 0,
  exportFormat: 'pdf',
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
    const exportFormat =
      parsed.exportFormat === 'pdf' ||
      parsed.exportFormat === 'jpeg' ||
      parsed.exportFormat === 'png'
        ? parsed.exportFormat
        : 'pdf';
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      autoDetectBorders: parsed.autoDetectBorders ?? true,
      exportFormat,
      savePng: exportFormat === 'png',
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

function normalizeDocument(raw: ScannedDoc): ScannedDoc {
  if (Array.isArray(raw.pages) && raw.pages.length > 0) {
    return raw;
  }
  const fallbackPage: ScannedPage = {
    id: raw.id,
    format: raw.format === 'png' ? 'png' : 'jpg',
    dataUrl: raw.dataUrl,
    originalDataUrl: raw.originalDataUrl,
    sourceQuad: raw.sourceQuad,
    thumbnailUrl: raw.thumbnailUrl,
    width: raw.width,
    height: raw.height,
    colorMode: raw.colorMode,
    filterMode: raw.filterMode,
    qrCode: raw.qrCode,
  };
  return {
    ...raw,
    pages: [fallbackPage],
  };
}

export async function getAllDocuments(): Promise<ScannedDoc[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = ((req.result as ScannedDoc[]) ?? []).map(normalizeDocument);
      items.sort(
        (a, b) => b.createdAt - a.createdAt || b.fileName.localeCompare(a.fileName)
      );
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function putDocument(doc: ScannedDoc): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(doc);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
  syncDocumentToAppFolder(doc);
}

export async function deleteDocuments(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const existing = await getAllDocuments();
  const toRemove = existing.filter((d) => ids.includes(d.id));

  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const id of ids) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  for (const doc of toRemove) {
    removeDocumentFromAppFolder(doc);
  }
}

export async function clearAllDocuments(
  folderName: string = 'OpenNoteScanner'
): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  clearAppFolderFiles(folderName);
}

export function createFileName(
  scanTopic: string | null | undefined,
  formatOrSavePng: ExportFormat | boolean,
  pageNumber?: number,
  date: Date = new Date()
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  const suffix =
    typeof formatOrSavePng === 'boolean'
      ? formatOrSavePng
        ? '.png'
        : '.jpg'
      : formatOrSavePng === 'pdf'
        ? '.pdf'
        : formatOrSavePng === 'png'
          ? '.png'
          : '.jpg';
  const topicPrefix = scanTopic && scanTopic.trim() ? `${scanTopic.trim()}-` : '';
  const pageSuffix =
    pageNumber && pageNumber > 0 ? `-P${String(pageNumber).padStart(2, '0')}` : '';
  return `${topicPrefix}DOC-${stamp}${pageSuffix}${suffix}`;
}

export function buildCustomFileName(
  rawBaseName: string,
  formatOrSavePng: ExportFormat | boolean
): string {
  const suffix =
    typeof formatOrSavePng === 'boolean'
      ? formatOrSavePng
        ? '.png'
        : '.jpg'
      : formatOrSavePng === 'pdf'
        ? '.pdf'
        : formatOrSavePng === 'png'
          ? '.png'
          : '.jpg';
  const stripped = rawBaseName
    .trim()
    .replace(/\.(pdf|jpe?g|png)$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim();
  const safeBase = stripped || createFileName(null, formatOrSavePng).replace(/\.(pdf|jpe?g|png)$/i, '');
  return `${safeBase}${suffix}`;
}

export function buildUserCommentWithTags(
  baseComment: string,
  activeTags: StandardTagId[]
): string {
  let result = baseComment || 'Generated using Open Scanner';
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
