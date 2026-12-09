import { Point, Quad } from '../types/scanner';
import { getHotArea } from './geometry';
import { ensureOpenCV, getOpenCVSync, OpenCV } from './opencvLoader';

export interface DetectionResult {
  quad: Quad | null;
  scaledWidth: number;
  scaledHeight: number;
  sharpness?: number;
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
function findBestQuadInEdgeSource(
  cv: OpenCV,
  edgeInputGray: InstanceType<OpenCV['Mat']>,
  cannyLow: number,
  cannyHigh: number,
  targetW: number,
  targetH: number,
  ratio: number,
  documentAspectRatio: number
): Quad | null {
  const edges = new cv.Mat();
  const dilated = new cv.Mat();
  const kernel = cv.Mat.ones(3, 3, cv.CV_8U);
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();

  try {
    cv.Canny(edgeInputGray, edges, cannyLow, cannyHigh);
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
            return [
              { x: sorted[0].x * ratio, y: sorted[0].y * ratio },
              { x: sorted[1].x * ratio, y: sorted[1].y * ratio },
              { x: sorted[2].x * ratio, y: sorted[2].y * ratio },
              { x: sorted[3].x * ratio, y: sorted[3].y * ratio },
            ];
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
    edges.delete();
    dilated.delete();
    kernel.delete();
    contours.delete();
    hierarchy.delete();
  }

  return null;
}

function computeLaplacianSharpness(
  cv: OpenCV,
  grayMat: InstanceType<OpenCV['Mat']>
): number {
  const lap = new cv.Mat();
  const mean = new cv.Mat();
  const stddev = new cv.Mat();
  try {
    cv.Laplacian(grayMat, lap, cv.CV_64F);
    cv.meanStdDev(lap, mean, stddev);
    const sd = stddev.data64F[0] || 0;
    return sd * sd;
  } catch {
    return 0;
  } finally {
    lap.delete();
    mean.delete();
    stddev.delete();
  }
}

/**
 * Downscales source canvas/video frame to height=500 and detects document quadrilateral
 * using local OpenCV (with a sharpened second pass if the initial pass misses soft borders).
 */
export function detectPreviewDocument(
  source: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement,
  srcWidth: number,
  srcHeight: number,
  documentAspectRatio: number
): DetectionResult {
  if (srcWidth <= 0 || srcHeight <= 0) {
    return { quad: null, scaledWidth: 0, scaledHeight: 0, sharpness: 0 };
  }

  const cv = getOpenCVSync();
  if (!cv) {
    return { quad: null, scaledWidth: srcWidth, scaledHeight: srcHeight, sharpness: 0 };
  }

  const targetH = 500;
  const ratio = srcHeight / targetH;
  const targetW = Math.max(1, Math.round(srcWidth / ratio));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = targetW;
  workCanvas.height = targetH;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { quad: null, scaledWidth: srcWidth, scaledHeight: srcHeight, sharpness: 0 };
  }

  ctx.drawImage(source, 0, 0, targetW, targetH);
  const imgData = ctx.getImageData(0, 0, targetW, targetH);

  const srcMat = cv.matFromImageData(imgData);
  const gray = new cv.Mat();
  const blurred = new cv.Mat();
  const sharpenedGray = new cv.Mat();

  try {
    cv.cvtColor(srcMat, gray, cv.COLOR_RGBA2GRAY);
    const sharpness = computeLaplacianSharpness(cv, gray);

    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
    let quad = findBestQuadInEdgeSource(
      cv,
      blurred,
      60,
      160,
      targetW,
      targetH,
      ratio,
      documentAspectRatio
    );

    // Fallback pass on locally sharpened grayscale for soft/low-contrast edges
    if (!quad) {
      cv.addWeighted(gray, 1.85, blurred, -0.85, 0, sharpenedGray);
      quad = findBestQuadInEdgeSource(
        cv,
        sharpenedGray,
        42,
        125,
        targetW,
        targetH,
        ratio,
        documentAspectRatio
      );
    }

    return {
      quad,
      scaledWidth: srcWidth,
      scaledHeight: srcHeight,
      sharpness,
    };
  } finally {
    srcMat.delete();
    gray.delete();
    blurred.delete();
    sharpenedGray.delete();
  }
}

/**
 * Fast local OpenCV lighting & contrast enhancement for low-light captures:
 * lifts dark shadows via a gamma LUT and applies CLAHE on the luminance channel
 * without slowing camera shutter speed.
 */
export function enhanceLowLightMat(
  cv: OpenCV,
  rgbaMat: InstanceType<OpenCV['Mat']>
): void {
  const rgb = new cv.Mat();
  const ycrcb = new cv.Mat();
  const channels = new cv.MatVector();
  const yGamma = new cv.Mat();
  const yClahe = new cv.Mat();
  const lutArr = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    lutArr[i] = Math.min(255, Math.round(Math.pow(i / 255, 0.72) * 255));
  }
  const lutMat = cv.matFromArray(1, 256, cv.CV_8UC1, lutArr);
  const clahe = new cv.CLAHE(2.2, new cv.Size(8, 8));
  let yChannel: InstanceType<OpenCV['Mat']> | null = null;

  try {
    cv.cvtColor(rgbaMat, rgb, cv.COLOR_RGBA2RGB);
    cv.cvtColor(rgb, ycrcb, cv.COLOR_RGB2YCrCb);
    cv.split(ycrcb, channels);
    yChannel = channels.get(0);
    cv.LUT(yChannel, lutMat, yGamma);
    clahe.apply(yGamma, yClahe);
    channels.set(0, yClahe);
    cv.merge(channels, ycrcb);
    cv.cvtColor(ycrcb, rgb, cv.COLOR_YCrCb2RGB);
    cv.cvtColor(rgb, rgbaMat, cv.COLOR_RGB2RGBA);
  } finally {
    if (yChannel) yChannel.delete();
    rgb.delete();
    ycrcb.delete();
    yGamma.delete();
    yClahe.delete();
    lutMat.delete();
    clahe.delete();
    channels.delete();
  }
}

/**
 * Local OpenCV unsharp-mask + subtle micro-contrast boost to improve text & detail clarity.
 */
export function sharpenDocumentMat(
  cv: OpenCV,
  rgbaMat: InstanceType<OpenCV['Mat']>,
  amount = 0.85,
  sigma = 1.25
): void {
  const blurred = new cv.Mat();
  const sharp = new cv.Mat();
  try {
    cv.GaussianBlur(rgbaMat, blurred, new cv.Size(0, 0), sigma);
    cv.addWeighted(rgbaMat, 1 + amount, blurred, -amount, 0, sharp);
    sharp.convertTo(rgbaMat, -1, 1.05, -3);
  } finally {
    blurred.delete();
    sharp.delete();
  }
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
 * Converts to grayscale when !colorMode; preserves colors otherwise (modified only by explicit lowLight / sharpen filters).
 */
export function enhanceDocumentMat(
  cv: OpenCV,
  rgbaMat: InstanceType<OpenCV['Mat']>,
  colorMode: boolean
): void {
  if (!colorMode) {
    const gray = new cv.Mat();
    try {
      cv.cvtColor(rgbaMat, gray, cv.COLOR_RGBA2GRAY);
      cv.cvtColor(gray, rgbaMat, cv.COLOR_GRAY2RGBA);
    } finally {
      gray.delete();
    }
  }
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
 * and optionally applies lowLight / sharpen filters and N&B conversion — strictly locally on-device.
 */
export async function processScannedImage(
  sourceCanvas: HTMLCanvasElement,
  quad: Quad | null,
  options: {
    colorMode: boolean;
    bugRotate: boolean;
    savePng: boolean;
    sharpen?: boolean;
    lowLight?: boolean;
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
    throw new Error('Contexte canvas 2D indisponible');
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

    // Ensure warped/processed canvas never exceeds mobile WebView canvas limits (which produce broken "data:," URLs)
    const maxEdgeLimit = 3840;
    const maxAreaLimit = 12_000_000;
    const curW = workingMat.cols;
    const curH = workingMat.rows;
    if (curW > maxEdgeLimit || curH > maxEdgeLimit || curW * curH > maxAreaLimit) {
      const edgeScale = maxEdgeLimit / Math.max(curW, curH);
      const areaScale = Math.sqrt(maxAreaLimit / Math.max(1, curW * curH));
      const downScale = Math.min(1, edgeScale, areaScale);
      const targetW = Math.max(1, Math.round(curW * downScale));
      const targetH = Math.max(1, Math.round(curH * downScale));
      const resized = new cv.Mat();
      cv.resize(workingMat, resized, new cv.Size(targetW, targetH), 0, 0, cv.INTER_AREA);
      workingMat.delete();
      workingMat = resized;
    }

    if (options.lowLight === true) {
      enhanceLowLightMat(cv, workingMat);
    }

    if (options.sharpen === true) {
      sharpenDocumentMat(cv, workingMat, 0.85, 1.25);
    }

    enhanceDocumentMat(cv, workingMat, options.colorMode);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.max(1, workingMat.cols);
    outCanvas.height = Math.max(1, workingMat.rows);
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) {
      throw new Error('Contexte canvas de sortie indisponible');
    }
    const outImgData = new ImageData(
      new Uint8ClampedArray(workingMat.data),
      outCanvas.width,
      outCanvas.height
    );
    outCtx.putImageData(outImgData, 0, 0);

    const mime = options.savePng ? 'image/png' : 'image/jpeg';
    let dataUrl = outCanvas.toDataURL(mime, 0.95);
    if (!dataUrl || dataUrl === 'data:,') {
      dataUrl = outCanvas.toDataURL('image/jpeg', 0.9);
    }
    if (!dataUrl || dataUrl === 'data:,') {
      throw new Error("Échec d'encodage de l'image");
    }

    let thumbnailUrl = createThumbnail(outCanvas, 220);
    if (!thumbnailUrl || thumbnailUrl === 'data:,') {
      thumbnailUrl = dataUrl;
    }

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
