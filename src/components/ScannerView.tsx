import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Folder,
  Palette,
  Zap,
  Settings as SettingsIcon,
  Camera,
  RotateCcw,
  RotateCw,
  Crop,
  Check,
  Maximize2,
  X,
  Plus,
  FileText,
  ArrowLeft,
  Scan,
  Focus,
  Sparkles,
  Sun,
  Crosshair,
  RefreshCw,
} from 'lucide-react';
import { AppSettings, Quad, ScannedDoc, ScannedPage } from '../types/scanner';
import {
  getDocumentArea,
  resolveDocumentAspectRatio,
} from '../utils/geometry';
import {
  detectPreviewDocument,
  processScannedImage,
} from '../utils/imageProcessor';
import { buildPdfDataUrlFromPages } from '../utils/pdfHelper';
import { ensureOpenCV } from '../utils/opencvLoader';
import {
  rotateCanvas,
  rotateQuadCoords,
  RotationDegrees,
} from '../utils/rotateHelper';
import { buildCustomFileName, createFileName } from '../utils/storage';
import {
  ackEmbeddedPreviewFrame,
  captureEmbeddedHighResPhotoDetailed,
  focusEmbeddedCameraAt,
  hasEmbeddedCamera,
  setEmbeddedCameraViewport,
  startEmbeddedCamera,
  stopEmbeddedCamera,
  subscribeEmbeddedCamera,
  toggleEmbeddedTorch,
} from '../utils/localFileSaver';
import { SaveDocumentDialog } from './Dialogs';
import appIconImg from '../assets/images/open_scanner_icon_1796666393579.jpg';
import sampleNoteImg from '../assets/images/sample_handwritten_note_1796547699795.jpg';
import sampleReceiptImg from '../assets/images/sample_printed_receipt_1796547699384.jpg';

export interface RescanTarget {
  doc: ScannedDoc;
  pageIndex: number;
}

interface ScannerViewProps {
  settings: AppSettings;
  documentCount: number;
  rescanTarget?: RescanTarget | null;
  onUpdateSettings: (next: AppSettings) => void;
  onSaveDocument: (doc: ScannedDoc) => Promise<void>;
  onReplaceRescannedDoc?: (updated: ScannedDoc) => Promise<void>;
  onCancelRescan?: () => void;
  onOpenGallery: () => void;
  onOpenSettings: () => void;
  onToast: (message: string) => void;
}

interface ViewBoxSize {
  width: number;
  height: number;
  srcWidth: number;
  srcHeight: number;
  offsetX: number;
  offsetY: number;
}

const EMPTY_VIEW_BOX: ViewBoxSize = {
  width: 0,
  height: 0,
  srcWidth: 0,
  srcHeight: 0,
  offsetX: 0,
  offsetY: 0,
};

interface BatchPage {
  id: string;
  dataUrl: string;
  originalDataUrl: string;
  sourceQuad: Quad | null;
  thumbnailUrl: string;
  width: number;
  height: number;
  format: 'jpg' | 'png';
  colorMode: boolean;
}

interface ExtendedTrackCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  focusMode?: string[];
  exposureMode?: string[];
  whiteBalanceMode?: string[];
}

interface ExtendedConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
  focusMode?: string;
  exposureMode?: string;
  whiteBalanceMode?: string;
  pointsOfInterest?: Array<{ x: number; y: number }>;
}

interface PhotoCapabilitiesLike {
  imageWidth?: { min?: number; max?: number; step?: number };
  imageHeight?: { min?: number; max?: number; step?: number };
  fillLightMode?: string[];
}

interface ImageCaptureLike {
  getPhotoCapabilities?: () => Promise<PhotoCapabilitiesLike>;
  takePhoto: (settings?: {
    imageWidth?: number;
    imageHeight?: number;
    fillLightMode?: string;
  }) => Promise<Blob>;
}

function getImageCaptureConstructor():
  | (new (track: MediaStreamTrack) => ImageCaptureLike)
  | null {
  const ctor = (
    window as unknown as {
      ImageCapture?: new (track: MediaStreamTrack) => ImageCaptureLike;
    }
  ).ImageCapture;
  return typeof ctor === 'function' ? ctor : null;
}

function buildFallbackQuad(w: number, h: number): Quad {
  return [
    { x: w * 0.1, y: h * 0.1 },
    { x: w * 0.9, y: h * 0.1 },
    { x: w * 0.9, y: h * 0.9 },
    { x: w * 0.1, y: h * 0.9 },
  ];
}

function computeQuadDrift(
  a: Quad,
  b: Quad,
  srcW: number,
  srcH: number
): number {
  const diag = Math.max(1, Math.hypot(srcW, srcH));
  let maxDist = 0;
  for (let i = 0; i < 4; i++) {
    const d = Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y);
    if (d > maxDist) maxDist = d;
  }
  return maxDist / diag;
}

async function pickBestPrimaryRearDeviceId(): Promise<string | undefined> {
  try {
    if (!navigator.mediaDevices?.enumerateDevices) return undefined;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videos = devices.filter((d) => d.kind === 'videoinput');
    if (videos.length <= 1) return videos[0]?.deviceId || undefined;

    const nonAuxRear = videos.filter((d) => {
      const label = d.label.toLowerCase();
      if (!label) return false;
      const isFront = /\b(front|user|selfie|facetime)\b/.test(label);
      const isAux = /\b(macro|wide|ultra|tele|depth|ir|tof|0\.5|0\.6)\b/.test(
        label
      );
      return !isFront && !isAux;
    });

    const explicitPrimary = nonAuxRear.find((d) =>
      /(back|rear|environment|camera2\s*0|main|primary)/.test(
        d.label.toLowerCase()
      )
    );
    if (explicitPrimary) return explicitPrimary.deviceId;
    if (nonAuxRear[0]) return nonAuxRear[0].deviceId;

    const anyRear = videos.find((d) =>
      /(back|rear|environment)/.test(d.label.toLowerCase())
    );
    return anyRear?.deviceId;
  } catch {
    return undefined;
  }
}

export const ScannerView: React.FC<ScannerViewProps> = ({
  settings,
  documentCount,
  rescanTarget = null,
  onUpdateSettings,
  onSaveDocument,
  onReplaceRescannedDoc,
  onCancelRescan,
  onOpenGallery,
  onOpenSettings,
  onToast,
}) => {
  const rescanExistingPage = rescanTarget
    ? rescanTarget.doc.pages[rescanTarget.pageIndex] ?? rescanTarget.doc
    : null;
  const [colorMode, setColorMode] = useState(
    rescanExistingPage ? rescanExistingPage.colorMode : true
  );
  const [flashMode, setFlashMode] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [flyingThumb, setFlyingThumb] = useState<string | null>(null);

  const [sourceMode, setSourceMode] = useState<'camera' | 'image'>('camera');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);
  const [detectedQuad, setDetectedQuad] = useState<Quad | null>(null);
  const [draggingCorner, setDraggingCorner] = useState<number | null>(null);
  const [cvReady, setCvReady] = useState(false);
  const [isPageVisible, setIsPageVisible] = useState(
    typeof document !== 'undefined' ? !document.hidden : true
  );
  const [focusIndicator, setFocusIndicator] = useState<{
    x: number;
    y: number;
    status: 'focusing' | 'locked';
    key: number;
  } | null>(null);
  const [autoCaptureStage, setAutoCaptureStage] = useState<
    'idle' | 'stabilizing' | 'focusing' | 'locked'
  >('idle');

  const [batchPages, setBatchPages] = useState<BatchPage[]>([]);
  const [pendingFinalize, setPendingFinalize] = useState<{
    pages: BatchPage[];
    defaultBaseName: string;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorBusyRef = useRef(false);
  const skipNextImageAutoDetectRef = useRef(false);
  const lastAutoFocusRef = useRef<{
    ts: number;
    x: number;
    y: number;
    locked: boolean;
    userPlaced: boolean;
  }>({
    ts: 0,
    x: 0.5,
    y: 0.5,
    locked: false,
    userPlaced: false,
  });
  const stableQuadTrackerRef = useRef<{
    quad: Quad | null;
    count: number;
    srcW: number;
    srcH: number;
  }>({ quad: null, count: 0, srcW: 0, srcH: 0 });
  const autoCaptureCooldownUntilRef = useRef<number>(Date.now() + 1800);
  const autoCaptureLockInProgressRef = useRef(false);
  const focusIndicatorTimerRef = useRef<number | null>(null);
  const focusRestoreTimerRef = useRef<number | null>(null);
  const autoDetectBorders = settings.autoDetectBorders;
  const autoDetectBordersRef = useRef(autoDetectBorders);
  autoDetectBordersRef.current = autoDetectBorders;
  const autoCaptureEnabled = settings.autoCapture !== false;
  const autoCaptureEnabledRef = useRef(autoCaptureEnabled);
  autoCaptureEnabledRef.current = autoCaptureEnabled;

  const [isCameraStreaming, setIsCameraStreaming] = useState(false);
  const [isNativeCapturePending, setIsNativeCapturePending] = useState(false);
  const isCameraStreamingRef = useRef(false);
  const isCapturingPhotoRef = useRef(false);
  const activeBlobUrlRef = useRef<string | null>(null);
  const sourceModeRef = useRef(sourceMode);
  sourceModeRef.current = sourceMode;
  const embeddedCameraAvailable = hasEmbeddedCamera();

  const [viewBox, setViewBox] = useState<ViewBoxSize>(EMPTY_VIEW_BOX);
  const viewBoxRef = useRef<ViewBoxSize>(EMPTY_VIEW_BOX);
  viewBoxRef.current = viewBox;
  const detectedQuadRef = useRef<Quad | null>(null);
  detectedQuadRef.current = detectedQuad;

  const docAspectRatio = resolveDocumentAspectRatio(settings);
  const docAspectRatioRef = useRef(docAspectRatio);
  docAspectRatioRef.current = docAspectRatio;
  const saveAsPng = settings.exportFormat === 'png' || settings.savePng;
  const exportFormatUpper =
    settings.exportFormat === 'png'
      ? 'PNG'
      : settings.exportFormat === 'jpeg'
        ? 'JPEG'
        : 'PDF';

  useEffect(() => {
    let active = true;
    ensureOpenCV()
      .then(() => {
        if (active) setCvReady(true);
      })
      .catch(() => {
        if (active) onToast("Erreur d'initialisation du moteur OpenCV local");
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  const recomputeViewBox = useCallback((srcW: number, srcH: number) => {
    const el = containerRef.current;
    if (!el || srcW <= 0 || srcH <= 0) return;
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    if (cw <= 0 || ch <= 0) return;
    const scale = Math.min(cw / srcW, ch / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const offsetX = (cw - drawW) / 2;
    const offsetY = (ch - drawH) / 2;
    setViewBox((prev) => {
      if (
        Math.abs(prev.width - drawW) < 0.5 &&
        Math.abs(prev.height - drawH) < 0.5 &&
        prev.srcWidth === srcW &&
        prev.srcHeight === srcH &&
        Math.abs(prev.offsetX - offsetX) < 0.5 &&
        Math.abs(prev.offsetY - offsetY) < 0.5
      ) {
        return prev;
      }
      return {
        width: drawW,
        height: drawH,
        srcWidth: srcW,
        srcHeight: srcH,
        offsetX,
        offsetY,
      };
    });
  }, []);

  const syncNativeViewport = useCallback(() => {
    if (!embeddedCameraAvailable || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const ww = Math.max(1, window.innerWidth);
    const wh = Math.max(1, window.innerHeight);
    if (rect.width <= 0 || rect.height <= 0) return;
    setEmbeddedCameraViewport(
      rect.left / ww,
      rect.top / wh,
      rect.width / ww,
      rect.height / wh
    );
  }, [embeddedCameraAvailable]);

  useEffect(() => {
    const handleVisibility = () => {
      setIsPageVisible(!document.hidden);
    };
    const handlePageHide = () => setIsPageVisible(false);
    const handlePageShow = () => setIsPageVisible(!document.hidden);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);

  const shouldCameraBeActive =
    sourceMode === 'camera' &&
    !pendingFinalize &&
    isPageVisible;
  const shouldCameraBeActiveRef = useRef(shouldCameraBeActive);
  shouldCameraBeActiveRef.current = shouldCameraBeActive;

  // Make WebView root layers transparent while native CameraX preview is behind the viewfinder
  const transparentPreviewActive =
    embeddedCameraAvailable &&
    shouldCameraBeActive &&
    !cameraError;

  useEffect(() => {
    if (!embeddedCameraAvailable) return;
    const htmlEl = document.documentElement;
    const bodyEl = document.body;
    const rootEl = document.getElementById('root');
    if (transparentPreviewActive) {
      htmlEl.style.backgroundColor = 'transparent';
      bodyEl.style.backgroundColor = 'transparent';
      if (rootEl) rootEl.style.backgroundColor = 'transparent';
    } else {
      htmlEl.style.backgroundColor = '';
      bodyEl.style.backgroundColor = '';
      if (rootEl) rootEl.style.backgroundColor = '';
    }
    return () => {
      htmlEl.style.backgroundColor = '';
      bodyEl.style.backgroundColor = '';
      if (rootEl) rootEl.style.backgroundColor = '';
    };
  }, [embeddedCameraAvailable, transparentPreviewActive]);

  const configureContinuousFocus = useCallback(async (track?: MediaStreamTrack) => {
    if (!track) return;
    try {
      const caps = track.getCapabilities?.() as ExtendedTrackCapabilities | undefined;
      if (!caps) return;
      const adv: ExtendedConstraintSet = {};
      if (caps.focusMode?.includes('continuous')) {
        adv.focusMode = 'continuous';
      }
      if (caps.exposureMode?.includes('continuous')) {
        adv.exposureMode = 'continuous';
      }
      if (caps.whiteBalanceMode?.includes('continuous')) {
        adv.whiteBalanceMode = 'continuous';
      }
      if (caps.frameRate?.max && caps.frameRate.max >= 24) {
        adv.frameRate = Math.min(30, Math.round(caps.frameRate.max));
      }
      if (Object.keys(adv).length > 0) {
        await track.applyConstraints({ advanced: [adv] });
      }
    } catch {
      // Device/browser does not support advanced focus constraints
    }
  }, []);

  const releaseActiveBlobUrl = useCallback(() => {
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      releaseActiveBlobUrl();
    };
  }, [releaseActiveBlobUrl]);

  const loadSampleOrFile = useCallback(
    (srcUrl: string, isBlobUrl = false) => {
      if (!srcUrl || srcUrl === 'data:,') {
        onToast('Image invalide ou vide');
        return;
      }
      const img = new Image();
      if (srcUrl.startsWith('http://') || srcUrl.startsWith('https://')) {
        try {
          const parsed = new URL(srcUrl, window.location.origin);
          if (parsed.origin !== window.location.origin) {
            img.crossOrigin = 'anonymous';
          }
        } catch {
          // Relative URL
        }
      }
      img.onload = () => {
        const nw = img.naturalWidth || img.width;
        const nh = img.naturalHeight || img.height;
        if (nw <= 0 || nh <= 0) {
          if (isBlobUrl) URL.revokeObjectURL(srcUrl);
          onToast("Impossible de décoder l'image capturée");
          return;
        }
        if (isBlobUrl) {
          if (activeBlobUrlRef.current && activeBlobUrlRef.current !== srcUrl) {
            URL.revokeObjectURL(activeBlobUrlRef.current);
          }
          activeBlobUrlRef.current = srcUrl;
        } else {
          releaseActiveBlobUrl();
        }
        setLoadedImage(img);
        setSourceMode('image');
      };
      img.onerror = () => {
        if (isBlobUrl) {
          URL.revokeObjectURL(srcUrl);
        }
        onToast("Impossible de charger l'image capturée");
      };
      img.src = srcUrl;
    },
    [onToast, releaseActiveBlobUrl]
  );

  const stopCamera = useCallback(() => {
    if (focusIndicatorTimerRef.current !== null) {
      clearTimeout(focusIndicatorTimerRef.current);
      focusIndicatorTimerRef.current = null;
    }
    if (focusRestoreTimerRef.current !== null) {
      clearTimeout(focusRestoreTimerRef.current);
      focusRestoreTimerRef.current = null;
    }
    isCameraStreamingRef.current = false;
    setIsCameraStreaming(false);
    setFocusIndicator(null);
    setAutoCaptureStage('idle');
    stableQuadTrackerRef.current = { quad: null, count: 0, srcW: 0, srcH: 0 };
    autoCaptureLockInProgressRef.current = false;

    if (sourceModeRef.current === 'camera') {
      setDetectedQuad(null);
      setViewBox(EMPTY_VIEW_BOX);
    }

    if (embeddedCameraAvailable) {
      stopEmbeddedCamera();
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, [embeddedCameraAvailable]);

  const handleCaptureCamera = useCallback(
    async (skipAutofocus = false) => {
      if (isProcessing || isCapturingPhotoRef.current) return;

      if (embeddedCameraAvailable) {
        isCapturingPhotoRef.current = true;
        setIsNativeCapturePending(true);
        setAutoCaptureStage('locked');
        try {
          const result = await captureEmbeddedHighResPhotoDetailed(skipAutofocus);
          if (result.dataUrl) {
            loadSampleOrFile(result.dataUrl);
          } else {
            onToast(
              result.error
                ? `Échec de la capture haute résolution (${result.error})`
                : 'Échec de la capture haute résolution'
            );
          }
        } catch {
          onToast('Échec de la capture haute résolution');
        } finally {
          setIsNativeCapturePending(false);
          isCapturingPhotoRef.current = false;
          autoCaptureLockInProgressRef.current = false;
          setAutoCaptureStage('idle');
        }
        return;
      }

      const track = streamRef.current?.getVideoTracks()[0];
      const ImageCaptureCtor = getImageCaptureConstructor();

      if (track && track.readyState === 'live' && ImageCaptureCtor) {
        isCapturingPhotoRef.current = true;
        setIsProcessing(true);
        try {
          const ic = new ImageCaptureCtor(track);
          const photoCaps = await ic
            .getPhotoCapabilities?.()
            .catch(() => undefined);
          const maxPhotoW = photoCaps?.imageWidth?.max ?? 0;
          const maxPhotoH = photoCaps?.imageHeight?.max ?? 0;

          if (!skipAutofocus) {
            try {
              const caps = track.getCapabilities?.() as
                | ExtendedTrackCapabilities
                | undefined;
              const q = detectedQuadRef.current;
              const vb = viewBoxRef.current;
              let cx = lastAutoFocusRef.current.x;
              let cy = lastAutoFocusRef.current.y;
              if (
                !lastAutoFocusRef.current.userPlaced &&
                q &&
                vb.srcWidth > 0 &&
                vb.srcHeight > 0
              ) {
                cx = Math.max(
                  0.08,
                  Math.min(
                    0.92,
                    (q[0].x + q[1].x + q[2].x + q[3].x) / (4 * vb.srcWidth)
                  )
                );
                cy = Math.max(
                  0.08,
                  Math.min(
                    0.92,
                    (q[0].y + q[1].y + q[2].y + q[3].y) / (4 * vb.srcHeight)
                  )
                );
              }
              if (caps) {
                const adv: ExtendedConstraintSet = {
                  pointsOfInterest: [{ x: cx, y: cy }],
                };
                if (caps.focusMode?.includes('single-shot')) {
                  adv.focusMode = 'single-shot';
                } else if (caps.focusMode?.includes('continuous')) {
                  adv.focusMode = 'continuous';
                }
                await track.applyConstraints({ advanced: [adv] });
                await new Promise((r) => setTimeout(r, 260));
              }
            } catch {
              // Proceed to capture
            }
          }

          let blob: Blob;
          try {
            if (maxPhotoW > 0 && maxPhotoH > 0) {
              blob = await ic.takePhoto({
                imageWidth: maxPhotoW,
                imageHeight: maxPhotoH,
              });
            } else {
              blob = await ic.takePhoto();
            }
          } catch {
            blob = await ic.takePhoto();
          }

          const blobUrl = URL.createObjectURL(blob);
          loadSampleOrFile(blobUrl, true);
          return;
        } catch {
          // Fall through to video frame fallback on browsers without ImageCapture
        } finally {
          setIsProcessing(false);
          isCapturingPhotoRef.current = false;
          autoCaptureLockInProgressRef.current = false;
        }
      }

      const video = videoRef.current;
      if (video && video.videoWidth > 0) {
        const snap = document.createElement('canvas');
        snap.width = video.videoWidth;
        snap.height = video.videoHeight;
        const sCtx = snap.getContext('2d');
        if (sCtx) {
          sCtx.drawImage(video, 0, 0);
          const dataUrl = snap.toDataURL('image/jpeg', 0.96);
          snap.width = 0;
          snap.height = 0;
          loadSampleOrFile(dataUrl);
        }
      } else {
        onToast('Caméra indisponible — testez un exemple ci-dessus');
      }
      autoCaptureLockInProgressRef.current = false;
    },
    [
      embeddedCameraAvailable,
      isProcessing,
      loadSampleOrFile,
      onToast,
    ]
  );

  const triggerFocusAtPoint = useCallback(
    async (
      nx: number,
      ny: number,
      showReticle: boolean,
      userPlaced = false
    ): Promise<boolean> => {
      const clampedX = Math.max(0.06, Math.min(0.94, nx));
      const clampedY = Math.max(0.06, Math.min(0.94, ny));
      lastAutoFocusRef.current = {
        ts: Date.now(),
        x: clampedX,
        y: clampedY,
        locked: false,
        userPlaced,
      };

      if (showReticle) {
        if (focusIndicatorTimerRef.current !== null) {
          clearTimeout(focusIndicatorTimerRef.current);
        }
        setFocusIndicator({
          x: clampedX,
          y: clampedY,
          status: 'focusing',
          key: Date.now(),
        });
      }

      let focusOk = false;
      if (embeddedCameraAvailable) {
        const vb = viewBoxRef.current;
        const el = containerRef.current;
        let pvNormX = clampedX;
        let pvNormY = clampedY;
        if (el && vb.width > 0 && vb.height > 0 && el.clientWidth > 0 && el.clientHeight > 0) {
          pvNormX = (vb.offsetX + clampedX * vb.width) / el.clientWidth;
          pvNormY = (vb.offsetY + clampedY * vb.height) / el.clientHeight;
        }
        focusOk = await focusEmbeddedCameraAt(pvNormX, pvNormY);
      } else {
        const track = streamRef.current?.getVideoTracks()[0];
        if (track) {
          try {
            const caps = track.getCapabilities?.() as
              | ExtendedTrackCapabilities
              | undefined;
            const adv: ExtendedConstraintSet = {
              pointsOfInterest: [{ x: clampedX, y: clampedY }],
            };
            if (caps?.focusMode?.includes('single-shot')) {
              adv.focusMode = 'single-shot';
            } else if (caps?.focusMode?.includes('continuous')) {
              adv.focusMode = 'continuous';
            }
            await track.applyConstraints({ advanced: [adv] });
            await new Promise((r) => setTimeout(r, 280));
            focusOk = true;

            if (
              caps?.focusMode?.includes('single-shot') &&
              caps?.focusMode?.includes('continuous')
            ) {
              if (focusRestoreTimerRef.current !== null) {
                clearTimeout(focusRestoreTimerRef.current);
              }
              focusRestoreTimerRef.current = window.setTimeout(() => {
                if (shouldCameraBeActiveRef.current) {
                  configureContinuousFocus(streamRef.current?.getVideoTracks()[0]);
                }
              }, 1100);
            }
          } catch {
            focusOk = true;
          }
        }
      }

      lastAutoFocusRef.current = {
        ts: Date.now(),
        x: clampedX,
        y: clampedY,
        locked: focusOk,
        userPlaced,
      };

      if (showReticle) {
        setFocusIndicator((prev) =>
          prev ? { ...prev, status: focusOk ? 'locked' : 'focusing' } : null
        );
        focusIndicatorTimerRef.current = window.setTimeout(() => {
          setFocusIndicator(null);
        }, 950);
      }

      return focusOk;
    },
    [configureContinuousFocus, embeddedCameraAvailable]
  );

  const evaluateFrameDetection = useCallback(
    (
      source: HTMLVideoElement | HTMLImageElement,
      srcW: number,
      srcH: number
    ) => {
      if (
        !shouldCameraBeActiveRef.current ||
        !isCameraStreamingRef.current ||
        isCapturingPhotoRef.current ||
        isProcessing ||
        pendingFinalize
      ) {
        return;
      }

      recomputeViewBox(srcW, srcH);
      if (!autoDetectBordersRef.current || !cvReady) {
        setDetectedQuad(null);
        setAutoCaptureStage('idle');
        return;
      }

      const det = detectPreviewDocument(
        source,
        srcW,
        srcH,
        docAspectRatioRef.current
      );
      setDetectedQuad(det.quad);

      const now = Date.now();
      const sharpness = det.sharpness ?? 0;

      if (!det.quad) {
        stableQuadTrackerRef.current = { quad: null, count: 0, srcW, srcH };
        setAutoCaptureStage('idle');
        if (
          sharpness < 26 &&
          now - lastAutoFocusRef.current.ts > 2600 &&
          !autoCaptureLockInProgressRef.current
        ) {
          triggerFocusAtPoint(0.5, 0.5, false, false);
        }
        return;
      }

      // Track stability across consecutive frames
      const prevTracker = stableQuadTrackerRef.current;
      let nextCount = 1;
      if (
        prevTracker.quad &&
        prevTracker.srcW === srcW &&
        prevTracker.srcH === srcH
      ) {
        const drift = computeQuadDrift(prevTracker.quad, det.quad, srcW, srcH);
        if (drift < 0.024) {
          nextCount = prevTracker.count + 1;
        }
      }
      stableQuadTrackerRef.current = {
        quad: det.quad,
        count: nextCount,
        srcW,
        srcH,
      };

      const quadCenterX = Math.max(
        0.08,
        Math.min(
          0.92,
          (det.quad[0].x + det.quad[1].x + det.quad[2].x + det.quad[3].x) /
            (4 * srcW)
        )
      );
      const quadCenterY = Math.max(
        0.08,
        Math.min(
          0.92,
          (det.quad[0].y + det.quad[1].y + det.quad[2].y + det.quad[3].y) /
            (4 * srcH)
        )
      );

      // Keep AF aligned with document unless user explicitly tapped a custom focus point recently
      const userTapActive =
        lastAutoFocusRef.current.userPlaced &&
        now - lastAutoFocusRef.current.ts < 3500;
      const focusTargetX = userTapActive ? lastAutoFocusRef.current.x : quadCenterX;
      const focusTargetY = userTapActive ? lastAutoFocusRef.current.y : quadCenterY;
      const focusMoved = Math.hypot(
        focusTargetX - lastAutoFocusRef.current.x,
        focusTargetY - lastAutoFocusRef.current.y
      );

      if (
        !userTapActive &&
        !autoCaptureLockInProgressRef.current &&
        now - lastAutoFocusRef.current.ts > 2000 &&
        (focusMoved > 0.12 || sharpness < 32)
      ) {
        triggerFocusAtPoint(focusTargetX, focusTargetY, false, false);
      }

      if (
        !autoCaptureEnabledRef.current ||
        autoCaptureLockInProgressRef.current ||
        now < autoCaptureCooldownUntilRef.current
      ) {
        setAutoCaptureStage(nextCount >= 2 ? 'stabilizing' : 'idle');
        return;
      }

      if (nextCount < 2) {
        setAutoCaptureStage('stabilizing');
        return;
      }

      const sharpEnough = sharpness >= 34;
      if (!sharpEnough) {
        setAutoCaptureStage('focusing');
        return;
      }

      // Quad is stable and image is sharp: confirm AF lock then capture automatically
      if (nextCount >= 3) {
        autoCaptureLockInProgressRef.current = true;
        const recentlyLocked =
          lastAutoFocusRef.current.locked &&
          now - lastAutoFocusRef.current.ts < 1400;

        if (recentlyLocked) {
          setAutoCaptureStage('locked');
          window.setTimeout(() => {
            if (
              shouldCameraBeActiveRef.current &&
              !isCapturingPhotoRef.current
            ) {
              handleCaptureCamera(true);
            } else {
              autoCaptureLockInProgressRef.current = false;
            }
          }, 120);
        } else {
          setAutoCaptureStage('focusing');
          triggerFocusAtPoint(focusTargetX, focusTargetY, true, userTapActive).then(
            (afOk) => {
              if (
                afOk &&
                shouldCameraBeActiveRef.current &&
                !isCapturingPhotoRef.current &&
                detectedQuadRef.current
              ) {
                setAutoCaptureStage('locked');
                window.setTimeout(() => {
                  if (
                    shouldCameraBeActiveRef.current &&
                    !isCapturingPhotoRef.current
                  ) {
                    handleCaptureCamera(true);
                  } else {
                    autoCaptureLockInProgressRef.current = false;
                  }
                }, 140);
              } else {
                autoCaptureLockInProgressRef.current = false;
                setAutoCaptureStage('idle');
              }
            }
          );
        }
      } else {
        setAutoCaptureStage('stabilizing');
      }
    },
    [
      cvReady,
      handleCaptureCamera,
      isProcessing,
      pendingFinalize,
      recomputeViewBox,
      triggerFocusAtPoint,
    ]
  );

  const startCamera = useCallback(async () => {
    setCameraError(null);

    if (embeddedCameraAvailable) {
      syncNativeViewport();
      autoCaptureCooldownUntilRef.current = Date.now() + 1800;
      startEmbeddedCamera();
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      isCameraStreamingRef.current = false;
      setIsCameraStreaming(false);
      setDetectedQuad(null);
      setViewBox(EMPTY_VIEW_BOX);
      setCameraError('Caméra indisponible dans cet environnement.');
      return;
    }

    try {
      const preferredDeviceId = await pickBestPrimaryRearDeviceId();
      const baseVideoConstraints: MediaTrackConstraints = {
        ...(preferredDeviceId
          ? { deviceId: { exact: preferredDeviceId } }
          : { facingMode: { ideal: 'environment' } }),
        width: { ideal: 4096 },
        height: { ideal: 3072 },
        frameRate: { ideal: 30 },
      };

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: baseVideoConstraints,
          audio: false,
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1920 },
              height: { ideal: 1440 },
              frameRate: { ideal: 30 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
        }
      }

      if (!shouldCameraBeActiveRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const track = stream.getVideoTracks()[0];
      // Lock directly onto highest supported sensor resolution without switching
      if (track) {
        try {
          const caps = track.getCapabilities?.();
          if (caps?.width?.max && caps?.height?.max) {
            await track.applyConstraints({
              width: { ideal: caps.width.max },
              height: { ideal: caps.height.max },
            });
          }
        } catch {
          // Keep initial stream constraints
        }
        configureContinuousFocus(track);
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        if (!shouldCameraBeActiveRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          if (videoRef.current) {
            videoRef.current.srcObject = null;
          }
          return;
        }
        isCameraStreamingRef.current = true;
        setIsCameraStreaming(true);
        autoCaptureCooldownUntilRef.current = Date.now() + 1800;
        recomputeViewBox(
          videoRef.current.videoWidth || 1280,
          videoRef.current.videoHeight || 960
        );
      }
    } catch {
      isCameraStreamingRef.current = false;
      setIsCameraStreaming(false);
      setDetectedQuad(null);
      setViewBox(EMPTY_VIEW_BOX);
      if (shouldCameraBeActiveRef.current) {
        setCameraError(
          'Accès caméra indisponible ou refusé. Vérifiez les autorisations ou testez un exemple ci-dessous.'
        );
      }
    }
  }, [
    configureContinuousFocus,
    embeddedCameraAvailable,
    recomputeViewBox,
    syncNativeViewport,
  ]);

  // Subscribe to native embedded CameraX lifecycle & preview analysis frames
  useEffect(() => {
    if (!embeddedCameraAvailable) return;
    return subscribeEmbeddedCamera(
      (state, message) => {
        if (state === 'ready') {
          setCameraError(null);
          isCameraStreamingRef.current = true;
          setIsCameraStreaming(true);
          syncNativeViewport();
        } else {
          isCameraStreamingRef.current = false;
          setIsCameraStreaming(false);
          setDetectedQuad(null);
          setViewBox(EMPTY_VIEW_BOX);
          setCameraError(
            message || 'Impossible de démarrer la caméra principale.'
          );
        }
      },
      (dataUrl, srcW, srcH) => {
        if (
          !shouldCameraBeActiveRef.current ||
          isCapturingPhotoRef.current ||
          processorBusyRef.current ||
          !dataUrl
        ) {
          ackEmbeddedPreviewFrame();
          return;
        }
        processorBusyRef.current = true;
        const img = new Image();
        img.onload = () => {
          try {
            evaluateFrameDetection(img, srcW, srcH);
          } finally {
            processorBusyRef.current = false;
            ackEmbeddedPreviewFrame();
          }
        };
        img.onerror = () => {
          processorBusyRef.current = false;
          ackEmbeddedPreviewFrame();
        };
        img.src = dataUrl;
      }
    );
  }, [embeddedCameraAvailable, evaluateFrameDetection, syncNativeViewport]);

  useEffect(() => {
    if (shouldCameraBeActive) {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [shouldCameraBeActive, startCamera, stopCamera]);

  useEffect(() => {
    const recomputeCurrent = () => {
      syncNativeViewport();
      if (
        sourceMode === 'camera' &&
        shouldCameraBeActiveRef.current &&
        isCameraStreamingRef.current &&
        !cameraError
      ) {
        if (!embeddedCameraAvailable && videoRef.current?.videoWidth) {
          recomputeViewBox(
            videoRef.current.videoWidth,
            videoRef.current.videoHeight
          );
        } else if (embeddedCameraAvailable && viewBoxRef.current.srcWidth > 0) {
          recomputeViewBox(
            viewBoxRef.current.srcWidth,
            viewBoxRef.current.srcHeight
          );
        }
      } else if (sourceMode === 'image' && loadedImage) {
        recomputeViewBox(loadedImage.naturalWidth, loadedImage.naturalHeight);
      }
    };
    const observer = new ResizeObserver(recomputeCurrent);
    if (containerRef.current) {
      observer.observe(containerRef.current);
    }
    window.addEventListener('resize', recomputeCurrent);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', recomputeCurrent);
    };
  }, [
    sourceMode,
    loadedImage,
    cameraError,
    embeddedCameraAvailable,
    recomputeViewBox,
    syncNativeViewport,
  ]);

  useEffect(() => {
    if (sourceMode !== 'image' || !loadedImage || !imageCanvasRef.current) return;
    const nw = loadedImage.naturalWidth || loadedImage.width;
    const nh = loadedImage.naturalHeight || loadedImage.height;
    if (nw <= 0 || nh <= 0) return;
    const canvas = imageCanvasRef.current;
    canvas.width = nw;
    canvas.height = nh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(loadedImage, 0, 0, nw, nh);
    recomputeViewBox(nw, nh);

    if (skipNextImageAutoDetectRef.current) {
      skipNextImageAutoDetectRef.current = false;
      return;
    }

    if (!autoDetectBordersRef.current) {
      setDetectedQuad(null);
      return;
    }

    if (cvReady) {
      const result = detectPreviewDocument(
        canvas,
        canvas.width,
        canvas.height,
        docAspectRatio
      );
      if (result.quad) {
        setDetectedQuad(result.quad);
      } else {
        setDetectedQuad(buildFallbackQuad(canvas.width, canvas.height));
        onToast('Bords non détectés — ajustez les 4 coins manuellement');
      }
    }
  }, [sourceMode, loadedImage, docAspectRatio, cvReady, recomputeViewBox, onToast]);

  const processCurrentCanvasToPage = useCallback(
    async (
      srcCanvas: HTMLCanvasElement,
      quad: Quad | null
    ): Promise<BatchPage> => {
      const processed = await processScannedImage(srcCanvas, quad, {
        colorMode,
        bugRotate: settings.bugRotate,
        savePng: saveAsPng,
        sharpen: settings.sharpenFilter,
        lowLight: settings.lowLightFilter,
      });

      let sourceCanvasForOriginal = srcCanvas;
      if (settings.bugRotate) {
        const rot = document.createElement('canvas');
        rot.width = srcCanvas.width;
        rot.height = srcCanvas.height;
        const rCtx = rot.getContext('2d');
        if (rCtx) {
          rCtx.translate(rot.width, rot.height);
          rCtx.rotate(Math.PI);
          rCtx.drawImage(srcCanvas, 0, 0);
          sourceCanvasForOriginal = rot;
        }
      }
      const originalDataUrl = sourceCanvasForOriginal.toDataURL(
        'image/jpeg',
        0.95
      );

      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        dataUrl: processed.dataUrl,
        originalDataUrl,
        sourceQuad: quad,
        thumbnailUrl: processed.thumbnailUrl,
        width: processed.width,
        height: processed.height,
        format: saveAsPng ? 'png' : 'jpg',
        colorMode,
      };
    },
    [
      colorMode,
      settings.bugRotate,
      settings.sharpenFilter,
      settings.lowLightFilter,
      saveAsPng,
    ]
  );

  const commitAndSaveDocument = useCallback(
    async (pages: BatchPage[], customBaseName: string | null) => {
      if (pages.length === 0) return;
      setIsProcessing(true);
      await new Promise((r) => setTimeout(r, 20));
      try {
        const now = Date.now();
        const nowDate = new Date(now);
        const folder = settings.storageFolder || 'OpenNoteScanner';
        const scannedPages: ScannedPage[] = pages.map((p) => ({
          id: p.id,
          format: p.format,
          dataUrl: p.dataUrl,
          originalDataUrl: p.originalDataUrl,
          sourceQuad: p.sourceQuad,
          thumbnailUrl: p.thumbnailUrl,
          width: p.width,
          height: p.height,
          colorMode: p.colorMode,
        }));

        const isPdf = settings.exportFormat === 'pdf';
        const fileName = customBaseName?.trim()
          ? buildCustomFileName(customBaseName, settings.exportFormat)
          : createFileName(null, settings.exportFormat, undefined, nowDate);
        const pdfDataUrl = isPdf
          ? await buildPdfDataUrlFromPages(scannedPages, fileName)
          : undefined;
        const firstPage = scannedPages[0];

        const doc: ScannedDoc = {
          id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
          fileName,
          folder,
          format: isPdf ? 'pdf' : firstPage.format,
          pdfDataUrl,
          pages: scannedPages,
          dataUrl: firstPage.dataUrl,
          originalDataUrl: firstPage.originalDataUrl,
          sourceQuad: firstPage.sourceQuad,
          thumbnailUrl: firstPage.thumbnailUrl,
          width: firstPage.width,
          height: firstPage.height,
          createdAt: now,
          scanTopic: customBaseName?.trim() || undefined,
          totalPages: scannedPages.length,
          tags: [],
          userComment: 'Généré avec Open Scanner',
          colorMode: firstPage.colorMode,
        };

        await onSaveDocument(doc);

        onToast(
          isPdf
            ? scannedPages.length > 1
              ? `PDF (${scannedPages.length} pages) enregistré : ${fileName}`
              : `PDF enregistré : ${fileName}`
            : scannedPages.length > 1
              ? `Document (${scannedPages.length} pages) enregistré : ${fileName}`
              : `Document enregistré : ${fileName}`
        );

        const lastThumb = pages[pages.length - 1].thumbnailUrl;
        setFlyingThumb(lastThumb);
        setTimeout(() => setFlyingThumb(null), 650);
        setBatchPages([]);
      } catch {
        onToast("Échec de l'enregistrement du document");
      } finally {
        autoCaptureCooldownUntilRef.current = Date.now() + 2400;
        setIsProcessing(false);
        processorBusyRef.current = false;
      }
    },
    [
      settings.storageFolder,
      settings.exportFormat,
      onSaveDocument,
      onToast,
    ]
  );

  const startFinalizePages = useCallback(
    (pages: BatchPage[]) => {
      if (pages.length === 0) return;
      const defaultBaseName = createFileName(null, settings.exportFormat).replace(
        /\.(pdf|jpe?g|png)$/i,
        ''
      );
      setLoadedImage(null);
      setDetectedQuad(null);
      setViewBox(EMPTY_VIEW_BOX);
      setSourceMode('camera');
      setIsProcessing(false);
      setPendingFinalize({ pages, defaultBaseName });
    },
    [settings.exportFormat]
  );

  // Web/PWA periodic frame detection loop (on Android APK, native ImageAnalysis drives evaluateFrameDetection)
  useEffect(() => {
    if (
      embeddedCameraAvailable ||
      !shouldCameraBeActive ||
      !isCameraStreaming ||
      cameraError ||
      !cvReady
    ) {
      return;
    }
    if (!autoDetectBorders) {
      setDetectedQuad(null);
    }

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (
        !video ||
        video.readyState < 2 ||
        video.videoWidth === 0 ||
        !shouldCameraBeActiveRef.current ||
        !isCameraStreamingRef.current ||
        isCapturingPhotoRef.current ||
        processorBusyRef.current ||
        isProcessing ||
        pendingFinalize
      ) {
        return;
      }

      processorBusyRef.current = true;
      try {
        evaluateFrameDetection(video, video.videoWidth, video.videoHeight);
      } finally {
        processorBusyRef.current = false;
      }
    }, 320);

    return () => clearInterval(timer);
  }, [
    embeddedCameraAvailable,
    shouldCameraBeActive,
    isCameraStreaming,
    cameraError,
    cvReady,
    autoDetectBorders,
    isProcessing,
    pendingFinalize,
    evaluateFrameDetection,
  ]);

  const handleToggleFlash = async () => {
    const next = !flashMode;
    if (embeddedCameraAvailable) {
      const ok = toggleEmbeddedTorch(next);
      if (ok) {
        setFlashMode(next);
      } else {
        setFlashMode(false);
        onToast('Flash indisponible sur cet appareil');
      }
      return;
    }

    const track = streamRef.current?.getVideoTracks()[0];
    if (track) {
      const caps = track.getCapabilities?.() as MediaTrackCapabilities & {
        torch?: boolean;
      };
      if (caps && caps.torch) {
        try {
          await track.applyConstraints({
            advanced: [{ torch: next } as MediaTrackConstraintSet],
          });
          setFlashMode(next);
          return;
        } catch {
          // Torch failed
        }
      }
    }
    setFlashMode(false);
    onToast('Flash indisponible sur cet appareil');
  };

  const handleAddPageToBatch = async () => {
    if (isProcessing || !imageCanvasRef.current) return;
    setIsProcessing(true);
    await new Promise((r) => setTimeout(r, 20));
    try {
      const page = await processCurrentCanvasToPage(
        imageCanvasRef.current,
        detectedQuad
      );
      const nextPages = [...batchPages, page];
      setBatchPages(nextPages);
      setLoadedImage(null);
      setDetectedQuad(null);
      setViewBox(EMPTY_VIEW_BOX);
      autoCaptureCooldownUntilRef.current = Date.now() + 2000;
      setSourceMode('camera');
      onToast(
        `Page ${nextPages.length} ajoutée — capturez la page ${nextPages.length + 1}`
      );
    } catch {
      onToast('Échec du traitement de la page');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveAndExportFromCrop = async () => {
    if (isProcessing || !imageCanvasRef.current) return;
    setIsProcessing(true);
    await new Promise((r) => setTimeout(r, 20));
    try {
      const page = await processCurrentCanvasToPage(
        imageCanvasRef.current,
        detectedQuad
      );
      if (rescanTarget && onReplaceRescannedDoc) {
        const { doc: targetDoc, pageIndex } = rescanTarget;
        const newPage: ScannedPage = {
          id: targetDoc.pages[pageIndex]?.id || page.id,
          format: page.format,
          dataUrl: page.dataUrl,
          originalDataUrl: page.originalDataUrl,
          sourceQuad: page.sourceQuad,
          thumbnailUrl: page.thumbnailUrl,
          width: page.width,
          height: page.height,
          colorMode: page.colorMode,
        };
        const updatedPages = [...targetDoc.pages];
        updatedPages[pageIndex] = newPage;
        const firstPage = updatedPages[0];
        const updatedPdfDataUrl =
          targetDoc.format === 'pdf' || targetDoc.pdfDataUrl
            ? await buildPdfDataUrlFromPages(updatedPages, targetDoc.fileName)
            : undefined;

        const updatedDoc: ScannedDoc = {
          ...targetDoc,
          pages: updatedPages,
          pdfDataUrl: updatedPdfDataUrl,
          dataUrl: firstPage.dataUrl,
          originalDataUrl: firstPage.originalDataUrl,
          sourceQuad: firstPage.sourceQuad,
          thumbnailUrl: firstPage.thumbnailUrl,
          width: firstPage.width,
          height: firstPage.height,
          colorMode: firstPage.colorMode,
        };
        setLoadedImage(null);
        setDetectedQuad(null);
        setViewBox(EMPTY_VIEW_BOX);
        autoCaptureCooldownUntilRef.current = Date.now() + 2200;
        setSourceMode('camera');
        setIsProcessing(false);
        await onReplaceRescannedDoc(updatedDoc);
        onToast('Page rescannée et mise à jour');
        return;
      }

      const allPages = [...batchPages, page];
      setBatchPages(allPages);
      setLoadedImage(null);
      setDetectedQuad(null);
      setViewBox(EMPTY_VIEW_BOX);
      setSourceMode('camera');
      setIsProcessing(false);
      startFinalizePages(allPages);
    } catch {
      setIsProcessing(false);
      onToast('Échec du traitement OpenCV');
    }
  };

  const handleRemoveBatchPage = (id: string) => {
    setBatchPages((prev) => prev.filter((p) => p.id !== id));
  };

  const handleToggleManualCrop = () => {
    const canvas = imageCanvasRef.current;
    if (!canvas) return;
    if (detectedQuad) {
      setDetectedQuad(null);
      onToast('Image entière sélectionnée');
    } else {
      setDetectedQuad(buildFallbackQuad(canvas.width, canvas.height));
      onToast('Déplacez les 4 coins pour recadrer');
    }
  };

  const handleRedetectEdges = () => {
    const canvas = imageCanvasRef.current;
    if (!canvas) return;
    if (!cvReady) {
      onToast('Moteur OpenCV en cours de chargement...');
      return;
    }
    const res = detectPreviewDocument(
      canvas,
      canvas.width,
      canvas.height,
      docAspectRatio
    );
    if (res.quad) {
      setDetectedQuad(res.quad);
      onToast('Bords détectés automatiquement');
    } else {
      setDetectedQuad(buildFallbackQuad(canvas.width, canvas.height));
      onToast('Aucun bord trouvé — ajustez le cadre manuellement');
    }
  };

  const handleToggleSharpenFilter = () => {
    const next = !settings.sharpenFilter;
    onUpdateSettings({
      ...settings,
      sharpenFilter: next,
    });
    onToast(
      next
        ? 'Filtre de netteté fixe activé'
        : 'Filtre de netteté fixe désactivé'
    );
  };

  const handleToggleLowLightFilter = () => {
    const next = !settings.lowLightFilter;
    onUpdateSettings({
      ...settings,
      lowLightFilter: next,
    });
    onToast(
      next
        ? 'Filtre bas éclairage & contraste activé'
        : 'Filtre bas éclairage désactivé'
    );
  };

  const handleToggleAutoCapture = () => {
    const next = !autoCaptureEnabled;
    onUpdateSettings({
      ...settings,
      autoCapture: next,
    });
    autoCaptureLockInProgressRef.current = false;
    setAutoCaptureStage('idle');
    onToast(
      next
        ? 'Capture automatique au focus activée'
        : 'Capture manuelle uniquement'
    );
  };

  const handleManualRefocus = () => {
    if (sourceMode !== 'camera' || cameraError) return;
    if (detectedQuad && viewBox.srcWidth > 0 && viewBox.srcHeight > 0) {
      const cx =
        (detectedQuad[0].x + detectedQuad[1].x + detectedQuad[2].x + detectedQuad[3].x) /
        (4 * viewBox.srcWidth);
      const cy =
        (detectedQuad[0].y + detectedQuad[1].y + detectedQuad[2].y + detectedQuad[3].y) /
        (4 * viewBox.srcHeight);
      triggerFocusAtPoint(cx, cy, true, true);
    } else {
      triggerFocusAtPoint(0.5, 0.5, true, true);
    }
  };

  const handleViewfinderTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (
      sourceMode !== 'camera' ||
      cameraError ||
      isProcessing ||
      isCapturingPhotoRef.current ||
      !containerRef.current
    ) {
      return;
    }
    const rect = containerRef.current.getBoundingClientRect();
    let nx: number;
    let ny: number;
    if (viewBox.width > 0 && viewBox.height > 0) {
      nx = (e.clientX - rect.left - viewBox.offsetX) / viewBox.width;
      ny = (e.clientY - rect.top - viewBox.offsetY) / viewBox.height;
    } else {
      nx = (e.clientX - rect.left) / Math.max(1, rect.width);
      ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    }

    triggerFocusAtPoint(nx, ny, true, true).then((afOk) => {
      // If user placed a focus zone on a detected document and auto-capture is ON,
      // capture cleanly once AF locks onto the chosen zone.
      if (
        afOk &&
        autoCaptureEnabledRef.current &&
        shouldCameraBeActiveRef.current &&
        !isCapturingPhotoRef.current &&
        !autoCaptureLockInProgressRef.current &&
        detectedQuadRef.current &&
        Date.now() >= autoCaptureCooldownUntilRef.current
      ) {
        autoCaptureLockInProgressRef.current = true;
        setAutoCaptureStage('locked');
        window.setTimeout(() => {
          if (
            shouldCameraBeActiveRef.current &&
            !isCapturingPhotoRef.current
          ) {
            handleCaptureCamera(true);
          } else {
            autoCaptureLockInProgressRef.current = false;
          }
        }, 160);
      }
    });
  };

  const handleToggleAutoDetectBorders = () => {
    const next = !autoDetectBorders;
    onUpdateSettings({
      ...settings,
      autoDetectBorders: next,
    });
    if (!next) {
      if (sourceMode === 'camera') {
        setDetectedQuad(null);
      }
      onToast('Détection auto des bords désactivée');
    } else {
      onToast('Détection auto des bords activée');
      if (sourceMode === 'image' && imageCanvasRef.current && cvReady) {
        const canvas = imageCanvasRef.current;
        const res = detectPreviewDocument(
          canvas,
          canvas.width,
          canvas.height,
          docAspectRatio
        );
        setDetectedQuad(
          res.quad ?? buildFallbackQuad(canvas.width, canvas.height)
        );
      }
    }
  };

  const handleRotateCapturedImage = (degrees: RotationDegrees) => {
    const canvas = imageCanvasRef.current;
    if (!canvas) return;
    const oldW = canvas.width;
    const oldH = canvas.height;
    const rotated = rotateCanvas(canvas, degrees);
    const nextQuad = detectedQuad
      ? rotateQuadCoords(detectedQuad, oldW, oldH, degrees)
      : null;

    skipNextImageAutoDetectRef.current = true;
    setDetectedQuad(nextQuad);
    const img = new Image();
    img.onload = () => {
      setLoadedImage(img);
    };
    img.src = rotated.toDataURL('image/png');
    onToast(`Document pivoté de ${degrees}°`);
  };

  const handleCornerPointerMove = (e: React.PointerEvent) => {
    if (draggingCorner === null || !detectedQuad || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const localX = e.clientX - rect.left - viewBox.offsetX;
    const localY = e.clientY - rect.top - viewBox.offsetY;
    const sx = Math.max(
      0,
      Math.min(viewBox.srcWidth, (localX / viewBox.width) * viewBox.srcWidth)
    );
    const sy = Math.max(
      0,
      Math.min(viewBox.srcHeight, (localY / viewBox.height) * viewBox.srcHeight)
    );
    const nextQuad = [...detectedQuad] as Quad;
    nextQuad[draggingCorner] = { x: sx, y: sy };
    setDetectedQuad(nextQuad);
  };

  const canShowOverlay =
    viewBox.width > 0 &&
    viewBox.height > 0 &&
    !pendingFinalize &&
    !isProcessing &&
    (sourceMode === 'image'
      ? Boolean(loadedImage)
      : isCameraStreaming && shouldCameraBeActive && !cameraError);

  const documentArea =
    canShowOverlay &&
    sourceMode === 'camera' &&
    isCameraStreaming &&
    docAspectRatio > 0
      ? getDocumentArea(viewBox.width, viewBox.height, docAspectRatio)
      : null;

  const displayQuad =
    canShowOverlay &&
    detectedQuad &&
    viewBox.srcWidth > 0 &&
    viewBox.srcHeight > 0 &&
    (sourceMode === 'image' || autoDetectBorders)
      ? detectedQuad.map((pt) => ({
          x: (pt.x / viewBox.srcWidth) * viewBox.width,
          y: (pt.y / viewBox.srcHeight) * viewBox.height,
        }))
      : null;

  const totalPendingIfSavedNow =
    batchPages.length + (sourceMode === 'image' ? 1 : 0);

  const cameraGuidanceLabel =
    autoCaptureStage === 'locked'
      ? 'Focus verrouillé · Capture...'
      : autoCaptureStage === 'focusing'
        ? 'Mise au point en cours...'
        : autoCaptureStage === 'stabilizing'
          ? 'Document détecté · Stabilisez...'
          : autoCaptureEnabled
            ? 'Touchez pour placer le focus · Capture auto'
            : 'Touchez pour placer le focus';

  return (
    <div
      className={`relative h-dvh w-full text-white flex flex-col overflow-hidden select-none ${
        transparentPreviewActive ? 'bg-transparent' : 'bg-zinc-950'
      }`}
    >
      {/* Compact Top Navigation Bar */}
      <header className="shrink-0 z-20 pt-[env(safe-area-inset-top)] bg-zinc-950 border-b border-white/10">
        <div className="h-13 px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            {rescanTarget && onCancelRescan ? (
              <button
                type="button"
                onClick={onCancelRescan}
                aria-label="Annuler le rescan et revenir à l'aperçu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            ) : (
              <img
                src={appIconImg}
                alt="Open Scanner"
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-lg object-cover border border-white/15 shrink-0"
              />
            )}
            <div className="min-w-0 flex items-center gap-2">
              <h1 className="text-sm sm:text-base font-semibold tracking-tight text-white truncate">
                {rescanTarget
                  ? sourceMode === 'image'
                    ? 'Recadrer la nouvelle page'
                    : `Rescanner · Page ${rescanTarget.pageIndex + 1}`
                  : sourceMode === 'image'
                    ? `Recadrer · Page ${batchPages.length + 1}`
                    : batchPages.length > 0
                      ? `Scanner · Page ${batchPages.length + 1}`
                      : 'Open Scanner'}
              </h1>
              {!rescanTarget && (
                <span className="text-[11px] font-medium text-zinc-400 whitespace-nowrap shrink-0">
                  {exportFormatUpper}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {sourceMode === 'camera' && !cameraError && (
              <>
                <button
                  type="button"
                  onClick={handleManualRefocus}
                  title="Faire la mise au point"
                  aria-label="Faire la mise au point sur le document"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-300 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Focus className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={handleToggleFlash}
                  title="Flash"
                  aria-label="Activer ou désactiver le flash"
                  className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                    flashMode
                      ? 'bg-[#F46B7A]/20 text-[#F46B7A]'
                      : 'text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <Zap className="w-5 h-5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onOpenSettings}
              title="Paramètres"
              aria-label="Ouvrir les paramètres"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-300 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <SettingsIcon className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Viewfinder / Crop Studio */}
      <div
        ref={containerRef}
        className={`relative flex-1 min-h-0 overflow-hidden ${
          transparentPreviewActive ? 'bg-transparent' : 'bg-black'
        }`}
        onClick={handleViewfinderTap}
        onPointerMove={handleCornerPointerMove}
        onPointerUp={() => setDraggingCorner(null)}
        onPointerCancel={() => setDraggingCorner(null)}
      >
        {sourceMode === 'camera' ? (
          !embeddedCameraAvailable && (
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              onLoadedMetadata={() => {
                if (
                  sourceMode === 'camera' &&
                  shouldCameraBeActiveRef.current &&
                  isCameraStreamingRef.current &&
                  !cameraError &&
                  videoRef.current?.videoWidth
                ) {
                  recomputeViewBox(
                    videoRef.current.videoWidth,
                    videoRef.current.videoHeight
                  );
                }
              }}
              className="absolute inset-0 w-full h-full object-contain"
            />
          )
        ) : (
          <canvas
            ref={imageCanvasRef}
            className="absolute inset-0 w-full h-full object-contain pointer-events-none"
          />
        )}

        {/* Quiet 1-line guidance / focus status in camera mode */}
        {sourceMode === 'camera' && !cameraError && isCameraStreaming && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 pointer-events-none max-w-[92%]">
            <div className="px-3 py-1.5 rounded-lg bg-zinc-950/75 backdrop-blur-md border border-white/15 text-xs font-medium text-zinc-100 whitespace-nowrap truncate shadow-lg">
              {cameraGuidanceLabel}
            </div>
          </div>
        )}

        {/* Quiet 1-line crop guidance + captured pixel resolution when editing borders */}
        {sourceMode === 'image' && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 pointer-events-none max-w-[92%]">
            <div className="px-3.5 py-1.5 rounded-lg bg-zinc-950/85 backdrop-blur-md border border-white/15 text-xs font-medium text-zinc-100 whitespace-nowrap truncate shadow-lg tabular-nums">
              {loadedImage
                ? `${loadedImage.naturalWidth} × ${loadedImage.naturalHeight} px · `
                : ''}
              {detectedQuad
                ? 'Glissez les 4 coins pour ajuster'
                : 'Mode image entière'}
            </div>
          </div>
        )}

        {/* Camera unavailable empty state */}
        {sourceMode === 'camera' && cameraError && (
          <div className="absolute inset-0 bg-zinc-950 flex items-center justify-center p-5">
            <div className="max-w-md w-full rounded-2xl bg-zinc-900 border border-white/10 p-6 text-center shadow-2xl space-y-4">
              <div className="w-12 h-12 rounded-xl bg-[#F46B7A]/15 text-[#F46B7A] flex items-center justify-center mx-auto">
                <Camera className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-white">
                  {batchPages.length > 0
                    ? `Ajouter la page ${batchPages.length + 1}`
                    : 'Caméra principale requise'}
                </h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  {cameraError}
                </p>
              </div>
              <div className="pt-1 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => startCamera()}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#C93B4B] hover:bg-[#B22E3D] text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Réessayer la caméra</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => loadSampleOrFile(sampleNoteImg)}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Exemple : Note
                  </button>
                  <button
                    type="button"
                    onClick={() => loadSampleOrFile(sampleReceiptImg)}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Exemple : Reçu
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* OpenCV Edge & Perspective Quad Overlay */}
        {canShowOverlay && (
          <div
            className="absolute pointer-events-none"
            style={{
              left: viewBox.offsetX,
              top: viewBox.offsetY,
              width: viewBox.width,
              height: viewBox.height,
            }}
          >
            <svg
              width={viewBox.width}
              height={viewBox.height}
              viewBox={`0 0 ${viewBox.width} ${viewBox.height}`}
              className="absolute inset-0 overflow-visible"
            >
              {documentArea && sourceMode === 'camera' && (
                <path
                  fillRule="evenodd"
                  fill="rgba(0, 0, 0, 0.35)"
                  stroke="rgba(255, 255, 255, 0.3)"
                  strokeWidth="1.5"
                  d={`M0,0 H${viewBox.width} V${viewBox.height} H0 Z M${documentArea.left},${documentArea.top} V${documentArea.bottom} H${documentArea.right} V${documentArea.top} Z`}
                />
              )}

              {displayQuad && (
                <polygon
                  points={displayQuad.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="rgba(244, 107, 122, 0.16)"
                  stroke="#F46B7A"
                  strokeWidth="2.5"
                />
              )}
            </svg>

            {/* Tap-to-focus Zone Reticle */}
            {sourceMode === 'camera' && focusIndicator && (
              <div
                key={focusIndicator.key}
                className={`absolute w-16 h-16 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 shadow-lg pointer-events-none flex items-center justify-center transition-all ${
                  focusIndicator.status === 'locked'
                    ? 'border-emerald-400 scale-95 bg-emerald-400/10'
                    : 'border-[#F46B7A] animate-pulse bg-[#F46B7A]/10'
                }`}
                style={{
                  left: `${focusIndicator.x * 100}%`,
                  top: `${focusIndicator.y * 100}%`,
                }}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    focusIndicator.status === 'locked'
                      ? 'bg-emerald-400'
                      : 'bg-[#F46B7A]'
                  }`}
                />
              </div>
            )}

            {/* Draggable 44x44 ergonomic corner handles in crop mode */}
            {sourceMode === 'image' &&
              displayQuad &&
              displayQuad.map((pt, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Ajuster le coin ${idx + 1}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDraggingCorner(idx);
                  }}
                  style={{ left: pt.x - 22, top: pt.y - 22 }}
                  className="pointer-events-auto absolute w-11 h-11 rounded-full flex items-center justify-center cursor-move touch-none"
                >
                  <span
                    className={`w-7 h-7 rounded-full border-2 shadow-lg flex items-center justify-center transition-transform ${
                      draggingCorner === idx
                        ? 'scale-125 bg-[#F46B7A] border-white'
                        : 'bg-zinc-950/75 border-[#F46B7A]'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full bg-white" />
                  </span>
                </button>
              ))}
          </div>
        )}

        {/* Processing Overlay */}
        {(isProcessing || isNativeCapturePending) && (
          <div className="absolute inset-0 z-30 bg-black/65 backdrop-blur-xs flex flex-col items-center justify-center gap-3">
            <div className="w-11 h-11 rounded-full border-4 border-[#F46B7A]/25 border-t-[#F46B7A] animate-spin" />
            <span className="text-xs font-medium text-zinc-200">
              {isNativeCapturePending
                ? 'Capture pleine résolution...'
                : 'Traitement OpenCV local...'}
            </span>
          </div>
        )}
      </div>

      {/* Thumb-Zone Bottom Control Dock */}
      <footer className="shrink-0 z-20 bg-zinc-950 border-t border-white/10 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-xl mx-auto px-3 pt-2.5 space-y-2.5">
          {/* Active Multi-Page / Recto-Verso Batch Strip */}
          {batchPages.length > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-zinc-900/90 border border-white/10 px-2.5 py-2">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar min-w-0">
                {batchPages.map((p, idx) => (
                  <div key={p.id} className="relative shrink-0 group">
                    <img
                      src={
                        p.thumbnailUrl && p.thumbnailUrl !== 'data:,'
                          ? p.thumbnailUrl
                          : p.dataUrl
                      }
                      alt={`Page ${idx + 1}`}
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (
                          target.dataset.fallbackApplied !== '1' &&
                          p.dataUrl &&
                          p.dataUrl !== 'data:,'
                        ) {
                          target.dataset.fallbackApplied = '1';
                          target.src = p.dataUrl;
                        }
                      }}
                      className="w-9 h-12 object-cover rounded-lg border border-white/20"
                    />
                    <span className="absolute bottom-0.5 left-0.5 px-1 rounded bg-black/80 text-[10px] font-mono tabular-nums text-white">
                      {idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveBatchPage(p.id)}
                      aria-label={`Retirer la page ${idx + 1}`}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-zinc-800 border border-white/25 text-zinc-200 hover:bg-red-600 hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                <span className="text-xs text-zinc-300 font-medium whitespace-nowrap pl-1 tabular-nums">
                  {batchPages.length === 1
                    ? '1 page prête'
                    : `${batchPages.length} pages prêtes`}
                </span>
              </div>

              {sourceMode === 'camera' && (
                <button
                  type="button"
                  onClick={() => startFinalizePages(batchPages)}
                  disabled={isProcessing}
                  className="min-h-[40px] px-3 rounded-xl bg-[#C93B4B] hover:bg-[#B22E3D] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span className="tabular-nums">
                    Terminer ({batchPages.length})
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Filter & Crop Tools Strip */}
          <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
            {/* Color / B&W Segmented Toggle */}
            <div className="flex items-center p-0.5 rounded-xl bg-zinc-900 border border-white/10 shrink-0">
              <button
                type="button"
                onClick={() => setColorMode(true)}
                className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                  colorMode
                    ? 'bg-zinc-800 text-[#F46B7A]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                <span>Couleur</span>
              </button>
              <button
                type="button"
                onClick={() => setColorMode(false)}
                className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  !colorMode
                    ? 'bg-zinc-800 text-[#F46B7A]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                N&amp;B
              </button>
            </div>

            {/* Fixed Low-Light & Contrast Toggle (default OFF) */}
            <button
              type="button"
              onClick={handleToggleLowLightFilter}
              aria-pressed={settings.lowLightFilter}
              title="Améliorer éclairage et contraste en faible luminosité"
              className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                settings.lowLightFilter
                  ? 'bg-zinc-900 border-[#F46B7A]/50 text-[#F46B7A]'
                  : 'bg-zinc-900 border-white/10 text-zinc-300 hover:text-white'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Éclairage +</span>
            </button>

            {/* Fixed Sharpness Toggle (default OFF, never automatic) */}
            <button
              type="button"
              onClick={handleToggleSharpenFilter}
              aria-pressed={settings.sharpenFilter}
              title="Paramètre fixe de netteté (désactivé par défaut)"
              className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                settings.sharpenFilter
                  ? 'bg-zinc-900 border-[#F46B7A]/50 text-[#F46B7A]'
                  : 'bg-zinc-900 border-white/10 text-zinc-300 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Netteté</span>
            </button>

            {sourceMode === 'image' ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleManualCrop}
                  className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    detectedQuad
                      ? 'bg-zinc-900 border-[#F46B7A]/50 text-[#F46B7A]'
                      : 'bg-zinc-900 border-white/10 text-zinc-300 hover:text-white'
                  }`}
                >
                  {detectedQuad ? (
                    <>
                      <Crop className="w-3.5 h-3.5" />
                      <span>Recadré</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>Entier</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleRedetectEdges}
                  title="Re-détecter les bords via OpenCV"
                  className="min-h-[38px] px-2.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-200 hover:text-white text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Bords</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRotateCapturedImage(90)}
                  aria-label="Pivoter de 90 degrés"
                  title="Pivoter de 90°"
                  className="min-h-[38px] px-2.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-200 hover:text-white text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRotateCapturedImage(180)}
                  aria-label="Retourner de 180 degrés"
                  title="Retourner à l'endroit (180°)"
                  className="min-h-[38px] px-2.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-200 hover:text-white text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>180°</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleToggleAutoDetectBorders}
                aria-pressed={autoDetectBorders}
                title="Activer ou désactiver la détection automatique des bords"
                className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  autoDetectBorders
                    ? 'bg-zinc-900 border-[#F46B7A]/50 text-[#F46B7A]'
                    : 'bg-zinc-900 border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                <Scan className="w-3.5 h-3.5" />
                <span>{autoDetectBorders ? 'Bords auto' : 'Bords off'}</span>
              </button>
            )}
          </div>

          {/* Primary Thumb Action Dock (no Importer button) */}
          {sourceMode === 'camera' ? (
            <div className="grid grid-cols-3 items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={handleToggleAutoCapture}
                aria-pressed={autoCaptureEnabled}
                title="Capture automatique lorsque le focus sur le document est net"
                className={`min-h-[48px] px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                  autoCaptureEnabled
                    ? 'bg-zinc-900 border-[#F46B7A]/50 text-[#F46B7A]'
                    : 'bg-zinc-900 border-white/10 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <Crosshair className="w-4 h-4 shrink-0" />
                <span>{autoCaptureEnabled ? 'Capture auto' : 'Manuel'}</span>
              </button>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => handleCaptureCamera(false)}
                  aria-label="Capturer et recadrer le document"
                  className="w-16 h-16 rounded-full border-4 border-white/90 p-1 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
                >
                  <span className="w-full h-full rounded-full bg-[#C93B4B] hover:bg-[#B22E3D] block transition-colors" />
                </button>
              </div>

              {rescanTarget && onCancelRescan ? (
                <button
                  type="button"
                  onClick={onCancelRescan}
                  className="min-h-[48px] px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <X className="w-4 h-4 text-zinc-300" />
                  <span>Annuler</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenGallery}
                  aria-label="Ouvrir le dossier privé de l'application"
                  className="min-h-[48px] px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Folder className="w-4 h-4 text-[#F46B7A]" />
                  <span className="tabular-nums">
                    Dossier{documentCount > 0 ? ` (${documentCount})` : ''}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setLoadedImage(null);
                  setDetectedQuad(null);
                  setViewBox(EMPTY_VIEW_BOX);
                  autoCaptureCooldownUntilRef.current = Date.now() + 2000;
                  setSourceMode('camera');
                }}
                aria-label="Annuler cette capture"
                title="Annuler cette capture"
                className="min-h-[48px] min-w-[48px] px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span className="hidden sm:inline">Annuler</span>
              </button>

              {!rescanTarget && (
                <button
                  type="button"
                  onClick={handleAddPageToBatch}
                  disabled={isProcessing}
                  title="Ajouter cette page et scanner la suivante (ex. Verso)"
                  className="min-h-[48px] px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-[#F46B7A]/40 disabled:opacity-50 text-[#F46B7A] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ Page</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveAndExportFromCrop}
                disabled={isProcessing}
                className="flex-1 min-h-[48px] px-3.5 rounded-xl bg-[#C93B4B] hover:bg-[#B22E3D] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span className="tabular-nums truncate">
                  {rescanTarget
                    ? 'Remplacer la page'
                    : totalPendingIfSavedNow > 1
                      ? `Enregistrer (${totalPendingIfSavedNow} p.)`
                      : 'Enregistrer'}
                </span>
              </button>
            </div>
          )}
        </div>
      </footer>

      {flyingThumb && (
        <img
          src={flyingThumb}
          alt="Aperçu du document numérisé"
          className="fixed z-40 w-24 h-32 object-cover rounded-lg border-2 border-[#F46B7A] shadow-2xl pointer-events-none animate-fly-to-gallery"
          style={{
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
          }}
        />
      )}

      {pendingFinalize && (
        <SaveDocumentDialog
          title="Enregistrer le document"
          subtitle={`${exportFormatUpper} · ${pendingFinalize.pages.length} ${
            pendingFinalize.pages.length > 1 ? 'pages' : 'page'
          } · Dossier de l'app`}
          defaultBaseName={pendingFinalize.defaultBaseName}
          extension={
            settings.exportFormat === 'pdf'
              ? 'pdf'
              : settings.exportFormat === 'png'
                ? 'png'
                : 'jpg'
          }
          onConfirm={(customBaseName) => {
            const { pages } = pendingFinalize;
            setPendingFinalize(null);
            commitAndSaveDocument(pages, customBaseName);
          }}
          onCancel={() => {
            setPendingFinalize(null);
            processorBusyRef.current = false;
            autoCaptureCooldownUntilRef.current = Date.now() + 2000;
          }}
        />
      )}
    </div>
  );
};
