import { ScannedDoc } from '../types/scanner';

interface AndroidLocalSaverBridge {
  hasEmbeddedCamera?: () => boolean;
  startEmbeddedCamera?: () => void;
  stopEmbeddedCamera?: () => void;
  setCameraViewport?: (
    normLeft: number,
    normTop: number,
    normWidth: number,
    normHeight: number
  ) => void;
  focusEmbeddedCameraAt?: (
    normX: number,
    normY: number,
    callbackId: string
  ) => void;
  toggleEmbeddedTorch?: (enabled: boolean) => boolean;
  notifyPreviewFrameAck?: () => void;
  captureEmbeddedHighResPhoto?: (
    callbackId: string,
    skipAutofocus: boolean
  ) => void;
  captureHighResPhoto?: (callbackId: string) => void;
  consumePendingCaptureDataUrl?: () => string;

  setActiveAppFolder?: (folderName: string) => void;
  hasAppFolderFile?: (folderName: string, fileName: string) => boolean;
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
}

export type NativeCameraStateListener = (
  state: 'ready' | 'denied' | 'error',
  message: string
) => void;

export type NativePreviewFrameListener = (
  dataUrl: string,
  width: number,
  height: number
) => void;

declare global {
  interface Window {
    AndroidLocalSaver?: AndroidLocalSaverBridge;
    __onAndroidExportResult?: (
      callbackId: string,
      exported: boolean,
      cancelled: boolean
    ) => void;
    __onAndroidNativeCapture?: (
      callbackId: string,
      ok: boolean,
      errorMsg?: string
    ) => void;
    __onNativeCameraState?: (state: string, message: string) => void;
    __onNativePreviewFrame?: (
      dataUrl: string,
      width: number,
      height: number
    ) => void;
    __onNativeFocusResult?: (
      callbackId: string,
      success: boolean,
      normX: number,
      normY: number
    ) => void;
  }
}

export type LocalExportStatus = 'exported' | 'cancelled';

const pendingExportResolvers = new Map<
  string,
  (status: LocalExportStatus) => void
>();

const pendingCaptureResolvers = new Map<
  string,
  (result: { dataUrl: string | null; error?: string }) => void
>();
const pendingFocusResolvers = new Map<string, (success: boolean) => void>();

let cameraStateListener: NativeCameraStateListener | null = null;
let previewFrameListener: NativePreviewFrameListener | null = null;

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

  window.__onAndroidNativeCapture = (
    callbackId: string,
    ok: boolean,
    errorMsg?: string
  ) => {
    const resolver = pendingCaptureResolvers.get(callbackId);
    if (!resolver) return;
    pendingCaptureResolvers.delete(callbackId);
    if (!ok) {
      resolver({ dataUrl: null, error: errorMsg });
      return;
    }
    const dataUrl =
      window.AndroidLocalSaver?.consumePendingCaptureDataUrl?.() || '';
    resolver(
      dataUrl.startsWith('data:image/')
        ? { dataUrl }
        : { dataUrl: null, error: 'Image vide ou corrompue' }
    );
  };

  window.__onNativeCameraState = (state: string, message: string) => {
    const normalized: 'ready' | 'denied' | 'error' =
      state === 'ready' ? 'ready' : state === 'denied' ? 'denied' : 'error';
    cameraStateListener?.(normalized, message || '');
  };

  window.__onNativePreviewFrame = (
    dataUrl: string,
    width: number,
    height: number
  ) => {
    if (previewFrameListener) {
      previewFrameListener(dataUrl, width, height);
    } else {
      window.AndroidLocalSaver?.notifyPreviewFrameAck?.();
    }
  };

  window.__onNativeFocusResult = (callbackId: string, success: boolean) => {
    const resolver = pendingFocusResolvers.get(callbackId);
    if (!resolver) return;
    pendingFocusResolvers.delete(callbackId);
    resolver(success);
  };
}

export function hasEmbeddedCamera(): boolean {
  const bridge =
    typeof window !== 'undefined' ? window.AndroidLocalSaver : undefined;
  return Boolean(
    bridge?.hasEmbeddedCamera?.() &&
      bridge?.startEmbeddedCamera &&
      bridge?.captureEmbeddedHighResPhoto
  );
}

export function subscribeEmbeddedCamera(
  onState: NativeCameraStateListener,
  onFrame: NativePreviewFrameListener
): () => void {
  cameraStateListener = onState;
  previewFrameListener = onFrame;
  return () => {
    if (cameraStateListener === onState) cameraStateListener = null;
    if (previewFrameListener === onFrame) previewFrameListener = null;
  };
}

export function startEmbeddedCamera(): void {
  window.AndroidLocalSaver?.startEmbeddedCamera?.();
}

export function stopEmbeddedCamera(): void {
  window.AndroidLocalSaver?.stopEmbeddedCamera?.();
}

export function setEmbeddedCameraViewport(
  normLeft: number,
  normTop: number,
  normWidth: number,
  normHeight: number
): void {
  window.AndroidLocalSaver?.setCameraViewport?.(
    normLeft,
    normTop,
    normWidth,
    normHeight
  );
}

export function ackEmbeddedPreviewFrame(): void {
  window.AndroidLocalSaver?.notifyPreviewFrameAck?.();
}

export function focusEmbeddedCameraAt(
  normX: number,
  normY: number
): Promise<boolean> {
  const bridge =
    typeof window !== 'undefined' ? window.AndroidLocalSaver : undefined;
  if (!bridge?.focusEmbeddedCameraAt) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const callbackId = `foc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    pendingFocusResolvers.set(callbackId, resolve);
    bridge.focusEmbeddedCameraAt!(normX, normY, callbackId);
    window.setTimeout(() => {
      if (pendingFocusResolvers.has(callbackId)) {
        pendingFocusResolvers.delete(callbackId);
        resolve(false);
      }
    }, 1600);
  });
}

export function toggleEmbeddedTorch(enabled: boolean): boolean {
  return window.AndroidLocalSaver?.toggleEmbeddedTorch?.(enabled) ?? false;
}

export function captureEmbeddedHighResPhotoDetailed(
  skipAutofocus = false
): Promise<{ dataUrl: string | null; error?: string }> {
  const bridge =
    typeof window !== 'undefined' ? window.AndroidLocalSaver : undefined;
  if (
    !bridge?.captureEmbeddedHighResPhoto ||
    !bridge?.consumePendingCaptureDataUrl
  ) {
    return Promise.resolve({ dataUrl: null, error: 'Pont natif indisponible' });
  }
  return new Promise((resolve) => {
    const callbackId = `cap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const timeoutId = window.setTimeout(() => {
      if (pendingCaptureResolvers.has(callbackId)) {
        pendingCaptureResolvers.delete(callbackId);
        resolve({ dataUrl: null, error: 'Délai de capture dépassé' });
      }
    }, 15000);
    pendingCaptureResolvers.set(callbackId, (res) => {
      window.clearTimeout(timeoutId);
      resolve(res);
    });
    bridge.captureEmbeddedHighResPhoto!(callbackId, skipAutofocus);
  });
}

export async function captureEmbeddedHighResPhoto(
  skipAutofocus = false
): Promise<string | null> {
  const res = await captureEmbeddedHighResPhotoDetailed(skipAutofocus);
  return res.dataUrl;
}

export function setActiveAppFolder(folderName: string): void {
  window.AndroidLocalSaver?.setActiveAppFolder?.(
    folderName || 'OpenNoteScanner'
  );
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
 * (getFilesDir()/OpenNoteScanner with .nomedia) — never MediaStore or device Gallery,
 * while remaining selectable from online forms via AppVaultDocumentsProvider.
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

export function ensureDocumentInAppFolder(doc: ScannedDoc): void {
  const bridge = window.AndroidLocalSaver;
  if (!bridge?.hasAppFolderFile || !bridge?.saveToAppFolder) return;
  const folder = doc.folder || 'OpenNoteScanner';
  if (doc.pdfDataUrl) {
    const baseName = doc.fileName.replace(/\.(pdf|jpg|jpeg|png)$/i, '');
    const pdfName = `${baseName}.pdf`;
    if (!bridge.hasAppFolderFile(folder, pdfName)) {
      bridge.saveToAppFolder(folder, pdfName, dataUrlToBase64(doc.pdfDataUrl));
    }
    return;
  }
  if (!bridge.hasAppFolderFile(folder, doc.fileName)) {
    syncDocumentToAppFolder(doc);
  }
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
