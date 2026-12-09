import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Trash2,
  FileText,
  Download,
  Info,
  CheckSquare,
  X,
  Camera,
  Check,
  Layers,
} from 'lucide-react';
import { AppSettings, ScannedDoc } from '../types/scanner';
import { exportDocumentAsPdf } from '../utils/pdfHelper';
import { saveDocumentsLocally } from '../utils/shareHelper';
import { ConfirmDialog } from './Dialogs';

interface GalleryViewProps {
  documents: ScannedDoc[];
  settings: AppSettings;
  onBackToScanner: () => void;
  onOpenDocument: (docId: string) => void;
  onDeleteDocuments: (ids: string[]) => Promise<void>;
  onClearAllDocuments: () => Promise<void>;
  onOpenAbout: () => void;
  onToast: (message: string) => void;
}

export const GalleryView: React.FC<GalleryViewProps> = ({
  documents,
  settings,
  onBackToScanner,
  onOpenDocument,
  onDeleteDocuments,
  onClearAllDocuments,
  onOpenAbout,
  onToast,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectionMode, setSelectionMode] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [brokenDocIds, setBrokenDocIds] = useState<Set<string>>(new Set());
  const longPressTimerRef = useRef<number | null>(null);
  const isDragSelectingRef = useRef(false);
  const ignoreNextClickRef = useRef(false);

  const selectedDocs = documents.filter((d) => selectedIds.has(d.id));

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      if (next.size === 0) {
        setSelectionMode(false);
      } else {
        setSelectionMode(true);
      }
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setSelectionMode(false);
  };

  const selectAll = () => {
    setSelectionMode(true);
    setSelectedIds(new Set(documents.map((d) => d.id)));
  };

  const handlePointerDown = (id: string) => {
    longPressTimerRef.current = window.setTimeout(() => {
      ignoreNextClickRef.current = true;
      isDragSelectingRef.current = true;
      setSelectionMode(true);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    }, 420);
  };

  const handlePointerUpOrCancel = () => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    isDragSelectingRef.current = false;
  };

  const handlePointerEnter = (id: string) => {
    if (isDragSelectingRef.current) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    }
  };

  const handleItemClick = (id: string) => {
    if (ignoreNextClickRef.current) {
      ignoreNextClickRef.current = false;
      return;
    }
    if (selectionMode) {
      toggleSelected(id);
    } else {
      onOpenDocument(id);
    }
  };

  const handleExportSelectedPdf = async () => {
    if (selectedDocs.length === 0) {
      setSelectionMode(true);
      onToast('Sélectionnez le document à exporter en PDF');
      return;
    }
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const exportedNames: string[] = [];
      let cancelled = false;
      for (const d of selectedDocs) {
        const res = await exportDocumentAsPdf(d);
        if (res.status === 'cancelled') {
          cancelled = true;
          break;
        }
        exportedNames.push(res.fileName);
      }
      if (exportedNames.length > 0) {
        onToast(
          exportedNames.length === 1
            ? `PDF exporté : ${exportedNames[0]}`
            : `${exportedNames.length} documents PDF exportés`
        );
      } else if (cancelled) {
        onToast('Export annulé');
      }
    } catch {
      onToast("Échec de l'export PDF local.");
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportSelectedImages = async () => {
    if (settings.exportFormat === 'pdf') return;
    if (selectedDocs.length === 0) {
      setSelectionMode(true);
      onToast('Sélectionnez le document à exporter');
      return;
    }
    const targetImageFormat =
      settings.exportFormat === 'png' || settings.exportFormat === 'jpeg'
        ? settings.exportFormat
        : undefined;
    const { exportedCount, cancelled } = await saveDocumentsLocally(
      selectedDocs,
      targetImageFormat
    );
    const fmtLabel = targetImageFormat
      ? ` (${targetImageFormat.toUpperCase()})`
      : '';
    if (exportedCount > 0) {
      onToast(
        exportedCount === 1
          ? `Image exportée${fmtLabel}`
          : `${exportedCount} images exportées${fmtLabel}`
      );
    } else if (cancelled) {
      onToast('Export annulé');
    }
  };

  const handleConfirmDelete = async () => {
    const ids = Array.from(selectedIds);
    setShowDeleteConfirm(false);
    await onDeleteDocuments(ids);
    clearSelection();
    onToast(
      ids.length === 1
        ? '1 document supprimé'
        : `${ids.length} documents supprimés`
    );
  };

  return (
    <div
      className="min-h-dvh bg-slate-50 text-slate-900 flex flex-col select-none"
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
    >
      {/* Clean Mobile Top Bar */}
      <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="h-14 px-3 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={selectionMode ? clearSelection : onBackToScanner}
              aria-label={
                selectionMode ? 'Quitter la sélection' : 'Retour au scanner'
              }
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              {selectionMode ? (
                <X className="w-5 h-5" />
              ) : (
                <ArrowLeft className="w-5 h-5" />
              )}
            </button>
            <h1 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 truncate tabular-nums">
              {selectionMode
                ? `${selectedIds.size} sélectionné${selectedIds.size > 1 ? 's' : ''}`
                : "Dossier de l'app"}
            </h1>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {documents.length > 0 && !selectionMode && (
              <button
                type="button"
                onClick={() => setSelectionMode(true)}
                className="min-h-[44px] px-3 flex items-center gap-1.5 rounded-xl text-slate-700 hover:bg-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <CheckSquare className="w-4 h-4 text-[#C93B4B]" />
                <span>Sélectionner</span>
              </button>
            )}

            {selectionMode && documents.length > 0 && (
              <button
                type="button"
                onClick={
                  selectedIds.size === documents.length
                    ? clearSelection
                    : selectAll
                }
                className="min-h-[44px] px-3 flex items-center rounded-xl text-[#B82E3D] hover:bg-rose-50 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                {selectedIds.size === documents.length ? 'Aucun' : 'Tout'}
              </button>
            )}

            <button
              type="button"
              onClick={onOpenAbout}
              title="À propos"
              aria-label="À propos"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Info className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Gallery Grid (1 Card = 1 Document, single or multi-page PDF) */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 pb-28">
        {documents.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
            <div className="w-16 h-16 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 mb-4 shadow-xs">
              <Camera className="w-8 h-8" />
            </div>
            <h2 className="text-lg font-semibold text-slate-900">
              Dossier de l&apos;app vide
            </h2>
            <p className="mt-1.5 text-sm text-slate-500 max-w-sm leading-relaxed">
              Vos documents restent isolés dans le dossier privé de
              l&apos;application (jamais dans la galerie de l&apos;appareil ni
              sur le cloud).
            </p>
            <button
              type="button"
              onClick={onBackToScanner}
              className="mt-6 min-h-[48px] px-5 py-2.5 text-sm font-semibold text-white bg-[#C93B4B] hover:bg-[#B22E3D] rounded-xl transition-colors cursor-pointer"
            >
              Ouvrir le scanner
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {documents.map((doc) => {
              const isSelected = selectedIds.has(doc.id);
              const pageCount = doc.pages?.length || 1;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onPointerDown={() => handlePointerDown(doc.id)}
                  onPointerEnter={() => handlePointerEnter(doc.id)}
                  onClick={() => handleItemClick(doc.id)}
                  className={`group relative rounded-2xl overflow-hidden bg-white border text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C93B4B] cursor-pointer ${
                    isSelected
                      ? 'border-[#C93B4B] ring-2 ring-[#C93B4B]'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="relative aspect-[3/4] w-full bg-slate-100 overflow-hidden">
                    {brokenDocIds.has(doc.id) ? (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-slate-400 bg-slate-100">
                        <FileText className="w-8 h-8 text-slate-400" />
                        <span className="text-[11px] font-medium text-slate-500">
                          {doc.format.toUpperCase()}
                        </span>
                      </div>
                    ) : (
                      <img
                        src={
                          doc.thumbnailUrl && doc.thumbnailUrl !== 'data:,'
                            ? doc.thumbnailUrl
                            : doc.dataUrl
                        }
                        alt={doc.fileName}
                        referrerPolicy="no-referrer"
                        draggable={false}
                        onError={(e) => {
                          const target = e.currentTarget;
                          if (
                            target.dataset.fallbackApplied !== '1' &&
                            doc.dataUrl &&
                            doc.dataUrl !== 'data:,' &&
                            target.src !== doc.dataUrl
                          ) {
                            target.dataset.fallbackApplied = '1';
                            target.src = doc.dataUrl;
                          } else {
                            setBrokenDocIds((prev) => {
                              const next = new Set(prev);
                              next.add(doc.id);
                              return next;
                            });
                          }
                        }}
                        className="w-full h-full object-cover transition-transform duration-150 group-hover:scale-[1.02]"
                      />
                    )}

                    {pageCount > 1 && (
                      <div className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-lg bg-zinc-950/85 px-2 py-0.5 text-[11px] font-medium text-white tabular-nums">
                        <Layers className="w-3 h-3 text-[#F46B7A]" />
                        <span>{pageCount} pages</span>
                      </div>
                    )}

                    {selectionMode && (
                      <div
                        className={`absolute inset-0 flex items-start justify-end p-2.5 ${
                          isSelected ? 'bg-[#C93B4B]/20' : ''
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-full flex items-center justify-center shadow ${
                            isSelected
                              ? 'bg-[#C93B4B] text-white'
                              : 'bg-white/90 border border-slate-300 text-transparent'
                          }`}
                        >
                          <Check className="w-4 h-4" />
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Unboxed quiet metadata */}
                  <div className="px-3 py-2.5">
                    <div className="text-xs font-mono font-medium text-slate-900 truncate">
                      {doc.fileName}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 flex items-center gap-1.5 tabular-nums">
                      <span>{doc.format.toUpperCase()}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {pageCount > 1 ? `${pageCount} p.` : doc.colorMode ? 'Couleur' : 'N&B'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Thumb-Zone Bottom Action Bar — exports ONLY selected documents */}
      {documents.length > 0 && (
        <footer className="fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="max-w-4xl mx-auto px-3 sm:px-6 pt-2.5 flex items-center gap-2">
            {selectedDocs.length === 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSelectionMode(true);
                    onToast('Sélectionnez un document à exporter');
                  }}
                  className="flex-1 min-h-[48px] px-4 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <CheckSquare className="w-4 h-4 text-[#C93B4B]" />
                  <span>Sélectionner pour exporter</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowClearAllConfirm(true)}
                  className="min-h-[48px] px-3.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Tout supprimer</span>
                </button>
              </>
            ) : (
              <>
                {settings.exportFormat === 'pdf' ? (
                  <button
                    type="button"
                    onClick={handleExportSelectedPdf}
                    disabled={isExportingPdf}
                    className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#C93B4B] hover:bg-[#B22E3D] disabled:opacity-45 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <FileText className="w-4 h-4" />
                    <span className="tabular-nums">
                      Exporter PDF ({selectedDocs.length})
                    </span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleExportSelectedImages}
                      className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#C93B4B] hover:bg-[#B22E3D] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span className="tabular-nums">
                        Exporter {settings.exportFormat.toUpperCase()} (
                        {selectedDocs.length})
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportSelectedPdf}
                      disabled={isExportingPdf}
                      className="min-h-[48px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-800 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-[#C93B4B]" />
                      <span>PDF</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="min-h-[48px] px-3.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Supprimer</span>
                </button>
              </>
            )}
          </div>
        </footer>
      )}

      {showDeleteConfirm && (
        <ConfirmDialog
          title="Supprimer la sélection"
          message={`Supprimer définitivement ${selectedIds.size} ${
            selectedIds.size === 1 ? 'document' : 'documents'
          } de l'appareil ?`}
          confirmLabel="Supprimer"
          cancelLabel="Annuler"
          onConfirm={handleConfirmDelete}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}

      {showClearAllConfirm && (
        <ConfirmDialog
          title="Tout supprimer"
          message={`Effacer définitivement les ${documents.length} ${
            documents.length === 1 ? 'document stocké' : 'documents stockés'
          } localement sur cet appareil ?`}
          confirmLabel="Tout supprimer"
          cancelLabel="Annuler"
          onConfirm={async () => {
            setShowClearAllConfirm(false);
            clearSelection();
            await onClearAllDocuments();
          }}
          onCancel={() => setShowClearAllConfirm(false)}
        />
      )}
    </div>
  );
};
