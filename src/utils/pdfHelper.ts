import { PDFDocument } from 'pdf-lib';
import { ScannedDoc } from '../types/scanner';
import { saveBytesLocally } from './localFileSaver';

function formatPdfTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Merges one or more scanned documents into a local PDF entirely in-memory
 * using pdf-lib, without any network access or HTML parsing.
 */
export async function mergeImagesToPdf(docs: ScannedDoc[]): Promise<string | null> {
  if (docs.length === 0) {
    return null;
  }

  const sorted = [...docs].sort((a, b) =>
    a.fileName.localeCompare(b.fileName)
  );

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle('Open Note Scanner Document');
  pdfDoc.setCreator('Open Note Scanner (Local Offline)');

  const pxToPt = 0.75;

  for (const doc of sorted) {
    const bytes = dataUrlToUint8Array(doc.dataUrl);
    const isPng =
      doc.format === 'png' || doc.dataUrl.startsWith('data:image/png');
    const embeddedImage = isPng
      ? await pdfDoc.embedPng(bytes)
      : await pdfDoc.embedJpg(bytes);

    const w = Math.max(100, doc.width * pxToPt);
    const h = Math.max(100, doc.height * pxToPt);
    const page = pdfDoc.addPage([w, h]);
    page.drawImage(embeddedImage, {
      x: 0,
      y: 0,
      width: w,
      height: h,
    });
  }

  const pdfBytes = await pdfDoc.save();

  const fileName =
    sorted.length === 1
      ? `${sorted[0].fileName.replace(/\.(jpg|jpeg|png)$/i, '')}.pdf`
      : `PDF-${formatPdfTimestamp(new Date())}.pdf`;

  saveBytesLocally(fileName, 'application/pdf', pdfBytes);
  return fileName;
}
