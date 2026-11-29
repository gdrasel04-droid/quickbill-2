import React, { useState } from 'react';
import { Download, Smartphone, X, Share, PlusSquare } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Language } from '../utils/i18n';

interface PWAInstallButtonProps {
  variant?: 'topbar' | 'overlay';
  language?: Language;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'topbar',
  language = 'en',
}) => {
  const { isInstallable, isInstalled, isStandalone, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [isPrompting, setIsPrompting] = useState(false);

  // Never show when running inside an already-installed PWA / Nativefier, or if already installed on this device
  if (isStandalone || isInstalled) {
    return null;
  }

  // Only show when browser reports app is installable (Chromium) or on iOS Safari
  if (!isInstallable && !isIOS) {
    return null;
  }

  const isBn = language === 'bn';

  const handleClick = async () => {
    if (isInstallable) {
      setIsPrompting(true);
      try {
        await install();
      } finally {
        setIsPrompting(false);
      }
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={isPrompting}
        className={
          variant === 'overlay'
            ? 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-xs font-black shadow-lg shadow-emerald-950/50 border border-emerald-300/60 transition-all active:scale-95 cursor-pointer disabled:opacity-60'
            : 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-[10.5px] font-black shadow-xs border border-emerald-300/60 transition-all active:scale-95 cursor-pointer disabled:opacity-60 shrink-0'
        }
        title={isBn ? 'ডিভাইসে Quick BILL-2 অ্যাপ ইনস্টল করুন' : 'Install Quick BILL-2 App on this device'}
      >
        <Download className={variant === 'overlay' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
        <span>{isPrompting ? (isBn ? 'ইনস্টল...' : 'Installing...') : isBn ? 'অ্যাপ ইনস্টল' : 'Install App'}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700 text-white p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-[#081838] border border-blue-400/40 flex items-center justify-center overflow-hidden">
                  <img
                    src="/quick-bill-logo.png"
                    alt="Quick BILL-2"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">Install Quick BILL-2</h3>
                  <p className="text-[11px] text-slate-400">iPhone / iPad Safari Guide</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs text-slate-200 bg-slate-950/80 border border-slate-800 rounded-xl p-3.5">
              <div className="flex items-start gap-2.5">
                <Share className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <span>
                  {isBn
                    ? '১. Safari ব্রাউজারের নিচে বা উপরে Share আইকনে ট্যাপ করুন।'
                    : '1. Tap the Share icon in your Safari toolbar.'}
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <PlusSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  {isBn
                    ? '২. নিচে স্ক্রল করে "Add to Home Screen" সিলেক্ট করে Add দিন।'
                    : '2. Scroll down, tap "Add to Home Screen", then tap Add.'}
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <Smartphone className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  {isBn
                    ? 'হোম স্ক্রিন থেকে ওপেন করলে ব্রাউজার লিংক ছাড়াই ফুল অ্যাপ মোডে চলবে।'
                    : 'Opening from Home Screen runs cleanly without browser bars.'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer"
            >
              {isBn ? 'ঠিক আছে' : 'Got It'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
