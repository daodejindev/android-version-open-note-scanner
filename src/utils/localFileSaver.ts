interface AndroidLocalSaverBridge {
  saveFile(fileName: string, mimeType: string, base64Data: string): boolean;
}

declare global {
  interface Window {
    AndroidLocalSaver?: AndroidLocalSaverBridge;
  }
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

/**
 * Saves bytes strictly locally on-device:
 * - On the Android APK WebView, writes directly into Downloads/OpenNoteScanner via MediaStore.
 * - On web browsers, triggers a local Blob download without network activity.
 */
export function saveBytesLocally(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array
): boolean {
  if (window.AndroidLocalSaver) {
    const base64 = uint8ToBase64(bytes);
    const saved = window.AndroidLocalSaver.saveFile(fileName, mimeType, base64);
    if (saved) return true;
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
  return true;
}
