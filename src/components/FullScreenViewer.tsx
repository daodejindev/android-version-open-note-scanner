import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Trash2,
  Tag,
  Download,
  FileText,
  Info,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  RotateCw,
  Crop,
  SlidersHorizontal,
  Camera,
  Pencil,
} from 'lucide-react';
import { AppSettings, ScannedDoc, StandardTagId } from '../types/scanner';
import {
  buildCustomFileName,
  buildUserCommentWithTags,
  parseTagsFromComment,
} from '../utils/storage';
import { removeDocumentFromAppFolder } from '../utils/localFileSaver';
import {
  buildPdfDataUrlFromPages,
  exportDocumentAsPdf,
} from '../utils/pdfHelper';
import { saveDocumentsLocally } from '../utils/shareHelper';
import { rotateScannedPage, RotationDegrees } from '../utils/rotateHelper';
import { AlertDialog, ConfirmDialog, SaveDocumentDialog } from './Dialogs';
import { TagEditorModal } from './TagEditorModal';
import { StandardTagIcon } from './TagIcons';
import { PageEditInitialTool } from './PageEditView';

interface FullScreenViewerProps {
  doc: ScannedDoc;
  settings: AppSettings;
  onBack: () => void;
  onEditPage: (pageIndex: number, initialTool: PageEditInitialTool) => void;
  onRescanPage: (pageIndex: number) => void;
  onDeleteDocument: (id: string) => Promise<void>;
  onUpdateDocument: (doc: ScannedDoc) => Promise<void>;
  onOpenAbout: () => void;
  onToast: (message: string) => void;
}

export const FullScreenViewer: React.FC<FullScreenViewerProps> = ({
  doc,
  settings,
  onBack,
  onEditPage,
  onRescanPage,
  onDeleteDocument,
  onUpdateDocument,
  onOpenAbout,
  onToast,
}) => {
  const pages =
    doc.pages && doc.pages.length > 0
      ? doc.pages
      : [
          {
            id: doc.id,
            format: doc.format === 'png' ? ('png' as const) : ('jpg' as const),
            dataUrl: doc.dataUrl,
            originalDataUrl: doc.originalDataUrl,
            sourceQuad: doc.sourceQuad,
            thumbnailUrl: doc.thumbnailUrl,
            width: doc.width,
            height: doc.height,
            colorMode: doc.colorMode,
            qrCode: doc.qrCode,
          },
        ];

  const [pageIndex, setPageIndex] = useState(0);
  const safePageIndex = Math.min(pageIndex, Math.max(0, pages.length - 1));
  const currentPage = pages[safePageIndex];

  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showTagEditor, setShowTagEditor] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [showPngUnsupportedAlert, setShowPngUnsupportedAlert] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  const dragStartRef = useRef<{
    x: number;
    y: number;
    origX: number;
    origY: number;
  } | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setPageIndex(0);
  }, [doc.id]);

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setImageLoadFailed(false);
  }, [safePageIndex, doc.id, currentPage.dataUrl]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && safePageIndex > 0) {
        setPageIndex(safePageIndex - 1);
      } else if (e.key === 'ArrowRight' && safePageIndex < pages.length - 1) {
        setPageIndex(safePageIndex + 1);
      } else if (e.key === 'Escape') {
        onBack();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [safePageIndex, pages.length, onBack]);

  const activeTags = parseTagsFromComment(doc.userComment);

  const handleTagClick = () => {
    if (doc.format === 'png' || doc.fileName.toLowerCase().endsWith('.png')) {
      setShowPngUnsupportedAlert(true);
      return;
    }
    setShowTagEditor(true);
  };

  const handleSaveTags = async (tags: StandardTagId[]) => {
    const updatedComment = buildUserCommentWithTags(doc.userComment, tags);
    const updatedDoc: ScannedDoc = {
      ...doc,
      tags,
      userComment: updatedComment,
    };
    await onUpdateDocument(updatedDoc);
    setShowTagEditor(false);
    onToast('Étiquettes mises à jour');
  };

  const allowImageExport = settings.exportFormat !== 'pdf';

  const handleDownloadImages = async () => {
    if (!allowImageExport) return;
    const targetImageFormat =
      settings.exportFormat === 'png' || settings.exportFormat === 'jpeg'
        ? settings.exportFormat
        : undefined;
    const { exportedCount, cancelled } = await saveDocumentsLocally(
      [doc],
      targetImageFormat
    );
    const fmtLabel = targetImageFormat
      ? ` (${targetImageFormat.toUpperCase()})`
      : '';
    if (exportedCount > 0) {
      onToast(
        exportedCount > 1
          ? `${exportedCount} pages exportées${fmtLabel}`
          : `Image exportée${fmtLabel}`
      );
    } else if (cancelled) {
      onToast('Export annulé');
    }
  };

  const handleExportPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const res = await exportDocumentAsPdf(doc);
      if (res.status === 'cancelled') {
        onToast('Export annulé');
        return;
      }
      onToast(
        pages.length > 1
          ? `PDF (${pages.length} pages) exporté : ${res.fileName}`
          : `PDF exporté : ${res.fileName}`
      );
    } catch {
      onToast("Échec de l'export PDF local");
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDeleteCurrentPageOnly = async () => {
    setShowDeleteConfirm(false);
    if (pages.length <= 1) {
      await onDeleteDocument(doc.id);
      onToast('Document supprimé');
      return;
    }
    const nextPages = pages.filter((_, idx) => idx !== safePageIndex);
    const firstPage = nextPages[0];
    const nextPdfDataUrl =
      doc.format === 'pdf' || doc.pdfDataUrl
        ? await buildPdfDataUrlFromPages(nextPages, doc.fileName)
        : undefined;

    const updatedDoc: ScannedDoc = {
      ...doc,
      pages: nextPages,
      totalPages: nextPages.length,
      pdfDataUrl: nextPdfDataUrl,
      dataUrl: firstPage.dataUrl,
      originalDataUrl: firstPage.originalDataUrl,
      sourceQuad: firstPage.sourceQuad,
      thumbnailUrl: firstPage.thumbnailUrl,
      width: firstPage.width,
      height: firstPage.height,
      colorMode: firstPage.colorMode,
    };
    await onUpdateDocument(updatedDoc);
    setPageIndex(Math.min(safePageIndex, nextPages.length - 1));
    onToast('Page supprimée du document');
  };

  const handleConfirmDeleteDocument = async () => {
    setShowDeleteConfirm(false);
    await onDeleteDocument(doc.id);
    onToast('Document supprimé');
  };

  const handleRenameDocument = async (newBaseName: string) => {
    setShowRenameModal(false);
    const fmt = doc.format === 'pdf' ? 'pdf' : doc.format === 'png' ? 'png' : 'jpeg';
    const nextFileName = buildCustomFileName(newBaseName, fmt);
    if (nextFileName === doc.fileName) return;

    removeDocumentFromAppFolder(doc);
    const updatedPdfDataUrl =
      doc.format === 'pdf' || doc.pdfDataUrl
        ? await buildPdfDataUrlFromPages(pages, nextFileName)
        : undefined;

    await onUpdateDocument({
      ...doc,
      fileName: nextFileName,
      pdfDataUrl: updatedPdfDataUrl,
    });
    onToast(`Document renommé : ${nextFileName}`);
  };

  const handleRotateCurrentPage = async (degrees: RotationDegrees) => {
    if (isRotating) return;
    setIsRotating(true);
    try {
      const rotatedPage = await rotateScannedPage(currentPage, degrees);
      const updatedPages = [...pages];
      updatedPages[safePageIndex] = rotatedPage;
      const firstPage = updatedPages[0];
      const updatedPdfDataUrl =
        doc.format === 'pdf' || doc.pdfDataUrl
          ? await buildPdfDataUrlFromPages(updatedPages, doc.fileName)
          : undefined;

      await onUpdateDocument({
        ...doc,
        pages: updatedPages,
        pdfDataUrl: updatedPdfDataUrl,
        dataUrl: firstPage.dataUrl,
        originalDataUrl: firstPage.originalDataUrl,
        sourceQuad: firstPage.sourceQuad,
        thumbnailUrl: firstPage.thumbnailUrl,
        width: firstPage.width,
        height: firstPage.height,
      });
      onToast(`Page pivotée de ${degrees}°`);
    } catch {
      onToast('Impossible de pivoter cette page');
    } finally {
      setIsRotating(false);
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.cancelable) {
      e.preventDefault();
    }
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setScale((prev) => {
      const next = Math.min(5, Math.max(1, Number((prev + delta).toFixed(2))));
      if (next === 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (scale > 1) {
      setIsDragging(true);
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        origX: offset.x,
        origY: offset.y,
      };
    } else {
      swipeStartRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isDragging && dragStartRef.current && scale > 1) {
      setOffset({
        x: dragStartRef.current.origX + (e.clientX - dragStartRef.current.x),
        y: dragStartRef.current.origY + (e.clientY - dragStartRef.current.y),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDragging) {
      setIsDragging(false);
      dragStartRef.current = null;
      return;
    }
    if (swipeStartRef.current && scale === 1) {
      const dx = e.clientX - swipeStartRef.current.x;
      const dy = e.clientY - swipeStartRef.current.y;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        if (dx < 0 && safePageIndex < pages.length - 1) {
          setPageIndex(safePageIndex + 1);
        } else if (dx > 0 && safePageIndex > 0) {
          setPageIndex(safePageIndex - 1);
        }
      }
      swipeStartRef.current = null;
    }
  };

  const toggleDoubleClickZoom = () => {
    if (scale > 1) {
      setScale(1);
      setOffset({ x: 0, y: 0 });
    } else {
      setScale(2.5);
    }
  };

  const showPdfOnly = settings.exportFormat === 'pdf';

  return (
    <div className="h-dvh bg-zinc-950 text-white flex flex-col overflow-hidden">
      {/* Compact Dark Top Bar */}
      <header className="shrink-0 pt-[env(safe-area-inset-top)] bg-zinc-950 border-b border-white/10">
        <div className="h-14 px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Retour au dossier de l'app"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm font-medium font-mono text-white truncate">
                {doc.fileName}
              </h1>
              <div className="text-[11px] text-zinc-400 tabular-nums truncate">
                Page {safePageIndex + 1} / {pages.length}
                {' · '}
                {doc.format.toUpperCase()}
                {' · '}
                {currentPage.colorMode ? 'Couleur' : 'N&B'}
                {currentPage.width > 0 && currentPage.height > 0
                  ? ` · ${currentPage.width}×${currentPage.height} px`
                  : ''}
                {activeTags.length > 0 && ' · Étiqueté'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowRenameModal(true)}
              title="Renommer"
              aria-label="Renommer le document"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleTagClick}
              title="Étiquettes"
              aria-label="Modifier les étiquettes"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Tag className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={onOpenAbout}
              title="À propos"
              aria-label="À propos"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Info className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Image Viewing Canvas (scoped strictly to this document's pages) */}
      <div
        className="relative flex-1 min-h-0 bg-black flex items-center justify-center overflow-hidden touch-none"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={toggleDoubleClickZoom}
      >
        {imageLoadFailed || !currentPage.dataUrl || currentPage.dataUrl === 'data:,' ? (
          <div className="flex flex-col items-center justify-center gap-3 text-zinc-400 p-6 text-center">
            <FileText className="w-12 h-12 text-zinc-500" />
            <p className="text-sm font-medium text-zinc-300">
              Aperçu d&apos;image indisponible pour cette page
            </p>
          </div>
        ) : (
          <img
            src={currentPage.dataUrl}
            alt={`${doc.fileName} - Page ${safePageIndex + 1}`}
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => setImageLoadFailed(true)}
            className="max-h-full max-w-full object-contain select-none transition-transform duration-100"
            style={{
              transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
              cursor: scale > 1 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in',
            }}
          />
        )}

        {activeTags.length > 0 && (
          <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-xl bg-zinc-950/85 border border-white/10 px-2.5 py-1.5">
            {activeTags.map((t) => (
              <StandardTagIcon
                key={t}
                tagId={t}
                active
                className="w-4 h-4"
              />
            ))}
          </div>
        )}

        {/* Compact Zoom Controls */}
        <div className="absolute top-3 right-3 flex items-center gap-1 rounded-xl bg-zinc-950/85 border border-white/10 p-1">
          <button
            type="button"
            onClick={() =>
              setScale((s) => {
                const next = Math.max(1, Number((s - 0.5).toFixed(2)));
                if (next === 1) setOffset({ x: 0, y: 0 });
                return next;
              })
            }
            aria-label="Dézoomer"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-200 hover:bg-white/10 cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="px-1.5 text-xs font-mono tabular-nums text-zinc-300">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() =>
              setScale((s) => Math.min(5, Number((s + 0.5).toFixed(2))))
            }
            aria-label="Zoomer"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-200 hover:bg-white/10 cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          {scale > 1 && (
            <button
              type="button"
              onClick={() => {
                setScale(1);
                setOffset({ x: 0, y: 0 });
              }}
              aria-label="Réinitialiser le zoom"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-200 hover:bg-white/10 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
        </div>

        {safePageIndex > 0 && (
          <button
            type="button"
            onClick={() => setPageIndex(safePageIndex - 1)}
            aria-label="Page précédente"
            className="absolute left-3 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-zinc-950/75 text-white hover:bg-zinc-900 border border-white/15 flex items-center justify-center shadow-lg transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {safePageIndex < pages.length - 1 && (
          <button
            type="button"
            onClick={() => setPageIndex(safePageIndex + 1)}
            aria-label="Page suivante"
            className="absolute right-3 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-zinc-950/75 text-white hover:bg-zinc-900 border border-white/15 flex items-center justify-center shadow-lg transition-colors cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Thumb Action Bar */}
      <footer className="shrink-0 bg-zinc-950 border-t border-white/10 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto px-3 sm:px-6 pt-2 space-y-2">
          {/* Edit Page Row: Recadrer, Filtres, Pivoter 90°/180°, Rescanner */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => onEditPage(safePageIndex, 'crop')}
              className="flex-1 min-h-[42px] px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Crop className="w-3.5 h-3.5 text-[#F46B7A]" />
              <span>Recadrer</span>
            </button>
            <button
              type="button"
              onClick={() => onEditPage(safePageIndex, 'filter')}
              className="flex-1 min-h-[42px] px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#F46B7A]" />
              <span>Filtres</span>
            </button>
            <button
              type="button"
              onClick={() => handleRotateCurrentPage(90)}
              disabled={isRotating}
              aria-label="Pivoter la page de 90 degrés"
              title="Pivoter de 90°"
              className="min-h-[42px] px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 border border-white/10 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5 text-[#F46B7A]" />
              <span>90°</span>
            </button>
            <button
              type="button"
              onClick={() => handleRotateCurrentPage(180)}
              disabled={isRotating}
              aria-label="Retourner la page de 180 degrés"
              title="Retourner à l'endroit (180°)"
              className="min-h-[42px] px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 border border-white/10 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>180°</span>
            </button>
            <button
              type="button"
              onClick={() => onRescanPage(safePageIndex)}
              className="flex-1 min-h-[42px] px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 text-[#F46B7A]" />
              <span>Rescanner</span>
            </button>
          </div>

          {/* Primary Export & Delete Row (Strictly THIS document) */}
          <div className="flex items-center gap-2">
            {showPdfOnly ? (
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={isExportingPdf}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#C93B4B] hover:bg-[#B22E3D] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span className="tabular-nums">
                  {pages.length > 1
                    ? `Exporter PDF (${pages.length} p.)`
                    : 'Exporter PDF'}
                </span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleDownloadImages}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#C93B4B] hover:bg-[#B22E3D] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Exporter {settings.exportFormat.toUpperCase()}</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={isExportingPdf}
                  className="min-h-[48px] px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-[#F46B7A]" />
                  <span>PDF</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              aria-label="Supprimer"
              className="min-h-[48px] px-3.5 rounded-xl bg-red-950/60 hover:bg-red-900/70 border border-red-500/30 text-red-200 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span className="hidden sm:inline">Supprimer</span>
            </button>
          </div>
        </div>
      </footer>

      {showDeleteConfirm && pages.length === 1 && (
        <ConfirmDialog
          title="Supprimer ce document"
          message={`Supprimer définitivement ${doc.fileName} de cet appareil ?`}
          confirmLabel="Supprimer"
          cancelLabel="Annuler"
          onConfirm={handleConfirmDeleteDocument}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}

      {showDeleteConfirm && pages.length > 1 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowDeleteConfirm(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white text-slate-900 p-6 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Supprimer du document
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Ce document contient {pages.length} pages. Que souhaitez-vous supprimer ?
              </p>
            </div>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleDeleteCurrentPageOnly}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 text-sm font-semibold flex items-center justify-between transition-colors cursor-pointer"
              >
                <span>Uniquement cette page</span>
                <span className="font-mono tabular-nums">
                  Page {safePageIndex + 1}
                </span>
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteDocument}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-sm font-semibold flex items-center justify-between transition-colors cursor-pointer"
              >
                <span>Tout le document ({pages.length} pages)</span>
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {showTagEditor && (
        <TagEditorModal
          initialTags={activeTags}
          settings={settings}
          onSave={handleSaveTags}
          onClose={() => setShowTagEditor(false)}
        />
      )}

      {showPngUnsupportedAlert && (
        <AlertDialog
          title="Format PNG"
          message="Les étiquettes intégrées ne sont prises en charge que pour les fichiers JPEG."
          onClose={() => setShowPngUnsupportedAlert(false)}
        />
      )}

      {showRenameModal && (
        <SaveDocumentDialog
          title="Renommer le document"
          defaultBaseName={doc.fileName.replace(/\.(pdf|jpe?g|png)$/i, '')}
          extension={doc.format === 'pdf' ? 'pdf' : doc.format === 'png' ? 'png' : 'jpg'}
          confirmLabel="Renommer"
          onConfirm={handleRenameDocument}
          onCancel={() => setShowRenameModal(false)}
        />
      )}
    </div>
  );
};
