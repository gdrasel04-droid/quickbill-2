import React, { useState } from 'react';
import { Download, Monitor } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Language } from '../utils/i18n';

interface PWAInstallButtonProps {
  variant?: 'topbar' | 'overlay';
  language?: Language;
}

const PC_EXE_URL = [
  'https://github.com',
  'gdrasel04-droid',
  'quickbill-2',
  'releases',
  'latest',
  'download',
  'Quick.BILL.POS.Setup.1.0.0.exe',
].join('/');

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'topbar',
  language = 'en',
}) => {
  const { isInstallable, isInstalled, isStandalone, install } = usePWAInstall();
  const [isPrompting, setIsPrompting] = useState(false);

  const isElectron =
    typeof navigator !== 'undefined' && /electron/i.test(navigator.userAgent || '');

  if (isElectron) {
    return null;
  }

  const isBn = language === 'bn';
  const showPWAButton = !isStandalone && !isInstalled && isInstallable;

  const handleClick = async () => {
    if (!isInstallable) return;
    setIsPrompting(true);
    try {
      await install();
    } finally {
      setIsPrompting(false);
    }
  };

  return (
    <div className="inline-flex items-center gap-2">
      <a
        href={PC_EXE_URL}
        download
        className={
          variant === 'overlay'
            ? 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black shadow-lg transition-all cursor-pointer'
            : 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[10.5px] font-black shadow-xs transition-all cursor-pointer shrink-0'
        }
      >
        <Monitor className={variant === 'overlay' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
        <span>{isBn ? 'পিসি অ্যাপ (.exe)' : 'Download PC App'}</span>
      </a>

      {showPWAButton && (
        <button
          type="button"
          onClick={handleClick}
          disabled={isPrompting}
          className={
            variant === 'overlay'
              ? 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black shadow-lg transition-all cursor-pointer disabled:opacity-60'
              : 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10.5px] font-black shadow-xs transition-all cursor-pointer disabled:opacity-60 shrink-0'
          }
        >
          <Download className={variant === 'overlay' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
          <span>{isPrompting ? (isBn ? 'ইনস্টল...' : 'Installing...') : isBn ? 'অ্যাপ ইনস্টল' : 'Install App'}</span>
        </button>
      )}
    </div>
  );
};
