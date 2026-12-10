import { Point, Quad } from '../types/scanner';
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

function quadArea(q: Quad): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function isConvexAndWellFormedQuad(
  q: Quad,
  targetW: number,
  targetH: number
): boolean {
  const minSide = Math.max(14, Math.min(targetW, targetH) * 0.075);
  let crossSign = 0;

  for (let i = 0; i < 4; i++) {
    const p0 = q[i];
    const p1 = q[(i + 1) % 4];
    const p2 = q[(i + 2) % 4];

    const v1x = p1.x - p0.x;
    const v1y = p1.y - p0.y;
    const v2x = p2.x - p1.x;
    const v2y = p2.y - p1.y;

    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < minSide || len2 < minSide) return false;

    const cross = v1x * v2y - v1y * v2x;
    if (Math.abs(cross) < 1e-3) return false;
    const sign = cross > 0 ? 1 : -1;
    if (crossSign === 0) {
      crossSign = sign;
    } else if (sign !== crossSign) {
      return false;
    }

    // Interior angle check: dot((-v1), v2) / (len1 * len2) must stay within ~[45deg..135deg]
    const dot = -v1x * v2x + -v1y * v2y;
    const cosAngle = dot / (len1 * len2);
    if (Math.abs(cosAngle) > 0.72) {
      return false;
    }
  }

  const wTop = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y);
  const wBot = Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y);
  const hLeft = Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y);
  const hRight = Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y);

  const avgW = (wTop + wBot) * 0.5;
  const avgH = (hLeft + hRight) * 0.5;
  if (avgW < minSide || avgH < minSide) return false;

  // Reject wildly trapezoidal deformations
  if (Math.min(wTop, wBot) / Math.max(wTop, wBot) < 0.45) return false;
  if (Math.min(hLeft, hRight) / Math.max(hLeft, hRight) < 0.45) return false;

  const aspect = avgW / avgH;
  if (aspect < 0.28 || aspect > 3.5) return false;

  // Reject quads hugging the outer frame edge (camera border artifact)
  const margin = 3;
  let edgeTouches = 0;
  for (const pt of q) {
    if (
      pt.x <= margin ||
      pt.y <= margin ||
      pt.x >= targetW - 1 - margin ||
      pt.y >= targetH - 1 - margin
    ) {
      edgeTouches++;
    }
  }
  const areaRatio = quadArea(q) / (targetW * targetH);
  if (edgeTouches >= 3 && areaRatio > 0.84) return false;
  if (areaRatio < 0.025 || areaRatio > 0.93) return false;

  return true;
}

function measureEdgeContrast(
  grayData: Uint8Array,
  w: number,
  h: number,
  q: Quad
): number {
  let totalDelta = 0;
  let samples = 0;
  const steps = 8;
  const stepDist = 4;

  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const nx = (-dy / len) * stepDist;
    const ny = (dx / len) * stepDist;

    for (let s = 1; s <= steps; s++) {
      const t = s / (steps + 1);
      const px = a.x + dx * t;
      const py = a.y + dy * t;

      const x1 = Math.max(0, Math.min(w - 1, Math.round(px + nx)));
      const y1 = Math.max(0, Math.min(h - 1, Math.round(py + ny)));
      const x2 = Math.max(0, Math.min(w - 1, Math.round(px - nx)));
      const y2 = Math.max(0, Math.min(h - 1, Math.round(py - ny)));

      const v1 = grayData[y1 * w + x1];
      const v2 = grayData[y2 * w + x2];
      totalDelta += Math.abs(v1 - v2);
      samples++;
    }
  }

  return samples > 0 ? totalDelta / samples : 0;
}

function scoreQuadCandidate(
  q: Quad,
  grayData: Uint8Array,
  targetW: number,
  targetH: number,
  documentAspectRatio: number
): number {
  const areaRatio = quadArea(q) / (targetW * targetH);
  const edgeContrast = measureEdgeContrast(grayData, targetW, targetH, q);

  // Reject faint desk shadows or empty background lines
  if (edgeContrast < 11) {
    return -1;
  }

  // Rectangularity: closer to 90deg corners -> higher score
  let anglePenalty = 0;
  for (let i = 0; i < 4; i++) {
    const p0 = q[i];
    const p1 = q[(i + 1) % 4];
    const p2 = q[(i + 2) % 4];
    const v1x = p1.x - p0.x;
    const v1y = p1.y - p0.y;
    const v2x = p2.x - p1.x;
    const v2y = p2.y - p1.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    const dot = (-v1x * v2x - v1y * v2y) / (len1 * len2);
    anglePenalty += Math.abs(dot);
  }
  const rectScore = Math.max(0, 1 - anglePenalty * 0.45);

  // Area score: accepts smaller ID cards (3%+) smoothly, favors well-framed 8%..72%
  const areaScore =
    areaRatio < 0.08
      ? 0.45 + (areaRatio / 0.08) * 0.35
      : areaRatio <= 0.72
        ? 0.8 + ((areaRatio - 0.08) / 0.64) * 0.2
        : Math.max(0.35, 1 - (areaRatio - 0.72) * 2.2);

  // Gentle preference for center-framed documents
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / (4 * targetW);
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / (4 * targetH);
  const centerDist = Math.hypot(cx - 0.5, cy - 0.5);
  const centerScore = Math.max(0.2, 1 - centerDist * 1.15);

  // Contrast score capped cleanly
  const contrastScore = Math.min(1, edgeContrast / 48);

  // Optional format guide bonus
  let formatScore = 0.75;
  if (documentAspectRatio > 0) {
    const wAvg =
      (Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) +
        Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y)) *
      0.5;
    const hAvg =
      (Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y) +
        Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y)) *
      0.5;
    const ratio = hAvg / Math.max(1, wAvg);
    const invRatio = wAvg / Math.max(1, hAvg);
    const diff = Math.min(
      Math.abs(ratio - documentAspectRatio),
      Math.abs(invRatio - documentAspectRatio)
    );
    formatScore = Math.max(0.25, 1 - diff * 0.65);
  }

  return (
    rectScore * 0.34 +
    contrastScore * 0.3 +
    areaScore * 0.2 +
    centerScore * 0.1 +
    formatScore * 0.06
  );
}

interface ScoredQuad {
  quad: Quad;
  score: number;
}

function collectBestQuadFromBinaryContours(
  cv: OpenCV,
  binaryOrEdgeMat: InstanceType<OpenCV['Mat']>,
  grayData: Uint8Array,
  targetW: number,
  targetH: number,
  documentAspectRatio: number,
  retrMode: number
): ScoredQuad | null {
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  const epsilons = [0.018, 0.028, 0.042, 0.058];

  let best: ScoredQuad | null = null;

  try {
    cv.findContours(
      binaryOrEdgeMat,
      contours,
      hierarchy,
      retrMode,
      cv.CHAIN_APPROX_SIMPLE
    );

    const frameArea = targetW * targetH;
    const indexed: { idx: number; area: number }[] = [];
    const numContours = contours.size();
    for (let i = 0; i < numContours; i++) {
      const c = contours.get(i);
      const area = cv.contourArea(c);
      c.delete();
      if (area >= frameArea * 0.025 && area <= frameArea * 0.94) {
        indexed.push({ idx: i, area });
      }
    }

    indexed.sort((a, b) => b.area - a.area);
    const limit = Math.min(indexed.length, 14);

    for (let k = 0; k < limit; k++) {
      const c = contours.get(indexed[k].idx);
      const hull = new cv.Mat();
      const approx = new cv.Mat();
      const hullApprox = new cv.Mat();
      try {
        const peri = cv.arcLength(c, true);
        let foundQuad: Quad | null = null;

        // Try direct approximation first
        cv.approxPolyDP(c, approx, 0.022 * peri, true);
        if (approx.rows === 4) {
          const pts: Point[] = [];
          for (let r = 0; r < 4; r++) {
            pts.push({
              x: approx.data32S[r * 2],
              y: approx.data32S[r * 2 + 1],
            });
          }
          const sorted = sortPoints(pts);
          if (isConvexAndWellFormedQuad(sorted, targetW, targetH)) {
            foundQuad = sorted;
          }
        }

        // Progressive convex-hull approximation handles rounded ID card corners cleanly
        if (!foundQuad) {
          cv.convexHull(c, hull, false, true);
          if (hull.rows >= 4) {
            const hullPeri = cv.arcLength(hull, true);
            for (const eps of epsilons) {
              cv.approxPolyDP(hull, hullApprox, eps * hullPeri, true);
              if (hullApprox.rows === 4) {
                const pts: Point[] = [];
                for (let r = 0; r < 4; r++) {
                  pts.push({
                    x: hullApprox.data32S[r * 2],
                    y: hullApprox.data32S[r * 2 + 1],
                  });
                }
                const sorted = sortPoints(pts);
                if (isConvexAndWellFormedQuad(sorted, targetW, targetH)) {
                  foundQuad = sorted;
                  break;
                }
              }
            }
          }
        }

        if (foundQuad) {
          const score = scoreQuadCandidate(
            foundQuad,
            grayData,
            targetW,
            targetH,
            documentAspectRatio
          );
          if (score > 0 && (!best || score > best.score)) {
            best = { quad: foundQuad, score };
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
    contours.delete();
    hierarchy.delete();
  }

  return best;
}

function findBestQuadViaCanny(
  cv: OpenCV,
  inputGray: InstanceType<OpenCV['Mat']>,
  grayData: Uint8Array,
  cannyLow: number,
  cannyHigh: number,
  targetW: number,
  targetH: number,
  documentAspectRatio: number,
  closeSize = 5
): ScoredQuad | null {
  const edges = new cv.Mat();
  const closed = new cv.Mat();
  const dilateKernel = cv.Mat.ones(3, 3, cv.CV_8U);
  const closeKernel = cv.Mat.ones(closeSize, closeSize, cv.CV_8U);

  try {
    cv.Canny(inputGray, edges, cannyLow, cannyHigh);
    cv.dilate(edges, edges, dilateKernel);
    cv.morphologyEx(edges, closed, cv.MORPH_CLOSE, closeKernel);

    const extBest = collectBestQuadFromBinaryContours(
      cv,
      closed,
      grayData,
      targetW,
      targetH,
      documentAspectRatio,
      cv.RETR_EXTERNAL
    );
    if (extBest && extBest.score >= 0.72) {
      return extBest;
    }

    const listBest = collectBestQuadFromBinaryContours(
      cv,
      closed,
      grayData,
      targetW,
      targetH,
      documentAspectRatio,
      cv.RETR_LIST
    );

    if (extBest && listBest) {
      return extBest.score >= listBest.score ? extBest : listBest;
    }
    return extBest || listBest;
  } finally {
    edges.delete();
    closed.delete();
    dilateKernel.delete();
    closeKernel.delete();
  }
}

function findBestQuadViaAdaptiveSilhouette(
  cv: OpenCV,
  blurredGray: InstanceType<OpenCV['Mat']>,
  grayData: Uint8Array,
  targetW: number,
  targetH: number,
  documentAspectRatio: number
): ScoredQuad | null {
  const binInv = new cv.Mat();
  const binPos = new cv.Mat();
  const closeKernel = cv.Mat.ones(5, 5, cv.CV_8U);

  try {
    cv.adaptiveThreshold(
      blurredGray,
      binInv,
      255,
      cv.ADAPTIVE_THRESH_GAUSSIAN_C,
      cv.THRESH_BINARY_INV,
      21,
      6
    );
    cv.morphologyEx(binInv, binInv, cv.MORPH_CLOSE, closeKernel);
    const invBest = collectBestQuadFromBinaryContours(
      cv,
      binInv,
      grayData,
      targetW,
      targetH,
      documentAspectRatio,
      cv.RETR_EXTERNAL
    );

    cv.adaptiveThreshold(
      blurredGray,
      binPos,
      255,
      cv.ADAPTIVE_THRESH_GAUSSIAN_C,
      cv.THRESH_BINARY,
      21,
      -6
    );
    cv.morphologyEx(binPos, binPos, cv.MORPH_CLOSE, closeKernel);
    const posBest = collectBestQuadFromBinaryContours(
      cv,
      binPos,
      grayData,
      targetW,
      targetH,
      documentAspectRatio,
      cv.RETR_EXTERNAL
    );

    if (invBest && posBest) {
      return invBest.score >= posBest.score ? invBest : posBest;
    }
    return invBest || posBest;
  } finally {
    binInv.delete();
    binPos.delete();
    closeKernel.delete();
  }
}

function computeLaplacianSharpness(
  cv: OpenCV,
  grayMat: InstanceType<OpenCV['Mat']>
): number {
  const w = grayMat.cols;
  const h = grayMat.rows;
  const roiW = Math.max(16, Math.round(w * 0.64));
  const roiH = Math.max(16, Math.round(h * 0.64));
  const roiX = Math.max(0, Math.floor((w - roiW) / 2));
  const roiY = Math.max(0, Math.floor((h - roiH) / 2));

  const roiRect = new cv.Rect(roiX, roiY, roiW, roiH);
  const roi = grayMat.roi(roiRect);
  const lap = new cv.Mat();
  const mean = new cv.Mat();
  const stddev = new cv.Mat();

  try {
    cv.Laplacian(roi, lap, cv.CV_64F);
    cv.meanStdDev(lap, mean, stddev);
    const sd = stddev.data64F[0] || 0;
    return sd * sd;
  } catch {
    return 0;
  } finally {
    roi.delete();
    lap.delete();
    mean.delete();
    stddev.delete();
  }
}

function scaleQuad(quad: Quad, ratio: number): Quad {
  return [
    { x: quad[0].x * ratio, y: quad[0].y * ratio },
    { x: quad[1].x * ratio, y: quad[1].y * ratio },
    { x: quad[2].x * ratio, y: quad[2].y * ratio },
    { x: quad[3].x * ratio, y: quad[3].y * ratio },
  ];
}

/**
 * Downscales source canvas/video frame to height=440 and detects document or ID card
 * quadrilateral using multi-pass local OpenCV (median-denoised Otsu Canny,
 * adaptive silhouette morphological closing, and Lab chroma/luminance fallback).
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
    return {
      quad: null,
      scaledWidth: srcWidth,
      scaledHeight: srcHeight,
      sharpness: 0,
    };
  }

  const targetH = 440;
  const ratio = srcHeight / targetH;
  const targetW = Math.max(1, Math.round(srcWidth / ratio));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = targetW;
  workCanvas.height = targetH;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      quad: null,
      scaledWidth: srcWidth,
      scaledHeight: srcHeight,
      sharpness: 0,
    };
  }

  ctx.drawImage(source, 0, 0, targetW, targetH);
  const imgData = ctx.getImageData(0, 0, targetW, targetH);

  const srcMat = cv.matFromImageData(imgData);
  const gray = new cv.Mat();
  const medianGray = new cv.Mat();
  const blurred = new cv.Mat();
  const otsuTmp = new cv.Mat();

  try {
    cv.cvtColor(srcMat, gray, cv.COLOR_RGBA2GRAY);
    const sharpness = computeLaplacianSharpness(cv, gray);

    cv.medianBlur(gray, medianGray, 5);
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
    const grayData = new Uint8Array(blurred.data);

    const otsuThresh = cv.threshold(
      medianGray,
      otsuTmp,
      0,
      255,
      cv.THRESH_BINARY | cv.THRESH_OTSU
    );
    const lowCanny = Math.max(20, Math.round(otsuThresh * 0.42));
    const highCanny = Math.max(70, Math.round(otsuThresh * 1.05));

    // Pass 1: Median-blurred Otsu-calibrated Canny (erases wood-grain/desk noise, keeps crisp card edges)
    let best = findBestQuadViaCanny(
      cv,
      medianGray,
      grayData,
      lowCanny,
      highCanny,
      targetW,
      targetH,
      documentAspectRatio,
      5
    );

    // Pass 2: Adaptive threshold + morph close outer silhouette (immune to photo/text inside ID cards)
    if (!best || best.score < 0.72) {
      const adaptCandidate = findBestQuadViaAdaptiveSilhouette(
        cv,
        medianGray,
        grayData,
        targetW,
        targetH,
        documentAspectRatio
      );
      if (adaptCandidate && (!best || adaptCandidate.score > best.score)) {
        best = adaptCandidate;
      }
    }

    // Pass 3: Sensitive sharpened grayscale + Lab chroma edge fallback for colored cards on desks
    if (!best || best.score < 0.62) {
      const sharpened = new cv.Mat();
      const rgb = new cv.Mat();
      const lab = new cv.Mat();
      const labChannels = new cv.MatVector();
      try {
        cv.addWeighted(gray, 1.75, blurred, -0.75, 0, sharpened);
        const sharpCandidate = findBestQuadViaCanny(
          cv,
          sharpened,
          grayData,
          32,
          100,
          targetW,
          targetH,
          documentAspectRatio,
          5
        );
        if (sharpCandidate && (!best || sharpCandidate.score > best.score)) {
          best = sharpCandidate;
        }

        if (!best || best.score < 0.62) {
          cv.cvtColor(srcMat, rgb, cv.COLOR_RGBA2RGB);
          cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab);
          cv.split(lab, labChannels);
          for (let ch = 1; ch <= 2; ch++) {
            const channelMat = labChannels.get(ch);
            const chBlur = new cv.Mat();
            try {
              cv.medianBlur(channelMat, chBlur, 5);
              const chCandidate = findBestQuadViaCanny(
                cv,
                chBlur,
                grayData,
                24,
                75,
                targetW,
                targetH,
                documentAspectRatio,
                5
              );
              if (chCandidate && (!best || chCandidate.score > best.score)) {
                best = chCandidate;
              }
            } finally {
              channelMat.delete();
              chBlur.delete();
            }
          }
        }
      } finally {
        sharpened.delete();
        rgb.delete();
        lab.delete();
        labChannels.delete();
      }
    }

    const finalQuad = best && best.score >= 0.42 ? scaleQuad(best.quad, ratio) : null;

    return {
      quad: finalQuad,
      scaledWidth: srcWidth,
      scaledHeight: srcHeight,
      sharpness,
    };
  } finally {
    srcMat.delete();
    gray.delete();
    medianGray.delete();
    blurred.delete();
    otsuTmp.delete();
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
