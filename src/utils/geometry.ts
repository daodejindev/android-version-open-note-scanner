import { AppSettings } from '../types/scanner';

export interface BoxBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function resolveDocumentAspectRatio(settings: AppSettings): number {
  if (settings.documentPageFormat === '0.0001') {
    if (settings.customPageFormatWidth > 0 && settings.customPageFormatHeight > 0) {
      return settings.customPageFormatHeight / settings.customPageFormatWidth;
    }
    return 0;
  }
  const parsed = parseFloat(settings.documentPageFormat);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Port of Utils.getDocumentArea for portrait/display coordinates (width, height).
 */
export function getDocumentArea(
  width: number,
  height: number,
  documentAspectRatio: number
): BoxBounds | null {
  if (documentAspectRatio <= 0) {
    return null;
  }

  const imageRatio = height / width;
  let leftPos: number;
  let topPos: number;
  let rightPos: number;
  let bottomPos: number;

  if (imageRatio >= documentAspectRatio) {
    const docWidth = width - width / 10;
    const docHeight = docWidth * documentAspectRatio;
    leftPos = width / 20;
    rightPos = width - leftPos;
    topPos = Math.floor((height - docHeight) / 2);
    bottomPos = height - topPos;
  } else {
    const docHeight = height - height / 5;
    const docWidth = docHeight / documentAspectRatio;
    topPos = height / 10;
    bottomPos = height - topPos;
    leftPos = Math.floor((width - docWidth) / 2);
    rightPos = width - leftPos;
  }

  return {
    left: leftPos,
    top: topPos,
    right: rightPos,
    bottom: bottomPos,
  };
}

/**
 * Port of Utils.getHotArea: inner area inside which detected document corners must lie.
 */
export function getHotArea(
  width: number,
  height: number,
  documentAspectRatio: number
): BoxBounds {
  if (documentAspectRatio <= 0) {
    const baseMeasureX = Math.floor(width / 4);
    const baseMeasureY = Math.floor(height / 4);
    const baseMeasure = Math.min(baseMeasureX, baseMeasureY);
    return {
      left: Math.floor(width / 2 - baseMeasure),
      top: Math.floor(height / 2 - baseMeasure),
      right: Math.floor(width / 2 + baseMeasure),
      bottom: Math.floor(height / 2 + baseMeasure),
    };
  }

  const docArea = getDocumentArea(width, height, documentAspectRatio)!;
  const hotOffset = Math.floor(Math.min(width, height) / 10);
  return {
    left: docArea.left + hotOffset,
    top: docArea.top + hotOffset,
    right: docArea.right - hotOffset,
    bottom: docArea.bottom - hotOffset,
  };
}
