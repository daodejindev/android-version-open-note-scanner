import { ScannedDoc } from '../types/scanner';

interface AndroidLocalSaverBridge {
  saveToAppFolder?: (
    folderName: string,
    fileName: string,
    base64Data: string
  ) => boolean;
  deleteFromAppFolder?: (folderName: string, fileName: string) => boolean;
  clearAppFolder?: (folderName: string) => boolean;
  exportFile?: (
    callbackId: string,
    fileName: string,
    mimeType: string,
    base64Data: string
  ) => void;
  saveFile?: (
    fileName: string,
    mimeType: string,
    base64Data: string
  ) => boolean;
  captureHighResPhoto?: (callbackId: string) => void;
  consumePendingCaptureDataUrl?: () => string;
}

declare global {
  interface Window {
    AndroidLocalSaver?: AndroidLocalSaverBridge;
    __onAndroidExportResult?: (
      callbackId: string,
      exported: boolean,
      cancelled: boolean
    ) => void;
    __onAndroidNativeCapture?: (callbackId: string, ok: boolean) => void;
  }
}

export type LocalExportStatus = 'exported' | 'cancelled';

const pendingExportResolvers = new Map<
  string,
  (status: LocalExportStatus) => void
>();

const pendingCaptureResolvers = new Map<string, (dataUrl: string | null) => void>();

if (typeof window !== 'undefined') {
  window.__onAndroidExportResult = (
    callbackId: string,
    exported: boolean,
    cancelled: boolean
  ) => {
    const resolver = pendingExportResolvers.get(callbackId);
    if (!resolver) return;
    pendingExportResolvers.delete(callbackId);
    resolver(exported && !cancelled ? 'exported' : 'cancelled');
  };

  window.__onAndroidNativeCapture = (callbackId: string, ok: boolean) => {
    const resolver = pendingCaptureResolvers.get(callbackId);
    if (!resolver) return;
    pendingCaptureResolvers.delete(callbackId);
    if (!ok) {
      resolver(null);
      return;
    }
    const dataUrl =
      window.AndroidLocalSaver?.consumePendingCaptureDataUrl?.() || '';
    resolver(dataUrl.startsWith('data:image/') ? dataUrl : null);
  };
}

export function hasNativeHighResCapture(): boolean {
  const bridge =
    typeof window !== 'undefined' ? window.AndroidLocalSaver : undefined;
  return Boolean(
    bridge?.captureHighResPhoto && bridge?.consumePendingCaptureDataUrl
  );
}

export function captureNativeHighResPhoto(): Promise<string | null> {
  const bridge =
    typeof window !== 'undefined' ? window.AndroidLocalSaver : undefined;
  if (!bridge?.captureHighResPhoto || !bridge?.consumePendingCaptureDataUrl) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const callbackId = `cap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    pendingCaptureResolvers.set(callbackId, resolve);
    bridge.captureHighResPhoto!(callbackId);
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function dataUrlToBase64(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}

/**
 * Mirrors a document strictly inside the app's private internal folder on Android
 * (getFilesDir()/OpenNoteScanner with .nomedia) — never MediaStore or device Gallery.
 */
export function syncDocumentToAppFolder(doc: ScannedDoc): void {
  const bridge = window.AndroidLocalSaver;
  if (!bridge?.saveToAppFolder) return;

  const folder = doc.folder || 'OpenNoteScanner';
  if (doc.pdfDataUrl) {
    const baseName = doc.fileName.replace(/\.(pdf|jpg|jpeg|png)$/i, '');
    bridge.saveToAppFolder(
      folder,
      `${baseName}.pdf`,
      dataUrlToBase64(doc.pdfDataUrl)
    );
    return;
  }

  const pages = doc.pages && doc.pages.length > 0 ? doc.pages : null;
  if (!pages || pages.length === 1) {
    const pageUrl = pages ? pages[0].dataUrl : doc.dataUrl;
    bridge.saveToAppFolder(folder, doc.fileName, dataUrlToBase64(pageUrl));
    return;
  }

  const baseName = doc.fileName.replace(/\.(pdf|jpg|jpeg|png)$/i, '');
  pages.forEach((p, idx) => {
    const ext = p.format === 'png' ? 'png' : 'jpg';
    const pageName = `${baseName}-P${String(idx + 1).padStart(2, '0')}.${ext}`;
    bridge.saveToAppFolder!(folder, pageName, dataUrlToBase64(p.dataUrl));
  });
}

export function removeDocumentFromAppFolder(doc: ScannedDoc): void {
  const bridge = window.AndroidLocalSaver;
  if (!bridge?.deleteFromAppFolder) return;

  const folder = doc.folder || 'OpenNoteScanner';
  const baseName = doc.fileName.replace(/\.(pdf|jpg|jpeg|png)$/i, '');
  bridge.deleteFromAppFolder(folder, doc.fileName);
  bridge.deleteFromAppFolder(folder, `${baseName}.pdf`);

  if (doc.pages && doc.pages.length > 1) {
    doc.pages.forEach((p, idx) => {
      const ext = p.format === 'png' ? 'png' : 'jpg';
      bridge.deleteFromAppFolder!(
        folder,
        `${baseName}-P${String(idx + 1).padStart(2, '0')}.${ext}`
      );
    });
  }
}

export function clearAppFolderFiles(folderName: string): void {
  window.AndroidLocalSaver?.clearAppFolder?.(folderName || 'OpenNoteScanner');
}

/**
 * Exports bytes ONLY when the user explicitly requests export from the App Folder:
 * - On Android APK: uses ACTION_CREATE_DOCUMENT system file saver (zero MediaStore/Gallery).
 * - On web/PWA: triggers an offline local Blob download.
 */
export function exportBytesLocally(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array
): Promise<LocalExportStatus> {
  const bridge = window.AndroidLocalSaver;
  if (bridge?.exportFile) {
    return new Promise((resolve) => {
      const callbackId = `exp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      pendingExportResolvers.set(callbackId, resolve);
      bridge.exportFile!(callbackId, fileName, mimeType, uint8ToBase64(bytes));
    });
  }

  const arrayBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  const blob = new Blob([arrayBuffer], { type: mimeType });
  const blobUrl = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
  return Promise.resolve('exported');
}
