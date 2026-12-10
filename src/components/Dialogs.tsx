import React, { useState } from 'react';
import { Download, ShieldCheck, X } from 'lucide-react';
import appIconImg from '../assets/images/open_scanner_icon_1796666393579.jpg';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  title,
  message,
  confirmLabel = 'Confirmer',
  cancelLabel = 'Annuler',
  onConfirm,
  onCancel,
}) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    role="dialog"
    aria-modal="true"
    onClick={onCancel}
  >
    <div
      className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200"
      onClick={(e) => e.stopPropagation()}
    >
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <p className="mt-2 text-sm text-slate-600 leading-relaxed">{message}</p>
      <div className="mt-6 flex justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-[#C93B4B] hover:bg-[#B22E3D] rounded-xl transition-colors cursor-pointer"
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  </div>
);

interface AlertDialogProps {
  title: string;
  message: string;
  onClose: () => void;
}

export const AlertDialog: React.FC<AlertDialogProps> = ({
  title,
  message,
  onClose,
}) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    role="dialog"
    aria-modal="true"
    onClick={onClose}
  >
    <div
      className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200"
      onClick={(e) => e.stopPropagation()}
    >
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <p className="mt-2 text-sm text-slate-600 leading-relaxed">{message}</p>
      <div className="mt-6 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[#C93B4B] hover:bg-[#B22E3D] rounded-xl transition-colors cursor-pointer"
        >
          OK
        </button>
      </div>
    </div>
  </div>
);

interface SaveDocumentDialogProps {
  title?: string;
  subtitle?: string;
  defaultBaseName: string;
  extension: string;
  confirmLabel?: string;
  onConfirm: (baseName: string) => void;
  onCancel: () => void;
}

export const SaveDocumentDialog: React.FC<SaveDocumentDialogProps> = ({
  title = 'Enregistrer le document',
  subtitle,
  defaultBaseName,
  extension,
  confirmLabel = 'Enregistrer',
  onConfirm,
  onCancel,
}) => {
  const [name, setName] = useState(defaultBaseName);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim() || defaultBaseName;
    onConfirm(cleaned);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        {subtitle && (
          <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
        )}

        <label
          htmlFor="save-doc-name"
          className="block mt-4 text-xs font-medium text-slate-600"
        >
          Nom du fichier
        </label>
        <div className="mt-1.5 flex items-center rounded-xl border border-slate-300 bg-white focus-within:border-[#C93B4B] focus-within:ring-2 focus-within:ring-[#C93B4B]/20 overflow-hidden">
          <input
            id="save-doc-name"
            type="text"
            autoFocus
            value={name}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setName(e.target.value)}
            placeholder={defaultBaseName}
            className="flex-1 min-w-0 min-h-[44px] px-3 py-2 text-sm text-slate-900 bg-transparent focus:outline-none"
          />
          {name && (
            <button
              type="button"
              onClick={() => setName('')}
              aria-label="Effacer le nom"
              className="min-h-[44px] px-2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <span className="px-3 py-2.5 text-xs font-mono font-semibold text-slate-500 bg-slate-50 border-l border-slate-200 select-none">
            .{extension}
          </span>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[#C93B4B] hover:bg-[#B22E3D] rounded-xl transition-colors cursor-pointer"
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};

export const AboutDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    role="dialog"
    aria-modal="true"
    onClick={onClose}
  >
    <div
      className="w-full max-w-xl max-h-[85vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
        <h2 className="text-lg font-semibold text-slate-900">
          À propos d&apos;Open Scanner
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200 hover:text-slate-900 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-5 overflow-y-auto text-sm text-slate-700 space-y-4 leading-relaxed">
        <div className="flex items-center gap-3">
          <img
            src={appIconImg}
            alt="Open Scanner"
            referrerPolicy="no-referrer"
            className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
          />
          <div>
            <p className="font-semibold text-slate-900">
              Open Scanner
            </p>
            <p className="text-xs font-medium text-[#B82E3D]">
              Licence MIT
            </p>
          </div>
        </div>

        <p>
          Application autonome et hors ligne pour numériser des documents
          sensibles (pièces d&apos;identité, justificatifs, notes manuscrites)
          en images ou en PDF multi-pages.
        </p>

        <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 flex items-start gap-2.5 text-xs text-rose-950">
          <ShieldCheck className="w-4 h-4 text-[#B82E3D] shrink-0 mt-0.5" />
          <span>
            Traitement 100 % local via OpenCV (WebAssembly). Aucun service tiers,
            aucune synchronisation Google et aucune permission réseau dans
            l&apos;APK Android.
          </span>
        </div>

        <div>
          <a
            href="/templates/a4-with-2-pages.pdf"
            download="A4 with 2 pages.pdf"
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-50 border border-rose-200 text-[#A82735] font-medium hover:bg-rose-100 transition-colors"
          >
            <Download className="w-4 h-4" />
            Télécharger le modèle A4 (PDF)
          </a>
        </div>

        <section className="space-y-1.5">
          <h3 className="text-base font-semibold text-slate-900">Licence</h3>
          <p>Licence MIT — Logiciel libre et hors ligne.</p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-base font-semibold text-slate-900">
            Composants locaux embarqués
          </h3>
          <ul className="list-disc pl-5 space-y-1 text-slate-600">
            <li>OpenCV (WebAssembly) local : détection Canny et redressement 4 points</li>
            <li>Filtres locaux fixes (Netteté et Éclairage +) et mode N&amp;B sur l&apos;appareil</li>
            <li>Rotation 90° / 180° et assemblage PDF multi-pages local (pdf-lib)</li>
            <li>Stockage dans le dossier privé de l&apos;app (hors galerie, sans SDK tiers ni cloud)</li>
          </ul>
        </section>
      </div>

      <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[#C93B4B] hover:bg-[#B22E3D] rounded-xl transition-colors cursor-pointer"
        >
          Fermer
        </button>
      </div>
    </div>
  </div>
);

export const PrivacyPolicyDialog: React.FC<{ onClose: () => void }> = ({
  onClose,
}) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    role="dialog"
    aria-modal="true"
    onClick={onClose}
  >
    <div
      className="w-full max-w-lg max-h-[80vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
        <h2 className="text-lg font-semibold text-slate-900">
          Confidentialité &amp; Sécurité locale
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200 hover:text-slate-900 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="p-5 overflow-y-auto text-sm text-slate-700 space-y-3 leading-relaxed">
        <p>
          <strong>Aucune transmission réseau :</strong> L&apos;APK Android est
          compilée sans permission réseau (<code>INTERNET</code>) et une
          politique CSP stricte interdit toute connexion sortante ou télémétrie.
        </p>
        <p>
          <strong>Dossier local privé (hors galerie) :</strong> Les documents
          scannés sont enregistrés uniquement dans le dossier interne de
          l&apos;application sur votre tablette (avec <code>.nomedia</code>),
          sans jamais passer par la galerie ni le MediaStore. Sur Android, ce
          dossier <strong>Open Scanner</strong> reste sélectionnable dans le
          sélecteur système lors d&apos;envois dans des formulaires en ligne, en
          lecture locale uniquement.
        </p>
        <p>
          <strong>Aucune sauvegarde cloud ni transfert :</strong> La sauvegarde
          automatique Android (<code>allowBackup</code>) et les règles
          d&apos;extraction sont désactivées. Lorsque vous supprimez un document
          dans l&apos;app, les fichiers correspondants sont immédiatement
          effacés du dossier de l&apos;appareil.
        </p>
      </div>
      <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[#C93B4B] hover:bg-[#B22E3D] rounded-xl transition-colors cursor-pointer"
        >
          Fermer
        </button>
      </div>
    </div>
  </div>
);
