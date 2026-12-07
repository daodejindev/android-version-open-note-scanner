import { PDFDocument } from 'pdf-lib';
import { ScannedDoc, ScannedPage } from '../types/scanner';
import { exportBytesLocally, LocalExportStatus } from './localFileSaver';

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

function uint8ToDataUrl(bytes: Uint8Array, mimeType: string): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

function convertToJpegDataUrl(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width || 1000;
      canvas.height = img.naturalHeight || img.height || 1000;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      resolve(canvas.toDataURL('image/jpeg', 0.92));
    };
    img.onerror = () => reject(new Error('Failed to load page image for PDF'));
    img.src = dataUrl;
  });
}

/**
 * Builds an in-memory PDF from one or more scanned pages using pdf-lib.
 */
export async function buildPdfBytesFromPages(
  pages: ScannedPage[],
  title?: string
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(title || 'Open Scanner Document');
  pdfDoc.setCreator('Open Scanner (Local Offline)');
  pdfDoc.setProducer('Open Scanner');

  const pxToPt = 0.75;

  for (const pageItem of pages) {
    const isPng = pageItem.dataUrl.startsWith('data:image/png');
    const isJpg =
      pageItem.dataUrl.startsWith('data:image/jpeg') ||
      pageItem.dataUrl.startsWith('data:image/jpg');

    const safeDataUrl =
      isPng || isJpg
        ? pageItem.dataUrl
        : await convertToJpegDataUrl(pageItem.dataUrl);
    const bytes = dataUrlToUint8Array(safeDataUrl);
    const embeddedImage = safeDataUrl.startsWith('data:image/png')
      ? await pdfDoc.embedPng(bytes)
      : await pdfDoc.embedJpg(bytes);

    const srcW = pageItem.width > 0 ? pageItem.width : embeddedImage.width;
    const srcH = pageItem.height > 0 ? pageItem.height : embeddedImage.height;
    const w = Math.max(100, srcW * pxToPt);
    const h = Math.max(100, srcH * pxToPt);
    const page = pdfDoc.addPage([w, h]);
    page.drawImage(embeddedImage, {
      x: 0,
      y: 0,
      width: w,
      height: h,
    });
  }

  return pdfDoc.save();
}

export async function buildPdfDataUrlFromPages(
  pages: ScannedPage[],
  title?: string
): Promise<string> {
  const bytes = await buildPdfBytesFromPages(pages, title);
  return uint8ToDataUrl(bytes, 'application/pdf');
}

/**
 * Exports a single ScannedDoc locally as a PDF file only upon user request.
 */
export async function exportDocumentAsPdf(
  doc: ScannedDoc
): Promise<{ fileName: string; status: LocalExportStatus }> {
  const baseName = doc.fileName.replace(/\.(pdf|jpg|jpeg|png)$/i, '');
  const pdfFileName = `${baseName}.pdf`;

  const pdfBytes = doc.pdfDataUrl
    ? dataUrlToUint8Array(doc.pdfDataUrl)
    : await buildPdfBytesFromPages(
        doc.pages.length > 0
          ? doc.pages
          : [
              {
                id: doc.id,
                format: doc.format === 'png' ? 'png' : 'jpg',
                dataUrl: doc.dataUrl,
                thumbnailUrl: doc.thumbnailUrl,
                width: doc.width,
                height: doc.height,
                colorMode: doc.colorMode,
                filterMode: doc.filterMode,
              },
            ],
        baseName
      );

  const status = await exportBytesLocally(
    pdfFileName,
    'application/pdf',
    pdfBytes
  );
  return { fileName: pdfFileName, status };
}
