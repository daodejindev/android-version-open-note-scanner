import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Crop,
  Maximize2,
  Palette,
  RotateCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import { AppSettings, Quad, ScannedDoc, ScannedPage } from '../types/scanner';
import { resolveDocumentAspectRatio } from '../utils/geometry';
import {
  detectPreviewDocument,
  processScannedImage,
} from '../utils/imageProcessor';
import {
  rotateCanvas,
  rotateQuadCoords,
  RotationDegrees,
} from '../utils/rotateHelper';
import { buildPdfDataUrlFromPages } from '../utils/pdfHelper';
import { ensureOpenCV } from '../utils/opencvLoader';

export type PageEditInitialTool = 'crop' | 'filter';

interface PageEditViewProps {
  doc: ScannedDoc;
  pageIndex: number;
  settings: AppSettings;
  initialTool: PageEditInitialTool;
  onSave: (updated: ScannedDoc) => Promise<void>;
  onRescan: () => void;
  onCancel: () => void;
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

function buildFallbackQuad(w: number, h: number, inset = 0.08): Quad {
  return [
    { x: w * inset, y: h * inset },
    { x: w * (1 - inset), y: h * inset },
    { x: w * (1 - inset), y: h * (1 - inset) },
    { x: w * inset, y: h * (1 - inset) },
  ];
}

export const PageEditView: React.FC<PageEditViewProps> = ({
  doc,
  pageIndex,
  settings,
  initialTool,
  onSave,
  onRescan,
  onCancel,
  onToast,
}) => {
  const currentPage = doc.pages[pageIndex] ?? doc;
  const [activeTool, setActiveTool] = useState<PageEditInitialTool>(initialTool);
  const [colorMode, setColorMode] = useState<boolean>(currentPage.colorMode);
  const [sharpenMode, setSharpenMode] = useState<boolean>(settings.sharpenFilter);
  const [lowLightMode, setLowLightMode] = useState<boolean>(settings.lowLightFilter);
  const [quad, setQuad] = useState<Quad | null>(currentPage.sourceQuad ?? null);
  const [sourceVersion, setSourceVersion] = useState(0);
  const [draggingCorner, setDraggingCorner] = useState<number | null>(null);
  const [cvReady, setCvReady] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isRenderingPreview, setIsRenderingPreview] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);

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
        if (active) onToast("Erreur d'initialisation OpenCV");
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
    setViewBox({
      width: drawW,
      height: drawH,
      srcWidth: srcW,
      srcHeight: srcH,
      offsetX: (cw - drawW) / 2,
      offsetY: (ch - drawH) / 2,
    });
  }, []);

  // Load original (or current) image of the active page into working source canvas
  useEffect(() => {
    const srcUrl =
      currentPage.originalDataUrl && currentPage.originalDataUrl !== 'data:,'
        ? currentPage.originalDataUrl
        : currentPage.dataUrl;
    if (!srcUrl || srcUrl === 'data:,') {
      onToast("Impossible de charger l'image source");
      return;
    }
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w <= 0 || h <= 0) {
        onToast("Image source invalide");
        return;
      }
      const offscreen = document.createElement('canvas');
      offscreen.width = w;
      offscreen.height = h;
      const ctx = offscreen.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      sourceCanvasRef.current = offscreen;

      if (currentPage.sourceQuad) {
        setQuad(currentPage.sourceQuad);
      } else if (initialTool === 'crop') {
        setQuad(buildFallbackQuad(w, h, 0.05));
      } else {
        setQuad(null);
      }

      setSourceVersion((v) => v + 1);
    };
    img.onerror = () => {
      onToast("Impossible de charger l'image à modifier");
    };
    img.src = srcUrl;
  }, [
    doc.id,
    pageIndex,
    currentPage.originalDataUrl,
    currentPage.dataUrl,
    currentPage.sourceQuad,
    initialTool,
    onToast,
  ]);

  // Draw working source canvas onto visible canvas in crop mode
  const syncCropCanvas = useCallback(() => {
    const src = sourceCanvasRef.current;
    const dst = displayCanvasRef.current;
    if (!src || !dst) return;
    dst.width = src.width;
    dst.height = src.height;
    const ctx = dst.getContext('2d');
    if (ctx) {
      ctx.drawImage(src, 0, 0);
    }
    recomputeViewBox(src.width, src.height);
  }, [recomputeViewBox]);

  useEffect(() => {
    if (activeTool === 'crop' && sourceVersion > 0) {
      syncCropCanvas();
    }
  }, [activeTool, sourceVersion, syncCropCanvas]);

  useEffect(() => {
    const onResize = () => {
      if (activeTool === 'crop' && sourceCanvasRef.current) {
        recomputeViewBox(
          sourceCanvasRef.current.width,
          sourceCanvasRef.current.height
        );
      }
    };
    const observer = new ResizeObserver(onResize);
    if (containerRef.current) {
      observer.observe(containerRef.current);
    }
    window.addEventListener('resize', onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [activeTool, recomputeViewBox]);

  // Fast live OpenCV preview when viewing/changing filters
  useEffect(() => {
    if (activeTool !== 'filter' || sourceVersion === 0 || !cvReady) return;
    const src = sourceCanvasRef.current;
    if (!src) return;

    let cancelled = false;
    setIsRenderingPreview(true);

    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(src.width, src.height));
    const pw = Math.max(1, Math.round(src.width * scale));
    const ph = Math.max(1, Math.round(src.height * scale));
    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = pw;
    previewCanvas.height = ph;
    const pCtx = previewCanvas.getContext('2d', { willReadFrequently: true });
    if (pCtx) {
      pCtx.drawImage(src, 0, 0, pw, ph);
    }

    const scaledQuad: Quad | null = quad
      ? ([
          { x: quad[0].x * scale, y: quad[0].y * scale },
          { x: quad[1].x * scale, y: quad[1].y * scale },
          { x: quad[2].x * scale, y: quad[2].y * scale },
          { x: quad[3].x * scale, y: quad[3].y * scale },
        ] as Quad)
      : null;

    processScannedImage(previewCanvas, scaledQuad, {
      colorMode,
      bugRotate: false,
      savePng: false,
      sharpen: sharpenMode,
      lowLight: lowLightMode,
    })
      .then((res) => {
        if (!cancelled) {
          setPreviewUrl(res.dataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) {
          onToast("Impossible d'afficher l'aperçu du filtre");
        }
      })
      .finally(() => {
        if (!cancelled) setIsRenderingPreview(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeTool,
    sourceVersion,
    cvReady,
    quad,
    colorMode,
    sharpenMode,
    lowLightMode,
    onToast,
  ]);

  const handleSwitchTool = (tool: PageEditInitialTool) => {
    if (tool === 'crop' && !quad && sourceCanvasRef.current) {
      setQuad(
        buildFallbackQuad(
          sourceCanvasRef.current.width,
          sourceCanvasRef.current.height,
          0.05
        )
      );
    }
    setActiveTool(tool);
  };

  const handleRotate = (degrees: RotationDegrees) => {
    const src = sourceCanvasRef.current;
    if (!src) return;
    const oldW = src.width;
    const oldH = src.height;
    sourceCanvasRef.current = rotateCanvas(src, degrees);

    if (quad) {
      setQuad(rotateQuadCoords(quad, oldW, oldH, degrees));
    }

    setSourceVersion((v) => v + 1);
  };

  const handleToggleWholeImage = () => {
    const src = sourceCanvasRef.current;
    if (!src) return;
    if (quad) {
      setQuad(null);
      onToast('Image entière sélectionnée');
    } else {
      setQuad(buildFallbackQuad(src.width, src.height, 0.05));
      onToast('Déplacez les 4 coins pour recadrer');
    }
  };

  const handleRedetectEdges = () => {
    const src = sourceCanvasRef.current;
    if (!src) return;
    if (!cvReady) {
      onToast('Moteur OpenCV en cours de chargement...');
      return;
    }
    const det = detectPreviewDocument(src, src.width, src.height, docAspectRatio);
    if (det.quad) {
      setQuad(det.quad);
      onToast('Bords détectés automatiquement');
    } else {
      setQuad(buildFallbackQuad(src.width, src.height, 0.06));
      onToast('Aucun bord trouvé — ajustez manuellement');
    }
  };

  const handleCornerPointerMove = (e: React.PointerEvent) => {
    if (
      activeTool !== 'crop' ||
      draggingCorner === null ||
      !quad ||
      !containerRef.current
    ) {
      return;
    }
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
    const next = [...quad] as Quad;
    next[draggingCorner] = { x: sx, y: sy };
    setQuad(next);
  };

  const handleSaveChanges = async () => {
    const src = sourceCanvasRef.current;
    if (!src || isSaving) return;
    setIsSaving(true);
    await new Promise((r) => setTimeout(r, 20));
    try {
      const saveAsPng =
        currentPage.format === 'png' || settings.exportFormat === 'png';
      const processed = await processScannedImage(src, quad, {
        colorMode,
        bugRotate: false,
        savePng: saveAsPng,
        sharpen: sharpenMode,
        lowLight: lowLightMode,
      });

      const updatedOriginal = src.toDataURL('image/jpeg', 0.95);
      const updatedPage: ScannedPage = {
        id: doc.pages[pageIndex]?.id || doc.id,
        format: saveAsPng ? 'png' : 'jpg',
        dataUrl: processed.dataUrl,
        originalDataUrl: updatedOriginal,
        sourceQuad: quad,
        thumbnailUrl: processed.thumbnailUrl,
        width: processed.width,
        height: processed.height,
        colorMode,
        qrCode: currentPage.qrCode,
      };

      const updatedPages =
        doc.pages.length > 0 ? [...doc.pages] : [updatedPage];
      updatedPages[pageIndex] = updatedPage;
      const firstPage = updatedPages[0];
      const updatedPdfDataUrl =
        doc.format === 'pdf' || doc.pdfDataUrl
          ? await buildPdfDataUrlFromPages(updatedPages, doc.fileName)
          : undefined;

      const updatedDoc: ScannedDoc = {
        ...doc,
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

      await onSave(updatedDoc);
      onToast('Page mise à jour');
    } catch {
      onToast("Échec de l'enregistrement des modifications");
    } finally {
      setIsSaving(false);
    }
  };

  const displayQuad =
    activeTool === 'crop' && quad && viewBox.srcWidth > 0 && viewBox.srcHeight > 0
      ? quad.map((pt) => ({
          x: (pt.x / viewBox.srcWidth) * viewBox.width,
          y: (pt.y / viewBox.srcHeight) * viewBox.height,
        }))
      : null;

  return (
    <div className="h-dvh w-full bg-zinc-950 text-white flex flex-col overflow-hidden select-none">
      {/* Compact Dark Top Bar */}
      <header className="shrink-0 z-20 pt-[env(safe-area-inset-top)] bg-zinc-950 border-b border-white/10">
        <div className="h-14 px-3 sm:px-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onCancel}
              aria-label="Annuler les modifications"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold text-white truncate">
                {activeTool === 'crop'
                  ? `Recadrer · Page ${pageIndex + 1}`
                  : `Filtres · Page ${pageIndex + 1}`}
              </h1>
              <div className="text-[11px] text-zinc-400 font-mono truncate">
                {doc.fileName}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onRescan}
            className="min-h-[40px] px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-[#F46B7A]" />
            <span>Rescanner</span>
          </button>
        </div>
      </header>

      {/* Main Editor Canvas */}
      <div
        ref={containerRef}
        className="relative flex-1 min-h-0 overflow-hidden bg-black flex items-center justify-center"
        onPointerMove={handleCornerPointerMove}
        onPointerUp={() => setDraggingCorner(null)}
        onPointerCancel={() => setDraggingCorner(null)}
      >
        {activeTool === 'crop' ? (
          <>
            <canvas
              ref={displayCanvasRef}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
            />
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 pointer-events-none max-w-[92%]">
              <div className="px-3.5 py-1.5 rounded-lg bg-zinc-950/85 backdrop-blur-md border border-white/15 text-xs font-medium text-zinc-100 whitespace-nowrap truncate shadow-lg">
                {quad
                  ? 'Glissez les 4 coins pour ajuster les bords'
                  : 'Mode image entière (sans recadrage)'}
              </div>
            </div>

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
                  {displayQuad && (
                    <polygon
                      points={displayQuad.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill="rgba(244, 107, 122, 0.16)"
                      stroke="#F46B7A"
                      strokeWidth="2.5"
                    />
                  )}
                </svg>

                {displayQuad &&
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
          </>
        ) : (
          <div className="relative w-full h-full flex items-center justify-center p-2">
            {previewUrl && previewUrl !== 'data:,' ? (
              <img
                src={previewUrl}
                alt="Aperçu du filtre"
                referrerPolicy="no-referrer"
                onError={() => setPreviewUrl(null)}
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <img
                src={currentPage.dataUrl}
                alt={doc.fileName}
                referrerPolicy="no-referrer"
                className="max-h-full max-w-full object-contain opacity-60"
              />
            )}
            {isRenderingPreview && (
              <div className="absolute top-3 right-3 px-3 py-1.5 rounded-lg bg-zinc-950/85 border border-white/15 text-xs text-zinc-200">
                Aperçu OpenCV...
              </div>
            )}
          </div>
        )}

        {isSaving && (
          <div className="absolute inset-0 z-30 bg-black/65 backdrop-blur-xs flex flex-col items-center justify-center gap-3">
            <div className="w-11 h-11 rounded-full border-4 border-[#F46B7A]/25 border-t-[#F46B7A] animate-spin" />
            <span className="text-xs font-medium text-zinc-200">
              Application OpenCV locale...
            </span>
          </div>
        )}
      </div>

      {/* Thumb-Zone Editor Dock */}
      <footer className="shrink-0 z-20 bg-zinc-950 border-t border-white/10 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-xl mx-auto px-3 pt-2.5 space-y-2.5">
          {/* Mode & Tool Controls */}
          <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
            {/* Switch between Recadrer & Filtres */}
            <div className="flex items-center p-0.5 rounded-xl bg-zinc-900 border border-white/10 shrink-0">
              <button
                type="button"
                onClick={() => handleSwitchTool('crop')}
                className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                  activeTool === 'crop'
                    ? 'bg-zinc-800 text-[#F46B7A]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Crop className="w-3.5 h-3.5" />
                <span>Recadrer</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTool('filter')}
                className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                  activeTool === 'filter'
                    ? 'bg-zinc-800 text-[#F46B7A]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Filtres</span>
              </button>
            </div>

            {activeTool === 'crop' ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleWholeImage}
                  className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    quad
                      ? 'bg-zinc-900 border-[#F46B7A]/50 text-[#F46B7A]'
                      : 'bg-zinc-900 border-white/10 text-zinc-300 hover:text-white'
                  }`}
                >
                  {quad ? (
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
                  className="min-h-[38px] px-2.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-200 hover:text-white text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Auto</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="flex items-center p-0.5 rounded-xl bg-zinc-900 border border-white/10">
                  <button
                    type="button"
                    onClick={() => setColorMode(true)}
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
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
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      !colorMode
                        ? 'bg-zinc-800 text-[#F46B7A]'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    N&amp;B
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setLowLightMode((v) => !v)}
                  aria-pressed={lowLightMode}
                  title="Améliorer éclairage et contraste"
                  className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    lowLightMode
                      ? 'bg-zinc-900 border-[#F46B7A]/50 text-[#F46B7A]'
                      : 'bg-zinc-900 border-white/10 text-zinc-300 hover:text-white'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Éclairage +</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSharpenMode((v) => !v)}
                  aria-pressed={sharpenMode}
                  title="Filtre de netteté fixe"
                  className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    sharpenMode
                      ? 'bg-zinc-900 border-[#F46B7A]/50 text-[#F46B7A]'
                      : 'bg-zinc-900 border-white/10 text-zinc-300 hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Netteté</span>
                </button>
              </div>
            )}

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleRotate(90)}
                aria-label="Pivoter de 90 degrés"
                title="Pivoter 90°"
                className="min-h-[38px] px-2.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-200 hover:text-white text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>90°</span>
              </button>
              <button
                type="button"
                onClick={() => handleRotate(180)}
                aria-label="Retourner de 180 degrés"
                title="Retourner 180°"
                className="min-h-[38px] px-2.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-200 hover:text-white text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>180°</span>
              </button>
            </div>
          </div>

          {/* Primary Save Row */}
          <div className="flex items-center gap-2.5 pt-0.5">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[48px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-200 text-sm font-medium inline-flex items-center justify-center transition-colors whitespace-nowrap cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={handleSaveChanges}
              disabled={isSaving}
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#C93B4B] hover:bg-[#B22E3D] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Enregistrer les modifications</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
