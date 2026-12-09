import { Point, Quad, ScannedPage } from '../types/scanner';
import { createThumbnail, sortPoints } from './imageProcessor';

export type RotationDegrees = 90 | 180 | 270;

export function rotateQuadCoords(
  quad: Quad,
  oldWidth: number,
  oldHeight: number,
  degrees: RotationDegrees
): Quad {
  const mapped: Point[] = quad.map((pt) => {
    if (degrees === 90) {
      return { x: oldHeight - pt.y, y: pt.x };
    }
    if (degrees === 180) {
      return { x: oldWidth - pt.x, y: oldHeight - pt.y };
    }
    // 270 degrees CW (90 CCW)
    return { x: pt.y, y: oldWidth - pt.x };
  });
  return sortPoints(mapped);
}

export function rotateCanvas(
  src: HTMLCanvasElement,
  degrees: RotationDegrees
): HTMLCanvasElement {
  const oldW = src.width;
  const oldH = src.height;
  const rotated = document.createElement('canvas');
  rotated.width = degrees === 180 ? oldW : oldH;
  rotated.height = degrees === 180 ? oldH : oldW;
  const ctx = rotated.getContext('2d', { willReadFrequently: true });
  if (!ctx) return src;

  if (degrees === 90) {
    ctx.translate(oldH, 0);
    ctx.rotate(Math.PI / 2);
  } else if (degrees === 180) {
    ctx.translate(oldW, oldH);
    ctx.rotate(Math.PI);
  } else {
    ctx.translate(0, oldW);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(src, 0, 0);
  return rotated;
}

export function loadDataUrlAsImage(srcUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = srcUrl;
  });
}

export async function rotateDataUrl(
  srcUrl: string,
  degrees: RotationDegrees,
  format: 'jpg' | 'png'
): Promise<{
  dataUrl: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  oldWidth: number;
  oldHeight: number;
}> {
  const img = await loadDataUrlAsImage(srcUrl);
  const oldWidth = img.naturalWidth || img.width;
  const oldHeight = img.naturalHeight || img.height;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = oldWidth;
  srcCanvas.height = oldHeight;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas context unavailable');
  }
  ctx.drawImage(img, 0, 0, oldWidth, oldHeight);

  const rotated = rotateCanvas(srcCanvas, degrees);
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const dataUrl = rotated.toDataURL(mime, 0.95);
  const thumbnailUrl = createThumbnail(rotated, 220);

  return {
    dataUrl,
    thumbnailUrl,
    width: rotated.width,
    height: rotated.height,
    oldWidth,
    oldHeight,
  };
}

export async function rotateScannedPage(
  page: ScannedPage,
  degrees: RotationDegrees
): Promise<ScannedPage> {
  const mainRotated = await rotateDataUrl(page.dataUrl, degrees, page.format);

  let nextOriginalDataUrl = page.originalDataUrl;
  let nextSourceQuad = page.sourceQuad ?? null;

  if (page.originalDataUrl) {
    const origRotated = await rotateDataUrl(page.originalDataUrl, degrees, 'jpg');
    nextOriginalDataUrl = origRotated.dataUrl;
    if (nextSourceQuad) {
      nextSourceQuad = rotateQuadCoords(
        nextSourceQuad,
        origRotated.oldWidth,
        origRotated.oldHeight,
        degrees
      );
    }
  } else if (nextSourceQuad) {
    nextSourceQuad = rotateQuadCoords(
      nextSourceQuad,
      mainRotated.oldWidth,
      mainRotated.oldHeight,
      degrees
    );
  }

  return {
    ...page,
    dataUrl: mainRotated.dataUrl,
    originalDataUrl: nextOriginalDataUrl,
    sourceQuad: nextSourceQuad,
    thumbnailUrl: mainRotated.thumbnailUrl,
    width: mainRotated.width,
    height: mainRotated.height,
  };
}
