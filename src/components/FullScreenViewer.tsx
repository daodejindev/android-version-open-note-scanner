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
} from 'lucide-react';
import { AppSettings, ScannedDoc, StandardTagId } from '../types/scanner';
import { buildUserCommentWithTags, parseTagsFromComment } from '../utils/storage';
import { mergeImagesToPdf } from '../utils/pdfHelper';
import { saveDocumentsLocally } from '../utils/shareHelper';
import { AlertDialog, ConfirmDialog } from './Dialogs';
import { TagEditorModal } from './TagEditorModal';
import { StandardTagIcon } from './TagIcons';

interface FullScreenViewerProps {
  documents: ScannedDoc[];
  currentIndex: number;
  settings: AppSettings;
  onChangeIndex: (index: number) => void;
  onBack: () => void;
  onDeleteDocument: (id: string) => Promise<void>;
  onUpdateDocument: (doc: ScannedDoc) => Promise<void>;
  onOpenAbout: () => void;
  onToast: (message: string) => void;
}

export const FullScreenViewer: React.FC<FullScreenViewerProps> = ({
  documents,
  currentIndex,
  settings,
  onChangeIndex,
  onBack,
  onDeleteDocument,
  onUpdateDocument,
  onOpenAbout,
  onToast,
}) => {
  const doc = documents[currentIndex];
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showTagEditor, setShowTagEditor] = useState(false);
  const [showPngUnsupportedAlert, setShowPngUnsupportedAlert] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const dragStartRef = useRef<{
    x: number;
    y: number;
    origX: number;
    origY: number;
  } | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, [currentIndex, doc?.id]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && currentIndex > 0) {
        onChangeIndex(currentIndex - 1);
      } else if (e.key === 'ArrowRight' && currentIndex < documents.length - 1) {
        onChangeIndex(currentIndex + 1);
      } else if (e.key === 'Escape') {
        onBack();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [currentIndex, documents.length, onBack, onChangeIndex]);

  if (!doc) {
    return null;
  }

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

  const handleDownloadLocal = async () => {
    await saveDocumentsLocally([doc]);
    onToast(`Image enregistrée : ${doc.fileName}`);
  };

  const handleExportPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const pdfName = await mergeImagesToPdf([doc]);
      if (pdfName) {
        onToast(`PDF enregistré localement : ${pdfName}`);
      }
    } catch {
      onToast("Échec de l'export PDF local");
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleConfirmDelete = async () => {
    setShowDeleteConfirm(false);
    await onDeleteDocument(doc.id);
    onToast('Document supprimé');
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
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
        if (dx < 0 && currentIndex < documents.length - 1) {
          onChangeIndex(currentIndex + 1);
        } else if (dx > 0 && currentIndex > 0) {
          onChangeIndex(currentIndex - 1);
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

  return (
    <div className="h-dvh bg-zinc-950 text-white flex flex-col overflow-hidden">
      {/* Compact Dark Top Bar */}
      <header className="shrink-0 pt-[env(safe-area-inset-top)] bg-zinc-950 border-b border-white/10">
        <div className="h-14 px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Retour à la galerie"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm font-medium font-mono text-white truncate">
                {doc.fileName}
              </h1>
              <div className="text-[11px] text-zinc-400 tabular-nums">
                Page {currentIndex + 1} / {documents.length}
                {activeTags.length > 0 && ' · Étiqueté'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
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

      {/* Main Image Viewing Canvas */}
      <div
        className="relative flex-1 min-h-0 bg-black flex items-center justify-center overflow-hidden touch-none"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={toggleDoubleClickZoom}
      >
        <img
          src={doc.dataUrl}
          alt={doc.fileName}
          referrerPolicy="no-referrer"
          draggable={false}
          className="max-h-full max-w-full object-contain select-none transition-transform duration-100"
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            cursor: scale > 1 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in',
          }}
        />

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

        {currentIndex > 0 && (
          <button
            type="button"
            onClick={() => onChangeIndex(currentIndex - 1)}
            aria-label="Document précédent"
            className="absolute left-3 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-zinc-950/75 text-white hover:bg-zinc-900 border border-white/15 flex items-center justify-center shadow-lg transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {currentIndex < documents.length - 1 && (
          <button
            type="button"
            onClick={() => onChangeIndex(currentIndex + 1)}
            aria-label="Document suivant"
            className="absolute right-3 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-zinc-950/75 text-white hover:bg-zinc-900 border border-white/15 flex items-center justify-center shadow-lg transition-colors cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Thumb Action Bar */}
      <footer className="shrink-0 bg-zinc-950 border-t border-white/10 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto px-3 sm:px-6 pt-2.5 flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExportingPdf}
            className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#00E676] hover:bg-[#00C853] disabled:opacity-50 text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            <span>Exporter PDF</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadLocal}
            className="min-h-[48px] px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#00E676]" />
            <span>Sauver</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            aria-label="Supprimer ce document"
            className="min-h-[48px] px-3.5 rounded-xl bg-red-950/60 hover:bg-red-900/70 border border-red-500/30 text-red-200 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span className="hidden sm:inline">Supprimer</span>
          </button>
        </div>
      </footer>

      {showDeleteConfirm && (
        <ConfirmDialog
          title="Supprimer ce document"
          message={`Supprimer définitivement ${doc.fileName} de cet appareil ?`}
          confirmLabel="Supprimer"
          cancelLabel="Annuler"
          onConfirm={handleConfirmDelete}
          onCancel={() => setShowDeleteConfirm(false)}
        />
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
    </div>
  );
};
