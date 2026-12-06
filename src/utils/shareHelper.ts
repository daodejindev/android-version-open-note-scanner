import { ScannedDoc } from '../types/scanner';
import { saveBytesLocally } from './localFileSaver';

function dataUrlToBytes(dataUrl: string): { mime: string; bytes: Uint8Array } {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { mime, bytes };
}

/**
 * Saves scanned documents strictly to the local device storage,
 * ensuring zero data is shared to external apps or third-party services.
 */
export async function saveDocumentsLocally(
  docs: ScannedDoc[]
): Promise<'downloaded'> {
  for (const doc of docs) {
    const { mime, bytes } = dataUrlToBytes(doc.dataUrl);
    saveBytesLocally(doc.fileName, mime, bytes);
  }

  return 'downloaded';
}
