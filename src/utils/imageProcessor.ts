import jsQR from 'jsqr';
import { Point, Quad } from '../types/scanner';
import { getHotArea } from './geometry';
import { ensureOpenCV, getOpenCVSync, OpenCV } from './opencvLoader';

export interface DetectionResult {
  quad: Quad | null;
  scaledWidth: number;
  scaledHeight: number;
}

const COLOR_GAIN = 1.5;
const COLOR_THRESH = 110;

const pageHistory = new Map<string, number>();

export function checkQRHistory(qrCode: string): boolean {
  const nowSec = Math.floor(Date.now() / 1000);
  const lastSeen = pageHistory.get(qrCode);
  return !(lastSeen !== undefined && lastSeen > nowSec - 15);
}

export function recordQRHistory(qrCode: string): void {
  pageHistory.set(qrCode, Math.floor(Date.now() / 1000));
}

export function detectTemplateQR(
  imageData: ImageData,
  bugRotate: boolean
): string | null {
  const w = imageData.width;
  const h = imageData.height;

  // Check top-right or bottom-left quadrant first (matching OpenNoteScanner template QR location),
  // then fall back to full frame if needed
  const regionW = Math.max(1, Math.floor(w / 2));
  const regionH = Math.max(1, Math.floor(h / 2));
  const startX = bugRotate ? 0 : w - regionW;
  const startY = bugRotate ? h - regionH : 0;

  const sub = extractSubRegion(imageData, startX, startY, regionW, regionH);
  const subCode = jsQR(sub.data, sub.width, sub.height, {
    inversionAttempts: 'dontInvert',
  });
  if (subCode && /^P.. V.. S[0-9]+/.test(subCode.data) && checkQRHistory(subCode.data)) {
    return subCode.data;
  }

  const fullCode = jsQR(imageData.data, w, h, {
    inversionAttempts: 'dontInvert',
  });
  if (fullCode && /^P.. V.. S[0-9]+/.test(fullCode.data) && checkQRHistory(fullCode.data)) {
    return fullCode.data;
  }

  return null;
}

function extractSubRegion(
  src: ImageData,
  sx: number,
  sy: number,
  sw: number,
  sh: number
): ImageData {
  const out = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const srcRow = ((sy + y) * src.width + sx) * 4;
    const dstRow = y * sw * 4;
    out.set(src.data.subarray(srcRow, srcRow + sw * 4), dstRow);
  }
  return new ImageData(out, sw, sh);
}

/**
 * Sorts 4 corner points into [TL, TR, BR, BL] matching ImageProcessor.sortPoints
 */
export function sortPoints(pts: Point[]): Quad {
  let tl = pts[0];
  let br = pts[0];
  let tr = pts[0];
  let bl = pts[0];

  let minSum = Infinity;
  let maxSum = -Infinity;
  let minDiff = Infinity;
  let maxDiff = -Infinity;

  for (const p of pts) {
    const sum = p.x + p.y;
    const diff = p.y - p.x;
    if (sum < minSum) {
      minSum = sum;
      tl = p;
    }
    if (sum > maxSum) {
      maxSum = sum;
      br = p;
    }
    if (diff < minDiff) {
      minDiff = diff;
      tr = p;
    }
    if (diff > maxDiff) {
      maxDiff = diff;
      bl = p;
    }
  }

  return [tl, tr, br, bl];
}

function insideHotArea(
  rp: Quad,
  width: number,
  height: number,
  documentAspectRatio: number
): boolean {
  const hot = getHotArea(width, height, documentAspectRatio);
  return (
    rp[0].x <= hot.left &&
    rp[0].y <= hot.top &&
    rp[1].x >= hot.right &&
    rp[1].y <= hot.top &&
    rp[2].x >= hot.right &&
    rp[2].y >= hot.bottom &&
    rp[3].x <= hot.left &&
    rp[3].y >= hot.bottom
  );
}

/**
 * Downscales source canvas/video frame to height=500 and detects document quadrilateral
 * using local OpenCV (cvtColor, GaussianBlur, Canny, dilate, findContours, convexHull, approxPolyDP).
 */
export function detectPreviewDocument(
  source: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement,
  srcWidth: number,
  srcHeight: number,
  documentAspectRatio: number
): DetectionResult {
  if (srcWidth <= 0 || srcHeight <= 0) {
    return { quad: null, scaledWidth: 0, scaledHeight: 0 };
  }

  const cv = getOpenCVSync();
  if (!cv) {
    return { quad: null, scaledWidth: srcWidth, scaledHeight: srcHeight };
  }

  const targetH = 500;
  const ratio = srcHeight / targetH;
  const targetW = Math.max(1, Math.round(srcWidth / ratio));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = targetW;
  workCanvas.height = targetH;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { quad: null, scaledWidth: srcWidth, scaledHeight: srcHeight };
  }

  ctx.drawImage(source, 0, 0, targetW, targetH);
  const imgData = ctx.getImageData(0, 0, targetW, targetH);

  const srcMat = cv.matFromImageData(imgData);
  const gray = new cv.Mat();
  const blurred = new cv.Mat();
  const edges = new cv.Mat();
  const dilated = new cv.Mat();
  const kernel = cv.Mat.ones(3, 3, cv.CV_8U);
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();

  try {
    cv.cvtColor(srcMat, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
    cv.Canny(blurred, edges, 60, 160);
    cv.dilate(edges, dilated, kernel);
    cv.findContours(
      dilated,
      contours,
      hierarchy,
      cv.RETR_LIST,
      cv.CHAIN_APPROX_SIMPLE
    );

    const indexed: { idx: number; area: number }[] = [];
    const numContours = contours.size();
    for (let i = 0; i < numContours; i++) {
      const c = contours.get(i);
      const area = cv.contourArea(c);
      c.delete();
      if (area >= targetW * targetH * 0.08) {
        indexed.push({ idx: i, area });
      }
    }

    indexed.sort((a, b) => b.area - a.area);

    for (const item of indexed) {
      const c = contours.get(item.idx);
      const hull = new cv.Mat();
      const approx = new cv.Mat();
      const hullApprox = new cv.Mat();
      try {
        // First try direct polygon approximation on contour (matching ImageProcessor.java)
        const peri = cv.arcLength(c, true);
        cv.approxPolyDP(c, approx, 0.02 * peri, true);

        let candidateMat: InstanceType<OpenCV['Mat']> | null = null;
        if (approx.rows === 4) {
          candidateMat = approx;
        } else {
          cv.convexHull(c, hull, false, true);
          if (hull.rows >= 4) {
            const hullPeri = cv.arcLength(hull, true);
            cv.approxPolyDP(hull, hullApprox, 0.02 * hullPeri, true);
            if (hullApprox.rows === 4) {
              candidateMat = hullApprox;
            }
          }
        }

        if (candidateMat) {
          const pts: Point[] = [];
          for (let r = 0; r < 4; r++) {
            pts.push({
              x: candidateMat.data32S[r * 2],
              y: candidateMat.data32S[r * 2 + 1],
            });
          }
          const sorted = sortPoints(pts);
          if (insideHotArea(sorted, targetW, targetH, documentAspectRatio)) {
            const fullQuad: Quad = [
              { x: sorted[0].x * ratio, y: sorted[0].y * ratio },
              { x: sorted[1].x * ratio, y: sorted[1].y * ratio },
              { x: sorted[2].x * ratio, y: sorted[2].y * ratio },
              { x: sorted[3].x * ratio, y: sorted[3].y * ratio },
            ];
            return {
              quad: fullQuad,
              scaledWidth: srcWidth,
              scaledHeight: srcHeight,
            };
          }
        }
      } finally {
        c.delete();
        hull.delete();
        approx.delete();
        hullApprox.delete();
      }
    }
  } finally {
    srcMat.delete();
    gray.delete();
    blurred.delete();
    edges.delete();
    dilated.delete();
    kernel.delete();
    contours.delete();
    hierarchy.delete();
  }

  return { quad: null, scaledWidth: srcWidth, scaledHeight: srcHeight };
}

/**
 * Port of ImageProcessor.fourPointTransform using OpenCV getPerspectiveTransform + warpPerspective
 */
export function fourPointTransformMat(
  cv: OpenCV,
  srcMat: InstanceType<OpenCV['Mat']>,
  quad: Quad
): InstanceType<OpenCV['Mat']> {
  const [tl, tr, br, bl] = quad;
  const widthA = Math.hypot(br.x - bl.x, br.y - bl.y);
  const widthB = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const maxWidth = Math.max(1, Math.round(Math.max(widthA, widthB)));

  const heightA = Math.hypot(tr.x - br.x, tr.y - br.y);
  const heightB = Math.hypot(tl.x - bl.x, tl.y - bl.y);
  const maxHeight = Math.max(1, Math.round(Math.max(heightA, heightB)));

  const srcTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
    tl.x,
    tl.y,
    tr.x,
    tr.y,
    br.x,
    br.y,
    bl.x,
    bl.y,
  ]);
  const dstTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
    0,
    0,
    maxWidth,
    0,
    maxWidth,
    maxHeight,
    0,
    maxHeight,
  ]);
  const M = cv.getPerspectiveTransform(srcTri, dstTri);
  const dstMat = new cv.Mat();

  try {
    cv.warpPerspective(
      srcMat,
      dstMat,
      M,
      new cv.Size(maxWidth, maxHeight),
      cv.INTER_LINEAR,
      cv.BORDER_CONSTANT,
      new cv.Scalar()
    );
    return dstMat;
  } finally {
    srcTri.delete();
    dstTri.delete();
    M.delete();
  }
}

/**
 * Port of ImageProcessor.enhanceDocument and colorThresh using OpenCV Mats
 */
export function enhanceDocumentMat(
  cv: OpenCV,
  rgbaMat: InstanceType<OpenCV['Mat']>,
  colorMode: boolean,
  filterMode: boolean
): void {
  const w = rgbaMat.cols;
  const h = rgbaMat.rows;

  // Match OpenNoteScanner adaptive block size proportional to resolution (up to 225)
  const rawBlock = Math.min(225, Math.max(31, Math.round(Math.min(w, h) * 0.16)));
  const blockSize = rawBlock % 2 === 0 ? rawBlock + 1 : rawBlock;

  if (colorMode && filterMode) {
    const gained = new cv.Mat();
    const gray = new cv.Mat();
    const mask = new cv.Mat();

    try {
      // 1. Contrast gain = 1.5
      rgbaMat.convertTo(gained, -1, COLOR_GAIN, 0);
      cv.cvtColor(gained, gray, cv.COLOR_RGBA2GRAY);
      cv.adaptiveThreshold(
        gray,
        mask,
        255,
        cv.ADAPTIVE_THRESH_MEAN_C,
        cv.THRESH_BINARY_INV,
        blockSize,
        15
      );

      const outData = rgbaMat.data;
      const gData = gained.data;
      const mData = mask.data;

      // 2. Keep foreground pixels, set paper background to pure white, then run colorThresh
      for (let p = 0, i = 0; p < mData.length; p++, i += 4) {
        if (mData[p] === 0) {
          outData[i] = 255;
          outData[i + 1] = 255;
          outData[i + 2] = 255;
          outData[i + 3] = 255;
        } else {
          const r = gData[i];
          const g = gData[i + 1];
          const b = gData[i + 2];
          if (r === 255 && g === 255 && b === 255) {
            outData[i] = 255;
            outData[i + 1] = 255;
            outData[i + 2] = 255;
            outData[i + 3] = 255;
            continue;
          }
          const max = Math.max(r, g, b);
          const mean = (r + g + b) / 3;
          if (max > COLOR_THRESH && mean < max * 0.8) {
            outData[i] = Math.min(255, Math.round((r * 255) / max));
            outData[i + 1] = Math.min(255, Math.round((g * 255) / max));
            outData[i + 2] = Math.min(255, Math.round((b * 255) / max));
          } else {
            outData[i] = 0;
            outData[i + 1] = 0;
            outData[i + 2] = 0;
          }
          outData[i + 3] = 255;
        }
      }
    } finally {
      gained.delete();
      gray.delete();
      mask.delete();
    }
  } else if (!colorMode) {
    const gray = new cv.Mat();
    const thresh = new cv.Mat();

    try {
      cv.cvtColor(rgbaMat, gray, cv.COLOR_RGBA2GRAY);
      if (filterMode) {
        cv.adaptiveThreshold(
          gray,
          thresh,
          255,
          cv.ADAPTIVE_THRESH_MEAN_C,
          cv.THRESH_BINARY,
          blockSize,
          15
        );
        cv.cvtColor(thresh, rgbaMat, cv.COLOR_GRAY2RGBA);
      } else {
        cv.cvtColor(gray, rgbaMat, cv.COLOR_GRAY2RGBA);
      }
    } finally {
      gray.delete();
      thresh.delete();
    }
  }
  // When colorMode && !filterMode: keep warped original colors unchanged
}

export function createThumbnail(
  src: HTMLCanvasElement,
  size = 220
): string {
  const thumb = document.createElement('canvas');
  thumb.width = size;
  thumb.height = size;
  const ctx = thumb.getContext('2d')!;

  const scale = Math.max(size / src.width, size / src.height);
  const w = src.width * scale;
  const h = src.height * scale;
  const x = (size - w) / 2;
  const y = (size - h) / 2;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(src, x, y, w, h);
  return thumb.toDataURL('image/jpeg', 0.8);
}

/**
 * Full OpenCV pipeline: crops via fourPointTransform if quad is available, applies 180deg bugRotate if enabled,
 * and enhances according to colorMode & filterMode — strictly locally on-device.
 */
export async function processScannedImage(
  sourceCanvas: HTMLCanvasElement,
  quad: Quad | null,
  options: {
    colorMode: boolean;
    filterMode: boolean;
    bugRotate: boolean;
    savePng: boolean;
  }
): Promise<{
  dataUrl: string;
  thumbnailUrl: string;
  width: number;
  height: number;
}> {
  const cv = await ensureOpenCV();
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) {
    throw new Error('2D canvas context unavailable');
  }

  const srcImgData = srcCtx.getImageData(
    0,
    0,
    sourceCanvas.width,
    sourceCanvas.height
  );

  let workingMat = cv.matFromImageData(srcImgData);

  try {
    if (options.bugRotate) {
      const rotated = new cv.Mat();
      cv.rotate(workingMat, rotated, cv.ROTATE_180);
      workingMat.delete();
      workingMat = rotated;
    }

    if (quad) {
      const warped = fourPointTransformMat(cv, workingMat, quad);
      workingMat.delete();
      workingMat = warped;
    }

    enhanceDocumentMat(cv, workingMat, options.colorMode, options.filterMode);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = workingMat.cols;
    outCanvas.height = workingMat.rows;
    const outCtx = outCanvas.getContext('2d')!;
    const outImgData = new ImageData(
      new Uint8ClampedArray(workingMat.data),
      workingMat.cols,
      workingMat.rows
    );
    outCtx.putImageData(outImgData, 0, 0);

    const mime = options.savePng ? 'image/png' : 'image/jpeg';
    const dataUrl = outCanvas.toDataURL(mime, 0.92);
    const thumbnailUrl = createThumbnail(outCanvas, 220);

    return {
      dataUrl,
      thumbnailUrl,
      width: outCanvas.width,
      height: outCanvas.height,
    };
  } finally {
    workingMat.delete();
  }
}
