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
  ensureDocumentInAppFolder,
  removeDocumentFromAppFolder,
  setActiveAppFolder,
  syncDocumentToAppFolder,
} from './localFileSaver';

const DB_NAME = 'OpenNoteScannerDB';
const DB_VERSION = 1;
const STORE_NAME = 'documents';
const SETTINGS_KEY = 'open_note_scanner_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  autoDetectBorders: true,
  autoCapture: true,
  sharpenFilter: false,
  lowLightFilter: false,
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
    rocket: 'fusée',
    gift: 'cadeau',
    tv: 'télé',
    bell: 'cloche',
    game: 'jeu',
    star: 'étoile',
    magnet: 'aimant',
  },
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      setActiveAppFolder(DEFAULT_SETTINGS.storageFolder);
      return { ...DEFAULT_SETTINGS, tags: { ...DEFAULT_SETTINGS.tags } };
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const exportFormat =
      parsed.exportFormat === 'pdf' ||
      parsed.exportFormat === 'jpeg' ||
      parsed.exportFormat === 'png'
        ? parsed.exportFormat
        : 'pdf';
    const validFormats = new Set(['0', '1.4142', '1.5455', '1.2941', '0.0001']);
    const documentPageFormat =
      typeof parsed.documentPageFormat === 'string' &&
      validFormats.has(parsed.documentPageFormat)
        ? parsed.documentPageFormat
        : DEFAULT_SETTINGS.documentPageFormat;
    const rawFolder =
      typeof parsed.storageFolder === 'string'
        ? parsed.storageFolder.trim().replace(/[^a-zA-Z0-9._-]/g, '_')
        : '';
    const storageFolder =
      rawFolder && rawFolder !== '.' && rawFolder !== '..'
        ? rawFolder
        : DEFAULT_SETTINGS.storageFolder;

    setActiveAppFolder(storageFolder);

    return {
      autoDetectBorders:
        typeof parsed.autoDetectBorders === 'boolean'
          ? parsed.autoDetectBorders
          : DEFAULT_SETTINGS.autoDetectBorders,
      autoCapture:
        typeof parsed.autoCapture === 'boolean'
          ? parsed.autoCapture
          : DEFAULT_SETTINGS.autoCapture,
      sharpenFilter:
        typeof parsed.sharpenFilter === 'boolean'
          ? parsed.sharpenFilter
          : DEFAULT_SETTINGS.sharpenFilter,
      lowLightFilter:
        typeof parsed.lowLightFilter === 'boolean'
          ? parsed.lowLightFilter
          : DEFAULT_SETTINGS.lowLightFilter,
      matchAspect:
        typeof parsed.matchAspect === 'boolean'
          ? parsed.matchAspect
          : DEFAULT_SETTINGS.matchAspect,
      documentPageFormat,
      customPageFormatWidth:
        typeof parsed.customPageFormatWidth === 'number' &&
        Number.isFinite(parsed.customPageFormatWidth) &&
        parsed.customPageFormatWidth >= 0
          ? parsed.customPageFormatWidth
          : 0,
      customPageFormatHeight:
        typeof parsed.customPageFormatHeight === 'number' &&
        Number.isFinite(parsed.customPageFormatHeight) &&
        parsed.customPageFormatHeight >= 0
          ? parsed.customPageFormatHeight
          : 0,
      exportFormat,
      savePng: exportFormat === 'png',
      bugRotate:
        typeof parsed.bugRotate === 'boolean'
          ? parsed.bugRotate
          : DEFAULT_SETTINGS.bugRotate,
      storageFolder,
      customScanTopic:
        typeof parsed.customScanTopic === 'boolean'
          ? parsed.customScanTopic
          : DEFAULT_SETTINGS.customScanTopic,
      tags: {
        rocket:
          typeof parsed.tags?.rocket === 'string'
            ? parsed.tags.rocket
            : DEFAULT_SETTINGS.tags.rocket,
        gift:
          typeof parsed.tags?.gift === 'string'
            ? parsed.tags.gift
            : DEFAULT_SETTINGS.tags.gift,
        tv:
          typeof parsed.tags?.tv === 'string'
            ? parsed.tags.tv
            : DEFAULT_SETTINGS.tags.tv,
        bell:
          typeof parsed.tags?.bell === 'string'
            ? parsed.tags.bell
            : DEFAULT_SETTINGS.tags.bell,
        game:
          typeof parsed.tags?.game === 'string'
            ? parsed.tags.game
            : DEFAULT_SETTINGS.tags.game,
        star:
          typeof parsed.tags?.star === 'string'
            ? parsed.tags.star
            : DEFAULT_SETTINGS.tags.star,
        magnet:
          typeof parsed.tags?.magnet === 'string'
            ? parsed.tags.magnet
            : DEFAULT_SETTINGS.tags.magnet,
      },
    };
  } catch {
    setActiveAppFolder(DEFAULT_SETTINGS.storageFolder);
    return { ...DEFAULT_SETTINGS, tags: { ...DEFAULT_SETTINGS.tags } };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    setActiveAppFolder(settings.storageFolder);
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

function isUsableImageUrl(url?: string): url is string {
  return Boolean(url && url !== 'data:,' && (url.startsWith('data:image/') || url.startsWith('blob:') || url.startsWith('/')));
}

function normalizeDocument(raw: ScannedDoc): ScannedDoc {
  if (Array.isArray(raw.pages) && raw.pages.length > 0) {
    const cleanPages = raw.pages.map((p) => ({
      ...p,
      thumbnailUrl: isUsableImageUrl(p.thumbnailUrl) ? p.thumbnailUrl : p.dataUrl,
    }));
    const first = cleanPages[0];
    return {
      ...raw,
      pages: cleanPages,
      dataUrl: isUsableImageUrl(raw.dataUrl) ? raw.dataUrl : first.dataUrl,
      thumbnailUrl: isUsableImageUrl(raw.thumbnailUrl)
        ? raw.thumbnailUrl
        : first.thumbnailUrl,
    };
  }
  const safeThumb = isUsableImageUrl(raw.thumbnailUrl) ? raw.thumbnailUrl : raw.dataUrl;
  const fallbackPage: ScannedPage = {
    id: raw.id,
    format: raw.format === 'png' ? 'png' : 'jpg',
    dataUrl: raw.dataUrl,
    originalDataUrl: raw.originalDataUrl,
    sourceQuad: raw.sourceQuad,
    thumbnailUrl: safeThumb,
    width: raw.width,
    height: raw.height,
    colorMode: raw.colorMode,
    qrCode: raw.qrCode,
  };
  return {
    ...raw,
    thumbnailUrl: safeThumb,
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
      items.forEach((doc) => ensureDocumentInAppFolder(doc));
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
  let result = baseComment || 'Généré avec Open Scanner';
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
