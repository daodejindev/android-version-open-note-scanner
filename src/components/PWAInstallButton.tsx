import React, { useState } from 'react';
import { Download, Smartphone, CheckCircle2 } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const isNativeAndroid = Boolean(window.AndroidLocalSaver);

  if (isNativeAndroid) {
    return (
      <div className="inline-flex items-center gap-2 text-xs font-medium text-[#008A3C]">
        <CheckCircle2 className="w-4 h-4" />
        <span>Mode natif Android hors ligne (APK)</span>
      </div>
    );
  }

  if (isInstalled) {
    return (
      <div className="inline-flex items-center gap-2 text-xs font-medium text-[#008A3C]">
        <CheckCircle2 className="w-4 h-4" />
        <span>Installée en application mobile hors ligne</span>
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#00E676] hover:bg-[#00C853] px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors cursor-pointer"
      >
        <Download className="w-4 h-4" />
        Installer l&apos;application
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <Smartphone className="w-4 h-4 text-[#00C853]" />
          Installer sur iPhone / iPad
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            role="dialog"
            aria-modal="true"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-semibold text-slate-900">
                Installer sur iPhone / iPad
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                1. Touchez le bouton <strong>Partager</strong> dans Safari.
                <br />
                2. Faites défiler et choisissez <strong>Sur l&apos;écran d&apos;accueil</strong>.
                <br />
                3. Lancez l&apos;app depuis votre écran d&apos;accueil pour numériser hors ligne.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-[#00E676] hover:bg-[#00C853] py-2.5 text-sm font-semibold text-zinc-950 transition-colors cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <span className="text-xs text-slate-500">
      Utilisez le menu &laquo;&nbsp;Installer l&apos;application&nbsp;&raquo; de votre navigateur ou compilez l&apos;APK Android.
    </span>
  );
};
