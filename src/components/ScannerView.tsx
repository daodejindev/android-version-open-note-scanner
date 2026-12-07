import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Folder,
  Palette,
  SlidersHorizontal,
  Zap,
  FileSearch,
  Settings as SettingsIcon,
  Upload,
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
} from 'lucide-react';
import { AppSettings, Quad, ScannedDoc, ScannedPage } from '../types/scanner';
import {
  getDocumentArea,
  getHotArea,
  resolveDocumentAspectRatio,
} from '../utils/geometry';
import {
  detectPreviewDocument,
  detectTemplateQR,
  processScannedImage,
  recordQRHistory,
} from '../utils/imageProcessor';
import { buildPdfDataUrlFromPages } from '../utils/pdfHelper';
import { ensureOpenCV } from '../utils/opencvLoader';
import {
  rotateCanvas,
  rotateQuadCoords,
  RotationDegrees,
} from '../utils/rotateHelper';
import { buildCustomFileName, createFileName } from '../utils/storage';
import { CornerAngleIcon } from './TagIcons';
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
  filterMode: boolean;
  qrCode?: string;
}

function buildFallbackQuad(w: number, h: number): Quad {
  return [
    { x: w * 0.1, y: h * 0.1 },
    { x: w * 0.9, y: h * 0.1 },
    { x: w * 0.9, y: h * 0.9 },
    { x: w * 0.1, y: h * 0.9 },
  ];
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
  const [filterMode, setFilterMode] = useState(
    rescanExistingPage ? rescanExistingPage.filterMode : false
  );
  const [autoMode, setAutoMode] = useState(false);
  const [flashMode, setFlashMode] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [flyingThumb, setFlyingThumb] = useState<string | null>(null);

  const [sourceMode, setSourceMode] = useState<'camera' | 'image'>('camera');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);
  const [detectedQuad, setDetectedQuad] = useState<Quad | null>(null);
  const [draggingCorner, setDraggingCorner] = useState<number | null>(null);
  const [cvReady, setCvReady] = useState(false);

  const [batchPages, setBatchPages] = useState<BatchPage[]>([]);
  const [pendingFinalize, setPendingFinalize] = useState<{
    pages: BatchPage[];
    defaultBaseName: string;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const processorBusyRef = useRef(false);
  const skipNextImageAutoDetectRef = useRef(false);
  const autoDetectBorders = settings.autoDetectBorders;
  const autoDetectBordersRef = useRef(autoDetectBorders);
  autoDetectBordersRef.current = autoDetectBorders;

  const [viewBox, setViewBox] = useState<ViewBoxSize>({
    width: 0,
    height: 0,
    srcWidth: 0,
    srcHeight: 0,
    offsetX: 0,
    offsetY: 0,
  });

  const docAspectRatio = resolveDocumentAspectRatio(settings);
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
    setViewBox({
      width: drawW,
      height: drawH,
      srcWidth: srcW,
      srcHeight: srcH,
      offsetX,
      offsetY,
    });
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Caméra indisponible dans cet environnement.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        recomputeViewBox(
          videoRef.current.videoWidth || 1280,
          videoRef.current.videoHeight || 720
        );
      }
    } catch {
      setCameraError(
        'Accès caméra indisponible. Importez une image ou testez un exemple ci-dessous.'
      );
    }
  }, [recomputeViewBox]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (sourceMode === 'camera') {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [sourceMode, startCamera, stopCamera]);

  useEffect(() => {
    const recomputeCurrent = () => {
      if (sourceMode === 'camera' && videoRef.current?.videoWidth) {
        recomputeViewBox(
          videoRef.current.videoWidth,
          videoRef.current.videoHeight
        );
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
  }, [sourceMode, loadedImage, recomputeViewBox]);

  useEffect(() => {
    if (sourceMode !== 'image' || !loadedImage || !imageCanvasRef.current) return;
    const canvas = imageCanvasRef.current;
    canvas.width = loadedImage.naturalWidth;
    canvas.height = loadedImage.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(loadedImage, 0, 0);
    recomputeViewBox(loadedImage.naturalWidth, loadedImage.naturalHeight);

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
      quad: Quad | null,
      qrCode?: string
    ): Promise<BatchPage> => {
      const processed = await processScannedImage(srcCanvas, quad, {
        colorMode,
        filterMode,
        bugRotate: settings.bugRotate,
        savePng: saveAsPng,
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
        0.92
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
        filterMode,
        qrCode,
      };
    },
    [colorMode, filterMode, settings.bugRotate, saveAsPng]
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
          filterMode: p.filterMode,
          qrCode: p.qrCode,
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
          userComment: 'Generated using Open Scanner',
          qrCode: firstPage.qrCode,
          colorMode: firstPage.colorMode,
          filterMode: firstPage.filterMode,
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
      setIsProcessing(false);
      setPendingFinalize({ pages, defaultBaseName });
    },
    [settings.exportFormat]
  );

  useEffect(() => {
    if (sourceMode !== 'camera' || cameraError || !cvReady) return;
    if (!autoDetectBorders) {
      setDetectedQuad(null);
    }

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (
        !video ||
        video.readyState < 2 ||
        video.videoWidth === 0 ||
        processorBusyRef.current ||
        isProcessing ||
        pendingFinalize
      ) {
        return;
      }

      processorBusyRef.current = true;
      try {
        recomputeViewBox(video.videoWidth, video.videoHeight);
        let nextQuad: Quad | null = null;
        if (autoDetectBorders) {
          const det = detectPreviewDocument(
            video,
            video.videoWidth,
            video.videoHeight,
            docAspectRatio
          );
          nextQuad = det.quad;
          setDetectedQuad(det.quad);
        }

        if (autoMode && (nextQuad || !autoDetectBorders)) {
          const qrCanvas = document.createElement('canvas');
          const scale = Math.min(1, 720 / video.videoHeight);
          qrCanvas.width = Math.round(video.videoWidth * scale);
          qrCanvas.height = Math.round(video.videoHeight * scale);
          const qCtx = qrCanvas.getContext('2d', { willReadFrequently: true });
          if (qCtx) {
            qCtx.drawImage(video, 0, 0, qrCanvas.width, qrCanvas.height);
            const imgData = qCtx.getImageData(
              0,
              0,
              qrCanvas.width,
              qrCanvas.height
            );
            const code = detectTemplateQR(imgData, settings.bugRotate);
            if (code) {
              recordQRHistory(code);
              const fullCanvas = document.createElement('canvas');
              fullCanvas.width = video.videoWidth;
              fullCanvas.height = video.videoHeight;
              fullCanvas.getContext('2d')!.drawImage(video, 0, 0);
              setIsProcessing(true);
              processCurrentCanvasToPage(fullCanvas, nextQuad, code)
                .then((page) => startFinalizePages([...batchPages, page]))
                .catch(() => {
                  setIsProcessing(false);
                  processorBusyRef.current = false;
                });
              return;
            }
          }
        }
      } finally {
        if (!isProcessing) {
          processorBusyRef.current = false;
        }
      }
    }, 360);

    return () => clearInterval(timer);
  }, [
    sourceMode,
    cameraError,
    cvReady,
    autoDetectBorders,
    docAspectRatio,
    autoMode,
    settings.bugRotate,
    isProcessing,
    pendingFinalize,
    batchPages,
    recomputeViewBox,
    processCurrentCanvasToPage,
    startFinalizePages,
  ]);

  const handleToggleFlash = async () => {
    const next = !flashMode;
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

  const loadSampleOrFile = (srcUrl: string) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      setLoadedImage(img);
      setSourceMode('image');
    };
    img.src = srcUrl;
  };

  const handleCaptureCamera = () => {
    if (isProcessing) return;
    const video = videoRef.current;
    if (video && video.videoWidth > 0) {
      const snap = document.createElement('canvas');
      snap.width = video.videoWidth;
      snap.height = video.videoHeight;
      snap.getContext('2d')!.drawImage(video, 0, 0);
      loadSampleOrFile(snap.toDataURL('image/png'));
    } else {
      onToast('Importez une photo ou utilisez un exemple pour scanner');
    }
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
          filterMode: page.filterMode,
          qrCode: page.qrCode,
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
          filterMode: firstPage.filterMode,
        };
        setLoadedImage(null);
        setDetectedQuad(null);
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

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        loadSampleOrFile(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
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

  const hotArea =
    viewBox.width > 0 && viewBox.height > 0
      ? getHotArea(viewBox.width, viewBox.height, docAspectRatio)
      : null;

  const documentArea =
    viewBox.width > 0 && viewBox.height > 0 && docAspectRatio > 0
      ? getDocumentArea(viewBox.width, viewBox.height, docAspectRatio)
      : null;

  const displayQuad =
    detectedQuad && viewBox.srcWidth > 0 && viewBox.srcHeight > 0
      ? detectedQuad.map((pt) => ({
          x: (pt.x / viewBox.srcWidth) * viewBox.width,
          y: (pt.y / viewBox.srcHeight) * viewBox.height,
        }))
      : null;

  const totalPendingIfSavedNow = batchPages.length + (sourceMode === 'image' ? 1 : 0);

  return (
    <div className="relative h-dvh w-full bg-zinc-950 text-white flex flex-col overflow-hidden select-none">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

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
                className="w-7 h-7 rounded-lg border border-white/15 shrink-0"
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
        className="relative flex-1 min-h-0 overflow-hidden bg-black"
        onPointerMove={handleCornerPointerMove}
        onPointerUp={() => setDraggingCorner(null)}
        onPointerCancel={() => setDraggingCorner(null)}
      >
        {sourceMode === 'camera' ? (
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            onLoadedMetadata={() => {
              if (videoRef.current?.videoWidth) {
                recomputeViewBox(
                  videoRef.current.videoWidth,
                  videoRef.current.videoHeight
                );
              }
            }}
            className="absolute inset-0 w-full h-full object-contain"
          />
        ) : (
          <canvas
            ref={imageCanvasRef}
            className="absolute inset-0 w-full h-full object-contain pointer-events-none"
          />
        )}

        {/* Quiet 1-line crop guidance when editing borders */}
        {sourceMode === 'image' && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 pointer-events-none max-w-[92%]">
            <div className="px-3.5 py-1.5 rounded-lg bg-zinc-950/85 backdrop-blur-md border border-white/15 text-xs font-medium text-zinc-100 whitespace-nowrap truncate shadow-lg">
              {detectedQuad
                ? 'Glissez les 4 coins pour ajuster les bords'
                : 'Mode image entière (sans recadrage)'}
            </div>
          </div>
        )}

        {/* Camera unavailable empty state */}
        {sourceMode === 'camera' && cameraError && (
          <div className="absolute inset-0 flex items-center justify-center p-5">
            <div className="max-w-md w-full rounded-2xl bg-zinc-900 border border-white/10 p-6 text-center shadow-2xl space-y-4">
              <div className="w-12 h-12 rounded-xl bg-[#F46B7A]/15 text-[#F46B7A] flex items-center justify-center mx-auto">
                <Camera className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-white">
                  {batchPages.length > 0
                    ? `Ajouter la page ${batchPages.length + 1} (ex. Verso)`
                    : 'Numériser un document localement'}
                </h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  {cameraError}
                </p>
              </div>
              <div className="pt-1 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#C93B4B] hover:bg-[#B22E3D] text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {batchPages.length > 0
                    ? `Importer la page ${batchPages.length + 1}`
                    : 'Importer une photo'}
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
        {viewBox.width > 0 && viewBox.height > 0 && (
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

            {hotArea && sourceMode === 'camera' && (
              <>
                <div
                  className="absolute w-7 h-7 rotate-[270deg]"
                  style={{ left: hotArea.left - 28, top: hotArea.top - 28 }}
                >
                  <CornerAngleIcon />
                </div>
                <div
                  className="absolute w-7 h-7"
                  style={{ left: hotArea.right, top: hotArea.top - 28 }}
                >
                  <CornerAngleIcon />
                </div>
                <div
                  className="absolute w-7 h-7 rotate-90"
                  style={{ left: hotArea.right, top: hotArea.bottom }}
                >
                  <CornerAngleIcon />
                </div>
                <div
                  className="absolute w-7 h-7 rotate-180"
                  style={{ left: hotArea.left - 28, top: hotArea.bottom }}
                >
                  <CornerAngleIcon />
                </div>
              </>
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
        {isProcessing && (
          <div className="absolute inset-0 z-30 bg-black/65 backdrop-blur-xs flex flex-col items-center justify-center gap-3">
            <div className="w-11 h-11 rounded-full border-4 border-[#F46B7A]/25 border-t-[#F46B7A] animate-spin" />
            <span className="text-xs font-medium text-zinc-200">
              Traitement OpenCV local...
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
                      src={p.thumbnailUrl}
                      alt={`Page ${idx + 1}`}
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

            {/* OpenCV Filter Toggle */}
            <button
              type="button"
              onClick={() => setFilterMode((v) => !v)}
              aria-pressed={filterMode}
              className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode
                  ? 'bg-zinc-900 border-[#F46B7A]/50 text-[#F46B7A]'
                  : 'bg-zinc-900 border-white/10 text-zinc-300 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{filterMode ? 'Filtre actif' : 'Original'}</span>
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
                  <span>Auto</span>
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
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleAutoDetectBorders}
                  aria-pressed={autoDetectBorders}
                  title="Activer ou désactiver la détection automatique des bords"
                  className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    autoDetectBorders
                      ? 'bg-zinc-900 border-[#F46B7A]/50 text-[#F46B7A]'
                      : 'bg-zinc-900 border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  <Scan className="w-3.5 h-3.5" />
                  <span>{autoDetectBorders ? 'Bords auto' : 'Bords off'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAutoMode((v) => !v)}
                  aria-pressed={autoMode}
                  className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    autoMode
                      ? 'bg-zinc-900 border-[#F46B7A]/50 text-[#F46B7A]'
                      : 'bg-zinc-900 border-white/10 text-zinc-300 hover:text-white'
                  }`}
                >
                  <FileSearch className="w-3.5 h-3.5" />
                  <span>{autoMode ? 'Auto QR' : 'Manuel'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Primary Thumb Action Dock */}
          {sourceMode === 'camera' ? (
            <div className="grid grid-cols-3 items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[48px] px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#F46B7A]" />
                <span>Importer</span>
              </button>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={handleCaptureCamera}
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
          }}
        />
      )}
    </div>
  );
};
