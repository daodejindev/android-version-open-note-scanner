import React, { useState } from 'react';
import { Download, ShieldCheck, X } from 'lucide-react';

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
          className="min-h-[44px] px-4 py-2 text-sm font-semibold text-zinc-950 bg-[#00E676] hover:bg-[#00C853] rounded-xl transition-colors cursor-pointer"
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
          className="min-h-[44px] px-5 py-2 text-sm font-semibold text-zinc-950 bg-[#00E676] hover:bg-[#00C853] rounded-xl transition-colors cursor-pointer"
        >
          OK
        </button>
      </div>
    </div>
  </div>
);

interface ScanTopicDialogProps {
  onConfirm: (topic: string | null) => void;
  onCancel: () => void;
}

export const ScanTopicDialog: React.FC<ScanTopicDialogProps> = ({
  onConfirm,
  onCancel,
}) => {
  const [topic, setTopic] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(topic.trim() || null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-semibold text-slate-900">
          Nom ou sujet du document
        </h2>
        <input
          type="text"
          autoFocus
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Ex. : CNI, Passeport, Facture..."
          className="mt-3 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-[#00C853] focus:outline-none focus:ring-2 focus:ring-[#00E676]/30"
        />
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => onConfirm(null)}
            className="min-h-[44px] px-3 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
          >
            Ignorer
          </button>
          <button
            type="submit"
            className="min-h-[44px] px-4 py-2 text-sm font-semibold text-zinc-950 bg-[#00E676] hover:bg-[#00C853] rounded-xl transition-colors cursor-pointer"
          >
            Enregistrer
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
          À propos d&apos;Open Note Scanner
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
        <p className="font-semibold text-slate-900">
          © Claudemir Todo Bom — Open Note Scanner
        </p>

        <p>
          Application autonome et hors ligne pour numériser des documents
          sensibles (pièces d&apos;identité, justificatifs, notes manuscrites)
          en images ou en PDF multi-pages.
        </p>

        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 flex items-start gap-2.5 text-xs text-emerald-950">
          <ShieldCheck className="w-4 h-4 text-[#008A3C] shrink-0 mt-0.5" />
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
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[#007F35] font-medium hover:bg-emerald-100 transition-colors"
          >
            <Download className="w-4 h-4" />
            Télécharger le modèle A4 (PDF)
          </a>
        </div>

        <section className="space-y-1.5">
          <h3 className="text-base font-semibold text-slate-900">Licence</h3>
          <p>Licence publique générale GNU version 3 (GPLv3).</p>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-base font-semibold text-slate-900">
            Composants locaux embarqués
          </h3>
          <ul className="list-disc pl-5 space-y-1 text-slate-600">
            <li>OpenCV (WebAssembly) local : détection Canny et redressement 4 points</li>
            <li>Seuillage adaptatif et amélioration du contraste sur l&apos;appareil</li>
            <li>Détection QR locale (jsQR) et assemblage PDF local (pdf-lib)</li>
            <li>Stockage dans le dossier privé de l&apos;app (hors galerie, sans SDK tiers ni cloud)</li>
          </ul>
        </section>
      </div>

      <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-5 py-2 text-sm font-semibold text-zinc-950 bg-[#00E676] hover:bg-[#00C853] rounded-xl transition-colors cursor-pointer"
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
          <strong>Dossier privé isolé (hors galerie) :</strong> Les documents
          scannés sont enregistrés dans le dossier interne privé de
          l&apos;application (avec fichier <code>.nomedia</code>), sans jamais
          passer par la galerie ou le MediaStore de l&apos;appareil.
        </p>
        <p>
          <strong>Aucune sauvegarde cloud ni transfert :</strong> La sauvegarde
          automatique Android (<code>allowBackup</code>) et les règles
          d&apos;extraction sont désactivées, et vous pouvez effacer tous les
          scans en un clic depuis le dossier de l&apos;app ou les paramètres.
        </p>
      </div>
      <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-5 py-2 text-sm font-semibold text-zinc-950 bg-[#00E676] hover:bg-[#00C853] rounded-xl transition-colors cursor-pointer"
        >
          Fermer
        </button>
      </div>
    </div>
  </div>
);
