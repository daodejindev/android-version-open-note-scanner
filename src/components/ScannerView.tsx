import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Palette,
  SlidersHorizontal,
  Zap,
  FileSearch,
  Settings as SettingsIcon,
  Upload,
  Camera,
  RotateCcw,
  Crop,
  Check,
  ShieldCheck,
  Maximize2,
  X,
} from 'lucide-react';
import { AppSettings, Quad, ScannedDoc } from '../types/scanner';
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
import { ensureOpenCV } from '../utils/opencvLoader';
import { createFileName } from '../utils/storage';
import { CornerAngleIcon } from './TagIcons';
import { ScanTopicDialog } from './Dialogs';
import sampleNoteImg from '../assets/images/sample_handwritten_note_1796547699795.jpg';
import sampleReceiptImg from '../assets/images/sample_printed_receipt_1796547699384.jpg';

interface ScannerViewProps {
  settings: AppSettings;
  documentCount: number;
  onSaveDocument: (doc: ScannedDoc) => Promise<void>;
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
  onSaveDocument,
  onOpenGallery,
  onOpenSettings,
  onToast,
}) => {
  const [colorMode, setColorMode] = useState(false);
  const [filterMode, setFilterMode] = useState(true);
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

  const [pendingCapture, setPendingCapture] = useState<{
    canvas: HTMLCanvasElement;
    quad: Quad | null;
    qrCode?: string;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const processorBusyRef = useRef(false);

  const [viewBox, setViewBox] = useState<ViewBoxSize>({
    width: 0,
    height: 0,
    srcWidth: 0,
    srcHeight: 0,
    offsetX: 0,
    offsetY: 0,
  });

  const docAspectRatio = resolveDocumentAspectRatio(settings);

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

  const finalizeCapture = useCallback(
    async (
      srcCanvas: HTMLCanvasElement,
      quad: Quad | null,
      topic: string | null,
      qrCode?: string
    ) => {
      setIsProcessing(true);
      await new Promise((r) => setTimeout(r, 20));
      try {
        const processed = await processScannedImage(srcCanvas, quad, {
          colorMode,
          filterMode,
          bugRotate: settings.bugRotate,
          savePng: settings.savePng,
        });

        const fileName = createFileName(topic, settings.savePng);
        const now = Date.now();
        const doc: ScannedDoc = {
          id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
          fileName,
          folder: settings.storageFolder || 'OpenNoteScanner',
          format: settings.savePng ? 'png' : 'jpg',
          dataUrl: processed.dataUrl,
          thumbnailUrl: processed.thumbnailUrl,
          width: processed.width,
          height: processed.height,
          createdAt: now,
          scanTopic: topic ?? undefined,
          tags: [],
          userComment: 'Generated using Open Note Scanner',
          qrCode,
          colorMode,
          filterMode,
        };

        await onSaveDocument(doc);
        setFlyingThumb(processed.thumbnailUrl);
        setTimeout(() => setFlyingThumb(null), 650);
        onToast(`Document enregistré localement : ${fileName}`);
      } finally {
        setIsProcessing(false);
        processorBusyRef.current = false;
      }
    },
    [
      colorMode,
      filterMode,
      settings.bugRotate,
      settings.savePng,
      settings.storageFolder,
      onSaveDocument,
      onToast,
    ]
  );

  const triggerCaptureFromCanvas = useCallback(
    (srcCanvas: HTMLCanvasElement, quad: Quad | null, qrCode?: string) => {
      if (settings.customScanTopic) {
        setPendingCapture({ canvas: srcCanvas, quad, qrCode });
      } else {
        finalizeCapture(srcCanvas, quad, null, qrCode);
      }
    },
    [settings.customScanTopic, finalizeCapture]
  );

  useEffect(() => {
    if (sourceMode !== 'camera' || cameraError || !cvReady) return;

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (
        !video ||
        video.readyState < 2 ||
        video.videoWidth === 0 ||
        processorBusyRef.current ||
        isProcessing ||
        pendingCapture
      ) {
        return;
      }

      processorBusyRef.current = true;
      try {
        recomputeViewBox(video.videoWidth, video.videoHeight);
        const det = detectPreviewDocument(
          video,
          video.videoWidth,
          video.videoHeight,
          docAspectRatio
        );
        setDetectedQuad(det.quad);

        if (autoMode && det.quad) {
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
              triggerCaptureFromCanvas(fullCanvas, det.quad, code);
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
    docAspectRatio,
    autoMode,
    settings.bugRotate,
    isProcessing,
    pendingCapture,
    recomputeViewBox,
    triggerCaptureFromCanvas,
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

  // Capture camera photo directly into the 4-corner Crop Studio so user can inspect/adjust borders before saving
  const handleShutterClick = () => {
    if (isProcessing) return;

    if (sourceMode === 'image' && imageCanvasRef.current) {
      triggerCaptureFromCanvas(imageCanvasRef.current, detectedQuad);
      return;
    }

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
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-[#00E676] shrink-0" />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold tracking-tight text-white truncate">
                {sourceMode === 'image' ? 'Recadrer le document' : 'Open Note Scanner'}
              </h1>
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
                    ? 'bg-[#00E676]/20 text-[#00E676]'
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
              <div className="w-12 h-12 rounded-xl bg-[#00E676]/15 text-[#00E676] flex items-center justify-center mx-auto">
                <Camera className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-white">
                  Numériser un document localement
                </h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  {cameraError}
                </p>
              </div>
              <div className="pt-1 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#00E676] hover:bg-[#00C853] text-zinc-950 text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Importer une photo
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
                  fill="rgba(0, 230, 118, 0.16)"
                  stroke="#00E676"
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
                        ? 'scale-125 bg-[#00E676] border-white'
                        : 'bg-zinc-950/75 border-[#00E676]'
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
            <div className="w-11 h-11 rounded-full border-4 border-[#00E676]/25 border-t-[#00E676] animate-spin" />
            <span className="text-xs font-medium text-zinc-200">
              Traitement OpenCV local...
            </span>
          </div>
        )}
      </div>

      {/* Thumb-Zone Bottom Control Dock */}
      <footer className="shrink-0 z-20 bg-zinc-950 border-t border-white/10 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-xl mx-auto px-3 pt-2.5 space-y-2.5">
          {/* Filter & Crop Tools Strip */}
          <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
            {/* Color / B&W Segmented Toggle */}
            <div className="flex items-center p-0.5 rounded-xl bg-zinc-900 border border-white/10 shrink-0">
              <button
                type="button"
                onClick={() => setColorMode(false)}
                className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  !colorMode
                    ? 'bg-zinc-800 text-[#00E676]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                N&amp;B
              </button>
              <button
                type="button"
                onClick={() => setColorMode(true)}
                className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                  colorMode
                    ? 'bg-zinc-800 text-[#00E676]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                <span>Couleur</span>
              </button>
            </div>

            {/* OpenCV Filter Toggle */}
            <button
              type="button"
              onClick={() => setFilterMode((v) => !v)}
              aria-pressed={filterMode}
              className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode
                  ? 'bg-zinc-900 border-[#00E676]/50 text-[#00E676]'
                  : 'bg-zinc-900 border-white/10 text-zinc-300 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{filterMode ? 'Filtre actif' : 'Brut'}</span>
            </button>

            {sourceMode === 'image' ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleManualCrop}
                  className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    detectedQuad
                      ? 'bg-zinc-900 border-[#00E676]/50 text-[#00E676]'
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
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAutoMode((v) => !v)}
                aria-pressed={autoMode}
                className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  autoMode
                    ? 'bg-zinc-900 border-[#00E676]/50 text-[#00E676]'
                    : 'bg-zinc-900 border-white/10 text-zinc-300 hover:text-white'
                }`}
              >
                <FileSearch className="w-3.5 h-3.5" />
                <span>{autoMode ? 'Auto QR' : 'Manuel'}</span>
              </button>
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
                <Upload className="w-4 h-4 text-[#00E676]" />
                <span>Importer</span>
              </button>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={handleShutterClick}
                  aria-label="Capturer et recadrer le document"
                  className="w-16 h-16 rounded-full border-4 border-white/90 p-1 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
                >
                  <span className="w-full h-full rounded-full bg-[#00E676] hover:bg-[#00C853] block transition-colors" />
                </button>
              </div>

              <button
                type="button"
                onClick={onOpenGallery}
                className="min-h-[48px] px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <ImageIcon className="w-4 h-4 text-[#00E676]" />
                <span className="tabular-nums">
                  Galerie{documentCount > 0 ? ` (${documentCount})` : ''}
                </span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setLoadedImage(null);
                  setDetectedQuad(null);
                  setSourceMode('camera');
                }}
                className="min-h-[48px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-200 text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>Annuler</span>
              </button>

              <button
                type="button"
                onClick={handleShutterClick}
                disabled={isProcessing}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#00E676] hover:bg-[#00C853] disabled:opacity-50 text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>Enregistrer le scan</span>
              </button>

              <button
                type="button"
                onClick={onOpenGallery}
                aria-label="Ouvrir la galerie"
                className="min-h-[48px] px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <ImageIcon className="w-4 h-4 text-[#00E676]" />
                <span className="tabular-nums">{documentCount}</span>
              </button>
            </div>
          )}
        </div>
      </footer>

      {flyingThumb && (
        <img
          src={flyingThumb}
          alt="Aperçu du document numérisé"
          className="fixed z-40 w-24 h-32 object-cover rounded-lg border-2 border-[#00E676] shadow-2xl pointer-events-none animate-fly-to-gallery"
          style={{
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
          }}
        />
      )}

      {pendingCapture && (
        <ScanTopicDialog
          onConfirm={(topic) => {
            const cap = pendingCapture;
            setPendingCapture(null);
            finalizeCapture(cap.canvas, cap.quad, topic, cap.qrCode);
          }}
          onCancel={() => {
            setPendingCapture(null);
            processorBusyRef.current = false;
          }}
        />
      )}
    </div>
  );
};
