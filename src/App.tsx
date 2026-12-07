import { useCallback, useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { AppScreen, AppSettings, ScannedDoc } from './types/scanner';
import {
  clearAllDocuments,
  deleteDocuments,
  getAllDocuments,
  loadSettings,
  putDocument,
  saveSettings,
} from './utils/storage';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { RescanTarget, ScannerView } from './components/ScannerView';
import { GalleryView } from './components/GalleryView';
import { FullScreenViewer } from './components/FullScreenViewer';
import { PageEditInitialTool, PageEditView } from './components/PageEditView';
import { SettingsView } from './components/SettingsView';
import {
  AboutDialog,
  PrivacyPolicyDialog,
} from './components/Dialogs';

export function App() {
  const [screen, setScreen] = useState<AppScreen>('scanner');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [documents, setDocuments] = useState<ScannedDoc[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [editingPage, setEditingPage] = useState<{
    doc: ScannedDoc;
    pageIndex: number;
    initialTool: PageEditInitialTool;
  } | null>(null);
  const [rescanTarget, setRescanTarget] = useState<RescanTarget | null>(null);

  const [showAbout, setShowAbout] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 2600);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const refreshDocuments = useCallback(async () => {
    const docs = await getAllDocuments();
    setDocuments(docs);
    return docs;
  }, []);

  useEffect(() => {
    refreshDocuments();
  }, [refreshDocuments]);

  const handleUpdateSettings = (next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const handleSaveDocument = async (doc: ScannedDoc) => {
    await putDocument(doc);
    await refreshDocuments();
  };

  const handleUpdateDocument = async (doc: ScannedDoc) => {
    await putDocument(doc);
    await refreshDocuments();
    setActiveDocId(doc.id);
  };

  const handleDeleteDocuments = async (ids: string[]) => {
    await deleteDocuments(ids);
    await refreshDocuments();
  };

  const handleClearAllDocuments = async () => {
    await clearAllDocuments(settings.storageFolder);
    setDocuments([]);
    setActiveDocId(null);
    showToast("Tous les documents du dossier de l'app ont été supprimés");
  };

  const handleDeleteSingleFromViewer = async (id: string) => {
    await deleteDocuments([id]);
    await refreshDocuments();
    setActiveDocId(null);
    setScreen('gallery');
  };

  const activeDoc =
    activeDocId !== null
      ? documents.find((d) => d.id === activeDocId) ?? null
      : null;

  return (
    <div className="min-h-dvh">
      {screen === 'scanner' && (
        <ScannerView
          key={
            rescanTarget
              ? `rescan-${rescanTarget.doc.id}-${rescanTarget.pageIndex}`
              : 'scanner-main'
          }
          settings={settings}
          documentCount={documents.length}
          rescanTarget={rescanTarget}
          onUpdateSettings={handleUpdateSettings}
          onSaveDocument={handleSaveDocument}
          onReplaceRescannedDoc={async (updatedDoc) => {
            await handleUpdateDocument(updatedDoc);
            setRescanTarget(null);
            setScreen('viewer');
          }}
          onCancelRescan={() => {
            setRescanTarget(null);
            setScreen('viewer');
          }}
          onOpenGallery={() => setScreen('gallery')}
          onOpenSettings={() => setScreen('settings')}
          onToast={showToast}
        />
      )}

      {screen === 'gallery' && (
        <GalleryView
          documents={documents}
          settings={settings}
          onBackToScanner={() => {
            setRescanTarget(null);
            setScreen('scanner');
          }}
          onOpenDocument={(docId) => {
            setActiveDocId(docId);
            setScreen('viewer');
          }}
          onDeleteDocuments={handleDeleteDocuments}
          onClearAllDocuments={handleClearAllDocuments}
          onOpenAbout={() => setShowAbout(true)}
          onToast={showToast}
        />
      )}

      {screen === 'viewer' && activeDoc && (
        <FullScreenViewer
          doc={activeDoc}
          settings={settings}
          onBack={() => {
            setActiveDocId(null);
            setScreen('gallery');
          }}
          onEditPage={(pageIndex, initialTool) => {
            setEditingPage({ doc: activeDoc, pageIndex, initialTool });
            setScreen('edit');
          }}
          onRescanPage={(pageIndex) => {
            setRescanTarget({ doc: activeDoc, pageIndex });
            setScreen('scanner');
          }}
          onDeleteDocument={handleDeleteSingleFromViewer}
          onUpdateDocument={handleUpdateDocument}
          onOpenAbout={() => setShowAbout(true)}
          onToast={showToast}
        />
      )}

      {screen === 'edit' && editingPage && (
        <PageEditView
          doc={editingPage.doc}
          pageIndex={editingPage.pageIndex}
          settings={settings}
          initialTool={editingPage.initialTool}
          onSave={async (updatedDoc) => {
            await handleUpdateDocument(updatedDoc);
            setEditingPage(null);
            setScreen('viewer');
          }}
          onRescan={() => {
            const target = {
              doc: editingPage.doc,
              pageIndex: editingPage.pageIndex,
            };
            setEditingPage(null);
            setRescanTarget(target);
            setScreen('scanner');
          }}
          onCancel={() => {
            setEditingPage(null);
            setScreen('viewer');
          }}
          onToast={showToast}
        />
      )}

      {screen === 'settings' && (
        <SettingsView
          settings={settings}
          documentCount={documents.length}
          onUpdate={handleUpdateSettings}
          onClearAllDocuments={handleClearAllDocuments}
          onBack={() => setScreen('scanner')}
          onOpenAbout={() => setShowAbout(true)}
          onOpenPrivacy={() => setShowPrivacy(true)}
        />
      )}

      {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}
      {showPrivacy && (
        <PrivacyPolicyDialog onClose={() => setShowPrivacy(false)} />
      )}

      {/* Offline Status Indicator */}
      {!isOnline && (
        <div
          role="status"
          className={`fixed z-40 inline-flex items-center gap-1.5 rounded-xl bg-zinc-900/90 border border-white/15 px-2.5 py-1 text-xs font-medium text-[#F46B7A] shadow-lg pointer-events-none ${
            screen === 'scanner'
              ? 'top-[max(4rem,calc(env(safe-area-inset-top)+3.5rem))] left-[max(0.75rem,env(safe-area-inset-left))]'
              : 'bottom-[max(5rem,calc(env(safe-area-inset-bottom)+4.5rem))] right-[max(1rem,env(safe-area-inset-right))]'
          }`}
        >
          <WifiOff className="w-3.5 h-3.5" />
          <span>Hors ligne · Local</span>
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-28 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] px-4 py-2.5 rounded-xl bg-zinc-900/95 text-white text-xs sm:text-sm font-medium text-center whitespace-pre-line shadow-xl border border-white/15 pointer-events-none"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}

export default App;
