import { ScannedDoc } from '../types/scanner';
import { exportBytesLocally } from './localFileSaver';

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

function convertDataUrl(
  dataUrl: string,
  targetMime: 'image/jpeg' | 'image/png'
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      if (targetMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0);
      resolve(canvas.toDataURL(targetMime, 0.92));
    };
    img.onerror = () => reject(new Error('Image conversion failed'));
    img.src = dataUrl;
  });
}

/**
 * Exports all pages of the selected document(s) via explicit user save destination,
 * never writing into any device-linked photo gallery.
 */
export async function saveDocumentsLocally(
  docs: ScannedDoc[],
  targetFormat?: 'jpeg' | 'png'
): Promise<{ exportedCount: number; cancelled: boolean }> {
  let exportedCount = 0;

  for (const doc of docs) {
    const pages =
      doc.pages && doc.pages.length > 0
        ? doc.pages
        : [
            {
              id: doc.id,
              format: doc.format === 'png' ? ('png' as const) : ('jpg' as const),
              dataUrl: doc.dataUrl,
              thumbnailUrl: doc.thumbnailUrl,
              width: doc.width,
              height: doc.height,
              colorMode: doc.colorMode,
              filterMode: doc.filterMode,
            },
          ];

    const baseName = doc.fileName.replace(/\.(pdf|jpg|jpeg|png)$/i, '');

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const desired =
        targetFormat ?? (page.format === 'png' ? 'png' : 'jpeg');
      const ext = desired === 'png' ? 'png' : 'jpg';
      const targetMime = desired === 'png' ? 'image/png' : 'image/jpeg';

      let sourceUrl = page.dataUrl;
      if (!sourceUrl.startsWith(`data:${targetMime}`)) {
        sourceUrl = await convertDataUrl(sourceUrl, targetMime);
      }

      const fileName =
        pages.length > 1
          ? `${baseName}-P${String(i + 1).padStart(2, '0')}.${ext}`
          : `${baseName}.${ext}`;

      const { mime, bytes } = dataUrlToBytes(sourceUrl);
      const status = await exportBytesLocally(fileName, mime, bytes);
      if (status === 'cancelled') {
        return { exportedCount, cancelled: true };
      }
      exportedCount += 1;
    }
  }

  return { exportedCount, cancelled: false };
}
