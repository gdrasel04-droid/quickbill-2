import React, { useEffect, useState } from 'react';
import { Download, Monitor, Smartphone, X, Share, PlusSquare } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Language } from '../utils/i18n';

interface PWAInstallButtonProps {
  variant?: 'topbar' | 'overlay';
  language?: Language;
}

const GITHUB_RELEASES_API_URL =
  'https://api.github.com/repos/gdrasel04-droid/quickbill-2/releases/latest';
const PC_APP_RELEASES_PAGE_URL =
  'https://github.com/gdrasel04-droid/quickbill-2/releases/latest';
const PC_APP_DEFAULT_EXE_URL =
  'https://github.com/gdrasel04-droid/quickbill-2/releases/latest/download/Quick.BILL.POS.Setup.1.0.0.exe';
const PC_RELEASE_CACHE_KEY = 'quickbill_latest_pc_release_url_v1';
const PC_RELEASE_CACHE_TTL_MS = 10 * 60 * 1000;

function isSafeGitHubUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host.endsWith('.github.com') ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'topbar',
  language = 'en',
}) => {
  const { isInstallable, isInstalled, isStandalone, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [isPrompting, setIsPrompting] = useState(false);
  const [pcDownloadUrl, setPcDownloadUrl] = useState<string>(PC_APP_DEFAULT_EXE_URL);

  // Hide the entire component (both buttons) automatically when running inside Electron
  const isElectronEnv =
    typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent || '');

  useEffect(() => {
    if (isElectronEnv || typeof window === 'undefined') return;
    let cancelled = false;

    try {
      const cachedRaw = window.sessionStorage.getItem(PC_RELEASE_CACHE_KEY);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as { url?: string; ts?: number };
        if (
          parsed?.url &&
          typeof parsed.ts === 'number' &&
          Date.now() - parsed.ts < PC_RELEASE_CACHE_TTL_MS &&
          isSafeGitHubUrl(parsed.url)
        ) {
          setPcDownloadUrl(parsed.url);
          return;
        }
      }
    } catch {
      // ignore storage failures
    }

    const resolveLatestReleaseUrl = async () => {
      try {
        const res = await fetch(GITHUB_RELEASES_API_URL, {
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          html_url?: string;
          assets?: Array<{ name?: string; browser_download_url?: string }>;
        };
        const assets = Array.isArray(data?.assets) ? data.assets : [];
        const setupAsset =
          assets.find((a) => /setup.*\.exe$/i.test(String(a?.name || ''))) ||
          assets.find((a) => /\.exe$/i.test(String(a?.name || '')));
        const nextUrl =
          (setupAsset?.browser_download_url && isSafeGitHubUrl(setupAsset.browser_download_url)
            ? setupAsset.browser_download_url
            : data?.html_url && isSafeGitHubUrl(data.html_url)
            ? data.html_url
            : PC_APP_RELEASES_PAGE_URL) || PC_APP_DEFAULT_EXE_URL;

        if (!cancelled) {
          setPcDownloadUrl(nextUrl);
          try {
            window.sessionStorage.setItem(
              PC_RELEASE_CACHE_KEY,
              JSON.stringify({ url: nextUrl, ts: Date.now() })
            );
          } catch {
            // ignore storage failures
          }
        }
      } catch {
        // Offline or GitHub API limit — keep safe fallback URL
      }
    };

    void resolveLatestReleaseUrl();
    return () => {
      cancelled = true;
    };
  }, [isElectronEnv]);

  if (isElectronEnv) {
    return null;
  }

  const canShowWebInstall = !(isStandalone || isInstalled) && (isInstallable || isIOS);
  const isBn = language === 'bn';
  const isDirectExeDownload = /\.exe(\?|$)/i.test(pcDownloadUrl);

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
    <div className="inline-flex items-center gap-2 shrink-0">
      <a
        href={pcDownloadUrl}
        {...(isDirectExeDownload
          ? { download: true }
          : { target: '_blank', rel: 'noopener noreferrer' })}
        className={
          variant === 'overlay'
            ? 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-black shadow-lg shadow-blue-950/50 border border-blue-400/50 transition-all active:scale-95 cursor-pointer'
            : 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-[10.5px] font-black shadow-xs border border-blue-400/50 transition-all active:scale-95 cursor-pointer shrink-0'
        }
        title={isBn ? 'Windows PC ডেস্কটপ অ্যাপ ডাউনলোড করুন' : 'Download Quick BILL POS for Windows PC'}
      >
        <Monitor className={variant === 'overlay' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
        <span>{isBn ? 'PC অ্যাপ ডাউনলোড' : 'Download PC App'}</span>
      </a>

      {canShowWebInstall && (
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
      )}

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
    </div>
  );
};
