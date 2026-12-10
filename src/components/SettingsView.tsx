import React, { useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  ShieldCheck,
  Trash2,
  WifiOff,
} from 'lucide-react';
import {
  AppSettings,
  DocumentPageFormat,
  ExportFormat,
  STANDARD_TAG_IDS,
  StandardTagId,
} from '../types/scanner';
import { StandardTagIcon } from './TagIcons';
import { PWAInstallButton } from './PWAInstallButton';
import { ConfirmDialog } from './Dialogs';

interface SettingsViewProps {
  settings: AppSettings;
  documentCount: number;
  onUpdate: (next: AppSettings) => void;
  onClearAllDocuments: () => Promise<void>;
  onBack: () => void;
  onOpenAbout: () => void;
  onOpenPrivacy: () => void;
}

const PAGE_FORMAT_OPTIONS: { value: DocumentPageFormat; label: string }[] = [
  { value: '0', label: 'Libre (désactivé)' },
  { value: '1.4142', label: 'ISO (A4, A5...)' },
  { value: '1.5455', label: 'US Half Letter (Rocketbook)' },
  { value: '1.2941', label: 'US Letter' },
  { value: '0.0001', label: 'Personnalisé' },
];

const EXPORT_FORMAT_OPTIONS: {
  value: ExportFormat;
  label: string;
  hint: string;
}[] = [
  {
    value: 'pdf',
    label: 'PDF',
    hint: 'Document PDF local (mono ou multi-pages / recto-verso)',
  },
  {
    value: 'jpeg',
    label: 'JPEG',
    hint: 'Image compressée légère, compatible avec les étiquettes',
  },
  {
    value: 'png',
    label: 'PNG',
    hint: 'Image sans perte, qualité maximale',
  },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  documentCount,
  onUpdate,
  onClearAllDocuments,
  onBack,
  onOpenAbout,
  onOpenPrivacy,
}) => {
  const [showTagNamesModal, setShowTagNamesModal] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const updateField = <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K]
  ) => {
    onUpdate({ ...settings, [key]: value });
  };

  const updateTagLabel = (tagId: StandardTagId, label: string) => {
    onUpdate({
      ...settings,
      tags: {
        ...settings.tags,
        [tagId]: label,
      },
    });
  };

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean Mobile Top App Bar */}
      <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="h-14 px-3 sm:px-6 flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Retour au scanner"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap">
            Paramètres
          </h1>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-6 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-6">
        {/* Privacy & Offline Local Processing */}
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/70">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#B82E3D]">
              Confidentialité &amp; Mode hors ligne
            </h2>
          </div>

          <div className="divide-y divide-slate-100">
            <div className="px-5 py-4 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#C93B4B] shrink-0 mt-0.5" />
              <div className="text-xs text-slate-600 leading-relaxed space-y-1">
                <p className="text-sm font-medium text-slate-900">
                  Traitement 100 % local (OpenCV) — Aucun partage externe
                </p>
                <p>
                  La détection des bords, le redressement, les filtres et la
                  génération PDF s&apos;exécutent exclusivement sur votre appareil.
                  Aucune permission réseau, aucune synchronisation Google ni
                  aucun service tiers n&apos;est utilisé.
                </p>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1">
                <div className="text-sm font-medium text-slate-900 flex items-center gap-2">
                  <WifiOff className="w-4 h-4 text-[#C93B4B]" />
                  <span>Application autonome hors ligne</span>
                </div>
                <p className="text-xs text-slate-500">
                  Fonctionne sans connexion internet (APK Android / PWA locale).
                </p>
              </div>
              <div className="shrink-0">
                <PWAInstallButton />
              </div>
            </div>

            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Dossier privé de l&apos;application
                </div>
                <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  {documentCount}{' '}
                  {documentCount <= 1 ? 'document isolé' : 'documents isolés'} (hors galerie)
                </div>
              </div>
              <button
                type="button"
                disabled={documentCount === 0}
                onClick={() => setShowClearConfirm(true)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Tout supprimer
              </button>
            </div>
          </div>
        </section>

        {/* Scanner & Format Settings */}
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/70">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#B82E3D]">
              Numérisation &amp; Format
            </h2>
          </div>

          <div className="divide-y divide-slate-100">
            <button
              type="button"
              onClick={() => setShowTagNamesModal(true)}
              className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="pr-4">
                <div className="text-sm font-medium text-slate-900">
                  Étiquettes automatiques
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Noms associés aux 7 icônes des modèles de pages
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            </button>

            <label className="min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-4 cursor-pointer hover:bg-slate-50 transition-colors">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Détection auto des bords
                </div>
                <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Détecte automatiquement les contours du document et des cartes d&apos;identité (activée par défaut).
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoDetectBorders}
                onChange={(e) => updateField('autoDetectBorders', e.target.checked)}
                className="h-5 w-5 accent-[#C93B4B] rounded cursor-pointer shrink-0"
              />
            </label>

            <label className="min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-4 cursor-pointer hover:bg-slate-50 transition-colors">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Capture automatique au focus
                </div>
                <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Déclenche automatiquement la capture pleine résolution dès que la mise au point sur le document est nette (activée par défaut).
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoCapture !== false}
                onChange={(e) => updateField('autoCapture', e.target.checked)}
                className="h-5 w-5 accent-[#C93B4B] rounded cursor-pointer shrink-0"
              />
            </label>

            <label className="min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-4 cursor-pointer hover:bg-slate-50 transition-colors">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Filtre bas éclairage (éclairage &amp; contraste)
                </div>
                <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Éclaircit et renforce le contraste des documents pris en faible luminosité sans ralentir l&apos;obturateur (désactivé par défaut).
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.lowLightFilter}
                onChange={(e) => updateField('lowLightFilter', e.target.checked)}
                className="h-5 w-5 accent-[#C93B4B] rounded cursor-pointer shrink-0"
              />
            </label>

            <label className="min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-4 cursor-pointer hover:bg-slate-50 transition-colors">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Filtre de netteté fixe
                </div>
                <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Paramètre fixe activant ou non l&apos;accentuation de netteté sur l&apos;appareil (désactivé par défaut, jamais automatique).
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.sharpenFilter}
                onChange={(e) => updateField('sharpenFilter', e.target.checked)}
                className="h-5 w-5 accent-[#C93B4B] rounded cursor-pointer shrink-0"
              />
            </label>

            <label className="min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-4 cursor-pointer hover:bg-slate-50 transition-colors">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Respecter le ratio de l&apos;aperçu
                </div>
                <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Sélectionne la résolution correspondant au cadre d&apos;aperçu.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.matchAspect}
                onChange={(e) => updateField('matchAspect', e.target.checked)}
                className="h-5 w-5 accent-[#C93B4B] rounded cursor-pointer shrink-0"
              />
            </label>

            <div className="px-5 py-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <label
                    htmlFor="document-page-format"
                    className="text-sm font-medium text-slate-900 block"
                  >
                    Format de page guide
                  </label>
                  <span className="text-xs text-slate-500">
                    Gabarit de cadrage affiché sur la caméra
                  </span>
                </div>
                <select
                  id="document-page-format"
                  value={settings.documentPageFormat}
                  onChange={(e) =>
                    updateField(
                      'documentPageFormat',
                      e.target.value as DocumentPageFormat
                    )
                  }
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#C93B4B] focus:outline-none"
                >
                  {PAGE_FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {settings.documentPageFormat === '0.0001' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label
                      htmlFor="custom-page-width"
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      Largeur personnalisée
                    </label>
                    <input
                      id="custom-page-width"
                      type="number"
                      min="0"
                      step="0.1"
                      value={settings.customPageFormatWidth}
                      onChange={(e) =>
                        updateField(
                          'customPageFormatWidth',
                          parseFloat(e.target.value) || 0
                        )
                      }
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-[#C93B4B] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="custom-page-height"
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      Hauteur personnalisée
                    </label>
                    <input
                      id="custom-page-height"
                      type="number"
                      min="0"
                      step="0.1"
                      value={settings.customPageFormatHeight}
                      onChange={(e) =>
                        updateField(
                          'customPageFormatHeight',
                          parseFloat(e.target.value) || 0
                        )
                      }
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-[#C93B4B] focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-4 space-y-3">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Format d&apos;enregistrement par défaut
                </div>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  {
                    EXPORT_FORMAT_OPTIONS.find(
                      (o) => o.value === settings.exportFormat
                    )?.hint
                  }
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Format d'enregistrement par défaut"
                className="grid grid-cols-3 gap-2"
              >
                {EXPORT_FORMAT_OPTIONS.map((opt) => {
                  const active = settings.exportFormat === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() =>
                        onUpdate({
                          ...settings,
                          exportFormat: opt.value,
                          savePng: opt.value === 'png',
                        })
                      }
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#C93B4B]/12 border-[#C93B4B] text-[#A82735]'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                      {opt.value === 'pdf' ? ' (défaut)' : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-4 cursor-pointer hover:bg-slate-50 transition-colors">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Rotation d&apos;image 180°
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Corrige certains capteurs caméra inversés verticalement.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.bugRotate}
                onChange={(e) => updateField('bugRotate', e.target.checked)}
                className="h-5 w-5 accent-[#C93B4B] rounded cursor-pointer shrink-0"
              />
            </label>

            <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <label
                  htmlFor="storage-folder"
                  className="text-sm font-medium text-slate-900 block"
                >
                  Dossier privé de l&apos;app
                </label>
                <span className="text-xs text-slate-500">
                  Stockage local tablette (hors galerie, accessible dans le sélecteur de fichiers pour les formulaires)
                </span>
              </div>
              <input
                id="storage-folder"
                type="text"
                value={settings.storageFolder}
                onChange={(e) =>
                  updateField('storageFolder', e.target.value || 'OpenNoteScanner')
                }
                className="min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#C93B4B] focus:outline-none sm:w-52"
              />
            </div>

            <label className="min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-4 cursor-pointer hover:bg-slate-50 transition-colors">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Préfixe de sujet automatique
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Propose un préfixe rapide avant le renommage (ex: CNI-DOC-...)
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.customScanTopic}
                onChange={(e) =>
                  updateField('customScanTopic', e.target.checked)
                }
                className="h-5 w-5 accent-[#C93B4B] rounded cursor-pointer shrink-0"
              />
            </label>
          </div>
        </section>

        {/* About & Local Policy */}
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/70">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#B82E3D]">
              Informations
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            <button
              type="button"
              onClick={onOpenAbout}
              className="w-full min-h-[56px] px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="text-sm font-medium text-slate-900">
                À propos de l&apos;application
              </span>
              <ChevronRight className="w-5 h-5 text-slate-400" />
            </button>
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="w-full min-h-[56px] px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="text-sm font-medium text-slate-900">
                Politique de confidentialité locale
              </span>
              <ChevronRight className="w-5 h-5 text-slate-400" />
            </button>
          </div>
        </section>
      </main>

      {showTagNamesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowTagNamesModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold text-slate-900">
              Étiquettes automatiques
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Définissez les libellés associés aux 7 symboles des modèles.
            </p>
            <div className="mt-4 space-y-3">
              {STANDARD_TAG_IDS.map((tagId) => (
                <div key={tagId} className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
                    <StandardTagIcon tagId={tagId} active className="w-5 h-5" />
                  </div>
                  <input
                    type="text"
                    value={settings.tags[tagId]}
                    onChange={(e) => updateTagLabel(tagId, e.target.value)}
                    placeholder={tagId}
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#C93B4B] focus:outline-none"
                  />
                </div>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowTagNamesModal(false)}
                className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[#C93B4B] hover:bg-[#B22E3D] rounded-xl transition-colors cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {showClearConfirm && (
        <ConfirmDialog
          title="Effacer le stockage local"
          message="Supprimer définitivement tous les documents numérisés stockés sur cet appareil ?"
          confirmLabel="Tout supprimer"
          cancelLabel="Annuler"
          onConfirm={async () => {
            setShowClearConfirm(false);
            await onClearAllDocuments();
          }}
          onCancel={() => setShowClearConfirm(false)}
        />
      )}
    </div>
  );
};
